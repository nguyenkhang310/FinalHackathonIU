"""One origin for the web, the phone app and the solver. Every browser sees its own
jobs only. No result leaves without passing core/check.py."""

import gzip
import hashlib
import json
import logging
import math
import os
import re
import secrets
import threading
import time
import uuid
import zlib
from concurrent.futures import Future, ThreadPoolExecutor
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Annotated, Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import Field, FiniteFloat, StrictInt

from . import cloth, cutting_path, recut, replanning, tickets
from . import jobs as work
from .check import check_marker
from .data import FINAL, DataError, in_order, kit_areas, load, need
from .jobs import Settings, Strict
from .solve import solve

ROOT = Path(__file__).resolve().parents[1]
STORE = Path(os.environ.get("SHIPCODE_JOBS", ROOT / ".cache/jobs"))
COOKIE = "shipcode"
MAX_BYTES = 32 * 1024 * 1024
MINE, ALL, WAITING = 30, 160, 24  # kept per browser, kept in total, unfinished
FIELDS = {"marker_id", "set_id", "size", "piece_id", "vertices"}


@dataclass
class Job:
    id: str
    owner: str
    kind: str
    name: str
    data: dict
    settings: dict
    seconds: float
    ratio: dict | None = None
    created: float = field(default_factory=time.time)
    started: float = 0  # after the jobs before it
    status: str = "queued"
    elapsed: float = 0
    steps: list = field(default_factory=list)
    live: dict | None = None
    # Whole plans from before the end, and how often there were better ones.
    kept: dict | None = None
    aside: int = 0
    result: dict | None = None
    error: str = ""
    rev: int = 0
    # For a job that plans a ticket again: which ticket, and what it said by then.
    base: dict | None = None
    # The same for the three rotation modes that were asked for at once.
    group: str | None = None


jobs: dict[str, Job] = {}
live: dict[str, tuple[threading.Event, Future]] = {}
mutex = threading.RLock()
# The solver uses the whole machine. Jobs wait for one another. On Modal every job gets a
# machine of its own: tools/modal/web.py puts a wider pool and another `solve` here.
pool = ThreadPoolExecutor(max_workers=1)


def path_of(job):
    return STORE / f"{job.id}.json.gz"


def restore():
    """Bring finished jobs back after a restart."""
    STORE.mkdir(parents=True, exist_ok=True)
    for f in sorted(STORE.glob("*.json.gz")):
        try:
            job = Job(**json.loads(gzip.decompress(f.read_bytes())))
            jobs[job.id] = job
        except (OSError, TypeError, ValueError):
            logging.warning("Bỏ qua lượt lưu hỏng %s", f.name)


@asynccontextmanager
async def lifespan(app):
    restore()
    try:
        yield
    finally:
        with mutex:
            for stop, _ in live.values():
                stop.set()


class Unpack:
    """Bodies may come packed with gzip: a whole plan is a tenth of its size then, which
    a phone or a home line sends at once."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        headers = [(k.lower(), v) for k, v in scope.get("headers", [])]
        if (b"content-encoding", b"gzip") not in headers:
            return await self.app(scope, receive, send)
        parts, more = [], True
        while more:
            part = await receive()
            if part["type"] != "http.request":
                return
            parts.append(part.get("body", b""))
            more = part.get("more_body", False)
        try:
            packer = zlib.decompressobj(31)
            body = packer.decompress(b"".join(parts), MAX_BYTES + 1)
            whole = packer.eof and len(body) <= MAX_BYTES
        except zlib.error:
            whole = False
        if not whole:
            text = "Nội dung gửi lên bị hỏng hoặc vượt quá 32 MB."
            return await JSONResponse({"detail": text}, 413)(scope, receive, send)
        kept = [
            h for h in headers if h[0] not in (b"content-encoding", b"content-length")
        ]
        length = (b"content-length", str(len(body)).encode())
        ready = [{"type": "http.request", "body": body, "more_body": False}]

        async def again():
            return ready.pop() if ready else await receive()

        await self.app({**scope, "headers": [*kept, length]}, again, send)


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
app.add_middleware(Unpack)
app.add_middleware(GZipMiddleware, minimum_size=1500)
app.include_router(tickets.router)


@app.middleware("http")
async def guard(req: Request, call_next):
    path, token, issue = req.url.path, req.cookies.get(COOKIE, ""), False
    if not re.fullmatch("[0-9a-f]{64}", token):
        token, issue = secrets.token_hex(32), True
    # The cookie is an opaque key. Only its hash is kept, never a client's path.
    req.state.owner = hashlib.sha256(token.encode()).hexdigest()
    if path.startswith("/api/") and req.method in {"POST", "DELETE"}:
        origin = req.headers.get("origin", "")
        if origin and origin.split("://")[-1] != req.headers.get("host", ""):
            return JSONResponse({"detail": "Nguồn yêu cầu không hợp lệ."}, 403)
        if req.method == "POST":
            kind = req.headers.get("content-type", "").split(";")[0].strip().lower()
            if kind != "application/json":
                return JSONResponse({"detail": "Cần gửi nội dung JSON."}, 415)
            size = req.headers.get("content-length", "")
            if not re.fullmatch("[0-9]{1,12}", size):
                return JSONResponse({"detail": "Thiếu kích thước tệp."}, 411)
            if int(size) > MAX_BYTES:
                return JSONResponse({"detail": "Tệp vượt quá 32 MB."}, 413)
    resp = await call_next(req)
    if issue and path in ("/", "/index.html", "/api/info"):
        secure = req.headers.get("x-forwarded-proto", req.url.scheme) == "https"
        resp.set_cookie(COOKIE, token, httponly=True, samesite="lax", secure=secure)
    if path.startswith("/api/") or path.endswith(("/", ".html")):
        resp.headers["Cache-Control"] = "no-store"
    elif path.startswith("/assets/") and resp.status_code < 300:
        # The name of such a file changes with its content.
        resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    resp.headers["X-Content-Type-Options"] = "nosniff"
    # Only the app on this address shows the 3D page in a frame.
    own = path == "/show.html"
    resp.headers["X-Frame-Options"] = "SAMEORIGIN" if own else "DENY"
    resp.headers["Referrer-Policy"] = "no-referrer"
    return resp


@app.exception_handler(DataError)
def invalid(request, e):
    return JSONResponse({"detail": str(e)}, 422)


@app.exception_handler(RequestValidationError)
def malformed(request, e):
    names = {
        "max_layers": "Số lớp tối đa",
        "max_sets": "Số bộ tối đa",
        "max_length": "Chiều dài bàn cắt",
        "bottom": "Biên dưới",
        "top": "Biên trên",
        "gap": "Khoảng cách giữa các mảnh",
        "seconds": "Thời gian tính",
        "ratio": "Số bộ từng cỡ",
        "mode": "Chế độ quay",
        "width": "Khổ vải đo được",
        "length": "Chiều dài vải",
    }
    for error in e.errors():
        for part in reversed(error["loc"]):
            if part in names:
                text = (
                    f"{names[part]} chưa đúng. Hãy nhập lại số trong khoảng cho phép."
                )
                return JSONResponse({"detail": text}, 422)
    return JSONResponse({"detail": "Yêu cầu thiếu dữ liệu hoặc sai định dạng."}, 422)


# --- Input ------------------------------------------------------------------


def samples():
    return {f.stem: f for f in sorted(FINAL.glob("*.json"))}


@app.get("/api/info")
def about(request: Request):
    return dict(
        name="SeamNest",
        algorithm=work.ALGORITHM,
        layers=work.MAX_LAYERS,
        samples=list(samples()),
        mobile=(MOBILE / "index.html").is_file(),
        together=pool._max_workers >= len(work.MODES),
        jobs=history(request),
    )


@app.get("/api/health")
def health():
    ready = (ROOT / "dist/index.html").is_file()
    return JSONResponse(dict(ready=ready), 200 if ready else 503)


@app.get("/api/sample/{name}")
def sample(name: str):
    file = samples().get(name)
    if not file:
        raise HTTPException(404, "Không tìm thấy tệp mẫu.")
    return Response(file.read_bytes(), media_type="application/json")


class Text(Strict):
    text: str


@app.post("/api/inspect")
def inspect(req: Text):
    """Read an input file. Broken files answer with the reason."""
    raw = work.read_json(req.text)
    need(isinstance(raw, dict), "Đầu vào cần là một đối tượng JSON.")
    data = load(raw)
    drawn = {str(p["size"]) for p in raw["pieces"]}
    skipped = in_order(drawn - data["order"].keys())
    note = ""
    if skipped:
        note = f"Đơn hàng không có cỡ {', '.join(skipped)} nên phần mềm bỏ qua cỡ đó."
    spare = [
        {**p, "size": str(p["size"])}
        for p in raw["pieces"]
        if str(p["size"]) in skipped
    ]
    return dict(data=data, areas=kit_areas(data), note=note, spare=spare)


class Suggest(Strict):
    data: dict
    settings: Settings = Settings()


class Advise(Suggest):
    ratio: dict[str, StrictInt] | None = None
    # What a plan of this order reached inside the margins, when there is one.
    rate: float | None = Field(None, ge=0.2, le=1)


@app.post("/api/suggest")
def suggest(req: Advise):
    """Values for the empty fields. The web asks again after every change of a setting."""
    data = work.ready(req.data, req.settings)
    ratio = {s: n for s, n in (req.ratio or {}).items() if n > 0 and s in data["order"]}
    return work.suggest(data, req.settings, ratio or None, req.rate)


# --- Results ----------------------------------------------------------------


class Check(Suggest):
    result: dict | str
    whole: bool = True
    ratios: dict[str, dict[str, int]] | None = None


@app.post("/api/check")
def check(req: Check):
    """Judge a layout after every change, or a result file sent as text."""
    text = isinstance(req.result, str)
    result = work.read_json(req.result) if text else req.result
    out = work.examine(load(req.data), result, req.settings, req.whole, req.ratios)
    return {**out, "result": result} if text and out["markers"] else out


@app.post("/api/export")
def export(req: Check):
    need(isinstance(req.result, dict), "Thiếu kết quả cần xuất.")
    try:
        text = work.export(load(req.data), req.result, req.settings, req.whole)
    except (KeyError, TypeError) as e:
        raise DataError("Kết quả thiếu dữ liệu nên chưa xuất được.") from e
    return Response(text, media_type="application/json")


class Nudge(Suggest):
    items: list[dict] = Field(max_length=5000)
    index: StrictInt = Field(ge=0)
    slide: bool = False


@app.post("/api/nudge")
def nudge(req: Nudge):
    need(req.index < len(req.items), "Không tìm thấy mảnh cần dời.")
    data = load(req.data)
    try:
        moved = work.nudge(data, req.items, req.index, req.settings, req.slide)
    except (KeyError, TypeError, ValueError) as e:
        raise DataError("Vị trí mảnh chưa đúng định dạng.") from e
    return dict(vertices=moved)


# --- Cloth on the table ------------------------------------------------------

Corner = tuple[FiniteFloat, FiniteFloat]
Share = Annotated[FiniteFloat, Field(ge=0, le=1)]
eyes = threading.BoundedSemaphore(2)  # pictures measured at the same time


class Base(Strict):
    corners: list[Corner] = Field(min_length=4, max_length=4)
    length: FiniteFloat = Field(ge=100, le=1e6)


class Look(Strict):
    """A picture, or the corners the user moved by hand on a picture of `size` pixels.
    Corners are fractions of the picture, from the start of the marker at the lower edge."""

    image: str = Field("", max_length=16_000_000)
    size: Corner | None = None
    corners: list[Corner] | None = Field(None, min_length=4, max_length=4)
    W: FiniteFloat = Field(ge=100, le=1e5)
    length: FiniteFloat | None = Field(None, ge=100, le=1e6)
    span: FiniteFloat | None = Field(None, gt=0, le=1e6)
    base: Base | None = None
    quick: bool = False


@app.post("/api/cloth")
def look(req: Look):
    """Where the marker goes on the cloth, and what changed since the first picture."""
    with eyes:
        return cloth.measure(**{k: getattr(req, k) for k in Look.model_fields})


class Flaw(Strict):
    """A picture and the place that the user tapped, as fractions of the picture."""

    image: str = Field(min_length=1, max_length=16_000_000)
    at: tuple[Share, Share]


@app.post("/api/cloth/flaw")
def flaw(req: Flaw):
    """How far a flaw of the cloth reaches around the place that was tapped."""
    with eyes:
        return cloth.flaw(req.image, req.at)


# --- Jobs -------------------------------------------------------------------


class Run(Suggest):
    kind: Literal["plan", "marker"]
    name: str = Field(min_length=1, max_length=200)
    seconds: float = Field(30, ge=2, le=600)
    ratio: dict[str, StrictInt] | None = None
    locks: list[dict] = Field([], max_length=5000)
    # The marker to go on from. Its faults are allowed, the solver mends them.
    start: list[dict] = Field([], max_length=5000)
    # Jobs of one group run next to each other: one order in all three rotation modes.
    group: str | None = Field(None, pattern="^[0-9a-f]{32}$")


def compute(job, settings, locks, start, stop, begin):
    def tell(**news):
        with mutex:
            for k, v in news.items():
                setattr(job, k, v)
            job.aside += "kept" in news
            job.rev += 1

    def cancel():
        return stop.is_set()

    def broken(text):
        """Without its machine a job ends with the best plans that were put aside."""
        if job.kept:
            for p in job.kept["plans"]:
                p["metrics"]["minutes"] = (time.monotonic() - begin) / 60
            return tell(result=job.kept, status="stopped")
        tell(error=text, status="stopped" if cancel() else "failed")

    try:
        if cancel():
            raise DataError("Đã dừng trước khi bắt đầu tính.")
        if job.group:  # waiting for the other two modes is no time of this one
            begin = time.monotonic()
        tell(status="running", started=time.time() - (time.monotonic() - begin))
        if job.kind == "plan":
            out = solve("plan", (job.data, settings, job.seconds), tell, cancel)
            for p in out["plans"]:
                p["metrics"]["minutes"] = (time.monotonic() - begin) / 60
        elif job.kind == "replan":
            out = again(job, tell, cancel)
        else:
            args = (job.data, settings, job.ratio, locks, job.seconds, start)
            out = solve("marker", args, tell, cancel)
            out["report"]["metrics"]["minutes"] = (time.monotonic() - begin) / 60
        tell(result=out, status="stopped" if cancel() else "done")
    except DataError as e:
        broken(str(e))
    except Exception:
        logging.exception("Lỗi khi tính")
        broken("Lỗi khi tính. Hãy thử lại hoặc đổi thiết lập.")
    finally:
        with mutex:
            job.live = job.kept = None
            job.elapsed = time.monotonic() - begin
            job.rev += 1
            live.pop(job.id, None)
            if job.id in jobs:
                blob = json.dumps(vars(job), ensure_ascii=False).encode()
                file = path_of(job)
                file.parent.mkdir(parents=True, exist_ok=True)
                file.with_suffix(".tmp").write_bytes(gzip.compress(blob, 1))
                file.with_suffix(".tmp").replace(file)


def trim(owner):
    """Forget the oldest finished jobs. Called with the lock held."""
    mine = 0
    for i, job in enumerate(sorted(jobs.values(), key=lambda j: -j.created)):
        mine += job.owner == owner
        if job.id not in live and (i >= ALL or (job.owner == owner and mine > MINE)):
            drop(job)


def drop(job):
    jobs.pop(job.id, None)
    path_of(job).unlink(missing_ok=True)


@app.post("/api/jobs", status_code=202)
def create(req: Run, request: Request):
    begin, owner = time.monotonic(), request.state.owner
    data = work.ready(req.data, req.settings)
    ratio = {s: n for s, n in (req.ratio or {}).items() if n}
    if req.kind == "marker":
        need(ratio, "Nhập số bộ cho ít nhất một cỡ.")
        need(all(n > 0 for n in ratio.values()), "Số bộ phải là số không âm.")
        need(sum(ratio.values()) <= 200, "Một sơ đồ chỉ nhận tối đa 200 bộ.")
        for s in ratio:
            need(s in data["order"], f"Đơn hàng không có cỡ {s}.")
        if req.locks:
            check_locks(data, req, ratio)
        if req.start:
            readable(data, req.start, req.settings)
    job = Job(
        id=uuid.uuid4().hex,
        owner=owner,
        kind=req.kind,
        name=req.name,
        data=data,
        settings=req.settings.model_dump(),
        seconds=req.seconds,
        ratio=ratio or None,
        group=req.group,
    )
    return enqueue(job, req.settings, req.locks, req.start, begin)


def enqueue(job, settings, locks=(), start=(), begin=None):
    with mutex:
        # A new request replaces the ones this browser is still waiting for.
        for old in [j for j in jobs.values() if j.owner == job.owner and j.id in live]:
            mode = job.settings["mode"]
            if not job.group or old.group != job.group or old.settings["mode"] == mode:
                end(old)
        if len(live) >= WAITING:
            raise HTTPException(429, "Máy đang bận. Thử lại sau ít phút.")
        jobs[job.id] = job
        trim(job.owner)
        stop = threading.Event()
        task = pool.submit(
            compute, job, settings, locks, start, stop, begin or time.monotonic()
        )
        live[job.id] = stop, task
    return dict(id=job.id)


def readable(data, items, settings):
    """The marker may break the rules, but it must be one."""
    shape = "Sơ đồ đang xem thiếu thông tin. Hãy mở lại phương án."
    need(all(set(p) == FIELDS - {"marker_id"} for p in items), shape)
    try:
        flat = [v for p in items for xy in p["vertices"] for v in (len(xy), *xy)]
        need(all(math.isfinite(v) for v in flat) and set(flat[::3]) == {2}, shape)
        check_marker(data, items, **settings.rules())
    except (TypeError, ValueError) as e:
        raise DataError(shape) from e


def check_locks(data, req, ratio):
    shape = "Mảnh khóa thiếu thông tin. Hãy mở khóa rồi khóa lại."
    need(all(set(p) == FIELDS - {"marker_id"} for p in req.locks), shape)
    try:
        errors, count = check_marker(
            data, req.locks, name="Mảnh khóa", **req.settings.rules()
        )
    except (TypeError, ValueError) as e:
        raise DataError(shape) from e
    errors = [e for e in errors if "thiếu" not in e]
    need(not errors, " ".join(errors[:2]))
    for s, n in count.items():
        need(n <= ratio.get(s, 0), f"Mảnh khóa thuộc {n} bộ cỡ {s}, nhiều hơn số bộ.")
    limit = req.settings.limits.max_length
    far = max(x for p in req.locks for x, _ in p["vertices"])
    need(not limit or far <= limit + 0.01, "Mảnh khóa nằm ngoài bàn cắt.")


def own(key, request):
    job = jobs.get(key)
    if not job or job.owner != request.state.owner:
        raise HTTPException(404, "Không tìm thấy lượt tính này.")
    return job


def end(job):
    """Ask a job to stop. One that has not started ends at once."""
    if task := live.get(job.id):
        task[0].set()
        if task[1].cancel():
            job.status, job.error = "stopped", "Đã dừng trước khi bắt đầu tính."
            job.rev += 1
            del live[job.id]


@app.get("/api/jobs")
def history(request: Request):
    rows = []
    with mutex:
        for j in jobs.values():
            # A new plan for a ticket belongs to the history of that ticket.
            if j.owner != request.state.owner or j.kind == "replan":
                continue
            names = (
                "id",
                "kind",
                "name",
                "status",
                "created",
                "elapsed",
                "ratio",
                "group",
            )
            row = {k: getattr(j, k) for k in names}
            m = None
            if j.result:
                best = j.result["plans"][0] if j.kind == "plan" else j.result["report"]
                m = best["metrics"]
            row["mode"] = j.settings["mode"]
            row["efficiency"] = m and m["efficiency"]
            row["fabric"] = m and m["fabric"]
            rows.append(row)
    return sorted(rows, key=lambda r: -r["created"])


@app.get("/api/jobs/{key}")
def one(key: str, request: Request, rev: int = -1):
    """The whole job, or only its state while nothing has changed since `rev`."""
    with mutex:
        job = own(key, request)
        elapsed = job.elapsed
        if job.id in live and job.started:
            elapsed = max(0, time.time() - job.started)
        if rev == job.rev:
            return dict(id=key, rev=rev, status=job.status, elapsed=elapsed)
        out = {k: v for k, v in vars(job).items() if k not in ("owner", "kept")}
        # The browser already has the input while it follows a job.
        if rev >= 0:
            del out["data"], out["settings"]
        text = json.dumps({**out, "elapsed": elapsed}, ensure_ascii=False)
    return Response(text, media_type="application/json")


@app.get("/api/jobs/{key}/kept")
def kept(key: str, request: Request):
    """The whole plans so far. The page asks when `aside` has gone up, so that it has a
    result of its own when this server goes away."""
    with mutex:
        found = own(key, request).kept
    need(found, "Chưa có kế hoạch trọn đơn.")
    return found


@app.post("/api/jobs/{key}/stop")
def halt(key: str, request: Request):
    with mutex:
        job = own(key, request)
        end(job)
        return dict(status=job.status)


@app.delete("/api/jobs/{key}")
def delete(key: str, request: Request):
    with mutex:
        job = own(key, request)
        if key in live:
            raise HTTPException(409, "Dừng lượt tính trước khi xóa.")
        drop(job)
    return dict(deleted=True)


# --- The way of the knife ---------------------------------------------------


class Head(Strict):
    """Where the cutting head waits, in mm on the cloth, and whether it goes back."""

    start: tuple[FiniteFloat, FiniteFloat] = (0, 0)
    back: bool = False


class Way(Check):
    head: Head = Head()


hands = threading.BoundedSemaphore(2)  # routes improved at the same time


@app.post("/api/path")
def way(req: Way):
    """Routes of every marker of a valid plan. It takes a second or two per marker, and
    markers that did not change are answered from memory. No job of the solver has to
    wait or stop for it."""
    need(isinstance(req.result, dict), "Thiếu sơ đồ cần tính đường cắt.")
    need(all(abs(x) <= 1e6 for x in req.head.start), "Vị trí đầu dao quá xa bàn cắt.")
    report = work.examine(load(req.data), req.result, req.settings, req.whole)
    need(not report["errors"], "Sửa lỗi trên sơ đồ trước khi tính đường cắt.")
    with hands:
        return cutting_path.of_plan(req.result, req.head.start, req.head.back)


# --- Pieces under a flaw of the cloth ----------------------------------------


class Spoilt(Strict):
    piece_id: str = Field(max_length=200)
    size: str = Field(max_length=100)
    turn: Literal[0, 180]
    layers: StrictInt = Field(1, ge=1, le=1000)


class Recut(Suggest):
    spoilt: list[Spoilt] = Field(min_length=1, max_length=tickets.FLAWS)


@app.post("/api/recut")
def cut_again(req: Recut):
    """The small marker for a plan that has no ticket yet. Nothing is saved."""
    data = work.ready(req.data, req.settings)
    rows = [f.model_dump() for f in req.spoilt]
    with hands:
        return recut.marker(data["W"], data["pieces"], rows, req.settings)


# --- Cutting ticket for the phone -------------------------------------------


class Reached(Strict):
    """What one rotation mode reached on the same order."""

    mode: Literal["one_way", "kit_one_way", "free"]
    efficiency: FiniteFloat = Field(gt=0, le=100)
    fabric: FiniteFloat = Field(gt=0, le=1e9)


class HandOver(Suggest):
    name: str = Field(min_length=1, max_length=200)
    result: dict
    # Pieces of the sizes that are not in the order yet.
    spare: list[dict] = Field([], max_length=2000)
    head: Head = Head()
    modes: list[Reached] = Field([], max_length=3)
    # How long the plan was calculated, 0 when the browser does not know.
    minutes: FiniteFloat = Field(0, ge=0, le=1e5)


def routes_of(result, head):
    with hands:
        found = cutting_path.of_plan(result, head["start"], head["back"])
    return {str(m["marker_id"]): cutting_path.slim(m) for m in found["markers"]}


@app.post("/api/tickets", status_code=201)
def hand_over(req: HandOver, request: Request):
    """Give one valid plan, with the edits made by hand, to the cutting table."""
    data = load(req.data)
    report = work.examine(data, req.result, req.settings)
    need(not report["errors"], "Chưa giao được. " + " ".join(report["errors"][:2]))
    # Broken pieces of a size that nobody ordered must not stop the ticket.
    spare = [
        p
        for p in req.spare
        if isinstance(p.get("size"), str)
        and p["size"].strip()
        and p["size"] not in data["order"]
    ]
    return tickets.issue(
        request.state.owner,
        req.name,
        data,
        req.settings,
        req.result,
        report["metrics"] | dict(minutes=req.minutes),
        spare,
        routes_of(req.result, req.head.model_dump()),
        [m.model_dump() for m in req.modes],
    )


# --- The order changes while the table is cutting ----------------------------


@app.get("/api/ticket/production")
def production(request: Request):
    """What was cut, by size and by spread, and every version of the plan."""
    with tickets.lock:
        return replanning.production(tickets.planner(request)[1])


@app.get("/api/ticket/versions/{version}")
def version(version: int, request: Request):
    """The drawings of an older version, with the routes the table followed."""
    with tickets.lock:
        folder, state = tickets.planner(request)
        return tickets.drawings(folder, state, version)


@app.post("/api/ticket/impact")
def impact(req: replanning.Change, request: Request):
    """What the change does to every size and spread. Nothing is saved or solved."""
    with tickets.lock:
        folder, state = tickets.planner(request)
        stored = tickets.drawings(folder, state)
    return replanning.impact(state, full(stored), req)


def full(stored):
    need("patterns" in stored, "Phiếu này tạo từ bản cũ, thiếu rập. Hãy tạo phiếu mới.")
    return stored


@app.post("/api/ticket/replan", status_code=202)
def replan(req: replanning.Again, request: Request):
    """Plan what is left in the background, in the same queue as every other job."""
    with tickets.lock:
        folder, state = tickets.planner(request)
        stored = tickets.drawings(folder, state)
    # Wrong sizes and tables that are too short answer at once.
    _, settings, data, _ = replanning.assess(state, full(stored), req)
    job = Job(
        id=uuid.uuid4().hex,
        owner=request.state.owner,
        kind="replan",
        name=state["name"],
        data=data,
        settings=settings.model_dump(),
        seconds=req.seconds,
        base=dict(
            ticket=folder.name,
            revision=state["revision"],
            version=state["version"],
            cloth=state["cloth"],
            order=req.wanted(),
            limits=req.limits.model_dump(),
        ),
    )
    return enqueue(job, settings)


def again(job, tell, cancel):
    folder = tickets.STORE / job.base["ticket"]
    with tickets.lock:
        try:
            state = tickets.read(folder)
        except HTTPException as e:
            raise DataError(e.detail) from e
        same(state, job.base)
        stored = tickets.drawings(folder, state)
    change = replanning.Change(order=job.base["order"], limits=job.base["limits"])
    return solve("replan", (state, stored, change, job.seconds), tell, cancel)


def same(state, base):
    """A plan for the rest is right only while the table has not gone on."""
    if any(state[k] != base[k] for k in ("revision", "version", "cloth")):
        raise DataError(
            "Tiến độ ở xưởng đã đổi trong lúc tính. Hãy tính lại từ tiến độ mới."
        )


@app.post("/api/ticket/apply")
def put_into_force(req: replanning.Apply, request: Request):
    """Make one of the solved ways the plan of the ticket. The code stays the same."""
    with tickets.lock:
        folder, state = tickets.planner(request)
        if state["applied"] == [req.job, req.plan]:
            # The answer to the first request was lost.
            return replanning.production(state)
        stored = tickets.drawings(folder, state)
    with mutex:
        job = own(req.job, request)
        if not job.base or job.base["ticket"] != folder.name or not job.result:
            raise HTTPException(422, "Phương án này không thuộc phiếu đang mở.")
        base, plans = job.base, job.result["plans"]
    need(req.plan < len(plans), "Không tìm thấy phương án.")
    try:
        same(state, {**base, "revision": req.revision})
        same(state, base)
    except DataError as e:
        raise HTTPException(409, str(e)) from e
    chosen, now = plans[req.plan], int(time.time())
    new, plan = replanning.merged(
        state, stored, chosen, base["order"], base["limits"], now
    )
    # Markers that stay keep their way. Only new ones are worked out.
    old = stored.get("routes") or {}
    ids = {str(m["marker_id"]) for m in new["markers"]}
    fresh = [m for m in chosen["result"]["markers"] if str(m["marker_id"]) not in old]
    head = next(iter(old.values()), dict(start=(0, 0), back=False))
    made = routes_of(dict(chosen["result"], markers=fresh), head)
    plan["routes"] = {k: v for k, v in {**old, **made}.items() if k in ids}
    with tickets.lock:
        folder, latest = tickets.planner(request)
        if latest["applied"] == [req.job, req.plan]:
            return replanning.production(latest)
        if latest != state:
            raise HTTPException(
                409, "Tiến độ ở xưởng vừa đổi. Hãy tính lại từ tiến độ mới."
            )
        new["applied"] = [req.job, req.plan]
        tickets.advance(folder, new, plan)
        return replanning.production(new)


MOBILE = ROOT / "mobile/dist"
SCREENS = ("board", "work", "scan", "fit", "film", "recut")
if (MOBILE / "index.html").is_file():

    @app.get("/mobile/{page}", include_in_schema=False)
    def mobile_page(page: str):
        file = MOBILE / page
        if page in SCREENS or not file.is_file():
            file = MOBILE / "index.html"
        elif file.parent != MOBILE:
            raise HTTPException(404)
        return FileResponse(file)

    app.mount("/mobile", StaticFiles(directory=MOBILE, html=True), name="mobile")

if (ROOT / "dist").is_dir():
    app.mount("/", StaticFiles(directory=ROOT / "dist", html=True), name="ui")

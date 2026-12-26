"""A cutting ticket: one checked plan for the person at the table. The code on the
ticket opens that plan only, never the browser's jobs. Progress counts spreads.

When the order changes, the same ticket goes on with a new version of the plan. Spreads
that were cut keep their numbers, so nothing is counted twice."""

import gzip
import hashlib
import json
import os
import re
import secrets
import threading
import time
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from pydantic import Field, FiniteFloat, StrictInt

from . import recut, replanning
from .data import in_order
from .jobs import Strict
from .metrics import figures

router = APIRouter()
STORE = Path(
    os.environ.get(
        "SHIPCODE_TICKETS", Path(__file__).resolve().parents[1] / ".cache/tickets"
    )
)
TTL, MINE, ALL = 86400, 15, 256
VERSIONS = 40  # of one ticket
FLAWS = 100  # spoilt pieces that wait for one recut
HIDDEN = ("owner", "pieces", "settings", "versions", "file", "applied")
lock = threading.RLock()


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def folder_of(req: Request):
    auth = req.headers.get("Authorization", "")
    if not re.fullmatch("Bearer [0-9a-f]{48}", auth):
        raise HTTPException(401, "Cần mã trên phiếu cắt.")
    return STORE / digest(auth[7:])


def write(path, data):
    path.with_suffix(".tmp").write_bytes(data)
    path.with_suffix(".tmp").replace(path)


def save(folder, state):
    # Counts every change, so that the web and the app see at once that there is news.
    state["stamp"] = state.get("stamp", 0) + 1
    write(folder / "status.json", json.dumps(state).encode())


def remove(folder):
    for name in ("status.*", "plan*.gz", "plan*.tmp"):
        for path in folder.glob(name):
            path.unlink(missing_ok=True)
    folder.rmdir()


def read(folder):
    path = folder / "status.json"
    if path.exists():
        state = json.loads(path.read_bytes())
        if state["expires"] > time.time():
            return grown(state)
        remove(folder)
    raise HTTPException(410, "Phiếu đã hết hạn hoặc bị thu hồi. Hãy quét mã mới.")


def first_version(state):
    keys = ("marker_id", "ratio", "length", "efficiency")
    return dict(
        version=1,
        at=state["created"],
        order=state["order"],
        limits=state["settings"]["limits"],
        strategy="first",
        title="Kế hoạch ban đầu",
        spreads=state["spreads"],
        markers=[{k: m[k] for k in keys} for m in state["markers"]],
        fabric=state["fabric"],
        efficiency=state["efficiency"],
    )


def grown(state):
    """Tickets from before the versions get what they lack."""
    if "versions" not in state:
        limits = dict(max_layers=None, max_sets=None, max_length=None)
        state = {
            "started": [],
            "settings": dict(angles={}, limits=limits),
            "sizes": list(state["order"]),
            "file": "plan.gz",
            "applied": None,
            "cloth": None,
            **state,
            "version": 1,
        }
        state["versions"] = [first_version(state)]
    return dict(flaws=[], recuts=[], stamp=0, modes=[]) | state


def visible(state, drawn=False):
    """What the table may see. The drawings of the recuts only on demand."""
    out = {k: v for k, v in state.items() if k not in HIDDEN}
    if not drawn:
        out["recuts"] = [
            {k: v for k, v in r.items() if k != "items"} for r in state["recuts"]
        ]
    return out


def drawings(folder, state, version=None):
    """The placements, patterns and knife routes of the plan, or of an older version."""
    name = state["file"]
    if version not in (None, state["version"]):
        names = {v["version"]: v.get("file") for v in state["versions"]}
        name = names.get(version)
        if not name:
            raise HTTPException(404, "Không có phiên bản này.")
    stored = json.loads(gzip.decompress((folder / name).read_bytes()))
    # Tickets from before the 3D view hold the placements only.
    return stored if isinstance(stored, dict) else dict(placements=stored)


def pack(plan):
    plan = gzip.compress(json.dumps(plan).encode(), 1)
    if len(plan) > 6 * 1024 * 1024:
        raise HTTPException(413, "Kế hoạch quá lớn để chuyển sang điện thoại.")
    return plan


def issue(
    owner, name, data, settings, result, metrics, spare=(), routes=None, modes=()
):
    now = int(time.time())
    spreads = [
        dict(marker_id=m["marker_id"], layers=n)
        for m in result["markers"]
        for n in m["spreads"]
    ]
    state = dict(
        owner=digest(owner),
        pieces=len(result["placements"]),
        name=name,
        created=now,
        expires=now + TTL,
        W=data["W"],
        order=data["order"],
        mode=settings.mode,
        margin=settings.margin.model_dump(),
        efficiency=metrics["efficiency"],
        fabric=metrics["fabric"],
        markers=metrics["markers"],
        spreads=[dict(id=i, **s) for i, s in enumerate(spreads, 1)],
        revision=0,
        completed=[],
        started=[],
        issue="",
        issueAt=None,
        cloth=None,
        # Spoilt pieces, and the small markers that cut them again.
        flaws=[],
        recuts=[],
        # What the three rotation modes reached on this order, when they were compared.
        modes=list(modes),
        figures=figures(metrics),
        version=1,
        settings=dict(
            angles=settings.rules()["angles"], limits=settings.limits.model_dump()
        ),
        # Sizes that can be added later, because their pattern is in the file.
        sizes=in_order({p["size"] for p in [*data["pieces"], *spare]}),
        file="plan.gz",
        applied=None,
    )
    state["versions"] = [first_version(state)]
    # The outlines at 0° let the app draw the finished garment.
    plan = pack(
        dict(
            placements=result["placements"],
            patterns=data["pieces"],
            spare=list(spare),
            routes=routes or {},
        )
    )
    token = secrets.token_hex(24)
    with lock:
        STORE.mkdir(exist_ok=True, parents=True)
        total = mine = 0
        for path in STORE.glob("*/status.json"):
            old = json.loads(path.read_bytes())
            if old["expires"] <= now:
                remove(path.parent)
                continue
            total += 1
            mine += old["owner"] == state["owner"]
        if mine >= MINE or total >= ALL:
            raise HTTPException(429, "Đã đủ phiếu đang dùng. Hãy thu hồi phiếu cũ.")
        folder = STORE / digest(token)
        folder.mkdir()
        write(folder / "plan.gz", plan)
        save(folder, state)
    return dict(token=token, **visible(state))


@router.get("/api/ticket")
def show(request: Request, plan: bool = False):
    folder = folder_of(request)
    with lock:
        state = read(folder)
        out = visible(state, plan)
        if plan:
            out |= drawings(folder, state)
            out.pop("spare", None)
    return out


class Progress(Strict):
    revision: StrictInt = Field(ge=0)
    completed: list[StrictInt] = Field(max_length=10000)
    # Spreads on the table right now. Older apps do not send it.
    started: list[StrictInt] | None = Field(None, max_length=10000)
    issue: str = Field(max_length=300)
    issueAt: StrictInt | None = Field(None, ge=0)


@router.post("/api/ticket")
def progress(request: Request, change: Progress):
    folder = folder_of(request)
    with lock:
        state = read(folder)
        done = sorted(set(change.completed))
        doing = state["started"] if change.started is None else change.started
        doing = sorted(set(doing) - set(done))
        known = {s["id"] for s in state["spreads"]}
        if not known.issuperset(done + doing):
            older = {s["id"] for v in state["versions"] for s in v["spreads"]}
            if older.issuperset(done + doing):
                raise HTTPException(
                    409,
                    f"Kế hoạch đã sang bản {state['version']}, có bàn không còn cắt "
                    "nữa. Hãy tải lại phiếu.",
                )
        if len(done) != len(change.completed) or not known.issuperset(done + doing):
            raise HTTPException(422, "Danh sách bàn trải không khớp phiếu cắt.")
        note, at = change.issue.strip(), change.issueAt
        if at is not None and (not note or at >= state["pieces"]):
            raise HTTPException(422, "Vị trí mảnh không khớp báo lỗi.")
        new = dict(completed=done, started=doing, issue=note, issueAt=at)
        if all(state[k] == v for k, v in new.items()):
            # A retry after a lost answer must not count twice.
            return visible(state)
        if change.revision != state["revision"]:
            raise HTTPException(
                409, "Tiến độ đã đổi trên thiết bị khác. Hãy tải lại phiếu."
            )
        state.update(new, revision=state["revision"] + 1)
        save(folder, state)
        return visible(state)


class Cloth(Strict):
    """Width measured at the table. Null when the cloth is back to its full width."""

    width: FiniteFloat | None = Field(gt=0, le=1e5)


@router.post("/api/ticket/cloth")
def cloth(request: Request, seen: Cloth):
    folder = folder_of(request)
    with lock:
        state = read(folder)
        if seen.width is not None and seen.width > state["W"]:
            raise HTTPException(422, "Khổ vải đo được không thể lớn hơn khổ của đơn.")
        note = None
        if seen.width is not None and seen.width < state["W"]:
            note = dict(width=seen.width, at=int(time.time()))
        # Apart from the progress, so it never clashes with a spread being ticked.
        state["cloth"] = note
        save(folder, state)
        return visible(state)


class Flaw(Strict):
    """A flaw in the cloth under one piece of the plan."""

    version: StrictInt = Field(ge=1)
    at: StrictInt = Field(ge=0)  # position of the piece in the plan
    layers: StrictInt = Field(1, ge=1, le=1000)
    # The spread on the table, and where the flaw is, when the table told.
    spread: StrictInt | None = Field(None, ge=1)
    x: FiniteFloat | None = Field(None, ge=-1e6, le=1e6)
    y: FiniteFloat | None = Field(None, ge=-1e6, le=1e6)


def open_flaws(state):
    """Flaws whose pieces have not been cut again yet."""
    over = {i for r in state["recuts"] if r["done"] for i in r["flaws"]}
    return [f for f in state["flaws"] if f["id"] not in over]


@router.post("/api/ticket/flaws")
def flaw(request: Request, seen: Flaw):
    """The same piece on the same spread counts once. Its layers can be changed."""
    folder = folder_of(request)
    with lock:
        state = read(folder)
        if seen.version != state["version"]:
            raise HTTPException(
                409, f"Kế hoạch đã sang bản {state['version']}. Hãy tải lại phiếu."
            )
        stored = drawings(folder, state)
        if seen.at >= len(stored["placements"]) or "patterns" not in stored:
            raise HTTPException(422, "Không tìm thấy mảnh bị lỗi trên phiếu.")
        piece = stored["placements"][seen.at]
        tables = [t for t in state["spreads"] if t["marker_id"] == piece["marker_id"]]
        if seen.spread is not None:
            tables = [t for t in tables if t["id"] == seen.spread]
        if not tables:
            raise HTTPException(422, "Bàn trải này không cắt mảnh vừa chọn.")
        most = max(t["layers"] for t in tables)
        if seen.layers > most:
            raise HTTPException(422, f"Bàn này chỉ có {most} lớp vải.")
        patterns = [*stored["patterns"], *stored.get("spare", [])]
        same = [
            f
            for f in open_flaws(state)
            if (f["at"], f["spread"]) == (seen.at, seen.spread)
        ]
        note = dict(
            id=same[0]["id"]
            if same
            else 1 + max((f["id"] for f in state["flaws"]), default=0),
            **{k: piece[k] for k in ("marker_id", "set_id", "piece_id", "size")},
            turn=recut.turn_of(patterns, piece),
            time=int(time.time()),
            **seen.model_dump(exclude={"version"}),
        )
        if not same and len(open_flaws(state)) >= FLAWS:
            raise HTTPException(429, "Đã đủ số mảnh lỗi cho một lần cắt bù.")
        state["flaws"] = [
            *(f for f in state["flaws"] if f["id"] != note["id"]),
            note,
        ]
        save(folder, state)
        return visible(state)


@router.delete("/api/ticket/flaws/{key}")
def mend(request: Request, key: int):
    folder = folder_of(request)
    with lock:
        state = read(folder)
        if key not in {f["id"] for f in open_flaws(state)}:
            raise HTTPException(404, "Mảnh lỗi này đã được bỏ hoặc đã cắt bù.")
        state["flaws"] = [f for f in state["flaws"] if f["id"] != key]
        save(folder, state)
        return visible(state)


@router.post("/api/ticket/recut")
def cut_again(request: Request):
    """One small marker for all pieces that are spoilt and not cut again yet."""
    folder = folder_of(request)
    with lock:
        state = read(folder)
        stored = drawings(folder, state)
    waiting = open_flaws(state)
    made = recut.marker(
        state["W"],
        [*stored.get("patterns", []), *stored.get("spare", [])],
        waiting,
        replanning.settings_of(state, dict(max_length=None)),
    )
    with lock:
        latest = read(folder)
        if open_flaws(latest) != waiting:
            raise HTTPException(409, "Vừa có thêm thay đổi về lỗi vải. Hãy lập lại.")
        done = [r for r in latest["recuts"] if r["done"]]
        new = dict(
            id=1 + max((r["id"] for r in done), default=0),
            flaws=[f["id"] for f in waiting],
            time=int(time.time()),
            done=False,
            **made,
        )
        latest["recuts"] = [*done, new]
        save(folder, latest)
        return visible(latest, drawn=True)


class Cut(Strict):
    done: bool


@router.post("/api/ticket/recut/{key}")
def finish(request: Request, key: int, cut: Cut):
    """The small marker was cut, or it was ticked by mistake."""
    folder = folder_of(request)
    with lock:
        state = read(folder)
        row = next((r for r in state["recuts"] if r["id"] == key), None)
        if not row:
            raise HTTPException(404, "Không tìm thấy sơ đồ cắt bù này.")
        if cut.done and row["flaws"] != [f["id"] for f in open_flaws(state)]:
            if not row["done"]:
                raise HTTPException(
                    409, "Danh sách lỗi đã đổi. Hãy lập lại sơ đồ cắt bù."
                )
        if not cut.done and row["id"] != state["recuts"][-1]["id"]:
            raise HTTPException(409, "Đã có lần cắt bù sau. Không hoàn tác được nữa.")
        row["done"] = cut.done
        save(folder, state)
        return visible(state)


def planner(request):
    """The folder and state of a ticket, for the browser that made it."""
    folder = folder_of(request)
    state = read(folder)
    if state["owner"] != digest(request.state.owner):
        raise HTTPException(403, "Chỉ trình duyệt tạo phiếu mới thay đổi được phiếu.")
    return folder, state


@router.delete("/api/ticket")
def revoke(request: Request):
    with lock:
        folder, _ = planner(request)
        remove(folder)
    return dict(revoked=True)


def advance(folder, state, plan):
    """Save a new version. The old drawings stay next to the new ones, and the ticket
    turns to the new ones in a single step."""
    if len(state["versions"]) > VERSIONS:
        raise HTTPException(429, "Phiếu đã đổi quá nhiều lần. Hãy tạo phiếu mới.")
    name = f"plan-{state['version']}.gz"
    write(folder / name, pack(plan))
    state["versions"][-2]["file"] = state["file"]
    state["file"], state["expires"] = name, int(time.time()) + TTL
    save(folder, state)

"""A cutting ticket: one checked plan for the person at the table. The code on the
ticket opens that plan only, never the browser's jobs. Progress counts spreads."""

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

from .jobs import Strict

router = APIRouter()
STORE = Path(
    os.environ.get(
        "SHIPCODE_TICKETS", Path(__file__).resolve().parents[1] / ".cache/tickets"
    )
)
TTL, MINE, ALL = 86400, 15, 256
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
    write(folder / "status.json", json.dumps(state).encode())


def remove(folder):
    for name in ("status.json", "plan.gz", "status.tmp", "plan.tmp"):
        (folder / name).unlink(missing_ok=True)
    folder.rmdir()


def read(folder):
    path = folder / "status.json"
    if path.exists():
        state = json.loads(path.read_bytes())
        if state["expires"] > time.time():
            return state
        remove(folder)
    raise HTTPException(410, "Phiếu đã hết hạn hoặc bị thu hồi. Hãy quét mã mới.")


def visible(state):
    return {k: v for k, v in state.items() if k not in ("owner", "pieces")}


def issue(owner, name, data, settings, result, metrics):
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
        issue="",
        issueAt=None,
        cloth=None,
    )
    # The outlines at 0° let the app draw the finished garment.
    plan = dict(placements=result["placements"], patterns=data["pieces"])
    plan = gzip.compress(json.dumps(plan).encode(), 1)
    if len(plan) > 6 * 1024 * 1024:
        raise HTTPException(413, "Kế hoạch quá lớn để chuyển sang điện thoại.")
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
        out = visible(read(folder))
        if plan:
            stored = json.loads(gzip.decompress((folder / "plan.gz").read_bytes()))
            # Tickets from before the 3D view hold the placements only.
            out |= stored if isinstance(stored, dict) else dict(placements=stored)
    return out


class Progress(Strict):
    revision: StrictInt = Field(ge=0)
    completed: list[StrictInt] = Field(max_length=10000)
    issue: str = Field(max_length=300)
    issueAt: StrictInt | None = Field(None, ge=0)


@router.post("/api/ticket")
def progress(request: Request, change: Progress):
    folder = folder_of(request)
    with lock:
        state = read(folder)
        done = sorted(set(change.completed))
        known = {s["id"] for s in state["spreads"]}
        if len(done) != len(change.completed) or not known.issuperset(done):
            raise HTTPException(422, "Danh sách bàn trải không khớp phiếu cắt.")
        note, at = change.issue.strip(), change.issueAt
        if at is not None and (not note or at >= state["pieces"]):
            raise HTTPException(422, "Vị trí mảnh không khớp báo lỗi.")
        new = dict(completed=done, issue=note, issueAt=at)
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


@router.delete("/api/ticket")
def revoke(request: Request):
    folder = folder_of(request)
    with lock:
        if read(folder)["owner"] != digest(request.state.owner):
            raise HTTPException(403, "Chỉ trình duyệt tạo phiếu mới thu hồi được.")
        remove(folder)
    return dict(revoked=True)

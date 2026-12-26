"""Judge a marker without core/check.py, and call nest_marker the way the web does.

Written from sections 3 to 6 of the exam alone, with other formulas than the shared
checker, so that a mistake in one of the two shows up as a disagreement."""

import fcntl
import json
import math
import os
import time
from collections import Counter
from copy import deepcopy
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import shapely as sh

from algorithms.tv3_nghia import algorithm
from core import start
from core.check import check_marker

TOL = 0.01
# Vertices are the originals, moved and rounded, so they are far better than TOL.
SHAPE = 0.001
FIELDS = {"set_id", "size", "piece_id", "vertices"}

def build():
    """Compile once although several test processes start together."""
    lock = Path(__file__).resolve().parents[3] / ".cache/tv3-tests.lock"
    lock.parent.mkdir(exist_ok=True)
    with lock.open("w") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        start.build()
        getattr(algorithm, "build", lambda: None)()

def length(items):
    return max(x for p in items for x, _ in p["vertices"])

def kits(ratio):
    """Kits are numbered from 1, all S first, then M, L, XL."""
    out = [s for s in ("S", "M", "L", "XL") for _ in range(ratio.get(s, 0))]
    return {i + 1: s for i, s in enumerate(out)}

def angle(original, placed):
    """(0 or 180, None), or (None, what is wrong), from the two farthest vertices."""
    p, q = np.array(original, float), np.array(placed, float)
    if p.shape != q.shape:
        return None, f"có {len(q)} đỉnh, cần {len(p)}"
    far = np.hypot(*(p[:, None] - p[None]).transpose(2, 0, 1))
    i, j = np.unravel_index(far.argmax(), far.shape)
    a, b = p[j] - p[i], q[j] - q[i]
    turn = math.degrees(math.atan2(a[0] * b[1] - a[1] * b[0], a @ b))
    half = abs(turn) > 90
    if min(abs(turn), 180 - abs(turn)) > math.degrees(2 * SHAPE / far[i, j]):
        return None, f"xoay {turn:.4f} độ"
    # Every edge keeps its direction and length, and so does the way from vertex i.
    sign = -1 if half else 1
    edges = np.roll(q, -1, 0) - q - sign * (np.roll(p, -1, 0) - p)
    rays = q - q[i] - sign * (p - p[i])
    off = max(np.abs(edges).max(), np.abs(rays).max())
    if off > 2 * SHAPE:
        return None, f"méo hoặc lật, lệch {off:.4f} mm"
    return (180 if half else 0), None

def sunk(a, b):
    """How far two pieces go into each other in mm.

    The larger of the deepest boundary point and the mean width of the common region.
    The first sees a sharp tip poking in, the second sees two strips crossing."""
    deep = 0.0
    for part in sh.get_parts(sh.intersection(a, b)):
        if part.area <= 0:
            continue
        ring = sh.points(sh.get_coordinates(sh.segmentize(part, 5)))
        tip = max(sh.distance(ring, g.boundary).max() for g in (a, b))
        deep = max(deep, tip, 2 * part.area / part.length)
    return deep

def collisions(polygons):
    polygons = np.array([p if p.is_valid else sh.make_valid(p) for p in polygons])
    i, j = sh.STRtree(polygons).query(polygons, predicate="intersects")
    i, j = i[i < j], j[i < j]
    real = sh.area(sh.intersection(polygons[i], polygons[j])) > 0
    for a, b in zip(i[real], j[real], strict=True):
        yield int(a), int(b), sunk(polygons[a], polygons[b])

def faults(data, ratio, mode, items, angles=None, max_length=None, locks=()):
    """Everything wrong with one marker, in words. Empty means it can be exported."""
    if not isinstance(items, list) or not items:
        return [f"không phải danh sách mảnh: {items!r:.80}"]
    try:  # what the user downloads is judged, not what is in memory
        items = json.loads(json.dumps(items, allow_nan=False))
        locks = json.loads(json.dumps(locks))
    except (TypeError, ValueError) as e:
        return [f"không ghi được ra JSON: {e}"]
    bad = []
    shape = {(p["id"], p["size"]): p for p in data["pieces"]}
    want, have, turned, polygons = kits(ratio), Counter(), {}, []
    for n, p in enumerate(items):
        if set(p) != FIELDS:
            return [f"mảnh {n} có các trường {sorted(p)}"]
        name = f"{p['piece_id']} {p['size']} bộ {p['set_id']}"
        if want.get(p["set_id"]) != p["size"]:
            return [f"{name}: bộ này phải là cỡ {want.get(p['set_id'])}"]
        if (p["piece_id"], p["size"]) not in shape:
            return [f"{name}: không có trong rập"]
        have[p["set_id"], p["piece_id"]] += 1
        turn, why = angle(shape[p["piece_id"], p["size"]]["vertices"], p["vertices"])
        if why:
            bad.append(f"{name}: {why}")
        turned.setdefault(p["set_id"], set()).add(turn)
        chosen = (angles or {}).get(p["piece_id"]) if mode == "free" else None
        need = 0 if mode == "one_way" else chosen
        if need is not None and turn != need:
            bad.append(f"{name}: ở {turn} độ, cần {need}")
        v = np.array(p["vertices"], float)
        out = max(-v.min(), v[:, 1].max() - data["W"])
        if out > TOL:
            bad.append(f"{name}: ra ngoài vải {out:.4f} mm")
        polygons.append(sh.Polygon(v))
    need = Counter(
        {(k, i): p["quantity"] for k, s in want.items() for (i, z), p in shape.items() if z == s}
    )  # fmt: skip
    if have != need:
        bad.append(f"thiếu {dict(need - have)}, thừa {dict(have - need)}")
    if mode == "kit_one_way":
        bad += [f"bộ {k} có hai chiều" for k, t in turned.items() if len(t) > 1]
    for i, j, deep in collisions(polygons):
        if deep > TOL:
            a, b = items[i], items[j]
            bad.append(
                f"{a['piece_id']} bộ {a['set_id']} lún {deep:.4f} mm"
                f" vào {b['piece_id']} bộ {b['set_id']}"
            )
    if max_length and length(items) > max_length + TOL:
        bad.append(f"dài {length(items):.3f}, quá {max_length}")
    left = list(items)
    for p in locks:
        if p in left:
            left.remove(p)  # equal to the last bit
        else:
            bad.append(f"mảnh khóa {p['piece_id']} bộ {p['set_id']} bị đổi tọa độ")
    return bad

@dataclass
class Run:
    items: list | None
    took: float
    seen: list = field(default_factory=list)  # (seconds, marker) of every report

def nest(data, ratio, mode, seconds=1.5, **rules):
    """Run nest_marker once. Every marker it shows has to be complete and legal."""
    given = {k: v for k, v in rules.items() if k != "cancel"}
    before, seen = deepcopy((data, ratio, given)), []
    begin = time.monotonic()
    report = lambda items: seen.append((time.monotonic() - begin, deepcopy(items)))
    items = algorithm.nest_marker(
        data, ratio, mode, seconds=seconds, report=report, **rules
    )
    run = Run(items, time.monotonic() - begin, seen)
    bad = []
    if (data, ratio, given) != before:
        bad.append("dữ liệu đầu vào bị sửa")
    asked = {k: v for k, v in given.items() if k != "start"}
    shown = [(f"report {i + 1}", m) for i, (_, m) in enumerate(seen)]
    for name, marker in shown + [("kết quả", items)] * (items is not None):
        bad += [f"{name}: {e}" for e in faults(data, ratio, mode, marker, **asked)]
        bad += [
            f"{name}, core.check: {e}"
            for e in check_marker(data, marker, mode, given.get("angles"))[0]
        ]
    if not bad:
        sizes = [length(m) for _, m in seen]
        if any(b >= a for a, b in zip(sizes, sizes[1:], strict=False)):
            bad.append(f"report không ngắn dần: {sizes}")
        if items is None and seen:
            bad.append("đã report sơ đồ mà trả về None")
        if items is not None and not seen:
            bad.append("có kết quả mà không report lần nào")
        if items is not None and seen and length(items) > sizes[-1] + 1e-9:
            bad.append(f"trả về {length(items)}, dài hơn bản đã report {sizes[-1]}")
    assert not bad, "\n".join(bad[:12])
    return run

def put(data, sid, size, name, turn, x, y):
    """A piece at 0 or 180 degrees whose lower left corner is at (x, y)."""
    v = next(
        p["vertices"] for p in data["pieces"] if (p["id"], p["size"]) == (name, size)
    )
    v = [[-a, -b] for a, b in v] if turn else v
    x, y = x - min(a for a, _ in v), y - min(b for _, b in v)
    v = [[a + x, b + y] for a, b in v]
    return dict(set_id=sid, size=size, piece_id=name, vertices=v)

def solve(data, ratio, mode, seconds=1.5, **rules):
    """Like nest, and a marker has to come out."""
    run = nest(data, ratio, mode, seconds, **rules)
    assert run.items is not None, f"không có sơ đồ nào sau {run.took:.2f} giây"
    return run

def alive(tag=None):
    """Processes below this one, or started with this value of TV3_TEST_TAG."""
    parent, state, tagged = {}, {}, set()
    for d in Path("/proc").iterdir():
        if not d.name.isdigit():
            continue
        try:
            words = (d / "stat").read_text().rpartition(")")[2].split()
            parent[int(d.name)], state[int(d.name)] = int(words[1]), words[0]
            if tag and f"TV3_TEST_TAG={tag}".encode() in (d / "environ").read_bytes():
                tagged.add(int(d.name))
        except OSError:
            continue
    below, more = {os.getpid()}, True
    while more:
        more = {p for p, q in parent.items() if q in below} - below
        below |= more
    return {p: state[p] for p in (below | tagged) - {os.getpid()}}

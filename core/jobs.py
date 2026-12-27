"""Everything the web asks of the shared rules: check, nudge, export, and the two
background jobs. No rule lives here, check.py decides what is valid."""

import json
import logging
import math
import os
import threading
import time
from collections import Counter, defaultdict

import numpy as np
import shapely as sh
from pydantic import BaseModel, ConfigDict, Field

from .bench import ratio_for
from .check import TOL, check_marker, marker_length, overlaps, validate
from .data import MODES, DataError, in_order, key_of, kit_areas, load, need
from .metrics import metrics
from .nest import algorithm, build, composer, goes_on, planner, reach, run
from .plan import MAX_LAYERS, MAX_SETS, ROUND, advise, candidates, make_plans, reckon

# The one place that names the solver behind the web. Set ALGORITHM to a folder of
# algorithms/ to put another one in.
ALGORITHM = os.environ.get("ALGORITHM", "tv3_nghia")
# Markers are solved one after another here, so each of them gets the whole machine. More
# than eight processes would only share the real cores of most computers.
os.environ.setdefault("TV3_WORKERS", str(min(8, max(4, os.cpu_count() or 4))))
PLANS = 3
KITS = 8  # proposed kits when the user only wants one marker
# Seconds until the first whole plan is put aside, and between two of them. A machine may be
# taken away or run out of credit at any moment, and that plan is the result then.
FIRST, AGAIN = 6, 15


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Limits(Strict):
    max_layers: int | None = Field(None, ge=1, le=100000)
    max_sets: int | None = Field(None, ge=1, le=200)
    max_length: float | None = Field(None, gt=0, le=1e6)


class Margin(Strict):
    """Cloth that stays empty: along the two edges, and between any two pieces. The exam
    lets pieces touch each other and the edges, so all of it is 0 by default."""

    bottom: float = Field(0, ge=0, le=1e5)
    top: float = Field(0, ge=0, le=1e5)
    gap: float = Field(0, ge=0, le=200)


class Settings(Strict):
    mode: str = Field("free", pattern="^(" + "|".join(MODES) + ")$")
    angles: dict[str, int] = {}
    limits: Limits = Limits()
    margin: Margin = Margin()

    def rules(self):
        """Arguments shared by validate, run and make_plans."""
        angles = {k: v for k, v in self.angles.items() if v in (0, 180)}
        return dict(
            mode=self.mode,
            angles=angles if self.mode == "free" else {},
            margin=self.margin.model_dump(),
        )

    def given(self):
        return {k: v for k, v in self.limits.model_dump().items() if v}


def vn(x, places=0):
    """1234.5 -> 1.234,5 as the interface writes numbers."""
    return f"{x:,.{places}f}".translate(str.maketrans(",.", ".,"))


def read_json(text):
    try:
        return json.loads(text.removeprefix("\ufeff"))
    except json.JSONDecodeError as e:
        raise DataError(
            f"Tệp JSON bị hỏng ở dòng {e.lineno}, cột {e.colno}. "
            "Mở lại tệp gốc hoặc xuất lại từ phần mềm rập."
        ) from e
    except RecursionError as e:
        raise DataError("Tệp JSON lồng quá sâu, không đọc được.") from e


def ready(data, settings):
    """The checked input, or an error that names the piece that can never fit."""
    data = load(data)
    room = data["W"] - settings.margin.bottom - settings.margin.top
    need(room > 0, "Hai biên cộng lại đã hết khổ vải. Hãy giảm biên.")
    table = settings.limits.max_length
    for p in data["pieces"]:
        x0, y0, x1, y1 = sh.Polygon(p["vertices"]).bounds
        name = f"{p['id']} cỡ {p['size']}"
        need(
            y1 - y0 <= room + TOL,
            f"{name} rộng {vn(y1 - y0, 1)} mm, khổ vải còn {vn(room, 1)} mm "
            "sau khi trừ biên. Hãy giảm biên.",
        )
        need(
            not table or x1 - x0 <= table + TOL,
            f"{name} dài {vn(x1 - x0, 1)} mm, bàn cắt chỉ dài {vn(table or 0, 1)} mm. "
            "Hãy tăng chiều dài bàn cắt.",
        )
    return data


def propose(data, settings):
    """Kits of every size for one marker, in proportion to the order."""
    order, limits = data["order"], settings.given()
    kits = min(limits.get("max_sets", KITS), sum(order.values()))
    if limits.get("max_length"):
        # The same cautious efficiency as core.plan for a marker that must fit.
        margin = settings.margin
        room = 0.75 * limits["max_length"] * (data["W"] - margin.bottom - margin.top)
        kits = max(1, min(kits, int(room / max(kit_areas(data).values()))))
    if kits < len(order):
        first = sorted(order, key=order.get, reverse=True)[:kits]
        return {s: int(s in first) for s in order}
    return ratio_for(order, kits)


def suggest(data, settings, ratio=None, rate=None):
    """What to propose for everything the user left empty, worked out anew from what was
    typed: the limits of a plan, or the kits and the length of a single marker."""
    mode, margin = settings.mode, settings.margin.model_dump()
    limits = settings.given()
    most = reach(ALGORITHM, data, limits, margin) or MAX_SETS
    ratio = ratio or propose(data, settings)
    return dict(
        ratio=ratio,
        length=math.ceil(reckon(data, ratio, mode, margin, rate) / ROUND) * ROUND,
        limits=advise(data, limits, mode, margin, rate, most),
    )


# --- Checking ---------------------------------------------------------------


def grouped(result):
    out = defaultdict(list)
    for p in result["placements"]:
        out[p["marker_id"]].append(p)
    return out


def missing(data, items):
    """Pieces that the kits present on a marker still lack."""
    have, size = defaultdict(Counter), {}
    for p in items:
        have[p["set_id"]][p["piece_id"]] += 1
        size.setdefault(p["set_id"], p["size"])
    return [
        dict(set_id=k, size=size[k], piece_id=p["id"], count=p["quantity"] - got)
        for k in sorted(have)
        for p in data["pieces"]
        if p["size"] == size[k] and (got := have[k][p["id"]]) < p["quantity"]
    ]


def faults(data, items, rules):
    """Positions of the pieces that are out of place, turned wrongly or overlapping."""
    bad, polygons = set(), []
    for i, p in enumerate(items):
        found, _ = check_marker(data, [p], **rules)
        if any("thiếu" not in e for e in found):
            bad.add(i)
        polygons.append(sh.Polygon(p["vertices"]))
    for pair in overlaps(polygons, rules["margin"]["gap"]):
        bad.update(pair)
    return sorted(bad)


def examine(data, result, settings, whole=True, ratios=None):
    """Errors of a result, what to mark on every marker, and the eight indicators.

    A single marker (`whole` false) does not have to cover the order."""
    rules, limits = settings.rules(), settings.given()
    shape = "Cấu trúc tệp kết quả chưa đúng. Cần hai danh sách markers và placements."
    empty = dict(errors=[shape], markers=[], metrics=None)
    judged = data
    try:
        if not whole:
            made = Counter(
                {p["set_id"]: p["size"] for p in result["placements"]}.values()
            )
            pieces = [p for p in data["pieces"] if p["size"] in made]
            judged = {**data, "order": dict(made), "pieces": pieces}
            limits.pop("max_sets", None)
        errors = validate(judged, result, limits=limits, **rules)
        if any("chỉ được có" in e for e in errors):
            return {**empty, "errors": errors}
        items, areas = grouped(result), {}
        for p in data["pieces"]:
            areas[p["id"], p["size"]] = sh.Polygon(p["vertices"]).area
        markers = []
        for m in result["markers"]:
            mid = m["marker_id"]
            mine = items.get(mid, [])
            length = marker_length(mine) if mine else 0
            used = sum(areas.get((p["piece_id"], p["size"]), 0) for p in mine)
            count = Counter({p["set_id"]: p["size"] for p in mine}.values())
            for s, n in ((ratios or {}).get(str(mid)) or {}).items():
                if count[s] < n:
                    errors.append(f"Sơ đồ {mid}: thiếu hẳn {n - count[s]} bộ cỡ {s}.")
            markers.append(
                dict(
                    marker_id=mid,
                    ratio=dict(count),
                    length=length / 1000,
                    efficiency=100 * used / (length * data["W"]) if length > 0 else 0,
                    bad=faults(data, mine, rules),
                    missing=missing(data, mine),
                    errors=[e for e in errors if e.startswith(f"Sơ đồ {mid}:")],
                )
            )
    except (AttributeError, IndexError, KeyError, TypeError, ValueError):
        return empty
    return dict(
        errors=errors,
        markers=markers,
        metrics=None if errors else metrics(judged, result, 0),
    )


def export(data, result, settings, whole=True):
    """The result file as text. It is read back and checked before anyone gets it."""
    pick = ("marker_id", "set_id", "size", "piece_id")
    markers = [
        dict(marker_id=m["marker_id"], spreads=m["spreads"] if whole else [1])
        for m in result["markers"]
    ]
    rows = []
    for p in result["placements"]:
        head = json.dumps({k: p[k] for k in pick}, ensure_ascii=False)[:-1]
        path = ", ".join(f"[{x + 0:.6f}, {y + 0:.6f}]" for x, y in p["vertices"])
        rows.append(f'{head}, "vertices": [{path}]}}')
    text = (
        '{"markers": '
        + json.dumps(markers)
        + ',\n "placements": [\n  '
        + ",\n  ".join(rows)
        + "\n]}\n"
    )
    errors = examine(data, json.loads(text), settings, whole)["errors"]
    if errors:
        raise DataError("Chưa xuất được. " + " ".join(errors[:3]))
    return text


# --- Editing by hand --------------------------------------------------------


def nudge(data, items, index, settings, slide=False):
    """Move one piece out of its neighbours, or slide it left until it touches one.

    Nobody can drop a piece on a line of 0.01 mm by hand. Returns None when no place
    is free near the piece."""
    piece = sh.Polygon(items[index]["vertices"])
    x0, y0, x1, y1 = piece.bounds
    low, high = settings.margin.bottom, data["W"] - settings.margin.top
    end = settings.limits.max_length or math.inf
    gap = settings.margin.gap
    core = sh.buffer(piece, -TOL / 5, join_style="mitre")
    if gap:  # everything nearer than the gap is in the way
        core = sh.buffer(piece, gap - TOL / 5, quad_segs=32)
    others = [sh.Polygon(p["vertices"]) for i, p in enumerate(items) if i != index]
    tree = sh.STRtree(others)

    def free(dx, dy):
        if x0 + dx < 0 or x1 + dx > end or y0 + dy < low or y1 + dy > high:
            return False
        moved = sh.transform(core, lambda v: v + (dx, dy))
        return not len(tree.query(moved, predicate="intersects"))

    def edge(clear, blocked):
        """The last free offset between two, to a thousandth of a millimetre."""
        a, b = np.array(clear, float), np.array(blocked, float)
        while np.abs(a - b).max() > TOL / 10:
            mid = (a + b) / 2
            if free(*mid):
                a = mid
            else:
                b = mid
        return a

    # Bring the piece back on the cloth first.
    dx = max(0, -x0) - max(0, x1 - end)
    dy = max(0, low - y0) - max(0, y1 - high)
    at = np.array([dx, dy], float)
    if not free(*at):
        at = None
        turn = np.linspace(0, 2 * math.pi, 32, endpoint=False)
        rays = np.stack([np.cos(turn), np.sin(turn)], 1)
        for r in np.arange(2, 122, 2.0):
            found = [
                edge((dx, dy) + r * ray, (dx, dy) + (r - 2) * ray)
                for ray in rays
                if free(*((dx, dy) + r * ray))
            ]
            if found:
                at = min(found, key=lambda v: np.hypot(v[0] - dx, v[1] - dy))
                break
    if at is None:
        return None
    if slide:
        step = np.array([2.0, 0])
        while free(*(at - step)):
            at = at - step
        at = edge(at, at - step)
    return [
        [round(x + float(at[0]), 5), round(y + float(at[1]), 5)]
        for x, y in items[index]["vertices"]
    ]


# --- Background jobs --------------------------------------------------------


def named(ratio):
    return " ".join(f"{s}{ratio[s]}" for s in in_order(ratio) if ratio[s])


def prepare():
    """Compile now, so that the first marker does not wait for it."""
    for name in {"start", ALGORITHM}:
        build(name)


def solver():
    """The chosen algorithm. Where it finds no valid marker in its time, the starting
    solver lays one, so that a single hard marker does not cost a whole plan."""
    main, spare = algorithm(ALGORITHM), algorithm("start")
    if ALGORITHM == "start":
        return main

    def nest(data, ratio, mode, *, seconds, cancel=None, start=None, **more):
        old = {"start": start} if start and goes_on(main) else {}
        items = main(data, ratio, mode, seconds=seconds, cancel=cancel, **old, **more)
        if items or (cancel and cancel()):
            return items
        short = max(2, 0.3 * seconds)
        return spare(data, ratio, mode, seconds=short, cancel=cancel, **more)

    return nest


def solve_marker(data, settings, ratio, locks, seconds, tell, cancel, start=None):
    """One marker of known kits. `tell` receives every better layout. `start` is the
    marker on the screen, which may have been changed by hand."""
    limits, rules = settings.given(), settings.rules()

    def show(best):
        tell(live=dict(ratio=ratio, **best))

    out = run(
        solver(),
        data,
        ratio,
        max_length=limits.get("max_length"),
        locks=locks,
        seconds=seconds,
        report=show,
        cancel=cancel,
        start=start,
        **rules,
    )
    if not out["ok"]:
        if cancel():
            raise DataError("Đã dừng trước khi có sơ đồ đủ bộ.")
        hint = "Tăng thời gian tính hoặc giảm số bộ."
        if limits.get("max_length"):
            hint = "Tăng chiều dài bàn cắt, giảm số bộ hoặc tăng thời gian tính."
        if locks:
            hint = "Mở khóa bớt mảnh hoặc tăng thời gian tính."
        raise DataError(f"Chưa xếp được {named(ratio)} thành sơ đồ hợp lệ. {hint}")
    result = dict(
        markers=[dict(marker_id=1, spreads=[1])],
        placements=[dict(marker_id=1, **p) for p in out["placements"]],
    )
    report = examine(data, result, settings, whole=False)
    if report["errors"]:
        raise DataError("Sơ đồ chưa hợp lệ. " + " ".join(report["errors"][:2]))
    return dict(result=result, report=report)


def so_far(data, settings, known):
    """The best whole plans out of the markers that are there, without nesting anything.
    Every plan has gone through check.py. Empty while the order cannot be covered yet."""
    make = composer(ALGORITHM)
    if not make or not known:
        return []
    plans = make(data, known, settings.given(), count=PLANS, **settings.rules())
    for p in plans:
        for row in p["result"]["placements"]:
            row["vertices"] = [[round(x, 6), round(y, 6)] for x, y in row["vertices"]]
    return plans


def polished(plans, limits, seconds):
    """What the web shows of each plan next to its markers."""
    for p in plans:
        p["metrics"]["minutes"] = seconds / 60
        kits = [sum(m["ratio"].values()) for m in p["metrics"]["markers"]]
        p["suggested"]["max_sets"] = limits.get("max_sets") or max(kits)
        del p["errors"]
    return plans


def solve_plan(data, settings, seconds, tell, cancel, known=None):
    """The plans of `planned`. Meanwhile the best whole plans so far are told now and then,
    as `kept`: they are the result when this machine does not come to its end."""
    begin, over = time.monotonic(), threading.Event()
    done = {} if known is None else known

    def put_aside():
        best, many, seen, wait = math.inf, 0, {}, FIRST
        while not over.wait(wait):
            wait, fresh = AGAIN, dict(done)
            if fresh.keys() == seen.keys() and all(fresh[k] is seen[k] for k in fresh):
                continue
            seen = fresh
            try:
                plans = so_far(data, settings, fresh)
            except Exception:  # the calculation itself must go on
                logging.exception("Chưa ghép được kế hoạch tạm")
                continue
            fabric = plans[0]["metrics"]["fabric"] if plans else math.inf
            if fabric < best - 1e-9 or (fabric <= best + 1e-9 and len(plans) > many):
                best, many = fabric, len(plans)
                gone = time.monotonic() - begin
                wait = max(AGAIN, seconds / 20)  # each of them is a megabyte or two
                if not over.is_set():
                    plans = polished(plans, settings.given(), gone)
                    tell(kept=dict(plans=plans, note=""))

    aside = threading.Thread(target=put_aside, daemon=True)
    aside.start()
    try:
        return planned(data, settings, seconds, tell, cancel, done)
    finally:
        over.set()
        aside.join(5)


def planned(data, settings, seconds, tell, cancel, done):
    """At least three plans when the limits allow, best first, and a note if fewer.

    `done` collects the best marker of every ratio. When the machine is taken away in
    the middle, the next one gets it back and goes on from there."""
    begin, limits, rules = time.monotonic(), settings.given(), settings.rules()
    own = planner(ALGORITHM, data, limits, rules["margin"])
    nest, steps = algorithm(ALGORITHM) if own else solver(), []

    def step(ratio):
        for s in steps:
            if key_of(s["ratio"]) == key_of(ratio):
                return s
        steps.append(dict(ratio=ratio, state="wait", length=None, efficiency=None))
        return steps[-1]

    for key, items in done.items():
        row = step(dict(key))
        length = marker_length(items)
        area = sum(kit_areas(data)[s] * n for s, n in key)
        row.update(length=length / 1000, efficiency=100 * area / length / data["W"])
        row["state"] = "done"

    def watched(inner, ratio, mode, report=None, start=None, seed=None, **more):
        """The solver, with its progress shown and a result kept for the next round.
        With a `seed`, the same marker is wanted once more, laid in another way."""
        key, row = key_of(ratio), step(ratio)
        if key in done and not start and seed is None:
            return done[key]
        if seed is not None:
            more["seed"] = seed
        row["state"] = "run"
        tell(steps=steps)
        area = sum(kit_areas(data)[s] * n for s, n in ratio.items())
        low = settings.margin.bottom
        best = row["length"] * 1000 if row["length"] else math.inf

        def show(items):
            nonlocal best
            report(items)
            if not items:
                return
            placed = [
                {**p, "vertices": [[x, y + low] for x, y in p["vertices"]]}
                for p in items
            ]
            length = marker_length(placed)
            if length >= best or check_marker(data, placed, **rules)[0]:
                return
            best, done[key] = length, items
            row.update(length=length / 1000, efficiency=100 * area / length / data["W"])
            live = dict(ratio=ratio, length=length, placements=placed)
            tell(steps=steps, live={**live, "efficiency": row["efficiency"]})

        if start and goes_on(nest):
            more["start"] = start
        items = nest(inner, ratio, mode, report=show, **more)
        show(items)
        row["state"] = "done" if best < math.inf else "fail"
        tell(steps=steps)
        return done.get(key) if seed is None else items

    def attempt(asked, budget):
        until = time.monotonic() + budget
        plans = candidates(data, asked, PLANS, rules["margin"])
        for plan in plans:
            for ratio, _ in plan:
                step(ratio)
        tell(steps=steps)
        found = make_plans(
            data,
            watched,
            asked,
            seconds=max(1, until - time.monotonic()),
            count=PLANS,
            cancel=cancel,
            plans=plans,
            **rules,
        )
        return [p for p in found if not p["errors"]]

    left = max(1, seconds - (time.monotonic() - begin))  # the first planner loads scipy
    if own:  # it tries smaller markers by itself
        rest = dict(seconds=left, count=PLANS, cancel=cancel, known=dict(done))
        found = own(data, watched, limits, **rest, **rules)
        plans = [p for p in found if not p["errors"]]
        # Stopped early, or too little time for three: core.plan always finds whole ones.
        if not plans or (len(plans) < PLANS and not cancel()):
            seen = [signature(p) for p in plans]
            more = attempt(limits, 1 if cancel() else min(20, 0.2 * seconds))
            plans += [p for p in more if signature(p) not in seen]
    else:
        plans = attempt(limits, left)
    asked = dict(limits)
    # A marker that does not fit the table takes its plan away. Try smaller markers.
    while not own and len(plans) < PLANS and not cancel():
        failed = [sum(s["ratio"].values()) for s in steps if s["state"] == "fail"]
        gone = time.monotonic() - begin
        # Markers that do not fit may have used all the time. A plan is worth a bit more.
        left = max(seconds - gone, 0.3 * seconds) if gone < 1.5 * seconds else 0
        most = min([*failed, asked.get("max_sets", MAX_SETS + 1)]) - 1
        if not failed or most < 1 or left < 2:
            break
        asked["max_sets"] = most
        known = [signature(p) for p in plans]
        plans += [p for p in attempt(asked, left) if signature(p) not in known]
    plans = sorted(plans, key=lambda p: p["metrics"]["fabric"])[:PLANS]
    if not plans:
        if cancel():
            raise DataError("Đã dừng trước khi có phương án đủ đơn hàng.")
        raise DataError(
            "Chưa có phương án nào xếp được với giới hạn đang nhập. "
            "Tăng chiều dài bàn cắt hoặc thời gian tính."
        )
    plans = polished(plans, limits, time.monotonic() - begin)
    return dict(plans=plans, note=shortage(data, plans, limits, steps, cancel()))


def signature(plan):
    return sorted(
        (key_of(m["ratio"]), sum(m["spreads"])) for m in plan["metrics"]["markers"]
    )


def shortage(data, plans, limits, steps, stopped):
    """Why there are fewer than three plans, in words the user can act on."""
    if len(plans) >= PLANS:
        return ""
    text = f"Chỉ có {len(plans)} phương án"
    if stopped:
        return f"{text} vì đã dừng trước khi giác xong các sơ đồ còn lại."
    table = limits.get("max_length")
    if any(s["state"] == "fail" for s in steps):
        where = f" trong bàn cắt {vn(table)} mm" if table else ""
        bad = ", ".join(named(s["ratio"]) for s in steps if s["state"] == "fail")
        return f"{text} vì chưa xếp được {bad}{where}."
    if limits.get("max_sets") and limits["max_sets"] < 3:
        return (
            f"{text} vì số bộ tối đa trên một sơ đồ là {limits['max_sets']}. "
            "Tăng số này để có thêm cách phối cỡ."
        )
    if table:
        return (
            f"{text} vì bàn cắt {vn(table)} mm chỉ đủ cho sơ đồ ít bộ. "
            "Tăng chiều dài bàn cắt để có thêm cách phối cỡ."
        )
    total = sum(data["order"].values())
    return f"{text} vì đơn hàng chỉ có {vn(total)} sản phẩm."


__all__ = [
    "ALGORITHM",
    "MAX_LAYERS",
    "Settings",
    "solve_marker",
    "solve_plan",
    "suggest",
]

"""Plan again when the order changes while the table is already cutting.

The ticket says what has been cut and what is on the table now. Those spreads never
change. Only the rest is planned again, in up to three ways that can be compared. Every
way passes core/check.py twice: the rest alone, and together with what stays."""

import math
import time
from collections import Counter

import numpy as np
from pydantic import Field, StrictInt
from scipy.optimize import Bounds, LinearConstraint, milp

from .check import check_marker, marker_length, validate
from .data import DataError, in_order, kit_areas, need
from .jobs import Limits, Settings, Strict, named, ready, solve_plan
from .metrics import figures, metrics
from .plan import MAX_LAYERS, split

NEAR = 0.005  # cloth this close counts as equal, then fewer changed spreads win
TITLES = {
    "keep": "Giữ và điều chỉnh",
    "mix": "Kết hợp",
    "full": "Tối ưu lại phần còn lại",
    "stop": "Không cắt thêm",
}


class Change(Strict):
    """What the customer or the table asks for now."""

    order: dict[str, StrictInt]
    limits: Limits = Limits()

    def wanted(self):
        for s, n in self.order.items():
            need(s.strip(), "Có cỡ trong đơn mới chưa có tên.")
            need(0 <= n <= 1_000_000, f"Số lượng cỡ {s} phải là số không âm.")
        order = {s: self.order[s] for s in in_order(self.order) if self.order[s]}
        need(order, "Đơn hàng mới chưa có sản phẩm nào.")
        return order


class Again(Change):
    seconds: float = Field(40, ge=2, le=600)


class Apply(Strict):
    job: str = Field(max_length=64)
    plan: StrictInt = Field(ge=0)
    revision: StrictInt = Field(ge=0)


# --- What the table has made --------------------------------------------------


def status_of(state, spread):
    if spread["id"] in state["completed"]:
        return "done"
    return "doing" if spread["id"] in state["started"] else "pending"


def made(state, status):
    """Products by size: kits of the size on one layer, times the layers."""
    ratio = {m["marker_id"]: m["ratio"] for m in state["markers"]}
    out = Counter()
    for t in state["spreads"]:
        if status_of(state, t) == status:
            for s, n in ratio[t["marker_id"]].items():
                out[s] += n * t["layers"]
    return out


def tally(state, order=None):
    """The order against the table, by size. Nothing here is ever negative."""
    order = state["order"] if order is None else order
    done, doing, waiting = (made(state, k) for k in ("done", "doing", "pending"))
    first = state["versions"][0]["order"]
    rows = []
    for s in in_order({*first, *state["order"], *order, *done, *doing, *waiting}):
        want, fixed = order.get(s, 0), done[s] + doing[s]
        row = dict(
            size=s,
            first=first.get(s, 0),
            now=state["order"].get(s, 0),
            order=want,
            done=done[s],
            doing=doing[s],
            pending=waiting[s],
            need=max(0, want - fixed),
            surplus=max(0, fixed - want),
        )
        if any(v for k, v in row.items() if k != "size"):
            rows.append(row)
    total = {k: sum(r[k] for r in rows) for k in rows[0] if k != "size"}
    return dict(sizes=rows, total=total)


def production(state):
    """Everything the planner sees about a ticket, without the drawings."""
    return dict(
        name=state["name"],
        revision=state["revision"],
        version=state["version"],
        versions=state["versions"],
        W=state["W"],
        mode=state["mode"],
        margin=state["margin"],
        cloth=state["cloth"],
        limits=state["settings"]["limits"],
        angles=state["settings"]["angles"],
        available=state["sizes"],
        markers=state["markers"],
        spreads=[{**t, "status": status_of(state, t)} for t in state["spreads"]],
        tally=tally(state),
        fabric=state["fabric"],
        efficiency=state["efficiency"],
        issue=state["issue"],
        issueAt=state["issueAt"],
        flaws=state["flaws"],
        recuts=[{k: v for k, v in r.items() if k != "items"} for r in state["recuts"]],
        expires=state["expires"],
    )


# --- What can stay --------------------------------------------------------------


def settings_of(state, limits):
    """The rules of the ticket with the new limits. Cloth that was measured narrower
    than the order takes its missing strip off the top."""
    margin = dict(state["margin"])
    if state["cloth"]:
        margin["top"] = max(margin["top"], state["W"] - state["cloth"]["width"])
    angles = state["settings"]["angles"]
    return Settings(mode=state["mode"], angles=angles, margin=margin, limits=limits)


def pattern(stored):
    return [*stored["patterns"], *stored.get("spare", [])]


def by_marker(placements):
    out = {}
    for p in placements:
        out.setdefault(p["marker_id"], []).append(p)
    return out


def unfit(data, marker, items, settings):
    """Why a marker of the ticket may not be spread again, or an empty string."""
    limits = settings.given()
    if limits.get("max_length") and marker_length(items) > limits["max_length"] + 0.01:
        return "Dài hơn bàn cắt mới"
    if limits.get("max_sets") and sum(marker["ratio"].values()) > limits["max_sets"]:
        return "Vượt số bộ tối đa"
    if check_marker(data, items, **settings.rules())[0]:
        return "Không vừa khổ vải đang dùng"
    return ""


def assess(state, stored, change):
    """The rest of the order, and the markers of the ticket that may be used for it."""
    order, settings = change.wanted(), settings_of(state, change.limits)
    left = {r["size"]: r["need"] for r in tally(state, order)["sizes"] if r["need"]}
    data = dict(W=state["W"], order=left, pieces=pattern(stored))
    if left:
        # Sizes without a pattern and pieces that can never fit are named here.
        data = ready(data, settings)
    items = by_marker(stored["placements"])
    everything = dict(W=state["W"], pieces=pattern(stored))
    why = {
        m["marker_id"]: unfit(everything, m, items[m["marker_id"]], settings)
        for m in state["markers"]
    }
    return order, settings, data, why


def impact(state, stored, change):
    """What a change does before anything is solved."""
    order, settings, data, why = assess(state, stored, change)
    most = settings.given().get("max_layers", math.inf)
    ratio = {m["marker_id"]: m["ratio"] for m in state["markers"]}
    rows = []
    for t in state["spreads"]:
        status, note = status_of(state, t), ""
        if status == "pending":
            gone = [s for s in ratio[t["marker_id"]] if not data["order"].get(s)]
            note = why[t["marker_id"]]
            if not note and t["layers"] > most:
                note = "Vượt số lớp tối đa"
            if not note and gone:
                note = f"Cỡ {', '.join(gone)} không cần cắt thêm"
        rows.append(dict(id=t["id"], status=status, fits=not note, why=note))
    return dict(tally=tally(state, order), spreads=rows, need=data["order"])


def keep(markers, tables, left, area, most):
    """Use the markers of the ticket again without cutting too much of any size.

    A small integer programme: waiting spreads that stay exactly as they are count
    most, then extra layers of a known marker. Returns the ids of the spreads that stay
    and the extra layers of each marker."""
    sizes, m, t = list(left), len(markers), len(tables)
    if not m:
        return [], {}
    at = {k["marker_id"]: i for i, k in enumerate(markers)}
    kit = np.array([[k["ratio"].get(s, 0) for s in sizes] for k in markers], float)
    size = np.array([sum(area[s] * n for s, n in k["ratio"].items()) for k in markers])
    whole = sum(area[s] * n for s, n in left.items())
    # Layers of each marker, which spreads stay, and whether a marker gets new spreads.
    n = m + t + m
    gain = np.concatenate(
        [
            0.5 * size,
            [0.5 * size[at[k["marker_id"]]] * k["layers"] for k in tables],
            np.full(m, -0.015 * whole),
        ]
    )
    big = sum(left.values())
    stay = np.zeros((m, n))
    extra = np.zeros((m, n))
    for i in range(m):
        stay[i, i], extra[i, i], extra[i, m + t + i] = -1, 1, -big
    for j, k in enumerate(tables):
        stay[at[k["marker_id"]], m + j] = k["layers"]
        extra[at[k["marker_id"]], m + j] = -k["layers"]
    counted = np.hstack([kit.T, np.zeros((len(sizes), t + m))])
    out = milp(
        -gain / whole,
        constraints=[
            LinearConstraint(counted, ub=[left[s] for s in sizes]),
            LinearConstraint(stay, ub=0),
            LinearConstraint(extra, ub=0),
        ],
        integrality=np.ones(n),
        bounds=Bounds(0, [*[big] * m, *[1] * (t + m)]),
        options=dict(time_limit=5),
    )
    if out.x is None:
        return [], {}
    x = np.rint(out.x).astype(int)
    kept = [k["id"] for j, k in enumerate(tables) if x[m + j]]
    layers = {k["marker_id"]: int(x[i]) for i, k in enumerate(markers)}
    for k in tables:
        if k["id"] in kept:
            layers[k["marker_id"]] -= k["layers"]
    return kept, {k: v for k, v in layers.items() if v > 0}


# --- The ways to go on ------------------------------------------------------------


def cloth_of(state, *status):
    long = {m["marker_id"]: m["length"] for m in state["markers"]}
    return sum(
        long[t["marker_id"]] * t["layers"]
        for t in state["spreads"]
        if status_of(state, t) in status
    )


def next_ids(state):
    """Numbers are never used twice, also not those of plans that were replaced."""
    old = [t for v in state["versions"] for t in v["spreads"]]
    return max(t["marker_id"] for t in old) + 1, max(t["id"] for t in old) + 1


def option(kind, state, stored, data, settings, kept, extra, plan, seconds):
    """One way to finish the order, checked and measured. None when it is not valid."""
    limits = settings.given()
    most = limits.get("max_layers") or MAX_LAYERS
    marker_id, _ = next_ids(state)
    waiting = [t for t in state["spreads"] if status_of(state, t) == "pending"]
    tables = [dict(t) for t in waiting if t["id"] in kept]
    for mid, layers in extra.items():
        tables += [dict(id=None, marker_id=mid, layers=n) for n in split(layers, most)]
    used, items = {t["marker_id"] for t in tables}, []
    items += [p for p in stored["placements"] if p["marker_id"] in used]
    if plan:
        fresh = by_marker(plan["result"]["placements"])
        for m in plan["result"]["markers"]:
            items += [{**p, "marker_id": marker_id} for p in fresh[m["marker_id"]]]
            tables += [
                dict(id=None, marker_id=marker_id, layers=n) for n in m["spreads"]
            ]
            marker_id += 1
    spreads = {}
    for t in tables:
        spreads.setdefault(t["marker_id"], []).append(t["layers"])
    result = dict(
        markers=[dict(marker_id=i, spreads=n) for i, n in spreads.items()],
        placements=items,
    )
    if validate(data, result, limits=limits, **settings.rules()):
        return None
    numbers = metrics(data, result, seconds) if tables else None
    fabric = numbers["fabric"] if numbers else 0.0
    spent = cloth_of(state, "done", "doing")
    old = {m["marker_id"] for m in state["markers"]}
    return dict(
        kind=kind,
        title=TITLES[kind],
        result=result,  # the rest of the order, in the format of the exam
        metrics=numbers,
        tables=tables,  # with the numbers of the spreads that stay
        kept=sorted(kept),
        replaced=sorted(t["id"] for t in waiting if t["id"] not in kept),
        compare=dict(
            fabric=fabric,
            total=spent + fabric,
            change=spent + fabric - state["fabric"],
            efficiency=numbers["efficiency"] if numbers else None,
            new_markers=len(spreads.keys() - old),
            markers=len(spreads),
            spreads=len(tables),
            kept=len(kept),
            changed=len(waiting) - len(kept),
            added=len(tables) - len(kept),
            seconds=seconds,
        ),
    )


def signature(o):
    ratio = {
        m["marker_id"]: m["ratio"] for m in (o["metrics"] or {}).get("markers", ())
    }
    return sorted(
        (sorted(ratio[t["marker_id"]].items()), t["layers"], t["id"] or 0)
        for t in o["tables"]
    )


def advise(plans):
    """Least cloth. Among those within half a percent, the one that changes least."""
    least = min(p["compare"]["fabric"] for p in plans)
    good = [
        i for i, p in enumerate(plans) if p["compare"]["fabric"] <= least * (1 + NEAR)
    ]
    return min(
        good,
        key=lambda i: (plans[i]["compare"]["changed"], plans[i]["compare"]["fabric"]),
    )


def solve(state, stored, change, seconds, tell, cancel):
    """All ways that could be found in the time, and which one is advised."""
    begin = time.monotonic()
    order, settings, data, why = assess(state, stored, change)
    left, notes = data["order"], []
    head = (state, stored, data, settings)
    if not left:
        plans = [option("stop", *head, [], {}, None, 0.0)]
        return dict(plans=plans, best=0, note="", order=order)
    area, most = kit_areas(data), settings.given().get("max_layers", math.inf)
    markers = [
        m
        for m in state["markers"]
        if not why[m["marker_id"]] and all(left.get(s) for s in m["ratio"])
    ]
    waiting = [t for t in state["spreads"] if status_of(state, t) == "pending"]

    def reuse(some):
        ids = {m["marker_id"] for m in some}
        tables = [t for t in waiting if t["marker_id"] in ids and t["layers"] <= most]
        kept, extra = keep(some, tables, left, area, most)
        layers = Counter(extra)
        for t in tables:
            if t["id"] in kept:
                layers[t["marker_id"]] += t["layers"]
        rest = dict(left)
        for m in some:
            for s, n in m["ratio"].items():
                rest[s] -= n * layers[m["marker_id"]]
        return kept, extra, {s: n for s, n in rest.items() if n}

    tasks = []
    if markers:
        kept, extra, rest = reuse(markers)
        if kept or extra:
            tasks.append(("keep", kept, extra, rest, 1))
        # Weighted by cloth, so that a short poor marker does not lower the bar.
        long = [m["length"] for m in markers]
        mean = np.average([m["efficiency"] for m in markers], weights=long)
        good = [m for m in markers if m["efficiency"] >= mean]
        if len(good) < len(markers):
            kept, extra, rest = reuse(good)
            if rest and (kept or extra):
                tasks.append(("mix", kept, extra, rest, 1))
    if not tasks:
        notes.append("Không có sơ đồ cũ nào dùng lại được cho phần còn lại.")
    tasks.append(("full", [], {}, left, 2))

    plans, past = [], []

    def told(**news):
        if "steps" in news:
            news["steps"] = past + news["steps"]
        # Whole plans put aside there cover a part of this order only.
        news.pop("kept", None)
        if news:
            tell(**news)

    for i, (kind, kept, extra, rest, share) in enumerate(tasks):
        if cancel():
            notes.append("Đã dừng trước khi tính xong mọi phương án.")
            break
        since, plan = time.monotonic(), None
        if rest:
            weights = [t[4] for t in tasks[i:] if t[3]]
            budget = (begin + seconds - since) * share / sum(weights)
            steps = []

            def follow(steps=steps, **news):
                steps[:] = news.get("steps", steps)
                told(**news)

            try:
                part = {**data, "order": rest}
                pieces = [p for p in data["pieces"] if p["size"] in rest]
                part["pieces"] = pieces
                found = solve_plan(part, settings, max(2, budget), follow, cancel)
                plan = found["plans"][0]
            except DataError as e:
                notes.append(f"{TITLES[kind]}: {e}")
            past += steps
            if not plan:
                continue
        took = time.monotonic() - since
        made_ = option(kind, *head, kept, extra, plan, took)
        if made_ and signature(made_) not in map(signature, plans):
            plans.append(made_)
    if not plans:
        raise DataError(" ".join(notes) or f"Chưa xếp được {named(left)}.")
    return dict(plans=plans, best=advise(plans), note=" ".join(notes), order=order)


# --- Putting a way into the ticket ------------------------------------------------


def merged(state, stored, chosen, order, limits, now):
    """The ticket and its drawings after the change. What was cut keeps its numbers."""
    locked = [t for t in state["spreads"] if status_of(state, t) != "pending"]
    _, number = next_ids(state)
    tables = locked + [t for t in chosen["tables"] if t["id"]]
    tables.sort(key=lambda t: t["id"])
    for t in chosen["tables"]:
        if not t["id"]:
            tables.append({**t, "id": number})
            number += 1
    known = {m["marker_id"]: m for m in (chosen["metrics"] or {}).get("markers", ())}
    known |= {m["marker_id"]: m for m in state["markers"]}
    layers = {}
    for t in tables:
        layers.setdefault(t["marker_id"], []).append(t["layers"])
    markers = [{**known[i], "spreads": layers[i]} for i in sorted(layers)]
    old = {m["marker_id"] for m in state["markers"]}
    items = [p for p in stored["placements"] if p["marker_id"] in layers]
    items += [p for p in chosen["result"]["placements"] if p["marker_id"] not in old]

    # All sizes that were really made, against what stays plus what is still needed.
    fixed = made(state, "done") + made(state, "doing")
    target = {s: max(order.get(s, 0), fixed[s]) for s in in_order({*order, *fixed})}
    data = dict(
        W=state["W"],
        order={s: n for s, n in target.items() if n},
        pieces=pattern(stored),
    )
    result = dict(
        markers=[dict(marker_id=i, spreads=n) for i, n in sorted(layers.items())],
        placements=items,
    )
    errors = validate(data, result, state["mode"])
    need(not errors, "Kế hoạch ghép chưa hợp lệ. " + " ".join(errors[:2]))
    numbers = metrics(
        {**data, "pieces": [p for p in data["pieces"] if p["size"] in data["order"]]},
        result,
        chosen["compare"]["seconds"],
    )

    def moved(at):
        """The same piece in the new list. None when its marker is gone."""
        if at is None:
            return None
        marked = stored["placements"][at]
        return next((i for i, p in enumerate(items) if p == marked), None)

    def slim(rows):
        return [
            {k: m[k] for k in ("marker_id", "ratio", "length", "efficiency")}
            for m in rows
        ]

    closed = dict(
        state["versions"][-1],
        ended=now,
        completed=state["completed"],
        started=state["started"],
        kept=chosen["kept"],
        replaced=chosen["replaced"],
    )
    fresh = dict(
        version=state["version"] + 1,
        at=now,
        order=order,
        limits=limits,
        strategy=chosen["kind"],
        title=chosen["title"],
        spreads=tables,
        markers=slim(markers),
        fabric=numbers["fabric"],
        efficiency=numbers["efficiency"],
        change=dict(
            fabric=numbers["fabric"] - state["fabric"],
            products=sum(order.values()) - sum(state["order"].values()),
        ),
    )
    new = dict(
        state,
        version=fresh["version"],
        versions=[*state["versions"][:-1], closed, fresh],
        order=order,
        settings={**state["settings"], "limits": limits},
        markers=markers,
        spreads=tables,
        fabric=numbers["fabric"],
        efficiency=numbers["efficiency"],
        pieces=len(items),
        issueAt=moved(state["issueAt"]),
        # A spoilt piece is still missing, also when its marker is not cut any more.
        flaws=[{**f, "at": moved(f["at"])} for f in state["flaws"]],
        figures=figures(numbers),
        # The three modes were compared on the order as it was before.
        modes=[],
        revision=state["revision"] + 1,
    )
    return new, {**stored, "placements": items}

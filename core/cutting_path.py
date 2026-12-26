"""The way of the knife over one finished marker: which piece next, and where to enter it.

A piece is cut in one closed line, so the knife leaves it where it came in. Only the
moves between the pieces depend on the order. The pieces themselves never move.

The drawing, the 3D film, the report and the ticket all read the routes made here, so
there is one set of numbers. Input in mm, distances in the result in m."""

import hashlib
import threading
import time
from collections import OrderedDict

import numpy as np

COLUMN = 700  # mm, the columns of the zigzag that the 3D film has always used
SECONDS = 0.6  # most time to improve one marker, and the same again for 100 pieces
ROUNDS = 40  # most attempts to leave a local optimum
SAME = 1e-6  # mm. A smaller gain is a rounding error
METHODS = {
    "file": "Thứ tự trong tệp",
    "serpentine": "Zíc zắc theo cột",
    "nearest": "Chi tiết gần nhất",
    "two_opt": "Gần nhất + 2-opt",
}

kept: OrderedDict[str, dict] = OrderedDict()
KEEP = 256
lock = threading.Lock()


def outlines(items):
    return [np.asarray(p["vertices"], float) for p in items]


def perimeter(v):
    return float(np.hypot(*(np.roll(v, -1, 0) - v).T).sum())


def far(points, at):
    return np.hypot(points[:, 0] - at[0], points[:, 1] - at[1])


# --- Orders -----------------------------------------------------------------


def serpentine(shapes):
    """Column by column, up one and down the next: what the film did before."""
    keys = []
    for i, v in enumerate(shapes):
        x, y = (v.min(0) + v.max(0)) / 2
        column = int(x // COLUMN)
        keys.append((column, -y if column % 2 else y, i))
    return [i for *_, i in sorted(keys)]


def enter(shapes, order, start):
    """Each piece at the corner next to where the knife already is."""
    at, out = np.asarray(start, float), []
    for i in order:
        k = int(far(shapes[i], at).argmin())
        out.append(k)
        at = shapes[i][k]
    return out


def nearest(shapes, start):
    """Always the piece with the closest corner. Of equal ones, the first in the file."""
    points = np.concatenate(shapes)
    owner = np.repeat(np.arange(len(shapes)), [len(v) for v in shapes])
    first = np.cumsum([0, *(len(v) for v in shapes)])
    at, free = np.asarray(start, float), np.ones(len(points), bool)
    order, entry = [], []
    for _ in shapes:
        k = int(np.where(free, far(points, at), np.inf).argmin())
        i = int(owner[k])
        order.append(i)
        entry.append(k - int(first[i]))
        free[owner == i] = False
        at = points[k]
    return order, entry


def best_entries(shapes, order, start, end):
    """The best corner of every piece for a fixed order, exactly, by dynamic
    programming over all corners."""
    cost, back = far(shapes[order[0]], start), []
    for a, b in zip(order, order[1:], strict=False):
        p, q = shapes[a], shapes[b]
        way = cost + np.hypot(
            q[:, None, 0] - p[None, :, 0], q[:, None, 1] - p[None, :, 1]
        )
        pick = way.argmin(1)
        back.append(pick)
        cost = way[np.arange(len(q)), pick]
    if end is not None:
        cost = cost + far(shapes[order[-1]], end)
    k = int(cost.argmin())
    entry = [k]
    for pick in reversed(back):
        k = int(pick[k])
        entry.append(k)
    return entry[::-1], float(cost.min())


def improve_order(points, order, start, end, until):
    """2-opt, and moves of one to three pieces, until neither shortens the way.

    `points` holds the entry corner of every piece. An open way ends at a place that is
    free to reach from anywhere."""
    n = len(order)
    if n < 2:
        return order
    nodes = np.vstack([points, start, start if end is None else end])
    way = np.hypot(*(nodes[:, None] - nodes[None]).transpose(2, 0, 1))
    if end is None:
        way[n + 1] = way[:, n + 1] = 0
    t = np.array([n, *order, n + 1])
    row, col = np.arange(1, n + 1)[:, None], np.arange(1, n + 1)[None]
    while time.monotonic() < until:
        d = way[np.ix_(t, t)]
        step = d[np.arange(n + 1), np.arange(1, n + 2)]  # from t[k] to t[k + 1]
        # Turn t[i..j] around.
        gain = d[row - 1, col] + d[row, col + 1] - step[row - 1] - step[col]
        gain[col <= row] = 0
        turns = apart(gain)
        best, move = sum(g for g, *_ in turns), None
        for k in range(1, min(3, n - 1) + 1):
            i = np.arange(1, n - k + 2)[:, None]  # the first piece that moves
            j = np.arange(n + 1)[None]  # it goes between t[j] and t[j + 1]
            last = i + k - 1
            free = step[i - 1] + step[last] - d[i - 1, last + 1]
            inside = (j >= i - 1) & (j <= last)
            for turned in (False, True):
                a, b = (last, i) if turned else (i, last)
                gain = d[j, a] + d[b, j + 1] - step[j] - free
                gain[inside] = 0
                at = int(gain.argmin())
                if gain.flat[at] < best:
                    best = float(gain.flat[at])
                    move = (k, at // (n + 1) + 1, at % (n + 1), turned)
        if best > -SAME:
            break
        if move is None:
            for _, i, j in turns:
                t[i : j + 1] = t[i : j + 1][::-1].copy()
        else:
            k, i, j, turned = move
            some = t[i : i + k][:: -1 if turned else 1].copy()
            rest = np.delete(t, np.s_[i : i + k])
            t = np.insert(rest, j + 1 if j < i else j + 1 - k, some)
    return [int(k) for k in t[1:-1]]


def apart(gain):
    """The best turns that do not touch each other, so that all of them count at once."""
    flat = gain.ravel()
    some = np.argpartition(flat, min(60, flat.size - 1))[:60]
    out = []
    for at in some[np.argsort(flat[some], kind="stable")]:
        i, j = int(at) // len(gain) + 1, int(at) % len(gain) + 1
        if flat[at] > -SAME:
            break
        if all(j + 1 < a or b + 1 < i for _, a, b in out):
            out.append((float(flat[at]), i, j))
    return out


def polish(shapes, order, start, end, until):
    """The order and the entries in turn. Each step only ever shortens the way."""
    entry, cost = best_entries(shapes, order, start, end)
    while time.monotonic() < until:
        points = np.empty((len(shapes), 2))
        for i, k in zip(order, entry, strict=True):
            points[i] = shapes[i][k]
        order2 = improve_order(points, order, start, end, until)
        entry2, cost2 = best_entries(shapes, order2, start, end)
        if cost2 > cost - SAME:
            break
        order, entry, cost = order2, entry2, cost2
    return order, entry, cost


def two_opt(shapes, seeds, start, end, seconds, cancel):
    """From the zigzag and from the nearest piece, then from a few broken-up versions of
    the best way. The same marker gives the same answer unless the time runs out."""
    until, rng = time.monotonic() + seconds, np.random.default_rng(1)
    best = min(
        (polish(shapes, o, start, end, until) for o in seeds), key=lambda r: r[2]
    )
    n = len(shapes)
    for _ in range(ROUNDS if n >= 8 else 0):
        if time.monotonic() > until or (cancel and cancel()):
            break
        # Swap two neighbouring stretches, which no single 2-opt move can do.
        i = int(rng.integers(0, n - 3))
        a, b, c = sorted(rng.choice(np.arange(i, min(n, i + 40)) + 1, 3, replace=False))
        o = best[0]
        tried = polish(shapes, [*o[:a], *o[b:c], *o[a:b], *o[c:]], start, end, until)
        if tried[2] < best[2] - SAME:
            best = tried
    return best[:2]


# --- Measuring --------------------------------------------------------------


def idle_of(shapes, order, entry, start, end):
    """Length of all moves that do not cut, in mm."""
    stops = [start, *(shapes[i][k] for i, k in zip(order, entry, strict=True))]
    if end is not None:
        stops.append(end)
    stops = np.asarray(stops, float)
    return float(np.hypot(*(stops[1:] - stops[:-1]).T).sum())


def reduction(before, after):
    """In percent of `before`. A way without idle moves cannot get shorter."""
    return 100 * (before - after) / before if before > SAME / 1000 else 0.0


def route(shapes, method, order, entry, start, end, seconds):
    cut = sum(map(perimeter, shapes)) / 1000
    idle = idle_of(shapes, order, entry, start, end) / 1000
    return dict(
        method=method,
        name=METHODS[method],
        order=order,  # positions in the marker, in cutting order
        entry=entry,  # the corner where each of them is entered and left
        cut=cut,
        idle=idle,
        total=cut + idle,
        seconds=seconds,
    )


def key_of(shapes, start, back):
    h = hashlib.sha256(repr((tuple(map(float, start)), bool(back))).encode())
    for v in shapes:
        h.update(str(len(v)).encode() + v.tobytes())
    return h.hexdigest()


def solve(items, start=(0, 0), back=False, seconds=None, cancel=None):
    """All routes of one marker. `best` is the shortest one, and the zigzag unless
    another one is really shorter."""
    shapes = outlines(items)
    start = np.asarray(start, float)
    end = start if back else None
    key = key_of(shapes, start, back)
    with lock:
        if key in kept:
            kept.move_to_end(key)
            return kept[key]
    routes = {}
    if seconds is None:
        seconds = SECONDS * (1 + min(len(shapes), 400) / 100)

    def add(method, make):
        begin = time.monotonic()
        order, entry = make()
        routes[method] = route(
            shapes, method, order, entry, start, end, time.monotonic() - begin
        )

    plain, zigzag = list(range(len(shapes))), serpentine(shapes)
    add("serpentine", lambda: (zigzag, enter(shapes, zigzag, start)))
    add("nearest", lambda: nearest(shapes, start))
    seeds = [zigzag, routes["nearest"]["order"]]
    add("two_opt", lambda: two_opt(shapes, seeds, start, end, seconds, cancel))
    add("file", lambda: (plain, enter(shapes, plain, start)))
    before = routes["serpentine"]["idle"]
    for r in routes.values():
        r["reduction"] = reduction(before, r["idle"])
    best = min(routes.values(), key=lambda r: r["idle"])["method"]
    if routes[best]["idle"] > before - SAME / 1000:
        best = "serpentine"
    out = dict(
        key=key,
        start=[float(x) for x in start],
        back=bool(back),
        pieces=len(shapes),
        routes=routes,
        best=best,
    )
    if not (cancel and cancel()):
        with lock:
            kept[key] = out
            while len(kept) > KEEP:
                kept.popitem(last=False)
    return out


def of_plan(result, start=(0, 0), back=False, cancel=None):
    """Routes of every marker, and the whole plan: the knife goes through a spread once,
    however many layers it has."""
    markers, total = [], dict(cut=0.0, before=0.0, after=0.0, spreads=0)
    for m in result["markers"]:
        items = [p for p in result["placements"] if p["marker_id"] == m["marker_id"]]
        found, times = solve(items, start, back, cancel=cancel), len(m["spreads"])
        markers.append(dict(marker_id=m["marker_id"], spreads=times, **found))
        routes = found["routes"]
        total["cut"] += times * routes["serpentine"]["cut"]
        total["before"] += times * routes["serpentine"]["idle"]
        total["after"] += times * routes[found["best"]]["idle"]
        total["spreads"] += times
    total["reduction"] = reduction(total["before"], total["after"])
    return dict(markers=markers, total=total)


def slim(found):
    """What a ticket keeps of a marker: the way to follow, and what it was before."""
    r, old = found["routes"][found["best"]], found["routes"]["serpentine"]
    keep = ("method", "order", "entry", "cut", "idle", "total")
    return dict(
        start=found["start"],
        back=found["back"],
        before=old["idle"],
        **{k: r[k] for k in keep},
    )

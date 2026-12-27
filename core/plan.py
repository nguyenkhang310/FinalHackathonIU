"""A simple reference cutting plan: size ratios, layers, spreads, exact to the order.

It searches plans of up to four small markers, and of two large ones, then falls back to
one size per marker. The layer limit costs no fabric, because one marker can be spread
several times. All plans are nested for a while, then the best one gets the time left."""

import itertools
import math
import random
import time

import numpy as np

from .check import validate
from .data import kit_areas
from .metrics import metrics
from .nest import run

MAX_SETS = 12  # proposed kits on a marker when the user gives none
SMALL = 8  # the same for plans of small markers, which nest better in the same time
LISTING = 0.8  # seconds to look for plans of small markers
FEW = 4  # sizes: with more, the plans are looked for from their layers
LEFT = 2.0  # seconds for each marker still missing when the user stops
STATES = 1000  # numbers of kits to go on with, when there are too many
TRIAL = 0.45  # share of the time to compare the plans
MAX_LAYERS = 80  # on a spread when the user gives no limit
# What to propose before anything is nested. The share of the cloth inside the margins
# that a plan covers with pieces, by mode: means over the final files.
RATE = {"one_way": 0.87, "kit_one_way": 0.89, "free": 0.9}
ENOUGH = 0.0005  # slope of waste() when there is time to press large markers
SPREAD = 0.001  # one more spread has to save this share of the fabric
ROUND = 10  # mm, a proposed table is rounded up to this


def two_markers(order, most):
    """All [(ratio, layers), ...] with at most two markers and `most` kits on each."""
    sizes, want = list(order), list(order.values())
    total = sum(want)
    for n in range(1, min(want) + 1):
        if all(q % n == 0 for q in want) and total // n <= most:
            yield [({s: q // n for s, q in order.items()}, n)]
    high = max(want)
    for first in range(math.ceil(total / (2 * most)), high + 1):
        for second in range(1, first):
            if (first + second) * most < total:
                continue
            options = []
            for q in want:
                pick = [
                    (a, (q - first * a) // second)
                    for a in range(min(most, q // first) + 1)
                    if (q - first * a) % second == 0
                    and (q - first * a) // second <= most
                ]
                if not pick:
                    break
                options.append(pick)
            else:
                for pairs in itertools.product(*options):
                    a, b = zip(*pairs, strict=True)
                    if 0 < sum(a) <= most and 0 < sum(b) <= most:
                        yield [
                            (dict(zip(sizes, a, strict=True)), first),
                            (dict(zip(sizes, b, strict=True)), second),
                        ]


def one_size(order, kits):
    """Always possible: markers that hold one size only."""
    out = []
    for s, q in order.items():
        if q >= kits:
            out.append(({s: kits}, q // kits))
        if q % kits:
            out.append(({s: q % kits}, 1))
    return out


def waste(kits, slope=0.0045):
    """Expected cloth over the area of the pieces. Fitted to 20 s runs on the final files:
    very small markers leave gaps, large ones are too hard to press in the time."""
    return 1 + 0.1 / kits + slope * kits


def estimate(plan, area, slope=0.0045):
    return sum(
        n * sum(area[s] * k for s, k in r.items()) * waste(sum(r.values()), slope)
        for r, n in plan
    )


def tidy(plan):
    """Without empty sizes and markers, and equal markers as one."""
    layers = {}
    for ratio, n in plan:
        if key := tuple((s, k) for s, k in ratio.items() if k):
            layers[key] = layers.get(key, 0) + n
    return [(dict(key), n) for key, n in layers.items()]


def small_markers(order, area, most, count):
    """Plans with one main marker and at most three others. The mains all differ."""
    end = time.monotonic() + LISTING
    total = sum(area[s] * q for s, q in order.items())
    least = min(waste(k) for k in range(1, most + 1))
    mains, best = [], {}
    for kits in itertools.product(*(range(min(most, q) + 1) for q in order.values())):
        if not 2 <= sum(kits) <= most:
            continue
        ratio = {s: k for s, k in zip(order, kits, strict=True) if k}
        layers = min(order[s] // k for s, k in ratio.items())
        cloth = layers * sum(area[s] * k for s, k in ratio.items())
        if cloth >= 0.4 * total:
            bound = cloth * waste(sum(kits)) + (total - cloth) * least
            mains.append((bound, -cloth, ratio, layers))
    for bound, _, ratio, layers in sorted(mains, key=lambda m: m[:2]):
        ranked = sorted(cost for cost, _ in best.values())
        if time.monotonic() > end or bound > (ranked[count - 1 :] or [math.inf])[0]:
            break
        rest = {s: q - layers * ratio.get(s, 0) for s, q in order.items()}
        rest = {s: q for s, q in rest.items() if q}
        others = [[]]
        if rest:
            one = one_size(rest, min(most, 4))
            others = itertools.chain([one], two_markers(rest, most))
        for other in others:
            if time.monotonic() > end:
                break
            if len(other) > 3:
                continue
            plan = tidy([(ratio, layers), *other])
            # Of two equal plans, the one with fewer markers is less work.
            cost = estimate(plan, area) * (1 + 0.0005 * len(plan))
            key = tuple(ratio.items())
            if key not in best or cost < best[key][0]:
                best[key] = cost, plan
    return [p for _, p in sorted(best.values(), key=lambda t: t[0])[:count]]


def shares(quantity, layers, most, known):
    """All ways to cut `quantity` of a size: its kits on a marker of each `layers`."""
    if len(layers) == 1:
        kits, rest = divmod(quantity, layers[0])
        return [(kits,)] if not rest and kits <= most else []
    key = quantity, layers
    if key not in known:
        known[key] = [
            (kits, *others)
            for kits in range(min(most, quantity // layers[0]), -1, -1)
            for others in shares(quantity - kits * layers[0], layers[1:], most, known)
        ]
    return known[key]


def fill(order, area, layers, most, slope, dice):
    """(cloth, plan) with one marker for each of `layers`, None when there is none.

    The sizes only share the room on the markers. So they are added one by one, and of
    all ways to the same numbers of kits one is enough."""
    known, ways = {}, []
    for s, q in order.items():
        ways.append((s, shares(q, layers, most, known)))
        if not ways[-1][1]:
            return None
    states = {(0,) * len(layers): ()}
    for s, some in sorted(ways, key=lambda w: len(w[1])):
        if len(states) > STATES:
            states = dict(dice.sample(list(states.items()), STATES))
        states = {
            kits: (*path, (s, way))
            for before, path in states.items()
            for way in some
            if max(kits := tuple(map(int.__add__, before, way))) <= most
        }
    plans = (
        tidy([({s: way[i] for s, way in path}, n) for i, n in enumerate(layers)])
        for path in states.values()
    )
    costs = ((estimate(p, area, slope) * (1 + 0.0005 * len(p)), p) for p in plans)
    return min(costs, key=lambda c: c[0], default=None)


def many_sizes(order, area, most, count, slope=0.0045):
    """Plans for an order of many sizes. Trying every marker takes too long then, but
    once the layers are chosen, each size is a small sum of its own."""
    end, dice = time.monotonic() + LISTING, random.Random(1)
    step, high = math.gcd(*order.values()), max(order.values())
    total, best, turn = sum(order.values()), {}, 0
    while time.monotonic() < end:
        turn += 1
        some = range(3 + turn % 3)  # markers
        layers = {
            step * max(1, int(high / step * dice.random() ** (1 + i))) for i in some
        }
        layers = tuple(sorted(layers, reverse=True))
        found = sum(layers) * most >= total and fill(
            order, area, layers, most, slope, dice
        )
        if found:
            main = max(found[1], key=lambda m: m[1] * sum(m[0].values()))
            key = tuple(main[0].items())
            if key not in best or found[0] < best[key][0]:
                best[key] = found
    if not best and len(order) > 2:  # two halves are easier
        parts = list(order.items())
        halves = [
            many_sizes(dict(half), area, most, count, slope)
            for half in (parts[::2], parts[1::2])
        ]
        return [tidy(a + b) for a, b in zip(*halves, strict=False)]
    return [p for _, p in sorted(best.values(), key=lambda t: t[0])[:count]]


def large_markers(order, area, most):
    """Plans of one or two markers, then of one size per marker."""
    found = {}
    for plan in two_markers(order, most):
        key = frozenset(tuple(r.get(s, 0) for s in order) for r, _ in plan)
        cost = estimate(plan, area, slope=0)
        if key not in found or cost < found[key][0]:
            found[key] = cost, plan
    ranked = [p for _, p in sorted(found.values(), key=lambda t: t[0])]
    return ranked + [one_size(order, k) for k in range(most, 0, -1)]


def free_width(data, margin):
    """The cloth between the two margins, which hold no piece."""
    margin = margin or {}
    return data["W"] - margin.get("bottom", 0) - margin.get("top", 0)


def laid(data, margin):
    """The cloth that one kit of each size covers, with its share of the gaps."""
    area, gap = kit_areas(data), (margin or {}).get("gap", 0)
    if gap:
        for p in data["pieces"]:
            if p["size"] in area:
                ring = np.array([*p["vertices"], p["vertices"][0]], float)
                around = np.hypot(*np.diff(ring, axis=0).T).sum()
                area[p["size"]] += p["quantity"] * around * gap / 2
    return area


def candidates(data, limits, count=3, margin=None):
    """The most promising plans. One of them has large markers when they are allowed:
    small pieces nest better on those."""
    order, area = data["order"], kit_areas(data)
    limit = limits.get("max_sets")
    fit = math.inf
    if limits.get("max_length"):
        # 0.75 is a cautious efficiency for a marker that must fit on the table.
        room = 0.75 * limits["max_length"] * free_width(data, margin)
        fit = max(1, int(room / max(laid(data, margin).values())))
    few, most = min(limit or SMALL, SMALL, fit), min(limit or MAX_SETS, fit)
    if len(order) > FEW:
        small = many_sizes(order, area, few, count)
        large = many_sizes(order, area, most, count, slope=0)
        large += [one_size(order, k) for k in range(most, 0, -1)]
    else:
        small = small_markers(order, area, few, count)
        large = large_markers(order, area, most)
    out, seen = [], []
    for plan in map(tidy, small[:1] + large[:1] + small[1:] + large[1:]):
        key = sorted((sorted(r.items()), n) for r, n in plan)
        if key not in seen:
            seen.append(key)
            out.append(plan)
        if len(out) == count:
            break
    return out


def level(layers, most=MAX_LAYERS):
    """The lowest limit that needs no more spreads than `most` does. 100 layers then lie
    50 and 50 high, not 80 and 20, and a lower stack is cut more exactly."""
    count = sum(math.ceil(n / most) for n in layers)
    return next(
        k for k in range(1, most + 1) if sum(-(-n // k) for n in layers) <= count
    )


def reckon(data, ratio, mode, margin=None, rate=None):
    """Length to expect for a marker of these kits, which may be fractions."""
    width = free_width(data, margin)
    # What an earlier plan reached has the gaps in it already.
    area = kit_areas(data) if rate else laid(data, margin)
    ratio = {s: k for s, k in ratio.items() if k}
    cloth = sum(area[s] * k for s, k in ratio.items()) / width / (rate or RATE[mode])
    xs = ([x for x, _ in p["vertices"]] for p in data["pieces"] if p["size"] in ratio)
    return max(cloth, max(max(x) - min(x) for x in xs))


def advise(data, limits, mode, margin=None, rate=None, most=MAX_SETS):
    """Values for the limits that the user left empty, given the ones that were typed.

    They hang together: the kits on the main marker say how long the table has to be and
    how many layers are left to spread. So one number of kits is chosen, the one with the
    least cloth that fits on the table, and the rest follows from it. `rate` is what an
    earlier plan of this order reached, `most` the kits that the planner goes up to."""
    limits = {k: v for k, v in limits.items() if v}
    order, total = data["order"], sum(data["order"].values())
    table, layers = limits.get("max_length", math.inf), limits.get("max_layers")

    def length(kits):
        ratio = {s: kits * q / total for s, q in order.items()}
        return reckon(data, ratio, mode, margin, rate)

    def cost(kits):
        spreads = math.ceil(math.ceil(total / kits) / (layers or MAX_LAYERS))
        return waste(kits, ENOUGH) * (1 + SPREAD * spreads)

    kits = range(1, min(most, total, limits.get("max_sets", most)) + 1)
    best = min([k for k in kits if length(k) <= table] or [1], key=cost)
    return dict(
        max_layers=layers or level([math.ceil(total / best)]),
        max_sets=limits.get("max_sets", best),
        max_length=limits.get("max_length", math.ceil(length(best) / ROUND) * ROUND),
    )


def split(layers, most):
    full, rest = divmod(layers, most)
    return [most] * full + ([rest] if rest else [])


def make_plans(
    data,
    nest_marker,
    limits=None,
    mode="free",
    angles=None,
    margin=None,
    seconds=60,
    count=3,
    cancel=None,
    plans=None,
):
    """At least three feasible plans when the limits allow, the best one first.

    When a marker does not fit on the table, some time is left: the caller can try plans
    with smaller markers."""
    begin = time.monotonic()
    limits = {k: v for k, v in (limits or {}).items() if v}
    plans = plans or candidates(data, limits, count, margin)
    area, done = kit_areas(data), {}

    def name(ratio):
        return tuple(sorted(ratio.items()))

    def nest(some, end, cancel=cancel):
        """Nest the markers of some plans until `end`, the ones with most cloth longest."""
        cloth = {}
        for ratio, n in itertools.chain(*some):
            size = n * sum(area[s] * k for s, k in ratio.items())
            cloth[name(ratio)] = max(size, cloth.get(name(ratio), 0))
        todo = [(key, math.sqrt(size)) for key, size in cloth.items()]
        for i, (key, share) in enumerate(todo):
            left = (end - time.monotonic()) * share / sum(x for _, x in todo[i:])
            done[key] = run(
                nest_marker,
                data,
                dict(key),
                mode,
                angles,
                margin,
                limits.get("max_length"),
                seconds=max(0.5, left),
                cancel=cancel,
                start=done.get(key, {}).get("placements"),
            )

    def fabric(plan):
        return sum(n * done[name(r)]["length"] for r, n in plan)

    kinds = len({name(r) for plan in plans for r, _ in plan})
    left = begin + seconds - time.monotonic()
    nest(plans, time.monotonic() + max(TRIAL * left, min(left, kinds)))
    end, table = begin + seconds, limits.get("max_length")
    for share in (0.3, 1):
        if time.monotonic() > end - 1 or (cancel and cancel()):
            break
        failed = [(r, n) for plan in plans for r, n in plan if not done[name(r)]["ok"]]
        # Smaller markers are left to the caller, unless there are none.
        final = not failed or min(sum(r.values()) for r, _ in failed) == 1
        good = [p for p in plans if all(done[name(r)]["ok"] for r, _ in p)]
        if failed and (share < 1 or not table):  # it may only need more time
            nest([failed], time.monotonic() + share * (end - time.monotonic()))
        elif final and good:
            nest([min(good, key=fabric)], end)
            break
    if cancel and cancel():  # the first plan is made whole, so that there is a result
        if not any(all(done[name(r)]["ok"] for r, _ in p) for p in plans):
            lacks = [(r, n) for r, n in plans[0] if not done[name(r)]["ok"]]
            nest([lacks], time.monotonic() + LEFT * len(lacks), cancel=None)
    out = []
    for plan in plans:
        parts = [(done[name(r)], r, n) for r, n in plan]
        if not all(part["ok"] for part, _, _ in parts):
            continue
        layers = limits.get("max_layers") or level([n for _, _, n in parts])
        result = dict(
            markers=[
                dict(marker_id=i, spreads=split(n, layers))
                for i, (_, _, n) in enumerate(parts, 1)
            ],
            placements=[
                dict(marker_id=i, **p)
                for i, (part, _, _) in enumerate(parts, 1)
                for p in part["placements"]
            ],
        )
        out.append(
            dict(
                result=result,
                metrics=metrics(data, result, time.monotonic() - begin),
                errors=validate(data, result, mode, angles, limits, margin),
                suggested=dict(
                    max_layers=layers,
                    max_sets=limits.get("max_sets")
                    or max(sum(r.values()) for _, r, _ in parts),
                    max_length=limits.get("max_length")
                    or math.ceil(max(part["length"] for part, _, _ in parts)),
                ),
            )
        )
    return sorted(out, key=lambda p: (bool(p["errors"]), p["metrics"]["fabric"]))

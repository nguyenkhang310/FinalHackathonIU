"""A simple reference cutting plan: size ratios, layers, spreads, exact to the order.

It searches plans of one or two markers, then falls back to one size per marker. The
layer limit costs no fabric, because one marker can be spread several times."""

import itertools
import math
import time

from .check import validate
from .data import SIZES, kit_areas
from .metrics import metrics
from .nest import run

MAX_SETS = 12  # proposed kits on a marker when the user gives none
MAX_LAYERS = 80  # proposed layers on a spread when the user gives none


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


def estimate(plan, area, width):
    """Expected fabric. Small markers waste more, so they count for more."""
    return sum(
        n
        * sum(area[s] * k for s, k in ratio.items())
        / width
        * (1 + 0.1 / sum(ratio.values()))
        for ratio, n in plan
    )


def candidates(data, limits, count=3, margin=None):
    """The most promising plans, each with a different set of ratios."""
    area, width = kit_areas(data), data["W"]
    most = limits.get("max_sets") or MAX_SETS
    if limits.get("max_length"):
        # 0.75 is a cautious efficiency for a marker that must fit on the table.
        free = width - sum((margin or {}).values())  # the margins hold no piece
        room = 0.75 * limits["max_length"] * free
        most = max(1, min(most, int(room / max(area.values()))))
    found = {}
    for plan in two_markers(data["order"], most):
        key = frozenset(tuple(r.get(s, 0) for s in SIZES) for r, _ in plan)
        cost = estimate(plan, area, width)
        if key not in found or cost < found[key][0]:
            found[key] = cost, plan
    ranked = [p for _, p in sorted(found.values(), key=lambda t: t[0])]
    ranked += [one_size(data["order"], k) for k in range(most, 0, -1)]
    out = []
    for plan in ranked:
        if plan not in out:
            out.append(plan)
        if len(out) == count:
            break
    return out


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
):
    """At least three feasible plans when the limits allow, the best one first."""
    begin = time.monotonic()
    limits = {k: v for k, v in (limits or {}).items() if v}
    plans = candidates(data, limits, count, margin)
    ratios = {tuple(sorted(r.items())): r for plan in plans for r, _ in plan}
    done = {
        key: run(
            nest_marker,
            data,
            ratio,
            mode,
            angles,
            margin,
            limits.get("max_length"),
            seconds=seconds / len(ratios),
            cancel=cancel,
        )
        for key, ratio in ratios.items()
    }
    out = []
    for plan in plans:
        parts = [(done[tuple(sorted(r.items()))], r, n) for r, n in plan]
        if not all(part["ok"] for part, _, _ in parts):
            continue
        layers = limits.get("max_layers") or MAX_LAYERS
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

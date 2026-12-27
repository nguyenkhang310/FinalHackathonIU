"""Run an algorithm's nest_marker and judge what it returns.

nest_marker(data, ratio, mode, angles, max_length, locks, seconds, report, cancel)
returns the placements of one marker, or None. See algorithms/README.md.
An algorithm may also take `start`, a marker of the same kits to go on from."""

import importlib
import inspect
import time
from pathlib import Path

from .check import TOL, check_marker, marker_length
from .data import kit_areas, sets_of
from .spacing import spaced

# Every folder of algorithms/ with an algorithm.py. A branch may bring its own.
FOLDER = Path(__file__).resolve().parents[1] / "algorithms"
MEMBERS = tuple(sorted(f.parent.name for f in FOLDER.glob("*/algorithm.py")))


def algorithm(name):
    """nest_marker of an algorithm. It also keeps the gap that `run` puts in the data."""
    module = "core.start" if name == "start" else f"algorithms.{name}.algorithm"
    return spaced(importlib.import_module(module).nest_marker)


def build(name):
    """Compile the programs of an algorithm, if it has any, before it is needed."""
    module = "core.start" if name == "start" else f"algorithms.{name}.algorithm"
    getattr(importlib.import_module(module), "build", lambda: None)()


def planner(name, data, limits, margin=None):
    """The make_plans of an algorithm that plans this order itself, otherwise None."""
    try:
        own = importlib.import_module(f"algorithms.{name}.plan")
    except ModuleNotFoundError:
        return None
    return own.make_plans if own.takes(data, limits, margin) else None


def composer(name):
    """What puts whole plans together from markers that are there, None without it."""
    try:
        plan = importlib.import_module(f"algorithms.{name}.plan")
    except ModuleNotFoundError:
        return None
    return getattr(plan, "compose", None)


def reach(name, data, limits, margin=None):
    """The most kits that the planner of this order puts on a marker by itself, None when
    that is core.plan."""
    if not planner(name, data, limits, margin):
        return None
    return importlib.import_module(f"algorithms.{name}.plan").reach(data)


def goes_on(nest_marker):
    """True for an algorithm that can go on from a marker instead of a new one."""
    return "start" in inspect.signature(nest_marker).parameters


def shifted(items, dy):
    return [
        {**p, "vertices": [[x, y + dy] for x, y in p["vertices"]]} for p in items or ()
    ]


def run(
    nest_marker,
    data,
    ratio,
    mode,
    angles=None,
    margin=None,
    max_length=None,
    locks=(),
    seconds=30,
    report=None,
    cancel=None,
    start=None,
):
    """Keep the shortest valid marker among those reported and returned.

    The algorithm sees only the cloth between the two margins, and `gap` when there has
    to be some cloth between the pieces. The efficiency still uses the full W, as the
    exam defines it."""
    margin = {"bottom": 0, "top": 0, "gap": 0, **(margin or {})}
    low = margin["bottom"]
    inner = {**data, "W": data["W"] - low - margin["top"]}
    if margin["gap"]:
        inner["gap"] = margin["gap"]
    ratio = {s: n for s, n in ratio.items() if n}
    begin, best, errors = time.monotonic(), None, []

    def judge(items):
        nonlocal best, errors
        if not items:
            return
        items = shifted(items, low)
        found, count = check_marker(data, items, mode, angles, margin)
        if count != ratio:
            found.append(f"Sơ đồ có {count}, cần {ratio}.")
        for lock in locks:
            if not any(same(lock, p) for p in items):
                found.append(f"Mảnh khóa {lock['piece_id']} bị xê dịch.")
        length = marker_length(items)
        if max_length and length > max_length + TOL:
            found.append("Sơ đồ dài hơn bàn cắt.")
        if found:
            errors = found
        elif best is None or length < best["length"]:
            area = sum(kit_areas(data)[s] * n for s, n in ratio.items())
            best = dict(
                length=length,
                efficiency=100 * area / (length * data["W"]),
                placements=items,
                found_at=time.monotonic() - begin,
            )
            if report:
                report(best)

    start = shifted(start, -low)
    judge(start)  # the result is never worse than a valid marker it starts from
    more = {"start": start} if start and goes_on(nest_marker) else {}
    judge(
        nest_marker(
            inner,
            ratio,
            mode,
            angles=angles or {},
            max_length=max_length,
            locks=shifted(locks, -low),
            seconds=seconds,
            report=judge,
            cancel=cancel,
            **more,
        )
    )
    took = time.monotonic() - begin
    return {**(best or {}), "ok": best is not None, "errors": errors, "seconds": took}


def same(a, b):
    return (a["set_id"], a["size"], a["piece_id"]) == (
        b["set_id"],
        b["size"],
        b["piece_id"],
    ) and all(
        abs(x - u) <= TOL and abs(y - v) <= TOL
        for (x, y), (u, v) in zip(a["vertices"], b["vertices"], strict=True)
    )


__all__ = [
    "MEMBERS",
    "algorithm",
    "build",
    "goes_on",
    "planner",
    "reach",
    "run",
    "sets_of",
]

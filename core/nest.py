"""Run one member's nest_marker and judge what it returns.

nest_marker(data, ratio, mode, angles, max_length, locks, seconds, report, cancel)
returns the placements of one marker, or None. It may also take `start`, a valid marker
to go on from. See algorithms/README.md."""

import importlib
import inspect
import time

from .check import TOL, check_marker, marker_length
from .data import kit_areas, sets_of

MEMBERS = ("tv1_khang", "tv2_hoang", "tv3_nghia", "tv4_trang")


def algorithm(name):
    if name == "start":
        return importlib.import_module("core.start").nest_marker
    return importlib.import_module(f"algorithms.{name}.algorithm").nest_marker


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

    The algorithm sees only the cloth between the two margins. The efficiency still
    uses the full W, as the exam defines it."""
    margin = {"bottom": 0, "top": 0, **(margin or {})}
    low = margin["bottom"]
    inner = {**data, "W": data["W"] - low - margin["top"]}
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
    judge(start)  # the result is never worse than the marker it starts from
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
            **going_on(nest_marker, start),
        )
    )
    took = time.monotonic() - begin
    return {**(best or {}), "ok": best is not None, "errors": errors, "seconds": took}


def going_on(nest_marker, start):
    """The `start` argument, for the algorithms that know it."""
    known = start and "start" in inspect.signature(nest_marker).parameters
    return {"start": start} if known else {}


def same(a, b):
    return (a["set_id"], a["size"], a["piece_id"]) == (
        b["set_id"],
        b["size"],
        b["piece_id"],
    ) and all(
        abs(x - u) <= TOL and abs(y - v) <= TOL
        for (x, y), (u, v) in zip(a["vertices"], b["vertices"], strict=True)
    )


__all__ = ["MEMBERS", "algorithm", "run", "sets_of"]

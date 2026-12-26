"""Take a valid marker, cut out a little length, heal the damage, then compact.

1. The common solver gives the first marker, compact.py shortens it exactly.
2. Everything behind a random line moves a few mm towards the start, so pieces along that
   line overlap. heal.cpp takes the pieces in conflict out and puts them where they
   overlap least, or lets two similar pieces trade places.
3. compact.py removes the last hundredths and shortens the result. Shorter is kept.

`improve` accepts a marker from any algorithm."""

import os
import threading
import time

import numpy as np
from shapely import Polygon

from core import start
from core.check import check_marker, marker_length, pose

from .compact import compact
from .shapes import World, library, parts_of

SHARE = 0.2  # of the time for the first marker
SHORT = 4.0  # seconds; below this the first marker takes all the time
ALIKE = 0.10  # two pieces may trade places when their boxes differ by less than this
CUT = 0.006  # of the length, first cut
SLICE = 0.2  # seconds of healing between two looks at the clock
PATIENCE = 1.2  # seconds without progress before a cut is given up
HANDS = int(os.environ.get("TV4_HANDS") or 2)  # threads that search one marker


STEP = 20.0  # mm between two columns


def heights(outline):
    """Left end and how much of every column of width STEP the piece covers."""
    x, y = outline.T
    u, v = np.roll(x, -1), np.roll(y, -1)
    at = np.arange(x.min() + STEP / 2, x.max(), STEP)[:, None]
    hit = (x <= at) != (u <= at)
    with np.errstate(all="ignore"):
        where = np.where(hit, y + (at - x) * (v - y) / (u - x), 0)
    return x.min(), np.abs((np.sign(x - u) * where).sum(1))


class Marker:
    """Placements as arrays: a shape number (turned = odd) and an offset per piece."""

    def __init__(self, data, items, mode, angles, locks, seed):
        self.items, self.width = items, data["W"]
        number, outlines = {}, []
        for p in data["pieces"]:
            number[p["id"], p["size"]] = len(outlines)
            v = np.array(p["vertices"], float)
            outlines += [v, -v]
        self.outlines = outlines
        self.boxes = np.array([[*v.min(0), *v.max(0)] for v in outlines])
        self.world = World(outlines, self.width, seed)
        shape, xy = [], []
        for p in items:
            k = number[p["piece_id"], p["size"]]
            k += pose(outlines[k], p["vertices"]) == 180
            shape.append(k)
            xy.append((np.array(p["vertices"]) - outlines[k]).mean(0))
        self.shape, self.xy = np.array(shape, np.int32), np.array(xy)
        held = [(p["set_id"], p["piece_id"], np.array(p["vertices"])) for p in locks]
        self.fixed = np.array(
            [
                any(
                    p["set_id"] == s
                    and p["piece_id"] == i
                    and np.abs(np.array(p["vertices"]) - v).max() < 0.01
                    for s, i, v in held
                )
                for p in items
            ]
        )
        self.turns = np.array(
            [mode == "free" and p["piece_id"] not in (angles or {}) for p in items]
        )
        self.turns &= ~self.fixed
        self.kind = self.kinds()
        self.column = {}
        # No marker is shorter than a locked piece, the longest piece or the pure area.
        long = (self.boxes[:, 2] - self.boxes[:, 0])[self.shape].max()
        area = sum(Polygon(outlines[k]).area for k in self.shape) / self.width
        self.least = max([long, area, *(v[:, 0].max() for *_, v in held)])

    def kinds(self):
        size = np.log(self.boxes[:, 2:] - self.boxes[:, :2])[self.shape]
        kind = np.full(len(size), -1, np.int32)
        for i in np.argsort(-size.sum(1)):
            if kind[i] < 0:
                kind[(kind < 0) & (np.abs(size - size[i]).max(1) < ALIKE)] = i
        return kind

    def line(self, shape, xy, length, rng):
        """Where to cut: columns with much empty cloth are more likely."""
        full = np.zeros(int(length / STEP) + 2)
        for k, (x, _) in zip(shape, xy, strict=True):
            if k not in self.column:
                self.column[k] = heights(self.outlines[k])
            low, tall = self.column[k]
            at = max(0, round((x + low) / STEP))
            part = full[at : at + len(tall)]
            part += tall[: len(part)]
        empty = np.maximum(self.width - full[:-1], 1.0) ** 2
        k = rng.choice(len(empty), p=empty / empty.sum())
        return (k + rng.random()) * STEP

    def flip(self, shape):
        return np.where(self.turns, shape ^ 1, -1).astype(np.int32)

    def placements(self, shape, xy):
        out = []
        for i, p in enumerate(self.items):
            v = p["vertices"]
            if not self.fixed[i]:
                v = np.round(self.outlines[shape[i]] + xy[i], 5).tolist()
            out.append({**p, "vertices": v})
        return out


def improve(
    data, items, mode, angles=None, max_length=None, locks=(), seconds=10, report=None,
    cancel=None, seed=1,
):  # fmt: skip
    """The shortest valid marker found from `items`, which must be complete."""
    end = time.monotonic() + seconds
    m = Marker(data, items, mode, angles, locks, seed)
    rng = np.random.default_rng(seed)
    best, length = items, marker_length(items)
    # A marker that does not fit the table is only a draft to be shortened.
    valid = not check_marker(data, items, mode, angles)[0]
    if not valid:
        return items

    def stopped():
        return time.monotonic() >= end or bool(cancel and cancel())

    lock = threading.Lock()

    def accept(w, shape, out):
        nonlocal best, length
        if not out or out[2] > 1e-6 or out[1] >= length - 0.01:
            return False
        made = w.placements(shape, out[0])
        if check_marker(data, made, mode, angles)[0]:
            return False
        with lock:
            if marker_length(made) >= length:
                return False
            best, length = made, marker_length(made)
            m.shape, m.xy = shape, out[0]
            if report and (not max_length or length <= max_length + 0.005):
                report(best)
        return True

    accept(
        m,
        m.shape,
        compact(m.world, m.boxes, m.shape, m.xy, m.width, m.fixed, end, 8.0, 3.0),
    )

    def search(w, rng):
        """Cut, heal and compact until the time is up, always from the shortest marker."""
        cut = CUT
        while not stopped() and length > m.least + 0.05:
            with lock:
                now_at, shape, xy = length, m.shape.copy(), m.xy.copy()
            delta = max(cut * now_at, 0.5)
            target = max(now_at - delta, m.least)
            middle = xy[:, 0] + w.boxes[shape][:, [0, 2]].mean(1)
            xy[(middle > w.line(shape, xy, now_at, rng)) & ~w.fixed, 0] -= delta
            begun = better = time.monotonic()
            rest = np.inf
            # Stop as well when another thread is already shorter than this can get.
            while not stopped() and length > target:
                now = time.monotonic()
                new = w.world.heal(
                    shape, xy, w.flip(shape), w.kind, w.fixed, target,
                    min(SLICE, max(0.02, (end - now) / (4 if rest == np.inf else 1))),
                fresh=rest == np.inf,
                )  # fmt: skip
                if new < rest - 0.01 * delta:
                    better = time.monotonic()
                rest = new
                if rest < 1e-3 or time.monotonic() - better > PATIENCE:
                    break
            if length <= target:
                continue
            won, spent = False, time.monotonic() - begun
            if rest < 0.003 * now_at:
                out = compact(
                    w.world, w.boxes, shape, xy, w.width, w.fixed, end, 5.0, 1.0,
                    goal=length,
                )  # fmt: skip
                won = accept(w, shape, out)
            # Cut more when healing was quick, less when it was slow or failed.
            cut *= (1.4 if spent < 0.7 else 1.0 if spent < 2 else 0.8) if won else 0.55
            cut = min(0.02, max(0.0005, cut))

    def helper(k):
        search(
            Marker(data, items, mode, angles, locks, seed + 1000 * k),
            np.random.default_rng(seed + 1000 * k),
        )

    helpers = [threading.Thread(target=helper, args=(k,)) for k in range(1, HANDS)]
    for t in helpers:
        t.start()
    search(m, rng)
    for t in helpers:
        t.join()
    # A little time is kept for a last, thorough compaction.
    last = end + 0.02 * seconds
    accept(
        m,
        m.shape,
        compact(m.world, m.boxes, m.shape, m.xy, m.width, m.fixed, last, 5.0),
    )
    return best


def nest_marker(
    data,
    ratio,
    mode,
    angles=None,
    max_length=None,
    locks=(),
    seconds=30,
    report=None,
    cancel=None,
):
    begin = time.monotonic()
    if seconds < SHORT:
        return start.nest_marker(
            data, ratio, mode, angles, max_length, locks, seconds, report, cancel
        )
    # The common solver waits for its own programs. Cut the pieces into parts meanwhile.
    warm = threading.Thread(target=prepare, args=(data,), daemon=True)
    warm.start()

    def first(longest, share):
        return start.nest_marker(
            data, ratio, mode, angles, longest, locks, share, report, cancel
        )

    share = max(SHARE * seconds, min(2.5, 0.5 * seconds))
    items = first(max_length, share)
    if not items and max_length and not (cancel and cancel()):
        # It does not fit the table yet. Take a longer one and shorten it.
        items = first(None, share / 2)
    warm.join()
    left = seconds - (time.monotonic() - begin) - 0.03 * seconds
    if items and left > 1:
        items = improve(
            data, items, mode, angles, max_length, locks, left, report, cancel
        )
    if items and max_length and marker_length(items) > max_length + 0.005:
        return None
    return items


def resume(data, ratio, mode, warm, seconds=10, **more):
    """core.nest.run calls this to go on from a marker it already has."""
    return improve(data, warm, mode, seconds=0.96 * seconds, **more)


nest_marker.improve = resume


def prepare(data):
    library()
    for p in data["pieces"]:
        for sign in (1.0, -1.0):
            parts_of(tuple((sign * x, sign * y) for x, y in p["vertices"]))

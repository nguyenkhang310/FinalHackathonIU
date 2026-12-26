"""TV1: the search and its exact finish on ordinary, odd and hostile inputs."""

import math
import random
import time

import numpy as np
import pytest
import shapely as sh

from algorithms.tv1_khang.algorithm import BIN, build, nest_marker
from algorithms.tv1_khang.polish import Contacts
from core.check import check_marker, marker_length
from core.data import MODES, load
from core.nest import run


@pytest.fixture(scope="module", autouse=True)
def built():
    build()


def blob(rng, r, spikes=9, deep=0.5):
    """A random simple outline, often with deep notches."""
    out = []
    for k in range(spikes):
        a, d = 2 * math.pi * k / spikes, r * rng.uniform(deep, 1)
        out.append([r + d * math.cos(a), r + d * math.sin(a)])
    return out


def rapport(seed, width=700, kinds=5):
    rng = random.Random(seed)
    pieces = []
    for k in range(kinds):
        base, n = blob(rng, rng.uniform(25, 160), rng.randint(3, 40)), rng.randint(1, 3)
        for size, grow in (("S", 1), ("L", 1.1)):
            v = [[x * grow, y * grow] for x, y in base]
            pieces.append(dict(id=f"P{k}", size=size, quantity=n, vertices=v))
    return load(dict(W=width, order={"S": 10, "L": 10}, pieces=pieces))


def strict(items):
    """The deepest overlap between two pieces, measured without any tolerance."""
    polys = [sh.Polygon(p["vertices"]) for p in items]
    tree, worst = sh.STRtree(polys), 0.0
    for i, j in tree.query(polys, predicate="intersects").T:
        if i < j:
            part = polys[i].intersection(polys[j])
            worst = max(worst, part.area / max(1.0, part.length))
    return worst


@pytest.mark.parametrize("mode", MODES)
@pytest.mark.parametrize("seed", range(4))
def test_random_outlines(mode, seed):
    data, ratio = rapport(seed), {"S": 2, "L": 1}
    out = run(nest_marker, data, ratio, mode, margin={"bottom": 7, "top": 3}, seconds=2)
    assert out["ok"], out["errors"]
    assert strict(out["placements"]) < 1e-6
    assert out["seconds"] < 3


@pytest.mark.parametrize("mode", MODES)
def test_locked_pieces_stay(mode):
    data, ratio = rapport(7), {"S": 2, "L": 1}
    first = run(nest_marker, data, ratio, mode, seconds=2)
    locks = random.Random(1).sample(first["placements"], 5)
    again = run(nest_marker, data, ratio, mode, locks=locks, seconds=2)
    assert again["ok"], again["errors"]


def test_chosen_angles():
    data = rapport(3)
    angles = {"P0": 180, "P1": 0}
    out = run(nest_marker, data, {"S": 2}, "free", angles=angles, seconds=2)
    assert out["ok"], out["errors"]


def test_exact_width_and_one_piece():
    square = dict(
        id="A", size="S", quantity=1, vertices=[[0, 0], [50, 0], [50, 50], [0, 50]]
    )
    for width, kits, length in ((50, 1, 50), (100, 4, 100), (150, 9, 150)):
        data = load(dict(W=width, order={"S": 9}, pieces=[square]))
        out = run(nest_marker, data, {"S": kits}, "one_way", seconds=2)
        assert out["ok"], out["errors"]
        assert out["length"] == pytest.approx(length, abs=0.02)


def test_table_length():
    data = rapport(2)
    free = run(nest_marker, data, {"S": 2}, "free", seconds=2)
    fits = run(
        nest_marker, data, {"S": 2}, "free", max_length=free["length"] * 1.1, seconds=2
    )
    assert fits["ok"], fits["errors"]
    assert not run(nest_marker, data, {"S": 2}, "free", max_length=100, seconds=1)["ok"]


def test_cancel_stops_soon():
    data, begin = rapport(5), time.monotonic()
    nest_marker(data, {"S": 3, "L": 2}, "free", seconds=30, cancel=lambda: True)
    assert time.monotonic() - begin < 2


def test_every_report_is_valid_and_shorter():
    data, seen = rapport(6), []
    nest_marker(data, {"S": 2, "L": 2}, "kit_one_way", seconds=4, report=seen.append)
    assert seen and all(
        check_marker(data, items, "kit_one_way")[0] == [] for items in seen
    )
    lengths = [marker_length(items) for items in seen]
    assert lengths == sorted(lengths, reverse=True)


@pytest.mark.parametrize("seed", range(3))
def test_dividing_lines_match_shapely(seed):
    """The finish trusts these gaps, so they must agree with an independent library."""
    rng = np.random.default_rng(seed)
    shapes = [blob(random.Random(seed * 10 + k), 60, 12, 0.3) for k in range(3)]
    boxes = [(np.min(v, 0) + np.max(v, 0)) / 2 for v in shapes]
    contacts = Contacts(BIN / "contacts", shapes)
    try:
        for _ in range(60):
            types, turned = rng.integers(3, size=2), rng.integers(2, size=2)
            pos = rng.uniform(0, 160, (2, 2))
            a, b = (
                sh.Polygon((np.array(shapes[t]) - boxes[t]) * (-1 if u else 1) + p)
                for t, u, p in zip(types, turned, pos, strict=True)
            )
            rows = contacts(types, turned, pos, 1000.0)
            assert (rows[:, 4].min() < 1e-9) == (a.intersection(b).area > 1e-9)
            if a.disjoint(b):
                assert rows[:, 4].min() <= a.distance(b) + 1e-6
    finally:
        contacts.close()


def test_equal_heights_do_not_hide_an_overlap():
    """Pieces on the same selvedge have exactly equal heights. That once hid overlaps."""
    data = rapport(9, width=420, kinds=3)
    for mode in MODES:
        out = run(nest_marker, data, {"S": 3, "L": 3}, mode, seconds=2)
        assert out["ok"], out["errors"]

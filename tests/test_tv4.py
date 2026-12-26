"""The part of tv4 that starts after the first marker. The shared tests give too little
time to reach it."""

import subprocess
import sys

import numpy as np
import pytest
from shapely import Polygon, union_all

from algorithms.tv4_trang import shapes
from algorithms.tv4_trang.algorithm import STEP, heights, improve, nest_marker
from core import start
from core.check import check_marker, marker_length, pose
from core.data import MODES
from core.nest import run
from tests.test_core import SHAPES, garment

RATIO = {"S": 2, "M": 1}


@pytest.fixture(scope="module")
def first():
    start.build()
    data = garment()
    return data, {
        m: run(start.nest_marker, data, RATIO, m, seconds=2)["placements"]
        for m in MODES
    }


@pytest.mark.parametrize("mode", MODES)
def test_improving_keeps_the_rules_and_the_locks(first, mode):
    data, markers = first
    items = markers[mode]
    # A lock in the middle of the marker, not at its start.
    lock = [
        sorted(items, key=lambda p: min(v[0] for v in p["vertices"]))[len(items) // 2]
    ]
    for locks in ([], lock):
        seen = []
        out = improve(data, items, mode, locks=locks, seconds=2, report=seen.append)
        for made in [*seen, out]:
            errors, count = check_marker(data, made, mode)
            assert errors == [] and count == RATIO
            assert all(p in made for p in locks)
        lengths = [marker_length(x) for x in [items, *seen, out]]
        assert lengths == sorted(lengths, reverse=True)


def test_chosen_angles_stay(first):
    data, _ = first
    out = run(nest_marker, data, RATIO, "free", angles={"A": 180}, seconds=5)
    assert out["ok"], out["errors"]
    shape = {(p["id"], p["size"]): p["vertices"] for p in data["pieces"]}
    for p in out["placements"]:
        if p["piece_id"] == "A":
            assert pose(shape["A", p["size"]], p["vertices"]) == 180


def test_table_and_margins(first):
    data, _ = first
    margin = {"bottom": 15, "top": 25}
    free = run(nest_marker, data, RATIO, "free", margin=margin, seconds=5)
    table = 1.02 * free["length"]
    out = run(
        nest_marker, data, RATIO, "free", margin=margin, max_length=table, seconds=6
    )
    assert out["ok"], out["errors"]
    assert out["length"] <= table
    assert not run(nest_marker, data, RATIO, "free", max_length=410, seconds=5)["ok"]


def test_going_on_from_a_marker_never_makes_it_longer(first):
    data, markers = first
    items = markers["free"]
    out = run(nest_marker, data, RATIO, "free", warm=items, seconds=2)
    assert out["ok"] and out["length"] <= marker_length(items)


def test_stops_when_asked(first):
    data, markers = first
    out = improve(data, markers["free"], "free", seconds=30, cancel=lambda: True)
    assert check_marker(data, out, "free")[0] == []


@pytest.mark.parametrize("vertices", [p["vertices"] for p in SHAPES])
def test_parts_are_convex_and_cover_the_piece(vertices):
    piece = Polygon(vertices)
    parts = [Polygon(p) for p in shapes.convex_parts(piece)]
    assert sum(p.area for p in parts) == pytest.approx(piece.area)
    assert union_all(parts).symmetric_difference(piece).area < 1e-6
    assert all(p.convex_hull.area == pytest.approx(p.area) for p in parts)


def test_gaps_match_real_distances():
    outlines = [np.array(p["vertices"], float) for p in SHAPES]
    world, rng = shapes.World(outlines, 800), np.random.default_rng(2)
    for _ in range(200):
        which = np.array([0, 1], np.int32)
        xy = np.array([[0.0, 0.0], rng.uniform(-450, 450, 2)])
        a, b = (Polygon(outlines[i] + xy[i]) for i in which)
        _, _, gap = world.rows(which, xy, 50.0)
        if a.intersection(b).area > 1e-6:
            assert gap.min() < 0
        elif a.distance(b) < 40:
            assert gap.min() == pytest.approx(a.distance(b), abs=1e-6)


@pytest.mark.parametrize("vertices", [p["vertices"] for p in SHAPES])
def test_columns_add_up_to_the_area(vertices):
    for outline in (np.array(vertices, float), -np.array(vertices, float)):
        low, tall = heights(outline)
        assert low == outline[:, 0].min()
        assert tall.sum() * STEP == pytest.approx(Polygon(vertices).area, rel=0.15)


def test_many_short_threads_may_solve():
    # A thread that called HiGHS itself and ended used to hang or crash the program.
    code = """
import threading, numpy as np
from algorithms.tv4_trang.compact import solve
a = np.random.default_rng(1).normal(size=(40, 20))
def one():
    assert solve(a[0], a, np.ones(40), bounds=[(-5, 5)] * 20, method="highs").status == 0
for _ in range(400):
    pair = [threading.Thread(target=one) for _ in range(2)]
    [t.start() for t in pair], [t.join() for t in pair]
print("ok")
"""
    out = subprocess.run(
        [sys.executable, "-c", code], capture_output=True, text=True, timeout=60
    )
    assert out.stdout.strip() == "ok", out.stderr

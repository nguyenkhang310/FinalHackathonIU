"""Chosen angles, table length, margins and kit counts."""

import pytest

from algorithms.tv3_nghia.algorithm import nest_marker
from core.data import load
from core.nest import run

from . import probe
from .strange import piece, raw, rect, small

RATIO = {"S": 2, "M": 1}

@pytest.fixture(scope="module", autouse=True)
def built():
    probe.build()

@pytest.mark.parametrize(
    "angles", [{"A": 180}, {"B": 0}, {"A": 180, "B": 0, "C": 180}, {"A": 0, "Z": 180}]
)
def test_chosen_angles_hold_for_every_size(angles):
    probe.solve(small(), RATIO, "free", angles=angles)

@pytest.mark.parametrize("mode", ["one_way", "kit_one_way"])
def test_chosen_angles_count_only_in_free(mode):
    probe.solve(small(), RATIO, mode, angles={"A": 180, "B": 0})

def bricks():
    """Four bricks fill 200 mm of cloth completely."""
    return load(raw(700, {"S": 4}, [piece("R", rect(100, 350), 2)])), {"S": 2}

@pytest.mark.parametrize("mode", ["one_way", "kit_one_way", "free"])
def test_table_with_no_room_to_spare(mode):
    probe.solve(*bricks(), mode, 1, max_length=200)

@pytest.mark.parametrize("limit", [199, 99.5, 1])
def test_table_too_short(limit):
    assert probe.nest(*bricks(), "free", 1, max_length=limit).items is None

@pytest.mark.parametrize("mode", ["one_way", "kit_one_way", "free"])
def test_table_a_little_longer_than_needed(mode):
    free = probe.solve(small(), RATIO, mode)
    limit = probe.length(free.items) * 1.05
    probe.solve(small(), RATIO, mode, 2, max_length=limit)

def test_marker_starts_at_the_beginning_of_the_cloth():
    items = probe.solve(small(), RATIO, "free").items
    assert min(x for p in items for x, _ in p["vertices"]) <= probe.TOL

@pytest.mark.parametrize(
    "ratio", [{"S": 1, "M": 0}, {"S": 0, "M": 2}, {"M": 1, "S": 1}, {"M": 1, "XL": 0}]
)
def test_kits_that_are_zero_or_out_of_order(ratio):
    probe.solve(small(), ratio, "kit_one_way", 1)

def inside(data, out, margin):
    """The marker of core.nest.run, judged on the cloth between the margins."""
    low = margin["bottom"]
    cloth = {**data, "W": data["W"] - low - margin["top"]}
    down = [
        {**p, "vertices": [[x, y - low] for x, y in p["vertices"]]}
        for p in out["placements"]
    ]
    return probe.faults(cloth, RATIO, "kit_one_way", down)

def test_margins_with_and_without_locks():
    data, margin = small(), {"bottom": 15.5, "top": 20.3}
    ask = dict(margin=margin, seconds=1.5)
    first = run(nest_marker, data, RATIO, "kit_one_way", **ask)
    assert first["ok"], first["errors"]
    assert not inside(data, first, margin)
    locks = first["placements"][1:4]
    again = run(nest_marker, data, RATIO, "kit_one_way", locks=locks, **ask)
    assert again["ok"], again["errors"]
    assert not inside(data, again, margin)

@pytest.mark.parametrize(
    "bottom,top,height,ok",
    [
        (15.25, 20.5, 664.25, True),
        (12.7, 20.1, 667.2, True),  # 700 - 12.7 - 20.1 is 667.1999999999999
        (15.25, 20.5, 664.75, False),
    ],
)
def test_margins_leave_exactly_or_not_quite_enough(bottom, top, height, ok):
    """The piece passes core.data.load, then the margins take its room away."""
    data = load(raw(700, {"S": 1}, [piece("R", rect(90, height), 2)]))
    margin = {"bottom": bottom, "top": top}
    out = run(nest_marker, data, {"S": 1}, "free", margin=margin, seconds=1)
    assert out["ok"] == ok, out["errors"]

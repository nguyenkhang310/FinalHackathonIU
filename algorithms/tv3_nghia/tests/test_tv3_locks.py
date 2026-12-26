"""Pieces the user has fixed by hand. They come back equal to the last bit."""

from functools import cache

import pytest

from core.data import load

from . import probe
from .strange import garment, small

DATA, RATIO = small(), {"S": 2, "M": 1}
MODES = ["one_way", "kit_one_way", "free"]
put = lambda *a: probe.put(DATA, *a)

@pytest.fixture(scope="module", autouse=True)
def built():
    probe.build()

@cache
def solved(mode):
    return probe.solve(DATA, RATIO, mode).items

def away(items, dx=37.123456789):
    """Off the start of the cloth, with coordinates that five decimals cannot hold."""
    return [{**p, "vertices": [[x + dx, y] for x, y in p["vertices"]]} for p in items]

CHOICES = {
    "one": lambda m: m[4:5],
    "many": lambda m: m[1::2],
    "kit": lambda m: [p for p in m if p["set_id"] == 2],
    "all": lambda m: m[::-1],
}

@pytest.mark.parametrize("mode", MODES)
@pytest.mark.parametrize("which", CHOICES)
def test_locks_do_not_move(which, mode):
    probe.solve(DATA, RATIO, mode, 1, locks=CHOICES[which](away(solved(mode))))

def test_a_third_of_a_real_marker_stays():
    """What the web does: nest, let the user fix some pieces, nest the rest again."""
    data, ratio = load(garment(2)), {"S": 2, "M": 2, "L": 2, "XL": 2}
    first = probe.solve(data, ratio, "free", 2).items
    probe.solve(data, ratio, "free", 2.5, locks=away(first[::3], 0.123456789))

@pytest.mark.parametrize("mode", MODES)
def test_room_before_a_lock_is_used(mode):
    lock = put(3, "M", "B", 0, 1500.5, 100)
    items = probe.solve(DATA, RATIO, mode, locks=[lock]).items
    # Everything else needs about half of the cloth before it.
    assert probe.length(items) == probe.length([lock])

@pytest.mark.parametrize("mode", ["kit_one_way", "free"])
def test_locks_in_both_directions(mode):
    locks = [put(1, "S", "A", 180, 0, 0), put(2, "S", "C", 0, 500, 700)]
    locks += [put(3, "M", "B", 180, 700, 0)]
    items = probe.solve(DATA, RATIO, mode, locks=locks).items
    if mode == "kit_one_way":
        shape = {(p["id"], p["size"]): p["vertices"] for p in DATA["pieces"]}
        turns = {
            (p["set_id"], probe.angle(shape[p["piece_id"], p["size"]], p["vertices"])[0])
            for p in items
        }
        assert turns == {(1, 180), (2, 0), (3, 180)}

def test_lock_and_chosen_angle_agree():
    locks = [put(1, "S", "A", 180, 40, 40), put(3, "M", "A", 180, 500, 300)]
    probe.solve(DATA, RATIO, "free", locks=locks, angles={"A": 180, "C": 0})

def test_lock_against_the_upper_edge():
    top = put(2, "S", "B", 0, 333.3, DATA["W"] - 250)
    probe.solve(DATA, RATIO, "one_way", locks=[top])

@pytest.mark.parametrize(
    "locks",
    [
        [put(1, "S", "A", 0, 60, -0.008)],
        [put(1, "S", "C", 0, 0, 50), put(2, "S", "B", 0, 239.992, 50)],
    ],
    ids=["edge", "pair"],
)
def test_locks_that_are_legal_within_the_tolerance(locks):
    probe.solve(DATA, RATIO, "one_way", locks=locks)

B = put(1, "S", "B", 0, 100, 100)
IMPOSSIBLE = {
    "turned in one_way": ("one_way", [put(1, "S", "A", 180, 0, 0)], {}),
    "against its chosen angle": (
        "free",
        [put(1, "S", "A", 180, 0, 0)],
        dict(angles={"A": 0}),
    ),
    "one kit in two directions": (
        "kit_one_way",
        [put(1, "S", "A", 180, 0, 0), put(1, "S", "C", 0, 500, 0)],
        {},
    ),
    "on top of each other": ("free", [B, put(2, "S", "C", 0, 120, 120)], {}),
    "off the cloth": ("free", [put(1, "S", "B", 0, 0, 560)], {}),
    "beyond the table": ("free", [put(1, "S", "B", 0, 1200, 0)], dict(max_length=1500)),
}

@pytest.mark.parametrize("why", IMPOSSIBLE)
def test_impossible_locks_give_no_marker(why):
    mode, locks, rules = IMPOSSIBLE[why]
    assert probe.nest(DATA, RATIO, mode, 1, locks=locks, **rules).items is None

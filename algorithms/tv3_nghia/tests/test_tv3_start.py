"""Going on from a finished marker, as core.plan does with the best plan."""

import pytest

import algorithms.tv3_nghia.algorithm as tv3
from core.data import load

from . import probe
from .strange import garment, small

DATA, RATIO = small(), {"S": 2, "M": 1}
MODES = ["one_way", "kit_one_way", "free"]

@pytest.fixture(scope="module", autouse=True)
def built():
    probe.build()

@pytest.mark.parametrize("mode", MODES)
def test_the_marker_is_never_lost(mode):
    first = probe.solve(DATA, RATIO, mode).items
    again = probe.solve(DATA, RATIO, mode, start=first)
    assert probe.length(again.seen[0][1]) <= probe.length(first) + 1e-4
    assert probe.length(again.items) <= probe.length(first) + 1e-4

def test_place_does_not_run_again(monkeypatch):
    data, ratio = load(garment(2)), {"S": 1, "M": 2, "L": 1}
    first = probe.solve(data, ratio, "kit_one_way", 2).items
    names, launch = [], tv3.Race.launch
    monkeypatch.setattr(
        tv3.Race, "launch", lambda self, w, name, *a: (names.append(name), launch(self, w, name, *a))
    )
    probe.solve(data, ratio, "kit_one_way", 2, start=first)
    assert names and set(names) == {"nest"}

@pytest.mark.parametrize("mode", MODES)
def test_every_copy_can_be_locked(mode):
    """A kit can have two copies of a piece. Locking either one costs no cloth."""
    first = probe.solve(DATA, RATIO, mode).items
    for i in range(len(first)):
        out = probe.solve(DATA, RATIO, mode, 0.5, locks=[first[i]], start=first)
        assert probe.length(out.items) <= probe.length(first) + 1e-4


def test_a_marker_of_other_kits_is_ignored():
    other = probe.solve(DATA, {"S": 1}, "free").items
    probe.solve(DATA, RATIO, "free", start=other)


def moved(items, i, dx=0.0, dy=0.0):
    out = list(items)
    out[i] = {**out[i], "vertices": [[x + dx, y + dy] for x, y in out[i]["vertices"]]}
    return out


@pytest.mark.parametrize("mode", MODES)
def test_a_piece_dragged_onto_others_and_locked(mode):
    """What the web does after a drag: the lock has a new place, the marker overlaps."""
    data, ratio = load(garment(2)), {"S": 1, "M": 2, "L": 1}
    first = probe.solve(data, ratio, mode, 2).items
    now = moved(first, 3, dx=150)
    out = probe.solve(data, ratio, mode, 2, locks=[now[3]], start=now)
    # The first one it shows: everything that is not in the way has stayed.
    seen = out.seen[0][1]
    kept = sum(a["vertices"] == b["vertices"] for a in seen for b in now)
    assert kept >= len(now) // 2


@pytest.mark.parametrize("mode", MODES)
def test_missing_turned_and_outside_pieces_come_back(mode):
    first = probe.solve(DATA, RATIO, mode).items
    turned = {**first[1], "vertices": [[900 - x, 600 - y] for x, y in first[1]["vertices"]]}
    broken = moved([turned, *first[2:]], 2, dy=5000)
    probe.solve(DATA, RATIO, mode, start=broken)
    probe.solve(DATA, RATIO, mode, start=[])
    probe.solve(DATA, RATIO, mode, start=[first[0]] * 9)

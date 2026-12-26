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

def test_start_with_locks():
    first = probe.solve(DATA, RATIO, "free").items
    probe.solve(DATA, RATIO, "free", locks=first[2:4], start=first)

def test_a_marker_of_other_kits_is_ignored():
    other = probe.solve(DATA, {"S": 1}, "free").items
    probe.solve(DATA, RATIO, "free", start=other)

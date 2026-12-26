"""The cutting plan of many small markers: exact to the order, inside every limit."""

import json

import numpy as np
import pytest

from algorithms.tv3_nghia import plan
from algorithms.tv3_nghia.algorithm import nest_marker
from core.check import marker_length, validate
from core.data import load

from . import probe
from .strange import garment

MODES = ["one_way", "kit_one_way", "free"]
NO_MARGIN = {"bottom": 0, "top": 0}


@pytest.fixture(scope="module", autouse=True)
def built():
    probe.build()


def order(**sizes):
    return load({**garment(2), "order": sizes})


def solve(data, mode="free", seconds=6, **limits):
    return plan.make_plans(data, nest_marker, limits=limits, mode=mode, seconds=seconds)


def right(data, plans, mode="free", margin=None, **limits):
    """Every plan passes the check of the exam and none is there twice."""
    for p in plans:
        assert validate(data, p["result"], mode, None, limits, margin) == []
    assert len({json.dumps(p["result"], sort_keys=True) for p in plans}) == len(plans)
    fabric = [p["metrics"]["fabric"] for p in plans]
    assert fabric == sorted(fabric)


@pytest.mark.parametrize("mode", MODES)
def test_three_plans_without_limits(mode):
    data = order(S=20, M=31, L=7)
    plans = solve(data, mode)
    right(data, plans, mode)
    assert len(plans) >= 3


@pytest.mark.parametrize("limits", [dict(max_sets=1), dict(max_sets=2, max_layers=5)])
def test_three_plans_under_tight_limits(limits):
    data = order(S=20, M=31, L=7)
    plans = solve(data, "kit_one_way", **limits)
    right(data, plans, "kit_one_way", **limits)
    assert len(plans) >= 3


def test_a_short_table():
    data = order(S=20, M=31)
    one = solve(data, max_sets=1)[0]["result"]["placements"]
    longest = max(
        marker_length([p for p in one if p["marker_id"] == m])
        for m in {p["marker_id"] for p in one}
    )
    limits = dict(max_length=1.2 * longest)
    plans = solve(data, **limits)
    right(data, plans, **limits)
    assert plans


def test_a_table_shorter_than_a_piece_ends_at_once():
    begin = plan.time.monotonic()
    assert solve(order(S=5), seconds=30, max_length=10) == []
    assert plan.time.monotonic() - begin < 5


def test_the_margins_are_left_free():
    data, margin = order(S=6, M=4), {"bottom": 15, "top": 25}
    plans = plan.make_plans(data, nest_marker, margin=margin, seconds=4)
    right(data, plans, margin=margin)
    assert plans


def test_one_product():
    data = order(S=1)
    plans = solve(data, seconds=3)
    right(data, plans)
    assert plans


def test_stopped_by_the_user():
    begin = plan.time.monotonic()
    plan.make_plans(order(S=20), nest_marker, seconds=60, cancel=lambda: True)
    assert plan.time.monotonic() - begin < 10


def test_only_tight_limits_and_one_size_are_taken():
    data = order(S=20, M=31, L=7)
    kit = max(plan.kit_areas(data).values()) / data["W"]
    assert not plan.takes(data, {})
    assert not plan.takes(data, dict(max_layers=1, max_sets=8, max_length=10 * kit))
    assert plan.takes(data, dict(max_sets=2)) and plan.takes(data, dict(max_length=3 * kit))
    assert plan.takes(order(M=105), {})


def test_the_layers_always_make_the_order():
    """The integer program alone, with made-up lengths."""
    rng, data = np.random.default_rng(5), order(S=97, M=64, L=33)
    for _ in range(20):
        pool = plan.Pool(data, {}, NO_MARGIN)
        cost = pool.guess * rng.uniform(0.9, 1.1, len(pool.guess))
        plans = pool.plans(3, cost)
        assert len({tuple(sorted(p)) for _, p in plans}) == 3
        for fabric, p in plans:
            made = sum(n * pool.kits[i] for i, n in p.items())
            assert (made == pool.want).all()
            assert fabric == pytest.approx(sum(n * cost[i] for i, n in p.items()))

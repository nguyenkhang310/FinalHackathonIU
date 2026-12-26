"""The cutting plan of many small markers: exact to the order, inside every limit."""

import json

import numpy as np
import pytest

from algorithms.tv3_nghia import plan
from algorithms.tv3_nghia.algorithm import nest_marker
from core.check import check_marker, marker_length, validate
from core.data import key_of, load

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


@pytest.mark.parametrize("mode", MODES)
def test_two_markers_end_to_end(mode):
    """However two markers lie behind each other, they are a valid marker of all kits."""
    data, margin = order(S=20, M=31, L=7), {"bottom": 15, "top": 25}
    pool = plan.Pool(data, {}, margin)
    for kits in ([1, 0, 1], [1, 1, 0]):
        i = pool.row(kits)
        more = dict(mode=mode, margin=margin, seconds=1)
        out = plan.run(nest_marker, data, pool.named(i), **more)
        pool.busy.append(i)
        pool.learn(i, out)
    first, ways = pool.row([1, 0, 1]), 1 if mode == "one_way" else 3
    # Each with itself, then one behind the other in both orders.
    for layers in ({first: 26, i: 7}, {first: 7, i: 7}):
        pool.joins.clear()
        pool.plans = lambda *_, now=layers, **__: [(0, now)]
        for _ in range(2 * ways):
            row, items = pool.join(turns=mode != "one_way")
            errors, kits = check_marker(data, items, mode, {}, margin)
            assert errors == [] and kits == pool.named(row)
        assert len(pool.joins) == 2 * ways
    assert (pool.kits.sum(1) <= pool.most).all()


def test_joined_markers_make_the_order(monkeypatch):
    monkeypatch.setattr(plan, "SEAM", 1)
    monkeypatch.setenv("TV3_WORKERS", "4")
    data = order(S=20, M=31, L=7)
    plans = plan.make_plans(data, nest_marker, seconds=12)
    right(data, plans)
    longest = max(m["length"] for m in plans[0]["metrics"]["markers"])
    limits = dict(max_sets=4, max_length=1000 * longest)
    plans = plan.make_plans(data, nest_marker, limits=limits, seconds=12)
    right(data, plans, **limits)


def test_another_machine_goes_on_from_the_known_markers():
    data, known = order(S=20, M=31, L=7), {}

    def noted(inner, ratio, mode, **more):
        items = nest_marker(inner, ratio, mode, **more)
        key = key_of(ratio)
        if items and marker_length(items) <= marker_length(known.get(key, items)):
            known[key] = items
        return items

    def nothing(*_, **__):
        return None

    first = plan.make_plans(data, noted, seconds=6)
    again = plan.make_plans(data, nothing, seconds=2, known=known)
    right(data, again)
    fabric = [plans[0]["metrics"]["fabric"] for plans in (first, again)]
    assert len(again) >= 3 and fabric[1] <= fabric[0] + 1e-6


def test_many_cores_take_every_order(monkeypatch):
    monkeypatch.setenv("TV3_WORKERS", str(plan.CROWD))
    assert plan.takes(order(S=20, M=31, L=7), {})


def test_an_order_of_many_sizes():
    """Too many ratios to try, so the plans listed by core.plan are nested."""
    one = [p for p in garment(2)["pieces"] if p["size"] == "S"]
    sizes, pieces = [str(n) for n in range(30, 38)], []
    for n, s in enumerate(sizes):
        grow = 1 + 0.02 * n
        for p in one:
            more = [[x * grow, y * grow] for x, y in p["vertices"]]
            pieces.append({**p, "size": s, "vertices": more})
    wanted = {s: 11 + 37 * (n + 1) % 60 for n, s in enumerate(sizes)}
    data = load(dict(W=1500, order=wanted, pieces=pieces))
    pool = plan.Pool(data, {}, NO_MARGIN)
    assert len(pool.kits) < plan.COLUMNS and (pool.kits.sum(1) == 1).sum() == len(sizes)
    plans = solve(data, seconds=10)
    right(data, plans)
    assert len(plans) >= 3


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


def test_the_guess_of_the_model_leads_the_first_tries():
    data = order(S=20, M=31, L=7)
    pool = plan.Pool(data, {}, NO_MARGIN)
    best = pool.row([2, 1, 0])
    points = np.full(len(pool.kits), -1.0)
    points[best] = 5
    pool.hint(points)
    assert np.argmin(pool.guess / pool.ideal) == best and best in pool.queue()
    assert (pool.guess >= pool.floor).all()
    # A marker that was nested counts for more than any guess.
    pool.busy.append(best)
    pool.learn(best, dict(ok=True, length=2 * pool.ideal[best], placements=[]))
    assert pool.lengths()[best] == 2 * pool.ideal[best]

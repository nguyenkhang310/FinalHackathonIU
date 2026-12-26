"""The way of the knife: every piece once, true lengths, never worse than the zigzag."""

import copy
import math

import numpy as np
import pytest

from core import cutting_path as cp
from tests.test_api import web  # noqa: F401
from tests.test_replanning import DATA, START


def piece(points, x=0, y=0, sid=1):
    v = [[a + x, b + y] for a, b in points]
    return dict(set_id=sid, size="S", piece_id="A", vertices=v)


SQUARE = [[0, 0], [100, 0], [100, 100], [0, 100]]
HOOK = [[0, 0], [300, 0], [300, 80], [80, 80], [80, 200], [0, 200]]


def scatter(n, seed=0):
    """Pieces of different shapes and sizes anywhere on a cloth of 6 by 1.5 m."""
    rng, out = np.random.default_rng(seed), []
    for _ in range(n):
        shape = [SQUARE, HOOK, [[0, 0], [150, 20], [60, 170]]][rng.integers(3)]
        k = rng.uniform(0.4, 1.6)
        points = [[a * k, b * k] for a, b in shape]
        out.append(piece(points, rng.uniform(0, 5500), rng.uniform(0, 1100)))
    return out


def walk(items, route, start, back):
    """The idle way measured again, corner by corner, without the module's own sums."""
    at, idle = start, 0
    for i, k in zip(route["order"], route["entry"], strict=True):
        idle += math.dist(at, items[i]["vertices"][k])
        at = items[i]["vertices"][k]  # a closed line ends where it began
    return (idle + (math.dist(at, start) if back else 0)) / 1000


def sound(items, start=(0, 0), back=False, **more):
    out = cp.solve(items, start, back, **more)
    cut = sum(
        math.dist(a, b)
        for p in items
        for a, b in zip(
            p["vertices"], p["vertices"][1:] + p["vertices"][:1], strict=True
        )
    )
    assert set(out["routes"]) == set(cp.METHODS)
    for r in out["routes"].values():
        assert sorted(r["order"]) == list(range(len(items)))
        assert r["cut"] == pytest.approx(cut / 1000)
        assert r["idle"] == pytest.approx(walk(items, r, start, back), abs=1e-9)
        assert r["total"] == pytest.approx(r["cut"] + r["idle"])
    best, old = out["routes"][out["best"]], out["routes"]["serpentine"]
    assert best["idle"] <= old["idle"] + 1e-9
    assert out["routes"]["two_opt"]["idle"] <= old["idle"] + 1e-9
    assert out["routes"]["two_opt"]["idle"] <= out["routes"]["nearest"]["idle"] + 1e-9
    return out


def test_one_piece_and_the_units():
    out = sound([piece(SQUARE, 300, 400)])
    r = out["routes"][out["best"]]
    # 4 sides of 100 mm, and 500 mm from the corner of the cloth to the piece.
    assert r["cut"] == pytest.approx(0.4) and r["idle"] == pytest.approx(0.5)
    assert out["best"] == "serpentine"  # nothing to gain
    there_and_back = sound([piece(SQUARE, 300, 400)], back=True)
    assert there_and_back["routes"]["serpentine"]["idle"] == pytest.approx(1.0)


def test_no_idle_way_at_all():
    out = sound([piece(SQUARE)])
    assert out["routes"]["serpentine"]["idle"] == 0
    assert all(r["reduction"] == 0 for r in out["routes"].values())
    # All three touch in one corner. After the way to it, nothing is idle.
    out = sound([piece(SQUARE), piece(SQUARE, 100, 0), piece(SQUARE, 100, 100)])
    assert out["routes"]["two_opt"]["idle"] == pytest.approx(math.hypot(0.1, 0.1))


def test_near_and_far_pieces():
    near = [piece(SQUARE, 120 * i, 0) for i in range(6)]
    items = [near[0], piece(HOOK, 5000, 1200), *near[1:]]
    out = sound(items)
    best = out["routes"][out["best"]]
    assert best["order"][-1] == 1  # the far one comes last
    assert out["routes"]["file"]["idle"] > 2 * best["idle"]


def test_equal_distances_give_the_same_answer_every_time():
    items = [piece(SQUARE, x, y) for x in (0, 200, 400) for y in (0, 200, 400)]
    first = cp.solve(items)
    cp.kept.clear()
    again = cp.solve(items)
    for m in cp.METHODS:
        for k in ("order", "entry", "idle"):
            assert first["routes"][m][k] == again["routes"][m][k]


@pytest.mark.parametrize("seed", range(4))
@pytest.mark.parametrize("start,back", [((0, 0), False), ((3000, 1500), True)])
def test_any_marker_is_never_worse_than_the_zigzag(seed, start, back):
    out = sound(scatter(5 + 25 * seed, seed), start, back)
    if seed:
        assert out["best"] == "two_opt" and out["routes"]["two_opt"]["reduction"] > 5


def test_small_markers_get_the_true_optimum():
    """Against every order and every corner of five triangles."""
    from itertools import permutations

    items = [
        piece([[0, 0], [90, 10], [30, 80]], x, y)
        for x, y in [(0, 300), (700, 0), (150, 900), (650, 600), (300, 200)]
    ]
    shapes = cp.outlines(items)
    exact = min(
        cp.best_entries(shapes, list(o), np.zeros(2), None)[1]
        for o in permutations(range(5))
    )
    assert sound(items)["routes"]["two_opt"]["idle"] == pytest.approx(exact / 1000)


def test_a_marker_that_changed_gets_a_new_way():
    items = scatter(12, 3)
    before = copy.deepcopy(items)
    first = cp.solve(items)
    assert items == before, "Vị trí mảnh không được đổi"
    assert cp.solve(copy.deepcopy(items)) is first
    items[4]["vertices"] = [[x + 40, y] for x, y in items[4]["vertices"]]
    second = sound(items)
    assert second["key"] != first["key"]
    assert cp.solve(items, (10, 0))["key"] != second["key"]


def test_time_is_limited_on_a_large_marker():
    import time

    begin = time.monotonic()
    sound(scatter(300, 9), seconds=0.5)
    assert time.monotonic() - begin < 4


def test_a_plan_counts_spreads_and_not_layers():
    out = cp.of_plan(START)
    idle = {m["marker_id"]: m["routes"][m["best"]]["idle"] for m in out["markers"]}
    # Marker 1 is spread twice with 80 layers: the knife goes through it twice.
    assert [m["spreads"] for m in out["markers"]] == [2, 1, 1, 1]
    want = 2 * idle[1] + idle[2] + idle[3] + idle[4]
    assert out["total"]["after"] == pytest.approx(want)
    assert out["total"]["spreads"] == 5
    assert out["total"]["after"] <= out["total"]["before"]


def test_path_of_the_web(web):  # noqa: F811
    body = dict(data=DATA, result=START, head=dict(start=[0, 0], back=True))
    before = copy.deepcopy(START)
    r = web[0].post("/api/path", json=body)
    assert r.status_code == 200, r.text
    out = r.json()
    assert START == before and [m["back"] for m in out["markers"]] == [True] * 4
    for m in out["markers"]:
        items = [p for p in START["placements"] if p["marker_id"] == m["marker_id"]]
        for route in m["routes"].values():
            assert route["idle"] == pytest.approx(walk(items, route, (0, 0), True))
    # A marker with a fault has no way.
    wrong = copy.deepcopy(START)
    wrong["placements"][0]["vertices"][0][0] += 50
    r = web[0].post("/api/path", json={**body, "result": wrong})
    assert r.status_code == 422 and "Sửa lỗi" in r.json()["detail"]

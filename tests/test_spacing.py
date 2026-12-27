"""The gap between the pieces that the user may ask for. The exam lets them touch."""

import itertools

import pytest
import shapely as sh

from core import jobs, recut
from core.check import TOL, check_marker, overlaps, validate
from core.data import load
from core.nest import algorithm, run
from core.spacing import grown

L = [[0, 0], [400, 0], [400, 90], [120, 130], [110, 600], [0, 600]]
STAR = [[0, 0], [150, 60], [320, 0], [250, 160], [320, 330], [150, 260], [0, 330]]
DATA = load(
    dict(
        W=1200,
        order={"S": 20, "M": 10},
        pieces=[
            dict(id=i, size=s, quantity=n, vertices=[[x * k, y * k] for x, y in v])
            for s, k in (("S", 1), ("M", 1.07))
            for i, n, v in (("L", 2, L), ("STAR", 1, STAR))
        ],
    )
)


def closest(items):
    polygons = [sh.Polygon(p["vertices"]) for p in items]
    return min(a.distance(b) for a, b in itertools.combinations(polygons, 2))


@pytest.mark.parametrize("by", [0.5, 2.5, 20])
@pytest.mark.parametrize("v", [L, STAR])
def test_the_grown_outline_holds_every_point_that_is_too_near(v, by):
    circle = sh.buffer(sh.Polygon(v), by, quad_segs=200)
    quick, exact = (sh.Polygon(grown(v, by, e)) for e in (False, True))
    assert sh.difference(circle, quick).area < 1e-6
    assert sh.hausdorff_distance(quick, circle) < 0.3 * by
    assert sh.hausdorff_distance(exact, circle) < 0.004
    assert sh.difference(exact, circle).area < 0.01


def test_the_checker_measures_the_gap_by_itself():
    square = [[0, 0], [100, 0], [100, 100], [0, 100]]
    pair = lambda d: [sh.Polygon([[x + s, y] for x, y in square]) for s in (0, 100 + d)]
    assert overlaps(pair(0)) == []  # touching is allowed by the exam
    assert overlaps(pair(4.98), 5) == [(0, 1)]
    assert overlaps(pair(4.995), 5) == [] == overlaps(pair(5), 5)
    data = load(dict(W=100, order={"S": 1}, pieces=[
        dict(id="A", size="S", quantity=2, vertices=square)]))  # fmt: skip
    kit = [dict(set_id=1, size="S", piece_id="A",
                vertices=[[x + d, y] for x, y in square]) for d in (0, 103)]  # fmt: skip
    assert check_marker(data, kit, "free")[0] == []
    (error,) = check_marker(data, kit, "free", margin=dict(gap=5))[0]
    assert "chưa đủ 5 mm" in error


@pytest.mark.parametrize("mode", ["one_way", "kit_one_way", "free"])
@pytest.mark.parametrize("gap", [0.3, 6])
def test_a_marker_keeps_the_gap_and_may_touch_the_edge(mode, gap):
    ratio, margin = {"S": 2, "M": 1}, dict(gap=gap)
    solver = algorithm(jobs.ALGORITHM)
    out = run(solver, DATA, ratio, mode, margin=margin, seconds=3)
    assert out["ok"], out["errors"]
    assert gap - TOL <= closest(out["placements"]) < gap + 2
    ys = [y for p in out["placements"] for _, y in p["vertices"]]
    assert -TOL <= min(ys) < 2 and max(ys) <= DATA["W"] + TOL
    assert min(x for p in out["placements"] for x, _ in p["vertices"]) < 0.5

    held = out["placements"][:2]
    more = dict(margin=margin, locks=held, start=out["placements"], seconds=3)
    again = run(solver, DATA, ratio, mode, max_length=out["length"] + 1, **more)
    assert again["ok"], again["errors"]
    assert again["length"] <= out["length"] + TOL
    assert closest(again["placements"]) >= gap - TOL


def test_a_whole_order_and_a_recut_keep_the_gap():
    settings = jobs.Settings(margin=dict(gap=4), limits=dict(max_length=2600))
    out = jobs.solve_plan(DATA, settings, 6, lambda **k: None, lambda: False)
    assert len(out["plans"]) >= 3
    for p in out["plans"]:
        assert not validate(DATA, p["result"], margin=dict(gap=4), mode="free")
        assert jobs.export(DATA, p["result"], settings)
        for m in p["result"]["markers"]:
            mine = [x for x in p["result"]["placements"]
                    if x["marker_id"] == m["marker_id"]]  # fmt: skip
            assert closest(mine) >= 4 - TOL
    spoilt = [dict(piece_id="L", size="S", turn=t, layers=2) for t in (0, 180, 0)]
    small = recut.marker(DATA["W"], DATA["pieces"], spoilt, settings, seconds=2)
    assert closest(small["items"]) >= 4 - TOL


def test_a_dropped_piece_stops_at_the_gap():
    items = [
        dict(set_id=1, size="S", piece_id="STAR", vertices=STAR),
        dict(set_id=2, size="S", piece_id="STAR",
             vertices=[[x + 310, y] for x, y in STAR]),
    ]  # fmt: skip
    for gap in (0, 7):
        settings = jobs.Settings(margin=dict(gap=gap))
        v = jobs.nudge(DATA, items, 1, settings)
        away = sh.Polygon(v).distance(sh.Polygon(STAR))
        assert gap - TOL <= away < gap + 0.1

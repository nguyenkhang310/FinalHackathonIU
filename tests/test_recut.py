"""Flaws in the cloth: which pieces are cut again, and what the ticket says about it."""

from collections import Counter

import pytest
import shapely as sh

from core import recut
from core.check import overlaps, pose
from core.jobs import Settings
from tests.test_api import grown, web  # noqa: F401  (web is a fixture)
from tests.test_replanning import DATA, START, Desk

PATTERN = {(p["id"], p["size"]): p["vertices"] for p in DATA["pieces"]}


def spoilt(*rows):
    keys = ("piece_id", "size", "turn", "layers")
    return [dict(zip(keys, r, strict=True)) for r in rows]


def proper(found, W=DATA["W"], low=0, high=0):
    """Every piece is a pattern that was only moved, on the cloth and apart."""
    polygons = []
    for p in found["items"]:
        assert pose(PATTERN[p["piece_id"], p["size"]], p["vertices"]) is not None
        polygons.append(sh.Polygon(p["vertices"]))
        x0, y0, x1, y1 = polygons[-1].bounds
        assert x0 >= -0.01 and y0 >= low - 0.01 and y1 <= W - high + 0.01
        assert x1 <= found["length"] * 1000 + 0.01
    assert not overlaps(polygons)
    return Counter((p["piece_id"], p["size"]) for p in found["items"])


@pytest.fixture
def ids():
    return sorted({p["id"] for p in DATA["pieces"]})


def test_flaws_through_the_same_layers_need_one_spread(ids):
    rows = spoilt((ids[0], "S", 0, 2), (ids[0], "S", 0, 2), (ids[1], "M", 0, 2))
    found = recut.marker(DATA["W"], DATA["pieces"], rows, Settings(mode="one_way"), 2)
    assert found["layers"] == 2
    assert proper(found) == {(ids[0], "S"): 2, (ids[1], "M"): 1}
    assert {(p["piece_id"], p["count"]) for p in found["pieces"]} == {
        (ids[0], 4),
        (ids[1], 2),
    }
    assert found["fabric"] == pytest.approx(2 * found["length"])


@pytest.mark.parametrize("mode", ["one_way", "kit_one_way"])
def test_a_new_piece_keeps_the_direction_of_the_old_one(mode, ids):
    turn = 180 if mode == "kit_one_way" else 0
    rows = spoilt((ids[0], "L", turn, 1), (ids[1], "L", turn, 1))
    found = recut.marker(DATA["W"], DATA["pieces"], rows, Settings(mode=mode), 2)
    for p in found["items"]:
        assert pose(PATTERN[p["piece_id"], "L"], p["vertices"]) == turn


def test_margins_and_kept_angles_count_for_the_small_marker_too(ids):
    settings = Settings(
        mode="free", angles={ids[0]: 180}, margin=dict(bottom=20, top=30)
    )
    rows = spoilt((ids[0], "XL", 180, 1), (ids[1], "XL", 0, 3))
    found = recut.marker(DATA["W"], DATA["pieces"], rows, settings, 2)
    proper(found, low=20, high=30)
    for p in found["items"]:
        if p["piece_id"] == ids[0]:
            assert pose(PATTERN[ids[0], "XL"], p["vertices"]) == 180


def test_a_plan_without_a_ticket_gets_its_marker(web, ids):  # noqa: F811
    body = dict(data=DATA, settings={}, spoilt=spoilt((ids[0], "S", 0, 1)))
    r = web[0].post("/api/recut", json=body)
    assert r.status_code == 200, r.text
    assert proper(r.json()) == {(ids[0], "S"): 1}
    body["spoilt"] = spoilt(("không có", "S", 0, 1))
    assert web[0].post("/api/recut", json=body).status_code == 422
    assert web[0].post("/api/recut", json={**body, "spoilt": []}).status_code == 422


@pytest.fixture
def desk(web):  # noqa: F811
    return Desk(web[0])


def show(desk):
    r = desk.client.get("/api/ticket", headers=desk.auth, params=dict(plan=True))
    assert r.status_code == 200, r.text
    return r.json()


def test_flaw_recut_and_done_on_a_ticket(desk):
    first = show(desk)
    assert first["flaws"] == [] and first["recuts"] == []
    r = desk.post("/flaws", version=1, at=0, layers=1, spread=1)
    assert r.status_code == 200, r.text
    assert r.json()["stamp"] > first["stamp"]
    # The same place again changes the layers, it is not another piece.
    r = desk.post("/flaws", version=1, at=0, layers=2, spread=1)
    [flaw] = r.json()["flaws"]
    assert flaw["layers"] == 2 and flaw["marker_id"] == 1
    made = desk.post("/recut")
    assert made.status_code == 200, made.text
    [row] = made.json()["recuts"]
    assert row["flaws"] == [flaw["id"]] and row["layers"] == 2 and not row["done"]
    assert len(row["items"]) == 1
    # The order and the plan stay as they were.
    now = show(desk)
    for k in ("order", "markers", "spreads", "placements", "fabric", "efficiency"):
        assert now[k] == first[k]
    light = desk.client.get("/api/ticket", headers=desk.auth).json()
    assert "items" not in light["recuts"][0]
    # One more flaw makes the small marker old.
    desk.post("/flaws", version=1, at=1, layers=1)
    assert desk.post("/recut/1", done=True).status_code == 409
    [row] = desk.post("/recut").json()["recuts"]
    assert len(row["flaws"]) == 2
    assert desk.post("/recut/1", done=True).json()["recuts"][0]["done"]
    # What was cut again is settled. A new flaw starts the next small marker.
    assert desk.post("/recut").status_code == 422
    desk.post("/flaws", version=1, at=2, layers=1)
    rows = desk.post("/recut").json()["recuts"]
    assert [r["id"] for r in rows] == [1, 2] and [r["done"] for r in rows] == [True, False]
    assert desk.post("/recut/1", done=False).status_code == 409
    assert desk.post("/recut/2", done=True).json()["recuts"][1]["done"]
    assert not desk.post("/recut/2", done=False).json()["recuts"][1]["done"]


def test_flaws_that_can_not_be(desk):
    many = len(START["placements"])
    assert desk.post("/flaws", version=2, at=0).status_code == 409
    assert desk.post("/flaws", version=1, at=many).status_code == 422
    assert desk.post("/flaws", version=1, at=0, layers=81).status_code == 422
    assert desk.post("/flaws", version=1, at=0, spread=3).status_code == 422
    drop = lambda key: desk.client.delete(
        f"/api/ticket/flaws/{key}", headers=desk.auth
    )
    assert drop(1).status_code == 404
    desk.post("/flaws", version=1, at=3)
    assert drop(1).json()["flaws"] == []


def test_the_progress_and_the_planner_see_the_flaws(desk):
    desk.post("/flaws", version=1, at=5, layers=3, x=100.0, y=20.0)
    desk.post("/recut")
    now = desk.mark(done=[1]).get()
    assert len(now["flaws"]) == 1 and len(now["recuts"]) == 1
    assert "items" not in now["recuts"][0]

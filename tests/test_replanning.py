"""The order changes while the table is cutting: counts, plans, versions, conflicts."""

import json
import time

import pytest

from core import api, cutting_path, jobs, replanning, tickets
from core.check import marker_length, validate
from core.data import load
from tests.test_api import grown, wait, web  # noqa: F401  (web is a fixture)

FIRST = {"S": 200, "M": 275, "L": 250, "XL": 200}
SCALE = {"S": 1, "M": 1.05, "L": 1.1, "XL": 1.15}
PIECES = [p for s, k in SCALE.items() for p in grown(s, k)]
DATA = dict(W=900, order=FIRST, pieces=PIECES)


def row(data, ratio, mode="free", *, max_length=None, report=None, **_):
    """A marker without any search: columns of pieces, one after another."""
    items, x, y, wide, sid = [], 0, 0, 0, 0
    for size, kits in ratio.items():
        for _ in range(kits):
            sid += 1
            for p in data["pieces"]:
                if p["size"] != size:
                    continue
                w, h = (max(v[k] for v in p["vertices"]) for k in (0, 1))
                for _ in range(p["quantity"]):
                    if y + h > data["W"]:
                        x, y, wide = x + wide, 0, 0
                    v = [[a + x, b + y] for a, b in p["vertices"]]
                    items.append(
                        dict(set_id=sid, size=size, piece_id=p["id"], vertices=v)
                    )
                    y, wide = y + h, max(wide, w)
    if max_length and marker_length(items) > max_length:
        return None
    if report:
        report(items)
    return items


@pytest.fixture
def quick(monkeypatch):
    monkeypatch.setattr(jobs, "solver", lambda: row)


def plan_of(*markers, data=DATA):
    return dict(
        markers=[dict(marker_id=i, spreads=n) for i, (_, n) in enumerate(markers, 1)],
        placements=[
            dict(marker_id=i, **p)
            for i, (ratio, _) in enumerate(markers, 1)
            for p in row(data, ratio)
        ],
    )


EVEN = {"S": 1, "M": 1, "L": 1, "XL": 1}
# 925 products. The first two spreads give 160 of every size.
START = plan_of(
    (EVEN, [80, 80]),
    ({"S": 1, "M": 2, "L": 2, "XL": 1}, [40]),
    ({"M": 1}, [35]),
    ({"L": 1}, [10]),
)


class Desk:
    """The browser of the planner, with one ticket."""

    def __init__(self, client, result=START, data=DATA, **more):
        self.client = client
        body = dict(name="don.json", data=data, result=result, **more)
        made = client.post("/api/tickets", json=body)
        assert made.status_code == 201, made.text
        self.auth = {"Authorization": "Bearer " + made.json()["token"]}

    def get(self, path="production"):
        r = self.client.get("/api/ticket/" + path, headers=self.auth)
        assert r.status_code == 200, r.text
        return r.json()

    def post(self, path, **body):
        return self.client.post("/api/ticket" + path, json=body, headers=self.auth)

    def mark(self, done=(), doing=()):
        now = self.get()
        r = self.post(
            "",
            revision=now["revision"],
            completed=list(done),
            started=list(doing),
            issue=now["issue"],
            issueAt=now["issueAt"],
        )
        assert r.status_code == 200, r.text
        return self

    def ask(self, order, seconds=3, **limits):
        r = self.post("/replan", order=order, limits=limits, seconds=seconds)
        assert r.status_code == 202, r.text
        return r.json()["id"]

    def solve(self, order, **more):
        key = self.ask(order, **more)
        return key, wait(self.client, key)

    def apply(self, key, plan, revision=None):
        if revision is None:
            revision = self.get()["revision"]
        return self.post("/apply", job=key, plan=plan, revision=revision)


@pytest.fixture
def desk(web, quick):  # noqa: F811
    return Desk(web[0])


def column(tally, key):
    return {r["size"]: r[key] for r in tally["sizes"]}


def products(result):
    """By size, straight from the exam's format: kits by set_id, times the layers."""
    out = {}
    for m in result["markers"]:
        kits = {
            p["set_id"]: p["size"]
            for p in result["placements"]
            if p["marker_id"] == m["marker_id"]
        }
        for s in kits.values():
            out[s] = out.get(s, 0) + sum(m["spreads"])
    return out


def sound(job, need, limits=None):
    assert job["status"] == "done", job["error"]
    assert job["result"]["plans"]
    for p in job["result"]["plans"]:
        assert set(p["result"]) == {"markers", "placements"}
        data = load({**DATA, "order": need})
        assert validate(data, p["result"], "free", limits=limits) == []
        assert products(p["result"]) == need
    return job["result"]["plans"]


def test_fifty_more_xl_after_640_were_cut(desk):
    desk.mark(done=[1, 2])
    order = {**FIRST, "XL": 250}
    seen = desk.post("/impact", order=order).json()
    left = {"S": 40, "M": 115, "L": 90, "XL": 90}
    assert column(seen["tally"], "done") == dict.fromkeys(FIRST, 160)
    assert column(seen["tally"], "need") == left == seen["need"]
    total = seen["tally"]["total"]
    assert (total["order"], total["done"], total["need"]) == (975, 640, 335)
    assert total["first"] == 925 and total["surplus"] == 0

    key, job = desk.solve(order)
    plans = sound(job, left)
    assert {"keep", "full"} <= {p["kind"] for p in plans}
    kept = next(p for p in plans if p["kind"] == "keep")
    assert kept["kept"] == [3, 4, 5] and kept["replaced"] == []
    full = next(p for p in plans if p["kind"] == "full")
    assert full["kept"] == [] and full["replaced"] == [3, 4, 5]
    # Nothing is in force before the planner says so.
    assert desk.get()["version"] == 1

    after = desk.apply(key, plans.index(full)).json()
    assert after["version"] == 2 and after["tally"]["total"]["done"] == 640
    assert column(after["tally"], "pending") == left
    assert [t["id"] for t in after["spreads"] if t["status"] == "done"] == [1, 2]
    assert all(t["id"] > 5 for t in after["spreads"][2:])


def test_a_smaller_order_that_is_still_more_than_was_cut(desk):
    desk.mark(done=[1, 2])
    order = {"S": 180, "M": 200, "L": 200, "XL": 170}
    key, job = desk.solve(order)
    plans = sound(job, {"S": 20, "M": 40, "L": 40, "XL": 10})
    after = desk.apply(key, 0).json()
    made = column(after["tally"], "done"), column(after["tally"], "pending")
    assert {s: made[0][s] + made[1][s] for s in order} == order
    assert plans[0]["compare"]["changed"] > 0


def test_fewer_ordered_than_cut_is_called_surplus(desk):
    desk.mark(done=[1, 2])
    order = {"S": 100, "M": 160, "L": 200, "XL": 160}
    seen = desk.post("/impact", order=order).json()["tally"]
    assert column(seen, "surplus") == {"S": 60, "M": 0, "L": 0, "XL": 0}
    assert column(seen, "need") == {"S": 0, "M": 0, "L": 40, "XL": 0}
    key, job = desk.solve(order)
    sound(job, {"L": 40})
    after = desk.apply(key, 0).json()
    assert column(after["tally"], "surplus")["S"] == 60
    assert column(after["tally"], "done")["S"] == 160


def test_nothing_cut_yet(desk):
    order = {**FIRST, "M": 300, "XL": 150}
    key, job = desk.solve(order)
    sound(job, order)
    after = desk.apply(key, job["result"]["best"]).json()
    assert after["tally"]["total"]["done"] == 0
    assert column(after["tally"], "pending") == order


def test_everything_cut_then_more_is_ordered(desk):
    desk.mark(done=[1, 2, 3, 4, 5])
    key, job = desk.solve({**FIRST, "L": 270})
    plans = sound(job, {"L": 20})
    # The paper of a marker that was cut can be used once more.
    assert plans[0]["kind"] == "keep" and plans[0]["compare"]["new_markers"] == 0
    after = desk.apply(key, 0).json()
    assert [t["id"] for t in after["spreads"][:5]] == [1, 2, 3, 4, 5]


def test_nothing_left_never_reaches_the_solver(desk, monkeypatch):
    desk.mark(done=[1, 2])

    def never(*_, **__):
        raise AssertionError("Không còn gì để giác")

    monkeypatch.setattr(replanning, "solve_plan", never)
    key, job = desk.solve(dict.fromkeys(FIRST, 160))
    (only,) = job["result"]["plans"]
    assert only["kind"] == "stop" and only["replaced"] == [3, 4, 5]
    assert only["result"] == dict(markers=[], placements=[])
    after = desk.apply(key, 0).json()
    assert [t["id"] for t in after["spreads"]] == [1, 2]
    assert after["tally"]["total"]["need"] == 0


def test_a_table_that_is_too_short(web, quick, monkeypatch):  # noqa: F811
    margin, low = dict(margin=dict(top=300)), {**DATA, "W": 600}
    result = plan_of((EVEN, [160]), ({"M": 1}, [115]), ({"L": 1}, [90]), data=low)
    result["markers"].append(dict(marker_id=4, spreads=[40]))
    more = row(low, {"S": 1, "XL": 1})
    result["placements"] += [dict(marker_id=4, **p) for p in more]
    desk = Desk(web[0], result, settings=margin).mark(done=[1])
    r = desk.post("/replan", order=FIRST, limits=dict(max_length=200), seconds=2)
    assert r.status_code == 422 and "bàn cắt chỉ dài" in r.json()["detail"]
    # Every kit fits on 470 mm, but only for a planner that searches.
    need = {r["size"]: r["need"] for r in desk.get()["tally"]["sizes"] if r["need"]}
    _, job = desk.solve(FIRST, max_length=470)
    for p in sound(job, need, limits=dict(max_length=470)):
        rest = load({**DATA, "order": need})
        assert validate(rest, p["result"], "free", margin=dict(top=300)) == []
    monkeypatch.setattr(jobs, "planner", lambda *_: None)
    _, job = desk.solve(FIRST, max_length=470)
    assert job["status"] == "failed" and "chiều dài bàn cắt" in job["error"]
    assert desk.get()["version"] == 1


def test_new_limits_hold_for_what_is_left_only(desk):
    desk.mark(done=[1], doing=[2])
    limits = dict(max_layers=30, max_length=1500)
    seen = desk.post("/impact", order=FIRST, limits=limits).json()["spreads"]
    assert [t["fits"] for t in seen] == [True, True, False, False, True]
    assert "chiều dài" in seen[2]["why"] or "Dài hơn" in seen[2]["why"]
    assert "lớp" in seen[3]["why"]
    key, job = desk.solve(FIRST, **limits)
    left = {"S": 40, "M": 115, "L": 90, "XL": 40}
    sound(job, left, limits)
    after = desk.apply(key, 0).json()
    assert [t["layers"] for t in after["spreads"][:2]] == [80, 80]
    assert after["limits"]["max_layers"] == 30


def test_a_spread_on_the_table_is_never_changed(desk):
    desk.mark(done=[1], doing=[2, 3])
    order = {**FIRST, "S": 210}
    seen = desk.post("/impact", order=order).json()["tally"]
    assert column(seen, "doing") == {"S": 120, "M": 160, "L": 160, "XL": 120}
    # Cut and on the table both stay out of what the solver gets.
    left = {"S": 10, "M": 35, "L": 10}
    assert {s: n for s, n in column(seen, "need").items() if n} == left
    key, job = desk.solve(order)
    for p in sound(job, left):
        assert not {1, 2, 3} & {*p["replaced"], *p["kept"]}
    before = desk.get()["spreads"][:3]
    after = desk.apply(key, len(job["result"]["plans"]) - 1).json()
    assert after["spreads"][:3] == before


def test_progress_from_the_phone_while_solving(desk, web):  # noqa: F811
    desk.mark(done=[1])
    key, job = desk.solve({**FIRST, "XL": 250})
    seen = desk.get()["revision"]
    phone = dict(revision=seen, completed=[1, 2], issue="", issueAt=None)
    r = web[1].post("/api/ticket", json=phone, headers=desk.auth)
    assert r.status_code == 200
    # Both with the old number and with the new one.
    for revision in (seen, seen + 1):
        r = desk.apply(key, 0, revision)
        assert r.status_code == 409 and "tính lại" in r.json()["detail"]
    now = desk.get()
    assert now["version"] == 1 and now["tally"]["total"]["done"] == 640


def test_the_same_request_twice_and_an_old_one(desk):
    desk.mark(done=[1, 2])
    key, job = desk.solve({**FIRST, "XL": 250})
    revision = desk.get()["revision"]
    first = desk.apply(key, 0, revision)
    again = desk.apply(key, 0, revision)
    assert first.status_code == again.status_code == 200
    assert first.json()["spreads"] == again.json()["spreads"]
    assert again.json()["version"] == 2 and again.json()["revision"] == revision + 1
    # Another way of the same job belongs to a plan that is gone.
    assert desk.apply(key, len(job["result"]["plans"]) - 1).status_code == 409


def test_history_and_routes_are_kept(desk):
    desk.mark(done=[1, 2])
    old = desk.get("versions/1")
    assert set(old["routes"]) == {"1", "2", "3", "4"}
    key, job = desk.solve({**FIRST, "XL": 250})
    full = next(i for i, p in enumerate(job["result"]["plans"]) if p["kind"] == "full")
    after = desk.apply(key, full).json()
    first, second = after["versions"]
    assert first["completed"] == [1, 2] and first["replaced"] == [3, 4, 5]
    assert first["order"] == FIRST and second["order"]["XL"] == 250
    assert second["change"]["products"] == 50 and second["strategy"] == "full"
    assert desk.get("versions/1")["placements"] == old["placements"]
    new = desk.get("versions/2")
    # The marker that was cut keeps its way. Every other marker has one of its own.
    assert new["routes"]["1"] == old["routes"]["1"]
    assert set(new["routes"]) == {str(m["marker_id"]) for m in after["markers"]}
    items = {}
    for p in new["placements"]:
        items.setdefault(str(p["marker_id"]), []).append(p)
    for k, r in new["routes"].items():
        assert sorted(r["order"]) == list(range(len(items[k])))

    # A second change goes on from there, and no number comes back.
    used = {t["id"] for v in after["versions"] for t in v["spreads"]}
    key, job = desk.solve({**FIRST, "XL": 260})
    after = desk.apply(key, len(job["result"]["plans"]) - 1).json()
    fresh = {t["id"] for t in after["spreads"] if t["status"] == "pending"}
    assert after["version"] == 3 and after["tally"]["total"]["done"] == 640
    assert not (fresh - used) & used


def test_the_phone_cannot_finish_a_spread_that_was_replaced(desk, web):  # noqa: F811
    desk.mark(done=[1, 2])
    key, job = desk.solve({**FIRST, "XL": 250})
    full = next(i for i, p in enumerate(job["result"]["plans"]) if p["kind"] == "full")
    after = desk.apply(key, full).json()
    for revision in (after["revision"] - 1, after["revision"]):
        body = dict(revision=revision, completed=[1, 2, 3], issue="", issueAt=None)
        r = web[1].post("/api/ticket", json=body, headers=desk.auth)
        assert r.status_code == 409 and "tải lại phiếu" in r.json()["detail"]
    # The same code now opens the new plan, which the phone can check by itself.
    phone = web[1].get("/api/ticket?plan=true", headers=desk.auth).json()
    ids = {m["marker_id"] for m in phone["markers"]}
    assert {t["marker_id"] for t in phone["spreads"]} == ids
    assert {p["marker_id"] for p in phone["placements"]} == ids
    assert phone["version"] == 2 and "versions" not in phone and "spare" not in phone


def test_a_new_size_needs_its_pattern(web, quick):  # noqa: F811
    order = {"S": 10, "M": 10}
    small = load({**DATA, "order": order})
    result = plan_of(({"S": 1, "M": 1}, [10]), data=small)
    desk = Desk(web[0], result, small)
    assert desk.get()["available"] == ["S", "M"]
    r = desk.post("/impact", order={**order, "XL": 5})
    assert r.status_code == 422 and "XL" in r.json()["detail"]
    assert "thiếu rập" in r.json()["detail"]
    # With the pattern from the file it works.
    text = json.dumps({**DATA, "order": order})
    spare = web[0].post("/api/inspect", json=dict(text=text)).json()["spare"]
    desk = Desk(web[0], result, small, spare=spare)
    assert desk.get()["available"] == ["S", "M", "L", "XL"]
    key, job = desk.solve({**order, "XL": 5})
    sound(job, {**order, "XL": 5})
    assert column(desk.apply(key, 0).json()["tally"], "pending")["XL"] == 5


def test_sizes_with_other_names(web, quick):  # noqa: F811
    """A file may have any sizes, and a size may be written as a number."""
    names = {"XS": "XS", "M": "M", "2XL": "2XL", "38": 38}
    pieces = [
        {**p, "size": raw}
        for k, raw in enumerate(names.values())
        for p in grown("S", 1 + k / 20)
    ]
    order = {"2XL": 20, "XS": 10, "M": 30}
    read = (
        web[0]
        .post(
            "/api/inspect",
            json=dict(text=json.dumps(dict(W=900, order=order, pieces=pieces))),
        )
        .json()
    )
    data, spare = read["data"], read["spare"]
    ratio = {"XS": 1, "M": 1, "2XL": 1}
    result = plan_of((ratio, [10]), ({"M": 2, "2XL": 1}, [10]), data=data)
    desk = Desk(web[0], result, data, spare=spare).mark(done=[1])
    now = desk.get()
    # From small to large, numbers after the names.
    assert now["available"] == ["XS", "M", "2XL", "38"]
    assert column(now["tally"], "done") == {"XS": 10, "M": 10, "2XL": 10}
    new = {"XS": 5, "M": 30, "2XL": 25, "38": 4}
    seen = desk.post("/impact", order=new).json()
    need = {"XS": 0, "M": 20, "2XL": 15, "38": 4}
    assert column(seen["tally"], "need") == need
    assert column(seen["tally"], "surplus")["XS"] == 5
    key, job = desk.solve(new)
    assert job["status"] == "done", job["error"]
    left = {s: n for s, n in need.items() if n}
    whole = load(dict(W=900, order=left, pieces=[*data["pieces"], *spare]))
    for p in job["result"]["plans"]:
        assert validate(whole, p["result"], "free") == []
        assert products(p["result"]) == left
    after = desk.apply(key, 0).json()
    assert after["version"] == 2
    assert column(after["tally"], "pending") == need


def test_only_the_planner_changes_the_plan(desk, web):  # noqa: F811
    key, _ = desk.solve({**FIRST, "XL": 250})
    other = web[1]
    for path in ("production", "versions/1"):
        r = other.get("/api/ticket/" + path, headers=desk.auth)
        assert r.status_code == 403
    body = dict(job=key, plan=0, revision=0)
    r = other.post("/api/ticket/apply", json=body, headers=desk.auth)
    assert r.status_code == 403
    assert desk.client.post("/api/ticket/apply", json=body).status_code == 401
    # The lists of jobs stay about plans, and the job is private like all others.
    assert desk.client.get("/api/jobs").json() == []
    assert other.get(f"/api/jobs/{key}").status_code == 404


@pytest.mark.parametrize(
    "order,word",
    [({"XXL": 3}, "XXL"), ({"S": -1}, "không âm"), ({"S": 0}, "chưa có sản phẩm")],
)
def test_orders_that_make_no_sense(desk, order, word):
    r = desk.post("/impact", order=order)
    assert r.status_code == 422 and word in r.json()["detail"]


def test_tickets_from_before_the_versions(desk):
    """A state as the old program wrote it, with progress on it."""
    (path,) = tickets.STORE.glob("*/status.json")
    state = json.loads(path.read_bytes())
    for k in ("started", "version", "versions", "settings", "sizes", "file", "applied"):
        del state[k]
    path.write_text(json.dumps(state))
    old = dict(revision=0, completed=[1, 2], issue="", issueAt=None)
    assert desk.post("", **old).status_code == 200
    key, job = desk.solve({**FIRST, "XL": 250})
    sound(job, {"S": 40, "M": 115, "L": 90, "XL": 90})
    assert desk.apply(key, 0).json()["version"] == 2


def test_stop_while_planning_again(web):  # noqa: F811
    desk = Desk(web[0])
    key = desk.ask({**FIRST, "XL": 250}, seconds=60)
    time.sleep(1)
    web[0].post(f"/api/jobs/{key}/stop", json={})
    job = wait(web[0], key, 20)
    assert job["status"] == "stopped"
    assert desk.get()["version"] == 1


def test_the_real_solver_finishes_the_order(web):  # noqa: F811
    desk = Desk(web[0]).mark(done=[1, 2])
    key, job = desk.solve({**FIRST, "XL": 250}, seconds=12)
    plans = sound(job, {"S": 40, "M": 115, "L": 90, "XL": 90})
    best = plans[job["result"]["best"]]["compare"]
    assert best["fabric"] <= min(p["compare"]["fabric"] for p in plans) * 1.005
    after = desk.apply(key, job["result"]["best"]).json()
    assert after["fabric"] == pytest.approx(best["total"])


def test_waiting_spreads_that_fit_are_kept_exactly():
    markers = [
        dict(marker_id=1, ratio={"S": 1, "M": 1}),
        dict(marker_id=2, ratio={"M": 2}),
    ]
    tables = [
        dict(id=1, marker_id=1, layers=30),
        dict(id=2, marker_id=1, layers=20),
        dict(id=3, marker_id=2, layers=10),
    ]
    area = {"S": 1.0, "M": 1.1}
    kept, extra = replanning.keep(markers, tables, {"S": 50, "M": 70}, area, 80)
    assert kept == [1, 2, 3] and extra == {}
    # Ten fewer S: one spread changes, and no size gets too many.
    kept, extra = replanning.keep(markers, tables, {"S": 40, "M": 60}, area, 80)
    layers = {1: extra.get(1, 0), 2: extra.get(2, 0)}
    for t in tables:
        if t["id"] in kept:
            layers[t["marker_id"]] += t["layers"]
    assert layers[1] <= 40 and layers[1] + 2 * layers[2] <= 60
    assert len(kept) == 2


def test_a_finished_ticket_removes_all_its_files(desk):
    desk.mark(done=[1, 2])
    key, _ = desk.solve({**FIRST, "XL": 250})
    desk.apply(key, 0)
    assert len(list(tickets.STORE.glob("*/plan*.gz"))) == 2
    assert desk.client.delete("/api/ticket", headers=desk.auth).status_code == 200
    assert list(tickets.STORE.iterdir()) == []


def test_routes_are_not_worked_out_twice(desk, monkeypatch):
    desk.mark(done=[1, 2])
    key, job = desk.solve({**FIRST, "XL": 250})
    asked = []
    real = cutting_path.of_plan

    def count(result, *more, **named):
        asked.extend(m["marker_id"] for m in result["markers"])
        return real(result, *more, **named)

    monkeypatch.setattr(api.cutting_path, "of_plan", count)
    keep = next(i for i, p in enumerate(job["result"]["plans"]) if p["kind"] == "keep")
    after = desk.apply(key, keep).json()
    new = {m["marker_id"] for m in after["markers"]} - {1, 2, 3, 4}
    assert set(asked) == new

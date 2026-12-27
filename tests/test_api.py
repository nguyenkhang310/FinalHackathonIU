"""The web's API: input errors, isolation, jobs, hand edits, export, tickets."""

import gzip
import json
import time

import numpy as np
import pytest
from fastapi.testclient import TestClient

from core import api, jobs, tickets
from core.check import validate
from core.data import MODES, load
from core.nest import MEMBERS


def grown(size, k):
    pieces = [
        ("A", 2, [[0, 0], [300, 0], [260, 200], [0, 160]]),
        ("B", 1, [[0, 0], [400, 0], [400, 90], [80, 90], [80, 250], [0, 250]]),
    ]
    return [
        dict(
            id=name,
            size=size,
            quantity=n,
            vertices=[[round(x * k, 3), round(y * k, 3)] for x, y in v],
        )
        for name, n, v in pieces
    ]


DATA = dict(
    W=900,
    order={"S": 20, "M": 10},
    pieces=[*grown("S", 1), *grown("M", 1.05), *grown("L", 1.1)],
)


@pytest.fixture
def web(tmp_path, monkeypatch):
    monkeypatch.setattr(api, "STORE", tmp_path / "jobs")
    monkeypatch.setattr(tickets, "STORE", tmp_path / "tickets")
    monkeypatch.setattr(api, "jobs", {})
    monkeypatch.setattr(api, "live", {})
    with TestClient(api.app) as a, TestClient(api.app) as b:
        assert a.get("/api/info").json()["name"] == "SeamNest"
        b.get("/api/info")
        assert a.cookies[api.COOKIE] != b.cookies[api.COOKIE]
        yield a, b


def wait(client, key, seconds=60):
    end = time.time() + seconds
    while time.time() < end:
        job = client.get(f"/api/jobs/{key}").json()
        if job["status"] not in ("queued", "running"):
            return job
        time.sleep(0.05)
    raise AssertionError("Lượt tính không kết thúc")


def start(client, **more):
    body = dict(kind="marker", name="thu.json", data=DATA, seconds=2, **more)
    return client.post("/api/jobs", json=body)


def marker(client, ratio=None, **more):
    r = start(client, ratio=ratio or {"S": 2, "M": 1}, **more)
    assert r.status_code == 202, r.text
    job = wait(client, r.json()["id"])
    assert job["status"] == "done", job["error"]
    return job


def middle(item):
    v = np.array(item["vertices"])
    return (v.min(0) + v.max(0)) / 2


def bare(items):
    return [{k: v for k, v in p.items() if k != "marker_id"} for p in items]


@pytest.mark.parametrize(
    "text,word",
    [
        ('{"W": 1500,\n "order": {', "dòng 2"),
        ("[]", "đối tượng JSON"),
        (json.dumps({**DATA, "W": "1500"}), "khổ vải"),
        (json.dumps({**DATA, "order": {"XXL": 3}}), "XXL"),
        (json.dumps({**DATA, "order": {"XL": 3}}), "thiếu rập"),
        (json.dumps({**DATA, "W": 100}), "rộng hơn khổ"),
        ("[" * 100000, "JSON"),
    ],
)
def test_broken_input_says_what_is_wrong(web, text, word):
    r = web[0].post("/api/inspect", json=dict(text=text))
    assert r.status_code == 422 and word in r.json()["detail"]


def test_inspect_drops_sizes_that_are_not_ordered(web):
    out = web[0].post("/api/inspect", json=dict(text="\ufeff" + json.dumps(DATA)))
    assert set(out.json()["areas"]) == {"S", "M"} and "cỡ L" in out.json()["note"]


@pytest.mark.parametrize(
    "order,limits,want",
    [
        ({"S": 20, "M": 10}, {}, {"S": 5, "M": 3}),
        ({"M": 105}, {}, {"M": 8}),
        ({"S": 1, "M": 1}, {}, {"S": 1, "M": 1}),
        ({"S": 20, "M": 10}, {"max_length": 420}, {"S": 1, "M": 0}),
    ],
)
def test_suggested_kits(web, order, limits, want):
    body = dict(data={**DATA, "order": order}, settings=dict(limits=limits))
    assert web[0].post("/api/suggest", json=body).json()["ratio"] == want


def test_suggestions_for_everything_that_is_empty(web):
    def ask(ratio=None, rate=None, **limits):
        body = dict(data=DATA, settings=dict(limits=limits), ratio=ratio, rate=rate)
        r = web[0].post("/api/suggest", json=body)
        assert r.status_code == 200, r.text
        return r.json()

    free = ask()
    assert ask(max_sets=2)["limits"]["max_length"] < free["limits"]["max_length"]
    assert ask(max_length=700)["limits"]["max_sets"] < free["limits"]["max_sets"]
    # A single marker: the kits that were typed say how long it gets.
    one, two = ask({"S": 1, "M": 0, "L": 4}), ask({"S": 2, "M": 2})
    assert one["ratio"] == {"S": 1} and one["length"] < two["length"]
    # What the order has reached before counts more than the usual rate.
    assert ask({"S": 2, "M": 2}, rate=0.6)["length"] > two["length"]


def test_requests_that_can_never_work(web):
    for more, word in [
        (dict(ratio={}), "ít nhất một cỡ"),
        (dict(ratio={"L": 1}), "không có cỡ L"),
        (
            dict(ratio={"S": 1}, settings=dict(limits=dict(max_length=100))),
            "bàn cắt chỉ dài 100,0 mm",
        ),
        (dict(ratio={"S": 1}, settings=dict(margin=dict(top=800))), "trừ biên"),
        (dict(ratio={"S": 1}, settings=dict(limits=dict(max_sets=-2))), "Số bộ tối đa"),
        (dict(ratio={"S": 1}, settings=dict(mode="flip")), "Chế độ quay"),
    ]:
        r = start(web[0], **more)
        assert r.status_code == 422 and word in r.json()["detail"], r.text
    assert web[0].get("/api/jobs").json() == []


def test_browsers_do_not_see_each_other(web):
    a, b = web
    job = marker(a)
    url = f"/api/jobs/{job['id']}"
    assert "owner" not in job and len(a.get("/api/jobs").json()) == 1
    assert b.get("/api/jobs").json() == []
    assert b.get(url).status_code == b.delete(url).status_code == 404
    assert b.post(url + "/stop", json={}).status_code == 404
    evil = {"Origin": "https://other.test"}
    assert a.post(url + "/stop", json={}, headers=evil).status_code == 403
    assert a.post("/api/check", content="x").status_code == 415
    # A finished job survives a restart.
    api.jobs.clear()
    api.restore()
    assert a.get(url).json()["result"] == job["result"]
    assert a.delete(url).status_code == 200 and a.get(url).status_code == 404
    assert not list(api.STORE.glob("*.gz"))


@pytest.mark.parametrize("mode", list(MODES))
def test_marker_edit_renest_export(web, mode):
    a, _ = web
    settings = dict(mode=mode, margin=dict(bottom=10, top=20))
    job = marker(a, settings=settings)
    assert job["steps"] == [] and job["live"] is None
    result, report = job["result"]["result"], job["result"]["report"]
    assert report["errors"] == [] and report["metrics"]["minutes"] > 0
    body = dict(data=DATA, settings=settings, result=result, whole=False)
    assert a.post("/api/check", json=body).json()["metrics"]

    # Drop one piece on another, then let the software push it out.
    items = result["placements"]
    good = items[0]["vertices"]
    dx, dy = middle(items[1]) - middle(items[0])
    items[0]["vertices"] = [[x + dx, y + dy] for x, y in good]
    wrong = a.post("/api/check", json=body).json()
    assert wrong["errors"] and wrong["metrics"] is None and wrong["markers"][0]["bad"]
    refused = a.post("/api/export", json=body)
    assert refused.status_code == 422 and "Chưa xuất được" in refused.json()["detail"]

    # Keep one piece, take another away, and nest the rest again.
    items[0]["vertices"] = good
    kept, gone = bare(items[:1]), items.pop(3)
    report = a.post("/api/check", json=body).json()
    assert report["markers"][0]["missing"][0]["piece_id"] == gone["piece_id"]
    assert any(f"thiếu 1 chi tiết {gone['piece_id']}" in e for e in report["errors"])
    again = marker(a, settings=settings, locks=kept)["result"]["result"]
    assert kept[0] in bare(again["placements"])

    text = a.post("/api/export", json={**body, "result": again}).text
    out = json.loads(text)
    assert set(out) == {"markers", "placements"} and ".0000" in text
    order = {"S": 2, "M": 1}
    rules = jobs.Settings(**settings).rules()
    assert validate({**load(DATA), "order": order}, out, **rules) == []


def packed(items):
    return max(x for p in items for x, _ in p["vertices"])


def test_nesting_again_goes_on_from_the_marker_on_screen(web):
    a, _ = web
    settings = dict(mode="free", margin=dict(bottom=10, top=20))
    old = bare(marker(a, settings=settings)["result"]["result"]["placements"])
    rules = jobs.Settings(**settings).rules()
    data = {**load(DATA), "order": {"S": 2, "M": 1}}

    # From a good marker with one locked piece the answer is never longer.
    more = dict(settings=settings, locks=old[:1], start=old)
    new = marker(a, **more)["result"]["result"]
    assert old[0] in bare(new["placements"])
    assert packed(new["placements"]) <= packed(old) + 0.01
    assert validate(data, new, **rules) == []

    # A piece dropped on others, out of the cloth, or missing is mended.
    one, two = [p for p in old if (p["piece_id"], p["size"]) == ("A", "S")][:2]
    rest = [p for p in old if p is not one]
    low = [[x, y - 400] for x, y in one["vertices"]]
    for broken in (
        [{**one, "vertices": two["vertices"]}, *rest],
        [{**one, "vertices": low}, *rest],
        rest,
    ):
        new = marker(a, settings=settings, start=broken)["result"]["result"]
        assert validate(data, new, **rules) == []


@pytest.mark.parametrize(
    "bad",
    [
        lambda p: {},
        lambda p: {**p, "marker_id": 1},
        lambda p: {**p, "vertices": 5},
        lambda p: {**p, "vertices": [[0, "x"]]},
        lambda p: {**p, "vertices": [[0]]},
        lambda p: {**p, "piece_id": "?"},
        lambda p: {**p, "piece_id": ["A"]},
        lambda p: {**p, "size": {}},
        lambda p: {**p, "set_id": 99},
    ],
)
def test_a_marker_to_go_on_from_that_makes_no_sense(web, bad):
    items = bare(marker(web[0])["result"]["result"]["placements"])
    r = start(web[0], ratio={"S": 2, "M": 1}, start=[bad(items[0]), *items[1:]])
    if r.status_code != 422:  # readable, so the solver has to cope with it
        job = wait(web[0], r.json()["id"])
        assert job["status"] == "done" and job["result"]["report"]["errors"] == []


@pytest.mark.parametrize("who", ["start", *MEMBERS])
def test_every_algorithm_nests_again(web, monkeypatch, who):
    """Only some take the marker on the screen. The others lay a new one."""
    monkeypatch.setattr(jobs, "ALGORITHM", who)
    jobs.prepare()
    old = bare(marker(web[0])["result"]["result"]["placements"])
    new = marker(web[0], locks=old[:1], start=old)["result"]
    assert new["report"]["errors"] == []
    assert old[0] in bare(new["result"]["placements"])


def test_marker_without_every_ordered_size(web):
    a, _ = web
    result = marker(a, ratio={"S": 2, "M": 0})["result"]["result"]
    assert {p["size"] for p in result["placements"]} == {"S"}
    body = dict(data=DATA, settings={}, result=result, whole=False)
    assert a.post("/api/export", json=body).status_code == 200


def test_locks_are_checked_before_solving(web):
    items = bare(marker(web[0])["result"]["result"]["placements"])
    one, two = [p for p in items if (p["piece_id"], p["size"]) == ("A", "S")][:2]
    twice = [one, {**two, "vertices": one["vertices"]}]
    r = start(web[0], ratio={"S": 2, "M": 1}, locks=twice)
    assert r.status_code == 422 and "chồng" in r.json()["detail"]
    r = start(web[0], ratio={"M": 1}, locks=[p for p in items if p["size"] == "S"][:1])
    assert r.status_code == 422 and "nhiều hơn số bộ" in r.json()["detail"]


def test_nudge_makes_room_and_slides(web):
    def at(x, y):
        v = [[0, 0], [300, 0], [260, 200], [0, 160]]
        return dict(
            set_id=1,
            size="S",
            piece_id="A",
            vertices=[[a + x, b + y] for a, b in v],
        )

    def move(second, **more):
        body = dict(data=DATA, items=[at(0, 0), second], index=1, **more)
        v = web[0].post("/api/nudge", json=body).json()["vertices"]
        result = dict(
            markers=[dict(marker_id=1, spreads=[1])],
            placements=[dict(p, marker_id=1) for p in [at(0, 0), {**second}]],
        )
        result["placements"][1]["vertices"] = v
        report = web[0].post(
            "/api/check", json=dict(data=DATA, result=result, whole=False)
        )
        assert report.json()["markers"][0]["bad"] == []
        return v[0]

    x, y = move(at(290, 0))
    assert 0 < (x - 290) ** 2 + y**2 < 30**2
    x, y = move(at(900, 0), slide=True)
    assert x == pytest.approx(300, abs=0.01) and y == 0
    # Dropped outside the cloth, it comes back to the edge.
    assert move(at(500, -40)) == pytest.approx([500, 0], abs=0.01)


def plan(client, seconds=5, data=DATA, **settings):
    body = dict(kind="plan", name="don.json", data=data, seconds=seconds)
    r = client.post("/api/jobs", json={**body, "settings": settings})
    assert r.status_code == 202, r.text
    return wait(client, r.json()["id"])


def test_plans_follow_limits_and_tickets_carry_them(web):
    a, b = web
    limits = dict(max_layers=4, max_sets=6)
    job = plan(a, mode="kit_one_way", limits=limits)
    plans = job["result"]["plans"]
    assert len(plans) >= 3 and job["result"]["note"] == ""
    fabric = [p["metrics"]["fabric"] for p in plans]
    assert fabric == sorted(fabric)
    data, rules = load(DATA), dict(mode="kit_one_way")
    for p in plans:
        assert validate(data, p["result"], limits=limits, **rules) == []
        assert p["suggested"]["max_layers"] == 4 and p["suggested"]["max_sets"] == 6
    assert {s["state"] for s in job["steps"]} == {"done"}

    body = dict(name="don.json", data=DATA, result=plans[0]["result"])
    made = a.post("/api/tickets", json={**body, "settings": job["settings"]})
    assert made.status_code == 201, made.text
    ticket = made.json()
    auth = {"Authorization": "Bearer " + ticket["token"]}
    seen = b.get("/api/ticket?plan=true", headers=auth).json()
    assert seen["placements"] == plans[0]["result"]["placements"]
    layers = [n for m in plans[0]["result"]["markers"] for n in m["spreads"]]
    assert [s["layers"] for s in seen["spreads"]] == layers and "owner" not in seen
    change = dict(revision=0, completed=[1], issue="", issueAt=None)
    assert b.post("/api/ticket", json=change, headers=auth).json()["revision"] == 1
    late = {**change, "completed": [2]}
    assert b.post("/api/ticket", json=late, headers=auth).status_code == 409
    unknown = {**change, "revision": 1, "completed": [999]}
    assert b.post("/api/ticket", json=unknown, headers=auth).status_code == 422
    assert b.delete("/api/ticket", headers=auth).status_code == 403
    assert a.delete("/api/ticket", headers=auth).status_code == 200
    assert b.get("/api/ticket", headers=auth).status_code == 410


def test_fewer_than_three_plans_says_why(web):
    job = plan(web[0], 3, {**DATA, "order": {"S": 1}})
    assert job["status"] == "done", job["error"]
    assert 0 < len(job["result"]["plans"]) < 3
    assert "đơn hàng chỉ có 1 sản phẩm" in job["result"]["note"]


@pytest.mark.parametrize("limits", [dict(max_sets=1), dict(max_sets=2, max_layers=5)])
def test_tight_limits_still_give_three_plans(web, limits):
    job = plan(web[0], 6, {**DATA, "order": {"S": 20, "M": 10}}, limits=limits)
    assert job["status"] == "done", job["error"]
    assert len(job["result"]["plans"]) == 3 and job["result"]["note"] == ""
    for p in job["result"]["plans"]:
        assert max(sum(m["ratio"].values()) for m in p["metrics"]["markers"]) <= 2


def test_tight_table_still_gives_valid_plans(web):
    job = plan(web[0], 6, limits=dict(max_length=700))
    assert job["status"] == "done", job["error"]
    for p in job["result"]["plans"]:
        assert max(m["length"] for m in p["metrics"]["markers"]) <= 0.70001
        assert p["suggested"]["max_length"] == 700


def test_stop_and_replace(web):
    a, _ = web
    first = start(a, ratio={"S": 6, "M": 3}).json()["id"]
    second = a.post(
        "/api/jobs", json=dict(kind="plan", name="x", data=DATA, seconds=60)
    ).json()["id"]
    assert wait(a, first)["status"] in ("stopped", "done")
    for _ in range(200):
        job = a.get(f"/api/jobs/{second}").json()
        if job["live"]:
            break
        time.sleep(0.05)
    assert job["live"]["placements"] and job["steps"]
    same = a.get(f"/api/jobs/{second}?rev={job['rev']}").json()
    assert same["status"] == "running" and "data" not in same
    a.post(f"/api/jobs/{second}/stop", json={})
    assert wait(a, second, 15)["status"] == "stopped"


def test_result_files_are_judged_as_text(web):
    body = dict(data=DATA, settings=dict(mode="free"))
    for text, word in [
        ("{", "dòng 1"),
        ('{"placements": []}', "markers và placements"),
        ('{"markers": 1, "placements": [3]}', "Cấu trúc"),
        ('{"markers": [], "placements": []}', "Cỡ M thiếu 10"),
    ]:
        r = web[0].post("/api/check", json={**body, "result": text}).json()
        assert word in " ".join([r.get("detail", ""), *r.get("errors", [])])


def test_samples(web):
    info = web[0].get("/api/info").json()
    for name in info["samples"]:
        text = web[0].get("/api/sample/" + name).text
        assert web[0].post("/api/inspect", json=dict(text=text)).status_code == 200
    assert web[0].get("/api/sample/..%2F..%2Fpackage").status_code == 404


def test_a_marker_the_algorithm_cannot_lay_does_not_cost_a_plan(monkeypatch):
    real, asked = jobs.algorithm, []

    def never(data, ratio, mode, **more):
        asked.append(ratio)

    monkeypatch.setattr(jobs, "ALGORITHM", "never")
    monkeypatch.setattr(jobs, "algorithm", lambda n: never if n == "never" else real(n))
    data = load(DATA)
    out = jobs.solve_plan(data, jobs.Settings(), 8, lambda **_: None, lambda: False)
    assert asked and (len(out["plans"]) >= 3 or out["note"])
    for plan in out["plans"]:
        assert validate(data, plan["result"], "free") == []


@pytest.mark.parametrize("seconds", [1, 4])
def test_small_markers_in_little_time_still_give_three_plans(monkeypatch, seconds):
    """What a machine with many cores does, when it hardly gets any time."""
    monkeypatch.setattr("algorithms.tv3_nghia.plan.CROWD", 1)
    data, known = load(DATA), {}
    more = [lambda **_: None, lambda: False]
    out = jobs.solve_plan(data, jobs.Settings(), seconds, *more, known)
    assert len(out["plans"]) == 3 and known
    for plan in out["plans"]:
        assert validate(data, plan["result"], "free") == []


def test_wide_margins_on_a_short_table_still_give_three_plans():
    data = load(DATA)
    settings = jobs.Settings(margin={"top": 380}, limits={"max_length": 2000})
    out = jobs.solve_plan(data, settings, 8, lambda **_: None, lambda: False)
    assert len(out["plans"]) == 3
    for plan in out["plans"]:
        given = dict(limits={"max_length": 2000}, margin={"top": 380, "bottom": 0})
        assert validate(data, plan["result"], "free", **given) == []


def test_large_requests_may_come_packed(web):
    body = json.dumps(dict(text=json.dumps(DATA))).encode()
    kind = {"Content-Type": "application/json", "Content-Encoding": "gzip"}
    send = lambda content: web[0].post("/api/inspect", content=content, headers=kind)  # noqa: E731
    out = send(gzip.compress(body))
    assert out.status_code == 200 and out.json()["data"]["W"] == DATA["W"]
    assert send(body).status_code == 413  # not packed at all
    assert send(gzip.compress(body)[:-20]).status_code == 413
    bomb = gzip.compress(b" " * (api.MAX_BYTES + 1))
    assert send(bomb).status_code == 413


def test_the_three_modes_of_a_group_wait_for_each_other(web):
    group = "ab" * 16
    ask = lambda mode, **more: web[0].post(  # noqa: E731
        "/api/jobs",
        json=dict(
            **{**dict(kind="plan", name="thu.json", data=DATA, seconds=2), **more},
            settings=dict(mode=mode),
        ),
    )
    ids = {m: ask(m, group=group).json()["id"] for m in MODES}
    done = {m: wait(web[0], key) for m, key in ids.items()}
    assert {j["status"] for j in done.values()} == {"done"}
    for mode, job in done.items():
        best = job["result"]["plans"][0]
        assert not validate(load(DATA), best["result"], mode)
        # The time of one mode does not count the wait for the others.
        assert best["metrics"]["minutes"] * 60 < 6 and job["elapsed"] < 6
    assert {r["group"] for r in web[0].get("/api/jobs").json()} == {group}
    # The same mode again takes the place of the first one, a job of its own of all.
    first = ask("free", group="cd" * 16, seconds=30).json()["id"]
    other = ask("one_way", group="cd" * 16, seconds=30).json()["id"]
    again = ask("free", group="cd" * 16, seconds=30).json()["id"]
    assert wait(web[0], first)["status"] == "stopped"
    alone = ask("free").json()["id"]
    assert {wait(web[0], k)["status"] for k in (other, again)} == {"stopped"}
    assert wait(web[0], alone)["status"] == "done"


def test_plans_are_put_aside_and_outlive_the_machine(web, monkeypatch):
    """A machine that goes away in the middle leaves its best plans, not an error."""
    a, b = web
    real = jobs.planned

    def dies(data, settings, seconds, tell, cancel, done):
        real(data, settings, seconds, tell, cancel, done)
        time.sleep(1)
        raise RuntimeError("hết tín dụng")

    monkeypatch.setattr(jobs, "planned", dies)
    monkeypatch.setattr(jobs, "FIRST", 2)
    monkeypatch.setattr(jobs, "AGAIN", 0.5)
    body = dict(kind="plan", name="don.json", data=DATA, seconds=4)
    key = a.post("/api/jobs", json=body).json()["id"]
    end, kept = time.time() + 30, None
    while time.time() < end and not kept:
        job = a.get(f"/api/jobs/{key}?rev=0").json()
        assert "kept" not in job  # large, so it is only sent when asked for
        if job.get("aside"):
            kept = a.get(f"/api/jobs/{key}/kept").json()
            assert b.get(f"/api/jobs/{key}/kept").status_code == 404
        time.sleep(0.05)
    job = wait(a, key)
    assert (job["status"], job["error"]) == ("stopped", "")
    for p in [*kept["plans"], *job["result"]["plans"]]:
        assert not validate(load(DATA), p["result"], "free")
        assert p["metrics"]["fabric"] > 0 and p["suggested"]["max_sets"]
    assert a.get(f"/api/jobs/{key}/kept").status_code in (404, 422)

    # Nothing was put aside yet: then it is said that there is no result.
    monkeypatch.setattr(jobs, "FIRST", 60)
    job = wait(a, a.post("/api/jobs", json=body).json()["id"])
    assert job["status"] == "failed" and job["error"] and not job["result"]

"""The shared rules: input, checker, indicators, plans, and every member's interface."""

import time
from copy import deepcopy

import pytest

from core import start
from core.bench import ratio_for
from core.check import check_marker, validate
from core.data import FINAL, DataError, in_order, load
from core.metrics import metrics
from core.nest import MEMBERS, algorithm, run
from core.plan import SMALL, advise, candidates, level, make_plans, split


def rect(size, w, h, name="R1", quantity=1):
    v = [[0, 0], [w, 0], [w, h], [0, h]]
    return dict(id=name, size=size, quantity=quantity, vertices=v)


# Example 1 in section 3.3 of the exam.
RAW = dict(
    W=1500, order={"S": 60, "M": 30}, pieces=[rect("S", 60, 80), rect("M", 64, 84)]
)


def put(sid, size, vertices, marker=1):
    return dict(
        marker_id=marker, set_id=sid, size=size, piece_id="R1", vertices=vertices
    )


GOOD = dict(
    markers=[dict(marker_id=1, spreads=[30])],
    placements=[
        put(1, "S", [[0, 0], [60, 0], [60, 80], [0, 80]]),
        put(2, "S", [[120, 80], [60, 80], [60, 0], [120, 0]]),
        put(3, "M", [[120, 0], [184, 0], [184, 84], [120, 84]]),
    ],
)


def test_exam_example():
    data = load(RAW)
    assert validate(data, GOOD, "free") == []
    assert validate(data, GOOD, "kit_one_way") == []
    assert "180°, cần 0°" in validate(data, GOOD, "one_way")[0]
    m = metrics(data, GOOD, 90)
    assert (m["marker_count"], m["spread_count"], m["minutes"]) == (1, 1, 1.5)
    assert m["fabric"] == pytest.approx(5.52)
    share = (2 * 4800 + 5376) / (184 * 1500)
    assert m["efficiency"] == pytest.approx(100 * share)
    assert m["waste"] == pytest.approx(5.52 * (1 - share))
    by = m["consumption_by_size"]
    assert by["S"] * 60 + by["M"] * 30 == pytest.approx(5.52)


def edit(change):
    out = deepcopy(GOOD)
    change(out, out["placements"])
    return out


@pytest.mark.parametrize(
    "change,word",
    [
        (
            lambda r, p: p[2].update(
                vertices=[[119.98, 0], [183.98, 0], [183.98, 84], [119.98, 84]]
            ),
            "chồng",
        ),
        (
            lambda r, p: p[0].update(vertices=[[0, 0], [59, 0], [59, 80], [0, 80]]),
            "đổi hình",
        ),
        (
            lambda r, p: p[0].update(vertices=[[60, 0], [0, 0], [0, 80], [60, 80]]),
            "đổi hình",
        ),
        (
            lambda r, p: p[0].update(vertices=[[80, 0], [80, 60], [0, 60], [0, 0]]),
            "đổi hình",
        ),
        (
            lambda r, p: p[0].update(vertices=[[0, -1], [60, -1], [60, 79], [0, 79]]),
            "ngoài vải",
        ),
        (lambda r, p: p.pop(), "Cỡ M thiếu"),
        (lambda r, p: r["markers"][0].update(spreads=[31]), "thừa 2"),
        (lambda r, p: r["markers"][0].update(spreads=[0]), "nguyên dương"),
        (lambda r, p: p[1].update(set_id=1), "thừa 1 chi tiết"),
        (lambda r, p: p[0].update(note=1), "trường"),
        (lambda r, p: r.update(note=1), "markers và placements"),
    ],
)
def test_violations(change, word):
    assert any(word in e for e in validate(load(RAW), edit(change), "free"))


def test_tolerance_allows_touching_and_small_errors():
    near = edit(
        lambda r, p: p[2].update(
            vertices=[[119.995, 0], [183.995, 0], [183.995, 84], [119.995, 84]]
        )
    )
    assert validate(load(RAW), near, "free") == []


def test_limits_margin_and_angles():
    data = load(RAW)
    assert (
        validate(
            data, GOOD, "free", limits=dict(max_layers=30, max_sets=3, max_length=184)
        )
        == []
    )
    for limits in (dict(max_layers=29), dict(max_sets=2), dict(max_length=183)):
        assert validate(data, GOOD, "free", limits=limits)
    assert "biên" in validate(data, GOOD, "free", margin={"bottom": 5})[0]
    assert validate(data, GOOD, "free", angles={"R1": 0})


def test_missing_piece_is_named():
    data = load(
        dict(
            W=100, order={"S": 1}, pieces=[rect("S", 10, 10), rect("S", 5, 5, "R2", 2)]
        )
    )
    items = [
        dict(
            set_id=1,
            size="S",
            piece_id="R1",
            vertices=[[0, 0], [10, 0], [10, 10], [0, 10]],
        )
    ]
    assert "thiếu 2 chi tiết R2" in check_marker(data, items, "free")[0][0]


@pytest.mark.parametrize(
    "change",
    [
        dict(W=0),
        dict(order={}),
        dict(order={"XS": 1}),
        dict(order={"L": 5}),
        dict(W=70),
        dict(pieces=[rect("S", 1, 1)] * 2),
        dict(
            pieces=[
                dict(
                    id="R1",
                    size="S",
                    quantity=1,
                    vertices=[[0, 0], [1, 1], [1, 0], [0, 1]],
                )
            ]
        ),
    ],
)
def test_bad_input(change):
    with pytest.raises(DataError):
        load({**RAW, **change})


def test_sizes_absent_from_the_order_are_not_cut():
    data = load({**RAW, "order": {"M": 7}})
    assert {p["size"] for p in data["pieces"]} == {"M"}


ORDERS = [
    {"S": 245, "M": 245, "L": 190, "XL": 130},
    {"S": 200, "M": 275, "L": 250, "XL": 200},
    {"M": 105},
    {"S": 7, "XL": 3},
    {"S": 1},
]


@pytest.mark.parametrize("order", ORDERS)
@pytest.mark.parametrize(
    "limits", [{}, dict(max_sets=4), dict(max_sets=1), dict(max_length=200)]
)
def test_plans_match_the_order_exactly(order, limits):
    data = load(dict(W=1500, order=order, pieces=[rect(s, 60, 80) for s in order]))
    plans = candidates(data, limits)
    assert plans
    for plan in plans:
        for s, q in order.items():
            assert sum(r.get(s, 0) * n for r, n in plan) == q
        assert all(sum(r.values()) <= limits.get("max_sets", 12) for r, _ in plan)


def test_plans_on_the_final_files():
    """Three different plans of few markers, found quickly. One may use large markers."""
    for f in sorted(FINAL.glob("*.json")):
        data = load(f)
        begin = time.monotonic()
        plans = candidates(data, {})
        assert time.monotonic() - begin < 3
        assert len(plans) == 3 and all(len(p) <= 4 for p in plans)
        assert any(sum(r.values()) > SMALL for p in plans for r, _ in p)


def test_the_best_plan_gets_the_time_left():
    """Its markers are nested again, each time from the marker they already have."""
    calls = []

    def nest(data, ratio, mode, start=None, seconds=0, **more):
        calls.append((tuple(ratio.items()), bool(start)))
        time.sleep(min(seconds, 0.05))
        return start or algorithm("start")(data, ratio, mode, seconds=1, **more)

    data = garment()
    plans = make_plans(data, nest, seconds=8)
    lead = {tuple(m["ratio"].items()) for m in plans[0]["metrics"]["markers"]}
    again = {name for name, going_on in calls if going_on}
    assert len(plans) >= 3 and not any(p["errors"] for p in plans)
    assert {frozenset(a) for a in again} == {
        frozenset((s, k) for s, k in m if k) for m in lead
    }


@pytest.mark.parametrize("limits", [{}, dict(max_length=5000)])
def test_a_marker_without_result_gets_the_time_left(limits):
    tries = []

    def nest(data, ratio, mode, seconds=0, **more):
        tries.append(ratio)
        if tries.count(ratio) > 1:
            return algorithm("start")(data, ratio, mode, seconds=1, **more)

    plans = make_plans(garment(), nest, limits, seconds=12)
    assert len(plans) >= 3 and not any(p["errors"] for p in plans)


def test_split_and_ratio():
    assert split(100, 80) == [80, 20] and split(80, 80) == [80]
    assert sum(ratio_for(ORDERS[0], 8).values()) == 8
    assert ratio_for({"M": 105}, 8) == {"M": 8}


def test_layers_are_level_and_need_no_more_spreads():
    assert level([100]) == 50 and level([80]) == 80 and level([3]) == 3
    assert level([145, 40]) == 73 and level([530]) == 76
    for some in ([87, 22, 3], [241], [81, 1]):
        low = level(some)
        assert sum(len(split(n, low)) for n in some) == sum(
            len(split(n, 80)) for n in some
        )


def test_proposed_limits_follow_every_one_that_is_typed():
    data = {**garment(), "order": {"S": 600, "M": 400}}

    def ask(mode="free", margin=None, most=24, **limits):
        return advise(data, limits, mode, margin, None, most)

    free = ask()
    # A short table takes fewer kits, which leaves more layers for each marker.
    short = ask(max_length=free["max_length"] / 3)
    assert short["max_sets"] < free["max_sets"] and short["max_length"] < 1100
    assert ask(max_length=1e6)["max_sets"] == free["max_sets"]
    # Few kits need a short table only.
    few = ask(max_sets=3)
    assert few["max_sets"] == 3 and few["max_length"] < free["max_length"]
    # Low stacks: a longer marker saves whole spreads.
    low = ask(max_layers=20)
    assert low["max_layers"] == 20 and low["max_sets"] > free["max_sets"]
    assert low["max_length"] > free["max_length"]
    # The mode and the margins change the length of the same kits.
    assert ask("one_way")["max_length"] > free["max_length"]
    assert ask(margin=dict(bottom=60, top=60))["max_length"] > free["max_length"]
    typed = dict(max_layers=9, max_sets=2, max_length=5000)
    assert ask(**typed) == typed
    # Small orders are not asked for more kits than they have.
    data["order"] = {"S": 2, "M": 1}
    assert ask()["max_sets"] <= 3 and ask()["max_layers"] >= 1


SHAPES = [
    dict(id="A", quantity=2, vertices=[[0, 0], [300, 0], [260, 200], [0, 160]]),
    dict(
        id="B",
        quantity=1,
        vertices=[[0, 0], [400, 0], [400, 90], [80, 90], [80, 250], [0, 250]],
    ),
]


def garment():
    grown = {"S": 1, "M": 1.05}
    pieces = [
        {**p, "size": s, "vertices": [[x * k, y * k] for x, y in p["vertices"]]}
        for s, k in grown.items()
        for p in SHAPES
    ]
    return load(dict(W=800, order={"S": 20, "M": 10}, pieces=pieces))


@pytest.fixture(scope="module", autouse=True)
def built():
    start.build()


@pytest.mark.parametrize("who", ["start", *MEMBERS])
@pytest.mark.parametrize("mode", ["one_way", "kit_one_way", "free"])
def test_every_algorithm_follows_the_contract(who, mode):
    data, ratio = garment(), {"S": 2, "M": 1}
    margin = {"bottom": 10, "top": 20}
    first = run(algorithm(who), data, ratio, mode, margin=margin, seconds=2)
    assert first["ok"], first["errors"]
    lock = first["placements"][:1]
    again = run(algorithm(who), data, ratio, mode, margin=margin, locks=lock, seconds=2)
    assert again["ok"], again["errors"]


def test_chosen_angles_and_table_length():
    data, ratio = garment(), {"S": 2, "M": 1}
    out = run(start.nest_marker, data, ratio, "free", angles={"A": 180}, seconds=2)
    assert out["ok"], out["errors"]
    assert not run(start.nest_marker, data, ratio, "free", max_length=400, seconds=1)[
        "ok"
    ]


def test_whole_order():
    plans = make_plans(
        garment(), start.nest_marker, dict(max_layers=6), "kit_one_way", seconds=6
    )
    assert len(plans) >= 3 and all(p["errors"] == [] for p in plans)
    assert plans[0]["metrics"]["fabric"] == min(p["metrics"]["fabric"] for p in plans)
    assert max(n for m in plans[0]["result"]["markers"] for n in m["spreads"]) <= 6


def many(names, quantity=lambda i: 5 * (4 + i % 9)):
    """An order of these sizes, every one a little larger than the one before."""
    shape = [[0, 0], [620, 0], [600, 260], [330, 300], [0, 240]]
    pieces = [
        dict(
            id=name,
            size=s,
            quantity=2,
            vertices=[
                [x * k * (1 + 0.03 * i), y * k * (1 + 0.03 * i)] for x, y in shape
            ],
        )
        for i, s in enumerate(names)
        for name, k in (("than", 1), ("tay", 0.45))
    ]
    return dict(
        W=1500, order={s: quantity(i) for i, s in enumerate(names)}, pieces=pieces
    )


def test_sizes_have_an_order():
    mixed = ["XL", "38", "S", "4XL", "36", "M", "2XL", "L", "XS", "Kids", "2XS"]
    rise = ["2XS", "XS", "S", "M", "L", "XL", "2XL", "4XL", "36", "38", "Kids"]
    assert in_order(mixed) == rise
    assert list(load(many(mixed))["order"]) == rise


def test_sizes_written_as_numbers():
    data = many(["36", "38"])
    for p in data["pieces"]:
        p["size"] = int(p["size"])
    assert {p["size"] for p in load(data)["pieces"]} == {"36", "38"}


@pytest.mark.parametrize("n", [5, 8, 12])
@pytest.mark.parametrize("limits", [{}, {"max_sets": 5}, {"max_length": 4000}])
def test_plans_for_many_sizes(n, limits):
    odd = lambda i: 11 + 37 * (i + 1) % 200
    data = load(many([str(30 + i) for i in range(n)], odd))
    plans = candidates(data, limits)
    assert len(plans) == 3
    for plan in plans:
        for s, q in data["order"].items():
            assert sum(r.get(s, 0) * n for r, n in plan) == q
        most = limits.get("max_sets", 12)
        assert all(0 < sum(r.values()) <= most for r, _ in plan)


def test_eight_sizes_from_file_to_result():
    data = load(many(["XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL"]))
    plans = make_plans(data, algorithm("start"), mode="kit_one_way", seconds=8)
    assert len(plans) >= 3
    assert not any(p["errors"] for p in plans)


@pytest.mark.parametrize("after", [0, 1.5])
def test_a_stopped_plan_is_still_whole(after):
    data, begin = load(many(["S", "M", "L", "XL", "2XL"])), time.monotonic()
    stop = lambda: time.monotonic() - begin > after
    plans = make_plans(data, algorithm("start"), seconds=300, cancel=stop)
    assert plans and not plans[0]["errors"]
    assert time.monotonic() - begin < 25

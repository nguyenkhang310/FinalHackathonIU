"""Inputs the eleven files do not cover. Each goes from the file text to the exported
result, which is read back and judged by core/check.py in all three modes."""

import json

import pytest

from core import api, jobs
from core.check import validate
from core.data import MODES, SIZES, DataError, load
from core.plan import MAX_LAYERS

U = [[0, 0], [260, 0], [260, 300], [190, 300], [190, 90], [70, 90], [70, 300], [0, 300]]
BODY = [[0, 0], [310, 12], [300, 180], [150, 205], [0, 170]]
GROW = dict(zip(SIZES, (1, 1.04, 1.08, 1.12), strict=True))


def garment(order, width=1500, sizes=SIZES, shift=0, reverse=False, u=1):
    def outline(v, k):
        v = [[round(x * k + shift, 3), round(y * k + shift, 3)] for x, y in v]
        return v[::-1] if reverse else v

    pieces = [
        dict(id=i, size=s, quantity=q, vertices=outline(v, GROW[s]))
        for s in sizes
        for i, q, v in (("Thân trước", 1, BODY), ("U", u, U))
    ]
    return dict(W=width, order=order, pieces=pieces)


def full_width():
    return dict(
        W=900,
        order={"S": 6, "M": 4},
        pieces=[
            dict(
                id="R",
                size=s,
                quantity=1,
                vertices=[[0, 0], [w, 0], [w, 900], [0, 900]],
            )
            for s, w in (("S", 120.123), ("M", 130.457))
        ],
    )


CASES = {
    "only L": (garment({"L": 24}), {}),
    "no S": (garment({"M": 10, "XL": 6}), {}),
    "zero is absent": (garment({"S": 0, "M": 12, "L": 4}), {}),
    "one product": (garment({"M": 1}), {}),
    "primes": (garment({"S": 7, "M": 11, "L": 13, "XL": 17}), {}),
    "narrow": (garment({"S": 8, "M": 8}, width=900), {}),
    "wide": (garment({"S": 8, "M": 8}, width=1800), {}),
    "as wide as the cloth": (full_width(), {}),
    "four of a deep piece": (garment({"S": 6, "L": 3}, u=4), {}),
    "negative and clockwise": (garment({"S": 6, "M": 6}, shift=-500, reverse=True), {}),
    "all limits": (
        garment({"S": 9, "M": 9, "L": 5}),
        dict(max_layers=4, max_sets=2, max_length=700),
    ),
}


@pytest.mark.parametrize("mode", MODES)
@pytest.mark.parametrize("name", CASES)
def test_from_file_to_checked_export(name, mode):
    raw, limits = CASES[name]
    settings = jobs.Settings(mode=mode, limits=limits)
    data = jobs.ready(json.loads(json.dumps(raw)), settings)
    out = jobs.solve_plan(data, settings, 3, lambda **_: None, lambda: False)
    assert len(out["plans"]) >= 3 or out["note"], (
        "fewer than three plans needs a reason"
    )
    for plan in out["plans"]:
        result = json.loads(jobs.export(data, plan["result"], settings))
        assert validate(load(raw), result, mode, limits=limits) == []
        made = dict.fromkeys(SIZES, 0)
        for m in result["markers"]:
            assert max(m["spreads"]) <= limits.get("max_layers", MAX_LAYERS)
            kits = {
                p["set_id"]: p["size"]
                for p in result["placements"]
                if p["marker_id"] == m["marker_id"]
            }
            for s in kits.values():
                made[s] += sum(m["spreads"])
        assert made == {s: raw["order"].get(s, 0) for s in SIZES}


GOOD = garment({"S": 2})


@pytest.mark.parametrize(
    "text",
    [
        "",
        "{",
        "[]",
        "null",
        json.dumps({k: v for k, v in GOOD.items() if k != "W"}),
        json.dumps({**GOOD, "W": "1500"}),
        json.dumps({**GOOD, "order": {}}),
        json.dumps({**GOOD, "order": {"XXL": 3}}),
        json.dumps({**GOOD, "order": {"S": 2.5}}),
        json.dumps({**GOOD, "pieces": []}),
        json.dumps({**GOOD, "pieces": [{"id": "A", "size": "S"}]}),
    ],
)
def test_broken_files_explain_themselves(text):
    with pytest.raises(DataError) as e:
        api.inspect(api.Text(text=text))
    assert len(str(e.value)) > 10

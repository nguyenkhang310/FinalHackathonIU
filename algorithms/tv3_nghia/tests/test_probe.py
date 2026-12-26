"""The judge and the generator are tested too: a judge that passes everything is
worse than none."""

import math

import pytest
import shapely as sh

from core.data import SIZES, load

from .probe import angle, faults, sunk
from .probe import put as place
from .strange import CASES, case, garment, l_shape, rect, write

DATA = load(
    dict(
        W=500,
        order={"S": 2},
        pieces=[
            dict(id="L", size="S", quantity=1, vertices=l_shape(300, 200, 80, 80)),
            dict(id="R", size="S", quantity=2, vertices=rect(100, 90)),
        ],
    )
)

def put(sid, name, turn, x, y):
    return place(DATA, sid, "S", name, turn, x, y)

def good():
    return [
        put(1, "L", 0, 0, 0),
        put(1, "R", 0, 80, 80),
        put(1, "R", 0, 180, 80),
        put(2, "L", 180, 0, 200),
        put(2, "R", 180, 120, 230),
        put(2, "R", 180, 20, 230),
    ]

def test_a_legal_marker_passes():
    assert faults(DATA, {"S": 2}, "free", good()) == []
    assert faults(DATA, {"S": 2}, "kit_one_way", good()) == []
    assert faults(DATA, {"S": 2}, "one_way", good())

def swap(m):
    m[1]["vertices"] = m[1]["vertices"][1:] + m[1]["vertices"][:1]

def mirror(m):
    m[0]["vertices"] = [[300 - x, y] for x, y in m[0]["vertices"]]

def bend(m):
    m[0]["vertices"][3][0] += 0.02

def lean(m):
    a = math.radians(0.01)
    v = m[0]["vertices"]
    m[0]["vertices"] = [
        [x * math.cos(a) - y * math.sin(a) + 1, x * math.sin(a) + y * math.cos(a)]
        for x, y in v
    ]

@pytest.mark.parametrize(
    "harm,word",
    [
        (lambda m: m.pop(), "thiếu"),
        (lambda m: m.append(m[1]), "thừa"),
        (lambda m: m.__setitem__(1, put(1, "R", 0, 79.98, 80)), "lún"),
        (lambda m: m.__setitem__(1, put(1, "R", 0, 80, -0.02)), "ra ngoài"),
        (lambda m: m.__setitem__(1, put(1, "R", 0, 80, 0)), "lún"),
        (lambda m: m[1].update(set_id=2), "thiếu"),
        (lambda m: m[1].update(set_id=3), "cỡ"),
        (lambda m: m[1].update(note=1), "trường"),
        (lambda m: m[1]["vertices"][0].__setitem__(0, math.nan), "JSON"),
        (swap, "xoay"),
        (mirror, "bộ 1"),
        (bend, "méo"),
        (lean, "xoay"),
    ],
)
def test_every_kind_of_harm_is_seen(harm, word):
    marker = good()
    harm(marker)
    bad = faults(DATA, {"S": 2}, "free", marker)
    assert any(word in e for e in bad), bad

def test_rules_are_judged():
    marker, kit = good(), {"S": 2}
    assert faults(DATA, kit, "free", marker, angles={"R": 0})
    assert faults(DATA, kit, "free", marker, max_length=299.9)
    assert not faults(DATA, kit, "free", marker, max_length=300, locks=marker[3:])
    near = put(2, "R", 180, 20 + 1e-9, 230)
    assert faults(DATA, kit, "free", marker, locks=[near])

def test_depth_of_an_overlap():
    box = sh.Polygon(rect(100, 100))
    at = lambda v, x, y: sh.Polygon([[a + x, b + y] for a, b in v])
    assert sunk(box, at(rect(50, 50), 100, 0)) == 0
    assert sunk(box, at(rect(50, 50), 99.9, 0)) == pytest.approx(0.1, abs=1e-6)
    thorn = [[0, 0], [100, -3], [100, 3]]
    assert sunk(box, at(thorn, 99.9, 50)) == pytest.approx(0.1, abs=1e-6)
    # Two strips that cross have no vertex inside each other.
    assert sunk(at(rect(2, 100), 50, 0), at(rect(100, 2), 0, 50)) == pytest.approx(1)
    assert sunk(box, at(rect(10, 10), 40, 40)) > 5

def test_angle_of_a_symmetric_piece_follows_its_vertices():
    v = rect(60, 80)
    assert angle(v, [[60 - x, 80 - y] for x, y in v]) == (180, None)
    assert angle(v, [[x + 7, y] for x, y in v]) == (0, None)

@pytest.mark.parametrize("name", CASES)
def test_strange_inputs_load_and_repeat(name):
    data, ratio = case(name)
    assert case(name) == (data, ratio)
    assert ratio and set(ratio) <= set(data["order"])

def test_garments_look_like_the_exam(tmp_path):
    files = write(tmp_path, 12, seed=3)
    assert len(files) == 12
    for i, path in enumerate(files):
        data = load(path)
        assert data == load(garment(3000 + i))
        names = {s: [p["id"] for p in data["pieces"] if p["size"] == s] for s in SIZES}
        assert 14 <= len(names["S"]) <= 23
        assert all(n == names["S"] for n in names.values())
        assert all(p["vertices"][0] != p["vertices"][-1] for p in data["pieces"])
        area = {p["size"]: 0.0 for p in data["pieces"]}
        for p in data["pieces"]:
            area[p["size"]] += p["quantity"] * sh.Polygon(p["vertices"]).area / 1e6
        assert 0.5 < area["S"] < 2.2
        steps = [area[b] / area[a] for a, b in zip(SIZES, SIZES[1:], strict=False)]
        assert all(1.05 < k < 1.11 for k in steps)

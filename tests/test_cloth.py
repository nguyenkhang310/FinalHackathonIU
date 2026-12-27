"""The cloth on the table: corners, millimetres, and the two requests that use them."""

import base64

import cv2
import numpy as np
import pytest
from cloth_scene import H, W, camera, cloth, picture, pixels
from test_api import web  # noqa: F401

from core import cloth as eye
from core import sam
from core.data import DataError

WIDE, LONG = 1500, 4000
CAMERAS = {
    "above": camera((2000, 749, 5200), (2000, 750, 0)),
    "side": camera((2000, -2600, 3300), (2000, 800, 0)),
    "corner": camera((-1200, -2200, 3400), (1900, 800, 0)),
}
LOOKS = {
    "red": {},
    "white": dict(colour=(225, 228, 230)),
    "black": dict(colour=(35, 32, 30)),
}


def send(img):
    return base64.b64encode(cv2.imencode(".jpg", img)[1]).decode()


@pytest.mark.parametrize("view", CAMERAS)
@pytest.mark.parametrize("look", LOOKS)
def test_corners_and_change(view, look):
    m, size = CAMERAS[view], (W, H)
    flat = cloth(LONG, WIDE)
    q, sure = eye.find(picture(m, flat, **LOOKS[look]))
    q = eye.ordered(q, size, WIDE, 3800)
    assert sure > 0.8
    assert np.abs(q - pixels(m, flat)).max() < 3
    first = eye.place(q, size, WIDE, span=3800)
    assert first["length"] == pytest.approx(LONG, rel=0.02)
    assert first["lost"] == 0

    moved = cloth(LONG, WIDE - 60, (60, -40), 1.5)
    q2, _ = eye.find(picture(m, moved, seed=1, **LOOKS[look]))
    q2 = eye.ordered(q2, size, WIDE, base=q)
    out = eye.place(q2, size, WIDE, base=dict(corners=q, length=LONG), span=3800)
    assert out["angle"] == pytest.approx(1.5, abs=0.25)
    assert out["shift"] == pytest.approx([60, -40], abs=15)
    # The strip taken away never leaves the pieces on air, and wastes little.
    assert 60 <= out["lost"] <= 60 + 2.2 * out["blur"] + 5


def test_exact_corners_give_exact_millimetres():
    m, size = CAMERAS["side"], (W, H)
    base = dict(corners=pixels(m, cloth(LONG, WIDE)), length=LONG)
    q = pixels(m, cloth(LONG, WIDE - 80, (120, 35), -2))
    out = eye.place(q, size, WIDE, base=base, span=3000)
    assert out["width"] == pytest.approx(WIDE - 80, abs=1e-3)
    assert out["angle"] == pytest.approx(-2, abs=1e-6)
    assert out["shift"] == pytest.approx([120, 35], abs=1e-3)
    # A point of the marker lands on the same point of the turned cloth.
    a = np.radians(-2)
    at = np.array([700, 300]) @ [[np.cos(a), np.sin(a)], [-np.sin(a), np.cos(a)]]
    seen = eye.move(np.array(out["matrix"]).reshape(3, 3), np.array([[700, 300]]))
    assert seen[0] * size == pytest.approx(pixels(m, [at + [120, 35]])[0], abs=1e-3)


def test_slanted_cloth_uses_its_narrowest_part():
    m = CAMERAS["above"]
    base = dict(corners=pixels(m, cloth(LONG, WIDE)), length=LONG)
    bad = np.array([[0, 0], [LONG, 0], [LONG, WIDE - 100], [0, WIDE]])
    near = eye.place(pixels(m, bad), (W, H), WIDE, base=base, span=2000)
    whole = eye.place(pixels(m, bad), (W, H), WIDE, base=base)
    assert near["width"] == pytest.approx(WIDE - 50, abs=0.01)
    assert whole["width"] == pytest.approx(WIDE - 100, abs=0.01)


def test_bad_pictures_and_corners():
    with pytest.raises(DataError):
        eye.decode("abc")
    with pytest.raises(DataError):
        eye.decode(send(np.zeros((20, 20, 3), np.uint8)))
    folded = [[0, 0], [1, 1], [1, 0], [0, 1]]
    with pytest.raises(DataError):
        eye.measure("", (W, H), folded, WIDE, None, None, None)
    _, sure = eye.find(np.full((480, 640, 3), 128, np.uint8))
    assert sure < 0.6


def test_request(web):  # noqa: F811
    m, (a, _) = CAMERAS["side"], web
    body = dict(W=WIDE, span=3800)
    img = send(picture(m, cloth(LONG, WIDE)))
    first = a.post("/api/cloth", json={**body, "image": img}).json()
    assert first["sure"] > 0.8 and not first["out"] and not first["short"]
    base = dict(corners=first["corners"], length=first["length"])
    img = send(picture(m, cloth(LONG, WIDE - 60, (30, 20), 1), seed=2))
    then = a.post("/api/cloth", json={**body, "image": img, "base": base}).json()
    assert 60 <= then["lost"] < 95
    # Corners moved by hand need no picture.
    hand = dict(corners=then["corners"], size=[W, H], base=base)
    again = a.post("/api/cloth", json={**body, **hand}).json()
    assert again["width"] == pytest.approx(then["width"])
    assert a.post("/api/cloth", json={**body, "span": 9000, "image": img}).json()[
        "short"
    ]
    assert a.post("/api/cloth", json=body).status_code == 422
    assert a.post("/api/cloth", json={**body, "image": "x"}).status_code == 422


def far(q, true):
    """Pixels from the worst corner to where it is, whatever corner comes first."""
    ways = [np.roll(q, k, 0) for k in range(4)]
    return min(np.hypot(*(w - true).T).max() for w in ways)


def test_ai_finds_a_cloth_in_the_colour_of_the_table():
    pytest.importorskip("onnxruntime")
    m = CAMERAS["side"]
    flat = cloth(LONG, WIDE, (20, -30), 2)
    look = dict(colour=(150, 160, 183), table=(150, 165, 175), stripes=True, seed=3)
    img = picture(m, flat, **look)
    guesses = sam.masks(img)
    assert guesses and all(g.shape == (sam.MASK, sam.MASK) for g in guesses)
    q, sure = eye.find(img, guesses)
    assert sure > 0.6 and far(q, pixels(m, flat)) < 10


def test_one_tap_outlines_a_flaw(web, monkeypatch, tmp_path):  # noqa: F811
    pytest.importorskip("onnxruntime")
    img = picture(CAMERAS["above"], cloth(LONG, WIDE)).copy()
    cv2.ellipse(img, (600, 470), (45, 22), 20, 0, 360, (25, 35, 50), -1, cv2.LINE_AA)
    true, seen = (np.zeros((H, W), np.uint8) for _ in range(2))
    cv2.ellipse(true, (600, 470), (45, 22), 20, 0, 360, 1, -1)
    body = dict(image=send(img), at=[610 / W, 472 / H])
    line = web[0].post("/api/cloth/flaw", json=body).json()["outline"]
    assert 8 <= len(line) <= eye.OUTLINE
    cv2.fillPoly(seen, [np.round(np.array(line) * [W, H]).astype(np.int32)], 1)
    assert (seen & true).sum() > 0.8 * (seen | true).sum()
    # The bare table far from the flaw does not give that flaw.
    away = web[0].post("/api/cloth/flaw", json={**body, "at": [0.02, 0.02]}).json()
    assert away["outline"] != line
    for wrong in ({"at": [1.2, 0.5]}, {"image": ""}, {"image": "x"}):
        assert web[0].post("/api/cloth/flaw", json=body | wrong).status_code == 422
    monkeypatch.setattr(sam, "HOME", tmp_path)
    sam.load.cache_clear()
    try:
        out = web[0].post("/api/cloth/flaw", json=body).json()
    finally:
        sam.load.cache_clear()
    assert out == {"outline": None}


def test_picture_is_read_without_the_model(web, monkeypatch, tmp_path):  # noqa: F811
    m, flat = CAMERAS["above"], cloth(LONG, WIDE)
    body = dict(W=WIDE, span=3800, image=send(picture(m, flat)))
    fast = web[0].post("/api/cloth", json={**body, "quick": True}).json()
    monkeypatch.setattr(sam, "HOME", tmp_path)
    sam.load.cache_clear()
    try:
        out = web[0].post("/api/cloth", json=body).json()
    finally:
        sam.load.cache_clear()
    assert out == fast and not out["ai"] and out["sure"] > 0.8
    # Nothing in the picture stays unsure, with the model too.
    blank = np.full((480, 640, 3), 128, np.uint8)
    assert eye.find(blank, sam.masks(blank))[1] < 0.6


def test_ticket_carries_the_width(web, tmp_path):  # noqa: F811
    from core import tickets
    from core.jobs import Settings

    metrics = dict(efficiency=0.8, fabric=1, markers=[], waste=0.2, minutes=1)
    metrics |= dict(consumption=0.5, consumption_by_size={"S": 0.5})
    plan = dict(markers=[dict(marker_id=1, spreads=[2])], placements=[{}])
    data = dict(W=WIDE, order={"S": 2}, pieces=[])
    made = tickets.issue("x", "a", data, Settings(), plan, metrics)
    a, auth = web[0], {"Authorization": "Bearer " + made["token"]}
    tell = lambda w: a.post("/api/ticket/cloth", json={"width": w}, headers=auth)
    assert tell(1455).json()["cloth"]["width"] == 1455
    out = a.get("/api/ticket", headers=auth).json()
    assert out["cloth"]["width"] == 1455 and out["revision"] == 0
    assert tell(1501).status_code == tell(0).status_code == 422
    assert tell(None).json()["cloth"] is None
    assert a.post("/api/ticket/cloth", json={"width": 9}).status_code == 401

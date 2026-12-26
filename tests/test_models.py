"""The ratio model in models/ratio: what goes in, what comes out, and work without it."""

import numpy as np
import pytest

from core import ratio_model
from core.data import MODES, load


def garment(names=("S", "M"), scale=1.0):
    pieces = [
        dict(
            id=f"P{n}",
            size=s,
            quantity=n + 1,
            vertices=[[0, 0], [w * k, 0], [0.9 * w * k, h * k], [0, h * k]],
        )
        for s, k in zip(names, (scale, 1.05 * scale), strict=True)
        for n, (w, h) in enumerate([(700, 500), (600, 250), (150, 90)])
    ]
    return load(dict(W=1500, order=dict.fromkeys(names, 40), pieces=pieces))


def test_inputs_have_names():
    parts = np.array([ratio_model.shape(p["vertices"]) for p in garment()["pieces"]])
    row = ratio_model.describe(parts, [1, 1], 1500, "free", 30)
    assert len(row) == len(ratio_model.INPUTS) and np.isfinite(row).all()
    # The order of the pieces does not matter.
    turned = ratio_model.describe(parts[::-1], [1, 1], 1500, "free", 30)
    assert turned == pytest.approx(row)


@pytest.mark.parametrize("mode", MODES)
def test_guess_for_any_sizes(mode):
    pytest.importorskip("lightgbm")
    kits = np.array([[1, 0], [0, 1], [2, 1], [3, 2]], float)
    out = ratio_model.guess(garment(), kits, mode, 100)
    assert out.shape == (4,) and abs(out.mean()) < 1e-9 and np.isfinite(out).all()
    # Names of sizes and the order of the rows mean nothing to the model.
    other = ratio_model.guess(garment(("38", "40")), kits[::-1], mode, 100)
    assert other[::-1] == pytest.approx(out)
    assert out[2:].mean() > out[:2].mean()  # one kit alone leaves the most gaps


def test_without_the_model(monkeypatch, tmp_path):
    monkeypatch.setattr(ratio_model, "HOME", tmp_path)
    ratio_model.load.cache_clear()
    try:
        assert ratio_model.guess(garment(), np.eye(2), "free", 30) is None
    finally:
        ratio_model.load.cache_clear()

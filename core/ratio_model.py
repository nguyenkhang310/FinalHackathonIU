"""Which size ratios nest well? A LightGBM model guesses before anything is nested.

It learned from nesting tasks of Lectra first, then from markers that our own solver made
of public garments, never from the files of the contest (models/ratio/README.md). The planner starts from its guess and corrects
it with every marker that it nests. Without the model it starts from a formula."""

import json
import logging
import math
from functools import lru_cache
from pathlib import Path

import numpy as np

from .data import MODES

HOME = Path(__file__).parents[1] / "models/ratio"


@lru_cache(1)
def load():
    """(first step, fine-tuning, share of the first), None when something is not here."""
    try:
        import lightgbm

        notes = json.loads((HOME / "ratio.json").read_text(encoding="utf-8"))
        first, then = (
            lightgbm.Booster(model_str=(HOME / name).read_text(encoding="utf-8"))
            for name in ("lectra.txt", "ratio.txt")
        )
        if notes["inputs"] != INPUTS:
            raise ValueError("the inputs do not fit the model")
        return first, then, notes["keep"]
    except Exception as e:  # noqa: BLE001 - the formula does the work then
        logging.getLogger("uvicorn.error").warning("The ratio model is off: %r", e)
        return None


def shape(vertices):
    """Area, length, height, outline, and how far the middle of the corners lies off."""
    x, y = np.asarray(vertices, float).T
    dx, dy = np.roll(x, -1) - x, np.roll(y, -1) - y
    area = abs(np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y)) / 2
    w, h = np.ptp(x), np.ptp(y)
    lean = [
        abs(v.mean() - (v.max() + v.min()) / 2) / max(s, 1e-9)
        for v, s in ((x, w), (y, h))
    ]
    return area, w, h, np.hypot(dx, dy).sum(), *lean


NAMED = (1, 2, 3, 5, 8)  # the largest pieces that are described one by one
INPUTS = (
    "pieces shapes pieces_per_shape turns width length_over_width longest_over_length".split()
    + [f"{what}_{i}" for i in NAMED for what in ("area", "length", "height", "fill")]
    + "mean_length mean_height mean_fill outline lean_x lean_y large_share small_count".split()
    + "rows_fill height_left mix large_count kits kits_odd sizes mode effort one_over_kits".split()
)


def describe(parts, kits, W, mode, effort):
    """The numbers the model sees for one marker. `parts` has a row of `shape` for every
    piece on it, `kits` the number of kits of every size, `effort` the core seconds for a
    hundred pieces."""
    a, w, h, around, lean_x, lean_y = parts.T
    total, n = a.sum(), len(a)
    order, fill, share = np.argsort(-a), a / np.maximum(w * h, 1e-9), a / total
    kinds = len(np.unique(np.round(parts[:, :3], 1), axis=0))
    long, large = total / W, a > 0.3 * a.max()
    out = [n, kinds, n / kinds, 1 if mode == "one_way" else 2, W, long / W, w.max() / long]
    for i in NAMED:
        j = order[min(i, n) - 1]
        out += [share[j], w[j] / W, h[j] / W, fill[j]]
    high, weight = h[large] / W, a[large] / a[large].sum()
    rows = np.floor(1 / np.clip(high, 0.02, 1)) * high
    out += [share @ w / W, share @ h / W, share @ fill, share @ (around**2 / a)]
    out += [share @ lean_x, share @ lean_y, share[order[: max(1, n // 4)]].sum()]
    out += [(a < 0.02 * W * W).mean(), weight @ rows, 1 % max(high.max(), 0.02)]
    out += [a.std() / a.mean(), large.sum(), sum(kits), sum(kits) % 2]
    out += [np.count_nonzero(kits), list(MODES).index(mode), math.log(effort)]
    return [*out, 1 / sum(kits) ** 1.5]


def guess(data, kits, mode, effort):
    """How many points of efficiency every ratio lies over the mean of them all, None
    without the model. `kits` has one row for every ratio, in the order of data["order"]."""
    if (model := load()) is None:
        return None
    parts = {s: [] for s in data["order"]}
    for p in data["pieces"]:
        if p["size"] in parts:
            parts[p["size"]] += [shape(p["vertices"])] * p["quantity"]
    parts = [np.array(v) for v in parts.values()]
    rows = [
        describe(
            np.concatenate([p for p, n in zip(parts, row, strict=True) for _ in range(int(n))]),
            row,
            data["W"],
            mode,
            effort,
        )
        for row in kits
    ]
    rows, (first, then, keep) = np.array(rows, float), model
    out = keep * first.predict(rows, num_threads=1) + then.predict(rows, num_threads=1)
    return out - out.mean()

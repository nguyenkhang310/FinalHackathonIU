"""Random rules on random inputs, then some pieces of the result are locked at random.

The seeds are fixed, so a failure repeats: the name of the test is the seed."""

import random

import pytest

from core.data import load

from . import probe
from .strange import CASES, case, garment


@pytest.fixture(scope="module", autouse=True)
def built():
    probe.build()

@pytest.mark.parametrize("seed", range(14))
def test_random_rules(seed):
    rng = random.Random(seed)
    if seed % 2:
        data = load(garment(seed))
        ratio = {s: rng.randint(0, 3) for s in data["order"]} | {"M": 1}
    else:
        data, ratio = case(rng.choice(list(CASES)), seed)
        ratio = {s: rng.randint(1, 5) for s in ratio}
    mode = rng.choice(["one_way", "kit_one_way", "free", "free"])
    rules = {}
    if mode == "free":
        names = sorted({p["id"] for p in data["pieces"]})
        rules["angles"] = {n: rng.choice([0, 180]) for n in names if rng.random() < 0.4}
    items = probe.solve(data, ratio, mode, 1.2, **rules).items
    dx, share = rng.choice([0, 1e-7, rng.uniform(0, 300)]), rng.choice([0.1, 0.5, 0.9])
    locks = [
        {**p, "vertices": [[x + dx, y] for x, y in p["vertices"]]}
        for p in items
        if rng.random() < share
    ]
    probe.solve(data, ratio, mode, 1.2, locks=locks, **rules)

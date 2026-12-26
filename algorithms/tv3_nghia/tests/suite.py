"""Strange inputs in one direction mode. Each mode is its own test file, so that
the three can run side by side."""

import pytest

from core.data import load

from . import probe
from .strange import CASES, case, garment

# 1, 8 and 20 kits of a realistic order.
MARKERS = [
    {"M": 1},
    {"S": 2, "M": 3, "L": 2, "XL": 1},
    {"S": 5, "M": 6, "L": 5, "XL": 4},
]

def make(mode):
    @pytest.fixture(scope="module", autouse=True)
    def built():
        probe.build()

    @pytest.mark.parametrize("name", CASES)
    def test_strange(name):
        data, ratio = case(name)
        probe.solve(data, ratio, mode, 1.2)

    @pytest.mark.parametrize("ratio", MARKERS, ids=lambda r: f"{sum(r.values())}-kits")
    def test_garment(ratio):
        probe.solve(load(garment(1)), ratio, mode, 1 + 0.1 * sum(ratio.values()))

    return built, test_strange, test_garment

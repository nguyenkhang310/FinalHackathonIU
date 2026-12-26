"""The clock, the stop button, and what is left running afterwards."""

import multiprocessing
import os
import time
import uuid
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path

import pytest

from algorithms.tv3_nghia.algorithm import nest_marker
from core.data import load
from core.nest import run

from . import probe
from .strange import garment

EIGHT = {"S": 2, "M": 2, "L": 2, "XL": 2}
TWENTY = {"S": 5, "M": 5, "L": 5, "XL": 5}

@pytest.fixture(scope="module", autouse=True)
def built():
    probe.build()

@pytest.fixture
def nothing_left(monkeypatch):
    """No process started by the test survives it, not even one that lost its parent."""
    if not Path("/proc/self/stat").exists():
        pytest.skip("cần /proc")
    tag = uuid.uuid4().hex
    monkeypatch.setenv("TV3_TEST_TAG", tag)
    before = probe.alive()
    yield
    end = time.monotonic() + 0.3  # a killed process needs a moment to go
    while (left := probe.alive(tag).keys() - before.keys()) and time.monotonic() < end:
        time.sleep(0.02)
    assert not left, f"còn tiến trình con: {probe.alive(tag)}"

@pytest.mark.parametrize(
    "mode,seconds", [("one_way", 2), ("kit_one_way", 2), ("free", 2), ("free", 5)]
)
def test_the_deadline_holds(nothing_left, mode, seconds):
    got = probe.solve(load(garment(2)), EIGHT, mode, seconds)
    assert got.took <= seconds + 0.2, f"mất {got.took:.2f} giây"

def test_the_deadline_holds_behind_the_shared_checker():
    """core.nest.run checks every report before the search can go on."""
    out = run(nest_marker, load(garment(2)), TWENTY, "free", seconds=3)
    assert out["ok"], out["errors"]
    assert out["seconds"] <= 3.4

@pytest.mark.parametrize("after", [0, 0.3, 2.5])
def test_stop_button(nothing_left, after):
    begin = time.monotonic()
    cancel = lambda: time.monotonic() - begin >= after
    got = probe.nest(load(garment(3)), TWENTY, "free", 30, cancel=cancel)
    assert got.took - after < 1.5, f"dừng sau {got.took - after:.2f} giây"
    if after > 2:
        assert got.items, "đã có 2,5 giây mà bấm dừng thì không còn sơ đồ nào"

def alone(folder, seed):
    """One solve of its own, in a process that starts outside the repository."""
    if folder:
        os.chdir(folder)
    return len(probe.solve(load(garment(seed)), EIGHT, "free", 3).items)

@pytest.mark.parametrize("where", ["processes", "threads"])
def test_two_at_once_do_not_disturb_each_other(where, tmp_path):
    """The web server runs its jobs in threads, the benchmark in processes."""
    if where == "threads":
        pool, folder = ThreadPoolExecutor(2), None
    else:
        spawn = multiprocessing.get_context("spawn")
        pool, folder = ProcessPoolExecutor(2, mp_context=spawn), tmp_path
    with pool:
        jobs = [pool.submit(alone, folder, seed) for seed in (4, 5)]
        for seed, job in zip((4, 5), jobs, strict=True):
            kit = [p["quantity"] for p in load(garment(seed))["pieces"]]
            assert job.result(timeout=40) == 2 * sum(kit)

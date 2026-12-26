"""How algorithm.py drives its two programs, with small scripts in their place.

A script speaks the real protocol but does one thing only, such as printing a layout that
overlaps, so every case here is certain to happen. Each run leaves a line in a log."""

import json
import math
import os
import queue
import sys
import threading

import pytest

from algorithms.tv3_nghia import algorithm
from core import start
from core.data import load

from . import probe
from .strange import piece, raw, rect

HEAD = """#!{python}
import json, sys, time
from pathlib import Path
words = iter(sys.stdin.read().split())
num, whole = lambda: float(next(words)), lambda: int(next(words))
W, limit, seconds, seed, style = num(), num(), num(), whole(), whole()
types = [(whole(), whole(), [(num(), num()) for _ in range(whole())]) for _ in range(whole())]
pose = lambda: (whole(), whole(), num(), num())
pins = [pose() for _ in range(whole())]
starts = [[pose() for _ in range(whole())] for _ in range(whole())]
wide = [max(x for x, _ in v) for _, _, v in types]
length = lambda s: max(x + wide[t] for t, _, x, _ in s)
me = Path(__file__)
with (me.parent / "log").open("a") as f:
    f.write(json.dumps([me.name, seed, limit, [round(length(s), 3) for s in starts]]) + "\\n")

def row(gap, drop=0):
    # All pieces side by side, `gap` mm apart. A negative gap makes them overlap.
    out, x = [], 0
    for t, (count, _, _) in enumerate(types):
        for _ in range(count):
            out.append((t, 0, x, 0))
            x += wide[t] + gap
    return out[drop:]

def show(kind, s):
    print(kind, length(s), len(s), *(f"\\n{{t}} {{h}} {{x!r}} {{y!r}}" for t, h, x, y in s), flush=True)

def wait():
    time.sleep(seconds)
    print("E", flush=True)

"""
SIX = 6 * 100  # mm, the six pieces of the marker without a gap


def order():
    """Six pieces of 100 mm that nearly fill the width: only a row is possible."""
    pieces = [piece("R", rect(100, 700), 2), piece("Q", rect(100, 650), 1)]
    return load(raw(800, {"S": 9}, pieces)), {"S": 2}


@pytest.fixture
def scripts(tmp_path, monkeypatch):
    """Put scripts in place of the C++ programs. Returns the log as a list of runs."""

    def put(**bodies):
        monkeypatch.setattr(algorithm, "CACHE", tmp_path)
        sources = {}
        for name, body in bodies.items():
            sources[name] = tmp_path / f"{name}.cpp"
            sources[name].write_text("")
            (tmp_path / name).write_text(HEAD.format(python=sys.executable) + body)
            (tmp_path / name).chmod(0o755)
        monkeypatch.setattr(algorithm, "SOURCES", sources)

        def log(name):
            file = tmp_path / "log"
            lines = file.read_text().splitlines() if file.exists() else []
            return [r[1:] for r in map(json.loads, lines) if r[0] == name]

        return log

    monkeypatch.setenv("TV3_WORKERS", "1")
    yield put
    settle()


def settle():
    """Wait for compilers in the background, so that none outlives the paths of a test."""
    for t in threading.enumerate():
        if t.name == "tv3-build":
            t.join()


@pytest.fixture
def compiler(scripts, tmp_path, monkeypatch):
    """The same scripts, but not compiled yet, and a `c++` that takes some seconds."""

    def put(seconds, **bodies):
        log = scripts(**bodies)
        for name in bodies:
            source = algorithm.SOURCES[name]
            source.write_bytes((tmp_path / name).read_bytes())
            (tmp_path / name).unlink()
        folder = tmp_path / "bin"
        folder.mkdir()
        fake = "for last; do before=$source source=$flag flag=$out out=$last; done"
        (folder / "c++").write_text(
            f'#!/bin/sh\n{fake}\nsleep {seconds}\ncp "$source" "$out"\nchmod +x "$out"\n'
        )
        (folder / "c++").chmod(0o755)
        monkeypatch.setenv("PATH", f"{folder}:{os.environ['PATH']}")
        return log

    return put


@pytest.fixture
def no_start(tmp_path, monkeypatch):
    """The programs of core.start are not compiled, and nobody may compile them now."""
    root = tmp_path / "baseline"
    for name in ("one_way", "two_way"):
        (root / name / "engine/lane").mkdir(parents=True)
        for source in ("nest.cpp", "lane/nest.cpp"):
            (root / name / "engine" / source).write_text("")
    monkeypatch.setattr(start, "ROOT", root)
    monkeypatch.setattr(start, "build", lambda: pytest.fail("start.build() giữa cuộc"))


def gaps(lengths):
    """Gap between the pieces of a row, from its length."""
    return [round((n - SIX) / 5, 3) for n in lengths]


# Spare layouts. `place` prints and ends, so nothing here depends on the load.


def first_nest(log, runs=1):
    """Solve until `nest` was started, then the gaps of the layouts each run was given."""
    stop = lambda: len(log("nest")) >= runs
    run = probe.solve(*order(), "one_way", 60, cancel=stop)
    return run, [gaps(r[2]) for r in log("nest")]


@pytest.fixture
def patient(monkeypatch):
    """`place` may take as long as it wants."""
    monkeypatch.setattr(algorithm, "PLACE_SHARE", 1)
    monkeypatch.setattr(algorithm, "PLACE_MOST", 60)


def test_spare_layouts_go_to_nest_after_the_best_one(scripts, patient):
    place = "for k, g in ('M', 5), ('S', 9), ('S', 7), ('S', 9): show(k, row(g))"
    run, sent = first_nest(scripts(place=place + "\nprint('E')", nest="wait()"))
    assert sent == [[5, 7, 9]]
    assert gaps(probe.length(m) for _, m in run.seen) == [5]


def test_without_spares_nest_gets_one_layout(scripts, patient):
    log = scripts(place="show('M', row(5)); print('E')", nest="wait()")
    assert first_nest(log)[1] == [[5]]


def test_broken_spares_are_dropped(scripts, patient):
    place = """
show('M', row(5))
show('S', row(-3))
show('S', row(8))
show('S', row(9, drop=1))
show('S', row(10))"""
    assert first_nest(scripts(place=place, nest="wait()"))[1] == [[5, 8]]


def test_only_the_shortest_spares_are_kept(scripts, patient):
    place = (
        "show('M', row(1))\nfor g in range(30, 1, -1): show('S', row(g))\nprint('E')"
    )
    assert first_nest(scripts(place=place, nest="wait()"))[1] == [[1, 2, 3, 4, 5, 6, 7]]


def test_spare_equal_to_the_best_is_not_sent_twice(scripts, patient):
    place = "show('S', row(4)); show('M', row(4)); show('S', row(6)); print('E')"
    assert first_nest(scripts(place=place, nest="wait()"))[1] == [[4, 6]]


def test_spares_may_be_longer_than_the_table(scripts, patient):
    log = scripts(
        place="show('M', row(5)); show('S', row(20)); print('E')", nest="wait()"
    )
    stop = lambda: bool(log("nest"))
    limit = SIX + 30
    run = probe.solve(*order(), "one_way", 60, max_length=limit, cancel=stop)
    assert gaps(log("nest")[0][2]) == [5, 20]
    assert len(run.seen) == 1


def test_workers_share_the_spares(scripts, monkeypatch):
    """Everybody goes on from its own layout, and only the first one gets all spares."""
    monkeypatch.setenv("TV3_WORKERS", "3")
    monkeypatch.setattr(algorithm, "PLACE_MOST", 4)  # the scripts need far less
    place = """
for g in 10, 11, 12, 13: show('S', row(g))
show('M', row(seed))
wait()"""
    sent = first_nest(scripts(place=place, nest="wait()"), runs=3)[1]
    assert sorted(sent) == [[1, 10, 11, 12, 13], [2, 10, 12], [3, 11, 13]]


def test_flood_of_spares_does_not_break_the_deadline(scripts):
    place = """
show('M', row(1))
g = 2000
while g > 2:
    show('S', row(g)); g -= .25"""
    scripts(place=place, nest="wait()")
    assert probe.solve(*order(), "one_way", 2).took < 4


def test_input_with_every_start_is_read_to_the_end(scripts, tmp_path):
    """440 pieces and seven layouts are far more than a pipe holds."""
    scripts(nest="show('M', starts[-1]); print('E')")
    data = load(raw(800, {"S": 20}, [piece("R", rect(100, 700), 22)]))
    way = algorithm.Way(data, dict.fromkeys(range(1, 21), "S"), [], lambda *_: 0)
    starts = [[(0, 0, i * (100 + g / 7), 0.0) for i in range(440)] for g in range(1, 8)]
    text, inbox = way.text(0, 5, 1, 0, starts), queue.Queue()
    assert len(text) > 65536
    run = algorithm.Run("nest", tmp_path / "nest", way, text, inbox)
    try:
        assert inbox.get(timeout=60)[1:] == ("M", 439 * 101 + 100, starts[-1])
        assert inbox.get(timeout=60)[1:] == ("E", True, None)
    finally:
        run.stop()


# The first call, before anything is compiled

GOOD = "show('M', row(5)); wait()"


def test_stop_button_works_while_compiling(compiler, no_start):
    compiler(4, place=GOOD, nest="wait()")
    run = probe.nest(*order(), "one_way", 2, cancel=lambda: True)
    assert run.items is None and run.took < 2
    settle()
    assert set(algorithm.programs()) == {"place", "nest"}, "lần sau phải có sẵn"


def test_compiling_counts_as_time(compiler, no_start):
    compiler(6, place=GOOD, nest="wait()")
    run = probe.nest(*order(), "one_way", 2)
    assert run.items is None and run.took < 4


def test_programs_are_used_as_soon_as_they_are_compiled(compiler, no_start):
    log = compiler(1, place=GOOD, nest="show('M', row(2)); wait()")
    probe.solve(*order(), "one_way", 30, cancel=lambda: bool(log("nest")))


def test_missing_program_is_compiled_from_a_source_without_a_date(
    compiler, tmp_path, monkeypatch
):
    """Files from an archive can be dated 0, like a program that is not there."""
    compiler(0, place=GOOD, nest="wait()")
    monkeypatch.setattr(algorithm, "HERE", tmp_path)  # the real headers have a date
    for source in algorithm.SOURCES.values():
        os.utime(source, (0, 0))
    assert not algorithm.programs()
    assert all(p.exists() for p in algorithm.build().values())
    assert len(algorithm.programs()) == 2

def test_start_helps_out_while_compiling(compiler):
    start.build()
    compiler(8, place=GOOD)
    assert probe.solve(*order(), "one_way", 4).took < 6


def test_start_makes_way_for_the_compiled_programs(compiler):
    start.build()
    log = compiler(1.5, place=GOOD, nest="wait()")
    probe.solve(*order(), "one_way", 60, cancel=lambda: bool(log("nest")))


def test_no_fall_back_on_programs_that_are_not_compiled(scripts, no_start):
    scripts(place="sys.exit(1)", nest="sys.exit(1)")
    assert probe.nest(*order(), "one_way", 3).items is None


def test_fall_back_on_start_when_both_programs_fail(scripts):
    start.build()
    scripts(place="sys.exit(1)", nest="print('xin chao')")
    probe.solve(*order(), "one_way", 5)


# Workers


def test_worker_with_the_longest_layout_starts_again(scripts, monkeypatch):
    """Every worker starts from its own layout, so the longest one is known."""
    monkeypatch.setenv("TV3_WORKERS", "3")
    place = "show('M', row([0, 1, 30, 2][seed])); wait()"
    log = scripts(place=place, nest="wait()")
    stop = lambda: len(log("nest")) >= 4
    probe.solve(*order(), "one_way", 10, cancel=stop)
    sent = [gaps(r[2]) for r in log("nest")]
    assert sorted(sent[:3]) == [[1], [2], [30]] and sent[3] == [1]


# A piece that is higher than the cloth between the margins


@pytest.mark.parametrize("W", [699, 660, 100])
def test_piece_higher_than_the_cloth_is_refused_at_once(scripts, W):
    log = scripts(place=GOOD, nest="wait()")
    data, ratio = order()
    run = probe.nest({**data, "W": W}, ratio, "free", 30)
    assert run.items is None and run.took < 15 and not log("place")


def test_piece_as_high_as_the_cloth_is_fine(scripts, patient):
    log = scripts(place="show('M', row(5)); print('E')", nest="wait()")
    data, ratio = order()
    cloth = {**data, "W": math.nextafter(700, 0)}  # two margins lose a bit to rounding
    probe.solve(cloth, ratio, "free", 60, cancel=lambda: bool(log("nest")))


def test_size_that_is_not_on_the_marker_may_be_too_high(scripts, patient):
    pieces = [piece("R", rect(100, 700)), piece("R", rect(100, 900), size="M")]
    data = load(raw(1000, {"S": 1, "M": 1}, pieces))
    log = scripts(place="show('M', row(5)); print('E')", nest="wait()")
    stop = lambda: bool(log("nest"))
    probe.solve({**data, "W": 800}, {"S": 2}, "free", 60, cancel=stop)


# Nothing left to gain


def full():
    """Six pieces as high as the cloth. Without a gap no layout is shorter."""
    return load(raw(700, {"S": 9}, [piece("R", rect(100, 700), 3)])), {"S": 2}


@pytest.fixture
def never_start(monkeypatch):
    refuse = lambda *a: pytest.fail("không được gọi core.start")
    monkeypatch.setattr(start, "nest_marker", refuse)


def test_search_ends_when_place_fills_the_cloth(scripts, never_start):
    scripts(place="show('M', row(5)); show('M', row(0)); wait()", nest="wait()")
    run = probe.solve(*full(), "free", 60)
    assert probe.length(run.items) == SIX and run.took < 30


def test_search_ends_when_nest_fills_the_cloth(scripts, never_start):
    place = "show('M', row(5)); print('E')"
    scripts(place=place, nest="show('M', row(0)); print('E')")
    run = probe.solve(*full(), "free", 60)
    assert probe.length(run.items) == SIX and run.took < 30


def test_search_ends_when_the_marker_is_as_long_as_its_longest_piece(scripts):
    pieces = [piece("R", rect(300, 10)), piece("Q", rect(100, 10))]
    data = load(raw(800, {"S": 9}, pieces))
    body = "show('M', [(0, 0, 0, 0), (1, 0, 50, 100)]); wait()"
    scripts(place=body, nest="wait()")
    assert probe.solve(data, {"S": 1}, "free", 60).took < 30


def test_search_ends_when_no_piece_lies_beyond_the_locked_one(scripts):
    data, lock = small_lock()
    scripts(place="show('M', [*pins, (0, 0, 0, 0)]); wait()", nest="wait()")
    run = probe.solve(data, {"S": 1}, "free", 60, locks=[lock])
    assert probe.length(run.items) == 900 and run.took < 30


def small_lock():
    data = load(raw(800, {"S": 9}, [piece("R", rect(100, 700), 2)]))
    return data, probe.put(data, 1, "S", "R", 0, 800, 0)


@pytest.mark.parametrize("limit", [250, 899])
def test_table_shorter_than_a_piece_or_a_lock_is_refused_at_once(scripts, limit):
    log = scripts(place=GOOD, nest="wait()")
    if limit == 899:
        data, lock = small_lock()
        locks = [lock]
    else:
        data, locks = load(raw(800, {"S": 9}, [piece("R", rect(300, 10))])), []
    ask = dict(max_length=limit, locks=locks)
    run = probe.nest(data, {"S": 1}, "free", 30, **ask)
    assert run.items is None and run.took < 15 and not log("place")


if os.name != "posix":
    pytest.skip("các chương trình giả cần #!", allow_module_level=True)

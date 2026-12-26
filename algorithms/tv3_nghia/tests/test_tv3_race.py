"""How algorithm.py drives its two programs, with small scripts in their place.

A script speaks the real protocol but does one thing only, such as printing a layout that
overlaps, so every case here is certain to happen. Each run leaves a line in a log."""

import json
import os
import sys

import pytest

from algorithms.tv3_nghia import algorithm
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
            lines = (tmp_path / "log").read_text().splitlines()
            return [r[1:] for r in map(json.loads, lines) if r[0] == name]

        return log

    monkeypatch.setenv("TV3_WORKERS", "1")
    return put


def gaps(lengths):
    """Gap between the pieces of a row, from its length."""
    return [round((n - SIX) / 5, 3) for n in lengths]


# Spare layouts


def test_spare_layouts_go_to_nest_after_the_best_one(scripts):
    place = "for k, g in ('M', 5), ('S', 9), ('S', 7), ('S', 9): show(k, row(g))\nwait()"
    log = scripts(place=place, nest="wait()")
    run = probe.solve(*order(), "one_way", 2)
    assert gaps(log("nest")[0][2]) == [5, 7, 9]
    assert gaps(probe.length(m) for _, m in run.seen) == [5]


def test_without_spares_nest_gets_one_layout(scripts):
    log = scripts(place="show('M', row(5)); wait()", nest="wait()")
    probe.solve(*order(), "one_way", 2)
    assert [gaps(r[2]) for r in log("nest")] == [[5]]


def test_broken_spares_are_dropped(scripts):
    place = """
show('M', row(5))
show('S', row(-3))
show('S', row(8))
show('S', row(9, drop=1))
wait()"""
    log = scripts(place=place, nest="wait()")
    probe.solve(*order(), "one_way", 2)
    assert gaps(log("nest")[0][2])[:2] == [5, 8]
    assert len(log("nest")[0][2]) == 2


def test_only_the_shortest_spares_are_kept(scripts):
    place = "show('M', row(1))\nfor g in range(30, 1, -1): show('S', row(g))\nwait()"
    log = scripts(place=place, nest="wait()")
    probe.solve(*order(), "one_way", 3)
    assert gaps(log("nest")[0][2]) == [1, 2, 3, 4, 5, 6, 7]


def test_spare_equal_to_the_best_is_not_sent_twice(scripts):
    place = "show('S', row(4)); show('M', row(4)); show('S', row(6)); wait()"
    log = scripts(place=place, nest="wait()")
    probe.solve(*order(), "one_way", 2)
    assert gaps(log("nest")[0][2]) == [4, 6]


def test_spares_may_be_longer_than_the_table(scripts):
    log = scripts(place="show('M', row(5)); show('S', row(20)); wait()", nest="wait()")
    run = probe.solve(*order(), "one_way", 2, max_length=SIX + 30)
    assert gaps(log("nest")[0][2]) == [5, 20]
    assert len(run.seen) == 1


def test_workers_share_the_spares(scripts, monkeypatch):
    """Everybody goes on from its own layout, and only the first one gets all spares."""
    monkeypatch.setenv("TV3_WORKERS", "3")
    place = """
show('M', row(seed))
for g in 10, 11, 12, 13: show('S', row(g))
wait()"""
    log = scripts(place=place, nest="wait()")
    probe.solve(*order(), "one_way", 2)
    sent = sorted(gaps(r[2]) for r in log("nest")[:3])
    assert sent == [[1, 10, 11, 12, 13], [2, 10, 12], [3, 11, 13]]


def test_flood_of_spares_does_not_break_the_deadline(scripts):
    place = """
show('M', row(1))
g = 900
while g > 2:
    show('S', row(g)); g -= .25"""
    scripts(place=place, nest="wait()")
    assert probe.solve(*order(), "one_way", 2).took < 2


def test_input_of_nest_with_every_start_is_read_at_once(scripts):
    """440 pieces and seven layouts: far more than a pipe holds."""
    data = load(raw(800, {"S": 20}, [piece("R", rect(100, 700), 22)]))
    place = "show('M', row(1))\nfor g in range(2, 8): show('S', row(g))\nwait()"
    log = scripts(place=place, nest="show('M', row(.5)); wait()")
    run = probe.solve(data, {"S": 20}, "one_way", 6)
    assert len(log("nest")[0][2]) == 7
    assert probe.length(run.items) == pytest.approx(440 * 100 + 439 * 0.5)


if os.name != "posix":
    pytest.skip("các chương trình giả cần #!", allow_module_level=True)

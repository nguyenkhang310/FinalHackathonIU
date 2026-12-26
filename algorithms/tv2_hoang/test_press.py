"""npm test -- algorithms/tv2_hoang/test_press.py"""

import random
import subprocess
import time

import shapely as sh

from core.bench import ratio_for
from core.check import marker_length, overlaps
from core.data import FINAL, load
from core.nest import run

from .algorithm import EXE, build, nest_marker, outline


def test_depth_agrees_with_checker_on_real_pairs():
    build()
    rng = random.Random(7)
    shapes = [
        p["vertices"] for f in sorted(FINAL.glob("*.json")) for p in load(f)["pieces"]
    ]
    shapes += [
        [[0, 0], [90, 0], [90, 90], [60, 90], [60, 30], [30, 30], [30, 90], [0, 90]]
    ]
    cases, text = [], []
    for k in range(3000):
        a, b = rng.choice(shapes), rng.choice(shapes)
        if k % 5 == 0:
            b = a  # equal and parallel edges are the hard case
        if k % 2:
            b = [[-x, -y] for x, y in b]
        pa, pb = sh.Polygon(a), sh.Polygon(b)
        box, own = pa.bounds, pb.bounds
        dx = rng.uniform(box[0] - own[2], box[2] - own[0])
        dy = rng.uniform(box[1] - own[3], box[3] - own[1])
        if k % 3 == 0:  # level with a corner: where a gap in the border would show
            dy = rng.choice(a)[1] - rng.choice(b)[1]
        cases.append((pa, sh.affinity.translate(pb, dx, dy)))
        text.append(f"{outline(a)} {outline(b)} {dx!r} {dy!r}")
    out = subprocess.run(
        [str(EXE), "pairs"],
        input="\n".join(text),
        capture_output=True,
        text=True,
        check=True,
    )
    depths = list(map(float, out.stdout.split()))
    assert len(depths) == len(cases)
    wrong = [
        (k, d)
        for k, (d, pair) in enumerate(zip(depths, cases, strict=True))
        if (d > 0.01) != bool(overlaps(list(pair)))
    ]
    assert not wrong
    assert 300 < sum(d > 0.01 for d in depths) < 2800


def test_limits_locks_and_stop_on_a_real_file():
    data = load(next(FINAL.glob("Z80252*.json")))
    ratio = ratio_for(data["order"], 4)
    name = data["pieces"][0]["id"]
    out = run(nest_marker, data, ratio, "free", angles={name: 180}, seconds=3)
    assert out["ok"], out["errors"]
    # The table is a little longer than what was just reached: it has to fit.
    table = out["length"] * 1.03
    for mode in ("one_way", "kit_one_way", "free"):
        fits = run(nest_marker, data, ratio, mode, max_length=table * 1.03, seconds=4)
        assert fits["ok"] and fits["length"] <= table * 1.03 + 0.01, fits["errors"]
    assert not run(nest_marker, data, ratio, "free", max_length=300, seconds=1)["ok"]
    # Shorter than the longest piece.
    assert not run(nest_marker, data, ratio, "free", max_length=100, seconds=1)["ok"]
    # Kits with a locked piece keep its direction, and a fully locked marker returns.
    kit = run(nest_marker, data, ratio, "kit_one_way", seconds=2)
    for locks in (kit["placements"][::9], kit["placements"]):
        again = run(nest_marker, data, ratio, "kit_one_way", locks=locks, seconds=3)
        assert again["ok"], again["errors"]
    begin = time.monotonic()
    run(nest_marker, data, ratio, "free", seconds=20, cancel=lambda: True)
    assert time.monotonic() - begin < 2


def test_kits_run_from_left_to_right():
    data = load(next(FINAL.glob("Z80252*.json")))
    out = run(nest_marker, data, ratio_for(data["order"], 4), "one_way", seconds=2)
    assert out["ok"], out["errors"]
    seen = {}
    for p in out["placements"]:
        at = p["set_id"], min(p["vertices"])[0]
        seen.setdefault((p["piece_id"], p["size"]), []).append(at)
    for spots in seen.values():
        assert [x for _, x in sorted(spots)] == sorted(x for _, x in spots)


def test_groups_report_only_shorter_markers(monkeypatch):
    monkeypatch.setenv("PRESS_GROUPS", "3")
    started, real = [], subprocess.Popen

    def popen(*a, **k):
        started.append(real(*a, **k))
        return started[-1]

    monkeypatch.setattr(subprocess, "Popen", popen)
    data, seen = load(next(FINAL.glob("Z80252*.json"))), []
    ratio = ratio_for(data["order"], 4)
    best = nest_marker(data, ratio, "free", seconds=3, report=seen.append)
    lengths = [marker_length(m) for m in seen]
    assert lengths == sorted(set(lengths), reverse=True)
    assert marker_length(best) == lengths[-1]
    assert len(started) == 3 and all(j.poll() is not None for j in started)


def test_goes_on_from_a_marker():
    """The marker given is never lost, and it still fits after the search went on."""
    data = load(next(FINAL.glob("Z80252*.json")))
    ratio, margin = ratio_for(data["order"], 4), {"bottom": 10, "top": 20}
    for mode in ("one_way", "kit_one_way", "free"):
        first = run(nest_marker, data, ratio, mode, margin=margin, seconds=3)
        seen = []
        again = run(
            nest_marker,
            data,
            ratio,
            mode,
            margin=margin,
            seconds=2,
            start=first["placements"],
            report=lambda m, seen=seen: seen.append(m["length"]),
        )
        assert first["ok"] and again["ok"], again["errors"]
        assert again["length"] <= first["length"] + 1e-6 and not again["errors"]
        assert seen[0] <= first["length"] + 1e-6

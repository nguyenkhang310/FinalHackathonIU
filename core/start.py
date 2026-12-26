"""The common starting point: the two fixed-angle solvers of the qualifying round.

Every member starts from this result and has to beat it. A piece with a decided angle is
sent as its own type, already turned, so the 0-degree solver covers all three modes."""

import contextlib
import math
import os
import subprocess
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import shapely as sh

from .check import check_marker, marker_length, pose
from .data import sets_of

ROOT = Path(__file__).resolve().parents[1] / "baseline"
FIRST = (14, 16, 17, 18, 11)  # quick constructions, any length


# g++ on Windows writes nest.exe for "-o nest"; Windows still runs it as "nest".
EXE = ".exe" if os.name == "nt" else ""

def made(path):
    """The file the compiler writes for the program `path`."""
    return path.with_name(path.name + EXE)

def build(force=False):
    """Compile the four C++ programs that are missing or older than their source."""
    jobs = []
    for name in ("one_way", "two_way"):
        for source, out in (("nest.cpp", "nest"), ("lane/nest.cpp", "nest-lane")):
            src, exe = ROOT / name / "engine" / source, ROOT / name / ".cache" / out
            newest = max(f.stat().st_mtime for f in src.parent.glob("*.[hc]pp"))
            if not force and made(exe).exists() and made(exe).stat().st_mtime >= newest:
                continue
            exe.parent.mkdir(exist_ok=True)
            jobs.append((src, exe))

    def compile_one(job):
        src, exe = job
        flags = ["-std=c++17", "-O3", "-ffast-math", str(src), "-o", str(exe)]
        for extra in (["-march=native"], []):
            try:
                if subprocess.run(["c++", *extra, *flags], capture_output=True).returncode == 0:
                    return True
            except OSError:
                return False
        return False

    with ThreadPoolExecutor(max(1, len(jobs))) as pool:
        if not all(pool.map(compile_one, jobs)):
            raise RuntimeError("Biên dịch C++ thất bại. Cần trình biên dịch C++17.")

def solver(name):
    if name == "one_way":
        from baseline.one_way.engine import core, geometry
    else:
        from baseline.two_way.engine import core, geometry
    return core, geometry


@contextlib.contextmanager
def lifted(geometry):
    """The old limits (6 m sheet, 30 types, 40 pieces) do not apply to this exam."""
    real, geometry.require = geometry.require, lambda ok, message: None
    try:
        yield
    finally:
        geometry.require = real


def turn(vertices):
    return [[-x, -y] for x, y in vertices]


def variants(data, sets, mode, angles, locks):
    """Ways to decide the angles: a list of (solver, {set_id: {piece: angle or None}})."""
    pieces = defaultdict(list)
    for p in data["pieces"]:
        pieces[p["size"]].append(p["id"])
    plain = {s: dict.fromkeys(pieces[z], 0) for s, z in sets.items()}
    if mode == "one_way":
        return [("one_way", plain)]
    shape = {(p["id"], p["size"]): p["vertices"] for p in data["pieces"]}
    held = defaultdict(set)
    for p in locks:
        held[p["set_id"]].add(pose(shape[p["piece_id"], p["size"]], p["vertices"]))
    if mode == "kit_one_way":
        out = []
        for flip in (lambda s: 0, lambda s: 180 * (s % 2)):
            kit = {s: next(iter(held[s]), flip(s)) for s in sets}
            plan = {s: dict.fromkeys(pieces[z], kit[s]) for s, z in sets.items()}
            out.append(("one_way", plan))
        return out
    fixed = {s: {i: angles.get(i) for i in pieces[z]} for s, z in sets.items()}
    if any(v is not None for kit in fixed.values() for v in kit.values()) and not locks:
        half = {
            s: {i: 180 * (s % 2) if a is None else a for i, a in kit.items()}
            for s, kit in fixed.items()
        }
        zero = {s: {i: a or 0 for i, a in kit.items()} for s, kit in fixed.items()}
        return [("one_way", half), ("one_way", zero)]
    out = [("two_way", {s: dict.fromkeys(pieces[z]) for s, z in sets.items()})]
    return out if locks else [*out, ("one_way", plain)]


class Job:
    """One variant as a problem of the old solvers: a single kit with every piece."""

    def __init__(self, data, sets, name, plan, locks):
        self.core, self.geometry = solver(name)
        self.name, self.width, self.sets = name, data["W"], sets
        self.owners = defaultdict(list)  # type key -> set_id of every copy
        self.types = {}
        for sid, size in sets.items():
            for p in data["pieces"]:
                if p["size"] == size:
                    angle = plan[sid][p["id"]]
                    key = f"{p['id']}|{size}|{angle}"
                    v = p["vertices"]
                    self.types[key] = (p["id"], size, turn(v) if angle == 180 else v)
                    self.owners[key] += [sid] * p["quantity"]
        self.pins, left = [], {k: Counter(v) for k, v in self.owners.items()}
        self.locked = {k: [] for k in self.owners}
        for p in locks:
            key = f"{p['piece_id']}|{p['size']}|{plan[p['set_id']][p['piece_id']]}"
            self.pins.append(dict(piece_id=key, set_id=1, vertices=p["vertices"]))
            self.locked[key].append(p["set_id"])
            left[key][p["set_id"]] -= 1
        self.free = {k: list(c.elements()) for k, c in left.items()}

    def problem(self, length):
        pieces = [
            dict(id=k, quantity=len(self.owners[k]), vertices=v)
            for k, (_, _, v) in self.types.items()
        ]
        with lifted(self.geometry):
            p = self.geometry.Problem(
                dict(L=length, W=self.width, pieces=pieces, rotation_mode=self.name)
            )
        # The whole marker is one kit here. Never fill the rest of the sheet.
        p.bound = lambda gap: 1
        return p

    def trial(self, mode, length, seconds, step, rounds, cancel):
        """Placements of a complete marker no longer than `length`, or None."""
        try:
            with lifted(self.geometry):
                plan, _ = self.core.trial(
                    self.problem(length),
                    mode,
                    seconds=seconds,
                    gap=0,
                    step=step,
                    pins=self.pins,
                    rounds=rounds,
                    target=1,
                    cancel=cancel,
                )
        except (subprocess.SubprocessError, ValueError, StopIteration, OSError):
            return None
        if not plan:
            return None
        rest = {k: sorted(v) for k, v in self.free.items()}
        locked = {k: list(v) for k, v in self.locked.items()}
        out = []
        for i, p in enumerate(plan):
            key = p["piece_id"]
            sid = (locked if i < len(self.pins) else rest)[key].pop(0)
            name, size, _ = self.types[key]
            out.append((p["vertices"], sid, size, name))
        move = 0 if self.pins else min(x for v, *_ in out for x, _ in v)
        return [
            dict(
                set_id=sid,
                size=size,
                piece_id=name,
                vertices=[[round(x - move, 5), round(y, 5)] for x, y in v],
            )
            for v, sid, size, name in out
        ]


def nest_marker(
    data,
    ratio,
    mode,
    angles=None,
    max_length=None,
    locks=(),
    seconds=30,
    report=None,
    cancel=None,
):
    build()
    end = time.monotonic() + seconds
    sets = sets_of(ratio)
    kit = dict.fromkeys((p["size"] for p in data["pieces"]), 0.0)
    for p in data["pieces"]:
        kit[p["size"]] += sh.Polygon(p["vertices"]).area * p["quantity"]
    ideal = sum(kit[s] for s in sets.values()) / data["W"]
    best = None

    def keep(items, job):
        nonlocal best
        if not items or check_marker(data, items, mode, angles)[0]:
            return False
        length = marker_length(items)
        if best is None or length < best[0]:
            best = length, items, job
            if report:
                report(items)
            return True
        return False

    longest = math.ceil(ideal * 1.6) + 800
    if max_length:
        longest = min(longest, math.floor(max_length))
    jobs = [
        Job(data, sets, name, plan, locks)
        for name, plan in variants(data, sets, mode, angles or {}, locks)
    ]
    each = max(0.5, min(3.0, 0.4 * seconds / (len(FIRST) * len(jobs))))
    for way in FIRST:
        for job in jobs:
            left = end - time.monotonic()
            if left > 0.6 and not (cancel and cancel()):
                keep(
                    job.trial(way, longest, min(each, left - 0.4), 3.0, 6, cancel), job
                )
    seed = 1
    while best and not (cancel and cancel()):
        left = end - time.monotonic()
        if left < 1.5:
            break
        length, _, job = best
        target = int(length - max(4, (0.012 if seed < 3 else 0.006) * length))
        items = job.trial(job.core.LANE, target, min(left - 0.4, 9), 4.0, seed, cancel)
        seed = 1 if keep(items, job) else seed + 1
    return best and best[1]

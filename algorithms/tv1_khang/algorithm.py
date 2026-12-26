"""TV1: shorten the strip, let pieces overlap for a moment, pull them apart, then finish exactly.

squeeze.cpp searches with exact no-fit outlines on several threads. polish.py slides all
pieces together with a linear program on the original outlines. Nothing leaves this module
without passing core.check."""

import contextlib
import fcntl
import itertools
import os
import queue
import subprocess
import threading
import time
from collections import defaultdict
from pathlib import Path

import numpy as np

from core.check import check_marker, marker_length, pose
from core.data import sets_of

from .polish import Contacts, polish

HERE = Path(__file__).resolve().parent
BIN = HERE / ".cache"
TOLERANCE = 0.3  # mm the search outlines may stand out; the exact finish wins it back
SEEDS = itertools.count(1)


def build():
    """Compile the two programs when they are missing or older than their source."""
    BIN.mkdir(exist_ok=True)
    newest = max(f.stat().st_mtime for f in HERE.glob("*.[hc]pp"))
    with (BIN / "lock").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        for name, fast in (("squeeze", ["-ffast-math", "-pthread"]), ("contacts", [])):
            exe = BIN / name
            if exe.exists() and exe.stat().st_mtime >= newest:
                continue
            fresh = BIN / f"{name}.new"
            line = [
                "-std=c++17",
                "-O3",
                *fast,
                str(HERE / f"{name}.cpp"),
                "-o",
                str(fresh),
            ]
            if subprocess.run(
                ["c++", "-march=native", *line], capture_output=True
            ).returncode:
                subprocess.run(["c++", *line], check=True)
            fresh.replace(exe)


class Job:
    """One marker as copies of outlines, and the way back to placements."""

    def __init__(self, data, ratio, mode, angles, locks):
        self.data, self.mode, self.angles = data, mode, angles
        sets = sets_of(ratio)
        shape = {(p["id"], p["size"]): p["vertices"] for p in data["pieces"]}
        held = defaultdict(list)
        for p in locks:
            angle = pose(shape[p["piece_id"], p["size"]], p["vertices"])
            held[p["piece_id"], p["size"], angle].append(p)
        # A kit of the "one direction per kit" mode turns as a whole: every second one,
        # unless a locked piece already decides it.
        kit = {s: 180 * (s % 2 == 0) if mode == "kit_one_way" else 0 for s in sets}
        if mode == "kit_one_way":
            for (_, _, angle), items in held.items():
                for p in items:
                    kit[p["set_id"]] = angle
        self.groups = []  # outline, may it turn, start angle, set ids, locked placements
        for p in data["pieces"]:
            name, size = p["id"], p["size"]
            mine = [s for s, z in sets.items() if z == size]
            if not mine:
                continue
            if mode == "free":
                choice = angles.get(name)
                split = [(choice is None, choice or 0, mine)]
            else:
                split = [(False, a, [s for s in mine if kit[s] == a]) for a in (0, 180)]
            for turns, angle, owners in split:
                if owners:
                    pins = [
                        (a, q)
                        for a in (0, 180)
                        for q in held[name, size, a]
                        if turns or a == angle
                    ]
                    copies = [s for s in owners for _ in range(p["quantity"])]
                    self.groups.append((p, turns, angle, copies, pins))
        self.outlines = [g[0]["vertices"] for g in self.groups]
        box = [(np.min(v, 0), np.max(v, 0)) for v in map(np.array, self.outlines)]
        centre = [(a + b) / 2 for a, b in box]
        half = [(b - a) / 2 for a, b in box]
        self.types, rows = [], []
        for t, (p, _, angle, copies, pins) in enumerate(self.groups):
            for a, q in pins:
                x, y = np.array(q["vertices"][0]) - (-1 if a else 1) * (
                    np.array(p["vertices"][0]) - centre[t]
                )
                rows.append((a, float(x), float(y), 1))
            rows += [(angle, 0.0, 0.0, 0)] * (len(copies) - len(pins))
            self.types += [t] * len(copies)
        self.start = rows
        self.fixed = np.array([r[3] for r in rows], bool)
        self.centre = np.array([centre[t] for t in self.types])
        self.half = np.array([half[t] for t in self.types])

    def text(self, seconds, seed, threads):
        rows = [
            f"{self.data['W']!r} {seconds:.3f} {seed} {threads} {TOLERANCE}",
            str(len(self.groups)),
        ]
        for v, (_, turns, _, copies, _) in zip(self.outlines, self.groups, strict=True):
            points = " ".join(f"{x!r} {y!r}" for x, y in v)
            rows.append(f"{len(copies)} {int(turns)} {len(v)} {points}")
        rows.append("-1")
        rows += [f"{int(a == 180)} {x!r} {y!r} {f}" for a, x, y, f in self.start]
        return "\n".join(rows) + "\n"

    def placements(self, turned, pos):
        """Placements in the format of the exam. Copies go to kits from left to right."""
        out, at = [], 0
        for p, _, _, copies, pins in self.groups:
            span = range(at, at + len(copies))
            at += len(copies)
            left = list(copies)
            for _, q in pins:
                left.remove(q["set_id"])
                out.append(dict(q))
            free = sorted(
                (k for k in span if not self.fixed[k]), key=lambda k: pos[k][0]
            )
            for k, sid in zip(free, left, strict=True):
                sign = -1 if turned[k] else 1
                tx, ty = (pos[k] - sign * self.centre[k]).tolist()
                spots = [
                    [round(tx + sign * x, 6), round(ty + sign * y, 6)]
                    for x, y in p["vertices"]
                ]
                out.append(
                    dict(set_id=sid, size=p["size"], piece_id=p["id"], vertices=spots)
                )
        return out

    def valid(self, items):
        return not check_marker(self.data, items, self.mode, self.angles)[0]


def layouts(stream, count, out):
    """Reader thread: put every complete layout of squeeze into the queue."""
    try:
        for line in stream:
            if line.startswith("L "):
                rows = [stream.readline().split() for _ in range(count)]
                if all(len(r) == 3 for r in rows):
                    out.put((float(line[2:]), np.array(rows, float)))
    except ValueError:
        pass
    out.put(None)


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
    begin = time.monotonic()
    end = begin + 0.96 * seconds  # a busy machine finishes its last step late
    build()
    job = Job(data, ratio, mode, angles or {}, locks)
    if not job.types:
        return None
    finish = min(3.0, 0.12 * seconds)  # kept for the exact finish
    budget = max(0.3, end - time.monotonic() - finish - 0.1)
    threads = int(os.environ.get("NEST_THREADS") or os.cpu_count() or 1)
    best = None

    def keep(items):
        nonlocal best
        length = marker_length(items)
        if (best is None or length < best[0]) and job.valid(items):
            best = length, items
            if report:
                report(items)

    proc = subprocess.Popen(
        [str(BIN / "squeeze")], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True
    )
    contacts = Contacts(BIN / "contacts", job.outlines)
    found = queue.Queue()
    reader = threading.Thread(
        target=layouts, args=(proc.stdout, len(job.types), found), daemon=True
    )
    try:
        reader.start()
        with contextlib.suppress(BrokenPipeError):  # it died: no layouts will come
            proc.stdin.write(job.text(budget, next(SEEDS), threads))
            proc.stdin.close()
        last, done, shown = None, False, 0.0
        while not done:
            if (cancel and cancel()) or time.monotonic() > end - 0.5 * finish:
                proc.kill()
                break
            try:
                got = found.get(timeout=0.1)
            except queue.Empty:
                got = ()
            while got:  # only the newest one matters
                last = got
                try:
                    got = found.get_nowait()
                except queue.Empty:
                    break
            done = got is None
            if last and report and time.monotonic() - shown > 1:
                keep(job.placements(last[1][:, 0] > 0, last[1][:, 1:]))
                shown = time.monotonic()
        if last:
            turned, pos = last[1][:, 0] > 0, last[1][:, 1:]
            keep(job.placements(turned, pos))
            try:
                exact = polish(
                    contacts,
                    job.types,
                    turned,
                    pos,
                    job.half,
                    data["W"],
                    job.fixed,
                    end - 0.2,
                )
            except (
                OSError,
                ValueError,
            ):  # contacts gave up on an outline it cannot split
                exact = None
            if exact:
                keep(job.placements(turned, exact[0]))
    finally:
        proc.kill()
        proc.wait()
        contacts.close()
    return best and best[1]

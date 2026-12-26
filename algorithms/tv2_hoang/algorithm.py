"""TV2: overlap, then separate. press.cpp does the work, this file calls it.

Quy ước tham số: algorithms/README.md. Cách làm và số đo: README.md cùng thư mục."""

import multiprocessing
import os
import queue
import subprocess
import threading
import time
from collections import defaultdict
from pathlib import Path

from core.check import marker_length, pose
from core.data import sets_of

HERE = Path(__file__).resolve().parent
EXE = HERE.parents[1] / ".cache/tv2_hoang/press"
CORES = os.cpu_count() or 1
THREADS = int(os.environ.get("PRESS_THREADS") or max(1, CORES // 4))


def groups():
    """Independent searches for one marker. The shortest marker of all is kept."""
    if os.environ.get("PRESS_GROUPS"):
        return max(1, int(os.environ["PRESS_GROUPS"]))
    # A worker process, as in core.bench, shares the machine with other markers.
    return 1 if multiprocessing.parent_process() else max(1, CORES // THREADS)


def build():
    src = HERE / "press.cpp"
    if EXE.exists() and EXE.stat().st_mtime >= src.stat().st_mtime:
        return
    EXE.parent.mkdir(parents=True, exist_ok=True)
    # Two processes may build at the same time: each writes its own file, then renames.
    fresh = EXE.with_name(f"press-{os.getpid()}")
    line = ["c++", "-std=c++17", "-O3", "-ffp-contract=off"]
    line += ["-fno-math-errno", "-fno-trapping-math", "-pthread", str(src)]
    line += ["-o", str(fresh)]
    if subprocess.run([*line, "-march=native"], capture_output=True).returncode:
        subprocess.run(line, check=True)
    fresh.replace(EXE)


def outline(vertices):
    return f"{len(vertices)} " + " ".join(f"{x!r} {y!r}" for x, y in vertices)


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
    start=None,
):
    """`start`: a valid marker of the same kits to go on from, instead of a new one."""
    build()  # the first time takes 12 s, more than a short search has
    end = time.monotonic() + seconds
    angles, sets = angles or {}, sets_of(ratio)
    shapes = {(p["id"], p["size"]): p["vertices"] for p in data["pieces"]}
    index = {key: i for i, key in enumerate(shapes)}
    held, kit = defaultdict(list), {}
    for p in locks:
        key = p["piece_id"], p["size"]
        held[p["set_id"], key].append(p)
        kit[p["set_id"]] = pose(shapes[key], p["vertices"])
    # like: pieces with the same entry may trade places between the kits
    items, rows, like, given = [], [], [], defaultdict(list)
    for p in start or () if not locks else ():
        given[p["set_id"], (p["piece_id"], p["size"])].append(p)

    def spot(key, p):
        """Is a placed piece turned, and how far was it moved?"""
        turned = pose(shapes[key], p["vertices"]) == 180
        (x, y), (u, v) = p["vertices"][0], shapes[key][0]
        return turned, *((x + u, y + v) if turned else (x - u, y - v))

    for sid, size in sets.items():
        for p in data["pieces"]:
            if p["size"] != size:
                continue
            key = p["id"], size
            for _ in range(p["quantity"]):
                if held[sid, key]:
                    lock = held[sid, key].pop()
                    turned, x, y = spot(key, lock)
                    items.append((sid, key, lock))
                    like.append(None)
                    rows.append(f"{index[key]} {turned:d} 1 0 {x!r} {y!r}")
                    continue
                angle, both = 0, False
                if mode == "kit_one_way":  # half of the kits stand the other way
                    angle = kit.get(sid, 180 * (sid % 2))
                elif mode == "free":
                    angle = angles.get(p["id"])
                    both = angle is None
                turned, x, y = angle == 180, 0, 0
                if given:
                    turned, x, y = spot(key, given[sid, key].pop())
                items.append((sid, key, None))
                like.append((key, angle, both))
                rows.append(f"{index[key]} {turned:d} 0 {both:d} {x!r} {y!r}")
    left = end - time.monotonic() - 0.25
    best, shortest, alike = None, float("inf"), defaultdict(list)
    for k, (_, _, lock) in enumerate(items):
        if not lock:
            alike[like[k]].append(k)

    def placed(line):
        v, spots = list(map(float, line.split())), []
        for k, (_, key, _) in enumerate(items):
            rot, x, y = v[3 * k : 3 * k + 3]
            s = -1 if rot else 1
            spots.append(
                [[round(s * a + x, 5), round(s * b + y, 5)] for a, b in shapes[key]]
            )
        out = [lock for *_, lock in items]
        # Equal pieces go to the kits from left to right, so a kit stays together.
        for ks in alike.values():
            for k, at in zip(ks, sorted(ks, key=lambda k: min(spots[k])), strict=True):
                sid, (name, size), _ = items[k]
                out[k] = dict(set_id=sid, size=size, piece_id=name, vertices=spots[at])
        return out

    jobs, lines = [], queue.Queue()

    def listen(job):
        for line in job.stdout:
            lines.put(line)
        lines.put(None)

    body = "\n".join([*map(outline, shapes.values()), *rows, ""])
    try:
        for k in range(groups()):
            job = subprocess.Popen(
                [str(EXE)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True
            )
            jobs.append(job)
            threading.Thread(target=listen, args=(job,), daemon=True).start()
            head = f"{data['W']!r} {max_length or 0} {left} {THREADS} {1 + 1000 * k}"
            job.stdin.write(f"{head} {bool(given):d} {len(shapes)} {len(rows)}\n{body}")
            job.stdin.close()
        running = len(jobs)
        while running and time.monotonic() < end and not (cancel and cancel()):
            try:
                line = lines.get(timeout=0.1)
            except queue.Empty:
                continue
            if line is None:
                running -= 1
                continue
            found = placed(line)
            length = marker_length(found)
            if length < shortest:
                best, shortest = found, length
                if report:
                    report(best)
    finally:
        for job in jobs:
            job.kill()
        for job in jobs:
            job.wait()
    return best

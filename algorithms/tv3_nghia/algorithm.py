"""TV3: race two C++ programs on one marker and keep the shortest valid result.

`place` puts pieces down one by one and answers in under a second. `nest` makes a layout
shorter step by step: it presses all pieces into a cloth that is a little too short, then
takes some of them out where they still overlap and puts them back in another way. Both
read the whole problem from stdin:

    W limit seconds seed style
    K, then K times:  count turn m x1 y1 ... xm ym
    P, then P times:  type half x y                         the locked pieces
    B, then B times:  N, then N times:  type half x y       starting layouts

`turn` = 1 lets every copy choose 0 or 180 degrees. A type that must lie at 180 is sent
already turned, so the programs never hear about the three modes. Each shorter layout
comes back at once as `M length N` and N lines `type half x y`, locks first. `S` in place
of `M` is a spare: a whole layout of another structure, longer than the best one, which is
never reported but gives `nest` one more place to start from. `E` means done. Nothing is
trusted: core.check judges every layout here before it is used."""

import functools
import multiprocessing
import os
import queue
import subprocess
import sys
import tempfile
import threading
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import shapely as sh

from core import start as reference
from core.check import TOL, check_marker, marker_length, overlaps, pose
from core.data import sets_of

try:
    import fcntl
except ImportError:  # Windows: two processes may both compile, which is only slower
    fcntl = None

HERE = Path(__file__).resolve().parent
CACHE = HERE.parents[1] / ".cache/tv3"
SOURCES = {"place": HERE / "place.cpp", "nest": HERE / "engine/nest.cpp"}
FLAGS = ("-std=c++17", "-O3", "-ffast-math", "-Wall", "-Wextra")
if os.name == "nt":  # MinGW hides M_PI under strict -std=c++17
    FLAGS += ("-D_USE_MATH_DEFINES",)

MARGIN = 0.3  # seconds kept back, so that the answer is never late
TICK = 0.05  # longest wait before looking at the clock and at cancel() again
PLACE_SHARE = 0.15  # `place` opens for this share of the time ...
PLACE_MOST = 2.0  # ... but no more than this many seconds
RESTARTS = (0.4, 0.7)  # when the worst worker starts again from the best layout
RESTART_GAP = 0.003  # unless it is within this share of the best length
WAY_GAP = 0.02  # a choice of kits this much longer than the best one is dropped
STARTS = 6  # spare layouts kept for `nest`, besides the best one
GIVE_UP = 0.45  # no layout by this share of the time: core.start takes over
STRIKES = 2  # failures in a row before a program is left out
INVALID = 3  # rejected layouts in a row before a process is stopped
QUICK = 0.5  # a process that ends this fast without a layout has failed


# Compiling


def newest(source):
    """Time of the last change to a program or to any header next to it."""
    files = [source, *HERE.rglob("*.hpp")]
    return max(f.stat().st_mtime for f in files)


def dated(path):
    """Time of the last change, before any other for a file that is not there. Sources
    from an archive can be dated 0."""
    try:
        return path.stat().st_mtime
    except FileNotFoundError:
        return -1


def settled(name):
    """The program, or the log of its failed compilation, is as new as the source."""
    made = max(dated(reference.made(CACHE / name)), dated(CACHE / f"{name}.log"))
    return made >= newest(SOURCES[name])


def sources():
    return [name for name, source in SOURCES.items() if source.exists()]


def programs():
    """{name: program} that can run now. Compiles nothing."""
    return {
        name: reference.made(CACHE / name)
        for name in sources()
        if dated(reference.made(CACHE / name)) >= newest(SOURCES[name])
    }


def compile_one(name):
    program, log = reference.made(CACHE / name), CACHE / f"{name}.log"
    # Dated by its start, because the source may change while the compiler runs. The
    # source can also come from a machine whose clock is ahead.
    stamp = max(time.time(), newest(SOURCES[name]))
    with tempfile.TemporaryDirectory(dir=CACHE) as box:
        made = Path(box) / name
        for extra in (["-march=native"], []):
            line = ["c++", *FLAGS, *extra, str(SOURCES[name]), "-o", str(made)]
            try:
                done = subprocess.run(line, capture_output=True, text=True)
            except OSError as e:  # no compiler: look for one again next time
                print(f"tv3_nghia: không chạy được c++: {e}", file=sys.stderr)
                return
            if done.returncode == 0:
                made = reference.made(made)  # nest.exe on Windows
                os.utime(made, (stamp, stamp))
                made.replace(program)  # other processes see the old file or the new one
                log.unlink(missing_ok=True)
                return
    program.unlink(missing_ok=True)
    log.write_text(done.stderr, encoding="utf-8")
    os.utime(log, (stamp, stamp))
    print(f"tv3_nghia: không biên dịch được {name}, xem {log}", file=sys.stderr)


def build(force=False):
    """Compile what is missing or out of date, and wait for it. Returns programs().
    Call it when a server starts, or before a benchmark, like core.start.build."""
    if force or not all(map(settled, sources())):
        CACHE.mkdir(parents=True, exist_ok=True)
        with (CACHE / "lock").open("w") as lock:
            if fcntl:
                fcntl.flock(lock, fcntl.LOCK_EX)
            # Another process may have done the work while this one waited.
            todo = [name for name in sources() if force or not settled(name)]
            with ThreadPoolExecutor(len(SOURCES)) as pool:
                list(pool.map(compile_one, todo))
    return programs()


def build_behind():
    """A thread that compiles what is missing, None when nothing is. A marker does not
    wait for it. It goes on after the marker is returned, because the next one needs
    the programs as well."""
    if all(map(settled, sources())):
        return None
    thread = threading.Thread(target=build, name="tv3-build")
    thread.start()
    return thread


def start_is_built():
    """core.start compiles its own programs first, which can take minutes."""
    for name in ("one_way", "two_way"):
        for source, out in (("nest.cpp", "nest"), ("lane/nest.cpp", "nest-lane")):
            folder = (reference.ROOT / name / "engine" / source).parent
            last = max(map(dated, folder.glob("*.[hc]pp")))
            if dated(reference.made(reference.ROOT / name / ".cache" / out)) < last:
                return False
    return True


# The problem


class Way:
    """One decision about the angles, as the problem that both programs read.

    `angle(set_id, piece_id)` is 0, 180, or None when every copy may choose. Copies of
    one type are interchangeable, so the kits are only named once a layout is there."""

    def __init__(self, data, sets, locks, angle):
        self.width, self.locks = data["W"], locks
        self.best, self.spares = None, []  # (length, poses), the spares shortest first
        self.types, self.owners, index, shape = [], [], {}, {}
        for sid, size in sets.items():
            for p in data["pieces"]:
                if p["size"] != size:
                    continue
                key = p["id"], size, angle(sid, p["id"])
                if key not in index:
                    index[key] = len(self.types)
                    v = np.array(p["vertices"], float)
                    shape[key] = -v if key[2] == 180 else v
                    self.types.append((p["id"], size, shape[key], key[2] is None))
                    self.owners.append([])
                self.owners[index[key]] += [sid] * p["quantity"]
        self.count = Counter({t: len(o) for t, o in enumerate(self.owners)})
        self.free = [list(o) for o in self.owners]
        self.pins = []
        for p in locks:
            key = p["piece_id"], p["size"], angle(p["set_id"], p["piece_id"])
            turned = pose(shape[key], p["vertices"])
            if turned is None or (turned and key[2] is not None):
                raise ValueError("Mảnh khóa sai hình hoặc sai góc.")
            move = np.array(p["vertices"], float) - (-1 if turned else 1) * shape[key]
            x, y = (move.max(0) + move.min(0)) / 2
            self.pins.append((index[key], int(turned == 180), float(x), float(y)))
            self.free[index[key]].remove(p["set_id"])

    def bound(self):
        """No layout is shorter than this: the area, the longest piece, the locks."""
        area = sum(
            sh.Polygon(v).area * self.count[t]
            for t, (_, _, v, _) in enumerate(self.types)
        )
        longest = max(np.ptp(v[:, 0]) for _, _, v, _ in self.types)
        reach = marker_length(self.locks) if self.locks else 0
        return max(area / self.width, float(longest), reach)

    def text(self, limit, seconds, seed, style, layouts=()):
        """What a program reads on stdin."""
        row = lambda *values: " ".join(map(str, values))
        lines = [
            row(self.width, limit or 0, seconds, seed, style),
            row(len(self.types)),
        ]
        for t, (_, _, v, turn) in enumerate(self.types):
            lines.append(row(self.count[t], int(turn), len(v), *v.ravel().tolist()))
        lines += [row(len(self.pins)), *(row(*p) for p in self.pins)]
        lines.append(row(len(layouts)))
        for poses in layouts:
            lines += [row(len(poses)), *(row(*p) for p in poses)]
        return "\n".join(lines) + "\n"

    def read(self, items):
        """The poses of `items`, a marker of the same kits, locks first. Pieces that are
        missing, turned against the rules or in the way of another one go behind all
        others, so that a marker changed by hand is a start too. None when most of it is
        of no use."""
        rest, left = list(items), self.count - Counter(t for t, *_ in self.pins)
        name = lambda p: (p["set_id"], p["size"], p["piece_id"])
        for lock in self.locks:  # a kit may have more copies: the nearest one is meant
            v = np.array(lock["vertices"], float)
            far = {
                i: np.abs(np.array(p["vertices"], float) - v).max()
                for i, p in enumerate(rest)
                if name(p) == name(lock)
            }
            if far:
                rest.pop(min(far, key=far.get))
        index = defaultdict(list)
        for t, (name, size, v, turn) in enumerate(self.types):
            index[name, size].append((t, v, turn))
        poses = list(self.pins)
        for p in rest:
            for t, v, turn in index[p["piece_id"], p["size"]]:
                angle = pose(v, p["vertices"])
                if left[t] and (angle == 0 or (angle == 180 and turn)):
                    move = np.array(p["vertices"], float) - (-1 if angle else 1) * v
                    x, y = (move.max(0) + move.min(0)) / 2
                    poses.append((t, int(angle == 180), float(x), float(y)))
                    left[t] -= 1
                    break
        poses = self.untangle(poses)
        if 2 * len(poses) < self.count.total():
            return None
        return poses + self.behind(poses)

    def outline(self, pose):
        t, half, x, y = pose
        return (-1 if half else 1) * self.types[t][2] + (x, y)

    def untangle(self, poses):
        """`poses` without the free pieces that leave the cloth or lie on another one."""
        held, placed = len(self.pins), [self.outline(p) for p in poses]
        out = {
            i
            for i, v in enumerate(placed[held:], held)
            if v[:, 1].min() < -TOL
            or v[:, 1].max() > self.width + TOL
            or (held and v[:, 0].min() < -TOL)
        }
        shapes = [sh.Polygon(v) for v in placed]
        pairs = overlaps(shapes)
        while True:  # the piece with the most trouble first, the smaller one of a pair
            trouble = Counter(
                i for p in pairs if not out.intersection(p) for i in p if i >= held
            )
            if not trouble:
                return [p for i, p in enumerate(poses) if i not in out]
            out.add(max(trouble, key=lambda i: (trouble[i], -shapes[i].area)))

    def behind(self, poses):
        """The pieces that `poses` lacks, in columns behind it."""
        lacks = self.count - Counter(t for t, *_ in poses)
        size = lambda t: np.ptp(self.types[t][2], axis=0)
        x = max((self.outline(p)[:, 0].max() for p in poses), default=0.0)
        y, wide, out = np.inf, 0.0, []
        for t in sorted(lacks.elements(), key=lambda t: -size(t)[0]):
            low, (w, h) = self.types[t][2].min(0), size(t)
            if y + h > self.width:
                x, y, wide = x + wide, 0.0, w + TOL
            out.append((t, 0, float(x - low[0]), float(y - low[1])))
            y += h + TOL
        return out

    def layout(self, poses):
        """(placements, poses) moved to x = 0, or None when pieces are missing."""
        held = len(self.pins)
        if Counter(t for t, *_ in poses) != self.count:
            return None
        if [p[0] for p in poses[:held]] != [p[0] for p in self.pins]:
            return None
        poses = [*self.pins, *poses[held:]]
        placed = [
            (-1 if half else 1) * self.types[t][2] + (x, y) for t, half, x, y in poses
        ]
        move = 0 if held else float(min(v[:, 0].min() for v in placed))
        kits = [iter(s) for s in self.free]
        items = [
            {k: p[k] for k in ("set_id", "size", "piece_id", "vertices")}
            for p in self.locks
        ]
        for (t, *_), v in zip(poses[held:], placed[held:], strict=True):
            name, size, *_ = self.types[t]
            v = np.round(v - (move, 0), 5) + 0.0  # + 0.0 turns -0.0 into 0.0
            items.append(
                dict(
                    set_id=next(kits[t]), size=size, piece_id=name, vertices=v.tolist()
                )
            )
        return items, [(t, half, x - move, y) for t, half, x, y in poses]

    def wants(self, length, poses):
        """A spare layout is worth a check: short enough, and not here already."""
        if len(self.spares) >= STARTS and length >= self.spares[-1][0]:
            return False
        return all(not alike(poses, p) for _, p in self.spares)

    def add(self, length, poses):
        self.spares.append((length, poses))
        self.spares.sort(key=lambda s: s[0])
        del self.spares[STARTS:]


def alike(a, b):
    """The same pieces in the same places to 1 mm, whichever copy is where."""
    a, b = (
        sorted((t, half, round(x), round(y)) for t, half, x, y in p) for p in (a, b)
    )
    return a == b


def height(piece):
    ys = [y for _, y in piece["vertices"]]
    return max(ys) - min(ys)


def kit_choices(sets, held):
    """Sets of kits that lie at 180 degrees: half of every size, then none at all.

    `held` has the angle of each kit with a locked piece. Without locks, rounding every
    half up is the marker of rounding down seen from its other end, so it is left out."""
    kits = defaultdict(list)
    for sid, size in sets.items():
        kits[size].append(sid)
    fixed = {s for s, angle in held.items() if angle == 180}
    out, odd = [], lambda i: i % 2
    for extra in (odd, lambda i: 0, lambda i: 1) if held else (odd, lambda i: 0):
        turned, seen = set(fixed), 0
        for ids in kits.values():
            want = (len(ids) + extra(seen)) // 2 - len(fixed.intersection(ids))
            turned.update([s for s in ids if s not in held][: max(0, want)])
            seen += len(ids) % 2
        out.append(turned)
    out.append(fixed)
    return [t for i, t in enumerate(out) if t not in out[:i]]


def make_ways(data, sets, mode, angles, locks, start=()):
    """The problems worth trying, the most promising first. ValueError or KeyError when
    the locked pieces fit none of them. The kits of `start`, an earlier marker, keep
    their direction."""
    if mode == "one_way":
        return [Way(data, sets, locks, lambda sid, name: 0)]
    if mode == "free":
        return [Way(data, sets, locks, lambda sid, name: angles.get(name))]
    shape = {(p["id"], p["size"]): p["vertices"] for p in data["pieces"]}
    held = {}
    for p in locks:
        angle = pose(shape[p["piece_id"], p["size"]], p["vertices"])
        if held.setdefault(p["set_id"], angle) != angle:
            raise ValueError("Một bộ có mảnh khóa ngược chiều nhau.")
    choices = kit_choices(sets, held)
    if start:
        votes = defaultdict(int)  # a piece turned by hand does not turn its kit
        for p in start:
            v = shape.get((p["piece_id"], p["size"]))
            votes[p["set_id"]] += {0: -1, 180: 1}.get(v and pose(v, p["vertices"]), 0)
        choices = [{s for s in sets if held.get(s, 180 * (votes[s] > 0)) == 180}]
    return [
        Way(data, sets, locks, lambda sid, name, turned=turned: 180 * (sid in turned))
        for turned in choices
    ]


# The race


@functools.cache
def guard():
    """Prefix that makes Linux kill a program when this process is killed outright.
    Every other way out goes through Run.stop."""
    prefix = ["setpriv", "--pdeathsig", "KILL"]
    try:
        works = subprocess.run([*prefix, "true"], capture_output=True).returncode == 0
    except OSError:
        works = False
    return prefix if works else []


class Run:
    """One C++ process. A thread turns its output into (run, word, length, poses), where
    the word is M or S, and (run, "E", finished properly, None) at the end."""

    def __init__(self, name, program, way, text, inbox, length=float("inf")):
        """`length` belongs to the shortest layout in `text`."""
        self.name, self.way, self.began = name, way, time.monotonic()
        self.length = length
        self.invalid, self.useful, self.poses = 0, False, None
        # A file cannot block the way a pipe does when the program is slow to read.
        with tempfile.TemporaryFile("w+") as f:
            f.write(text)
            f.seek(0)
            self.process = subprocess.Popen(
                [*guard(), str(program)],
                stdin=f,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                text=True,
                errors="replace",
            )
        self.thread = threading.Thread(target=self.listen, args=(inbox,), daemon=True)
        self.thread.start()

    def listen(self, inbox):
        words = (w for line in self.process.stdout for w in line.split())
        pieces, finished = self.way.count.total(), False
        try:
            for word in words:
                if word == "E":
                    finished = True
                    break
                length, n = float(next(words)), int(next(words))
                if word not in ("M", "S") or n != pieces or not length > 0:
                    break
                poses = [
                    (
                        int(next(words)),
                        int(next(words)) % 2,
                        *map(float, (next(words), next(words))),
                    )
                    for _ in range(n)
                ]
                if word == "M":
                    self.poses = poses
                inbox.put((self, word, length, poses))
        except (ValueError, StopIteration, OSError):
            pass  # rubbish, or killed in the middle of a layout
        inbox.put((self, "E", finished, None))

    def stop(self):
        self.process.kill()
        self.process.wait()
        self.thread.join()
        self.process.stdout.close()


class Race:
    """At most `workers` processes at any moment, all on the same marker."""

    def __init__(self, compiler, ways, workers, limit, begin, seconds, judge, seed=0):
        self.compiler, self.tools = compiler, programs()
        self.goal = ways[0].bound() + 2 * TOL  # `nest` stops within TOL of the bound
        self.ways, self.workers, self.limit = ways, workers, limit
        self.judge, self.inbox, self.runs = judge, queue.Queue(), {}
        self.strikes, self.opened = Counter(), set()
        self.first, self.seed = seed, 1000 * seed
        self.end = begin + seconds - MARGIN
        self.opening = min(PLACE_MOST, PLACE_SHARE * seconds)
        self.restarts = [begin + share * seconds for share in RESTARTS]

    def leader(self):
        """The way with the shortest layout, None before the first one."""
        found = [w for w in self.ways if w.best]
        return min(found, key=lambda w: w.best[0]) if found else None

    def choose_way(self, worker):
        way = self.ways[(worker + self.first) % len(self.ways)]
        best = self.leader()
        if best and way.best and way.best[0] > best.best[0] * (1 + WAY_GAP):
            return best
        return way

    def launch(self, worker, name, way, starts=()):
        """Start a program from `starts`, or else from the best layout of its way."""
        left = self.end - time.monotonic()
        if name == "place" and "nest" in self.tools:
            left = min(left, 2 * self.opening)
        self.seed += 1
        starts = starts or [way.best] * bool(way.best)
        # A layout longer than the table is still a good start for `nest`.
        limit = 0 if name == "place" else self.limit
        layouts = [poses for _, poses in starts]
        length = min((n for n, _ in starts), default=float("inf"))
        text = way.text(limit, round(left, 3), self.seed, worker, layouts)
        try:
            self.runs[worker] = Run(
                name, self.tools[name], way, text, self.inbox, length
            )
        except OSError:
            self.strike(name)

    def strike(self, name):
        self.strikes[name] += 1
        if self.strikes[name] >= STRIKES:
            self.tools.pop(name, None)

    def done(self):
        """The shortest layout can not get any shorter."""
        best = self.leader()
        return bool(best) and best.best[0] <= self.goal

    def arrive(self):
        """Take in the programs that the compiler has finished."""
        if self.compiler:
            if not self.compiler.is_alive():  # asked first, or the last one is missed
                self.compiler = None
            fit = lambda name: self.strikes[name] < STRIKES
            self.tools = {n: p for n, p in programs().items() if fit(n)}

    def refill(self):
        """Give every idle worker something to do: `place` once, then `nest`."""
        for worker in range(self.workers):
            if worker in self.runs or not self.tools:
                continue
            name = "nest" if "nest" in self.tools else "place"
            if "place" in self.tools and worker not in self.opened:
                name = "place"
                self.opened.add(worker)
            way = self.choose_way(worker)
            starts = self.starts(worker, way) if name == "nest" else ()
            self.launch(worker, name, way, starts)

    def close(self, worker):
        self.runs.pop(worker).stop()

    def close_openings(self, now):
        """`nest` takes over once `place` had its time and there is a layout. Every
        worker goes on from its own one, so that they do not all search in one place."""
        if "nest" not in self.tools:
            return
        for worker, run in list(self.runs.items()):
            had = now - run.began
            late = had > 2 * self.opening
            if run.name == "place" and had > self.opening and (late or run.way.best):
                self.close(worker)
                way = self.choose_way(worker)
                own = way is run.way and run.poses and self.judge(way, run.poses)
                self.launch(worker, "nest", way, self.starts(worker, way, own))
                return  # one at a time, so that cancel() is asked in between

    def starts(self, worker, way, own=None):
        """What `nest` gets after `place`: its own layout, or the best one, then spares.
        The first worker of a way gets them all. The others split them, because `nest`
        may prefer the shortest start and they would all go on from the same one."""
        first = own or way.best
        if not first:
            return []
        peers = [w for w in range(self.workers) if self.choose_way(w) is way]
        rank = peers.index(worker)
        spares = [
            s
            for s in way.spares
            if not alike(s[1], first[1]) and not alike(s[1], way.best[1])
        ]
        return [first, *(spares[rank - 1 :: len(peers) - 1] if rank else spares)]

    def restart_worst(self, now):
        if not self.restarts or now < self.restarts[0]:
            return
        self.restarts.pop(0)
        best = self.leader()
        if self.workers < 2 or not best or "nest" not in self.tools or not self.runs:
            return
        worst = max(self.runs, key=lambda i: self.runs[i].length)
        if self.runs[worst].length > best.best[0] * (1 + RESTART_GAP):
            self.close(worst)
            self.launch(worst, "nest", best)

    def read(self, wait, cancel=lambda: False, spares=True):
        """Judge what has come in, the shortest first: it makes the others pointless."""
        try:
            batch = [self.inbox.get(timeout=max(0.001, wait))]
        except queue.Empty:
            return
        batch += [self.inbox.get() for _ in range(self.inbox.qsize())]
        layouts = [m for m in batch if m[1] == "M" or (m[1] == "S" and spares)]
        for run, word, length, poses in sorted(layouts, key=lambda m: m[1:3]):
            way, spare = run.way, word == "S"
            if spare:
                wanted = way.wants(length, poses)
            else:
                run.length = min(run.length, length)
                wanted = way.best is None or length < way.best[0]
            if not wanted or run.invalid >= INVALID:
                continue
            if self.judge(way, poses, spare):
                run.invalid, run.useful, self.strikes[run.name] = 0, True, 0
            else:
                run.invalid += 1
            # A check of 20 kits takes a while, and a program may send many layouts.
            if cancel() or time.monotonic() > self.end:
                break
        ended = {id(run): ok for run, word, ok, _ in batch if word == "E"}
        for worker, run in list(self.runs.items()):
            if run.invalid >= INVALID:
                self.strike(run.name)
            elif id(run) in ended:
                idle = not run.useful and time.monotonic() - run.began < QUICK
                if idle or not ended[id(run)]:
                    self.strike(run.name)
            else:
                continue
            self.close(worker)

    def go(self, cancel, spent, give_up):
        """Run until the time is up, `cancel()` is True, both programs have failed, or
        `give_up` passes without a layout. `spent()` is how long one check takes. No
        process survives this call."""
        try:
            while not cancel() and not self.done():
                now = time.monotonic()
                left = self.end - 2 * spent() - now
                if left <= 0 or (now > give_up and not self.leader()):
                    break
                self.arrive()
                self.close_openings(now)
                self.restart_worst(now)
                self.refill()
                if not self.runs and not self.tools and not self.compiler:
                    break
                self.read(min(TICK, left), cancel)
        finally:
            for worker in list(self.runs):
                self.close(worker)
        self.read(0, spares=False)


class Lost(Exception):
    """A marker that another machine worked on never came back."""


# More machines, when there are some: tools/modal/web.py puts a nest_marker here that runs
# on one of them, and says how many cores they have together.
ELSEWHERE, MORE_CORES = None, 0


def worker_count():
    """How many C++ processes may run at once. A benchmark runs many markers side by side in
    child processes, so each of those gets one unless TV3_WORKERS says otherwise."""
    asked = os.environ.get("TV3_WORKERS")
    if asked:
        return max(1, int(asked))
    if multiprocessing.parent_process():
        return 1
    return max(1, (os.cpu_count() or 4) // 4)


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
    workers=None,
    seed=0,
    elsewhere=False,
):
    """`start`: a marker of the same kits to go on from, instead of a new one. It may be
    one that the user has changed by hand. `workers` processes run at most, as many as
    worker_count() says when it is None. Another `seed` is another try, with another
    choice of turned kits first. `elsewhere` asks for another machine; Lost when it does
    not answer in time."""
    if elsewhere and ELSEWHERE:
        more = dict(start=start, workers=workers, seed=seed)
        items = ELSEWHERE(data, ratio, mode, angles, max_length, seconds, cancel, **more)
        if items and report:
            report(items)
        return items
    begin = time.monotonic()
    compiler = build_behind()
    cancel, angles, locks = cancel or (lambda: False), angles or {}, list(locks)
    sets = sets_of(ratio)
    kits = Counter(sets.values())
    best, slowest = None, 0.0

    def measure(items):
        """The length of a whole and valid marker, otherwise None."""
        nonlocal slowest
        clock = time.monotonic()
        errors, found = check_marker(data, items, mode, angles)
        slowest = max(slowest, time.monotonic() - clock)
        return None if errors or found != kits else marker_length(items)

    def keep(items):
        """Measure a marker, and report it when it is the shortest that fits the table."""
        nonlocal best
        length = measure(items)
        fits = length and (not max_length or length <= max_length + TOL)
        if fits and (best is None or length < best[0]):
            best = length, items
            if report:
                report(items)
        return length

    def judge(way, poses, spare=False):
        """(length, poses) of a valid layout, which its way remembers. Otherwise None."""
        made = way.layout(poses)
        length = made and (measure if spare else keep)(made[0])
        if not length:
            return None
        if spare:
            way.add(length, made[1])
        elif way.best is None or length < way.best[0]:
            way.best = length, made[1]
        return length, made[1]

    high = max((height(p) for p in data["pieces"] if kits[p["size"]]), default=0)
    if not sets or high > data["W"] + TOL:  # core.data knows nothing of the margins
        return None
    if overlaps([sh.Polygon(p["vertices"]) for p in locks]):
        return None
    try:
        ways = make_ways(data, sets, mode, angles, locks, start)
    except (KeyError, ValueError):
        return None
    bound = ways[0].bound()
    if max_length and bound > max_length + TOL:
        return None
    if not any(ways[0].free):
        judge(ways[0], ways[0].pins)
        return best and best[1]

    def fall_back(stop):
        """Let core.start use the time that is left, unless it has to compile first."""
        left = race.end - time.monotonic()
        if left > 0 and not cancel() and not race.done() and start_is_built():
            # start returns the locks first, in the order given, but rounded.
            whole = lambda items: keep([*locks, *items[len(locks) :]])
            reference.nest_marker(
                data, ratio, mode, angles, max_length, locks, left, whole, stop
            )

    given = ways[0].read(start) if start else None
    going = bool(given and judge(ways[0], given))
    workers = workers or worker_count()
    race = Race(compiler, ways, workers, max_length, begin, seconds, judge, seed)
    if going:  # nothing to open
        race.opened.update(range(race.workers))
    hopeless = not race.tools and not compiler
    if not race.tools:  # start helps out until there is something to run
        fall_back(lambda: cancel() or bool(programs()))
    race.go(cancel, lambda: slowest, begin + GIVE_UP * seconds)
    if not hopeless and (best is None or not race.tools):
        fall_back(cancel)
    if best is None:  # start may give up early, and the programs may just be slow
        race.go(cancel, lambda: slowest, race.end)
    return best and best[1]

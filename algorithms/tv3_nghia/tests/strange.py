"""Unusual inputs with the same structure as the exam files, always from a fixed seed.

CASES are small and nasty, one difficulty each. `garment` looks like a real order and
is a benchmark that shares nothing with the files of the organizers:

python -m algorithms.tv3_nghia.tests.strange <folder> --count 6 --seed 1"""

import argparse
import json
import math
import random
from pathlib import Path

import shapely as sh

from core.data import SIZES, load


def piece(name, vertices, quantity=1, size="S"):
    vertices = [[float(x), float(y)] for x, y in vertices]
    return dict(id=name, size=size, quantity=quantity, vertices=vertices)

def raw(W, order, pieces):
    return dict(W=W, order=order, pieces=pieces)

def moved(v, dx, dy):
    return [[x + dx, y + dy] for x, y in v]

def tall(v):
    """The same piece lying across the cloth: turned by 90 degrees, not mirrored."""
    top = max(y for _, y in v)
    return [[top - y, x] for x, y in v]

# Shapes, counter-clockwise, x along the cloth.

def rect(w, h):
    return [[0, 0], [w, 0], [w, h], [0, h]]

def u_shape(w, h, wall, floor):
    """Opens upwards."""
    a, b = wall, w - wall
    return [[0, 0], [w, 0], [w, h], [b, h], [b, floor], [a, floor], [a, h], [0, h]]

def c_shape(w, h, wall, back):
    """Opens to the right."""
    a, b = wall, h - wall
    return [[0, 0], [w, 0], [w, a], [back, a], [back, b], [w, b], [w, h], [0, h]]

def l_shape(w, h, a, b):
    return [[0, 0], [w, 0], [w, b], [a, b], [a, h], [0, h]]

def comb(teeth, tooth, gap, length, spine):
    v, step = [[0, 0]], tooth + gap
    width = teeth * step - gap
    v += [[width, 0], [width, length]]
    for i in range(teeth - 1, 0, -1):
        left = i * step
        v += [[left, length], [left, spine], [left - gap, spine], [left - gap, length]]
    return [*v, [0, length]]

def star(points, outer, inner):
    v = []
    for i in range(2 * points):
        r, a = (inner if i % 2 else outer), math.pi * i / points
        v.append([outer + r * math.cos(a), outer + r * math.sin(a)])
    return v

def blob(rng, n, w, h):
    waves = [(k, rng.uniform(-0.12, 0.12), rng.uniform(0, 6.28)) for k in (2, 3, 5)]
    v = []
    for i in range(n):
        a = 2 * math.pi * i / n
        r = 1 + sum(c * math.cos(k * a + s) for k, c, s in waves)
        v.append([w / 2 * (1 + r * math.cos(a) / 1.4), h / 2 * (1 + r * math.sin(a) / 1.4)])
    return [[round(x, 4), round(y, 4)] for x, y in v]

def spiral(turns, step, wall):
    """A strip wound up. Its hollow can only be reached from the open end."""
    way, x, y = [[0, 0]], 0, 0
    for i in range(turns):
        n, (dx, dy) = step * (turns - i), ((1, 0), (0, 1), (-1, 0), (0, -1))[i % 4]
        x, y = x + n * dx, y + n * dy
        way.append([x, y])
    line = sh.LineString(way).buffer(wall / 2, cap_style="flat", join_style="mitre")
    return [list(v) for v in line.exterior.normalize().coords[:-1]]

def jag(rng, n, size):
    """Random spikes around a middle point."""
    v = []
    for i in range(n):
        a = 2 * math.pi * (i + rng.uniform(-0.3, 0.3)) / n
        r = size * rng.uniform(0.15, 1)
        v.append([round(r * math.cos(a), 3), round(r * math.sin(a), 3)])
    return v

# One difficulty each: name -> (input, kits of the marker).

def one_piece(rng):
    return raw(900, {"S": 1}, [piece("R1", rect(310, 240))]), {"S": 1}

def missing_sizes(rng):
    pieces = [
        piece(name, [[x * k, y * k] for x, y in v], q, s)
        for s, k in (("S", 1), ("M", 1.04), ("XL", 1.13))
        for name, v, q in (
            ("A", l_shape(420, 300, 120, 110), 1),
            ("B", rect(200, 90), 2),
        )
    ]
    return raw(1390, {"M": 5, "L": 0, "XL": 3}, pieces), {"M": 1, "XL": 2}

def many_copies(rng):
    pieces = [
        piece("strap", rect(260, 38), 12),
        piece("dot", star(4, 40, 30), 12),
        piece("back", l_shape(700, 380, 500, 300)),
    ]
    return raw(1620, {"S": 40}, pieces), {"S": 2}

def odd_width(rng):
    """W is not whole and two pieces fill it together with no room to spare."""
    pieces = [
        piece("A", rect(333.33, 743.65), 2),
        piece("B", [[0, 0], [250.7, 12.4], [231.9, 487.3], [15.2, 455.5]], 2),
        piece("C", rect(77.77, 1000)),
    ]
    return raw(1487.3, {"S": 9}, pieces), {"S": 2}

def full_height(rng):
    """Pieces exactly as tall as the cloth. They have one possible y."""
    W = 900
    pieces = [
        piece("wall", rect(60, W)),
        piece("bracket", l_shape(260, W, 70, 80)),
        piece("bow", c_shape(240, W, 90, 60)),
        piece("fill", rect(150, 200), 3),
    ]
    return raw(W, {"S": 3}, pieces), {"S": 2}

def almost_full(rng):
    W = 1500
    pieces = [
        piece("a", rect(110, W - 0.4)),
        piece("b", [[0, 0], [140, 5], [150, W - 3], [20, W - 7]]),
        piece("half", rect(200, W / 2), 2),
        piece("third", rect(120, W / 3), 3),
    ]
    return raw(W, {"M": 2}, [{**p, "size": "M"} for p in pieces]), {"M": 1}

def slivers(rng):
    pieces = [
        piece("up", rect(2, 900), 4),
        piece("along", rect(900, 2), 6),
        piece("lean", [[0, 0], [3, 0], [203, 850], [200, 850]], 2),
        piece("body", rect(300, 420)),
    ]
    return raw(900, {"S": 5}, pieces), {"S": 2}

def tiny(rng):
    pieces = [
        piece("square", rect(15, 15), 12),
        piece("tooth", [[0, 0], [15, 0], [4, 13]], 9),
        piece("front", u_shape(640, 420, 180, 200)),
    ]
    return raw(1390, {"L": 4}, [{**p, "size": "L"} for p in pieces]), {"L": 2}

def hollow(rng):
    """Deep hollows. `plug` fits the U and `tongue` fits the C to the hundredth."""
    pieces = [
        piece("u", u_shape(300, 420, 90, 60)),
        piece("plug", rect(120, 360)),
        piece("c", c_shape(380, 260, 70, 50)),
        piece("tongue", rect(330, 120)),
        piece("l", l_shape(350, 350, 60, 60)),
        piece("star", star(7, 130, 52)),
    ]
    return raw(1500, {"S": 6}, pieces), {"S": 2}

def combs(rng):
    pieces = [
        piece("comb", comb(7, 30, 30, 260, 40), 2),
        piece("wide", comb(4, 25, 70, 300, 30), 1),
        piece("tooth", rect(28, 200), 5),
    ]
    return raw(1000, {"S": 6}, pieces), {"S": 2}

def dense(rng):
    pieces = [
        piece(f"P{i}", blob(rng, 150, rng.uniform(150, 520), rng.uniform(120, 420)))
        for i in range(6)
    ]
    return raw(1390, {"S": 6}, pieces), {"S": 2}

def collinear(rng):
    """Extra vertices on straight edges, some of them 0.02 mm apart."""
    def split(v):
        out = []
        for (x, y), (u, w) in zip(v, v[1:] + v[:1], strict=True):
            out.append([x, y])
            for t in (0.00005, 0.25, 0.5, 0.75):
                out.append([x + (u - x) * t, y + (w - y) * t])
        return out

    pieces = [
        piece("A", split(rect(400, 250)), 2),
        piece("B", split(l_shape(360, 240, 80, 80)), 2),
    ]
    return raw(1000, {"S": 6}, pieces), {"S": 2}

def repeated(rng):
    """The same vertex twice in a row, and an outline closed by its first vertex."""
    box, corner = rect(300, 200), l_shape(320, 260, 90, 70)
    pieces = [
        piece("closed", [*box, box[0]], 2),
        piece("double", [v for v in corner for _ in range(2)], 2),
    ]
    return raw(1000, {"S": 6}, pieces), {"S": 2}

def winding(rng):
    """Both directions of the outline, and first vertices that are not a corner."""
    shapes = [u_shape(300, 260, 60, 70), l_shape(340, 280, 90, 90), star(5, 120, 60)]
    pieces = []
    for i, v in enumerate(shapes):
        k = rng.randrange(1, len(v))
        pieces += [piece(f"L{i}", v[k:] + v[:k]), piece(f"R{i}", (v[k:] + v[:k])[::-1])]
    return raw(1100, {"S": 6}, pieces), {"S": 2}

def far_away(rng):
    """Outlines whose own coordinates are far from the origin, or negative."""
    pieces = [
        piece("east", moved(l_shape(420, 260, 100, 90), 98765.43, 45678.9), 2),
        piece("west", moved(rect(280, 330), -54321.12, -7000.7)),
        piece("cross", moved(star(6, 110, 70), -110, -110), 2),
    ]
    return raw(1000, {"S": 6}, pieces), {"S": 2}

def twins(rng):
    """Two names for one shape, and names a text protocol could trip over."""
    v = l_shape(380, 240, 90, 100)
    pieces = [
        piece("Túi | trước", v),
        piece("Túi | sau", v),
        piece("1 2 3", rect(150, 150), 2),
        piece("S", rect(150, 150)),
    ]
    return raw(900, {"S": 6}, pieces), {"S": 2}

def needles(rng):
    """Tips of 4 to 20 degrees, where a small overlap reaches deep."""
    pieces = [
        piece("thorn", [[0, 0], [420, 0], [410, 32]], 3),
        piece("kite", [[0, 90], [250, 60], [500, 90], [250, 120]], 2),
        piece("wedge", [[0, 0], [300, 0], [0, 110]], 3),
        piece("star", star(9, 140, 45)),
    ]
    return raw(900, {"S": 6}, pieces), {"S": 2}

def jagged(rng):
    pieces = [
        piece(f"J{i}", jag(rng, rng.randint(5, 40), rng.uniform(60, 260)))
        for i in range(7)
    ]
    pieces.append(piece("spiral", spiral(7, 60, 25)))
    return raw(1100, {"S": 6}, pieces), {"S": 2}

CASES = {
    f.__name__: f
    for f in (
        one_piece, missing_sizes, many_copies, odd_width, full_height, almost_full,
        slivers, tiny, hollow, combs, dense, collinear, repeated, winding, far_away,
        twins, needles, jagged,
    )
}  # fmt: skip

def small():
    """Two sizes, four pieces per kit: the input for the tests about the rules."""
    shapes = [
        ("A", [[0, 0], [300, 0], [260, 200], [0, 160]], 2),
        ("B", l_shape(400, 250, 80, 90), 1),
        ("C", [[0, 0], [240, 0], [225, 70], [10, 60]], 1),
    ]
    pieces = [
        piece(name, [[x * k, y * k] for x, y in v], q, size)
        for size, k in (("S", 1), ("M", 1.05))
        for name, v, q in shapes
    ]
    return load(raw(800, {"S": 20, "M": 10}, pieces))

def case(name, seed=1):
    """One strange input that core.data.load accepts, and the kits to nest."""
    source, ratio = CASES[name](random.Random(f"{name}{seed}"))
    return load(source), ratio

# An order that looks like the real ones.

def curve(a, b, bulge):
    """Points after a up to b on an arc that leaves the chord by `bulge`, to its left."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    chord = math.hypot(dx, dy)
    n = max(4, round(chord / 22))
    out = []
    for i in range(1, n + 1):
        t = i / n
        k = 4 * t * (1 - t) * bulge / chord
        out.append([a[0] + dx * t - dy * k, a[1] + dy * t + dx * k])
    return out

def other_side(v):
    """The left piece of a pair, still counter-clockwise."""
    return [[x, -y] for x, y in v[::-1]]

def body(rng, n, w):
    """Half a front or a back: side seam, armhole, shoulder, neck, middle, hem."""
    arm, neck = n * rng.uniform(0.62, 0.7), n * rng.uniform(0.86, 0.95)
    v = [[0, w * 0.05], *curve([0, w * 0.05], [arm, 0], rng.uniform(8, 22))]
    v += curve(v[-1], [n * 0.95, w * 0.3], rng.uniform(35, 60))
    v += [[n, w * 0.6]]
    v += curve(v[-1], [neck, w], rng.uniform(20, 55))
    v += [[rng.uniform(0, 0.03) * n, w]]
    return v + curve(v[-1], v[0], -rng.uniform(2, 12))[:-1]

def leg(rng, n, w):
    rise = n * rng.uniform(0.68, 0.76)
    v = [[0, w * 0.22], *curve([0, w * 0.22], [rise, 0], rng.uniform(8, 24))]
    v += curve(v[-1], [n * 0.84, w * 0.2], rng.uniform(15, 35))
    v += [[n, w * 0.3], [n * 0.98, w * 0.88]]
    return v + curve(v[-1], [0, w * 0.75], -rng.uniform(5, 25))

def sleeve(rng, n, w):
    cap = n * rng.uniform(0.62, 0.72)
    v = [[0, w * 0.17], [cap, 0]]
    v += curve(v[-1], [n * 0.88, w * 0.24], w * 0.03)
    v += curve(v[-1], [n * 0.9, w * 0.74], -w * 0.13)
    v += curve(v[-1], [cap, w], w * 0.02)
    return [*v, [0, w * 0.83]]

def band(rng, n, w):
    """Long and thin, straight or bent like a collar or a facing."""
    bend = rng.choice([0, rng.uniform(0.1, 0.5) * w, rng.uniform(0.6, 1.6) * w])
    if not bend:
        return rect(n, w)
    low = curve([0, 0], [n, 0], bend)
    return [[0, 0], *low, [n + w * 0.1, w], *curve([n + w * 0.1, w], [0, w], -bend)]

def patch(rng, n, w):
    """Pockets, flaps, yokes and panels. Few of them are plain rectangles."""
    cut, out = rng.uniform(0.15, 0.35) * w, rng.uniform(0.06, 0.2) * w
    lean = rng.uniform(0.05, 0.25) * n
    return rng.choice(
        [
            rect(n, w),
            [[0, 0], [n - cut, 0], [n, w / 2], [n - cut, w], [0, w]],
            [[0, 0], [n, w * 0.12], *curve([n, w * 0.12], [n - lean, w], -out), [lean, w]],
            [[0, 0], *curve([0, 0], [n, 0], out), *curve([n, 0], [n * 0.7, w], -out), [0, w]],
            [[0, 0], [n, 0], *curve([n, 0], [0, w], -cut)],
            [[0, 0], [n, 0], *curve([n, 0], [0, w], cut / 2)],
        ]
    )  # fmt: skip

def garment(seed):
    """14 to 23 outlines per kit, sizes graded by 3 to 5 percent like the exam files."""
    rng = random.Random(f"garment{seed}")
    types = rng.randint(14, 23)
    W = rng.choice([1390, 1450, 1500, 1500, 1500, 1620])
    near = lambda x, by=0.1: x * rng.uniform(1 - by, 1 + by)
    base = []

    def pair(name, v):
        """Left and right: two outlines, or one that is cut twice."""
        if rng.random() < 0.6:
            base.extend([(f"{name}-R", v, 1), (f"{name}-L", other_side(v), 1)])
        else:
            base.append((name, v, 2))

    wide = near(320)
    if rng.random() < 0.6:
        n = near(780)
        pair("FR", body(rng, n, wide * 0.9))
        pair("BK", body(rng, n * 1.03, wide))
        pair("SL", sleeve(rng, near(520), near(380)))
        base.append(("CO", band(rng, near(420), near(70)), 2))
    else:
        n = near(980)
        pair("FR", leg(rng, n, wide * 0.85))
        pair("BK", leg(rng, n * 1.02, wide * 1.15))
        base.append(("YK", patch(rng, near(380), near(140)), 1))
        base.append(("WB", band(rng, near(850), near(45)), 1))
    while len(base) < types:
        if rng.random() < 0.35:
            v = band(rng, rng.uniform(180, 620), rng.uniform(28, 60))
        else:
            v = patch(rng, rng.uniform(45, 230), rng.uniform(35, 180))
        base.append((f"P{len(base)}", v, rng.choice([1, 1, 1, 1, 2])))
    pieces, grow = [], [rng.uniform(1.03, 1.05) for _ in SIZES[1:]]
    # Real files draw some pieces along the cloth and some across it.
    lie = [tall if rng.random() < 0.2 else list for _ in base]
    for i, size in enumerate(SIZES):
        k = math.prod(grow[:i])
        for (name, v, q), turn in zip(base, lie, strict=True):
            v = turn([[x * k, y * k] for x, y in v])
            low = min(x for x, _ in v), min(y for _, y in v)
            v = [[round(x - low[0], 4), round(y - low[1], 4)] for x, y in v]
            pieces.append(piece(name, v, q, size))
    order = {s: 5 * rng.randint(18, 75) for s in SIZES}
    return raw(W, order, pieces)

def write(folder, count, seed):
    """`count` garments as files the web and the benchmark can read."""
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    out = []
    for i in range(count):
        data = garment(1000 * seed + i)
        load(data)
        out.append(folder / f"gia-{seed}-{i + 1:02}.json")
        out[-1].write_text(json.dumps(data), encoding="utf-8")
    return out

if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Ghi đơn hàng giả, giống thật, để đo.")
    ap.add_argument("folder")
    ap.add_argument("--count", type=int, default=6)
    ap.add_argument("--seed", type=int, default=1)
    a = ap.parse_args()
    for path in write(a.folder, a.count, a.seed):
        print(path)

"""The cutting hall around the table: model, light, bake, export.

    Blender -b --factory-startup -P web/blender/hall.py -- look  picture.png   a quick picture
    Blender -b --factory-startup -P web/blender/hall.py -- bake  folder        the files for the web
    ... -- shape folder                 only the shapes, without new light

Everything is made here from simple solids. No model or picture of others is used.
The table of the film stands at the origin and is not part of the hall."""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *  # noqa: E402,F403

X, Y, H = 32, 16, 6.4  # half length, half depth, height of the walls
job, out = sys.argv[sys.argv.index("--") + 1 :][:2]
clean()

steel, dark, white = mat("#8f999f", 0.4, 0.5), mat("#2b3138", 0.6), mat("#e6e8e6", 0.6)
blue, orange, yellow = mat("#1f4e8c", 0.5), mat("#d9661c", 0.5), mat("#e2ae1a", 0.6)
wood, card, paper = mat("#a98457", 0.8), mat("#b08a5c", 0.9), mat("#eeeee8", 0.9)
rubber, red, green = mat("#1c1e21", 0.8), mat("#b3231f", 0.5), mat("#2f7a4d", 0.6)
top = mat("#d9d8d0", 0.45)
# Quiet colours, so that the cloth on the table is the strongest one in the hall.
CLOTH = ["#8d98a6", "#a9b2bb", "#c9c9c4", "#d8d4c8", "#b9b0a0", "#77828f", "#dcdcd8", "#9aa39c"]
cloths = [mat(c, 0.95) for c in CLOTH]


# --- Floor: painted concrete with lanes, joints and wear.
def floor():
    h, w = 2048, 4096
    px = w / (2 * X)
    n = sum(noise(h, w, c, i) * a for i, (c, a) in enumerate([(700, 0.4), (160, 0.3), (40, 0.18), (9, 0.12)]))
    base = np.array([0.60, 0.635, 0.615])[None, None] * (0.86 + 0.24 * n)[..., None]
    x = (np.arange(w) + 0.5) / px - X
    y = (np.arange(h) + 0.5) / px - Y
    gx, gy = np.meshgrid(x, y)
    wear = noise(h, w, 26, 40) * 0.6 + noise(h, w, 5, 41) * 0.4

    def paint(mask, color, keep=0.93):
        a = (mask & (wear < keep + 0.02 * n)).astype(float)[..., None] * 0.92
        base[:] = base * (1 - a) + np.array(color) * a

    # Walkways are a little darker and more used.
    for a, b in ((2.35, 3.25), (-3.6, -2.3)):
        base[(gy > a) & (gy < b)] *= 0.955
    ylw = [0.78, 0.68, 0.34]
    for q in (2.3, 3.3, -3.65):
        paint((abs(gy - q) < 0.045) & (abs(gx) < 28.5), ylw)
    joint = (np.abs((gx + 4) % 8 - 4) < 0.012) | (np.abs((gy + 4) % 8 - 4) < 0.012)
    base[joint] *= 0.62
    # Tyre marks and scuffs.
    r = np.random.default_rng(3)
    for _ in range(24):
        cx, cy, rad = r.uniform(-28, 28), r.choice([2.8, -3]) + r.normal(0, 0.5), r.uniform(2, 14)
        s = r.choice([-1, 1])
        d = np.abs(np.hypot(gx - cx, gy - cy - s * rad) - rad)
        a = (d < 0.02) & (abs(gx - cx) < r.uniform(0.3, 1.6)) & (abs(gy - cy) < 0.6)
        base[a] *= 0.86
    im = picture("floor", np.clip(base, 0, 1))
    b = Build("floor")
    b.add([(-X, -Y, 0), (X, -Y, 0), (X, Y, 0), (-X, Y, 0)], [(0, 1, 2, 3)], mat("#ffffff", 0.6, image=im, name="floor"))
    o = b.make()
    uv = o.data.uv_layers.new(name="uv")
    for i, q in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]):
        uv.data[i].uv = q
    return o


# --- Walls, roof and columns. Faces look inside only, so the camera may stand outside.
def shell():
    b = Build("shell")
    u = shade  # what hangs under the roof is hidden when somebody looks from above
    wall, low, roof = mat("#dfe3e2", 0.8), mat("#7f9db5", 0.7), mat("#d3d8da", 0.7)
    frame = mat("#5a6670", 0.5)

    def panel(p, q, z0, z1, m, rib=0.0):
        """An upright wall from p to q that faces its left hand."""
        (x0, y0), (x1, y1) = p, q
        long = math.hypot(x1 - x0, y1 - y0)
        nx, ny = -(y1 - y0) / long, (x1 - x0) / long
        n = int(long / 0.5) if rib else 1
        pts = []
        for i in range(n + 1):
            t = i / n
            for k, o in ((-0.12, 0), (-0.09, rib), (0.09, rib), (0.12, 0)) if rib and 0 < i < n else ((0, 0),):
                s = t * long + k
                pts.append((x0 + (x1 - x0) * s / long + nx * o, y0 + (y1 - y0) * s / long + ny * o))
        rows = [[(a, c, z) for a, c in pts] for z in (z0, z1)]
        b.grid(rows, m, False)

    corners = [((X, Y), (-X, Y)), ((-X, -Y), (X, -Y)), ((-X, Y), (-X, -Y)), ((X, -Y), (X, Y))]
    for i, (p, q) in enumerate(corners):
        panel(p, q, 0, 1.25, low)
        if i < 2:
            panel(p, q, 1.25, 3.15, wall, 0.03)
            panel(p, q, 5.15, H + 0.3, wall, 0.03)
            s = -1 if i == 0 else 1
            y = s * -Y
            # A band of windows between the columns.
            for k in range(8):
                x0 = -X + 8 * k
                panel(*(((x0 + 0.7, y), (x0, y)) if i == 0 else ((x0, y), (x0 + 0.7, y))), 3.15, 5.15, wall)
                panel(*(((x0 + 8, y), (x0 + 7.3, y)) if i == 0 else ((x0 + 7.3, y), (x0 + 8, y))), 3.15, 5.15, wall)
                for t in range(6):
                    b.box(x0 + 0.7 + t * 1.32, y + s * 0.06, 3.15, 0.06, 0.1, 2.0, frame)
                for z in (3.13, 4.12, 5.1):
                    b.box(x0 + 4, y + s * 0.06, z, 6.66, 0.1, 0.06, frame)
        else:
            panel(p, q, 1.25, H + 1.6, wall, 0.03)
    # Roof with a ridge along the hall, seen from below.
    for s in (1, -1):
        rows = []
        for i in range(int(4 * X) + 1):
            x = -X + i * 0.5
            for k, o in ((0, 0), (0.12, 0), (0.17, 0.045), (0.33, 0.045), (0.38, 0)):
                rows.append([(x + k, 0, H + 1.5 + o), (x + k, s * Y, H + o)])
        b.grid(rows if s > 0 else [r[::-1] for r in rows], roof, False)
        for i in range(9):
            y = s * (0.4 + i * 1.9)
            u.box(0, y, H + 1.42 - abs(y) * 1.5 / Y - 0.08, 2 * X, 0.06, 0.12, steel)
    # Columns and trusses every eight metres.
    for k in range(9):
        x = -X + 8 * k
        for s in (1, -1):
            y = s * (Y - 0.2)
            for d in (-0.13, 0.13):
                b.box(x, y + d, 0, 0.24, 0.02, H, frame)
            b.box(x, y, 0, 0.02, 0.26, H, frame)
            for z in range(4):
                b.box(x, y, 0.02 + z * 0.3, 0.27, 0.31, 0.15, yellow)
                b.box(x, y, 0.17 + z * 0.3, 0.27, 0.31, 0.15, rubber)
        n = 12
        low_, up = [], []
        for i in range(n + 1):
            y = -Y + 0.3 + (2 * Y - 0.6) * i / n
            low_.append((x, y, H - 0.35))
            up.append((x, y, H + 1.3 - abs(y) * 1.5 / Y))
        u.beam(low_[0], low_[-1], 0.13, steel)
        u.beam(up[0], up[n // 2], 0.13, steel)
        u.beam(up[n // 2], up[-1], 0.13, steel)
        for i in range(n):
            a, c = (low_[i], up[i + 1]) if i < n // 2 else (up[i], low_[i + 1])
            u.beam(a, c, 0.06, steel)
            u.beam(low_[i], up[i], 0.05, steel)
    # Pipes and a duct along the hall.
    u.rod((-X, 13.2, 5.6), (X, 13.2, 5.6), 0.32, mat("#b9c0c4", 0.4, 0.6), 18, caps=False)
    for i in range(20):
        u.rod((-X + 1.6 + i * 3.2, 13.2, 5.6), (-X + 1.66 + i * 3.2, 13.2, 5.6), 0.335, steel, 18)
        u.box(-X + 2.6 + i * 3.2, 12.86, 5.42, 0.5, 0.06, 0.2, frame)
    u.rod((-X, 6.4, 5.75), (X, 6.4, 5.75), 0.045, red, 8, caps=False)
    for i in range(int(X)):
        u.rod((-X + 1 + i * 2, 6.4, 5.62), (-X + 1 + i * 2, 6.4, 5.75), 0.02, steel, 6)
    return b.make()


lamps, glass = Build("lamps"), Build("glass")
tube, sky = mat("#ffffff", 0.5, emit=6), mat("#dcebfa", 0.5, emit=2.2)


def lights():
    """Rows of tubes under the roof."""
    s = bpy.context.scene
    rows = [(0.0, 5.35, 31, 330), (-5.6, 5.35, 31, 300), (-11, 5.35, 31, 260)]
    rows += [(5.6, 5.35, 31, 330), (11, 5.35, 31, 300)]
    for y, z, half, power in rows:
        n = int(half * 2 / 1.55)
        for i in range(n):
            x = -half + 0.9 + i * 1.55
            shade.box(x, y, z, 1.35, 0.2, 0.035, white)
            for d in (-0.05, 0.05):
                lamps.box(x, y + d, z - 0.028, 1.25, 0.034, 0.026, tube)
        for i in range(8):
            l = bpy.data.lights.new("row", "AREA")
            l.shape, l.size, l.size_y, l.energy = "RECTANGLE", 7.4, 0.2, power
            l.color = (1, 0.985, 0.95)
            o = bpy.data.objects.new("row", l)
            o.location = (-28 + i * 8, y, z - 0.05)
            s.collection.objects.link(o)
    for q in (1, -1):
        for k in range(8):
            x = -X + 8 * k + 4
            y = q * (Y + 0.02)
            v = [(x - 3.3, y, 3.15), (x + 3.3, y, 3.15), (x + 3.3, y, 5.15), (x - 3.3, y, 5.15)]
            glass.add(v, [(0, 1, 2, 3) if q > 0 else (3, 2, 1, 0)], sky)
            l = bpy.data.lights.new("day", "AREA")
            l.shape, l.size, l.size_y, l.energy = "RECTANGLE", 6.4, 1.9, 130
            l.color = (0.80, 0.90, 1)
            o = bpy.data.objects.new("day", l)
            o.location = (x, y - q * 0.2, 4.15)
            o.rotation_euler = (-q * math.radians(72), 0, 0)
            s.collection.objects.link(o)
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy, sun.angle, sun.color = 5.5, 0.012, (1, 0.86, 0.68)
    o = bpy.data.objects.new("sun", sun)
    o.rotation_euler = Vector((-0.42, -1, -0.62)).to_track_quat("-Z", "Y").to_euler()
    s.collection.objects.link(o)
    s.world = bpy.data.worlds.new("w")
    s.world.use_nodes = True
    s.world.node_tree.nodes["Background"].inputs[0].default_value = (0.5, 0.53, 0.56, 1)
    s.world.node_tree.nodes["Background"].inputs[1].default_value = 0.25


# --- Furniture
racks, shade = Build("racks"), Build("shade")
crew = None


def stack(b, x, y, z, w, d, h, m, plies=True):
    """Laid cloth: many thin plies whose ends are never quite even."""
    n = max(2, min(9, int(h / 0.014))) if plies else 1
    for i in range(n):
        e = rnd.uniform(-0.006, 0.006)
        b.box(x + e, y + rnd.uniform(-0.005, 0.005), z + i * h / n, w + e, d, h / n * 0.93, m)


def bench(b, x, y, w, d, h=0.88):
    """A cutting table: laminate top, steel frame, a shelf below."""
    b.box(x, y, h - 0.045, w, d, 0.045, top)
    b.box(x, y, h - 0.13, w - 0.06, d - 0.06, 0.085, steel)
    n = max(1, round(w / 1.9))
    for i in range(n + 1):
        px = x - w / 2 + 0.12 + (w - 0.24) * i / n
        for s in (-1, 1):
            b.box(px, y + s * (d / 2 - 0.1), 0.02, 0.06, 0.06, h - 0.15, blue)
            b.rod((px, y + s * (d / 2 - 0.1), 0), (px, y + s * (d / 2 - 0.1), 0.03), 0.045, rubber, 8)
        b.box(px, y, 0.24, 0.05, d - 0.2, 0.05, blue)
    b.box(x, y, 0.29, w - 0.3, d - 0.3, 0.02, wood)


def roll(b, a, c, r, m):
    """A roll of cloth. It is only seen out of focus, so six sides are enough."""
    b.rod(a, c, r, m, 6)


def rack(b, x, y, side=1, levels=3, w=2.7):
    """Pallet racking with rolls of cloth, their ends to the front."""
    d, post, rail = 1.15, mat("#7f8b97", 0.5), mat("#a7adb2", 0.5)
    for sx in (-1, 1):
        for sy in (-1, 1):
            b.box(x + sx * w / 2, y + sy * d / 2, 0, 0.09, 0.07, 0.35 + levels * 1.12, post)
        for k in range(levels * 2 + 1):
            z = 0.2 + k * 0.52
            b.beam((x + sx * w / 2, y - d / 2, z), (x + sx * w / 2, y + d / 2, z + 0.42 * (-1) ** k * 0.9 + 0.1), 0.03, post)
    for k in range(levels):
        z = 0.12 + k * 1.12
        for sy in (-1, 1):
            b.box(x, y + sy * d / 2, z, w - 0.08, 0.05, 0.11, rail)
        b.box(x, y, z + 0.11, w - 0.1, d, 0.02, wood)
        base, z0 = rnd.choice(cloths), z + 0.135
        px = x - w / 2 + 0.1
        first = []
        while True:
            r = rnd.uniform(0.105, 0.15)
            if px + 2 * r > x + w / 2 - 0.07:
                break
            c = base if rnd.random() < 0.68 else rnd.choice(cloths)
            e = rnd.uniform(-0.05, 0.05)
            roll(b, (px + r, y - side * 0.62 + e, z0 + r), (px + r, y + side * 0.6 + e, z0 + r), r, c)
            first.append((px + r, r))
            px += 2 * r + 0.004
        for (a, r), (c, q) in zip(first, first[1:]):
            if rnd.random() < 0.84 and k < levels:
                s = rnd.uniform(0.10, 0.125)
                e = rnd.uniform(-0.06, 0.06)
                z1 = z0 + (r + q) / 2 + math.sqrt(max(0.004, ((r + q) / 2 + s) ** 2 - ((c - a) / 2) ** 2))
                roll(b, ((a + c) / 2, y - side * 0.6 + e, z1), ((a + c) / 2, y + side * 0.58 + e, z1), s,
                     base if rnd.random() < 0.7 else rnd.choice(cloths))


def furnish():
    """Only rolls of cloth along the walls. The hall must not draw the eye from the table."""
    for i in range(20):
        if i % 7 != 6:
            rack(racks, -28.4 + i * 2.95, 14.9, levels=2)
    for i in range(20):
        if i % 7 != 3:
            rack(racks, -28.4 + i * 2.95, -14.9, side=-1, levels=2)


furnish()
lights()
objects = {"floor": floor(), "shell": shell()}
shade.name = "upper"
for b in (racks, shade, lamps, glass):
    objects[b.name] = b.make()
# Daylight passes the panes.
objects["glass"].visible_shadow = objects["glass"].visible_diffuse = False
print("TRIS", {k: sum(len(p.vertices) - 2 for p in o.data.polygons) for k, o in objects.items()}, flush=True)

if job == "look":
    s = gpu(int(sys.argv[-1]) if sys.argv[-1].isdigit() else 40)
    # Stand-in for the table of the film.
    t = Build("t")
    bench(t, 0, 0, 8, 1.85)
    stack(t, 0, 0, 0.88, 5.8, 1.5, 0.07, cloths[0])
    t.make()
    shoot(out, (-3.2, -7.4, 4.0), (0.3, 0.6, 0.95), 28)
    shoot(out.replace(".png", "-b.png"), (1.2, -5.6, 1.6), (0.4, 0, 1.25), 28)
else:
    import bake

    bake.run(objects, out, job == "bake")

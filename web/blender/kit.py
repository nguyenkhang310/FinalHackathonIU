"""Small tools for building the factory in Blender. x to the right, y to the back, z up."""

import math
import random

import bpy
import numpy as np
from mathutils import Matrix, Vector

rnd = random.Random(7)


def clean():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb(hexa):
    c = [int(hexa[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]


_mats = {}


def mat(color, rough=0.7, metal=0.0, emit=0.0, image=None, name=None):
    """One material for every look. Colours are hex, as in CSS."""
    key = name or f"{color}|{rough}|{metal}|{emit}"
    if key in _mats and _mats[key].name in bpy.data.materials:
        return _mats[key]
    m = bpy.data.materials.new(key)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*srgb(color), 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*srgb(color), 1)
        b.inputs["Emission Strength"].default_value = emit
    if image:
        t = m.node_tree.nodes.new("ShaderNodeTexImage")
        t.image = image
        m.node_tree.links.new(t.outputs["Color"], b.inputs["Base Color"])
    _mats[key] = m
    return m


class Build:
    """Collects simple solids and makes one mesh of them."""

    def __init__(self, name):
        self.name, self.v, self.f, self.m, self.slots = name, [], [], [], []
        self.smooth = []
        self.uv = {}
        self.at = Matrix.Identity(4)

    def slot(self, m):
        if m not in self.slots:
            self.slots.append(m)
        return self.slots.index(m)

    def add(self, verts, faces, m, smooth=False):
        n, k = len(self.v), self.slot(m)
        self.v += [self.at @ Vector(p) for p in verts]
        self.f += [tuple(n + i for i in f) for f in faces]
        self.m += [k] * len(faces)
        self.smooth += [smooth] * len(faces)
        return n

    def box(self, x, y, z, w, d, h, m, turn=0.0, tilt=0.0, cut=0.0):
        """Centre of the bottom face, sizes along x, y, z. `cut` bevels the upright edges."""
        a, b = w / 2, d / 2
        if cut:
            c = min(cut, a * 0.9, b * 0.9)
            ring = [
                (a - c, -b), (a, -b + c), (a, b - c), (a - c, b),
                (-a + c, b), (-a, b - c), (-a, -b + c), (-a + c, -b),
            ]
            t = min(c, h * 0.4)
            low = [(p[0], p[1], 0) for p in ring] + [(p[0], p[1], h - t) for p in ring]
            low += [(p[0] - math.copysign(t, p[0]), p[1] - math.copysign(t, p[1]), h) for p in ring]
            f = [tuple(range(7, -1, -1)), tuple(range(16, 24))]
            for s in (0, 8):
                f += [(s + i, s + (i + 1) % 8, s + 8 + (i + 1) % 8, s + 8 + i) for i in range(8)]
        else:
            low = [(sx * a, sy * b, q) for q in (0, h) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            f = [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        t = Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Rotation(tilt, 4, "X")
        return self.add([t @ Vector(p) for p in low], f, m)

    def rod(self, a, b, r, m, n=10, r2=None, caps=True, smooth=True):
        a, b = Vector(a), Vector(b)
        z = (b - a).normalized()
        x = z.orthogonal().normalized()
        y = z.cross(x)
        r2 = r if r2 is None else r2
        v = []
        for p, q in ((a, r), (b, r2)):
            v += [p + (x * math.cos(t) + y * math.sin(t)) * q for t in (2 * math.pi * i / n for i in range(n))]
        self.add(v, [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], m, smooth)
        if caps:
            self.add(v[:n], [tuple(range(n - 1, -1, -1))], m)
            self.add(v[n:], [tuple(range(n))], m)

    def beam(self, a, b, w, m):
        """A square bar between two points."""
        self.rod(a, b, w * 0.7071, m, 4, smooth=False)

    def grid(self, rows, m, smooth=True, close=False):
        """A surface through rows of points."""
        n = len(rows[0])
        f = []
        for i in range(len(rows) - 1):
            for j in range(n if close else n - 1):
                k = (j + 1) % n
                f.append((i * n + j, i * n + k, (i + 1) * n + k, (i + 1) * n + j))
        return self.add([p for r in rows for p in r], f, m, smooth)

    def ball(self, x, y, z, rx, ry, rz, m, n=14, k=9):
        rows = [
            [
                (
                    x + rx * math.sin(math.pi * i / k) * math.cos(2 * math.pi * j / n),
                    y + ry * math.sin(math.pi * i / k) * math.sin(2 * math.pi * j / n),
                    z - rz * math.cos(math.pi * i / k),
                )
                for j in range(n)
            ]
            for i in range(k + 1)
        ]
        self.grid(rows, m, True, True)

    def mesh(self, verts, faces, m, smooth=True):
        self.add([tuple(p) for p in verts], [tuple(f) for f in faces], m, smooth)

    def text(self, s, x, y, z, size, m, turn=0.0, align="CENTER", depth=0.004):
        """Upright letters that face the front."""
        c = bpy.data.curves.new("t", "FONT")
        c.body, c.size, c.align_x, c.extrude = s, size, align, depth
        c.resolution_u = 3
        o = bpy.data.objects.new("t", c)
        bpy.context.collection.objects.link(o)
        bpy.context.view_layer.update()
        me = o.to_mesh()
        t = Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X")
        self.add([t @ v.co for v in me.vertices], [tuple(p.vertices) for p in me.polygons], m)
        o.to_mesh_clear()
        bpy.data.objects.remove(o)

    def make(self):
        me = bpy.data.meshes.new(self.name)
        me.from_pydata([tuple(p) for p in self.v], [], self.f)
        for m in self.slots:
            me.materials.append(m)
        me.polygons.foreach_set("material_index", self.m)
        me.polygons.foreach_set("use_smooth", self.smooth)
        me.validate()
        me.update()
        o = bpy.data.objects.new(self.name, me)
        bpy.context.collection.objects.link(o)
        return o


def noise(h, w, cell, seed):
    """Soft random picture between 0 and 1."""
    g = np.random.default_rng(seed).random((h // cell + 3, w // cell + 3))
    y, x = np.arange(h) / cell, np.arange(w) / cell
    i, j = y.astype(int), x.astype(int)
    fy, fx = (y - i)[:, None], (x - j)[None]
    fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
    a = g[i][:, j] * (1 - fx) + g[i][:, j + 1] * fx
    b = g[i + 1][:, j] * (1 - fx) + g[i + 1][:, j + 1] * fx
    return a * (1 - fy) + b * fy


def picture(name, rgb):
    """An image from an array of rows, the first row at the bottom, sRGB 0 to 1."""
    h, w, _ = rgb.shape
    im = bpy.data.images.new(name, w, h)
    im.pixels.foreach_set(np.dstack([rgb, np.ones((h, w))]).astype(np.float32).ravel())
    im.update()
    return im


def gpu(samples):
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "METAL"
    p.get_devices()
    for d in p.devices:
        d.use = d.type == "METAL"
    s.cycles.device = "GPU"
    s.cycles.samples = samples
    s.cycles.use_denoising = True
    s.cycles.sample_clamp_indirect = 4
    s.view_settings.view_transform = "AgX"
    return s


def shoot(path, eye, at, lens=30, size=(1280, 720)):
    s = bpy.context.scene
    c = bpy.data.cameras.new("c")
    c.lens = lens
    o = bpy.data.objects.new("c", c)
    s.collection.objects.link(o)
    o.location = eye
    o.rotation_euler = (Vector(at) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
    s.camera = o
    s.render.resolution_x, s.render.resolution_y = size
    s.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(o)

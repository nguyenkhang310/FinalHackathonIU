"""The things that move or change their size with the marker: spreading machine,
cutting machine, legs of the table, stand of the dress form, and the worker.

    Blender -b --factory-startup -P web/blender/machines.py -- out.glb [picture.png]

Zero height is the top of the table. Parts named *Bar are one metre wide and are
stretched to the width of the cloth."""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import people as P  # noqa: E402
from kit import *  # noqa: E402,F403

args = sys.argv[sys.argv.index("--") + 1 :]
clean()
paint, blue, dark = mat("#d3d6d3", 0.42, name="paint"), mat("#23507f", 0.4, name="blue"), mat("#23272c", 0.55, name="dark")
steel, alu = mat("#b4bac0", 0.32, 1.0, name="steel"), mat("#c3c8cc", 0.42, 0.9, name="alu")
rubber, yellow, red = mat("#17181a", 0.85, name="rubber"), mat("#d9a514", 0.5, name="yellow"), mat("#b5201c", 0.4, name="red")
green, glass, leaf = mat("#2c8a4c", 0.4, name="green"), mat("#0c1a2a", 0.12, name="screen"), mat("#2f9fe0", 0.4, name="glow")
wood, iron = mat("#8b5e3a", 0.55, name="wood"), mat("#2c5a93", 0.45, 0.2, name="frame")
objects = []


def done(b, width=0.003):
    o = b.make()
    if width:
        m = o.modifiers.new("b", "BEVEL")
        m.width, m.segments, m.limit_method, m.angle_limit = width, 2, "ANGLE", 0.7
        m.harden_normals = True
    objects.append(o)
    return o


def bolt(b, x, y, z, r=0.007):
    """A screw head on a face that looks to the front."""
    b.rod((x, y, z), (x, y - 0.005, z), r, steel, 6, smooth=False)


# --- Spreading machine. The front side is modelled, the other side is its mirror.
b = Build("spreaderSide")
b.box(0, 0, -0.03, 0.66, 0.012, 0.17, paint, cut=0.004)
b.box(0, -0.055, 0.0, 0.52, 0.1, 0.13, paint, cut=0.02)
b.box(0.0, -0.107, 0.028, 0.44, 0.006, 0.075, blue)
for x in (-0.24, 0.24):
    b.rod((x, 0.03, -0.012), (x, -0.012, -0.012), 0.032, rubber, 24)
    b.rod((x, -0.012, -0.012), (x, -0.018, -0.012), 0.014, steel, 12)
# The upright that holds the cradle.
b.box(0.0, 0, 0.13, 0.2, 0.014, 0.3, paint, cut=0.004)
b.box(-0.17, 0, 0.13, 0.05, 0.03, 0.42, alu)
b.box(0.0, -0.012, 0.31, 0.1, 0.03, 0.08, dark, cut=0.01)
b.rod((0.0, -0.01, 0.34), (0.0, -0.06, 0.34), 0.028, steel, 20)
for x, z in ((-0.08, 0.16), (0.08, 0.16), (-0.08, 0.4), (0.08, 0.4), (-0.29, 0.1), (0.29, 0.1), (-0.29, 0.0), (0.29, 0.0)):
    bolt(b, x, -0.007, z)
b.box(0.23, -0.02, 0.13, 0.12, 0.09, 0.14, dark, cut=0.012)  # motor
for i in range(5):
    b.box(0.23, -0.067, 0.145 + i * 0.024, 0.1, 0.006, 0.01, rubber)
done(b, 0.0025)

b = Build("spreaderPanel")  # only on the side of the worker
b.rod((0.22, -0.09, 0.1), (0.22, -0.13, 0.42), 0.013, alu, 12)
b.box(0.22, -0.15, 0.40, 0.27, 0.035, 0.18, paint, tilt=-0.35, cut=0.012)
b.box(0.19, -0.1635, 0.438, 0.16, 0.004, 0.105, glass, tilt=-0.35)
b.box(0.17, -0.1655, 0.50, 0.1, 0.003, 0.012, leaf, tilt=-0.35)
b.box(0.18, -0.1665, 0.475, 0.12, 0.003, 0.007, leaf, tilt=-0.35)
b.rod((0.315, -0.145, 0.53), (0.315, -0.172, 0.54), 0.017, red, 16)
for i, m in enumerate((green, yellow)):
    b.rod((0.315, -0.158, 0.49 - i * 0.033), (0.315, -0.168, 0.494 - i * 0.033), 0.009, m, 12)
b.rod((-0.27, -0.06, 0.12), (-0.27, -0.12, 0.34), 0.012, yellow, 12)
b.rod((-0.27, -0.12, 0.34), (0.05, -0.12, 0.34), 0.012, yellow, 12)
b.rod((-0.3, 0, 0.12), (-0.3, 0, 0.62), 0.008, alu, 10)
b.rod((-0.3, 0, 0.62), (-0.3, 0, 0.67), 0.022, green, 16)
b.rod((-0.3, 0, 0.67), (-0.3, 0, 0.72), 0.022, yellow, 16)
done(b, 0.002)

b = Build("spreaderBar")
b.box(-0.17, 0, 0.50, 0.05, 1, 0.05, alu)
b.box(-0.2, 0, 0.51, 0.012, 1, 0.03, blue)
for x, z, r, m in ((0.16, 0.12, 0.018, steel), (-0.13, 0.19, 0.014, steel), (0.12, 0.27, 0.012, steel)):
    b.rod((x, -0.5, z), (x, 0.5, z), r, m, 18)
b.box(0.29, 0, 0.05, 0.03, 1, 0.05, paint)
done(b, 0.002)

# --- Cutting machine
b = Build("cutterSide")
b.box(0, 0.0, -0.09, 0.42, 0.13, 0.2, paint, cut=0.02)
b.box(0, 0.0, 0.11, 0.24, 0.11, 0.23, paint, cut=0.02)
b.box(0, -0.0665, -0.06, 0.34, 0.004, 0.1, dark)
for i in range(7):
    b.box(-0.12 + i * 0.04, -0.069, -0.045, 0.018, 0.003, 0.07, rubber)
b.box(0, -0.057, 0.15, 0.13, 0.005, 0.13, blue)
b.rod((0.16, -0.065, 0.05), (0.16, -0.085, 0.05), 0.018, red, 16)
for x in (-0.17, 0.17):
    for z in (-0.07, 0.09):
        bolt(b, x, -0.065, z)
done(b, 0.003)

b = Build("cutterBar")
b.box(-0.02, 0, 0.27, 0.15, 1, 0.11, paint, cut=0.015)
b.box(0.058, 0, 0.285, 0.01, 1, 0.02, steel)
b.box(0.058, 0, 0.345, 0.01, 1, 0.02, steel)
b.box(-0.02, 0, 0.38, 0.09, 1, 0.02, dark)
done(b, 0.002)

b = Build("cutterHead")
b.box(-0.085, 0, 0.225, 0.05, 0.2, 0.19, alu, cut=0.006)  # carriage plate
b.box(0.02, 0, 0.205, 0.15, 0.15, 0.24, paint, cut=0.018)
b.box(0.02, -0.0765, 0.25, 0.1, 0.004, 0.12, blue)
b.rod((0.02, 0, 0.445), (0.02, 0, 0.53), 0.042, dark, 24)
b.rod((0.02, 0, 0.53), (0.02, 0, 0.54), 0.036, rubber, 20)
b.box(0.0, 0, 0.15, 0.07, 0.07, 0.06, dark, cut=0.008)
b.rod((-0.022, -0.03, 0.026), (-0.022, -0.03, 0.17), 0.006, steel, 10)
b.rod((-0.022, 0.03, 0.026), (-0.022, 0.03, 0.17), 0.006, steel, 10)
b.rod((0.06, 0.05, 0.42), (-0.05, 0.13, 0.47), 0.012, rubber, 10)
# The foot that holds the cloth down: a ring around the knife.
for i in range(20):
    a, c = 2 * math.pi * i / 20, 2 * math.pi * (i + 1) / 20
    p = [(math.cos(t) * r, math.sin(t) * r) for t in (a, c) for r in (0.012, 0.036)]
    v = [(x, y, z) for z in (0.004, 0.014) for x, y in p]
    b.add(v, [(0, 2, 3, 1), (4, 5, 7, 6), (1, 3, 7, 5), (0, 4, 6, 2)], steel)
b.beam((-0.022, -0.03, 0.022), (0.022, -0.022, 0.012), 0.008, steel)
b.beam((-0.022, 0.03, 0.022), (0.022, 0.022, 0.012), 0.008, steel)
done(b, 0.002)

b = Build("knife")
b.add([(-0.006, 0, -0.13), (0.005, 0, -0.11), (0.005, 0, 0.13), (-0.006, 0, 0.13), (-0.0045, 0.0012, -0.12), (0.005, 0.0012, -0.105), (0.005, 0.0012, 0.13), (-0.0045, 0.0012, 0.13), (-0.0045, -0.0012, -0.12), (0.005, -0.0012, -0.105), (0.005, -0.0012, 0.13), (-0.0045, -0.0012, 0.13)],
      [(4, 5, 6, 7), (11, 10, 9, 8), (0, 4, 7, 3), (3, 11, 8, 0), (5, 9, 10, 6), (0, 1, 5, 4), (8, 9, 1, 0)], steel)
done(b, 0)

# --- One pair of legs of the table, floor at -0.9. Stretched like the bars.
b = Build("legs")
for y in (-0.44, 0.44):
    b.box(0, y, -0.875, 0.07, 0.055, 0.70, iron)
    b.rod((0, y, -0.9), (0, y, -0.886), 0.04, rubber, 20)
    b.rod((0, y, -0.886), (0, y, -0.87), 0.012, steel, 10)
    b.box(0, y, -0.2, 0.13, 0.06, 0.012, iron)
b.box(0, 0, -0.66, 0.045, 0.84, 0.045, iron)
b.box(0, 0, -0.235, 0.05, 0.84, 0.05, iron)
done(b, 0.003)

# --- Stand of the dress form: floor at 0, one metre high, stretched in height.
b = Build("standPole")
b.rod((0, 0, 0), (0, 0, 1), 0.016, steel, 20)
done(b, 0)
b = Build("standFoot")
for i in range(5):
    a = 2 * math.pi * i / 5 + 0.3
    c, s = math.cos(a), math.sin(a)
    b.rod((0, 0, 0.12), (c * 0.27, s * 0.27, 0.075), 0.017, dark, 12, 0.012)
    b.rod((c * 0.27 - s * 0.012, s * 0.27 + c * 0.012, 0.028), (c * 0.27 + s * 0.012, s * 0.27 - c * 0.012, 0.028), 0.028, rubber, 18)
    b.rod((c * 0.27, s * 0.27, 0.03), (c * 0.27, s * 0.27, 0.085), 0.009, steel, 8)
b.rod((0, 0, 0.085), (0, 0, 0.2), 0.026, dark, 20)
b.rod((0.026, 0, 0.18), (0.06, 0, 0.18), 0.007, steel, 8)
b.ball(0.066, 0, 0.18, 0.013, 0.013, 0.013, dark)
done(b, 0)
b = Build("standKnob")
b.rod((0, 0, 0), (0, 0, 0.02), 0.045, wood, 24)
b.rod((0, 0, 0.02), (0, 0, 0.05), 0.014, wood, 16)
b.ball(0, 0, 0.068, 0.024, 0.024, 0.027, wood, 18, 12)
done(b, 0)

# --- The worker on a skeleton. The red channel tells what a point belongs to.
names = ["shirt", "pants", "skin", "shoes", "cap", "mask", "eyes"]
V, F, K, G = [], [], [], []
for what, v, f, bones in P.body(0.75):
    n = sum(len(q) for q in V)
    V.append(v)
    F.append(f + n)
    K += [names.index(what)] * len(v)
    w = P.weights(v, bones)
    G += [{b: float(a) for b, a in zip(bones, row) if a > 0.01} for row in w]
V, F = np.vstack(V), np.vstack(F)
me = bpy.data.meshes.new("worker")
me.from_pydata(V.tolist(), [], F.tolist())
me.polygons.foreach_set("use_smooth", [True] * len(F))
c = me.color_attributes.new("Color", "BYTE_COLOR", "POINT")
for i, k in enumerate(K):
    c.data[i].color = (k / 10, 0, 0, 1)
me.materials.append(mat("#ffffff", 0.9, name="worker"))
worker = bpy.data.objects.new("worker", me)
bpy.context.collection.objects.link(worker)
arm = bpy.data.armatures.new("bones")
rig = bpy.data.objects.new("rig", arm)
bpy.context.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
for k, (up, at) in P.BONES.items():
    e = arm.edit_bones.new(k)
    e.head, e.tail, e.roll = at, Vector(at) + Vector((0, 0, 0.1)), 0
    if up:
        e.parent = arm.edit_bones[up]
bpy.ops.object.mode_set(mode="OBJECT")
for k in P.BONES:
    worker.vertex_groups.new(name=k)
for i, g in enumerate(G):
    for k, a in g.items():
        worker.vertex_groups[k].add([i], a, "REPLACE")
worker.parent = rig
worker.modifiers.new("rig", "ARMATURE").object = rig

bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=args[0], export_format="GLB", use_selection=True, export_apply=False if False else True,
                          export_yup=True, export_animations=False, export_skins=True, export_vertex_color="ACTIVE", export_all_vertex_colors=False)
print("WROTE", os.path.getsize(args[0]), "worker", len(F))
if len(args) > 1:
    s = gpu(32)
    place = {"spreaderSide": (-1.2, -.7), "spreaderPanel": (-1.2, -.7), "spreaderBar": (-1.2, -.2), "cutterSide": (0, -.7), "cutterBar": (0, -.14), "cutterHead": (0.0, -.35), "knife": (0.0, -.35), "legs": (1.0, 0), "standPole": (1.6, 0), "standFoot": (1.6, 0), "standKnob": (1.6, 0)}
    for o in objects:
        if o.name in place:
            o.location = (*place[o.name], 0)
    bpy.data.objects["knife"].location.z = .14
    rig.location = (2.2, 0, -0.9)
    l = bpy.data.lights.new("l", "AREA"); l.energy, l.size = 90, 3
    o = bpy.data.objects.new("l", l); o.location = (-1, -2, 3); o.rotation_euler = (0.5, -0.2, 0); s.collection.objects.link(o)
    s.world = bpy.data.worlds.new("w"); s.world.color = (0.6, 0.6, 0.62)
    shoot(args[1], (0.2, -3.4, 1.2), (0.2, 0, 0.0), 32, (1400, 800))

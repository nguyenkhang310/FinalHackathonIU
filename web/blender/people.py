"""A cutting room worker: shirt, trousers, cap and mask over a simple skeleton.

All bones stand upright, so a turn about x swings a limb forwards or backwards both
here and in three.js."""

import math

import bpy
import numpy as np
from mathutils import Matrix, Vector

# name: (parent, joint). Seen from the front, the face looks to -y.
BONES = {
    "hips": (None, (0, 0, 0.88)),
    "spine": ("hips", (0, 0.005, 1.02)),
    "chest": ("spine", (0, 0.01, 1.17)),
    "neck": ("chest", (0, 0.01, 1.345)),
    "head": ("neck", (0, -0.005, 1.415)),
}
for s, k in ((1, "L"), (-1, "R")):
    BONES["arm" + k] = ("chest", (s * 0.165, 0.012, 1.292))
    BONES["fore" + k] = ("arm" + k, (s * 0.205, 0.018, 1.035))
    BONES["hand" + k] = ("fore" + k, (s * 0.225, -0.005, 0.80))
    BONES["leg" + k] = ("hips", (s * 0.085, 0, 0.84))
    BONES["shin" + k] = ("leg" + k, (s * 0.092, -0.008, 0.455))
    BONES["foot" + k] = ("shin" + k, (s * 0.095, 0.015, 0.085))
ENDS = {"head": (0, -0.01, 1.60), "handL": (0.232, -0.02, 0.68), "handR": (-0.232, -0.02, 0.68)}
for s, k in ((1, "L"), (-1, "R")):
    ENDS["foot" + k] = (s * 0.1, -0.15, 0.03)
    ENDS["chest"] = (0, 0.01, 1.33)


def _blob(name, parts, voxel, faces):
    """Joins ellipsoids and tapered limbs into one smooth body."""
    import bmesh

    bm = bmesh.new()
    for p in parts:
        if p[0] == "e":
            _, c, r = p[:3]
            turn = p[3] if len(p) > 3 else 0
            m = Matrix.Translation(c) @ Matrix.Rotation(turn, 4, "X") @ Matrix.Diagonal((*r, 1))
            bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=12, radius=1, matrix=m)
        else:
            _, a, b, r0, r1 = p[:5]
            flat = p[5] if len(p) > 5 else 1.0
            a, b = Vector(a), Vector(b)
            n = max(2, int((b - a).length / 0.03))
            for i in range(n + 1):
                t = i / n
                r = r0 + (r1 - r0) * t
                m = Matrix.Translation(a.lerp(b, t)) @ Matrix.Diagonal((r, r * flat, r, 1))
                bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=1, matrix=m)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    r = o.modifiers.new("r", "REMESH")
    r.mode, r.voxel_size = "VOXEL", voxel
    s = o.modifiers.new("s", "SMOOTH")
    s.factor, s.iterations = 0.5, 5
    d = o.modifiers.new("d", "DECIMATE")
    dg = bpy.context.evaluated_depsgraph_get()
    count = len(o.evaluated_get(dg).data.polygons)
    d.ratio = min(1, faces / max(1, count * 2))
    dg = bpy.context.evaluated_depsgraph_get()
    e = o.evaluated_get(dg).to_mesh()
    v = np.array([p.co for p in e.vertices])
    e.calc_loop_triangles()
    f = np.array([t.vertices for t in e.loop_triangles])
    bpy.data.objects.remove(o)
    return v, f


def body(detail=1.0):
    """[(what, vertices, faces, bones that may move it)]"""
    J = {k: Vector(v[1]) for k, v in BONES.items()}
    out = []

    def part(what, parts, voxel, faces, bones):
        v, f = _blob(what, parts, voxel, int(faces * detail))
        out.append((what, v, f, bones))

    shirt = [
        ("e", (0, 0.012, 1.20), (0.150, 0.105, 0.155)),
        ("e", (0, 0.004, 1.05), (0.138, 0.102, 0.15)),
        ("e", (0, 0.002, 0.95), (0.146, 0.110, 0.115)),
        ("e", (0, 0.012, 1.30), (0.115, 0.075, 0.055)),
        ("c", (0, 0.014, 1.30), (0, 0.004, 1.365), 0.062, 0.052),
    ]
    for s, k in ((1, "L"), (-1, "R")):
        shirt += [
            ("e", J["arm" + k] + Vector((-s * 0.02, 0, -0.005)), (0.068, 0.066, 0.06)),
            ("c", J["arm" + k], J["arm" + k].lerp(J["fore" + k], 0.92), 0.057, 0.05),
        ]
    part("shirt", shirt, 0.011, 2600, ["hips", "spine", "chest", "armL", "armR"])
    pants = [("e", (0, 0.006, 0.90), (0.150, 0.112, 0.09))]
    for s, k in ((1, "L"), (-1, "R")):
        pants += [
            ("e", (s * 0.075, 0.03, 0.85), (0.082, 0.095, 0.095)),
            ("c", J["leg" + k], J["shin" + k], 0.083, 0.06),
            ("c", J["shin" + k], J["foot" + k] + Vector((0, 0, 0.0)), 0.06, 0.055),
        ]
    part("pants", pants, 0.012, 2000, ["hips", "legL", "legR", "shinL", "shinR"])
    skin = [
        ("c", (0, 0.012, 1.32), (0, -0.002, 1.42), 0.046, 0.045),
        ("e", (0, -0.008, 1.50), (0.072, 0.09, 0.10)),
        ("e", (0, -0.04, 1.445), (0.045, 0.048, 0.042)),
        ("e", (0.073, 0.0, 1.49), (0.012, 0.02, 0.03)),
        ("e", (-0.073, 0.0, 1.49), (0.012, 0.02, 0.03)),
    ]
    part("skin", skin, 0.008, 1100, ["neck", "head"])
    for s, k in ((1, "L"), (-1, "R")):
        h = J["hand" + k]
        arm = [
            ("c", J["fore" + k] + Vector((0, 0, 0.02)), h, 0.042, 0.027),
            ("e", h + Vector((s * 0.002, -0.006, -0.045)), (0.018, 0.038, 0.05)),
            ("c", h + Vector((-s * 0.004, -0.034, -0.03)), h + Vector((-s * 0.01, -0.052, -0.075)), 0.012, 0.009),
        ]
        # Fingers lie together, a little bent.
        for i in range(3):
            y = -0.026 + i * 0.022
            arm.append(("c", h + Vector((s * 0.002, y, -0.075)), h + Vector((-s * 0.012, y, -0.125)), 0.0145, 0.011))
        part("skin", arm, 0.0062, 700, ["arm" + k, "fore" + k, "hand" + k])
    part(
        "shoes",
        [
            q
            for s, k in ((1, "L"), (-1, "R"))
            for q in (
                ("e", (s * 0.096, 0.012, 0.05), (0.042, 0.055, 0.05)),
                ("e", (s * 0.1, -0.075, 0.035), (0.045, 0.105, 0.036)),
            )
        ],
        0.009, 500, ["footL", "footR"],
    )
    part(
        "cap",
        [
            ("e", (0, 0.004, 1.548), (0.084, 0.102, 0.062)),
            ("e", (0, 0.045, 1.505), (0.078, 0.066, 0.075)),
            ("e", (0, -0.105, 1.535), (0.058, 0.055, 0.009), 0.18),
        ],
        0.008, 700, ["head"],
    )
    part(
        "mask",
        [("e", (0, -0.066, 1.462), (0.053, 0.042, 0.046)), ("e", (0, -0.05, 1.462), (0.066, 0.05, 0.022))],
        0.007, 350, ["head"],
    )
    part(
        "eyes",
        [("e", (s * 0.028, -0.0905, 1.508), (0.011, 0.006, 0.006)) for s in (1, -1)],
        0.003, 120, ["head"],
    )
    return out


def weights(v, bones):
    """Near a joint a point follows both bones."""
    d = []
    for b in bones:
        a = np.array(BONES[b][1])
        kids = [k for k in BONES if BONES[k][0] == b and k[-1] == b[-1]] if b[-1] in "LR" else []
        e = {"hips": "spine", "spine": "chest", "neck": "head"}.get(b) or (kids[0] if kids else None)
        z = np.array(BONES[e][1] if e else ENDS.get(b, a))
        ab = z - a
        t = np.clip(((v - a) @ ab) / max(ab @ ab, 1e-9), 0, 1)
        d.append(np.linalg.norm(v - (a + t[:, None] * ab), axis=1))
    d = np.array(d).T
    w = np.exp(-(d - d.min(1, keepdims=True)) / 0.022)
    # Four bones at most.
    if w.shape[1] > 4:
        low = np.sort(w, 1)[:, -4][:, None]
        w[w < low] = 0
    return w / w.sum(1, keepdims=True)


def frames(pose):
    """World matrix of every bone for turns about x, y, z in degrees."""
    out = {}
    for b, (up, at) in BONES.items():
        r = [math.radians(a) for a in pose.get(b, (0, 0, 0))]
        turn = Matrix.Rotation(r[2], 4, "Z") @ Matrix.Rotation(r[1], 4, "Y") @ Matrix.Rotation(r[0], 4, "X")
        move = Matrix.Translation(Vector(pose.get("move", (0, 0, 0)))) if up is None else Matrix.Identity(4)
        local = Matrix.Translation(at) @ turn @ Matrix.Translation(-Vector(at))
        out[b] = (out[up] if up else move) @ local
    return out


def posed(parts, pose):
    m = {k: np.array(a) for k, a in frames(pose).items()}
    out = []
    for what, v, f, bones in parts:
        w = weights(v, bones)
        h = np.c_[v, np.ones(len(v))]
        q = sum(w[:, i : i + 1] * (h @ m[b].T)[:, :3] for i, b in enumerate(bones))
        out.append((what, q, f))
    return out


# Turns about x: a limb that swings to the front (-y) has a negative angle... seen from +x.
STAND = {"armL": (0, -8, 0), "armR": (0, 8, 0), "foreL": (-14, 0, 0), "foreR": (-14, 0, 0)}
LEAN = {  # Both hands on a table in front.
    "spine": (14, 0, 0), "chest": (10, 0, 0), "head": (14, 0, 0),
    "armL": (-62, -14, 0), "armR": (-50, 12, 0), "foreL": (-22, 0, 0), "foreR": (-38, 0, 0),
}
SIT = {  # At a sewing machine.
    "move": (0, 0, -0.30),
    "spine": (6, 0, 0), "chest": (10, 0, 0), "head": (20, 0, 0),
    "legL": (-84, 5, 0), "legR": (-80, -5, 0), "shinL": (78, 0, 0), "shinR": (66, 0, 0),
    "footL": (6, 0, 0), "footR": (14, 0, 0),
    "armL": (-44, -10, 0), "armR": (-40, 10, 0), "foreL": (-52, 0, 14), "foreR": (-56, 0, -14),
}
CARRY = {
    "armL": (-30, -8, 0), "armR": (-30, 8, 0), "foreL": (-62, 0, 0), "foreR": (-62, 0, 0),
    "legL": (-18, 0, 0), "legR": (16, 0, 0), "shinR": (22, 0, 0), "shinL": (6, 0, 0),
}

"""Convex parts of a pattern piece, and the compiled helper in heal.cpp."""

import ctypes
import functools
import os
import subprocess
from pathlib import Path

import numpy as np
import shapely as sh

HERE = Path(__file__).resolve().parent
LIB = HERE.parents[1] / ".cache" / ("tv4.dll" if os.name == "nt" else "tv4.so")
ROUGH = 0.5  # mm the search outline may differ from the true one
SLACK = 0.5  # mm of overlap the search ignores and leaves to compact.py


def convex_parts(polygon):
    """Vertex lists of convex polygons that cover the piece exactly.

    Triangulate, then drop every inner edge whose removal leaves both ends convex."""
    points, index, loops, owner = [], {}, {}, {}
    for k, t in enumerate(sh.get_parts(sh.constrained_delaunay_triangles(polygon))):
        ring = sh.get_coordinates(sh.orient_polygons(t))[:3]
        loop = []
        for p in map(tuple, ring):
            if p not in index:
                index[p] = len(points)
                points.append(p)
            loop.append(index[p])
        loops[k] = loop
        for a, b in zip(loop, loop[1:] + loop[:1], strict=True):
            owner[a, b] = k

    def left(a, b, c):
        (ax, ay), (bx, by), (cx, cy) = points[a], points[b], points[c]
        return (bx - ax) * (cy - by) - (by - ay) * (cx - bx) >= -1e-9

    def span(e):
        (ax, ay), (bx, by) = points[e[0]], points[e[1]]
        return -((ax - bx) ** 2 + (ay - by) ** 2)

    for a, b in sorted(
        (e for e in owner if e[0] < e[1] and e[::-1] in owner), key=span
    ):
        k, m = owner[a, b], owner[b, a]
        if k == m:
            continue
        p, q = loops[k], loops[m]
        i, j = p.index(b), q.index(a)
        p, q = p[i:] + p[:i], q[j:] + q[:j]  # p runs b..a, q runs a..b
        if left(p[-2], a, q[1]) and left(q[-2], b, p[1]):
            loops[k] = p + q[1:-1]
            del loops[m]
            for u, v in zip(q, q[1:], strict=False):
                owner[u, v] = k
    return [np.array([points[i] for i in loop]) for loop in loops.values()]


@functools.lru_cache(4096)
def parts_of(vertices):
    """(exact, simplified) convex parts of an outline given as a tuple of points."""
    exact = sh.Polygon(vertices)
    rough = exact.simplify(ROUGH)
    if rough.geom_type != "Polygon" or not rough.is_valid or rough.is_empty:
        rough = exact
    return convex_parts(exact), convex_parts(rough)


@functools.lru_cache(1)
def library():
    source = HERE / "heal.cpp"
    if not LIB.exists() or LIB.stat().st_mtime < source.stat().st_mtime:
        LIB.parent.mkdir(exist_ok=True)
        new = LIB.with_name(f"tv4-{os.getpid()}{LIB.suffix}")
        flags = ["-std=c++17", "-O3", "-fno-math-errno", "-fno-trapping-math"]
        flags += ["-ffinite-math-only", "-fno-signed-zeros", "-fassociative-math"]
        flags += ["-static"] if os.name == "nt" else ["-fPIC"]
        line = ["c++", *flags, "-shared", str(source), "-o", str(new)]
        fast = ["-march=native"]
        if os.name == "nt":  # its stack is not aligned for the wide registers
            fast.append("-Wa,-muse-unaligned-vector-move")
        if subprocess.run([*line, *fast]).returncode:
            subprocess.run(line, check=True)
        try:
            new.replace(LIB)
        except PermissionError:  # another process has just built and loaded it
            new.unlink(missing_ok=True)
    lib = ctypes.CDLL(str(LIB))
    real, many, ints = (
        ctypes.c_double,
        ctypes.POINTER(ctypes.c_double),
        ctypes.POINTER(ctypes.c_int),
    )
    lib.tv4_new.restype = ctypes.c_void_p
    lib.tv4_new.argtypes = [
        ctypes.c_int,
        ints,
        ints,
        many,
        ints,
        ints,
        many,
        real,
        ctypes.c_longlong,
    ]
    lib.tv4_free.argtypes = [ctypes.c_void_p]
    lib.tv4_free.restype = None
    lib.tv4_rows.argtypes = [
        ctypes.c_void_p,
        ctypes.c_int,
        ints,
        many,
        real,
        ctypes.c_int,
        ints,
        many,
    ]
    lib.tv4_heal.restype = real
    lib.tv4_heal.argtypes = [
        ctypes.c_void_p,
        ctypes.c_int,
        ints,
        many,
        ints,
        ints,
        ctypes.c_char_p,
        real,
        real,
        real,
        ctypes.c_int,
    ]
    return lib


def ptr(a):
    kind = ctypes.c_double if a.dtype == np.float64 else ctypes.c_int
    return a.ctypes.data_as(ctypes.POINTER(kind))


class World:
    """All shapes of one marker inside the compiled helper."""

    def __init__(self, outlines, width, seed=1):
        self.lib, fine, rough = library(), [], []
        for v in outlines:
            a, b = parts_of(tuple(map(tuple, v)))
            fine.append(a)
            rough.append(b)
        packed = []
        for shapes in (fine, rough):
            packed.append(np.array([len(s) for s in shapes], np.int32))
            packed.append(np.array([len(p) for s in shapes for p in s], np.int32))
            packed.append(np.concatenate([p for s in shapes for p in s]).ravel())
        self.handle = self.lib.tv4_new(len(outlines), *map(ptr, packed), width, seed)

    def __del__(self):
        if getattr(self, "handle", None):
            self.lib.tv4_free(self.handle)

    def rows(self, shape, xy, reach):
        """Nearby convex parts: pieces (m, 2), normals (m, 2), gaps (m)."""
        cap = 40000
        while True:
            ij, ng = np.empty((cap, 2), np.int32), np.empty((cap, 3))
            m = self.lib.tv4_rows(
                self.handle,
                len(shape),
                ptr(shape),
                ptr(xy),
                reach,
                cap,
                ptr(ij),
                ptr(ng),
            )
            if m >= 0:
                return ij[:m], ng[:m, :2], ng[:m, 2]
            cap *= 4

    def heal(self, shape, xy, flip, kind, fixed, length, seconds, fresh=True):
        """Remove overlaps in place. Returns what is left, in mm summed over all pairs."""
        return self.lib.tv4_heal(
            self.handle, len(shape), ptr(shape), ptr(xy), ptr(flip), ptr(kind),
            fixed.astype(np.int8).tobytes(), length, SLACK, seconds, int(fresh),
        )  # fmt: skip

"""A gap between the pieces, for any algorithm.

The exam lets pieces touch, so the gap is 0 unless the user asks for one. No algorithm
knows about it: every outline grows by half the gap, the algorithm lays the grown ones
without overlap, and the true outlines go back to the same places. A piece may still
touch the edge of the cloth. core/check.py measures the gap on its own afterwards."""

import functools
import math

import numpy as np
import shapely as sh

from .check import pose

ROUND = 0.002  # mm that a rounded corner may lie inside its true circle


def grown(vertices, by, exact):
    """The outline `by` mm further out. Cut corners reach a little too far and need few
    points. `exact` never reaches too far, so that locked pieces still fit together."""
    p = sh.Polygon(vertices)
    if exact:
        steps = math.ceil(math.pi / 4 / math.acos(1 - min(1, ROUND / by)))
        p = sh.buffer(p, by, quad_segs=max(4, steps))
    else:
        p = sh.buffer(p, by, join_style="mitre", mitre_limit=1.1)
    return sh.get_coordinates(p.exterior)[:-1].tolist()


def moved(items, old, new, by):
    """The same places with other outlines. `by` is where the corner of the cloth goes."""
    out = []
    for p in items or ():
        key = p["piece_id"], p["size"]
        angle = pose(old[key], p["vertices"])
        if angle is None:
            raise ValueError(f"{key[0]} cỡ {key[1]} đã bị đổi hình.")
        sign = -1 if angle else 1
        t = np.asarray(p["vertices"], float) - sign * np.asarray(old[key], float)
        t = (t.max(0) + t.min(0)) / 2 + by
        placed = sign * np.asarray(new[key], float) + t
        out.append({**p, "vertices": placed.tolist()})
    return out


def spaced(nest_marker):
    """`nest_marker` that also keeps the `gap` of its data. Without one nothing changes."""

    @functools.wraps(nest_marker)
    def nest(data, ratio, mode, *args, **more):
        data = dict(data)
        gap = data.pop("gap", 0)
        if not gap:
            return nest_marker(data, ratio, mode, *args, **more)
        if args:
            raise TypeError("Với khoảng cách giữa các mảnh, hãy gọi tham số theo tên.")
        half = gap / 2
        exact = bool(more.get("locks"))
        true = {(p["id"], p["size"]): p["vertices"] for p in data["pieces"]}
        wide = {k: grown(v, half, exact) for k, v in true.items()}
        pieces = [{**p, "vertices": wide[p["id"], p["size"]]} for p in data["pieces"]]
        back = functools.partial(moved, old=wide, new=true, by=-half)
        for name in ("locks", "start"):
            if more.get(name):
                more[name] = moved(more[name], true, wide, half)
        if more.get("max_length"):
            more["max_length"] += gap
        if report := more.get("report"):
            more["report"] = lambda items: report(back(items) if items else items)
        data = {**data, "W": data["W"] + gap, "pieces": pieces}
        items = nest_marker(data, ratio, mode, **more)
        return back(items) if items else items

    return nest


__all__ = ["spaced"]

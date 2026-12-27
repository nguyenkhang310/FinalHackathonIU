"""Independent check of a result against sections 4, 5, 6 of the exam.

It shares no code with the solvers. Nobody loosens TOL to make a layout pass."""

from collections import Counter, defaultdict

import numpy as np
import shapely as sh

TOL = 0.01


def pose(original, placed):
    """0 or 180 when `placed` is `original` moved rigidly, otherwise None."""
    p, q = np.asarray(original, float), np.asarray(placed, float)
    if p.shape != q.shape or not np.isfinite(q).all():
        return None
    for sign, angle in ((1, 0), (-1, 180)):
        t = q - sign * p
        if np.abs(t - (t.max(0) + t.min(0)) / 2).max() <= TOL:
            return angle
    return None


def overlaps(polygons, gap=0):
    """Pairs that go more than TOL into each other, or that lie more than TOL closer
    than `gap`."""
    if len(polygons) < 2:
        return []
    if gap and gap > TOL:
        every = np.array(polygons)
        a, b = sh.STRtree(every).query(every, "dwithin", distance=gap - TOL)
    else:
        core = sh.buffer(np.array(polygons), -TOL / 2, join_style="mitre")
        a, b = sh.STRtree(core).query(core, predicate="intersects")
    return [(int(i), int(j)) for i, j in zip(a, b, strict=True) if i < j]


def marker_length(items):
    return max(x for p in items for x, _ in p["vertices"])


def check_marker(data, items, mode, angles=None, margin=None, name="Sơ đồ"):
    """Errors of one marker, and its number of kits by size."""
    errors, polys, labels = [], [], []
    low = (margin or {}).get("bottom", 0)
    high = data["W"] - (margin or {}).get("top", 0)
    gap = (margin or {}).get("gap", 0)
    patterns = {(p["id"], p["size"]): p for p in data["pieces"]}
    kits, turned, sizes = defaultdict(Counter), defaultdict(set), defaultdict(set)
    for p in items:
        key = p.get("piece_id"), p.get("size")
        label = f"{key[0]} cỡ {key[1]}, bộ {p.get('set_id')}"
        sid = p.get("set_id")
        if type(sid) is not int or key not in patterns:
            errors.append(f"{name}: {label} không có trong bộ rập hoặc sai set_id.")
            continue
        try:
            angle = pose(patterns[key]["vertices"], p.get("vertices"))
        except (TypeError, ValueError):
            angle = None
        kits[sid][key] += 1
        sizes[sid].add(key[1])
        if angle is None:
            errors.append(f"{name}: {label} bị đổi hình, lật, sai góc hoặc sai đỉnh.")
            continue
        turned[sid].add(angle)
        wanted = 0 if mode == "one_way" else None
        if mode == "free":
            wanted = (angles or {}).get(key[0])
        if wanted is not None and angle != wanted:
            errors.append(f"{name}: {label} ở {angle}°, cần {wanted}°.")
        v = np.asarray(p["vertices"], float)
        if (
            v[:, 0].min() < -TOL
            or v[:, 1].min() < low - TOL
            or v[:, 1].max() > high + TOL
        ):
            errors.append(f"{name}: {label} nằm ngoài vải hoặc lấn vào biên.")
        polys.append(sh.Polygon(v))
        labels.append(label)
    crossed = overlaps(polys)
    for i, j in crossed:
        errors.append(f"{name}: {labels[i]} chồng lên {labels[j]}.")
    for i, j in sorted({*overlaps(polys, gap)} - {*crossed}) if gap else ():
        errors.append(f"{name}: {labels[i]} cách {labels[j]} chưa đủ {gap:g} mm.")
    count = Counter()
    for sid, have in kits.items():
        if len(sizes[sid]) != 1:
            errors.append(f"{name}: bộ {sid} lẫn nhiều cỡ.")
            continue
        size = next(iter(sizes[sid]))
        count[size] += 1
        if mode == "kit_one_way" and len(turned[sid]) > 1:
            errors.append(f"{name}: bộ {sid} có chi tiết ngược chiều nhau.")
        for key, p in patterns.items():
            if key[1] == size and have[key] != p["quantity"]:
                word = "thiếu" if have[key] < p["quantity"] else "thừa"
                many = abs(have[key] - p["quantity"])
                errors.append(
                    f"{name}: bộ {sid} cỡ {size} {word} {many} chi tiết {key[0]}."
                )
    return errors, dict(count)


def validate(data, result, mode, angles=None, limits=None, margin=None):
    """All errors of an exported result. An empty list means it passes."""
    limits = limits or {}
    if not isinstance(result, dict) or set(result) != {"markers", "placements"}:
        return ["Kết quả chỉ được có markers và placements."]
    errors, items, made = [], defaultdict(list), Counter()
    fields = {"marker_id", "set_id", "size", "piece_id", "vertices"}
    for p in result["placements"]:
        if set(p) != fields:
            errors.append("placements có trường thiếu hoặc thừa.")
        items[p.get("marker_id")].append(p)
    ids = [m.get("marker_id") for m in result["markers"]]
    if len(set(ids)) != len(ids) or set(items) != set(ids):
        errors.append("marker_id bị lặp, hoặc markers và placements không khớp nhau.")
    for m in result["markers"]:
        mid, spreads = m.get("marker_id"), m.get("spreads")
        name = f"Sơ đồ {mid}"
        if set(m) != {"marker_id", "spreads"}:
            errors.append(f"{name}: markers có trường thiếu hoặc thừa.")
        if not (spreads and all(type(n) is int and n > 0 for n in spreads)):
            errors.append(f"{name}: spreads cần là các số nguyên dương.")
            continue
        if not items[mid]:
            continue
        found, count = check_marker(data, items[mid], mode, angles, margin, name)
        errors += found
        for size, n in count.items():
            made[size] += n * sum(spreads)
        if limits.get("max_layers") and max(spreads) > limits["max_layers"]:
            errors.append(f"{name}: vượt số lớp tối đa.")
        if limits.get("max_sets") and sum(count.values()) > limits["max_sets"]:
            errors.append(f"{name}: vượt số bộ tối đa.")
        try:
            length = marker_length(items[mid])
        except (KeyError, TypeError, ValueError):
            continue
        if limits.get("max_length") and length > limits["max_length"] + TOL:
            errors.append(f"{name}: dài hơn bàn cắt.")
    for size in sorted(set(made) | set(data["order"])):
        want = data["order"].get(size, 0)
        if made[size] != want:
            word = "thừa" if made[size] > want else "thiếu"
            errors.append(f"Cỡ {size} {word} {abs(made[size] - want)} sản phẩm.")
    return errors

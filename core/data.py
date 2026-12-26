"""Read the input file of the exam. Everything is in mm."""

import json
import math
import re
from pathlib import Path

import shapely as sh

SIZES = ("S", "M", "L", "XL")  # the usual ones, a file may have any others
MODES = {
    "one_way": "Tất cả 1 chiều",
    "kit_one_way": "Mỗi bộ 1 chiều",
    "free": "Tự do",
}
FINAL = Path(__file__).resolve().parents[1] / "data/final"


class DataError(ValueError):
    pass


def need(ok, message):
    if not ok:
        raise DataError(message)


def number(x):
    return type(x) in (int, float) and math.isfinite(x)


def size_rank(size):
    """Sorts sizes from small to large: XS, S, M, L, XL, 2XL, then numbers, then other
    names. The web sorts by the same rule, because kit numbers follow it."""
    name = size.strip().upper()
    if m := re.fullmatch(r"(\d*)(X*)([SML])", name):
        many, x, base = m.groups()
        if base == "M" and not many and not x:
            return 0, 0, size
        if base != "M" and (x or not many):
            steps = 1 + (int(many) if many else len(x))
            return 0, steps if base == "L" else -steps, size
    if re.fullmatch(r"\d+(\.\d+)?", name):
        return 1, float(name), size
    return 2, 0, size


def in_order(sizes):
    return sorted(sizes, key=size_rank)


def key_of(ratio):
    """The kits of a marker as a key, whatever the order of its sizes."""
    return tuple((s, ratio[s]) for s in in_order(ratio) if ratio[s])


def load(source):
    """Check the input and return it with only the sizes that are ordered."""
    d = source
    if not isinstance(d, dict):
        try:
            d = json.loads(Path(source).read_text(encoding="utf-8-sig"))
        except (OSError, ValueError) as e:
            raise DataError(f"Không đọc được tệp JSON: {e}") from e
    need(isinstance(d, dict), "Đầu vào cần là một đối tượng JSON.")
    need(number(d.get("W")) and d["W"] > 0, "W (khổ vải) phải là số dương.")
    order = d.get("order")
    need(isinstance(order, dict), "Thiếu order.")
    for s, n in order.items():
        need(s.strip(), "Có cỡ trong order chưa có tên.")
        need(type(n) is int and n >= 0, f"Số lượng cỡ {s} phải là số nguyên không âm.")
    order = {s: order[s] for s in in_order(order) if order[s]}
    need(order, "Đơn hàng chưa có sản phẩm nào.")
    need(isinstance(d.get("pieces"), list) and d["pieces"], "Thiếu pieces.")
    pieces, seen = [], set()
    for p in d["pieces"]:
        need(isinstance(p, dict), "Mỗi mục trong pieces cần là một đối tượng.")
        size = p.get("size")
        # The keys of `order` are always text, so a size written as a number is too.
        key = p.get("id"), str(size) if type(size) is int else size
        need(isinstance(key[0], str) and key[0], "Chi tiết thiếu id.")
        name = f"{key[0]} cỡ {key[1]}"
        need(isinstance(key[1], str) and key[1].strip(), f"{key[0]}: thiếu cỡ.")
        need(key not in seen, f"{name} bị lặp.")
        seen.add(key)
        q, v = p.get("quantity"), p.get("vertices")
        need(type(q) is int and q > 0, f"{name}: quantity phải là số nguyên dương.")
        need(
            isinstance(v, list)
            and len(v) >= 3
            and all(
                isinstance(a, list) and len(a) == 2 and all(map(number, a)) for a in v
            ),
            f"{name}: vertices cần ít nhất 3 đỉnh [x, y].",
        )
        poly = sh.Polygon(v)
        need(poly.is_valid and poly.area > 0, f"{name}: đường viền tự cắt hoặc rỗng.")
        if key[1] in order:
            low, high = poly.bounds[1], poly.bounds[3]
            need(high - low <= d["W"], f"{name} rộng hơn khổ vải.")
            pieces.append(dict(id=key[0], size=key[1], quantity=q, vertices=v))
    for s in order:
        need(any(p["size"] == s for p in pieces), f"Đơn có cỡ {s} nhưng thiếu rập.")
    return dict(W=d["W"], order=order, pieces=pieces)


def kit_areas(data):
    """Area of one complete kit of every ordered size, mm2."""
    out = dict.fromkeys(data["order"], 0.0)
    for p in data["pieces"]:
        out[p["size"]] += sh.Polygon(p["vertices"]).area * p["quantity"]
    return out


def sets_of(ratio):
    """Kit numbers of a marker: 1..n, all of the smallest size first."""
    return dict(enumerate((s for s in in_order(ratio) for _ in range(ratio[s])), 1))

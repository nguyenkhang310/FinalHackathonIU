"""Tạo ba tệp src/data/vai.json, tach.json và vungcam.json từ tệp đề, bằng chính bộ giải trong repo.

    .venv/bin/python slides/tools/data.py data/final/Z80252.json      # chạy ở thư mục gốc của repo

Ba tệp chứa tọa độ rập của Ban Tổ chức nên không đưa vào repo. Ai có tệp đề thì tự tạo trong khoảng một phút.
Lệnh cần trình biên dịch C++ như khi chạy bộ giải. Dùng được với tệp đề khác cùng cấu trúc.
"""

import json
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import shapely as sh
from shapely import affinity

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from algorithms.tv3_nghia import algorithm as tv3  # noqa: E402
from core.data import load  # noqa: E402

OUT = ROOT / "slides/src/data"
KITS, SEED, SECONDS = 8, 3, 49
# Ghi lại vị trí các mảnh lớn sau mỗi vòng tách. Chỉ sửa trên bản sao, mã của bộ giải giữ nguyên.
WATCH = """
  int lap = 0; bool seen = false; vector<int> kind;
  void note(double sum) {
    if (!seen) return;
    fprintf(stderr, "%d %.1f %.1f %.3f", lap, len, sum, *max_element(weight.begin(), weight.end()));
    for (int i = 0; i < n; ++i) if (!items[i].held) {
      float d = 0; for (int j = 0; j < n; ++j) d = max(d, deep[size_t(i) * n + j]);
      fprintf(stderr, " %d %.1f %.1f %d %.1f", kind[i], s.x[i], s.y[i], int((s.a[i] != 0) != items[i].flip), d);
    }
    fprintf(stderr, "\\n");
  }
"""
PATCH = [
    ("    n = int(poses.size());\n", "    n = int(poses.size());\n    for (auto &p : poses) kind.push_back(p.id);\n"),
    ("  double total() const {", WATCH + "  double total() const {"),
    ("      const double now = total();\n      old =", "      const double now = total();\n      note(now);\n      old ="),
    ("search.begin(), open.clear();\n    };", "search.begin(), open.clear();\n      ++search.lap, search.seen = true, search.note(search.total());\n    };"),
    ("    return cores;\n  }", "    search.seen = false;\n    return cores;\n  }"),
]


def middle(v):
    xs, ys = [p[0] for p in v], [p[1] for p in v]
    return (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2


def centred(v, digits=1):
    x, y = middle(v)
    return [[round(a - x, digits), round(b - y, digits)] for a, b in v]


def ratio_of(order):
    """Tám bộ chia theo đơn hàng, cỡ nào cũng có mặt nếu đủ chỗ."""
    total, ratio = sum(order.values()), {}
    for size, n in order.items():
        ratio[size] = max(1, int(KITS * n / total))
    while sum(ratio.values()) > KITS:
        ratio[max(ratio, key=ratio.get)] -= 1
    while sum(ratio.values()) < KITS:
        ratio[max(order, key=lambda s: order[s] / ratio[s])] += 1
    return ratio


def cloth(data, ratio):
    """Các bản sơ đồ ngày càng ngắn của một lượt chạy thật, một nhân."""
    types = [dict(id=p["id"], size=p["size"], v=[[round(x, 1), round(y, 1)] for x, y in p["vertices"]]) for p in data["pieces"]]
    index = {(p["id"], p["size"]): i for i, p in enumerate(data["pieces"])}
    area, seen, begin = 0, [], time.monotonic()

    def look(items):
        seen.append((time.monotonic() - begin, items))

    tv3.nest_marker(data, ratio, "free", seconds=SECONDS, report=look, workers=1, seed=SEED)
    area = sum(sh.Polygon(p["vertices"]).area * p.get("quantity", 1) * ratio.get(p["size"], 0) for p in data["pieces"])
    frames = []
    for t, items in seen:
        rows = []
        for p in items:
            k = index[p["piece_id"], p["size"]]
            v, w = data["pieces"][k]["vertices"], p["vertices"]
            half = int((v[1][0] - v[0][0]) * (w[1][0] - w[0][0]) + (v[1][1] - v[0][1]) * (w[1][1] - w[0][1]) < 0)
            s = -1 if half else 1
            rows.append([k, half, round(w[0][0] - s * v[0][0], 1), round(w[0][1] - s * v[0][1], 1)])
        long = max(x for p in items for x, _ in p["vertices"])
        frames.append(dict(t=round(t, 1), len=round(long, 1), eff=round(area / long / data["W"] * 100, 2), p=rows))
    # Trang 2 dùng bốn bản đầu và bản cuối: lấy những bản cách đều nhau về hiệu suất.
    low, high, pick = frames[0]["eff"], frames[-1]["eff"], [0]
    for share in (0.22, 0.42, 0.72):
        near = [i for i in range(pick[-1] + 1, len(frames) - 1)]
        pick.append(min(near, key=lambda i: abs(frames[i]["eff"] - low - share * (high - low))))
    return dict(W=data["W"], types=types, frames=[frames[i] for i in (*pick, len(frames) - 1)])


def apart(data, ratio):
    """Hai lần rút ngắn liền nhau của riêng các mảnh lớn, ghi lại từng vòng tách."""
    with tempfile.TemporaryDirectory() as box:
        box = Path(box)
        shutil.copytree(tv3.SOURCES["nest"].parent, box / "engine")
        file = box / "engine/apart.hpp"
        text = file.read_text("utf-8")
        for old, new in PATCH:
            assert text.count(old) == 1, f"apart.hpp đã đổi, sửa lại PATCH: {old!r}"
            text = text.replace(old, new)
        file.write_text(text, "utf-8")
        flags = [f for f in tv3.FLAGS if not f.startswith("-W")]
        subprocess.run(["c++", *flags, "-include", "cstdio", str(box / "engine/nest.cpp"), "-o", str(box / "nest")], check=True)
        rows = [p for p in data["pieces"] if ratio.get(p["size"])]
        lines = [f"{data['W']} 1e9 14 {SEED} 0", str(len(rows))]
        for p in rows:
            v = p["vertices"]
            lines.append(" ".join(map(str, [p.get("quantity", 1) * ratio[p["size"]], 1, len(v), *(c for q in v for c in q)])))
        out = subprocess.run([str(box / "nest")], input="\n".join([*lines, "0", "0"]), text=True, capture_output=True, check=True).stderr
    laps = {}
    for line in out.splitlines():
        a = line.split()
        items = [a[i : i + 5] for i in range(4, len(a), 5)]
        laps.setdefault(int(a[0]), []).append((float(a[1]), float(a[2]), float(a[3]), items))
    good = {k: v for k, v in laps.items() if v[-1][1] < 3}

    def worth(k):
        """Hai lần rút ngắn dễ xem: đủ dài để thấy, không quá dài, lúc đầu chồng rõ."""
        a, b = good[k], good[k + 1]
        return -abs(len(a) - 26) - abs(len(b) - 30) + min(a[0][1], 160) / 12 + min(b[0][1], 160) / 12

    first = max((k for k in good if k + 1 in good and len(good[k]) > 3 and len(good[k + 1]) > 3), key=worth)

    def thin(v, most=60):
        if len(v) <= most:
            return v
        return [v[round(i * (len(v) - 1) / (most - 1))] for i in range(most)]

    frames = [*thin(good[first]), *thin(good[first + 1])]
    order = [int(q[0]) for q in frames[0][3]]
    used = sorted(set(order))
    return dict(
        W=data["W"],
        types=[dict(size=rows[k]["size"], v=centred(rows[k]["vertices"])) for k in used],
        items=[used.index(k) for k in order],
        frames=[[f[0], round(f[1], 1), round(f[2], 3), [[float(x), float(y), int(a), float(d)] for _, x, y, a, d in f[3]]] for f in frames],
    )


def zone(data):
    """Vùng cấm của hai mảnh: tâm của B nằm trong vùng này thì B đè lên A."""
    big = sorted((p for p in data["pieces"]), key=lambda p: -sh.Polygon(p["vertices"]).area)
    hollow = lambda p: 1 - sh.Polygon(p["vertices"]).area / sh.Polygon(p["vertices"]).convex_hull.area  # noqa: E731
    fits = [p for p in big[: max(4, len(big) // 5)]]
    a = max(fits, key=hollow)
    b = max((p for p in fits if p["id"] != a["id"]), key=hollow, default=fits[-1])
    va, vb = centred(a["vertices"]), centred(b["vertices"])
    # Phần chồng của hai hình là tổng Minkowski của A với hình B quay ngược: hợp của các tam giác cộng tam giác.
    cut = lambda v: [t for t in sh.constrained_delaunay_triangles(sh.Polygon(v)).geoms]  # noqa: E731
    parts = []
    for s in cut(va):
        for t in cut([[-x, -y] for x, y in vb]):
            pts = [(p[0] + q[0], p[1] + q[1]) for p in s.exterior.coords[:3] for q in t.exterior.coords[:3]]
            parts.append(sh.MultiPoint(pts).convex_hull)
    whole = sh.union_all(parts)
    ring = [[round(x, 1), round(y, 1)] for x, y in sh.Polygon(whole.exterior).simplify(0.05).exterior.coords[:-1]]
    x0, y0, x1, y1 = sh.Polygon(ring).bounds
    # Khung vẽ của trang rộng 1.070, cao 800, tỷ lệ 0,68: thu nhỏ cả ba hình nếu không vừa.
    room = min(1, 1480 / (x1 - x0 + 420), 1130 / (y1 - y0 + 300))
    shrink = lambda v: [[round(x * room, 1), round(y * room, 1)] for x, y in v]  # noqa: E731
    return dict(a=shrink(va), b=shrink(vb), nfp=shrink(ring))


def main():
    data = load(json.loads(Path(sys.argv[1]).read_text("utf-8"))) if len(sys.argv) > 1 else sys.exit(__doc__)
    ratio = ratio_of(data["order"])
    print("Tỷ lệ cỡ:", ratio, flush=True)
    for name, make in (("vungcam", lambda: zone(data)), ("tach", lambda: apart(data, ratio)), ("vai", lambda: cloth(data, ratio))):
        made = make()
        (OUT / f"{name}.json").write_text(json.dumps(made, separators=(",", ":")), "utf-8")
        more = [f["eff"] for f in made["frames"]] if name == "vai" else [made["frames"][0][0], made["frames"][-1][0], len(made["frames"])] if name == "tach" else len(made["nfp"])
        print(name, more, flush=True)


main()

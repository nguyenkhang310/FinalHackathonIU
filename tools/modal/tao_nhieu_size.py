"""Tệp thử nhiều size (6, 10, 20), nội suy từ rập thật ở data/final; mọi cỡ có cùng số đỉnh.
Tên size lẫn chữ và số, không theo thứ tự. Chỉ để thử phần mềm với đơn lạ, không phải dữ liệu của đề.

  python tools/modal/tao_nhieu_size.py        # ghi .cache/nhieu-size/<tệp>-<số size>.json"""
import json
import random
from pathlib import Path

import numpy as np
import shapely as sh

REPO = Path(__file__).resolve().parents[2]
SRC, OUT = REPO / "data/final", REPO / ".cache/nhieu-size"
OUT.mkdir(parents=True, exist_ok=True)
S = ("S", "M", "L", "XL")
NAMES = {6: ["XS", "S", "M", "L", "XL", "XXL"], 10: [str(n) for n in range(36, 46)],
         20: ["XXS", "30", "XS", "31", "S", "32", "33", "M", "34", "35", "L", "36", "37", "XL", "38", "39", "XXL", "40", "3XL", "41"]}
for f in sorted(SRC.glob("*.json")):
    d = json.loads(f.read_text(encoding="utf-8-sig"))
    g = {}
    for p in d["pieces"]:
        g.setdefault(p["id"], {})[p["size"]] = p
    for n, names in NAMES.items():
        rng = random.Random(f"{f.stem}{n}")
        have = [s for s in S if s in next(iter(g.values()))]
        pos = np.linspace(-.8, 3.8, n) if len(have) == 4 else np.zeros(n)
        pieces = []
        for t, name in zip(pos, names, strict=True):
            for i, by in g.items():
                v = [np.array(by[s]["vertices"], float) for s in have]
                k = int(np.clip(np.floor(t), 0, 2)) if len(have) == 4 else 0
                w = v[k] + (v[k + 1] - v[k]) * (t - k) if len(have) == 4 else v[0] * (1 + .012 * (names.index(name) - n / 2))
                w = w - w.min(0)
                poly = sh.Polygon(w)
                if not poly.is_valid or poly.area <= 0 or np.ptp(w[:, 1]) > d["W"]:
                    w = v[k] - v[k].min(0)
                pieces.append(dict(id=i, size=name, quantity=by[have[k]]["quantity"], vertices=np.round(w, 4).tolist()))
        mid, order = (n - 1) / 2, {}
        for j, name in enumerate(names):
            bell = np.exp(-((j - mid) / (n * .35)) ** 2)
            q = rng.uniform(.6, 1.2) * bell * (240 if n == 6 else 170 if n == 10 else 110)
            order[name] = max(5, 5 * round(q / 5)) if n < 20 else max(3, round(q))
        rng.shuffle(pieces)
        keys = list(order)
        rng.shuffle(keys)
        (OUT / f"{f.stem}-{n:02}.json").write_text(json.dumps(dict(W=d["W"], order={k: order[k] for k in keys}, pieces=pieces)), encoding="utf-8")
print(len(list(OUT.glob("*.json"))), "tệp trong", OUT)

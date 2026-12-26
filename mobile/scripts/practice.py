"""Make the practice sheet of the app with the real solver, from made-up pieces.

.venv/bin/python mobile/scripts/practice.py
"""

import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from core import tickets  # noqa: E402
from core.jobs import Settings, solve_plan  # noqa: E402

SHIRT = {
    "TRUOC": (1, [[0, 0], [640, 0], [660, 90], [560, 200], [660, 310], [640, 400]]),
    "SAU": (1, [[0, 0], [650, 0], [672, 120], [680, 235], [672, 350], [650, 470]]),
    "TAY": (2, [[0, 60], [190, 0], [235, 110], [245, 210], [235, 310], [190, 420]]),
    "CO": (1, [[0, 0], [430, 0], [445, 45], [430, 90], [0, 90]]),
    "TUI": (1, [[0, 0], [130, 0], [130, 100], [115, 125], [15, 125], [0, 100]]),
}
SHIRT["TRUOC"][1].append([0, 400])
SHIRT["SAU"][1].append([0, 470])
SHIRT["TAY"][1].append([0, 360])

pieces = [
    dict(
        id=name,
        size=size,
        quantity=n,
        vertices=[[round(x * k, 2), round(y * k, 2)] for x, y in v],
    )
    for size, k in {"S": 0.94, "M": 1, "L": 1.06, "XL": 1.12}.items()
    for name, (n, v) in SHIRT.items()
]
data = dict(W=1500, order=dict(S=60, M=90, L=60, XL=30), pieces=pieces)
settings = Settings(limits=dict(max_layers=20, max_sets=6))
best = solve_plan(data, settings, 20, lambda **_: None, lambda: False)["plans"][0]
with tempfile.TemporaryDirectory() as folder:
    tickets.STORE = Path(folder)
    sheet = tickets.issue(
        "practice", "Áo mẫu", data, settings, best["result"], best["metrics"]
    )
sheet.pop("token")
rows = [
    {**p, "vertices": [[round(x, 2), round(y, 2)] for x, y in p["vertices"]]}
    for p in best["result"]["placements"]
]
sheet.update(created=0, expires=0, placements=rows)
path = ROOT / "mobile/assets/practice.json"
path.write_text(json.dumps(sheet, ensure_ascii=False, separators=(",", ":")) + "\n")
print(path.name, len(rows), "mảnh", [m["ratio"] for m in sheet["markers"]])

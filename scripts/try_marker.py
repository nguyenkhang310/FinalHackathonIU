"""Nest one marker of the final data with the inherited fixed-angle solvers. A reference, not product code.
Build them first, see baseline/README.md.
  .venv/bin/python scripts/try_marker.py Z80252 4,4,3,2 two_way 50      # kits of S,M,L,XL, mode, seconds"""

import sys, json, time
from pathlib import Path

R = Path(__file__).resolve().parents[1]
file, kits, mode, sec = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4])
sys.path.insert(0, str(R / "baseline" / mode))
from engine import geometry as G, core

real = G.require
from shapely.geometry import Polygon

d = json.load(open(R / "data/final" / (file + ".json")))
k = dict(zip(("S", "M", "L", "XL"), map(int, kits.split(","))))
area = sum(
    Polygon(p["vertices"]).area * p["quantity"] * k.get(p["size"], 0)
    for p in d["pieces"]
)
P = [
    dict(
        id=p["id"] + "|" + p["size"],
        quantity=p["quantity"] * k[p["size"]],
        vertices=p["vertices"],
    )
    for p in d["pieces"]
    if k.get(p["size"])
]


def prob(L):
    G.require = lambda ok, m: None
    try:
        q = G.Problem(dict(L=L, W=d["W"], pieces=P, rotation_mode=mode))
    finally:
        G.require = real
    return q


t0 = time.time()
ideal = area / d["W"]
best = None
log = []


def go(m, L, s, step, rounds, seed=1):
    global best
    p = prob(L)
    try:
        plan, meta = core.trial(
            p, m, seconds=s, gap=0, step=step, rounds=rounds, target=1
        )
    except Exception as e:
        log.append((m, L, type(e).__name__, str(e)[:80]))
        return False
    if not plan:
        return False
    c = G.check(p, plan, 0)
    x = max(v[0] for q in plan for v in q["vertices"])
    log.append(
        (
            m,
            L,
            round(x),
            c["valid"],
            round(time.time() - t0, 1),
            (c["errors"] or [{}])[0].get("message", "")[:60] if not c["valid"] else "",
        )
    )
    if c["valid"] and (best is None or x < best):
        best = x
        return True
    return c["valid"]


L = int(ideal * 1.45) + 500
for m in (14, 16, 17, 18, 11):
    go(m, L, 3, 3.0, 6)
end = t0 + sec
seed = 1
while time.time() < end - 3 and best:
    T = int(best - max(8, 0.012 * best) if seed < 3 else best - max(4, 0.006 * best))
    ok = go(core.LANE, T, min(end - time.time(), 9), 4.0, seed)
    seed = 1 if ok else seed + 1
print(
    file,
    kits,
    mode,
    "kits",
    sum(k.values()),
    "ideal",
    round(ideal),
    "best",
    best and round(best),
    "eff",
    best and round(100 * ideal / best, 2),
    "first",
    log[:5],
    "last",
    log[-2:],
)

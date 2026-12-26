"""Make the training data of the ratio model: our own solver nests many size ratios of
public garments. Runs on Modal, from the root of the repo:

  modal run models/ratio/data.py --folder .cache/ratio/orders --out models/ratio/markers.csv

The garments are from GarmentCodeData v2 (CC BY 4.0), in the form of
huggingface.co/datasets/obol-studio/garment-patterns. Only the first 1.5 MB of 30 of its
parts are read. No file of the contest is used."""

import csv
import json
import math
import os
import random
import sys
import time
import urllib.request
from pathlib import Path

import modal

app = modal.App("ratio-data")
SOURCE = "https://huggingface.co/datasets/obol-studio/garment-patterns/resolve/main/data/p/"
MODES = ("one_way", "kit_one_way", "free")
PRICE = 0.0000131 + 0.00000222  # USD for a core and 1 GiB, a second
small = modal.Image.debian_slim(python_version="3.12").pip_install("shapely==2.2.0", "numpy==2.5.5")
solver = None
if modal.is_local():
    ROOT = Path(__file__).resolve().parents[2]
    sys.path.insert(0, str(ROOT / "tools/modal"))
    from do_modal import (  # the same machine as every measurement
        BUILDS,
        FLAGS,
        OWN,
        image,
    )

    skip = ["**/.cache/**", "**/__pycache__/**", "**/tests/**"]
    solver = image.env({"PYTHONPATH": "/app", "TV3_WORKERS": "1"}).workdir("/app")
    for top in ("algorithms", "baseline", "core"):
        solver = solver.add_local_dir(ROOT / top, f"/app/{top}", copy=True, ignore=skip)
    solver = solver.run_commands(
        *(
            f"mkdir -p {Path(out).parent.as_posix()} && g++ {OWN.get(out, FLAGS)} {src} -o {out}"
            for out, src in BUILDS.items()
            if (ROOT / src).exists()
        )
    )


# --- Garments ----------------------------------------------------------------


def bend(a, b, curve):
    """Points between a and b. The control points are relative to the edge."""
    if not curve:
        return []
    ex, ey = b[0] - a[0], b[1] - a[1]
    kind, p, steps = curve["type"], curve["params"], [i / 8 for i in range(1, 8)]

    def at(q):
        return a[0] + q[0] * ex - q[1] * ey, a[1] + q[0] * ey + q[1] * ex

    if kind in ("quadratic", "cubic"):
        points = [a, *map(at, p), b]
        n = len(points) - 1
        mix = [[math.comb(n, i) * (1 - s) ** (n - i) * s**i for i in range(n + 1)] for s in steps]
        return [tuple(sum(m * q[k] for m, q in zip(row, points, strict=True)) for k in (0, 1)) for row in mix]
    r, large, right = p  # a circle
    d = math.hypot(ex, ey)
    r = max(r, d / 2 + 1e-9)
    h = math.sqrt(r * r - d * d / 4) * (1 if bool(large) == bool(right) else -1)
    cx, cy = (a[0] + b[0]) / 2 + h * ey / d, (a[1] + b[1]) / 2 - h * ex / d
    u = math.atan2(a[1] - cy, a[0] - cx)
    turn = (math.atan2(b[1] - cy, b[0] - cx) - u) % (2 * math.pi)
    turn -= 0 if right else 2 * math.pi
    return [(cx + r * math.cos(u + turn * s), cy + r * math.sin(u + turn * s)) for s in steps]


def panels(spec):
    """The pieces of one garment in mm, None when one of them is broken."""
    import shapely

    out = []
    for q in spec["pattern"]["panels"].values():
        corners, ring = q["vertices"], []
        for e in q["edges"]:
            a, b = (corners[i] for i in e["endpoints"])
            ring += [tuple(a), *bend(a, b, e.get("curvature"))]
        shape = shapely.Polygon(ring)
        if not shape.is_valid or shape.area < 15:
            return None
        ring = shapely.remove_repeated_points(shape, 0.05).exterior.coords[:-1]
        out.append([(10 * y, -10 * x) for x, y in ring])  # the grain runs along the cloth
    return out


def order(garment, rng):
    """An order file of four graded sizes. Equal pieces become one with a quantity."""
    import shapely

    kinds = {}
    for ring in garment:
        shape = shapely.Polygon(ring)
        key = round(shape.area / 100), round(shape.length / 10)
        kinds.setdefault(key, [ring, 0])[1] += 1
    wider, longer, pieces = rng.uniform(0.01, 0.04), rng.uniform(0.02, 0.06), []
    for i, size in enumerate(("S", "M", "L", "XL")):
        for n, (ring, count) in enumerate(kinds.values()):
            ring = [(x * (1 + longer * i), y * (1 + wider * i)) for x, y in ring]
            left, low = (min(p[k] for p in ring) for k in (0, 1))
            ring = [[round(x - left, 3), round(y - low, 3)] for x, y in ring]
            pieces.append(dict(id=f"P{n}", size=size, quantity=count, vertices=ring))
    width = rng.choice([1400, 1450, 1500, 1500, 1550, 1600, 1700])
    return dict(W=width, order=dict(S=100, M=100, L=100, XL=100), pieces=pieces)


@app.function(image=small, cpu=1, memory=1024, timeout=120)
def orders(part, want):
    ask = urllib.request.Request(f"{SOURCE}b{part:02d}_d.p.json", headers={"Range": "bytes=0-1500000"})
    text = urllib.request.urlopen(ask, timeout=60).read().decode(errors="ignore")
    read, at, rng, out = json.JSONDecoder(), 0, random.Random(part), []
    while len(out) < want:
        while at < len(text) and text[at] in "\n\r ,[":
            at += 1
        try:
            item, at = read.raw_decode(text, at)
        except ValueError:  # the end of what was read
            break
        try:
            garment = panels(item["spec"])
        except (KeyError, ZeroDivisionError, ValueError):
            continue
        if not garment or not 4 <= len(garment) <= 34:
            continue
        made = order(garment, rng)
        points = [q for p in made["pieces"] for q in p["vertices"]]
        if max(y for _, y in points) <= 0.97 * made["W"] and max(x for x, _ in points) <= 2200:
            out.append(made)
    return out


# --- Markers -----------------------------------------------------------------


@app.function(image=solver, cpu=(1, 1), memory=1024, timeout=1500, max_containers=95)
def nest(name, data, mode, jobs):
    now = time.time()
    for top in ("algorithms", "baseline", ".cache"):  # the programs are not older than the code
        for f in Path("/app", top).rglob("*"):
            if f.is_file() and ".cache" in f.parts:
                os.utime(f, (now, now))
    from core.data import load
    from core.nest import algorithm, run

    data, solve, out = load(data), algorithm("tv3_nghia"), []
    for kits, seconds in jobs:
        ratio = {s: k for s, k in zip(data["order"], kits, strict=True) if k}
        r = run(solve, data, ratio, mode, seconds=seconds)
        row = dict(file=name, mode=mode, kits="-".join(map(str, kits)), seconds=seconds)
        out.append(dict(**row, ok=r["ok"], efficiency=round(r["efficiency"], 4) if r["ok"] else 0))
    return out


def ratios(rng, count):
    seen = []
    while len(seen) < count:
        kits, some = [0] * 4, rng.sample(range(4), rng.choice([1, 2, 3, 4]))
        for _ in range(rng.choice([1, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 8])):
            kits[rng.choice(some)] += 1
        if kits not in seen:
            seen.append(kits)
    return seen


@app.local_entrypoint()
def main(folder: str, out: str, parts: int = 30, each: int = 9, count: int = 12, dollars: float = 2.6):
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    if not list(folder.glob("*.json")):
        for part, some in enumerate(orders.starmap([(b, each) for b in range(parts)])):
            for i, f in enumerate(some):
                (folder / f"b{part:02d}-{i:02d}.json").write_text(json.dumps(f))
    tasks = []
    for f in sorted(folder.glob("*.json")):
        data, rng = json.loads(f.read_text(encoding="utf-8")), random.Random(f.stem)
        per = sum(p["quantity"] for p in data["pieces"]) / 4
        for mode in rng.sample(MODES, 2):
            effort = 10 * 6 ** rng.random()  # core seconds for a hundred pieces, 10 to 60
            jobs = []
            for kits in ratios(rng, count):
                seconds = effort * sum(kits) * per / 100
                jobs.append((kits, round(min(45, max(3, seconds)), 1)))
            tasks.append((f.stem, data, mode, jobs))
    random.Random(1).shuffle(tasks)
    price = lambda some: sum(s for t in some for _, s in t[3]) * 1.3 * PRICE
    while price(tasks) > dollars:
        tasks.pop()
    print(f"{len(tasks)} cases, {sum(len(t[3]) for t in tasks)} markers, {price(tasks):.2f} USD")
    with open(out, "w", newline="", encoding="utf-8") as h:
        w = csv.DictWriter(h, "file mode kits seconds ok efficiency".split())
        w.writeheader()
        for rows in nest.starmap(tasks, order_outputs=False, return_exceptions=True):
            if isinstance(rows, Exception):
                print("FAILED", repr(rows)[:200])
                continue
            w.writerows(rows)
            h.flush()

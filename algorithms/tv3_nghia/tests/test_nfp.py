"""engine/nfp.hpp against shapely: the tables must know how deep two pieces lie in each other."""

import itertools
import shutil
import subprocess

import numpy as np
import pytest
import shapely as sh

from algorithms.tv3_nghia.algorithm import HERE
from core.data import FINAL, load

DRIVER = """
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <iostream>
#include <memory>
#include <vector>
using namespace std;
struct Point { double x, y; };
#include "nfp.hpp"
vector<Point> read() {
  int n;
  cin >> n;
  vector<Point> v(n);
  for (auto &p : v) cin >> p.x >> p.y;
  return v;
}
int main() {
  int pairs, half, turn, many;
  cin >> pairs;
  while (pairs--) {
    Tables t;
    t.add(read()), t.add(read()), t.open();
    cin >> half >> turn >> many;
    while (many--) {
      float x, y;
      cin >> x >> y;
      cout << t.depth(0, turn, 1, half != turn, x, y) << " " << t.depth(1, half != turn, 0, turn, -x, -y) << "\\n";
    }
    cout << t.get(0, 1, half).cell << "\\n";
  }
}
"""

@pytest.fixture(scope="module")
def driver(tmp_path_factory):
    if not shutil.which("c++"):
        pytest.skip("không có c++")
    box = tmp_path_factory.mktemp("nfp")
    (box / "t.cpp").write_text(DRIVER)
    line = ["c++", "-std=c++17", "-O2", "-ffast-math", "-Wall", "-Wextra", "-Werror"]
    line += ["-I", str(HERE / "engine"), str(box / "t.cpp"), "-o", str(box / "t")]
    subprocess.run(line, check=True)
    return box / "t"

def middle(v):
    v = np.asarray(v, float)
    return v - (v.max(0) + v.min(0)) / 2

def triangles(v):
    cut = sh.constrained_delaunay_triangles(sh.Polygon(v))
    return [np.array(t.exterior.coords)[:3] for t in cut.geoms]

def no_fit(a, b):
    """All d for which b + d meets a."""
    parts = [
        sh.MultiPoint((p[:, None] - q[None]).reshape(-1, 2)).convex_hull
        for p, q in itertools.product(triangles(a), triangles(b))
    ]
    return sh.union_all(parts)

def star(rng, points):
    """A random outline with dents."""
    angle = np.sort(rng.uniform(0, 2 * np.pi, points))
    far = rng.uniform(40, 260, points)
    v = np.stack([far * np.cos(angle), 0.6 * far * np.sin(angle)], 1)
    return v if sh.Polygon(v).is_valid and sh.Polygon(v).area > 2000 else star(rng, points)

def cases():
    rng = np.random.default_rng(5)
    out = [(star(rng, 5 + k), star(rng, 12 - k)) for k in range(8)]
    out.append(([[0, 0], [400, 0], [400, 30], [0, 30]], [[0, 0], [700, 0], [700, 45], [0, 45]]))
    u = [[0, 0], [300, 0], [300, 200], [210, 200], [210, 60], [90, 60], [90, 200], [0, 200]]
    out.append((u, [[0, 0], [100, 0], [100, 170], [0, 170]]))
    for file in sorted(FINAL.glob("*.json")):
        pieces = load(file)["pieces"]
        for i, j in rng.integers(len(pieces), size=(2, 2)):
            out.append((pieces[i]["vertices"], pieces[j]["vertices"]))
    return [(middle(a), middle(b)) for a, b in out]

def test_depth(driver):
    rng, text, want = np.random.default_rng(6), [], []
    for k, (a, b) in enumerate(cases()):
        half, turn = k % 2, k // 2 % 2
        region = no_fit(-a if turn else a, -b if half != turn else b)
        edge = region.boundary
        # Along the boundary, a little to both sides of it, and anywhere.
        at = [edge.interpolate(t, normalized=True) for t in rng.random(150)]
        spots = np.array([[p.x, p.y] for p in at])
        x0, y0, x1, y1 = region.bounds
        spots = np.concatenate(
            [
                spots,
                spots + rng.normal(0, 3, spots.shape),
                rng.uniform([x0 - 9, y0 - 9], [x1 + 9, y1 + 9], (150, 2)),
            ]
        )
        points = sh.points(spots)
        inside = sh.contains(region, points)
        want.append(np.where(inside, 1, -1) * sh.distance(edge, points))
        for v in (a, b):
            text.append(f"{len(v)} " + " ".join(map(str, v.ravel())))
        text.append(f"{half} {turn} {len(spots)} " + " ".join(map(str, spots.ravel())))
    text.insert(0, str(len(want)))
    done = subprocess.run([driver], input="\n".join(text), capture_output=True, text=True)
    rows = iter(done.stdout.split("\n"))
    for true in want:
        got = np.array([next(rows).split() for _ in true], float)
        cell = float(next(rows))
        assert np.array_equal(got[:, 0], got[:, 1])
        miss = np.abs(np.clip(got[:, 0], 0, None) - np.clip(true, 0, None))
        edge, near, deep = miss.reshape(3, -1)
        assert edge.mean() < 0.05 and edge.max() < 0.35 * cell
        assert near.mean() < 0.1 and near.max() < 0.8 * cell
        assert deep.mean() < 0.15 * cell and deep.max() < 1.5 * cell
        assert (got[true > cell, 0] > 0).all()
        assert (got[true < -cell, 0] < 0).all()

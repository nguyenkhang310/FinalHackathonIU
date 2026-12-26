// The fabric cut into strips across its width. Every strip keeps its free intervals. A piece
// covers [l, r] in each strip it touches, never less than its real outline, so two pieces that
// do not meet on the strips do not overlap on the fabric.
#pragma once
#include "place_exact.hpp"
#include <climits>
#include <vector>

// x is counted in whole steps of 0.01 mm: exact comparisons, and l, r only ever round outwards.
constexpr double unit = 100;
constexpr int far = INT_MAX / 4;

struct Chords {
  int rows = 0, width = 0;
  double x = 0, y = 0; // from the corner of the first strip to the pose of the piece
  std::vector<int> l, r, seq;

  // `up` lifts the piece inside its strips. An up that uses the whole rest puts its top edge on
  // a strip border, which is what a piece at the upper edge of the fabric needs.
  Chords(const Outline &o, double dy, double up) : x(-o.x0), y(up - o.y0) {
    const double h = o.y1 - o.y0 + up;
    rows = std::max(1, int(std::ceil(h / dy - 1e-9)));
    width = int(std::ceil((o.x1 - o.x0) * unit - 1e-6));
    for (int j = 0; j < rows; ++j) {
      const double low = j * dy - 1e-7, high = (j + 1) * dy + 1e-7;
      double a = 1e18, b = -1e18;
      auto take = [&](double t) { a = std::min(a, t), b = std::max(b, t); };
      Point p = o.v.back();
      p.x += x, p.y += y;
      for (Point q : o.v) {
        q.x += x, q.y += y;
        if (q.y >= low && q.y <= high)
          take(q.x);
        for (double cut : {low, high})
          if ((q.y > cut) != (p.y > cut))
            take(p.x + (q.x - p.x) * (cut - p.y) / (q.y - p.y));
        p = q;
      }
      if (a > b)
        a = 0, b = width / unit;
      l.push_back(std::max(0, int(std::floor(a * unit + 1e-6))));
      r.push_back(std::min(width, int(std::ceil(b * unit - 1e-6))));
    }
    // Look at the strips that find a collision early first.
    std::vector<char> seen(rows);
    auto add = [&](int j) {
      if (!seen[j])
        seen[j] = 1, seq.push_back(j);
    };
    int wide = 0;
    for (int j = 1; j < rows; ++j)
      if (r[j] - l[j] > r[wide] - l[wide])
        wide = j;
    add(wide), add(0), add(rows - 1);
    for (int gap = std::max(1, rows / 3); gap; gap /= 2)
      for (int j = gap / 2; j < rows; j += gap)
        add(j);
  }
};

struct Strip {
  static constexpr int most = 20;
  int n = 1, a[most], b[most]; // free intervals from left to right, the last one is open
  Strip() { a[0] = 0, b[0] = far; }
  int end() const { return a[n - 1]; }

  void occupy(int from, int to) {
    int m = 0, x[most + 2], y[most + 2];
    auto keep = [&](int u, int v) {
      if (v - u >= 100) // nothing useful fits below 1 mm
        x[m] = u, y[m++] = v;
    };
    for (int i = 0; i < n; ++i) {
      if (b[i] <= from || a[i] >= to) {
        x[m] = a[i], y[m++] = b[i];
        continue;
      }
      keep(a[i], std::min(b[i], from));
      keep(std::max(a[i], to), b[i]);
    }
    if (m > most) { // forgetting the narrowest one is always safe
      int k = 0;
      for (int i = 1; i + 1 < m; ++i)
        if (y[i] - x[i] < y[k] - x[k])
          k = i;
      for (int i = k + 1; i < m; ++i)
        x[i - 1] = x[i], y[i - 1] = y[i];
      --m;
    }
    n = m;
    std::copy(x, x + m, a), std::copy(y, y + m, b);
  }
};

using Fabric = std::vector<Strip>;

// Smallest x at which the piece fits with its first strip at `row`, or `far` once it is clear
// that x cannot stay below `bound`.
inline int firstFit(const Fabric &f, const Chords &c, int row, int bound) {
  const Strip *s = f.data() + row;
  const int k = c.rows, *l = c.l.data(), *r = c.r.data(), *seq = c.seq.data();
  int x = 0;
  for (int i = 0, ok = 0; ok < k; ++ok, i = i + 1 == k ? 0 : i + 1) {
    const int j = seq[i];
    const Strip &t = s[j];
    int g = 0;
    while (t.b[g] < x + r[j])
      ++g;
    if (t.a[g] <= x + l[j])
      continue;
    while (t.b[g] - t.a[g] < r[j] - l[j])
      ++g;
    x = t.a[g] - l[j];
    if (x >= bound)
      return far;
    ok = 0;
  }
  return x;
}

inline void occupy(Fabric &f, const Chords &c, int row, int x) {
  for (int j = 0; j < c.rows; ++j)
    f[row + j].occupy(x + c.l[j], x + c.r[j]);
}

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
  static constexpr int levels = 4;
  int need[levels]; // free widths, and for every strip the widest of them it needs at least
  std::vector<int> level;

  // `up` lifts the piece inside its strips. An up that uses the whole rest puts its top edge on
  // a strip border, which is what a piece at the upper edge of the fabric needs.
  Chords(const Outline &o, double dy, double up, int most = INT_MAX) : x(-o.x0), y(up - o.y0) {
    const double h = o.y1 - o.y0 + up;
    rows = std::clamp(int(std::ceil(h / dy - 1e-9)), 1, most);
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
    std::vector<int> wide(rows);
    for (int j = 0; j < rows; ++j)
      wide[j] = r[j] - l[j];
    std::sort(wide.begin(), wide.end());
    for (int i = 0; i < levels; ++i)
      need[i] = i ? wide[rows * i / levels] : 0;
    for (int j = 0; j < rows; ++j) {
      level.push_back(0);
      for (int i = 1; i < levels; ++i)
        if (r[j] - l[j] >= need[i])
          level[j] = i;
    }
    // Look at the strips that find a collision early first.
    std::vector<char> seen(rows);
    auto add = [&](int j) {
      if (!seen[j])
        seen[j] = 1, seq.push_back(j);
    };
    int longest = 0;
    for (int j = 1; j < rows; ++j)
      if (r[j] - l[j] > r[longest] - l[longest])
        longest = j;
    add(longest), add(0), add(rows - 1);
    for (int gap = std::max(1, rows / 3); gap; gap /= 2)
      for (int j = gap / 2; j < rows; j += gap)
        add(j);
  }
};

struct Strip {
  static constexpr int most = 20;
  // Gaps below 20 mm are given up. Hardly any piece fits there, and searching them costs most of
  // the time.
  static constexpr int narrow = 20 * int(unit);
  int n = 1, a[most], b[most]; // free intervals from left to right, the last one is open
  Strip() { a[0] = 0, b[0] = far; }
  int end() const { return a[n - 1]; }

  void occupy(int from, int to) {
    int m = 0, x[most + 2], y[most + 2];
    auto keep = [&](int u, int v) {
      if (v - u >= narrow)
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

// The wide intervals again, i-th ones of all strips side by side, for loops over many strips.
struct Layers {
  static constexpr int wide = 25 * int(unit);
  int rows = 0, used = 1;
  std::vector<int> a, b;
  void load(const Fabric &f) {
    rows = int(f.size()), used = 1;
    a.assign(rows * Strip::most, far), b.assign(rows * Strip::most, -far);
    for (int row = 0; row < rows; ++row)
      load(f, row);
  }
  void load(const Fabric &f, int row) {
    const Strip &s = f[row];
    int n = 0;
    for (int i = 0; i < s.n; ++i)
      if (s.b[i] - s.a[i] >= wide)
        a[n * rows + row] = s.a[i], b[n * rows + row] = s.b[i], ++n;
    used = std::max(used, n);
    for (; n < used; ++n)
      a[n * rows + row] = far, b[n * rows + row] = -far;
  }
};

// Smallest x at which the piece fits when its first strip is s, or `far` once it is clear that x
// cannot stay below `bound`.
inline int firstFit(const Strip *s, const Chords &c, int bound) {
  const int k = c.rows, *l = c.l.data(), *r = c.r.data(), *seq = c.seq.data();
  // The intervals chosen so far hold up to x = last, and strip `tight` is the one that ends it.
  // Past that, go straight to its next interval instead of creeping on through a lost hole.
  int x = 0, last = far, tight = 0, i = 0, j = seq[0];
  for (int ok = 0; ok < k;) {
    const Strip &t = s[j];
    int g = 0;
    while (t.b[g] < x + r[j])
      ++g;
    if (t.a[g] > x + l[j]) {
      while (t.b[g] - t.a[g] < r[j] - l[j])
        ++g;
      x = t.a[g] - l[j];
      if (x >= bound)
        return far;
      ok = 0;
      if (x > last) {
        std::swap(j, tight);
        last = s[tight].b[g] - r[tight];
        continue;
      }
    }
    if (t.b[g] - r[j] < last)
      last = t.b[g] - r[j], tight = j;
    if (j == seq[i]) {
      ++ok;
      i = i + 1 == k ? 0 : i + 1;
    }
    j = seq[i];
  }
  return x;
}

// Cloth behind a piece counts as dead up to this much per strip. More room than that is a hole
// some later piece can still use.
constexpr int deadMost = 200 * int(unit);

// No position starting at strip `row` + s can cost less than low[s]: its x plus `dead` times the
// mean cloth behind it. Runs over all s at once, which is far cheaper than firstFit and leaves
// only a few positions for it.
inline void lowerBounds(const Fabric &f, const Layers &y, const Chords &c, int row, int count, double dead,
                        int *low) {
  static std::vector<int> open[Chords::levels], end, sum;
  const int span = c.rows + count - 1;
  for (int i = 0; i < Chords::levels; ++i) {
    open[i].resize(span);
    for (int j = 0; j < span; ++j) {
      const Strip &t = f[row + j];
      int g = 0;
      while (t.b[g] - t.a[g] < c.need[i])
        ++g;
      open[i][j] = t.a[g];
    }
  }
  std::fill(low, low + count, 0);
  for (int j = 0; j < c.rows; ++j) {
    const int *a = open[c.level[j]].data() + j, l = c.l[j];
    for (int s = 0; s < count; ++s)
      low[s] = std::max(low[s], a[s] - l);
  }
  // Now with the real intervals, on a few strips that decide most.
  static std::vector<int> fit;
  fit.resize(count);
  for (int round = 0; round < 2; ++round)
    for (int i = 0; i < std::min(6, c.rows); ++i) {
      const int j = c.seq[i], l = c.l[j], r = c.r[j];
      if (r - l < Layers::wide)
        continue;
      std::fill(fit.begin(), fit.end(), far);
      int *to = fit.data();
      for (int g = 0; g < y.used; ++g) {
        const int *a = y.a.data() + g * y.rows + row + j, *b = y.b.data() + g * y.rows + row + j;
        for (int s = 0; s < count; ++s) {
          const int x = std::max(low[s], a[s] - l);
          to[s] = std::min(to[s], x + r <= b[s] ? x : far);
        }
      }
      std::copy(to, to + count, low);
    }
  if (dead <= 0)
    return;
  end.resize(span), sum.assign(count, 0);
  for (int j = 0; j < span; ++j)
    end[j] = f[row + j].end();
  for (int j = 0; j < c.rows; ++j) {
    const int *e = end.data() + j, l = c.l[j];
    for (int s = 0; s < count; ++s)
      sum[s] += std::clamp(low[s] + l - e[s], 0, deadMost);
  }
  for (int s = 0; s < count; ++s)
    low[s] += int(dead / c.rows * sum[s]);
}

inline void occupy(Fabric &f, Layers &y, const Chords &c, int row, int x) {
  for (int j = 0; j < c.rows; ++j) {
    f[row + j].occupy(x + c.l[j], x + c.r[j]);
    y.load(f, row + j);
  }
}

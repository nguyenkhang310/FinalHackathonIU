// Lists every contact of a layout for the exact finishing step in polish.py.
//
// stdin:  types, then per type: n x y ... (the original outline)
//         then rounds of: pieces reach, followed by pieces lines "type turned x y"
// stdout: per round, the number of contacts, then "i j nx ny gap" per contact: piece j
//         lies in direction (nx, ny) from piece i with this gap. Both sides of a contact
//         are convex parts, so keeping n.(dj - di) >= -gap rules out any overlap.
#include "geometry.hpp"
#include <cstdio>

struct Part {
  Poly p;
  double x0 = 1e300, x1 = -1e300, y0 = 1e300, y1 = -1e300;
};

// Largest gap over the edge directions of a, looking from a (at 0) to b (at `d`).
static double separation(const Poly &a, const Poly &b, Pt d, Pt &n) {
  double best = -1e300;
  for (size_t i = 0; i < a.size(); ++i) {
    Pt u = a[i], e = a[(i + 1) % a.size()] - u;
    double l = std::hypot(e.x, e.y);
    if (l < 1e-9)
      continue;
    Pt m{e.y / l, -e.x / l};
    double low = 1e300, base = dot(m, u) - dot(m, d);
    for (Pt v : b)
      low = std::min(low, dot(m, v));
    if (low - base > best)
      best = low - base, n = m;
  }
  return best;
}

int main() {
  int types;
  if (scanf("%d", &types) != 1)
    return 2;
  std::vector<std::vector<Part>> parts[2];
  std::vector<Pt> half;
  parts[0].resize(types), parts[1].resize(types);
  for (int t = 0; t < types; ++t) {
    int n;
    if (scanf("%d", &n) != 1 || n < 3)
      return 2;
    Poly p(n);
    double x0 = 1e300, x1 = -1e300, y0 = 1e300, y1 = -1e300;
    for (Pt &v : p) {
      if (scanf("%lf %lf", &v.x, &v.y) != 2)
        return 2;
      x0 = std::min(x0, v.x), x1 = std::max(x1, v.x), y0 = std::min(y0, v.y), y1 = std::max(y1, v.y);
    }
    if (signedArea(p) < 0)
      std::reverse(p.begin(), p.end());
    for (Pt &v : p)
      v = v - Pt{(x0 + x1) / 2, (y0 + y1) / 2};
    half.push_back({(x1 - x0) / 2, (y1 - y0) / 2});
    double whole = signedArea(p), sum = 0;
    for (Poly q : convexParts(p)) {
      sum += signedArea(q);
      for (int turned = 0; turned < 2; ++turned) {
        Part c;
        for (Pt v : q) {
          v = v * (turned ? -1.0 : 1.0);
          c.p.push_back(v);
          c.x0 = std::min(c.x0, v.x), c.x1 = std::max(c.x1, v.x);
          c.y0 = std::min(c.y0, v.y), c.y1 = std::max(c.y1, v.y);
        }
        parts[turned][t].push_back(c);
      }
    }
    if (std::fabs(sum - whole) > 1e-6 * whole + 1e-3) {
      fprintf(stderr, "type %d: parts cover %.6f of %.6f\n", t, sum, whole);
      return 3;
    }
  }
  int n;
  double reach;
  while (scanf("%d %lf", &n, &reach) == 2) {
    struct Item {
      int type, turned;
      Pt at;
    };
    std::vector<Item> items(n);
    for (Item &i : items)
      if (scanf("%d %d %lf %lf", &i.type, &i.turned, &i.at.x, &i.at.y) != 4)
        return 2;
    struct Row {
      int i, j;
      Pt n;
      double gap;
    };
    std::vector<Row> rows;
    for (int i = 0; i < n; ++i)
      for (int j = i + 1; j < n; ++j) {
        const Item &a = items[i], &b = items[j];
        Pt d = b.at - a.at;
        if (std::fabs(d.x) > half[a.type].x + half[b.type].x + reach ||
            std::fabs(d.y) > half[a.type].y + half[b.type].y + reach)
          continue;
        for (const Part &u : parts[a.turned][a.type])
          for (const Part &v : parts[b.turned][b.type]) {
            if (v.x0 + d.x > u.x1 + reach || v.x1 + d.x < u.x0 - reach ||
                v.y0 + d.y > u.y1 + reach || v.y1 + d.y < u.y0 - reach)
              continue;
            Pt m, k;
            double g = separation(u.p, v.p, d, m), h = separation(v.p, u.p, d * -1.0, k);
            if (h > g)
              g = h, m = k * -1.0;
            if (g < reach)
              rows.push_back({i, j, m, g});
          }
      }
    printf("%zu\n", rows.size());
    for (const Row &r : rows)
      printf("%d %d %.12g %.12g %.9g\n", r.i, r.j, r.n.x, r.n.y, r.gap);
    fflush(stdout);
  }
}

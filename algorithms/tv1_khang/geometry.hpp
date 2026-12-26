// Exact collision geometry for pieces that only move, or turn by 180 degrees.
//
// With fixed angles, "B overlaps A" depends only on the offset between the two pieces.
// The forbidden offsets form the no-fit polygon A + (-B). We build it once per pair, so
// that one lookup gives the exact distance needed to pull the two pieces apart.
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <vector>

struct Pt {
  double x = 0, y = 0;
};
inline Pt operator+(Pt a, Pt b) { return {a.x + b.x, a.y + b.y}; }
inline Pt operator-(Pt a, Pt b) { return {a.x - b.x, a.y - b.y}; }
inline Pt operator*(Pt a, double k) { return {a.x * k, a.y * k}; }
inline double cross(Pt a, Pt b) { return a.x * b.y - a.y * b.x; }
inline double dot(Pt a, Pt b) { return a.x * b.x + a.y * b.y; }
inline double turn(Pt a, Pt b, Pt c) { return cross(b - a, c - a); }
using Poly = std::vector<Pt>;

inline double signedArea(const Poly &p) {
  double s = 0;
  for (size_t i = 0; i < p.size(); ++i)
    s += cross(p[i], p[(i + 1) % p.size()]);
  return s / 2;
}

inline double lineDistance(Pt a, Pt b, Pt p) {
  double l = std::hypot(b.x - a.x, b.y - a.y);
  return l < 1e-12 ? std::hypot(p.x - a.x, p.y - a.y) : std::fabs(turn(a, b, p)) / l;
}

inline bool segmentsMeet(Pt a, Pt b, Pt c, Pt d) {
  double u = turn(a, b, c), v = turn(a, b, d), s = turn(c, d, a), t = turn(c, d, b);
  return ((u > 0) != (v > 0)) && ((s > 0) != (t > 0));
}

// Drop vertices while the outline moves outwards by at most `tol`. The result always
// contains the original piece, so a layout without overlaps stays without overlaps.
inline Poly simplifyOutward(Poly p, double tol) {
  auto clear = [&](Pt a, Pt b, size_t skip0, size_t skip1) {
    // The new edge a-b must not run through another part of the outline.
    size_t n = p.size();
    for (size_t k = 0; k < n; ++k) {
      size_t m = (k + 1) % n;
      if (k == skip0 || k == skip1 || m == skip0 || m == skip1)
        continue;
      if (segmentsMeet(a, b, p[k], p[m]))
        return false;
    }
    return true;
  };
  for (;;) {
    size_t n = p.size(), at = n;
    double low = tol;
    int kind = 0;
    Pt corner{};
    if (n <= 4)
      return p;
    for (size_t i = 0; i < n; ++i) {
      Pt a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n], d = p[(i + 2) % n];
      double bend = turn(a, b, c);
      if (bend <= 1e-9) { // reflex or straight: cutting it off adds area
        double e = lineDistance(a, c, b);
        if (e < low && clear(a, c, i, i)) {
          low = e, at = i, kind = 1;
        }
      } else if (turn(b, c, d) > 1e-9) { // two convex corners: extend both neighbours
        Pt u = b - a, v = c - d;
        double z = cross(u, v);
        if (z <= 1e-9)
          continue;
        double t = cross(d - a, v) / z;
        Pt q = a + u * t;
        if (t < 1 || dot(q - d, c - d) < dot(c - d, c - d))
          continue;
        double e = lineDistance(b, c, q);
        if (e < low && clear(b, q, i, (i + 1) % n) && clear(q, c, i, (i + 1) % n)) {
          low = e, at = i, kind = 2, corner = q;
        }
      }
    }
    if (!kind)
      return p;
    if (kind == 2)
      p[(at + 1) % n] = corner;
    p.erase(p.begin() + at);
  }
}

// Triangulate by ear clipping, then merge triangles while they stay convex.
inline std::vector<Poly> convexParts(const Poly &p) {
  std::vector<int> left(p.size());
  for (size_t i = 0; i < p.size(); ++i)
    left[i] = int(i);
  std::vector<std::vector<int>> parts;
  auto inside = [&](Pt a, Pt b, Pt c, Pt q) {
    return turn(a, b, q) >= -1e-9 && turn(b, c, q) >= -1e-9 && turn(c, a, q) >= -1e-9;
  };
  while (left.size() > 3) {
    size_t n = left.size(), best = n;
    double fat = -1;
    for (int loose = 0; loose < 2 && best == n; ++loose)
      for (size_t i = 0; i < n; ++i) {
        int ia = left[(i + n - 1) % n], ib = left[i], ic = left[(i + 1) % n];
        Pt a = p[ia], b = p[ib], c = p[ic];
        double z = turn(a, b, c);
        if (z <= 1e-9) {
          if (z > -1e-9) { // straight vertex, remove it
            best = i, fat = 1e18;
            break;
          }
          continue;
        }
        bool ok = true;
        for (size_t k = 0; ok && !loose && k < n; ++k) {
          int q = left[k];
          if (q != ia && q != ib && q != ic && inside(a, b, c, p[q]))
            ok = false;
        }
        double side = std::max({dot(b - a, b - a), dot(c - b, c - b), dot(a - c, a - c)});
        if (ok && z / side > fat)
          fat = z / side, best = i;
      }
    if (best == n)
      break;
    int ia = left[(best + n - 1) % n], ib = left[best], ic = left[(best + 1) % n];
    if (fat < 1e17)
      parts.push_back({ia, ib, ic});
    left.erase(left.begin() + best);
  }
  if (left.size() == 3 && turn(p[left[0]], p[left[1]], p[left[2]]) > 1e-9)
    parts.push_back(left);
  for (bool again = true; again;) {
    again = false;
    for (size_t a = 0; a < parts.size() && !again; ++a)
      for (size_t b = a + 1; b < parts.size() && !again; ++b) {
        auto &u = parts[a];
        auto &v = parts[b];
        for (size_t i = 0; i < u.size() && !again; ++i)
          for (size_t j = 0; j < v.size() && !again; ++j) {
            size_t i1 = (i + 1) % u.size(), j1 = (j + 1) % v.size();
            if (u[i] != v[j1] || u[i1] != v[j])
              continue;
            std::vector<int> w;
            for (size_t k = 0; k < u.size(); ++k)
              w.push_back(u[(i1 + k) % u.size()]);
            for (size_t k = 1; k + 1 < v.size(); ++k)
              w.push_back(v[(j1 + k) % v.size()]);
            bool convex = true;
            for (size_t k = 0; convex && k < w.size(); ++k)
              convex = turn(p[w[k]], p[w[(k + 1) % w.size()]], p[w[(k + 2) % w.size()]]) > -1e-9;
            if (convex) {
              u = w;
              parts.erase(parts.begin() + b);
              again = true;
            }
          }
      }
  }
  std::vector<Poly> out;
  for (auto &q : parts) {
    Poly r;
    for (int i : q)
      r.push_back(p[i]);
    out.push_back(r);
  }
  return out;
}

inline Poly minkowskiConvex(const Poly &a, const Poly &b) {
  auto low = [](const Poly &p) {
    size_t k = 0;
    for (size_t i = 1; i < p.size(); ++i)
      if (p[i].y < p[k].y || (p[i].y == p[k].y && p[i].x < p[k].x))
        k = i;
    return k;
  };
  size_t i0 = low(a), j0 = low(b), i = 0, j = 0, n = a.size(), m = b.size();
  Poly out;
  while (i < n || j < m) {
    Pt p = a[(i0 + i) % n], q = b[(j0 + j) % m];
    out.push_back(p + q);
    Pt u = a[(i0 + i + 1) % n] - p, v = b[(j0 + j + 1) % m] - q;
    double z = cross(u, v);
    if (j >= m || (i < n && z > 1e-9))
      ++i;
    else if (i >= n || z < -1e-9)
      ++j;
    else
      ++i, ++j;
  }
  return out;
}

typedef float V4 __attribute__((vector_size(16)));
typedef int32_t I4 __attribute__((vector_size(16)));

struct Segment {
  Pt a, b;
};

// The outline of a no-fit polygon, holes included, packed four segments at a time.
struct Outline {
  struct Block {
    V4 ax, ay, dx, dy, inv, by, slope, low, high;
    // Where the segment has height ry above its start. An almost level segment magnifies
    // rounding errors, so the answer is kept within its ends.
    V4 crossing(V4 ry) const {
      V4 x = ry * slope;
      x = x > low ? x : low;
      return x < high ? x : high;
    }
  };
  std::vector<Block> blocks;
  std::vector<Segment> exact;
  float x0 = 0, x1 = 0, y0 = 0, y1 = 0;

  // Signed depth at the middle of every cell of a coarse grid. Depth changes by at most
  // the distance moved, so one lookup bounds it: value - reach <= depth <= value + reach.
  static constexpr int kGrid = 64;
  std::vector<float> field;
  int nx = 0, ny = 0;
  float cell = 1, perCell = 1, reach = 0;

  void sample() {
    const float w = x1 - x0, h = y1 - y0;
    cell = std::max(std::max(w, h) / kGrid, 0.5f), perCell = 1 / cell;
    nx = int(w * perCell) + 1, ny = int(h * perCell) + 1;
    field.resize(size_t(nx) * ny);
    for (int j = 0; j < ny; ++j)
      for (int i = 0; i < nx; ++i)
        field[size_t(j) * nx + i] = signedDepth(x0 + (i + 0.5f) * cell, y0 + (j + 0.5f) * cell);
    reach = 0.7072f * cell + 1e-3f;
  }
  // Signed depth near (px, py), at most `reach` away from the true one.
  float rough(float px, float py) const {
    if (px <= x0 || px >= x1 || py <= y0 || py >= y1)
      return -1e30f;
    const int i = std::min(nx - 1, int((px - x0) * perCell));
    const int j = std::min(ny - 1, int((py - y0) * perCell));
    return field[size_t(j) * nx + i];
  }

  // Neighbouring segments meet in one point, but their ends were computed separately. Give
  // both the same coordinates, else a test at exactly that height counts one crossing twice.
  void weld() {
    std::vector<Pt *> ends;
    for (Segment &s : exact)
      ends.push_back(&s.a), ends.push_back(&s.b);
    std::sort(ends.begin(), ends.end(), [](Pt *a, Pt *b) { return a->x < b->x; });
    for (size_t i = 0; i < ends.size(); ++i)
      for (size_t j = i + 1; j < ends.size() && ends[j]->x - ends[i]->x < 1e-4; ++j)
        if (std::fabs(ends[j]->y - ends[i]->y) < 1e-4)
          *ends[j] = *ends[i];
  }

  void pack() {
    x0 = y0 = 1e30f, x1 = y1 = -1e30f;
    blocks.assign((exact.size() + 3) / 4, {});
    for (size_t i = 0; i < blocks.size() * 4; ++i) {
      Block &b = blocks[i / 4];
      int k = i % 4;
      // Padding repeats a segment as a single point: no crossing, same distance.
      const bool pad = i >= exact.size();
      Segment s = exact[pad ? exact.size() - 1 : i];
      if (pad)
        s.b = s.a;
      Pt d = s.b - s.a;
      b.ax[k] = float(s.a.x), b.ay[k] = float(s.a.y), b.by[k] = float(s.b.y);
      if (pad)
        b.by[k] = b.ay[k];
      b.dx[k] = float(d.x), b.dy[k] = float(d.y);
      double l = dot(d, d);
      b.inv[k] = l > 1e-18 ? float(1 / l) : 0;
      b.low[k] = std::min(0.f, b.dx[k]), b.high[k] = std::max(0.f, b.dx[k]);
      b.slope[k] = std::fabs(d.y) > 1e-12 ? float(d.x / d.y) : 0;
      x0 = std::min({x0, float(s.a.x), float(s.b.x)});
      x1 = std::max({x1, float(s.a.x), float(s.b.x)});
      y0 = std::min({y0, float(s.a.y), float(s.b.y)});
      y1 = std::max({y1, float(s.a.y), float(s.b.y)});
    }
  }

  // Shortest move that separates the pair, 0 when they do not overlap.
  float depth(float px, float py) const {
    if (px <= x0 || px >= x1 || py <= y0 || py >= y1)
      return 0;
    return std::max(0.f, signedDepth(px, py));
  }
  // The same, but minus the distance to the outline when they do not overlap.
  float signedDepth(float px, float py) const {
    V4 qx = {px, px, px, px}, qy = {py, py, py, py};
    V4 best = {1e30f, 1e30f, 1e30f, 1e30f}, zero = {}, one = {1, 1, 1, 1};
    I4 odd = {};
    for (const Block &b : blocks) {
      V4 rx = qx - b.ax, ry = qy - b.ay;
      odd ^= ((b.ay > qy) != (b.by > qy)) & (rx < b.crossing(ry));
      V4 t = (rx * b.dx + ry * b.dy) * b.inv;
      t = t > zero ? t : zero;
      t = t < one ? t : one;
      rx -= t * b.dx, ry -= t * b.dy;
      V4 d = rx * rx + ry * ry;
      best = d < best ? d : best;
    }
    const float d = std::sqrt(std::min(std::min(best[0], best[1]), std::min(best[2], best[3])));
    return (odd[0] ^ odd[1] ^ odd[2] ^ odd[3]) & 1 ? d : -d;
  }

  // The shortest separating move itself.
  bool push(float px, float py, float &ux, float &uy) const {
    if (px <= x0 || px >= x1 || py <= y0 || py >= y1)
      return false;
    V4 qx = {px, px, px, px}, qy = {py, py, py, py};
    V4 best = {1e30f, 1e30f, 1e30f, 1e30f}, bx = {}, by = {}, zero = {}, one = {1, 1, 1, 1};
    I4 odd = {};
    for (const Block &b : blocks) {
      V4 rx = qx - b.ax, ry = qy - b.ay;
      odd ^= ((b.ay > qy) != (b.by > qy)) & (rx < b.crossing(ry));
      V4 t = (rx * b.dx + ry * b.dy) * b.inv;
      t = t > zero ? t : zero;
      t = t < one ? t : one;
      rx -= t * b.dx, ry -= t * b.dy;
      V4 d = rx * rx + ry * ry;
      I4 near = d < best;
      best = near ? d : best, bx = near ? rx : bx, by = near ? ry : by;
    }
    if (!((odd[0] ^ odd[1] ^ odd[2] ^ odd[3]) & 1))
      return false;
    int k = 0;
    for (int i = 1; i < 4; ++i)
      if (best[i] < best[k])
        k = i;
    ux = -bx[k], uy = -by[k];
    return true;
  }

  // The same in double precision, with the push that separates the pair.
  double depthExact(Pt q, Pt *push = nullptr) const {
    if (exact.empty())
      return 0;
    bool in = false;
    double best = 1e300;
    for (const Segment &s : exact) {
      if ((s.a.y > q.y) != (s.b.y > q.y) &&
          q.x < s.a.x + (q.y - s.a.y) * (s.b.x - s.a.x) / (s.b.y - s.a.y))
        in = !in;
      Pt d = s.b - s.a, r = q - s.a;
      double l = dot(d, d), t = l > 0 ? std::clamp(dot(r, d) / l, 0., 1.) : 0;
      r = r - d * t;
      if (dot(r, r) < best) {
        best = dot(r, r);
        if (push)
          *push = r * -1.0;
      }
    }
    return in ? std::sqrt(best) : 0;
  }
};

// Outline of the union of A_i + B_j over all convex parts.
inline Outline outlineOf(const std::vector<Poly> &a, const std::vector<Poly> &b) {
  struct Side {
    double nx, ny, c; // positive inside
  };
  struct Convex {
    Poly p;
    std::vector<Side> sides;
    double x0, x1, y0, y1;
  };
  std::vector<Convex> all;
  for (const Poly &u : a)
    for (const Poly &v : b) {
      Convex c{minkowskiConvex(u, v), {}, 1e300, -1e300, 1e300, -1e300};
      for (size_t i = 0; i < c.p.size(); ++i) {
        Pt w = c.p[(i + 1) % c.p.size()] - c.p[i];
        double l = std::hypot(w.x, w.y);
        if (l >= 1e-9)
          c.sides.push_back({-w.y / l, w.x / l, (w.y * c.p[i].x - w.x * c.p[i].y) / l});
      }
      for (Pt q : c.p) {
        c.x0 = std::min(c.x0, q.x), c.x1 = std::max(c.x1, q.x);
        c.y0 = std::min(c.y0, q.y), c.y1 = std::max(c.y1, q.y);
      }
      all.push_back(std::move(c));
    }
  // Large parts hide the most, so look at them first.
  auto size = [](const Convex &c) { return (c.x1 - c.x0) * (c.y1 - c.y0); };
  std::sort(all.begin(), all.end(), [&](auto &u, auto &v) { return size(u) > size(v); });
  const double eps = 1e-7;
  Outline out;
  std::vector<std::pair<double, double>> cover;
  size_t last = 0; // the part that hid the previous edge often hides the next one
  for (size_t k = 0; k < all.size(); ++k)
    for (size_t e = 0; e < all[k].p.size(); ++e) {
      const Pt s = all[k].p[e], t = all[k].p[(e + 1) % all[k].p.size()], d = t - s;
      const double len = std::hypot(d.x, d.y);
      if (len < 1e-9)
        continue;
      cover.clear();
      const double lx = std::min(s.x, t.x) - eps, hx = std::max(s.x, t.x) + eps;
      const double ly = std::min(s.y, t.y) - eps, hy = std::max(s.y, t.y) + eps;
      bool hidden = false;
      for (size_t n = 0; n <= all.size() && !hidden; ++n) {
        const size_t l = n ? n - 1 : last;
        if (n && l == last)
          continue;
        const Convex &c = all[l];
        if (hx < c.x0 || lx > c.x1 || hy < c.y0 || ly > c.y1 || l == k)
          continue;
        double from = 0, to = 1;
        for (const Side &w : c.sides) {
          const double g = w.nx * s.x + w.ny * s.y + w.c, h = w.nx * t.x + w.ny * t.y + w.c;
          if (std::fabs(g) <= eps && std::fabs(h) <= eps) {
            // On the same line. A twin edge counts once, a facing edge is interior.
            if (w.ny * d.x - w.nx * d.y > 0 && l > k)
              from = 2;
            continue;
          }
          if (g <= 0 && h <= 0)
            from = 2;
          else if (g < 0)
            from = std::max(from, g / (g - h));
          else if (h < 0)
            to = std::min(to, g / (g - h));
          if (from >= to)
            break;
        }
        if (from < to)
          cover.push_back({from, to});
        hidden = from <= 0 && to >= 1;
        if (hidden)
          last = l;
      }
      if (hidden)
        continue;
      std::sort(cover.begin(), cover.end());
      double at = 0;
      auto keep = [&](double u, double v) {
        if ((v - u) * len > 1e-9)
          out.exact.push_back({s + d * u, s + d * v});
      };
      for (auto [u, v] : cover) {
        if (u > at)
          keep(at, u);
        at = std::max(at, v);
      }
      if (at < 1)
        keep(at, 1);
    }
  if (!out.exact.empty())
    out.weld(), out.pack(), out.sample();
  return out;
}

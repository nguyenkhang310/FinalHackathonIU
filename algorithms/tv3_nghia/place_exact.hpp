// Real outlines: how far a piece can slide along an axis before it touches another one, and
// the final check of a layout. The strips never see a cavity or a slanted edge exactly, so
// sliding on the outlines wins back what they lose.
#pragma once
#include <algorithm>
#include <cmath>
#include <vector>

struct Point {
  double x, y;
};

// Edges that face the low side and the high side of an axis. u runs along the slide, v across.
struct Edge {
  double v0, v1, u0, u1; // v0 < v1
  double low, high, slope;
  Edge(double v0, double v1, double u0, double u1)
      : v0(v0), v1(v1), u0(u0), u1(u1), low(std::min(u0, u1)), high(std::max(u0, u1)),
        slope((u1 - u0) / (v1 - v0)) {}
};
struct Facing {
  std::vector<Edge> low, high;
};

struct Outline {
  std::vector<Point> v;
  double x0, y0, x1, y1;
  Point inner; // a point well inside, catches two pieces lying exactly on each other
  Facing along[2]; // slides in x, slides in y
};

inline double signedArea(const std::vector<Point> &v) {
  double a = 0;
  for (size_t i = 0, j = v.size() - 1; i < v.size(); j = i++)
    a += v[j].x * v[i].y - v[i].x * v[j].y;
  return a / 2;
}

inline double segmentDistance(Point q, Point a, Point b) {
  const double dx = b.x - a.x, dy = b.y - a.y, d = dx * dx + dy * dy;
  const double t = d > 0 ? std::clamp(((q.x - a.x) * dx + (q.y - a.y) * dy) / d, 0., 1.) : 0;
  return std::hypot(q.x - a.x - t * dx, q.y - a.y - t * dy);
}

// Depth of q inside the outline, or 0 when it is outside.
inline double depth(const std::vector<Point> &v, Point q) {
  bool in = false;
  double d = 1e18;
  for (size_t i = 0, j = v.size() - 1; i < v.size(); j = i++) {
    const Point &a = v[j], &b = v[i];
    if ((a.y > q.y) != (b.y > q.y) && q.x < a.x + (b.x - a.x) * (q.y - a.y) / (b.y - a.y))
      in = !in;
    d = std::min(d, segmentDistance(q, a, b));
  }
  return in ? d : 0;
}

inline Outline makeOutline(std::vector<Point> v) {
  if (signedArea(v) < 0)
    std::reverse(v.begin(), v.end());
  Outline o{v, 1e18, 1e18, -1e18, -1e18, {0, 0}, {}};
  for (Point p : v) {
    o.x0 = std::min(o.x0, p.x), o.x1 = std::max(o.x1, p.x);
    o.y0 = std::min(o.y0, p.y), o.y1 = std::max(o.y1, p.y);
  }
  // Counterclockwise: edges going down close the low x side, edges going right the low y side.
  for (size_t i = 0, j = v.size() - 1; i < v.size(); j = i++) {
    const Point a = v[j], b = v[i];
    if (b.y < a.y)
      o.along[0].low.push_back({b.y, a.y, b.x, a.x});
    if (b.y > a.y)
      o.along[0].high.push_back({a.y, b.y, a.x, b.x});
    if (b.x > a.x)
      o.along[1].low.push_back({a.x, b.x, a.y, b.y});
    if (b.x < a.x)
      o.along[1].high.push_back({b.x, a.x, b.y, a.y});
  }
  for (Facing &f : o.along)
    for (auto *side : {&f.low, &f.high})
      std::sort(side->begin(), side->end(), [](const Edge &p, const Edge &q) { return p.v0 < q.v0; });
  double best = -1;
  for (int i = 1; i < 12; ++i)
    for (int j = 1; j < 12; ++j) {
      const Point q{o.x0 + (o.x1 - o.x0) * i / 12, o.y0 + (o.y1 - o.y0) * j / 12};
      const double d = depth(v, q);
      if (d > best)
        best = d, o.inner = q;
    }
  return o;
}

struct Placed {
  int type, half;
  double x, y;
};

// Longest move of b towards low u that does not run into a, at most `most`. (du, dv) is the
// offset of b relative to a. A contact counts as 0 even when rounding made it slightly negative.
inline double slide(const Facing &a, const Facing &b, double du, double dv, double most) {
  constexpr double thin = 1e-5, touch = .01;
  for (const Edge &p : a.high)
    for (const Edge &q : b.low) {
      if (q.v0 + dv > p.v1 - thin)
        break;
      const double nearest = q.low + du - p.high;
      if (nearest >= most || q.high + du - p.low < -touch)
        continue;
      const double lo = std::max(p.v0, q.v0 + dv), hi = std::min(p.v1, q.v1 + dv);
      if (hi - lo < thin)
        continue;
      const double base = q.u0 + du - p.u0;
      const double g0 = base + q.slope * (lo - dv - q.v0) - p.slope * (lo - p.v0);
      const double g1 = base + q.slope * (hi - dv - q.v0) - p.slope * (hi - p.v0);
      const double g = std::min(g0, g1);
      if (std::max(g0, g1) >= -touch && g < most)
        most = std::max(g, 0.);
    }
  return most;
}

// True when two outlines go no deeper than tol into each other.
inline bool apart(const Outline &a, Placed p, const Outline &b, Placed q, double tol) {
  const double dx = q.x - p.x, dy = q.y - p.y;
  if (a.x1 <= b.x0 + dx + tol || b.x1 + dx <= a.x0 + tol || a.y1 <= b.y0 + dy + tol ||
      b.y1 + dy <= a.y0 + tol)
    return true;
  std::vector<Point> w = b.v;
  for (Point &t : w)
    t.x += dx, t.y += dy;
  auto deep = [&](const std::vector<Point> &v, Point t) { return depth(v, t) > tol; };
  if (deep(a.v, {b.inner.x + dx, b.inner.y + dy}) || deep(w, a.inner))
    return false;
  for (Point t : w)
    if (t.x > a.x0 && t.x < a.x1 && t.y > a.y0 && t.y < a.y1 && deep(a.v, t))
      return false;
  for (Point t : a.v)
    if (t.x > b.x0 + dx && t.x < b.x1 + dx && t.y > b.y0 + dy && t.y < b.y1 + dy && deep(w, t))
      return false;
  // Two edges crossing with all four ends clearly on both sides go deep into each other.
  for (size_t i = 0, k = a.v.size() - 1; i < a.v.size(); k = i++) {
    const Point s = a.v[k], e = a.v[i];
    const double ex = e.x - s.x, ey = e.y - s.y, el = std::hypot(ex, ey);
    for (size_t j = 0, m = w.size() - 1; j < w.size(); m = j++) {
      const Point t = w[m], f = w[j];
      const double c = ex * (t.y - s.y) - ey * (t.x - s.x), d = ex * (f.y - s.y) - ey * (f.x - s.x);
      if ((c > 0) == (d > 0) || std::min(std::abs(c), std::abs(d)) <= tol * el)
        continue;
      const double fx = f.x - t.x, fy = f.y - t.y, fl = std::hypot(fx, fy);
      const double g = fx * (s.y - t.y) - fy * (s.x - t.x), h = fx * (e.y - t.y) - fy * (e.x - t.x);
      if ((g > 0) != (h > 0) && std::min(std::abs(g), std::abs(h)) > tol * fl)
        return false;
    }
  }
  return true;
}

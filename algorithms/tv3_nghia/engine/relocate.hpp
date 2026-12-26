// Nonlinear repair for polygonal layouts. Candidate layouts may overlap.
// Only save an exact fit on the original sheet, then recheck it in Python.
using V = compaction::Vector2;
using B = compaction::Body;
struct RepairFit : compaction::Squeeze {
  // Edges of every piece at its current pose, one array per number so that the compiler
  // can test several edges at once. Refreshed after every continuous update.
  struct Edges {
    vector<double> x, y, dx, dy, ey, r2, slope, lowX, highX, lowY, highY;
    bool ready = false;
    void resize(int n) {
      for (auto *q : {&x, &y, &dx, &dy, &ey, &r2, &slope, &lowX, &highX, &lowY, &highY})
        q->resize(n);
    }
  };
  vector<Edges> edges;
  Edges near, side; // the few edges that face the other piece
  vector<double> gap2, cut;
  bool linearize(double pad) {
    edges.resize(v.size());
    for (auto &group : edges)
      group.ready = false;
    return sweep(pad,
                 [this](int i, int j, double range) { nearest(i, j, range); });
  }
  void load(const B &b, Edges &e) const {
    const int n = b.pts.size();
    e.resize(n);
    auto p = b.pts.back();
    for (int k = 0; k < n; k++) {
      auto q = b.pts[k], d = q - p;
      e.x[k] = p.x, e.y[k] = p.y, e.dx[k] = d.x, e.dy[k] = d.y, e.ey[k] = q.y;
      e.r2[k] = 1 / max(1e-18, norm2(d));
      e.slope[k] = d.y == 0 ? 0. : d.x / d.y;
      e.lowX[k] = min(p.x, q.x), e.highX[k] = max(p.x, q.x);
      e.lowY[k] = min(p.y, q.y), e.highY[k] = max(p.y, q.y);
      p = q;
    }
    e.ready = true;
  }
  // Squared distance from p to the closest of the first n edges, and the point there.
  double closest(const Edges &e, int n, V p, V &hit) {
    if (int(gap2.size()) < n)
      gap2.resize(n), cut.resize(n);
    const double *x = e.x.data(), *y = e.y.data(), *dx = e.dx.data(), *dy = e.dy.data(), *r2 = e.r2.data();
    double *g = gap2.data(), *c = cut.data(), best = 1e18;
    for (int k = 0; k < n; k++) {
      const double u = p.x - x[k], w = p.y - y[k];
      const double t = min(1., max(0., (u * dx[k] + w * dy[k]) * r2[k]));
      const double a = u - t * dx[k], b = w - t * dy[k];
      c[k] = t;
      g[k] = a * a + b * b;
    }
    for (int k = 0; k < n; k++)
      best = min(best, g[k]);
    for (int k = 0; k < n; k++)
      if (g[k] <= best) {
        hit = {x[k] + c[k] * dx[k], y[k] + c[k] * dy[k]};
        break;
      }
    return best;
  }
  void nearest(int i, int j, double pad) {
    const auto &a = v[i];
    auto &b = v[j];
    const int n = b.pts.size();
    auto &e = edges[j];
    if (!e.ready)
      load(b, e);
    const double x0 = max(a.low.x, b.low.x - pad), x1 = min(a.high.x, b.high.x + pad);
    const double y0 = max(a.low.y, b.low.y - pad), y1 = min(a.high.y, b.high.y + pad);
    // The parity test needs the edges to the right of the common region, the distance
    // test the edges within the pad.
    if (int(near.x.size()) < n)
      near.resize(n), side.resize(n);
    int nears = -1, sides = 0;
    for (auto p : a.pts) {
      if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1)
        continue;
      if (nears < 0) {
        nears = 0;
        for (int k = 0; k < n; k++) {
          if (e.highY[k] < y0 - pad || e.lowY[k] > y1 + pad || e.highX[k] < x0 - pad)
            continue;
          if (e.highY[k] >= y0 && e.lowY[k] <= y1) {
            side.x[sides] = e.x[k], side.y[sides] = e.y[k], side.ey[sides] = e.ey[k];
            side.slope[sides++] = e.slope[k];
          }
          if (e.lowX[k] <= x1 + pad) {
            near.x[nears] = e.x[k], near.y[nears] = e.y[k], near.dx[nears] = e.dx[k];
            near.dy[nears] = e.dy[k], near.r2[nears++] = e.r2[k];
          }
        }
      }
      int crossings = 0;
      const double *sx = side.x.data(), *sy = side.y.data(), *se = side.ey.data(), *ss = side.slope.data();
      for (int k = 0; k < sides; k++)
        crossings += int(((sy[k] > p.y) != (se[k] > p.y)) & (p.x - sx[k] < (p.y - sy[k]) * ss[k]));
      const bool inside = crossings & 1;
      V hit{0, 0};
      double dist = closest(near, nears, p, hit);
      if (dist > pad * pad) {
        if (!inside)
          continue;
        dist = closest(e, n, p, hit); // deep inside, the nearest edge may be anywhere
      }
      const double d = sqrt(max(1e-20, dist)) * (inside ? -1. : 1.);
      add(i, j, p, hit, (p - hit) * (1 / d), clearance - d);
    }
  }
};
// Contacts are measured at vertices. A long thin strip can lie across another piece
// with all of its corners outside, so the loss would read zero. Add collinear points
// on the long edges of thin types. The outline itself does not change.
vector<Shape> denseShapes;
void densify() {
  denseShapes = shapes;
  auto thickness = [](const Shape &s) {
    double around = 0;
    Point p = s.v.back();
    for (auto q : s.v) {
      around += hypot(q.x - p.x, q.y - p.y);
      p = q;
    }
    return 2 * s.area / around;
  };
  double thin = inf;
  for (auto &s : shapes)
    if (s.v.size() > 2)
      thin = min(thin, thickness(s));
  for (auto &s : denseShapes) {
    if (s.v.size() < 3 || thickness(s) > 45)
      continue;
    double step = max(9., .8 * thin), around = 0;
    Point p = s.v.back();
    for (auto q : s.v) {
      around += hypot(q.x - p.x, q.y - p.y);
      p = q;
    }
    step = max(step, around / 80);
    vector<Point> fine;
    p = s.v.back();
    for (auto q : s.v) {
      int parts = max(1, int(ceil(hypot(q.x - p.x, q.y - p.y) / step)));
      for (int k = 1; k < parts; ++k)
        fine.push_back({p.x + (q.x - p.x) * k / parts, p.y + (q.y - p.y) * k / parts});
      fine.push_back(q);
      p = q;
    }
    s.v = std::move(fine);
  }
}
// The gap arrives .01 mm wider than asked for. Aim close to the real one, the pieces of a row then
// win back up to a millimetre. Whatever saveFit() accepts keeps 1.0005 mm where 1 mm is asked.
static constexpr double aim = -.0085, wall = .0015, miss = .001;
RepairFit startFit(const Layout &pl, double cloth = 0) {
  auto &source = denseShapes.empty() ? shapes : denseShapes;
  RepairFit a;
  a.locked = 0;
  a.width = (cloth > 0 ? cloth : W) - 2 * R;
  a.clearance = 2 * R + aim;
  a.margin = wall;
  a.len = L - 2 * R;
  a.v.reserve(pl.poses.size());
  for (auto p : pl.poses)
    a.v.emplace_back(source[p.id], p);
  return a;
}
bool saveFit(RepairFit &a, Layout &pl) {
  if (a.violation >= miss)
    return false;
  // A final pass through the common exact predicates protects against
  // numerical differences from the cached polygon traversal.
  if (!static_cast<compaction::Squeeze &>(a).linearize(a.clearance + 1.) ||
      a.violation >= miss || a.crosses())
    return false;
  pl.used = 0;
  for (int i = 0; i < int(a.v.size()); i++) {
    auto &b = a.v[i];
    auto p = b.c - b.rotate(b.off);
    pl.poses[i] = {b.id, b.a, p.x, p.y};
    pl.used = max(pl.used, b.high.x + 2 * R);
  }
  return true;
}
// Track the least-squares residual at full sheet size. Extrapolate short
// successful steps, recompute contacts, and keep the best actual poses.
double smooth(RepairFit &a, Layout &pl, int rounds) {
  double width = a.width, len = a.len;
  double x = max(len, pl.used - 2 * R), y = width;
  for (auto &b : a.v) {
    b.position();
    y = max(y, b.high.y);
  }
  double best = inf;
  int stalled = 0;
  RepairFit found;
  for (int t = 0; t < rounds && !expired(); t++) {
    a.len = max(len, x * .991);
    a.width = max(width, y * .98);
    if (!a.linearize(t < 2 ? 18 : 8))
      break;
    if (a.len == len && a.width == width) {
      if (saveFit(a, pl))
        return 0;
      if (a.total == 0)
        break;
      if (a.total < best) {
        if (a.total < best * .95)
          stalled = 0;
        else
          stalled++;
        best = a.total;
        found = a;
      } else
        stalled++;
      if (stalled >= 4)
        break;
    }
    a.weight = (x > len || y > width) ? .004 : (a.total > 30 ? .001 : 0);
    vector<V> p;
    vector<double> ang;
    for (auto &b : a.v) {
      p.push_back(b.c);
      ang.push_back(b.a);
    }
    a.newton(20, 40, 1 - a.len / x, 1 - a.width / y, .01);
    if (x == len && y == width && t > 0 && a.total > .2 && a.total < 5000) {
      double maxChange = 0;
      for (int i = 0; i < int(a.v.size()); i++) {
        auto &b = a.v[i];
        maxChange = max(maxChange, sqrt(compaction::norm2(b.c - p[i])) +
                                       abs(b.a - ang[i]) * b.scale);
      }
      double factor = min(1.4, 2. / (maxChange + 1e-6));
      for (int i = 0; i < int(a.v.size()); i++) {
        auto &b = a.v[i];
        b.c = b.c + (b.c - p[i]) * factor;
        b.a += (b.a - ang[i]) * factor;
      }
    }
    x = a.len;
    y = a.width;
  }
  if (best < inf)
    a = std::move(found);
  return best;
}
// Sample horizontal chords through the actual polygon, positioning poses at
// real scale. Only the proposal envelope is coarse; check actual geometry.
static void sampleChords(Profile &f, const Shape &s, double slack) {
  int n = f.size();
  if (n < 3)
    return;
  double h = f.h, span = slack * min(1.0, sqrt(s.area) / 92);
  n = max(2, int(round((h - 2 * span) / dy)));
  double shift = (dy * n - h) / 2;
  f.y += shift;
  f.l.assign(n, inf);
  f.r.assign(n, -inf);
  double c = cos(f.a), b = sin(f.a);
  auto rot = [&](Point p) {
    return Point{c * p.x - b * p.y + f.x, b * p.x + c * p.y + f.y};
  };
  auto prev = rot(s.v.back());
  for (auto v : s.v) {
    auto q = rot(v);
    int a1 = max(0, int(ceil(min(q.y, prev.y) / dy - .5)));
    int a2 = min(n - 1, int(floor(max(q.y, prev.y) / dy - .5)));
    if (q.y != prev.y) {
      double slope = (q.x - prev.x) / (q.y - prev.y);
      for (int j = a1; j <= a2; j++) {
        double x = q.x + slope * ((j + .5) * dy - q.y);
        double t = (R - span) * min(2., sqrt(1 + slope * slope));
        f.l[j] = min(f.l[j], x - t);
        f.r[j] = max(f.r[j], x + t);
      }
    }
    prev = q;
  }
  for (int j = 0; j < n; j++)
    if (f.l[j] >= f.r[j]) {
      f.l[j] = 0;
      f.r[j] = f.w;
    }
  f.sum = accumulate(f.l.begin(), f.l.end(), 0.);
}

void chords(double slack) {
  for (int i : order) {
    auto &group = singles[i];
    auto &s = shapes[i];
    if (s.radius || group.size() < 2)
      continue;
    for (auto &item : group) {
      sampleChords(item.p, s, slack);
      item.parts[0].y = item.p.y;
    }
  }
}

// The true outlines: contacts between them, and Newton steps that push overlapping pieces apart.
// Pieces only move, they never turn.
struct V {
  double x, y;
  V operator+(V a) const { return {x + a.x, y + a.y}; }
  V operator-(V a) const { return {x - a.x, y - a.y}; }
  V operator*(double t) const { return {x * t, y * t}; }
};
inline double norm2(V a) { return a.x * a.x + a.y * a.y; }
using Vec = vector<double>;
double dp(const Vec &v, const Vec &w) {
  double sum = 0;
  for (size_t i = 0; i < v.size(); ++i)
    sum += v[i] * w[i];
  return sum;
}
// One type in one direction, around the middle of its box. One array per number, so that the
// compiler can test several edges at once.
struct Outline {
  double w = 0, h = 0; // half the box
  double round = 0;    // -1 when the vertices run clockwise, otherwise 1
  vector<V> pts;       // where overlap is measured: vertices, points on long edges, points inside
  vector<V> in;        // from there into the piece, zero for the points inside
  Vec x, y, dx, dy, ey, r2, slope, lowX, highX, lowY, highY;
  // A long thin strip can lie across another piece with all of its corners outside, and two equal
  // pieces can lie on each other with every vertex on an edge. Vertices alone would read no overlap.
  Outline(const Shape &s, int a, double step) : w(s.w / 2), h(s.h / 2) {
    const double t = a ? -1 : 1;
    V p{t * s.v.back().x, t * s.v.back().y};
    for (auto v : s.v)
      round += p.x * t * v.y - p.y * t * v.x, p = {t * v.x, t * v.y};
    round = round > 0 ? 1 : -1;
    for (auto v : s.v) {
      const V q{t * v.x, t * v.y}, d = q - p;
      const int parts = step > 0 ? max(1, int(ceil(sqrt(norm2(d)) / step))) : 1;
      for (int k = 1; k < parts; ++k)
        pts.push_back(p + d * (double(k) / parts)), in.push_back(V{-d.y, d.x} * round);
      if (norm2(d) > 0) {
        x.push_back(p.x), y.push_back(p.y), dx.push_back(d.x), dy.push_back(d.y), ey.push_back(q.y);
        r2.push_back(1 / norm2(d)), slope.push_back(d.y == 0 ? 0. : d.x / d.y);
        lowX.push_back(min(p.x, q.x)), highX.push_back(max(p.x, q.x));
        lowY.push_back(min(p.y, q.y)), highY.push_back(max(p.y, q.y));
      }
      p = q;
    }
    // Between the inward normals of both edges.
    for (size_t k = 0; k < x.size(); ++k) {
      const size_t n = (k + 1) % x.size();
      const V one = V{-dy[k], dx[k]} * sqrt(r2[k]), two = V{-dy[n], dx[n]} * sqrt(r2[n]);
      pts.push_back({x[n], y[n]}), in.push_back((one + two) * round);
    }
    inside();
  }
  // Middles of some large discs that fit into the outline.
  void inside() {
    struct Disc {
      V p;
      double r;
    };
    vector<Disc> all, use;
    constexpr int grid = 24;
    for (int i = 0; i < grid; ++i)
      for (int j = 0; j < grid; ++j) {
        const V p{(2 * i + 1. - grid) / grid * w, (2 * j + 1. - grid) / grid * h};
        bool in = false;
        double least = inf;
        for (size_t k = 0; k < x.size(); ++k) {
          in ^= (y[k] > p.y) != (ey[k] > p.y) && p.x - x[k] < (p.y - y[k]) * slope[k];
          const double t = clamp(((p.x - x[k]) * dx[k] + (p.y - y[k]) * dy[k]) * r2[k], 0., 1.);
          least = min(least, norm2(p - V{x[k] + t * dx[k], y[k] + t * dy[k]}));
        }
        if (in)
          all.push_back({p, sqrt(least)});
      }
    while (use.size() < 6 && !all.empty()) {
      Disc best{{0, 0}, 0};
      double score = 0;
      for (auto &d : all) {
        double v = d.r;
        for (auto &u : use)
          v = min(v, sqrt(norm2(d.p - u.p)) + .35 * d.r - u.r);
        if (v > score)
          score = v, best = d;
      }
      if (score <= 0 || (!use.empty() && score < .35 * use[0].r))
        break;
      use.push_back(best), pts.push_back(best.p), in.push_back({0, 0});
    }
  }
};
struct Body {
  int id, a;
  V c;
};
// Signed distance between a point of i and its closest edge of j, or a wall when j is negative.
struct Contact {
  int i, j;
  double x, y, depth;
};
struct Fit {
  const vector<Outline> *outlines = nullptr; // two directions of every type
  vector<Body> v;
  vector<Contact> contacts;
  vector<pair<int, int>> knots; // two corners passed each other, no point of one is inside the other
  int locked = 0; // the first pieces stand still
  double width = 0, len = 0;
  double violation = 0, total = 0; // deepest overlap, and the sum of the squares
  double weight = 0;               // price of moving far
  Vec ref;
  // Aim at a hair of free space, then a layout that is almost solved has no overlap at all.
  static constexpr double aim = .002, miss = .0015;

  const Outline &shape(int i) const { return (*outlines)[2 * v[i].id + v[i].a]; }
  double right() const {
    double x = 0;
    for (int i = 0; i < int(v.size()); ++i)
      x = max(x, v[i].c.x + shape(i).w);
    return x;
  }
  void add(int i, int j, V normal, double depth) {
    contacts.push_back({i, j, normal.x, normal.y, depth});
    violation = max(violation, depth);
    total += max(0., depth) * max(0., depth);
  }
  // Squared distance from p to the closest of n edges, and the way out from there.
  static double closest(const double *x, const double *y, const double *dx, const double *dy, const double *r2, int n, V p, V &out, double round) {
    static thread_local Vec gap, cut;
    if (int(gap.size()) < n)
      gap.resize(n), cut.resize(n);
    double *g = gap.data(), *c = cut.data(), best = 1e18;
#pragma GCC ivdep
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
        // Pieces that touch have no direction between them, the edge has one.
        out = best > 1e-12 ? p - V{x[k] + c[k] * dx[k], y[k] + c[k] * dy[k]} : V{dy[k], -dx[k]} * (round * sqrt(r2[k]));
        break;
      }
    return best;
  }
  // Contact with the closest edge of b that a corner with its piece in this direction can come through.
  bool way(const Outline &b, V p, V in, bool inside, int i, int j) {
    double least = inf;
    size_t at = 0;
    V hit{0, 0};
    for (size_t k = 0; k < b.x.size(); ++k) {
      if ((in.x * b.dy[k] - in.y * b.dx[k]) * b.round <= 0)
        continue;
      const double t = clamp(((p.x - b.x[k]) * b.dx[k] + (p.y - b.y[k]) * b.dy[k]) * b.r2[k], 0., 1.);
      const V q{b.x[k] + t * b.dx[k], b.y[k] + t * b.dy[k]};
      if (const double g = norm2(p - q); g < least)
        least = g, at = k, hit = q;
    }
    if (least >= (inside ? inf : 1e-4))
      return false;
    const V normal = V{b.dy[at], -b.dx[at]} * (b.round * sqrt(b.r2[at]));
    if (least < 1e-4)
      add(i, j, normal, aim - (p - hit).x * normal.x - (p - hit).y * normal.y);
    else
      add(i, j, (hit - p) * (1 / sqrt(least)), aim + sqrt(least));
    return true;
  }
  // The points of i near or inside of j, in the frame of j.
  void nearest(int i, int j, double pad) {
    const Outline &a = shape(i), &b = shape(j);
    const V d = v[i].c - v[j].c;
    const int n = b.x.size();
    // The outermost corners lie on the box, rounding must not put them outside.
    const double w = a.w + 1e-6, h = a.h + 1e-6;
    const double x0 = max(d.x - w, -b.w - pad), x1 = min(d.x + w, b.w + pad);
    const double y0 = max(d.y - h, -b.h - pad), y1 = min(d.y + h, b.h + pad);
    // The parity test needs the edges to the right of the common region, the distance
    // test the edges within the pad.
    static thread_local Vec nx, ny, ndx, ndy, nr, sx, sy, se, ss;
    if (int(nx.size()) < n)
      for (auto *q : {&nx, &ny, &ndx, &ndy, &nr, &sx, &sy, &se, &ss})
        q->resize(n);
    int nears = -1, sides = 0;
    for (size_t at = 0; at < a.pts.size(); ++at) {
      const V p = a.pts[at] + d;
      if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1)
        continue;
      if (nears < 0) {
        nears = 0;
        for (int k = 0; k < n; k++) {
          if (b.highY[k] < y0 - pad || b.lowY[k] > y1 + pad || b.highX[k] < x0 - pad)
            continue;
          if (b.highY[k] >= y0 && b.lowY[k] <= y1)
            sx[sides] = b.x[k], sy[sides] = b.y[k], se[sides] = b.ey[k], ss[sides++] = b.slope[k];
          if (b.lowX[k] <= x1 + pad)
            nx[nears] = b.x[k], ny[nears] = b.y[k], ndx[nears] = b.dx[k], ndy[nears] = b.dy[k], nr[nears++] = b.r2[k];
        }
      }
      int crossings = 0;
      for (int k = 0; k < sides; k++)
        crossings += int(((sy[k] > p.y) != (se[k] > p.y)) & (p.x - sx[k] < (p.y - sy[k]) * ss[k]));
      const bool inside = crossings & 1;
      V out{0, 0};
      double dist = closest(nx.data(), ny.data(), ndx.data(), ndy.data(), nr.data(), nears, p, out, b.round);
      if (dist > pad * pad) {
        if (!inside)
          continue;
        // Deep inside, the nearest edge may be anywhere.
        dist = closest(b.x.data(), b.y.data(), b.dx.data(), b.dy.data(), b.r2.data(), n, p, out, b.round);
      }
      // A corner that went in through an edge has its piece on the outer side of that edge. The closest
      // edge alone can be the wrong one, the top of two pieces side by side at the end of the cloth.
      if ((inside || dist < 1e-4) && way(b, p, a.in[at], inside, i, j))
        continue;
      const double far = sqrt(max(dist, 1e-18)) * (inside ? -1. : 1.);
      add(i, j, dist > 1e-12 ? out * (1 / far) : out, aim - far);
    }
  }
  // List the contacts of the present places. False when the time is over.
  bool linearize(double pad) {
    contacts.clear();
    violation = total = 0;
    static thread_local vector<pair<double, int>> turns;
    turns.clear();
    for (int i = 0; i < int(v.size()); i++) {
      const Outline &s = shape(i);
      const V c = v[i].c;
      turns.push_back({c.x - s.w, i});
      if (i < locked)
        continue;
      if (c.x - s.w < pad)
        add(i, -1, {1, 0}, s.w - c.x);
      if (c.y - s.h < pad)
        add(i, -1, {0, 1}, s.h - c.y);
      if (len - c.x - s.w < pad)
        add(i, -1, {-1, 0}, c.x + s.w - len);
      if (width - c.y - s.h < pad)
        add(i, -1, {0, -1}, c.y + s.h - width);
    }
    sort(turns.begin(), turns.end());
    for (size_t l = 0; l < turns.size(); l++) {
      if (expired())
        return false;
      const int i = turns[l].second;
      const Outline &s = shape(i);
      for (size_t r = l + 1; r < turns.size(); r++) {
        const int j = turns[r].second;
        if (turns[r].first > v[i].c.x + s.w + pad)
          break;
        if (abs(v[i].c.y - v[j].c.y) > s.h + shape(j).h + pad || (i < locked && j < locked))
          continue;
        nearest(i, j, pad), nearest(j, i, pad);
      }
    }
    for (auto [i, j] : knots)
      part(i, j);
    return true;
  }
  // Every pair of edges that cross, for two pieces in the frame of j.
  template <class Do> void crossings(int i, int j, Do act) const {
    const Outline &a = shape(i), &b = shape(j);
    const V d = v[i].c - v[j].c;
    const double x0 = max(d.x - a.w, -b.w), x1 = min(d.x + a.w, b.w), y0 = max(d.y - a.h, -b.h), y1 = min(d.y + a.h, b.h);
    if (x0 > x1 || y0 > y1)
      return;
    auto turn = [](V p, V q) { return p.x * q.y - p.y * q.x; };
    static thread_local vector<int> near;
    near.clear();
    for (int t = 0; t < int(b.x.size()); ++t)
      if (b.highY[t] >= y0 && b.lowY[t] <= y1 && b.highX[t] >= x0 && b.lowX[t] <= x1)
        near.push_back(t);
    for (size_t s = 0; s < a.x.size(); ++s) {
      if (a.highY[s] + d.y < y0 || a.lowY[s] + d.y > y1 || a.highX[s] + d.x < x0 || a.lowX[s] + d.x > x1)
        continue;
      const V p = V{a.x[s], a.y[s]} + d, e{a.dx[s], a.dy[s]};
      for (int t : near) {
        const V u{b.x[t], b.y[t]}, f{b.dx[t], b.dy[t]};
        const double from = turn(e, u - p), to = turn(e, u + f - p);
        if (from * to < 0 && turn(f, p - u) * turn(f, p + e - u) < 0)
          act(u + f * (from / (from - to)), t);
      }
    }
  }
  // The common part of such a pair is a sliver. Its long way is where the pieces slide, across it
  // they go apart.
  void part(int i, int j) {
    static thread_local vector<pair<V, int>> hits;
    hits.clear();
    crossings(i, j, [&](V p, int t) { hits.push_back({p, t}); });
    if (hits.size() < 2)
      return;
    V along{0, 0};
    for (auto &p : hits)
      for (auto &q : hits)
        if (norm2(q.first - p.first) > norm2(along))
          along = q.first - p.first;
    const double far = sqrt(norm2(along));
    if (far < 1e-9)
      return;
    V out{along.y / far, -along.x / far};
    double low = inf, high = -inf, side = 0;
    const Outline &b = shape(j);
    for (auto &[p, t] : hits) {
      const double at = p.x * out.x + p.y * out.y;
      low = min(low, at), high = max(high, at);
      side += (b.dy[t] * out.x - b.dx[t] * out.y) * b.round * sqrt(b.r2[t]);
    }
    if (side < 0)
      out = out * -1;
    add(i, j, out, high - low + aim);
  }
  // Exact test of the places, not only at some points. Without a crossing of two edges the pieces have
  // the same order between two heights where a vertex lies, so one line in between decides.
  bool overlaps(int i, int j) const {
    const Outline &a = shape(i), &b = shape(j);
    const V d = v[i].c - v[j].c;
    if (abs(d.x) > a.w + b.w || abs(d.y) > a.h + b.h)
      return false;
    bool cross = false;
    crossings(i, j, [&](V, int) { cross = true; });
    if (cross)
      return true;
    const double y0 = max(d.y - a.h, -b.h), y1 = min(d.y + a.h, b.h);
    static thread_local Vec cuts, one, two;
    cuts.assign({y0, y1});
    for (double y : b.y)
      cuts.push_back(clamp(y, y0, y1));
    for (double y : a.y)
      cuts.push_back(clamp(y + d.y, y0, y1));
    sort(cuts.begin(), cuts.end());
    auto line = [](const Outline &s, V d, double y, Vec &out) {
      out.clear();
      for (size_t k = 0; k < s.x.size(); ++k)
        if ((s.y[k] + d.y > y) != (s.ey[k] + d.y > y))
          out.push_back(s.x[k] + d.x + (y - s.y[k] - d.y) * s.slope[k]);
      sort(out.begin(), out.end());
    };
    for (size_t k = 1; k < cuts.size(); ++k) {
      if (cuts[k] - cuts[k - 1] < miss)
        continue;
      const double y = (cuts[k] + cuts[k - 1]) / 2;
      line(a, d, y, one), line(b, {0, 0}, y, two);
      for (size_t p = 1; p < one.size(); p += 2)
        for (size_t q = 1; q < two.size(); q += 2)
          if (min(one[p], two[q]) - max(one[p - 1], two[q - 1]) > miss)
            return true;
    }
    return false;
  }
  // No overlap at all. What only this test finds becomes a contact of the next steps.
  bool solved() {
    if (violation >= miss || !linearize(1) || violation >= miss)
      return false;
    const size_t before = knots.size();
    for (int i = locked; i < int(v.size()); i++)
      for (int j = 0; j < i; j++)
        if (overlaps(i, j))
          knots.push_back({i, j});
    return knots.size() == before;
  }
  // Squared positive parts of the linearized overlap. The gradient is for half this sum. A soft
  // penalty on large motions fades at the final size.
  double energy(const Vec &u, Vec &g) const {
    std::fill(g.begin(), g.end(), 0.);
    double val = 0;
    for (auto &e : contacts) {
      double d = e.depth - e.x * u[2 * e.i] - e.y * u[2 * e.i + 1];
      if (e.j >= 0)
        d += e.x * u[2 * e.j] + e.y * u[2 * e.j + 1];
      if (d <= 0)
        continue;
      val += d * d;
      g[2 * e.i] -= d * e.x, g[2 * e.i + 1] -= d * e.y;
      if (e.j >= 0)
        g[2 * e.j] += d * e.x, g[2 * e.j + 1] += d * e.y;
    }
    if (weight > 0)
      for (size_t j = 2 * locked; j < u.size(); j++) {
        const double t = u[j] - ref[j];
        g[j] += weight * t;
        val += weight * t * t;
      }
    std::fill(g.begin(), g.begin() + 2 * locked, 0.);
    return val;
  }
  // Newton steps on the contact model. Only the contacts that overlap right now carry curvature, so
  // conjugate gradients on them cost a fraction of a full sweep. The strains pull every piece
  // towards the origin first, that shortens the layout evenly.
  void newton(int outer, int inner, double strain, double strainY, double damp) {
    const int size = 2 * v.size(), still = 2 * locked;
    Vec u(size), g(size), trial(size), gt(size), dir(size), r(size), z(size), q(size), diag(size), Aq(size);
    for (int i = locked; i < int(v.size()); i++)
      u[2 * i] = -strain * v[i].c.x, u[2 * i + 1] = -strainY * v[i].c.y;
    ref = u;
    double val = energy(u, g);
    static thread_local vector<Contact> act;
    int slow = 0;
    for (int it = 0; it < outer && val > 1e-9 && !expired(); ++it) {
      act.clear();
      std::fill(diag.begin(), diag.end(), weight + damp);
      for (auto &e : contacts) {
        double d = e.depth - e.x * u[2 * e.i] - e.y * u[2 * e.i + 1];
        if (e.j >= 0)
          d += e.x * u[2 * e.j] + e.y * u[2 * e.j + 1];
        if (d <= 0)
          continue;
        act.push_back(e);
        diag[2 * e.i] += e.x * e.x, diag[2 * e.i + 1] += e.y * e.y;
        if (e.j >= 0)
          diag[2 * e.j] += e.x * e.x, diag[2 * e.j + 1] += e.y * e.y;
      }
      std::fill(dir.begin(), dir.end(), 0.);
      double rz = 0;
      for (int k = still; k < size; ++k)
        r[k] = -g[k], z[k] = r[k] / diag[k], q[k] = z[k], rz += r[k] * z[k];
      const double stop = rz * 1e-4;
      for (int c = 0; c < inner && rz > stop && rz > 0; ++c) {
        for (int k = 0; k < size; ++k)
          Aq[k] = (weight + damp) * q[k];
        for (auto &e : act) {
          double t = e.x * q[2 * e.i] + e.y * q[2 * e.i + 1];
          if (e.j >= 0)
            t -= e.x * q[2 * e.j] + e.y * q[2 * e.j + 1];
          Aq[2 * e.i] += t * e.x, Aq[2 * e.i + 1] += t * e.y;
          if (e.j >= 0)
            Aq[2 * e.j] -= t * e.x, Aq[2 * e.j + 1] -= t * e.y;
        }
        std::fill(Aq.begin(), Aq.begin() + still, 0.);
        const double qAq = dp(q, Aq);
        if (qAq <= 0)
          break;
        const double alpha = rz / qAq;
        double next = 0;
        for (int k = still; k < size; ++k) {
          dir[k] += alpha * q[k];
          r[k] -= alpha * Aq[k];
          z[k] = r[k] / diag[k];
          next += r[k] * z[k];
        }
        const double beta = next / rz;
        rz = next;
        for (int k = still; k < size; ++k)
          q[k] = z[k] + beta * q[k];
      }
      double rate = 1, next = val;
      for (int ls = 0; ls < 12; ++ls) {
        for (int k = 0; k < size; ++k)
          trial[k] = u[k] + rate * dir[k];
        next = energy(trial, gt);
        if (next < val)
          break;
        rate *= .5;
      }
      if (next >= val)
        break;
      slow = next > val * .98 ? slow + 1 : 0;
      swap(u, trial);
      swap(g, gt);
      val = next;
      if (slow >= 3)
        break;
    }
    for (int i = locked; i < int(v.size()); i++)
      v[i].c = v[i].c + V{u[2 * i], u[2 * i + 1]};
  }
};

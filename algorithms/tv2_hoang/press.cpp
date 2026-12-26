// Overlap, then separate. The marker is cut a little shorter, so some pieces
// overlap; colliding pieces are then moved one at a time to the place where they
// overlap least, and pairs that stay stuck weigh more and more. When nothing
// overlaps the marker is printed and the cut starts again.
//
// The search follows Gardeyn, Vanden Berghe and Wauters, "An open-source heuristic
// to reboot 2D nesting research" (arXiv 2509.13329). The code is our own. Pieces only
// stand at 0 or 180 degrees here, so instead of sampling circles we compute the
// no-fit polygon of every pair once: the depth of an overlap is then the distance
// from a point to the border of that polygon, exact and cheap.
//
// Input, output: see algorithm.py. Everything is in mm.
#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <map>
#include <memory>
#include <mutex>
#include <numeric>
#include <thread>
#include <vector>
using namespace std;

using Clock = chrono::steady_clock;
struct P {
  double x, y;
};
static P operator+(P a, P b) { return {a.x + b.x, a.y + b.y}; }
static P operator-(P a, P b) { return {a.x - b.x, a.y - b.y}; }
static double cross(P a, P b) { return a.x * b.y - a.y * b.x; }
static double dot(P a, P b) { return a.x * b.x + a.y * b.y; }
using Poly = vector<P>;

constexpr double EPS = 1e-3;  // overlaps below this count as contact (exam: 0.01)
constexpr double JOIN = 5e-4; // corners of a no-fit polygon closer than this are one

// ---------------------------------------------------------------- no-fit polygon

struct Nfp {
  float lx, ly, hx, hy;
  int n = 0;
  // One block of memory, eight edges at a time: most of the running time is spent here.
  static constexpr int W = 8;
  typedef float V __attribute__((vector_size(32)));
  typedef int I __attribute__((vector_size(32)));
  struct alignas(32) Lane {
    V x, y, dx, dy, inv, slope, y2;
  };
  vector<Lane> lanes;

  // How far (px, py) must move to leave the polygon. 0 outside.
  float depth(float px, float py) const {
    if (px <= lx || px >= hx || py <= ly || py >= hy)
      return 0;
    const V zero{}, one = zero + 1.f, qx = zero + px, qy = zero + py;
    V near = zero + 1e30f;
    I in{};
    for (const Lane &e : lanes) {
      const V ax = qx - e.x, ay = qy - e.y;
      V t = (ax * e.dx + ay * e.dy) * e.inv;
      t = t > zero ? t : zero;
      t = t < one ? t : one;
      const V ex = ax - t * e.dx, ey = ay - t * e.dy, d = ex * ex + ey * ey;
      near = d < near ? d : near;
      in ^= ((e.y <= qy) ^ (e.y2 <= qy)) & (ax < ay * e.slope);
    }
    int odd = 0;
    float best = 1e30f;
    for (int i = 0; i < W; i++)
      odd ^= in[i], best = min(best, near[i]);
    return odd ? sqrtf(best) : 0;
  }
  // The shortest way out of the polygon for a point inside, and its edge.
  P exit(double px, double py, P &along) const {
    double best = 1e30;
    P out{0, 0};
    for (int k = 0; k < n; k++) {
      const Lane &q = lanes[k / W];
      const int i = k % W;
      const double ax = px - q.x[i], ay = py - q.y[i];
      const double t = clamp((ax * q.dx[i] + ay * q.dy[i]) * q.inv[i], 0., 1.);
      const P e{t * q.dx[i] - ax, t * q.dy[i] - ay};
      if (dot(e, e) < best)
        best = dot(e, e), out = e, along = {q.dx[i], q.dy[i]};
    }
    return out;
  }
};

struct Seg {
  P a, b;
  bool border; // false: made by a reflex corner, never on the border of the sum
};

static bool same(P a, P b) { return cross(a, b) == 0 && dot(a, b) > 0; }
// Is direction d met when turning counter-clockwise from u to v? One end counts.
static bool between(P u, P v, P d, bool last) {
  if (same(d, u) || same(d, v))
    return same(d, v) == last;
  const bool wide = cross(u, v) < 0;
  return wide ? cross(u, d) > 0 || cross(d, v) > 0 : cross(u, d) > 0 && cross(d, v) > 0;
}

// The corners of a, each combined with the edges of b that it meets while turning.
// Edges parallel to an edge of a go to one corner only, or the cycle would not close.
static void convolve(const Poly &a, const Poly &b, bool last, vector<Seg> &out) {
  const int n = a.size(), m = b.size();
  for (int i = 0; i < n; i++) {
    const P u = a[i] - a[(i + n - 1) % n], v = a[(i + 1) % n] - a[i];
    const bool convex = cross(u, v) > 0;
    for (int j = 0; j < m; j++) {
      const P e = b[(j + 1) % m] - b[j];
      if (convex ? !between(u, v, e, last) : !between(v, u, e, last))
        continue;
      const P s = a[i] + b[j], t = a[i] + b[(j + 1) % m];
      out.push_back(convex ? Seg{s, t, true} : Seg{t, s, false});
    }
  }
}

// Winding number of the convolution around p: the number of separate pieces of the
// intersection, so it is zero exactly when the two shapes are apart.
static int winding(const vector<Seg> &c, P p) {
  int w = 0;
  for (const Seg &s : c) {
    const bool up = s.a.y <= p.y && s.b.y > p.y;
    const bool down = s.b.y <= p.y && s.a.y > p.y;
    if (!up && !down)
      continue;
    const double at = cross(s.b - s.a, p - s.a);
    if (up && at > 0)
      w++;
    else if (down && at < 0)
      w--;
  }
  return w;
}

// Border of a + b (Minkowski sum), both counter-clockwise.
static unique_ptr<Nfp> sum(const Poly &a, const Poly &b) {
  vector<Seg> c;
  convolve(a, b, false, c);
  convolve(b, a, true, c);
  vector<Seg> s;
  for (auto &g : c)
    if (g.border)
      s.push_back(g);
  const int k = s.size();
  vector<array<double, 4>> box(k);
  vector<int> order(k);
  iota(order.begin(), order.end(), 0);
  for (int i = 0; i < k; i++)
    box[i] = {min(s[i].a.x, s[i].b.x), min(s[i].a.y, s[i].b.y),
              max(s[i].a.x, s[i].b.x), max(s[i].a.y, s[i].b.y)};
  sort(order.begin(), order.end(), [&](int i, int j) { return box[i][0] < box[j][0]; });
  vector<vector<double>> cut(k);
  constexpr double e = 1e-7;
  for (int oi = 0; oi < k; oi++) {
    const int i = order[oi];
    const P d = s[i].b - s[i].a;
    const double dd = dot(d, d);
    for (int oj = oi + 1; oj < k; oj++) {
      const int j = order[oj];
      if (box[j][0] > box[i][2] + e)
        break;
      if (box[j][1] > box[i][3] + e || box[i][1] > box[j][3] + e)
        continue;
      const P f = s[j].b - s[j].a, g = s[j].a - s[i].a;
      const double den = cross(d, f), ff = dot(f, f);
      if (abs(den) > 1e-9 * sqrt(dd * ff)) {
        const double t = cross(g, f) / den, u = cross(g, d) / den;
        if (t > -1e-9 && t < 1 + 1e-9 && u > -1e-9 && u < 1 + 1e-9)
          cut[i].push_back(t), cut[j].push_back(u);
      } else if (abs(cross(d, g)) < 1e-6 * sqrt(dd)) { // on one line
        cut[i].push_back(dot(g, d) / dd);
        cut[i].push_back(dot(s[j].b - s[i].a, d) / dd);
        cut[j].push_back(dot(s[i].a - s[j].a, f) / ff);
        cut[j].push_back(dot(s[i].b - s[j].a, f) / ff);
      }
    }
  }
  vector<array<P, 2>> parts;
  for (int i = 0; i < k; i++) {
    auto &t = cut[i];
    t.push_back(0), t.push_back(1);
    sort(t.begin(), t.end());
    const P d = s[i].b - s[i].a;
    const double len = sqrt(dot(d, d));
    double from = 0;
    for (double to : t) {
      if (to <= 0 || to > 1 || (to - from) * len < 1e-9)
        continue;
      const double m = (from + to) / 2, h = min(1e-7, (to - from) * len / 8);
      const P mid{s[i].a.x + m * d.x, s[i].a.y + m * d.y};
      const P right{d.y / len * h, -d.x / len * h};
      if (winding(c, mid + right) == 0 && winding(c, mid - right) != 0)
        parts.push_back({P{s[i].a.x + from * d.x, s[i].a.y + from * d.y},
                         P{s[i].a.x + to * d.x, s[i].a.y + to * d.y}});
      from = to;
    }
  }
  // Join corners that differ only by rounding. An open border would let the search
  // slip two pieces into each other through the gap.
  vector<P *> ends;
  for (auto &q : parts)
    ends.push_back(&q[0]), ends.push_back(&q[1]);
  sort(ends.begin(), ends.end(), [](P *p, P *q) { return p->x < q->x; });
  vector<char> joined(ends.size(), 0);
  for (size_t i = 0; i < ends.size(); i++) {
    if (joined[i])
      continue;
    for (size_t j = i + 1; j < ends.size() && ends[j]->x - ends[i]->x < JOIN; j++)
      if (!joined[j] && abs(ends[j]->y - ends[i]->y) < JOIN)
        *ends[j] = *ends[i], joined[j] = 1;
  }
  vector<array<double, 4>> edges;
  for (auto &q : parts)
    edges.push_back({q[0].x, q[0].y, q[1].x, q[1].y});
  sort(edges.begin(), edges.end());
  edges.erase(unique(edges.begin(), edges.end()), edges.end());
  // A sliver of border can still be missing: link the corners with an odd end count.
  map<pair<double, double>, int> degree;
  for (auto &q : edges)
    degree[{q[0], q[1]}]++, degree[{q[2], q[3]}]++;
  vector<P> odd;
  for (auto &q : degree)
    if (q.second & 1)
      odd.push_back({q.first.first, q.first.second});
  while (odd.size() > 1) {
    const P p = odd.back();
    odd.pop_back();
    auto near = min_element(odd.begin(), odd.end(), [&](P a, P b) {
      return dot(a - p, a - p) < dot(b - p, b - p);
    });
    edges.push_back({p.x, p.y, near->x, near->y});
    odd.erase(near);
  }
  auto out = make_unique<Nfp>();
  out->lx = out->ly = 1e30f, out->hx = out->hy = -1e30f;
  for (auto &q : edges) {
    const float dx = q[2] - q[0], dy = q[3] - q[1];
    if (dx == 0 && dy == 0)
      continue;
    const int i = out->n++ % Nfp::W;
    if (i == 0) {
      out->lanes.push_back(Nfp::Lane{});
      for (int j = 0; j < Nfp::W; j++) // unused places stay far away
        out->lanes.back().x[j] = out->lanes.back().y[j] = out->lanes.back().y2[j] = 1e9f;
    }
    auto &e = out->lanes.back();
    e.x[i] = q[0], e.y[i] = q[1], e.y2[i] = q[3], e.dx[i] = dx, e.dy[i] = dy;
    e.inv[i] = 1 / (dx * dx + dy * dy), e.slope[i] = dy == 0 ? 0 : dx / dy;
    out->lx = min(out->lx, float(min(q[0], q[2])));
    out->hx = max(out->hx, float(max(q[0], q[2])));
    out->ly = min(out->ly, float(min(q[1], q[3])));
    out->hy = max(out->hy, float(max(q[1], q[3])));
  }
  return out;
}

static Poly turned(Poly p) {
  for (P &q : p)
    q = {-q.x, -q.y};
  return p;
}

// Counter-clockwise, without repeated or straight corners.
static Poly tidy(Poly p) {
  double area = 0;
  for (size_t i = 0; i < p.size(); i++)
    area += cross(p[i], p[(i + 1) % p.size()]);
  if (area < 0)
    reverse(p.begin(), p.end());
  for (bool again = true; again && p.size() > 3;) {
    again = false;
    for (size_t i = 0; i < p.size() && p.size() > 3; i++) {
      const P u = p[i] - p[(i + p.size() - 1) % p.size()];
      const P v = p[(i + 1) % p.size()] - p[i];
      const double w = sqrt(dot(u + v, u + v));
      if (dot(v, v) < 1e-12 || (abs(cross(u, v)) < 1e-4 * w && dot(u, v) > 0))
        p.erase(p.begin() + i--), again = true;
    }
  }
  return p;
}

// ---------------------------------------------------------------------- problem

struct Type {
  Poly shape;
  double area = 0;
  float scale = 1; // an overlap between large pieces is harder to undo, so it costs more
  double box[2][4]; // lx, ly, hx, hy at 0 and 180
};
struct Item {
  int type = 0, rot = 0;
  bool lock = false, both = false; // both: may be turned
  double x = 0, y = 0;
};

static vector<Type> types;
static double width;
static vector<atomic<Nfp *>> table;
static vector<mutex> guards(256);

// Overlap region of b's position relative to a, and the sign to apply to it.
static const Nfp &nfp(int ta, int ra, int tb, int rb, float &sign) {
  sign = ra ? -1 : 1;
  int r = ra ^ rb;
  if (ta > tb) {
    // N(b, a) = -N(a, b), and turning both shapes negates it again.
    swap(ta, tb);
    sign = rb ? 1 : -1;
  }
  const size_t key = (size_t(ta) * types.size() + tb) * 2 + r;
  Nfp *got = table[key].load(memory_order_acquire);
  if (!got) {
    lock_guard<mutex> hold(guards[key % guards.size()]);
    got = table[key].load();
    if (!got) {
      const Poly &b = types[tb].shape;
      got = sum(types[ta].shape, r ? b : turned(b)).release();
      table[key].store(got, memory_order_release);
    }
  }
  return *got;
}

struct Rng {
  uint64_t s;
  uint64_t next() {
    s ^= s << 13, s ^= s >> 7, s ^= s << 17;
    return s;
  }
  double uni() { return (next() >> 11) * 0x1p-53; }
  int below(int n) { return next() % n; }
};

static Clock::time_point finish;
static double left() { return chrono::duration<double>(finish - Clock::now()).count(); }

// The shortest marker found by any thread. It never gets shorter than `least`: the
// widest piece, or the far end of the locked ones.
static mutex bestLock;
static vector<Item> best;
static atomic<double> bestLength{1e30};
static double cap = 1e30, least = 0;

static double lengthOf(const vector<Item> &v) {
  double l = 0;
  for (auto &p : v)
    l = max(l, p.x + types[p.type].box[p.rot][2]);
  return l;
}
static void publish(const vector<Item> &v) {
  const double l = lengthOf(v);
  lock_guard<mutex> hold(bestLock);
  if (l >= bestLength - 1e-6 || l > cap + 1e-6)
    return;
  bestLength = l, best = v;
  for (auto &p : v)
    printf("%d %.6f %.6f ", p.rot, p.x, p.y);
  printf("\n");
  fflush(stdout);
}
static double takeBest(vector<Item> &v) {
  lock_guard<mutex> hold(bestLock);
  v = best;
  return bestLength;
}

struct Worker {
  Rng rng;
  int n;
  double L = 0;
  vector<Item> v;
  vector<float> lx, ly, hx, hy;   // boxes of the placed pieces
  vector<float> weight, pen;      // n x n
  vector<int> movable, big;
  long evals = 0, moves = 0;

  explicit Worker(uint64_t seed) : rng{seed * 0x9E3779B97F4A7C15ull + 1} {}

  void box(int i) {
    const auto &b = types[v[i].type].box[v[i].rot];
    lx[i] = v[i].x + b[0], ly[i] = v[i].y + b[1];
    hx[i] = v[i].x + b[2], hy[i] = v[i].y + b[3];
    mark(i, true);
  }
  // Bit sets of pieces (Khang's idea, tv1_khang/squeeze.cpp). For band c: the pieces that
  // start in c or before, and those that end in c or after. Two of them give all boxes
  // that touch a range of bands.
  static constexpr int COLS = 256, ROWS = 64;
  vector<uint64_t> bits;
  int words = 0;
  float perCol = 1, perRow = 1;
  static int band(float v, float per, int n) { return max(0, min(n - 1, int(v * per))); }
  void mark(int i, bool on) {
    const uint64_t bit = uint64_t(1) << (i & 63);
    auto set = [&](int base, int from, int to) {
      for (int c = base + from; c < base + to; c++) {
        uint64_t &w = bits[size_t(c) * words + (i >> 6)];
        w = on ? w | bit : w & ~bit;
      }
    };
    set(0, band(lx[i], perCol, COLS), COLS);
    set(COLS, 0, band(hx[i], perCol, COLS) + 1);
    set(2 * COLS, band(ly[i], perRow, ROWS), ROWS);
    set(2 * COLS + ROWS, 0, band(hy[i], perRow, ROWS) + 1);
  }
  // Calls f(j) for every placed piece whose box meets the given one.
  template <class F> void around(float x0, float y0, float x1, float y1, F f) const {
    const uint64_t *a = &bits[size_t(band(x1, perCol, COLS)) * words];
    const uint64_t *b = &bits[size_t(COLS + band(x0, perCol, COLS)) * words];
    const uint64_t *c = &bits[size_t(2 * COLS + band(y1, perRow, ROWS)) * words];
    const uint64_t *d = &bits[size_t(2 * COLS + ROWS + band(y0, perRow, ROWS)) * words];
    for (int k = 0; k < words; k++)
      for (uint64_t w = a[k] & b[k] & c[k] & d[k]; w; w &= w - 1) {
        const int j = k * 64 + __builtin_ctzll(w);
        if (lx[j] < x1 && hx[j] > x0 && ly[j] < y1 && hy[j] > y0)
          f(j);
      }
  }
  float depth(int i, int rot, double x, double y, int j) const {
    float sign;
    const Nfp &f = nfp(v[j].type, v[j].rot, v[i].type, rot, sign);
    const float d = f.depth(sign * float(x - v[j].x), sign * float(y - v[j].y));
    return d < EPS ? 0 : d * types[v[i].type].scale * types[v[j].type].scale;
  }
  // Weighted overlap of piece i at a place; stops once it passes `limit`.
  double loss(int i, int rot, double x, double y, double limit) {
    evals++;
    const auto &b = types[v[i].type].box[rot];
    const float x0 = x + b[0], y0 = y + b[1], x1 = x + b[2], y1 = y + b[3];
    const float *w = &weight[size_t(i) * n];
    double total = 0;
    struct Near {
      const Nfp *f;
      float x, y, by;
    } near[64];
    int m = 0;
    around(x0, y0, x1, y1, [&](int j) {
      if (j == i)
        return;
      float sign;
      const Nfp &f = nfp(v[j].type, v[j].rot, v[i].type, rot, sign);
      const float px = sign * float(x - v[j].x), py = sign * float(y - v[j].y);
      if (px <= f.lx || px >= f.hx || py <= f.ly || py >= f.hy)
        return;
      const float by = w[j] * types[v[i].type].scale * types[v[j].type].scale;
      if (m < 64) {
        near[m++] = {&f, px, py, by};
        return;
      }
      const float d = f.depth(px, py); // a very crowded place: no room in the list
      total += d < EPS ? 0 : d * by;
    });
    for (int k = 0; k < m && total < limit; k++) {
      const float d = near[k].f->depth(near[k].x, near[k].y);
      total += d < EPS ? 0 : d * near[k].by;
    }
    return total;
  }
  struct Spot {
    double f, x, y;
    int rot;
  };
  void clampTo(int type, int rot, double &x, double &y) const {
    const auto &b = types[type].box[rot];
    x = max(-b[0], min(L - b[2], x));
    y = max(-b[1], min(width - b[3], y));
  }
  void refine(int i, Spot &s, double step) {
    const int t = v[i].type;
    double sx = step, sy = step;
    while (max(sx, sy) > .3 && s.f > 0) {
      const int axis = rng.below(3); // x, y, or a diagonal
      const double k = rng.next() & 1 ? 1 : -1;
      const double ax = axis == 1 ? 0 : sx, ay = axis == 0 ? 0 : sy * k;
      bool better = false;
      for (double dir : {1., -1.}) {
        double x = s.x + dir * ax, y = s.y + dir * ay;
        clampTo(t, s.rot, x, y);
        const double f = loss(i, s.rot, x, y, s.f);
        if (f < s.f) {
          s = {f, x, y, s.rot};
          better = true;
          break;
        }
      }
      const double c = better ? 1.1 : .5;
      if (axis != 1)
        sx *= c;
      if (axis != 0)
        sy *= c;
    }
    // Step exactly onto the border of the pairs that still overlap.
    for (int round = 0; round < 8 && s.f > 0; round++) {
      P way[2], along[2];
      double worst[2] = {0, 0};
      const auto &b = types[t].box[s.rot];
      around(s.x + b[0], s.y + b[1], s.x + b[2], s.y + b[3], [&](int j) {
        if (j == i)
          return;
        const double d = depth(i, s.rot, s.x, s.y, j) * weight[size_t(i) * n + j];
        if (d <= worst[1])
          return;
        float sign;
        const Nfp &f = nfp(v[j].type, v[j].rot, t, s.rot, sign);
        P a{0, 0}, e = f.exit(sign * (s.x - v[j].x), sign * (s.y - v[j].y), a);
        const double len = sqrt(dot(e, e)) + 1e-12, more = sign * (1 + 2e-4 / len);
        e = {e.x * more, e.y * more};
        const int at = d > worst[0] ? 0 : 1;
        if (at == 0)
          worst[1] = worst[0], way[1] = way[0], along[1] = along[0];
        worst[at] = d, way[at] = e, along[at] = {sign * a.x, sign * a.y};
      });
      vector<P> tries;
      if (worst[0] > 0)
        tries.push_back(way[0]);
      if (worst[1] > 0) {
        tries.push_back(way[1]);
        const double den = cross(along[0], along[1]);
        if (abs(den) > 1e-6) { // the corner where both only touch
          const double k = cross(way[1] - way[0], along[1]) / den;
          tries.push_back({way[0].x + k * along[0].x, way[0].y + k * along[0].y});
        }
      }
      bool better = false;
      for (P q : tries) {
        double x = s.x + q.x, y = s.y + q.y;
        clampTo(t, s.rot, x, y);
        const double f = loss(i, s.rot, x, y, s.f);
        if (f < s.f - 1e-9)
          s = {f, x, y, s.rot}, better = true;
      }
      if (!better)
        break;
    }
  }
  double lossOf(int i) const {
    double f = 0;
    for (int j = 0; j < n; j++)
      f += weight[size_t(i) * n + j] * pen[size_t(i) * n + j];
    return f;
  }
  void score(int i) {
    for (int j = 0; j < n; j++) {
      const bool far = j == i || lx[j] >= hx[i] || hx[j] <= lx[i] || ly[j] >= hy[i] ||
                       hy[j] <= ly[i] || (v[i].lock && v[j].lock);
      const float d = far ? 0 : depth(i, v[i].rot, v[i].x, v[i].y, j);
      pen[size_t(i) * n + j] = pen[size_t(j) * n + i] = d;
    }
  }
  void moveOne(int i, bool placed = true) {
    moves++;
    const int t = v[i].type;
    const auto &b0 = types[t].box[0];
    const double w = b0[2] - b0[0], h = b0[3] - b0[1], small = min(w, h);
    const double now = placed ? lossOf(i) : 1e30;
    array<Spot, 3> top;
    top.fill({1e30, 0, 0, 0});
    auto offer = [&](Spot s) {
      if (s.f >= top[2].f)
        return;
      top[2] = s;
      for (int k = 2; k > 0 && top[k].f < top[k - 1].f; k--)
        swap(top[k], top[k - 1]);
    };
    auto sample = [&](double x, double y, int rot) {
      clampTo(t, rot, x, y);
      offer({loss(i, rot, x, y, top[2].f), x, y, rot});
    };
    for (int k = 0; k < 30; k++) {
      const int rot = v[i].both ? int(rng.next() & 1) : v[i].rot;
      const auto &b = types[t].box[rot];
      sample(-b[0] + rng.uni() * (L - w), -b[1] + rng.uni() * (width - h), rot);
    }
    for (int k = 0; k < 6; k++) {
      const int rot = v[i].both && rng.below(4) == 0 ? 1 - v[i].rot : v[i].rot;
      sample(v[i].x + (rng.uni() - .5) * w, v[i].y + (rng.uni() - .5) * h, rot);
    }
    Spot pick{now, v[i].x, v[i].y, v[i].rot};
    if (placed)
      refine(i, pick, max(2., .05 * small));
    for (Spot s : top) {
      if (pick.f <= 0)
        break;
      if (s.f < 1e30) {
        refine(i, s, max(2., .1 * small));
        if (s.f < pick.f)
          pick = s;
      }
    }
    if (pick.f < now) {
      v[i].x = pick.x, v[i].y = pick.y, v[i].rot = pick.rot;
      if (placed)
        mark(i, false);
      box(i);
      score(i);
    }
  }

  void load(const vector<Item> &from, double length) {
    v = from, L = length, n = v.size();
    lx.assign(n, 0), ly.assign(n, 0), hx.assign(n, 0), hy.assign(n, 0);
    words = (n + 63) / 64, perCol = COLS / L, perRow = ROWS / width;
    bits.assign(size_t(2 * (COLS + ROWS)) * words, 0);
    for (int i = 0; i < n; i++) {
      if (!v[i].lock)
        clampTo(v[i].type, v[i].rot, v[i].x, v[i].y);
      box(i);
    }
    pen.assign(size_t(n) * n, 0);
    for (int i = 0; i < n; i++)
      score(i);
  }
  double total() const {
    double f = 0;
    for (float p : pen)
      f += p;
    return f / 2;
  }
  // Remove every overlap. `give` strikes of `patience` rounds without progress.
  bool separate(int patience, int give) {
    weight.assign(size_t(n) * n, 1);
    vector<Item> low = v;
    double lowest = total();
    for (int strike = 0; strike < give && lowest > 0; strike++) {
      const double before = lowest;
      for (int idle = 0; idle < patience; idle++) {
        if (left() < 0)
          return false;
        vector<int> hot;
        for (int i : movable)
          if (lossOf(i) > 0)
            hot.push_back(i);
        for (int k = hot.size() - 1; k > 0; k--)
          swap(hot[k], hot[rng.below(k + 1)]);
        for (int i : hot)
          if (lossOf(i) > 0)
            moveOne(i);
        const double f = total();
        if (f <= 0)
          return true;
        if (f < lowest) {
          if (f < .98 * lowest)
            idle = -1;
          lowest = f, low = v;
        }
        const float most = *max_element(pen.begin(), pen.end());
        for (size_t k = 0; k < pen.size(); k++)
          weight[k] = pen[k] > 0 ? weight[k] * (1.2f + .8f * pen[k] / most)
                                 : max(1.f, weight[k] * .95f);
      }
      if (lowest > .98 * before && strike)
        break;
      auto keep = weight;
      load(low, L);
      weight = keep;
    }
    v = low;
    return lowest <= 0;
  }
  // Take `by` mm out of the marker at a random place.
  static vector<Item> squeeze(vector<Item> from, double at, double by) {
    for (auto &p : from) {
      const auto &b = types[p.type].box[p.rot];
      if (!p.lock && p.x + (b[0] + b[2]) / 2 > at)
        p.x -= by;
    }
    return from;
  }
  void swapBig(vector<Item> &from) {
    if (big.size() < 2)
      return;
    for (int tries = 0; tries < 20; tries++) {
      Item &a = from[big[rng.below(big.size())]], &b = from[big[rng.below(big.size())]];
      if (a.type == b.type && a.rot == b.rot)
        continue;
      auto mid = [](const Item &p) {
        const auto &q = types[p.type].box[p.rot];
        return P{p.x + (q[0] + q[2]) / 2, p.y + (q[1] + q[3]) / 2};
      };
      const P ma = mid(a), mb = mid(b);
      a.x += mb.x - ma.x, a.y += mb.y - ma.y;
      b.x += ma.x - mb.x, b.y += ma.y - mb.y;
      return;
    }
  }
  // A first marker: the pieces go in from large to small, each where it overlaps
  // least, then they are separated. Short tries, and longer cloth after every failure:
  // on a slow machine a hard kit must have a marker within its share of the time.
  vector<Item> begin(const vector<Item> &items) {
    double area = 0;
    for (auto &p : items)
      area += types[p.type].area;
    for (double share = .72, step = .95; left() > 0; share *= step, step *= .95) {
      load(items, min(cap, max(least, area / width / share)));
      weight.assign(size_t(n) * n, 1);
      fill(pen.begin(), pen.end(), 0);
      for (int i : movable)
        mark(i, false), lx[i] = 1e30f; // not on the cloth yet
      for (int i : movable)
        moveOne(i, false);
      if (separate(30, 2)) {
        publish(v);
        return v;
      }
    }
    return {};
  }
  // With `go` the items are a finished marker already, and the search goes on from it.
  void run(const vector<Item> &items, bool go) {
    n = items.size();
    double all = 0, sofar = 0;
    for (int i = 0; i < n; i++)
      if (!items[i].lock)
        movable.push_back(i), all += types[items[i].type].area;
    sort(movable.begin(), movable.end(), [&](int a, int b) {
      return types[items[a].type].area > types[items[b].type].area;
    });
    big = movable;
    size_t count = 0;
    while (count < big.size() && sofar <= .75 * all)
      sofar += types[items[big[count++]].type].area;
    big.resize(count);

    const double whole = left();
    vector<Item> cur = go ? items : begin(items), start;
    if (cur.empty())
      return;
    vector<pair<double, vector<Item>>> pool; // failed attempts at the present length
    double ratio = .01, goal = 0;
    auto shorten = [&] {
      const double len = lengthOf(cur);
      goal = max(least, min(len, bestLength.load()) * (1 - ratio));
      start = squeeze(cur, rng.uni() * goal, len - goal);
      pool.clear();
    };
    shorten();
    // Exploration, three quarters of the time: large cuts, and after a failure two
    // large pieces change places.
    while (left() > whole / 4 && bestLength > least + .01) {
      load(start, goal);
      if (separate(100, 3)) {
        publish(v);
        cur = v;
        if (bestLength < lengthOf(cur) * .997)
          takeBest(cur);
        shorten();
        continue;
      }
      ratio = .003;
      if (bestLength * (1 - ratio) < goal - 1e-6) { // another thread is ahead
        takeBest(cur);
        shorten();
        continue;
      }
      pool.push_back({total(), v});
      sort(pool.begin(), pool.end(), [](auto &a, auto &b) { return a.first < b.first; });
      if (pool.size() > 8)
        pool.pop_back();
      start = pool[int(abs(rng.uni() + rng.uni() - 1) * pool.size())].second;
      swapBig(start);
    }
    // Compression: always from the best marker, with cuts that become finer.
    const double from = left();
    while (left() > 0 && bestLength > least + .01) {
      const double len = takeBest(cur), k = left() / from;
      const double by = min(len - least, len * (.00002 + .001 * k * k));
      load(squeeze(cur, rng.uni() * len, by), len - by);
      if (separate(40, 2))
        publish(v);
    }
  }
};

static bool readPoly(Poly &p) {
  int m;
  if (scanf("%d", &m) != 1 || m < 3)
    return false;
  p.resize(m);
  for (P &q : p)
    if (scanf("%lf %lf", &q.x, &q.y) != 2)
      return false;
  return true;
}

int main(int argc, char **argv) {
  if (argc > 1 && !strcmp(argv[1], "pairs")) {
    // Self-check: two outlines and an offset per case, prints the depth.
    Poly a, b;
    P t;
    while (readPoly(a) && readPoly(b) && scanf("%lf %lf", &t.x, &t.y) == 2)
      printf("%.6f\n", double(sum(tidy(a), turned(tidy(b)))->depth(t.x, t.y)));
    return 0;
  }
  double seconds;
  int threads, seed, go, nt, n;
  if (scanf("%lf %lf %lf %d %d %d %d %d", &width, &cap, &seconds, &threads, &seed, &go,
            &nt, &n) != 8)
    return 1;
  if (cap <= 0)
    cap = 1e30;
  finish = Clock::now() + chrono::microseconds(long(seconds * 1e6));
  types.resize(nt);
  for (Type &t : types) {
    if (!readPoly(t.shape))
      return 1;
    t.shape = tidy(t.shape);
    double lx = 1e30, ly = 1e30, hx = -1e30, hy = -1e30;
    for (size_t i = 0; i < t.shape.size(); i++) {
      const P p = t.shape[i];
      t.area += cross(p, t.shape[(i + 1) % t.shape.size()]) / 2;
      lx = min(lx, p.x), ly = min(ly, p.y), hx = max(hx, p.x), hy = max(hy, p.y);
    }
    const double b[2][4] = {{lx, ly, hx, hy}, {-hx, -hy, -lx, -ly}};
    memcpy(t.box, b, sizeof b);
    t.scale = pow(t.area / 1e5, .6);
  }
  vector<atomic<Nfp *>> fresh(size_t(nt) * nt * 2);
  table.swap(fresh);
  vector<Item> items(n);
  for (Item &p : items) {
    int lock, both;
    if (scanf("%d %d %d %d %lf %lf", &p.type, &p.rot, &lock, &both, &p.x, &p.y) != 6)
      return 1;
    p.lock = lock, p.both = both;
    const auto &b = types[p.type].box[p.rot];
    least = max(least, lock ? p.x + b[2] : b[2] - b[0]);
  }
  if (least > cap) // a piece is longer than the table
    return 0;
  if (go)
    publish(items);
  vector<thread> pool;
  vector<Worker> workers;
  for (int i = 0; i < threads; i++)
    workers.emplace_back(seed + i);
  for (auto &w : workers)
    pool.emplace_back([&] { w.run(items, go); });
  for (auto &t : pool)
    t.join();
  if (getenv("PRESS_DEBUG")) {
    long evals = 0, moves = 0, made = 0, edges = 0;
    for (auto &w : workers)
      evals += w.evals, moves += w.moves;
    for (auto &f : table)
      if (auto *q = f.load())
        made++, edges += q->n;
    fprintf(stderr, "evals %ld moves %ld nfp %ld edges/nfp %.0f length %.2f\n", evals,
            moves, made, double(edges) / max(1L, made), bestLength.load());
  }
  return 0;
}

// Fast geometry for tv4. A shape is a set of convex parts, a piece is a shape and an offset.
//   tv4_rows   for each pair of nearby parts the line that separates them best, for compact.py
//   tv4_heal   removes the overlaps of a layout whose target length is a little too short:
//              one piece at a time goes to the place with the least weighted overlap, and
//              pairs that stay in conflict weigh more (guided local search)
#include <algorithm>
#include <chrono>
#include <cmath>
#include <random>
#include <vector>
#ifdef __AVX2__
#include <immintrin.h>
#endif
#ifdef _WIN32
#define API extern "C" __declspec(dllexport)
#else
#define API extern "C"
#endif
using namespace std;
using Clock = chrono::steady_clock;

struct V { double x, y; };
struct Box { double x0 = 1e18, y0 = 1e18, x1 = -1e18, y1 = -1e18;
  void add(V p) { x0 = min(x0, p.x); y0 = min(y0, p.y); x1 = max(x1, p.x); y1 = max(y1, p.y); } };
struct Part { int a, b; Box box; };
struct Shape {
  vector<V> p, n;      // vertices and outward unit normals of the edges, part after part
  vector<double> s;    // n . p on the edge
  vector<Part> parts;
  Box box;
  double area = 0;
};

static vector<Shape> read(int count, const int *partCount, const int *size, const double *xy) {
  vector<Shape> out(count);
  for (auto &g : out)
    for (int k = *partCount++; k--;) {
      Part q{(int)g.p.size(), 0, {}};
      const int m = *size++;
      for (int i = 0; i < m; ++i, xy += 2) {
        g.p.push_back({xy[0], xy[1]});
        q.box.add(g.p.back()), g.box.add(g.p.back());
      }
      q.b = (int)g.p.size();
      for (int i = q.a; i < q.b; ++i) {
        const V u = g.p[i], v = g.p[i + 1 < q.b ? i + 1 : q.a];
        const double dx = v.x - u.x, dy = v.y - u.y, l = max(1e-12, hypot(dx, dy));
        g.n.push_back({dy / l, -dx / l});
        g.s.push_back((dy * u.x - dx * u.y) / l);
        g.area += (u.x * v.y - u.y * v.x) / 2;
      }
      g.parts.push_back(q);
    }
  return out;
}

// Gap along the best edge normal, B standing at offset d from A. Negative is an overlap.
static double gap(const Shape &A, const Part &a, const Shape &B, const Part &b, V d, V &best) {
  double g = -1e18;
  for (int k = a.a; k < a.b; ++k) {
    const V n = A.n[k];
    double m = 1e18;
    for (int i = b.a; i < b.b; ++i) m = min(m, n.x * B.p[i].x + n.y * B.p[i].y);
    m += n.x * d.x + n.y * d.y - A.s[k];
    if (m > g) { g = m, best = n; }
  }
  for (int k = b.a; k < b.b; ++k) {
    const V n = B.n[k];
    double m = 1e18;
    for (int i = a.a; i < a.b; ++i) m = min(m, n.x * A.p[i].x + n.y * A.p[i].y);
    m -= n.x * d.x + n.y * d.y + B.s[k];
    if (m > g) { g = m, best = {-n.x, -n.y}; }
  }
  if (g > 0) { // two corners may face each other
    double near = 1e18; V to{};
    for (int i = a.a; i < a.b; ++i)
      for (int j = b.a; j < b.b; ++j) {
        const V e{B.p[j].x + d.x - A.p[i].x, B.p[j].y + d.y - A.p[i].y};
        const double q = e.x * e.x + e.y * e.y;
        if (q < near) near = q, to = e;
      }
    const double l = sqrt(near);
    if (l > g + 1e-9) {
      const V n{to.x / l, to.y / l};
      double lo = 1e18, hi = -1e18;
      for (int j = b.a; j < b.b; ++j) lo = min(lo, n.x * (B.p[j].x + d.x) + n.y * (B.p[j].y + d.y));
      for (int i = a.a; i < a.b; ++i) hi = max(hi, n.x * A.p[i].x + n.y * A.p[i].y);
      if (lo - hi > g) g = lo - hi, best = n;
    }
  }
  return g;
}

// Angles are fixed, so along one edge normal the gap between two parts is a constant plus
// n . d, where d is the offset between the pieces. All constants of a pair of shapes are
// worked out once. An overlap test is then a few multiplications for each edge.
// Everything is done for eight numbers at a time.
constexpr int LANES = 8;
typedef float F8 __attribute__((vector_size(32), aligned(4)));
typedef int I8 __attribute__((vector_size(32), aligned(4)));
static inline int mask(I8 v) {
#ifdef __AVX2__
  return _mm256_movemask_ps((__m256)v);
#else
  int m = 0;
  for (int k = 0; k < LANES; ++k) m |= (v[k] & 1) << k;
  return m;
#endif
}
static inline F8 all(float v) { return F8{v, v, v, v, v, v, v, v}; }
struct Lines { F8 x, y, c; };
struct Boxes { F8 x0, x1, y0, y1; int first[LANES], last[LANES]; }; // offsets where two parts may meet
struct Pair {
  bool ready = false;
  vector<Boxes> boxes;
  vector<Lines> lines;
};

static void prepare(Pair &out, const Shape &A, const Shape &B) {
  out.ready = true;
  // Large parts first: they overlap most, so a bad place is seen at once.
  auto size = [](const Part &p) { return (p.box.x1 - p.box.x0) * (p.box.y1 - p.box.y0); };
  vector<pair<const Part *, const Part *>> order;
  for (auto &a : A.parts) for (auto &b : B.parts) order.push_back({&a, &b});
  sort(order.begin(), order.end(), [&](auto &p, auto &q) {
    return size(*p.first) * size(*p.second) > size(*q.first) * size(*q.second); });
  int at = 0;
  for (auto &[pa, pb] : order) {
    const Part &a = *pa, &b = *pb;
    const int first = (int)out.lines.size();
    int used = 0;
    auto put = [&](V n, double c) { // the last line fills the rest of its block
      const int k = used++ % LANES;
      if (!k) out.lines.push_back({all(n.x), all(n.y), all(c)});
      Lines &l = out.lines.back();
      for (int q = k; q < LANES; ++q) l.x[q] = n.x, l.y[q] = n.y, l.c[q] = c; };
    for (int e = a.a; e < a.b; ++e) {
      double lo = 1e18;
      for (int i = b.a; i < b.b; ++i) lo = min(lo, A.n[e].x * B.p[i].x + A.n[e].y * B.p[i].y);
      put(A.n[e], lo - A.s[e]);
    }
    for (int e = b.a; e < b.b; ++e) {
      double lo = 1e18;
      for (int i = a.a; i < a.b; ++i) lo = min(lo, B.n[e].x * A.p[i].x + B.n[e].y * A.p[i].y);
      put({-B.n[e].x, -B.n[e].y}, lo - B.s[e]);
    }
    const int k = at++ % LANES;
    if (!k) out.boxes.push_back({all(1e18f), all(-1e18f), all(0), all(0), {}, {}});
    Boxes &m = out.boxes.back();
    m.x0[k] = a.box.x0 - b.box.x1, m.x1[k] = a.box.x1 - b.box.x0;
    m.y0[k] = a.box.y0 - b.box.y1, m.y1[k] = a.box.y1 - b.box.y0;
    m.first[k] = first, m.last[k] = (int)out.lines.size();
  }
}

// Depth beyond `slack`, which hides the small errors of the simplified outlines. Gives up
// once the sum passes `most`.
static float depth(const Pair &p, float dx, float dy, float slack, float most) {
  float sum = 0;
  const F8 X = all(dx), Y = all(dy), free = all(-slack);
  for (auto &m : p.boxes)
    for (int bits = mask((X > m.x0) & (X < m.x1) & (Y > m.y0) & (Y < m.y1)); bits; bits &= bits - 1) {
      const int k = __builtin_ctz(bits);
      F8 g = all(-1e9f);
      bool apart = false;
      for (int b = m.first[k]; b < m.last[k]; ++b) {
        const Lines &l = p.lines[b];
        const F8 v = l.c + l.x * X + l.y * Y;
        if (mask(v >= free)) { apart = true; break; }
        g = v > g ? v : g;
      }
      if (apart) continue;
      float top = g[0];
      for (int q = 1; q < LANES; ++q) top = max(top, g[q]);
      sum -= top + slack;
      if (sum >= most) return sum;
    }
  return sum;
}

struct World {
  vector<Shape> fine, rough;
  double W;
  mt19937_64 rng;
  int n = 0;
  vector<double> w;    // weight of every pair
  vector<V> at;        // where the search stands. That is rarely its best layout, and
  vector<int> sh, other; // going back to the best one at every call would undo its detours
  double least = 0;
  vector<Pair> pairs;
  double overlap(int s, V a, int t, V b, double slack, double most = 1e18) {
    if (s > t) swap(s, t), swap(a, b);
    Pair &p = pairs[(size_t)s * rough.size() + t];
    if (!p.ready) prepare(p, rough[s], rough[t]);
    return depth(p, float(b.x - a.x), float(b.y - a.y), float(slack), float(most));
  }
  double real(double a, double b) { return a + (b - a) * (rng() >> 11) * 0x1p-53; }
};

API World *tv4_new(int shapes, const int *fc, const int *fs, const double *fx, const int *rc,
                   const int *rs, const double *rx, double W, long long seed) {
  auto *w = new World;
  w->fine = read(shapes, fc, fs, fx), w->rough = read(shapes, rc, rs, rx);
  w->W = W, w->rng.seed(seed), w->pairs.resize((size_t)shapes * shapes);
  return w;
}
API void tv4_free(World *w) { delete w; }

// Pairs of convex parts closer than `reach`: pieces i < j, normal from i to j, gap.
API int tv4_rows(World *w, int n, const int *shape, const double *xy, double reach, int cap,
                 int *ij, double *ng) {
  int m = 0;
  for (int i = 0; i < n; ++i)
    for (int j = i + 1; j < n; ++j) {
      const Shape &A = w->fine[shape[i]], &B = w->fine[shape[j]];
      const V d{xy[2 * j] - xy[2 * i], xy[2 * j + 1] - xy[2 * i + 1]};
      auto far = [&](const Box &a, const Box &b) {
        return a.x1 + reach <= b.x0 + d.x || a.x0 >= b.x1 + d.x + reach ||
               a.y1 + reach <= b.y0 + d.y || a.y0 >= b.y1 + d.y + reach; };
      if (far(A.box, B.box)) continue;
      for (auto &p : A.parts) {
        if (far(p.box, B.box)) continue;
        for (auto &q : B.parts) {
          if (far(p.box, q.box)) continue;
          V v; const double g = gap(A, p, B, q, d, v);
          if (g >= reach) continue;
          if (m == cap) return -1;
          ij[2 * m] = i, ij[2 * m + 1] = j;
          ng[3 * m] = v.x, ng[3 * m + 1] = v.y, ng[3 * m + 2] = g, ++m;
        }
      }
    }
  return m;
}

// flip[i]: the shape of piece i turned by 180 degrees, or -1 when it must keep its angle.
// kind[i]: pieces of one kind may trade places. fixed[i]: locked by the user.
// fresh = 0 goes on where the last call stopped; shape and xy must be as that call left them.
// Leaves the layout with the least overlap found in the arguments and returns that overlap.
API double tv4_heal(World *w, int n, int *shape, double *xy, const int *flip, const int *kind,
                    const char *fixed, double L, double slack, double seconds, int fresh) {
  auto end = Clock::now() + chrono::duration<double>(seconds);
  auto late = [&] { return Clock::now() >= end; };
  const auto &S = w->rough;
  if (w->n != n) fresh = 1;
  if (fresh) w->n = n, w->w.assign((size_t)n * n, 1.);
  auto &wt = w->w;
  auto &at = w->at;
  auto &sh = w->sh, &other = w->other;
  vector<double> ov((size_t)n * n, 0.);
  {
    sh.assign(shape, shape + n), other.assign(flip, flip + n), at.resize(n);
    for (int i = 0; i < n; ++i) at[i] = {xy[2 * i], xy[2 * i + 1]};
  }
  // The boxes of the pieces where they stand now.
  struct Near { F8 x0, x1, y0, y1; };
  vector<Near> near((n + LANES - 1) / LANES, {all(1e18f), all(-1e18f), all(0), all(0)});
  auto stand = [&](int i) {
    const Box &b = S[sh[i]].box; Near &q = near[i / LANES]; const int k = i % LANES;
    q.x0[k] = b.x0 + at[i].x, q.x1[k] = b.x1 + at[i].x, q.y0[k] = b.y0 + at[i].y, q.y1[k] = b.y1 + at[i].y; };
  auto clampTo = [&](int s, V p) {
    const Box &b = S[s].box;
    return V{min(max(p.x, -b.x0), L - b.x1), min(max(p.y, -b.y0), w->W - b.y1)}; };
  auto fits = [&](int s) { return S[s].box.x1 - S[s].box.x0 <= L; };
  auto cost = [&](int i, int s, V p, double most, int skip) {
    const Box &b = S[s].box;
    const F8 x0 = all(b.x0 + p.x), x1 = all(b.x1 + p.x), y0 = all(b.y0 + p.y), y1 = all(b.y1 + p.y);
    double c = 0;
    for (int k = 0; k < (int)near.size(); ++k) {
      const Near &q = near[k];
      for (int bits = mask((x1 > q.x0) & (x0 < q.x1) & (y1 > q.y0) & (y0 < q.y1)); bits; bits &= bits - 1) {
        const int j = k * LANES + __builtin_ctz(bits);
        if (j == i || j == skip) continue;
        const double weight = wt[(size_t)i * n + j];
        c += weight * w->overlap(s, p, sh[j], at[j], slack, (most - c) / weight);
        if (c >= most) return c;
      }
    }
    return c; };
  auto refresh = [&](int i) {
    const Box &b = S[sh[i]].box;
    const F8 x0 = all(b.x0 + at[i].x), x1 = all(b.x1 + at[i].x), y0 = all(b.y0 + at[i].y), y1 = all(b.y1 + at[i].y);
    for (int k = 0; k < (int)near.size(); ++k) {
      const Near &q = near[k];
      const int bits = mask((x1 > q.x0) & (x0 < q.x1) & (y1 > q.y0) & (y0 < q.y1));
      for (int e = 0, j = k * LANES; e < LANES && j < n; ++e, ++j)
        if (j != i) ov[(size_t)i * n + j] = ov[(size_t)j * n + i] =
          bits >> e & 1 ? w->overlap(sh[i], at[i], sh[j], at[j], slack) : 0;
    } };
  auto total = [&] { double t = 0;
    for (int i = 0; i < n; ++i) for (int j = i + 1; j < n; ++j) t += ov[(size_t)i * n + j];
    return t; };

  struct Try { double c; int s; V p; };
  // The least overlap for piece i near `from` and, with `wide`, anywhere on the cloth.
  auto seek = [&](int i, V from, double most, int wide, int close, int skip) {
    Try top[2]; int have = 0;
    auto offer = [&](int s, V p) {
      p = clampTo(s, p);
      const double worst = have < 2 ? 1e18 : top[1].c, c = cost(i, s, p, worst, skip);
      if (c >= worst) return;
      int k = have < 2 ? have++ : 1;
      for (; k > 0 && top[k - 1].c > c; --k) top[k] = top[k - 1];
      top[k] = {c, s, p}; };
    const int s0 = sh[i], s1 = other[i];
    auto pick = [&] { return s1 >= 0 && (w->rng() & 1) ? s1 : s0; };
    const Box &b = S[s0].box;
    const double bw = b.x1 - b.x0, bh = b.y1 - b.y0;
    offer(s0, from);
    if (s1 >= 0) { // turned in place, about the middle of the box
      const Box &t = S[s1].box;
      offer(s1, {from.x + (b.x0 + b.x1 - t.x0 - t.x1) / 2, from.y + (b.y0 + b.y1 - t.y0 - t.y1) / 2});
    }
    for (int k = 0; k < close; ++k)
      offer(s0, {from.x + w->real(-.25, .25) * bw, from.y + w->real(-.25, .25) * bh});
    for (int k = 0; k < wide; ++k) {
      const int s = pick(); const Box &t = S[s].box;
      offer(s, {w->real(-t.x0, L - t.x1), w->real(-t.y0, w->W - t.y1)});
    }
    Try best{most, -1, {}};
    for (int k = 0; k < have; ++k) {
      Try t = top[k];
      double sx = .06 * bw + 1, sy = .06 * bh + 1;
      while (max(sx, sy) > .2 && t.c > 0) {
        const int dir = w->rng() % 4; bool moved = false;
        for (int e = 0; e < 4 && !moved; ++e) {
          const int q = (dir + e) % 4;
          V p = t.p;
          if (q < 2) p.x += q ? sx : -sx; else p.y += q == 3 ? sy : -sy;
          if (w->rng() % 3 == 0) { if (q < 2) p.y += w->real(-sy, sy); else p.x += w->real(-sx, sx); }
          p = clampTo(t.s, p);
          const double c = cost(i, t.s, p, t.c, skip);
          if (c < t.c) t.c = c, t.p = p, moved = true;
        }
        if (moved) sx *= 1.1, sy *= 1.1; else sx *= .5, sy *= .5;
      }
      if (t.c < best.c) best = t;
    }
    return best; };
  auto place = [&](int i, const Try &t) {
    if (t.s != sh[i]) other[i] = sh[i], sh[i] = t.s;
    at[i] = t.p, stand(i); };

  for (int i = 0; i < n; ++i) if (!fixed[i] && fits(sh[i])) at[i] = clampTo(sh[i], at[i]);
  // First only the large pieces, as if the small ones were not there yet. They look for a
  // hole afterwards, the larger ones first.
  vector<char> away(n, 0);
  vector<int> small;
  double large = 0;
  for (int i = 0; i < n; ++i) large = max(large, S[sh[i]].area);
  for (int i = 0; fresh && i < n; ++i)
    if (!fixed[i] && S[sh[i]].area < .12 * large) small.push_back(i), away[i] = 1;
  for (int i = 0; i < n; ++i) if (!away[i]) stand(i);
  for (int i = 0; i < n; ++i) if (!away[i]) refresh(i);
  double now = total(), &least = w->least;
  auto keep = [&] { for (int i = 0; i < n; ++i) shape[i] = sh[i], xy[2 * i] = at[i].x, xy[2 * i + 1] = at[i].y; };
  least = now, keep();
  vector<int> bad;
  auto rounds = [&] { while (least > 1e-6 && !late()) {
    bad.clear();
    for (int i = 0; i < n; ++i) {
      double s = 0;
      for (int j = 0; j < n; ++j) s += ov[(size_t)i * n + j];
      if (s > 1e-6 && !fixed[i]) bad.push_back(i);
    }
    if (bad.empty()) break;
    shuffle(bad.begin(), bad.end(), w->rng);
    for (int i : bad) {
      if (late()) break;
      const double c0 = cost(i, sh[i], at[i], 1e18, -1);
      if (c0 <= 1e-6) continue;
      const Try t = seek(i, at[i], c0, 16, 8, -1);
      if (t.s >= 0) { place(i, t), refresh(i); continue; }
      // Stuck: trade places with a piece of about the same size.
      if (w->rng() % 4) continue;
      int j = -1, seen = 0;
      for (int k = 0; k < n; ++k)
        if (k != i && !fixed[k] && !away[k] && kind[k] == kind[i] && sh[k] != sh[i] && w->rng() % ++seen == 0) j = k;
      if (j < 0) continue;
      const V pi = at[i], pj = at[j]; const int si = sh[i], sj = sh[j], oi = other[i], oj = other[j];
      const double before = c0 + cost(j, sj, pj, 1e18, i);
      auto middle = [&](int s, V p, int t) { const Box &a = S[s].box, &b = S[t].box;
        return V{p.x + (a.x0 + a.x1 - b.x0 - b.x1) / 2, p.y + (a.y0 + a.y1 - b.y0 - b.y1) / 2}; };
      at[j] = clampTo(sj, middle(si, pi, sj)), stand(j);
      const Try a = seek(i, middle(sj, pj, si), before, 0, 10, -1);
      if (a.s >= 0) {
        place(i, a);
        const Try b = seek(j, at[j], before - a.c, 0, 10, -1);
        if (b.s >= 0) { place(j, b), refresh(i), refresh(j); continue; }
      }
      at[i] = pi, at[j] = pj, sh[i] = si, sh[j] = sj, other[i] = oi, other[j] = oj, stand(i), stand(j);
    }
    now = total();
    if (now < least) least = now, keep();
    double most = 0;
    for (double v : ov) most = max(most, v);
    if (most > 0)
      for (size_t k = 0; k < ov.size(); ++k)
        wt[k] = ov[k] > 1e-6 ? min(1e6, wt[k] * (1.2 + .8 * ov[k] / most)) : max(1., wt[k] * .95);
  } };
  if (small.size()) {
    const auto from = Clock::now();
    end = from + chrono::duration_cast<Clock::duration>(chrono::duration<double>(3 * seconds));
    rounds();
    sort(small.begin(), small.end(), [&](int a, int b) { return S[sh[a]].area > S[sh[b]].area; });
    for (int i : small) {
      away[i] = 0;
      const Try t = seek(i, at[i], 1e18, 48, 8, -1);
      if (t.s >= 0) place(i, t); else stand(i);
    }
    for (int i = 0; i < n; ++i) refresh(i);
    now = least = total(), keep();
    end = Clock::now() + chrono::duration_cast<Clock::duration>(chrono::duration<double>(seconds));
  }
  rounds();
  return least;
}

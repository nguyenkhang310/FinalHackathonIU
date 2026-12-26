// Strip nesting for pieces with fixed angles: shorten the strip, let pieces overlap for a
// moment, then pull them apart. The search scheme (weighted separation, exploration, then
// compression) follows Gardeyn and Vanden Berghe, arXiv 2509.13329. The collision test is
// our own: exact no-fit outlines, possible because the exam only allows 0 and 180 degrees.
//
// stdin:  W seconds seed threads tolerance
//         types, then per type: copies turn(0 fixed, 1 may turn) n x y ...
//         start length, then one line per copy, type by type: turned x y fixed(0/1)
//         A negative start length means there is no start layout.
// stdout: "L <length>" followed by one line per copy (turned x y), for every better layout.
#include "geometry.hpp"
#include <atomic>
#include <chrono>
#include <cstdio>
#include <mutex>
#include <numeric>
#include <random>
#include <tuple>
#include <thread>

using Clock = std::chrono::steady_clock;
static Clock::time_point t0;

// Search settings. All were measured on the 11 exam files; none depends on a file.
static constexpr int kWide = 20, kNear = 20; // samples over the strip, and near the piece
static constexpr int kKeep = 3;              // samples that are improved further
static constexpr double kExplore = 0.8;      // share of the time before the compression
static constexpr double kFirstStage = 0.1, kNextStage = 0.12; // share of the time per stage
static constexpr float kTouch = 5e-4f;       // mm of overlap that counts as touching

static double now() { return std::chrono::duration<double>(Clock::now() - t0).count(); }

struct Shape {
  int copies = 1;
  bool turns = false;
  double hw = 0, hh = 0; // half size of the real piece
  float bw = 0, bh = 0;  // half size of the simplified outline
  double area = 0;
  int outline = 0; // types of the same shape share their no-fit outlines
  std::vector<Poly> plain, turned; // convex parts around the centre, and negated
};

struct Item {
  int type = 0, outline = 0;
  bool turned = false, fixed = false;
  float x = 0, y = 0;
};

struct Layout {
  double length = 0;
  std::vector<Item> items;
};

struct Model {
  double W = 0;
  std::vector<Shape> shapes;
  std::vector<Outline> same, opposite; // [a * T + b] for a <= b
  int T = 0, N = 0;

  // Outline of the pair and the offset in it, for a piece at (x, y) next to j.
  const Outline &pair(const Item &j, int outline, bool turned, float x, float y, float &qx,
                      float &qy) const {
    int a = j.outline, b = outline;
    const bool alike = turned == j.turned;
    // A + (-B); swapping the pieces or turning both negates the offset.
    bool minus = j.turned;
    if (a > b)
      std::swap(a, b), minus ^= alike;
    qx = minus ? j.x - x : x - j.x, qy = minus ? j.y - y : y - j.y;
    return (alike ? same : opposite)[a * T + b];
  }
  // Depth of the overlap between j and a piece at (x, y).
  float depth(const Item &j, int outline, bool turned, float x, float y) const {
    float qx, qy;
    const Outline &o = pair(j, outline, turned, x, y, qx, qy);
    return o.rough(qx, qy) <= -o.reach ? 0 : o.depth(qx, qy);
  }
  // Move of the piece at (x, y) that separates it from j.
  bool push(const Item &j, int outline, bool turned, float x, float y, float &ux, float &uy) const {
    int a = j.outline, b = outline;
    bool minus = j.turned;
    const bool alike = turned == j.turned;
    if (a > b)
      std::swap(a, b), minus = alike ? !minus : minus;
    const Outline &o = (alike ? same : opposite)[a * T + b];
    const float k = minus ? -1.f : 1.f;
    if (!o.push(k * (x - j.x), k * (y - j.y), ux, uy))
      return false;
    ux *= k, uy *= k;
    return true;
  }
  void build(int threads, bool mixed) {
    std::vector<const Shape *> kinds;
    for (const Shape &s : shapes)
      if (s.outline == int(kinds.size()))
        kinds.push_back(&s);
    T = int(kinds.size());
    same.assign(size_t(T) * T, {});
    opposite.assign(size_t(T) * T, {});
    std::vector<std::pair<int, int>> jobs;
    for (int a = 0; a < T; ++a)
      for (int b = a; b < T; ++b)
        jobs.push_back({a, b});
    std::atomic<size_t> next{0};
    std::vector<std::thread> pool;
    for (int t = 0; t < threads; ++t)
      pool.emplace_back([&] {
        for (size_t k; (k = next++) < jobs.size();) {
          auto [a, b] = jobs[k];
          same[a * T + b] = outlineOf(kinds[a]->plain, kinds[b]->turned);
          if (mixed)
            opposite[a * T + b] = outlineOf(kinds[a]->plain, kinds[b]->plain);
        }
      });
    for (auto &t : pool)
      t.join();
  }
};

// A layout that one or more threads work on together.
struct Island {
  Layout best;
  std::atomic<double> length{1e300};
};

// The threads start on islands of their own. At every stage the worse half of the islands
// is dropped and its threads join the better half.
struct Shared {
  std::mutex lock;
  std::vector<Island> islands;
  std::vector<int> home; // island of every thread
  std::vector<double> stages;
  size_t stage = 0;
  double end = 0, length = 1e300;

  explicit Shared(int threads) : islands(threads), home(threads) {
    std::iota(home.begin(), home.end(), 0);
  }
  // Island for a thread at this moment. Call with the lock held.
  Island &island(int id) {
    for (; stage < stages.size() && now() >= stages[stage]; ++stage) {
      std::vector<int> rank;
      for (int h : home)
        if (std::find(rank.begin(), rank.end(), h) == rank.end())
          rank.push_back(h);
      std::sort(rank.begin(), rank.end(),
                [&](int a, int b) { return islands[a].length.load() < islands[b].length.load(); });
      const size_t left = stage + 1 == stages.size() ? 1 : (rank.size() + 1) / 2;
      size_t next = 0;
      for (int &h : home)
        if (size_t(std::find(rank.begin(), rank.end(), h) - rank.begin()) >= left)
          h = rank[next++ % left];
    }
    return islands[home[id]];
  }
};

struct Search {
  const Model &m;
  Shared &shared;
  Island *home = nullptr;
  std::mt19937_64 rng;
  int id, N;
  std::vector<Item> at;
  std::vector<float> w, rest; // N x N pair weights, and their lowest value
  static constexpr float kForget = 0.95f;
  std::vector<float> cx, cy, hw, hh;
  double L = 0;

  Search(const Model &model, Shared &s, uint64_t seed, int thread)
      : m(model), shared(s), rng(seed), id(thread), N(model.N), rest(size_t(N) * N) {
    // Overlaps of large pieces are harder to solve, so they weigh more.
    std::vector<float> size;
    for (const Shape &s : m.shapes)
      size.insert(size.end(), size_t(s.copies), std::sqrt(std::min(s.bw, s.bh)));
    for (int i = 0; i < N; ++i)
      for (int j = 0; j < N; ++j)
        rest[size_t(i) * N + j] = size[i] * size[j] / 50;
    w = rest;
  }

  double uniform(double a, double b) { return a + (b - a) * double(rng() >> 11) * 0x1p-53; }
  int below(int n) { return int(rng() % uint64_t(n)); }

  // Bit sets of pieces. For band c: those whose box starts in c or before, and those whose
  // box ends in c or after. Two of them give all boxes that touch a range of bands.
  static constexpr int kCols = 256, kRows = 64;
  std::vector<uint64_t> bits;
  int words = 0;
  float perCol = 1, perRow = 1;
  enum { kLeft = 0, kRight = kCols, kBelow = 2 * kCols, kAbove = 2 * kCols + kRows };
  static int band(float v, float per, int n) { return std::clamp(int(v * per), 0, n - 1); }
  void mark(int i, bool on) {
    const uint64_t bit = uint64_t(1) << (i & 63);
    uint64_t *base = &bits[size_t(i >> 6)];
    auto set = [&](int from, int to) {
      for (int c = from; c < to; ++c)
        on ? base[size_t(c) * words] |= bit : base[size_t(c) * words] &= ~bit;
    };
    set(kLeft + band(cx[i] - hw[i], perCol, kCols), kLeft + kCols);
    set(kRight, kRight + band(cx[i] + hw[i], perCol, kCols) + 1);
    set(kBelow + band(cy[i] - hh[i], perRow, kRows), kBelow + kRows);
    set(kAbove, kAbove + band(cy[i] + hh[i], perRow, kRows) + 1);
  }

  void load(const Layout &l) {
    at = l.items, L = l.length;
    double span = L;
    if (L <= 0) { // nothing placed yet: guess the length
      for (const Item &i : at)
        span += 1.4 * m.shapes[i.type].area / m.W;
    }
    cx.assign(N, 0), cy.assign(N, 0), hw.assign(N, 0), hh.assign(N, 0);
    words = (N + 63) / 64;
    bits.assign(size_t(2 * (kCols + kRows)) * words, 0);
    perCol = float(kCols / std::max(1.0, span)), perRow = float(kRows / m.W);
    for (int i = 0; i < N; ++i) {
      cx[i] = at[i].x, cy[i] = at[i].y;
      hw[i] = m.shapes[at[i].type].bw, hh[i] = m.shapes[at[i].type].bh;
      mark(i, true);
    }
  }
  void move(int i, float x, float y, bool turned) {
    mark(i, false);
    at[i].x = cx[i] = x, at[i].y = cy[i] = y, at[i].turned = turned;
    mark(i, true);
  }
  // Calls f(j) for every other piece whose box meets the box of piece i placed at (x, y),
  // until f returns true.
  template <class F> void around(int i, float x, float y, F f) const {
    const float w = hw[i], h = hh[i];
    const uint64_t *p = &bits[size_t(kLeft + band(x + w, perCol, kCols)) * words];
    const uint64_t *q = &bits[size_t(kRight + band(x - w, perCol, kCols)) * words];
    const uint64_t *r = &bits[size_t(kBelow + band(y + h, perRow, kRows)) * words];
    const uint64_t *s = &bits[size_t(kAbove + band(y - h, perRow, kRows)) * words];
    for (int k = 0; k < words; ++k)
      for (uint64_t a = p[k] & q[k] & r[k] & s[k]; a; a &= a - 1) {
        const int j = k * 64 + __builtin_ctzll(a);
        if (std::fabs(cx[j] - x) < hw[j] + w && std::fabs(cy[j] - y) < hh[j] + h && j != i && f(j))
          return;
      }
  }

  // Weighted overlap of piece i at (x, y). Stops once it reaches `limit`.
  float loss(int i, float x, float y, bool turned, float limit) {
    const float *wi = &w[size_t(i) * N];
    // First the bounds from the coarse grids: most samples are lost there already.
    struct Near {
      const Outline *o;
      float x, y, w, low;
    } close[64];
    int n = 0;
    float sum = 0;
    around(i, x, y, [&](int j) {
      if (n == 64)
        return (sum += m.depth(at[j], at[i].outline, turned, x, y) * wi[j]) >= limit;
      Near &c = close[n];
      c.o = &m.pair(at[j], at[i].outline, turned, x, y, c.x, c.y);
      const float v = c.o->rough(c.x, c.y);
      if (v <= -c.o->reach)
        return false;
      c.w = wi[j], c.low = std::max(0.f, v - c.o->reach) * c.w, ++n;
      return (sum += c.low) >= limit;
    });
    if (sum >= limit)
      return sum;
    // Then the exact depths replace the bounds one by one.
    for (int k = 0; k < n; ++k)
      if ((sum += close[k].o->depth(close[k].x, close[k].y) * close[k].w - close[k].low) >= limit)
        return sum;
    return sum;
  }

  struct Spot {
    float x, y, f;
    bool turned;
  };

  // Jump straight to the border of the worst collision, or to the corner of the two worst.
  void escape(int i, Spot &p) {
    const Shape &s = m.shapes[at[i].type];
    const float x0 = float(s.hw), x1 = float(L - s.hw), y0 = float(s.hh), y1 = float(m.W - s.hh);
    const float *wi = &w[size_t(i) * N];
    for (int round = 0; round < 8 && p.f > 0; ++round) {
      float f0 = 0, f1 = 0, u0 = 0, v0 = 0, u1 = 0, v1 = 0;
      around(i, p.x, p.y, [&](int j) {
        float u, v;
        if (!m.push(at[j], at[i].outline, p.turned, p.x, p.y, u, v))
          return false;
        float f = wi[j] * std::sqrt(u * u + v * v);
        if (f > f0)
          f1 = f0, u1 = u0, v1 = v0, f0 = f, u0 = u, v0 = v;
        else if (f > f1)
          f1 = f, u1 = u, v1 = v;
        return false;
      });
      if (f0 <= 0)
        return;
      const Spot from = p;
      auto go = [&](float u, float v) {
        float k = 1 + 2e-4f / std::max(1e-3f, std::sqrt(u * u + v * v)); // just past the border
        float x = std::clamp(from.x + k * u, x0, x1), y = std::clamp(from.y + k * v, y0, y1);
        float f = loss(i, x, y, p.turned, p.f);
        if (f < p.f)
          p = {x, y, f, p.turned};
      };
      go(u0, v0);
      if (f1 > 0 && p.f > 0) {
        go(u1, v1);
        float a = u0 * u0 + v0 * v0, b = u1 * u1 + v1 * v1, z = u0 * v1 - v0 * u1;
        if (std::fabs(z) > 0.05f * std::sqrt(a * b))
          go((a * v1 - b * v0) / z, (b * u0 - a * u1) / z);
      }
      if (p.f >= from.f)
        return;
    }
  }

  // Improve a position along the axes and diagonals with shrinking steps.
  void descend(int i, Spot &p, double first, double last) {
    const Shape &s = m.shapes[at[i].type];
    const float x0 = float(s.hw), x1 = float(L - s.hw), y0 = float(s.hh), y1 = float(m.W - s.hh);
    double sx = first, sy = first;
    while (p.f > 0 && (sx > last || sy > last)) {
      int way = below(4);
      float dx = way == 1 ? 0 : float(sx), dy = way == 0 ? 0 : float(way == 3 ? -sy : sy);
      if ((way == 0 && sx <= last) || (way == 1 && sy <= last)) {
        continue;
      }
      bool better = false;
      Spot from = p;
      for (int k = -1; k <= 1; k += 2) {
        float x = std::clamp(from.x + k * dx, x0, x1), y = std::clamp(from.y + k * dy, y0, y1);
        if (x == from.x && y == from.y)
          continue;
        float f = loss(i, x, y, p.turned, p.f);
        if (f < p.f)
          p = {x, y, f, p.turned}, better = true;
      }
      double k = better ? 1.1 : 0.5;
      if (way != 1)
        sx *= way > 1 ? std::sqrt(k) : k;
      if (way != 0)
        sy *= way > 1 ? std::sqrt(k) : k;
    }
  }

  // Best new place for piece i. Returns true when it moved.
  bool replace(int i) {
    const Shape &s = m.shapes[at[i].type];
    const double x0 = s.hw, x1 = L - s.hw, y0 = s.hh, y1 = m.W - s.hh;
    const float now = loss(i, at[i].x, at[i].y, at[i].turned, 1e30f);
    if (now <= 0)
      return false;
    Spot top[kKeep];
    int n = 0;
    auto offer = [&](Spot p) {
      // Keep the few best starts, at some distance from each other.
      for (int k = 0; k < n; ++k)
        if (top[k].turned == p.turned && std::fabs(top[k].x - p.x) < 0.1 * s.hw &&
            std::fabs(top[k].y - p.y) < 0.1 * s.hh) {
          if (p.f < top[k].f)
            top[k] = p;
          return;
        }
      if (n < kKeep)
        top[n++] = p;
      else {
        int bad = 0;
        for (int k = 1; k < n; ++k)
          if (top[k].f > top[bad].f)
            bad = k;
        if (p.f < top[bad].f)
          top[bad] = p;
      }
    };
    offer({at[i].x, at[i].y, now, at[i].turned});
    auto limit = [&] {
      float f = 0;
      if (n < kKeep)
        return 1e30f;
      for (int k = 0; k < n; ++k)
        f = std::max(f, top[k].f);
      return f;
    };
    auto sample = [&](double u0, double u1, double v0, double v1) {
      Spot p;
      p.x = float(uniform(u0, u1)), p.y = float(uniform(v0, v1));
      p.turned = s.turns ? (rng() & 1) : at[i].turned;
      float f = limit();
      p.f = loss(i, p.x, p.y, p.turned, f);
      if (p.f < f)
        offer(p);
    };
    const double rx = std::max(2 * s.hw, 0.05 * m.W), ry = std::max(2 * s.hh, 0.05 * m.W);
    for (int k = 0; k < kNear; ++k)
      sample(std::max(x0, at[i].x - rx), std::min(x1, at[i].x + rx),
             std::max(y0, at[i].y - ry), std::min(y1, at[i].y + ry));
    for (int k = 0; k < kWide; ++k)
      sample(x0, x1, y0, y1);
    const double size = 2 * std::min(s.hw, s.hh);
    Spot best{at[i].x, at[i].y, now, at[i].turned};
    for (int k = 0; k < n; ++k) {
      escape(i, top[k]);
      descend(i, top[k], 0.25 * size, 0.02 * size);
      if (top[k].f < best.f)
        best = top[k];
    }
    escape(i, best);
    descend(i, best, 0.01 * size, 0.0005 * size + 1e-3);
    if (best.f >= now)
      return false;
    move(i, best.x, best.y, best.turned);
    return true;
  }

  std::vector<int> bad;
  // Total overlap. Collects the pieces that overlap, and raises the weight of their pairs.
  double measure(bool learn) {
    double sum = 0, high = 0;
    static thread_local std::vector<std::pair<int, float>> hits;
    hits.clear();
    bad.clear();
    std::vector<char> &in = flag;
    in.assign(N, 0);
    for (int i = 0; i < N; ++i)
      around(i, cx[i], cy[i], [&](int j) {
        const float d = j < i ? 0 : m.depth(at[j], at[i].outline, at[i].turned, cx[i], cy[i]);
        if (d <= kTouch)
          return false;
        hits.push_back({i * N + j, d});
        sum += d * std::sqrt(std::min(hw[i], hh[i]) * std::min(hw[j], hh[j])) / 100;
        high = std::max(high, double(d));
        in[i] = in[j] = 1;
        return false;
      });
    for (int i = 0; i < N; ++i)
      if (in[i] && !at[i].fixed)
        bad.push_back(i);
    if (learn && sum > 0) {
      for (size_t k = 0; k < w.size(); ++k)
        w[k] = std::max(rest[k], w[k] * kForget);
      for (auto [k, d] : hits) {
        int i = k / N, j = k % N;
        float v = w[size_t(i) * N + j] / kForget * float(1.2 + 0.8 * d / high);
        w[size_t(i) * N + j] = w[size_t(j) * N + i] = v;
      }
    }
    return sum;
  }
  std::vector<char> flag;
  bool late() const { return now() > shared.end; }

  // Remove all overlap at the present length. Keeps the least bad state on failure.
  bool separate(int patience, int strikes, double &left) {
    w = rest;
    double low = measure(false);
    std::vector<Item> kept = at;
    for (int strike = 0; low > 0 && strike < strikes;) {
      double begin = low;
      for (int idle = 0; idle < patience;) {
        if (late() || home->length.load() <= L + 1e-9) {
          left = low;
          return false;
        }
        std::shuffle(bad.begin(), bad.end(), rng);
        for (int i : bad)
          replace(i);
        double v = measure(true);
        if (v <= 0)
          return left = 0, true;
        if (v < low) {
          idle = v < 0.98 * low ? 0 : idle + 1;
          low = v, kept = at;
        } else
          ++idle;
      }
      restore(kept);
      measure(false);
      strike = low > 0.98 * begin ? strike + 1 : 0;
    }
    left = low;
    return low <= 0;
  }
  void restore(const std::vector<Item> &from) {
    for (int i = 0; i < N; ++i)
      move(i, from[i].x, from[i].y, from[i].turned);
  }

  // Cut the strip somewhere and slide the right part to the left.
  void shorten(double length) {
    double cut = uniform(0, L), by = L - length;
    L = length;
    for (int i = 0; i < N; ++i) {
      if (at[i].fixed)
        continue;
      const Shape &s = m.shapes[at[i].type];
      double x = at[i].x > cut ? at[i].x - by : at[i].x;
      move(i, float(std::clamp(x, s.hw, L - s.hw)), at[i].y, at[i].turned);
    }
  }

  void put(int i, double x, double y, bool turned) {
    const Shape &s = m.shapes[at[i].type];
    move(i, float(std::clamp<double>(x, s.hw, L - s.hw)),
         float(std::clamp<double>(y, s.hh, m.W - s.hh)), s.turns ? turned : at[i].turned);
  }

  // Exchange two large pieces of different shape. Small pieces that end up inside a large
  // one move to the room it left behind.
  void swapLarge() {
    std::vector<int> big;
    double all = 0, sum = 0;
    for (int i = 0; i < N; ++i)
      if (!at[i].fixed)
        big.push_back(i), all += m.shapes[at[i].type].area;
    std::sort(big.begin(), big.end(), [&](int a, int b) {
      return m.shapes[at[a].type].area > m.shapes[at[b].type].area;
    });
    size_t n = 0;
    while (n < big.size() && sum < 0.75 * all)
      sum += m.shapes[at[big[n++]].type].area;
    n = std::max<size_t>(n, 2);
    for (int tries = 0; tries < 50; ++tries) {
      const int a = big[below(int(n))], b = big[below(int(n))];
      if (a == b || (at[a].type == at[b].type && at[a].turned == at[b].turned))
        continue;
      const Item p = at[a], q = at[b];
      put(a, q.x, q.y, q.turned), put(b, p.x, p.y, p.turned);
      for (auto [k, from, to] : {std::tuple{a, q, p}, std::tuple{b, p, q}})
        for (int j = 0; j < N; ++j) {
          if (j == a || j == b || at[j].fixed)
            continue;
          const float half = std::min(hw[j], hh[j]);
          if (half < 0.5f * std::min(hw[k], hh[k]) &&
              m.depth(at[k], at[j].outline, at[j].turned, at[j].x, at[j].y) > half)
            put(j, at[j].x - from.x + to.x, at[j].y - from.y + to.y, at[j].turned);
        }
      return;
    }
  }

  // Take a slice of the strip out and put it back somewhere else, neighbours included.
  void moveSlice() {
    const double w = uniform(0.05, 0.35) * L, a = uniform(0, L - w), to = uniform(0, L - w);
    for (int i = 0; i < N; ++i) {
      if (at[i].fixed)
        continue;
      double x = at[i].x;
      if (x >= a && x < a + w)
        x += to - a;
      else {
        if (x >= a + w)
          x -= w;
        if (x >= to)
          x += w;
      }
      put(i, x, at[i].y, at[i].turned);
    }
  }

  // Turn a slice by 180 degrees. Pieces that may not turn keep their angle.
  void turnSlice() {
    const double w = uniform(0.1, 0.5) * L, a = uniform(0, L - w);
    for (int i = 0; i < N; ++i)
      if (!at[i].fixed && at[i].x >= a && at[i].x < a + w)
        put(i, 2 * a + w - at[i].x, m.W - at[i].y, !at[i].turned);
  }

  // Scatter the small pieces of one region over the strip.
  void scatter() {
    const double w = uniform(0.05, 0.2) * L, a = uniform(0, L - w);
    std::vector<double> area;
    for (const Item &i : at)
      area.push_back(m.shapes[i.type].area);
    std::nth_element(area.begin(), area.begin() + N / 2, area.end());
    for (int i = 0; i < N; ++i)
      if (!at[i].fixed && at[i].x >= a && at[i].x < a + w && m.shapes[at[i].type].area <= area[N / 2])
        put(i, uniform(0, L), uniform(0, m.W), rng() & 1);
  }

  void disturb() {
    switch (below(5)) {
    case 0: return swapLarge();
    case 1: return moveSlice();
    case 2: return turnSlice();
    case 3: return scatter();
    default: swapLarge(), swapLarge();
    }
  }

  // Real length of a layout without overlaps, after moving everything to the left edge.
  double tight() {
    double low = 1e300, high = 0;
    bool pinned = false;
    for (const Item &i : at) {
      low = std::min(low, i.x - m.shapes[i.type].hw);
      high = std::max(high, i.x + m.shapes[i.type].hw);
      pinned |= i.fixed;
    }
    if (!pinned && low > 1e-3) {
      for (int i = 0; i < N; ++i)
        move(i, float(at[i].x - low), at[i].y, at[i].turned);
      high -= low;
    }
    return high;
  }

  void publish() {
    L = std::min(L, tight());
    std::lock_guard<std::mutex> hold(shared.lock);
    Island &mine = *home;
    if (L >= mine.length.load() - 1e-6)
      return;
    mine.best = {L, at};
    mine.length = L;
    if (L >= shared.length - 1e-6)
      return;
    shared.length = L;
    printf("L %.6f\n", L);
    for (const Item &i : at)
      printf("%d %.6f %.6f\n", int(i.turned), double(i.x), double(i.y));
    fflush(stdout);
  }

  void run(double explore, double minimum) {
    struct Failed {
      double left;
      Layout l;
    };
    std::vector<Failed> pool;
    double pooled = 0, base = 0;
    auto fresh = [&] {
      std::lock_guard<std::mutex> hold(shared.lock);
      load(home->best);
    };
    while (!late()) {
      const bool first = now() < explore;
      {
        std::lock_guard<std::mutex> hold(shared.lock);
        home = &shared.island(id);
        base = home->length.load();
      }
      if (base <= minimum + 1e-6)
        return;
      if (pooled != base)
        pool.clear(), pooled = base;
      double step;
      if (first)
        step = 0.001 * (1 + id % 4);
      else {
        double k = (now() - explore) / std::max(1e-9, shared.end - explore);
        step = 0.0005 * std::pow(0.02, k) * (1 + id % 3);
      }
      double goal = std::max(minimum, base * (1 - step));
      if (pool.empty() || !first) {
        fresh();
        shorten(goal);
      } else {
        // Start again from one of the least bad failures.
        double z = std::fabs(std::normal_distribution<double>(0, 0.25)(rng));
        const Failed &f = pool[std::min(pool.size() - 1, size_t(z * double(pool.size())))];
        load(f.l);
        disturb();
      }
      double left = 0;
      if (separate(first ? 200 : 100, first ? 3 : 5, left)) {
        publish();
      } else if (first && home->length.load() == base) {
        Failed f{left, {L, at}};
        auto p = std::upper_bound(pool.begin(), pool.end(), left,
                                  [](double v, const Failed &g) { return v < g.left; });
        pool.insert(p, f);
        if (pool.size() > 40)
          pool.pop_back();
      }
    }
  }

  // First layout: large pieces first, each at the leftmost free place that sampling finds.
  void construct() {
    double longest = 0;
    for (const Item &i : at) {
      longest = std::max(longest, 2 * m.shapes[i.type].hw);
      if (i.fixed)
        longest = std::max(longest, i.x + m.shapes[i.type].hw);
    }
    std::vector<int> order;
    for (int i = 0; i < N; ++i)
      if (!at[i].fixed)
        order.push_back(i);
    std::vector<double> key(N);
    for (int i = 0; i < N; ++i) {
      const Shape &s = m.shapes[at[i].type];
      key[i] = s.area * (s.hw + s.hh) * uniform(0.9, 1.1);
    }
    std::sort(order.begin(), order.end(), [&](int a, int b) { return key[a] > key[b]; });
    for (int i : order)
      mark(i, false), cx[i] = at[i].x = 1e8f, cy[i] = at[i].y = 1e8f;
    double reach = std::max(longest, 1.0);
    L = reach;
    for (int i : order) {
      const Shape &s = m.shapes[at[i].type];
      for (;; reach += 0.5 * s.hw + 5) {
        const double x0 = s.hw, x1 = std::max(x0, reach - s.hw), y0 = s.hh, y1 = m.W - s.hh;
        L = std::max(L, reach);
        Spot best{0, 0, 1e30f, false};
        auto test = [&](float x, float y, bool t) {
          float score = float(x + 0.02 * y);
          if (score < best.f && loss(i, x, y, t, 1e-9f) <= 0)
            best = {x, y, score, t};
        };
        for (int k = 0; k < 600; ++k)
          test(float(uniform(x0, x1)), float(uniform(y0, y1)),
               s.turns ? bool(rng() & 1) : at[i].turned);
        if (best.f > 1e29f)
          continue;
        for (double d = s.hw; d > 0.01; d *= 0.6)
          for (int k = 0; k < 2; ++k) {
            test(std::max(float(x0), best.x - float(d)), best.y, best.turned);
            test(best.x, std::max(float(y0), best.y - float(d)), best.turned);
            test(std::max(float(x0), best.x - float(d)), std::min(float(y1), best.y + float(d)), best.turned);
          }
        move(i, best.x, best.y, best.turned);
        break;
      }
    }
    L = 0;
    for (const Item &i : at)
      L = std::max(L, i.x + m.shapes[i.type].hw);
  }
};

static bool number(double &v) { return scanf("%lf", &v) == 1 && std::isfinite(v); }

int main() {
  t0 = Clock::now();
  Model m;
  double seconds, seed, threads, tolerance, types;
  if (!number(m.W) || !number(seconds) || !number(seed) || !number(threads) ||
      !number(tolerance) || !number(types))
    return 2;
  std::vector<Poly> seen;
  for (int t = 0; t < int(types); ++t) {
    double copies, turns, n;
    if (!number(copies) || !number(turns) || !number(n) || n < 3)
      return 2;
    Poly p(static_cast<size_t>(n));
    for (Pt &v : p)
      if (!number(v.x) || !number(v.y))
        return 2;
    if (signedArea(p) < 0)
      std::reverse(p.begin(), p.end());
    double x0 = 1e300, x1 = -1e300, y0 = 1e300, y1 = -1e300;
    for (Pt v : p)
      x0 = std::min(x0, v.x), x1 = std::max(x1, v.x), y0 = std::min(y0, v.y), y1 = std::max(y1, v.y);
    for (Pt &v : p)
      v = v - Pt{(x0 + x1) / 2, (y0 + y1) / 2};
    Shape s;
    s.copies = int(copies), s.turns = turns != 0, s.hw = (x1 - x0) / 2, s.hh = (y1 - y0) / 2;
    s.area = signedArea(p);
    auto alike = [&](const Poly &q) {
      return std::equal(p.begin(), p.end(), q.begin(), q.end(),
                        [](Pt a, Pt b) { return a.x == b.x && a.y == b.y; });
    };
    s.outline = int(std::find_if(seen.begin(), seen.end(), alike) - seen.begin());
    if (s.outline == int(seen.size()))
      seen.push_back(p);
    if (tolerance > 0)
      p = simplifyOutward(p, tolerance);
    for (Pt v : p) {
      s.bw = std::max(s.bw, float(std::fabs(v.x)) * 1.000001f);
      s.bh = std::max(s.bh, float(std::fabs(v.y)) * 1.000001f);
    }
    s.plain = convexParts(p);
    for (Poly q : s.plain) {
      for (Pt &v : q)
        v = v * -1.0;
      s.turned.push_back(q);
    }
    m.shapes.push_back(s);
    m.N += s.copies;
  }
  double start;
  if (!number(start))
    return 2;
  Layout first;
  first.length = start;
  for (int t = 0; t < int(m.shapes.size()); ++t)
    for (int k = 0; k < m.shapes[t].copies; ++k) {
      double turned, x, y, fixed;
      if (!number(turned) || !number(x) || !number(y) || !number(fixed))
        return 2;
      first.items.push_back({t, m.shapes[t].outline, turned != 0, fixed != 0, float(x), float(y)});
    }
  const int T = std::max(1, int(threads));
  Shared shared(T);
  shared.end = seconds;
  // Pieces of opposite direction can meet when one may turn, or is given turned.
  bool mixed = false;
  for (const Item &i : first.items)
    mixed |= i.turned || m.shapes[i.type].turns;
  m.build(T, mixed);
  std::vector<std::thread> pool;
  std::vector<Search> all;
  for (int i = 0; i < T; ++i)
    all.emplace_back(m, shared, uint64_t(seed) * 1000003 + i, i);
  for (int i = 0; i < T; ++i)
    pool.emplace_back([&, i] {
      all[i].load(first);
      if (start < 0)
        all[i].construct();
      all[i].home = &shared.islands[i];
      all[i].publish();
    });
  for (auto &t : pool)
    t.join();
  pool.clear();
  double minimum = 0;
  for (const Item &i : first.items) {
    minimum = std::max(minimum, 2 * m.shapes[i.type].hw);
    if (i.fixed)
      minimum = std::max(minimum, i.x + m.shapes[i.type].hw);
  }
  const double made = now();
  const double explore = made + kExplore * (seconds - made);
  if (start < 0 && T > 1)
    for (int k = 0, n = T; n > 1; ++k, n = (n + 1) / 2)
      shared.stages.push_back(made + (kFirstStage + k * kNextStage) * (seconds - made));
  else
    shared.stages.push_back(0);
  for (int i = 0; i < T; ++i)
    pool.emplace_back([&, i] { all[i].run(explore, minimum); });
  for (auto &t : pool)
    t.join();
  return 0;
}

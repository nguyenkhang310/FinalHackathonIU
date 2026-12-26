// Strip nesting for pieces with fixed angles: shorten the strip, let pieces overlap for a
// moment, then pull them apart. The search scheme (weighted separation, exploration, then
// compression) follows Gardeyn and Vanden Berghe, arXiv 2509.13329. The collision test is
// our own: exact no-fit outlines, possible because the exam only allows 0 and 180 degrees.
//
// stdin:  W seconds seed threads tolerance max_length
//         types, then per type: copies turn(0 fixed, 1 may turn) n x y ...
//         start length, then one line per copy, type by type: turned x y fixed(0/1)
//         A negative start length means there is no start layout.
// stdout: "L <length>" followed by one line per copy (turned x y), for every better layout.
#include "geometry.hpp"
#include <atomic>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <mutex>
#include <numeric>
#include <random>
#include <string>
#include <tuple>
#include <thread>

using Clock = std::chrono::steady_clock;
static Clock::time_point t0;
static double env(const char *k, double v) {
  const char *s = getenv(k);
  return s ? atof(s) : v;
}
static double now() { return std::chrono::duration<double>(Clock::now() - t0).count(); }

struct Shape {
  int copies = 1;
  bool turns = false;
  double hw = 0, hh = 0; // half size of the real piece
  float bw = 0, bh = 0;  // half size of the simplified outline
  double area = 0;
  std::vector<Poly> plain, turned; // convex parts around the centre, and negated
};

struct Item {
  int type = 0;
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

  // Depth of the overlap between j and a piece i at (x, y).
  float depth(const Item &j, int type, bool turned, float x, float y) const {
    float qx = x - j.x, qy = y - j.y;
    int a = j.type, b = type;
    if (turned == j.turned) {
      // A + (-B); swapping the pieces or turning both negates the offset.
      bool minus = j.turned;
      if (a > b)
        std::swap(a, b), minus = !minus;
      return minus ? same[a * T + b].depth(-qx, -qy) : same[a * T + b].depth(qx, qy);
    }
    bool minus = j.turned;
    if (a > b)
      std::swap(a, b);
    return minus ? opposite[a * T + b].depth(-qx, -qy) : opposite[a * T + b].depth(qx, qy);
  }
  // Move of the piece at (x, y) that separates it from j.
  bool push(const Item &j, int type, bool turned, float x, float y, float &ux, float &uy) const {
    int a = j.type, b = type;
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
  double depthExact(const Item &j, const Item &i, Pt p, Pt q) const {
    Pt d = q - p;
    int a = j.type, b = i.type;
    bool minus = j.turned;
    if (i.turned == j.turned) {
      if (a > b)
        std::swap(a, b), minus = !minus;
      return same[a * T + b].depthExact(minus ? d * -1.0 : d);
    }
    if (a > b)
      std::swap(a, b);
    return opposite[a * T + b].depthExact(minus ? d * -1.0 : d);
  }

  void build(int threads, bool mixed) {
    T = int(shapes.size());
    same.assign(T * T, {});
    opposite.assign(T * T, {});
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
          same[a * T + b] = outlineOf(shapes[a].plain, shapes[b].turned);
          if (mixed)
            opposite[a * T + b] = outlineOf(shapes[a].plain, shapes[b].plain);
        }
      });
    for (auto &t : pool)
      t.join();
  }
};

struct Shared {
  std::mutex lock;
  Layout best;
  std::atomic<double> length{1e300};
  double end = 0;
  long fits = 0;
  std::atomic<double> step{0.001};
  std::atomic<int> tried[8]{}, won[8]{};
};

struct Search {
  const Model &m;
  Shared &shared;
  std::mt19937_64 rng;
  int N;
  std::vector<Item> at;
  std::vector<float> w; // N x N pair weights
  std::vector<float> cx, cy, hw, hh;
  double L = 0;
  long evals = 0, sweeps = 0;

  Search(const Model &model, Shared &s, uint64_t seed)
      : m(model), shared(s), rng(seed), N(model.N), w(size_t(N) * N, 1.f) {}

  double uniform(double a, double b) { return a + (b - a) * double(rng() >> 11) * 0x1p-53; }
  int below(int n) { return int(rng() % uint64_t(n)); }

  void load(const Layout &l) {
    at = l.items, L = l.length;
    const int P = (N + 3) / 4 * 4;
    cx.assign(P, 1e9f), cy.assign(P, 1e9f), hw.assign(P, 0), hh.assign(P, 0);
    for (int i = 0; i < N; ++i) {
      cx[i] = at[i].x, cy[i] = at[i].y;
      hw[i] = m.shapes[at[i].type].bw, hh[i] = m.shapes[at[i].type].bh;
    }
  }
  void move(int i, float x, float y, bool turned) {
    at[i].x = cx[i] = x, at[i].y = cy[i] = y, at[i].turned = turned;
  }

  // Weighted overlap of piece i at (x, y). Stops once it reaches `limit`.
  float loss(int i, float x, float y, bool turned, float limit) {
    ++evals;
    const Shape &s = m.shapes[at[i].type];
    const float *wi = &w[size_t(i) * N];
    const V4 px = {x, x, x, x}, py = {y, y, y, y};
    const V4 sw = {s.bw, s.bw, s.bw, s.bw}, sh = {s.bh, s.bh, s.bh, s.bh}, zero = {};
    float sum = 0;
    for (int b = 0; b < N; b += 4) {
      V4 dx = *(const V4 *)&cx[b] - px, dy = *(const V4 *)&cy[b] - py;
      dx = dx < zero ? -dx : dx, dy = dy < zero ? -dy : dy;
      I4 hit = (dx < *(const V4 *)&hw[b] + sw) & (dy < *(const V4 *)&hh[b] + sh);
      if (!(((hit[0] | hit[1]) | (hit[2] | hit[3]))))
        continue;
      for (int j = b; j < b + 4; ++j)
        if (hit[j - b] && j != i) {
          float d = m.depth(at[j], at[i].type, turned, x, y);
          if (d > 0 && (sum += d * wi[j]) >= limit)
            return sum;
        }
    }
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
      ++evals;
      float f0 = 0, f1 = 0, u0 = 0, v0 = 0, u1 = 0, v1 = 0;
      for (int j = 0; j < N; ++j) {
        if (std::fabs(cx[j] - p.x) >= hw[j] + s.bw || std::fabs(cy[j] - p.y) >= hh[j] + s.bh || j == i)
          continue;
        float u, v;
        if (!m.push(at[j], at[i].type, p.turned, p.x, p.y, u, v))
          continue;
        float f = wi[j] * std::sqrt(u * u + v * v);
        if (f > f0)
          f1 = f0, u1 = u0, v1 = v0, f0 = f, u0 = u, v0 = v;
        else if (f > f1)
          f1 = f, u1 = u, v1 = v;
      }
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
  bool replace(int i, int wide, int near, int keep) {
    const Shape &s = m.shapes[at[i].type];
    const double x0 = s.hw, x1 = L - s.hw, y0 = s.hh, y1 = m.W - s.hh;
    const float now = loss(i, at[i].x, at[i].y, at[i].turned, 1e30f);
    if (now <= 0)
      return false;
    Spot top[4];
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
      if (n < keep)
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
      if (n < keep)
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
    for (int k = 0; k < near; ++k)
      sample(std::max(x0, at[i].x - rx), std::min(x1, at[i].x + rx),
             std::max(y0, at[i].y - ry), std::min(y1, at[i].y + ry));
    for (int k = 0; k < wide; ++k)
      sample(x0, x1, y0, y1);
    const double size = 2 * std::min(s.hw, s.hh);
    Spot best{at[i].x, at[i].y, now, at[i].turned};
    for (int k = 0; k < n; ++k) {
      if (useEscape)
        escape(i, top[k]);
      descend(i, top[k], firstStep * size, 0.02 * size);
      if (top[k].f < best.f)
        best = top[k];
    }
    if (useEscape)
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
      for (int j = i + 1; j < N; ++j) {
        if (std::fabs(cx[i] - cx[j]) >= hw[i] + hw[j] || std::fabs(cy[i] - cy[j]) >= hh[i] + hh[j])
          continue;
        float d = m.depth(at[j], at[i].type, at[i].turned, at[i].x, at[i].y);
        if (d <= kTouch)
          continue;
        hits.push_back({i * N + j, d});
        sum += d * std::sqrt(std::min(hw[i], hh[i]) * std::min(hw[j], hh[j])) / 100;
        high = std::max(high, double(d));
        in[i] = in[j] = 1;
      }
    for (int i = 0; i < N; ++i)
      if (in[i] && !at[i].fixed)
        bad.push_back(i);
    if (learn && sum > 0) {
      if (shapeW) for (int i = 0; i < N; ++i) for (int j = 0; j < N; ++j) { float &v = w[size_t(i) * N + j]; v = std::max(scale(i, j), v * float(forget)); }
      else for (float &v : w)
        v = std::max(1.f, v * float(forget));
      for (auto [k, d] : hits) {
        int i = k / N, j = k % N;
        float v = w[size_t(i) * N + j] / float(forget) * float(1.2 + learnUp * d / high);
        w[size_t(i) * N + j] = w[size_t(j) * N + i] = v;
      }
    }
    return sum;
  }
  float scale(int i, int j) const { return std::sqrt(std::min(hw[i], hh[i]) * std::min(hw[j], hh[j])) / 50; }
  std::vector<char> flag;
  static constexpr float kTouch = 5e-4f;

  bool late() const { return now() > shared.end; }

  // Remove all overlap at the present length. Keeps the least bad state on failure.
  bool separate(int patience, int strikes, double &left) {
    std::fill(w.begin(), w.end(), 1.f);
    if (shapeW) for (int i = 0; i < N; ++i) for (int j = 0; j < N; ++j) w[size_t(i) * N + j] = scale(i, j);
    double low = measure(false);
    std::vector<Item> kept = at;
    for (int strike = 0; low > 0 && strike < strikes;) {
      double begin = low;
      for (int idle = 0; idle < patience;) {
        if (late() || shared.length.load() <= L + 1e-9) {
          left = low;
          return false;
        }
        std::shuffle(bad.begin(), bad.end(), rng);
        for (int i : bad)
          replace(i, wide, near, keepN);
        ++sweeps;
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
  int wide = int(env("WIDE", 40)), near = int(env("NEAR", 20));
  const int keepN = int(env("KEEP", 3)), patience1 = int(env("PAT", 200)), strikes1 = int(env("STR", 3));
  const double grow = env("GROW", 1), learnUp = env("UP", 0.8), forget = env("DEC", 0.95), shareE = env("EXP", 0.8);
  const bool shapeW = env("SHAPE", 1) > 0, useEscape = env("ESC", 1) > 0;
  const std::string opMask = getenv("OPS") ? getenv("OPS") : "0";
  const unsigned fromBest = unsigned(env("FB", 0));
  const double firstStep = env("FS", 0.25);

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
              m.depth(at[k], at[j].type, at[j].turned, at[j].x, at[j].y) > half)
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

  void disturb(int kind) {
    if (kind == 0)
      swapLarge();
    else if (kind == 1)
      moveSlice();
    else if (kind == 2)
      turnSlice();
    else if (kind == 3)
      scatter();
    else
      swapLarge(), swapLarge();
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
    if (L >= shared.length.load() - 1e-6)
      return;
    shared.best = {L, at};
    shared.length = L;
    ++shared.fits;
    printf("L %.6f\n", L);
    for (const Item &i : at)
      printf("%d %.6f %.6f\n", int(i.turned), double(i.x), double(i.y));
    fflush(stdout);
  }

  void run(int id, double explore, double minimum) {
    struct Failed {
      double left;
      Layout l;
    };
    std::vector<Failed> pool;
    double pooled = 0;
    auto fresh = [&] {
      std::lock_guard<std::mutex> hold(shared.lock);
      load(shared.best);
    };
    fresh();
    while (!late() && shared.length.load() > minimum + 1e-6) {
      int kind = -1;
      const bool first = now() < explore;
      double base = shared.length.load();
      if (pooled != base)
        pool.clear(), pooled = base;
      double step;
      if (first)
        step = shared.step.load() * (grow > 1 ? std::pow(2., id % 4 - 1) : 1 + id % 4);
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
        if (rng() % 100 < fromBest)
          fresh(), shorten(goal);
        else
          load(f.l);
        disturb(kind = opMask[below(int(opMask.size()))] - '0');
        ++shared.tried[kind];
      }
      double left = 0;
      const long s0 = sweeps; const double c0 = now();
      auto note = [&](int ok) { if (env("LOG", 0) > 0) fprintf(stderr, "A %d %d %ld %.3f %.4f %.1f\n", kind, ok, sweeps - s0, now() - c0, left, L); };
      if (separate(first ? patience1 : 100, first ? strikes1 : 5, left))
      {
        if (grow > 1 && first) shared.step = std::min(0.02, std::max(shared.step.load(), step) * grow);
        note(1);
        if (kind >= 0) ++shared.won[kind];
        publish();
      } else if (note(0), first && shared.length.load() == base) {
        if (grow > 1) shared.step = std::max(0.0005, std::min(shared.step.load(), step) * 0.7);
        Failed f{left, {L, at}};
        if (env("DUMP", 0) > 0) {
          std::lock_guard<std::mutex> hold(shared.lock);
          printf("F %.6f %.6f %.6f\n", left, L, base);
          for (const Item &i : at)
            printf("%d %.6f %.6f\n", int(i.turned), double(i.x), double(i.y));
        }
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
      cx[i] = at[i].x = 1e8f, cy[i] = at[i].y = 1e8f;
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

int main(int argc, char **argv) {
  t0 = Clock::now();
  Model m;
  Shared shared;
  double seconds, seed, threads, tolerance, most, types;
  if (!number(m.W) || !number(seconds) || !number(seed) || !number(threads) ||
      !number(tolerance) || !number(most) || !number(types))
    return 2;
  shared.end = seconds;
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
      first.items.push_back({t, turned != 0, fixed != 0, float(x), float(y)});
    }
  const int T = std::max(1, int(threads));
  // Pieces of opposite direction can meet when one may turn, or is given turned.
  bool mixed = false;
  for (const Item &i : first.items)
    mixed |= i.turned || m.shapes[i.type].turns;
  m.build(T, mixed);
  const double built = now();
  std::vector<std::thread> pool;
  std::vector<Search> all;
  for (int i = 0; i < T; ++i)
    all.emplace_back(m, shared, uint64_t(seed) * 1000003 + i);
  for (int i = 0; i < T; ++i)
    pool.emplace_back([&, i] {
      all[i].load(first);
      if (start < 0)
        all[i].construct();
      if (i == 0 || start < 0)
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
  const double made = now(), from = shared.length.load();
  const double explore = made + env("EXP", 0.8) * (seconds - made);
  for (int i = 0; i < T; ++i)
    pool.emplace_back([&, i] { all[i].run(i, explore, minimum); });
  for (auto &t : pool)
    t.join();
  long evals = 0, sweeps = 0;
  for (auto &s : all)
    evals += s.evals, sweeps += s.sweeps;
  if (argc > 1)
    fprintf(stderr, "pieces %d types %d outlines %.2fs start %.0f at %.2fs end %.1f fits %ld sweeps %ld evals %.1fM %s\n",
            m.N, m.T, built, from, made, shared.length.load(), shared.fits, sweeps, evals / 1e6, argv[1]);
  if (argc > 1)
    for (int k = 0; k < 5; ++k)
      if (shared.tried[k])
        fprintf(stderr, " op%d %d/%d", k, shared.won[k].load(), shared.tried[k].load());
  return 0;
}

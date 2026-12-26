// Search with overlap. All pieces lie in a cloth that is a little too short, and the ones that overlap
// look for the place where they overlap the least, anywhere in the cloth. Pairs that stay in each
// other cost more and more, so in the end one of the two leaves (guided local search). Needs nfp.hpp
// and the globals of nest.cpp.
struct Apart {
  struct Item {
    int form;
    bool flip, turn, held; // its outline is the form turned by 180 degrees, may turn, stands still
    float w, h;            // half the box
    double area;
  };
  struct State {
    vector<float> x, y;
    vector<char> a; // direction of the form, not of the type
  };
  static constexpr float slack = .05f; // an overlap that nobody has to care about, mm
  Tables tables;
  vector<Item> items;
  vector<char> even; // forms that look the same at 180 degrees
  State s;
  int n = 0;
  float len = 0, wide = 0;
  vector<float> weight, deep, base; // per pair
  vector<float> halfW, halfH;        // of the boxes, once more
  vector<int> hits;
  mt19937 rng;

  Apart(const vector<Shape> &shapes, const vector<Pose> &poses, size_t held, unsigned seed) : rng(977 * seed + 5) {
    vector<pair<int, bool>> of;
    vector<const vector<Point> *> seen;
    auto same = [](const vector<Point> &p, const vector<Point> &q, double t) {
      if (p.size() != q.size())
        return false;
      for (size_t i = 0; i < p.size(); ++i)
        if (abs(p[i].x - t * q[i].x) > 1e-3 || abs(p[i].y - t * q[i].y) > 1e-3)
          return false;
      return true;
    };
    for (auto &p : shapes) {
      int f = -1;
      bool flip = false;
      for (size_t k = 0; k < seen.size() && f < 0; ++k)
        if (same(p.v, *seen[k], 1))
          f = int(k);
        else if (same(p.v, *seen[k], -1))
          f = int(k), flip = true;
      if (f < 0) {
        f = tables.add(p.v), seen.push_back(&p.v);
        const auto &v = tables.forms[f].v;
        bool is = v.size() % 2 == 0;
        for (size_t i = 0, m = v.size(); i < m && is; ++i)
          is = hypot(v[i].x + v[(i + m / 2) % m].x, v[i].y + v[(i + m / 2) % m].y) < .05;
        even.push_back(is);
      }
      of.push_back({f, flip});
    }
    tables.open();
    n = int(poses.size());
    for (int i = 0; i < n; ++i) {
      const Shape &p = shapes[poses[i].id];
      items.push_back({of[poses[i].id].first, of[poses[i].id].second, p.turn, i < int(held), float(p.w / 2), float(p.h / 2), p.area});
    }
    weight.assign(size_t(n) * n, 1), deep.assign(size_t(n) * n, 0);
    hits.resize(n);
    for (auto &p : items)
      halfW.push_back(p.w), halfH.push_back(p.h);
    base.assign(size_t(n) * n, 1);
    for (int i = 0; i < n; ++i)
      for (int j = 0; j < n; ++j)
        base[size_t(i) * n + j] = float(pow(items[i].area * items[j].area, .25) / 100);
    set(poses);
  }
  void set(const vector<Pose> &poses) {
    s.x.resize(n), s.y.resize(n), s.a.resize(n);
    for (int i = 0; i < n; ++i)
      s.x[i] = float(poses[i].x), s.y[i] = float(poses[i].y), s.a[i] = char((poses[i].a != 0) != items[i].flip);
  }
  void get(const State &from, vector<Pose> &poses) const {
    for (int i = 0; i < n; ++i)
      if (!items[i].held)
        poses[i].x = from.x[i], poses[i].y = from.y[i], poses[i].a = (from.a[i] != 0) != items[i].flip;
  }
  void clampAll() {
    for (int i = 0; i < n; ++i)
      if (!items[i].held)
        s.x[i] = min(max(s.x[i], items[i].w), len - items[i].w), s.y[i] = min(max(s.y[i], items[i].h), wide - items[i].h);
  }
  // The other pieces near a place, ready to be asked for their overlap.
  struct Near {
    const Table *t;
    float sign, bx, by, w;
    int j;
  };
  vector<Near> close;
  static Near link(const Table &t, float sign, float xj, float yj, float w, int j) {
    return {&t, sign * t.inv, (-sign * xj - t.x0) * t.inv, (-sign * yj - t.y0) * t.inv, w, j};
  }
  const Table &between(int i, bool ai, int j, float &sign) {
    const int f = items[i].form, g = items[j].form;
    const bool aj = s.a[j];
    // d is the second piece minus the first one, seen in the frame of the first one.
    if (f >= g) {
      sign = aj ? -1 : 1;
      return tables.get(g, f, ai != aj);
    }
    sign = ai ? 1 : -1;
    return tables.get(f, g, ai != aj);
  }
  int touching(int i, float x, float y, float around) {
    const float w = halfW[i] + around, h = halfH[i] + around;
    const float *px = s.x.data(), *py = s.y.data(), *pw = halfW.data(), *ph = halfH.data();
    int *to = hits.data(), many = 0;
    for (int j = 0; j < n; ++j) {
      to[many] = j;
      many += int((abs(px[j] - x) < w + pw[j]) & (abs(py[j] - y) < h + ph[j]) & (j != i));
    }
    return many;
  }
  void gather(int i, bool ai, float x, float y, float around) {
    close.clear();
    const float *cost = weight.data() + size_t(i) * n, *much = base.data() + size_t(i) * n;
    const int many = touching(i, x, y, around);
    for (int k = 0; k < many; ++k) {
      const int j = hits[k];
      float sign;
      const Table &t = between(i, ai, j, sign);
      close.push_back(link(t, sign, s.x[j], s.y[j], cost[j] * much[j], j));
    }
  }
  static float ask(const Near &c, float x, float y) {
    const Table &t = *c.t;
    const float a = c.sign * x + c.bx, b = c.sign * y + c.by;
    if (!(a >= 0 && b >= 0 && a < float(t.nx - 1) && b < float(t.ny - 1)))
      return 0;
    const int i = int(a), j = int(b);
    const float u = a - float(i), v = b - float(j);
    const int16_t *p = t.v.data() + size_t(j) * t.nx + i, *q = p + t.nx;
    const float low = float(p[0]) + u * float(p[1] - p[0]), high = float(q[0]) + u * float(q[1] - q[0]);
    return max(0.f, (low + v * (high - low)) * Table::unit - slack);
  }
  float price(float x, float y, float bound) {
    float sum = 0;
    for (auto &c : close) {
      const float d = ask(c, x, y);
      sum += c.w * Table::cost(d);
      if (sum >= bound)
        break;
    }
    return sum;
  }
  // Overlap of a piece with all others where it stands.
  void measure(int i) {
    for (int j = 0; j < n; ++j)
      deep[size_t(i) * n + j] = deep[size_t(j) * n + i] = 0;
    gather(i, s.a[i], s.x[i], s.y[i], 0);
    for (auto &c : close)
      deep[size_t(i) * n + c.j] = deep[size_t(c.j) * n + i] = ask(c, s.x[i], s.y[i]);
  }
  double total() const {
    double sum = 0;
    for (float d : deep)
      sum += d;
    return sum / 2;
  }
  // The cost of a piece on a coarse grid over the whole cloth.
  vector<float> field;
  struct Spot {
    float v, x, y;
    bool a;
  };
  vector<Spot> spots;
  // Only the part of the cloth where the middle of the piece is `reach` or less from x.
  void scan(int i, bool ai, size_t most, float x, float reach) {
    constexpr int pitch = Table::pitch;
    const float lx = max(items[i].w, x - reach), ly = items[i].h, right = min(len - items[i].w, x + reach);
    const int kx = max(1, int(lround((right - lx) / pitch)) + 1), ky = max(1, int(lround((wide - 2 * ly) / pitch)) + 1);
    const int across = kx + 8;
    field.assign(size_t(across) * ky, 0);
    const float *cost = weight.data() + size_t(i) * n, *much = base.data() + size_t(i) * n;
    for (int j = 0; j < n; ++j) {
      if (j == i || s.x[j] + halfW[j] + halfW[i] < lx || s.x[j] - halfW[j] - halfW[i] > lx + float(kx * pitch))
        continue;
      float sign;
      const Table &t = between(i, ai, j, sign);
      const float w = cost[j] * much[j] * Table::step;
      int ox = int(lround((sign * (lx - s.x[j]) - t.x0) / pitch)), oy = int(lround((sign * (ly - s.y[j]) - t.y0) / pitch));
      const bool turned = sign < 0;
      if (turned)
        ox = t.cx - 1 - ox, oy = t.cy - 1 - oy;
      const int r1 = min(ky, t.cy - oy);
      for (int r = max(0, -oy); r < r1; ++r) {
        const auto [from, to] = t.part[turned][r + oy];
        const int k1 = min(kx, to - ox);
        const uint8_t *__restrict c = t.coarse[turned].data() + ptrdiff_t(r + oy) * t.stride + ox;
        float *__restrict f = field.data() + size_t(r) * across;
        for (int k = max(0, from - ox); k < k1; k += 8)
          for (int q = k; q < k + 8; ++q)
            f[q] += w * float(c[q]);
      }
    }
    // Keep the lowest places that are not next to each other.
    float worst = spots.size() < most ? 1e30f : spots.back().v;
    constexpr int block = 8;
    for (int r = 0; r < ky; ++r)
      for (int b = 0; b < kx; b += block) {
        const float *f = field.data() + size_t(r) * across + b;
        const int e = min(block, kx - b);
        float low = 1e30f;
        for (int k = 0; k < e; ++k)
          low = min(low, f[k]);
        if (low >= worst)
          continue;
        int k = 0;
        while (f[k] != low)
          ++k;
        const Spot p{low, lx + float((b + k) * pitch), ly + float(r * pitch), ai};
        size_t twin = 0;
        while (twin < spots.size() && !(spots[twin].a == ai && abs(spots[twin].x - p.x) < 3 * pitch && abs(spots[twin].y - p.y) < 3 * pitch))
          ++twin;
        if (twin < spots.size()) {
          if (spots[twin].v <= low)
            continue;
          spots.erase(spots.begin() + ptrdiff_t(twin));
        }
        size_t at = spots.size();
        while (at > 0 && spots[at - 1].v > low)
          --at;
        spots.insert(spots.begin() + ptrdiff_t(at), p);
        if (spots.size() > most)
          spots.pop_back();
        worst = spots.size() < most ? 1e30f : spots.back().v;
      }
  }
  // Slide to the lowest cost nearby. `close` must hold everything within reach.
  float descend(int i, float &x, float &y, float now, float step, float least) {
    const float x0 = items[i].w, x1 = len - items[i].w, y0 = items[i].h, y1 = wide - items[i].h;
    static constexpr float way[8][2] = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}, {1, 1}, {-1, -1}, {1, -1}, {-1, 1}};
    for (; step > least && now > 0; step *= .5f)
      for (bool again = true; again && now > 0;) {
        again = false;
        for (auto &d : way) {
          const float u = min(max(x + step * d[0], x0), x1), v = min(max(y + step * d[1], y0), y1);
          if (u == x && v == y)
            continue;
          const float c = price(u, v, now);
          if (c < now) {
            now = c, x = u, y = v, again = true;
            break;
          }
        }
      }
    return now;
  }
  // Send a piece to the cheapest place that can be found. True when it moved.
  bool move(int i) {
    const Item &p = items[i];
    constexpr float reach = 48;
    gather(i, s.a[i], s.x[i], s.y[i], reach);
    const float before = price(s.x[i], s.y[i], 1e30f);
    if (before <= 0)
      return false;
    Spot best{before, s.x[i], s.y[i], s.a[i] != 0};
    best.v = descend(i, best.x, best.y, before, 8, 1.5f);
    spots.clear();
    const bool both = p.turn && !even[p.form];
    if (best.v > 0) {
      // All of a short cloth, or a part of it: around the piece or somewhere else.
      constexpr float span = 400;
      const float low = p.w, high = len - p.w;
      const bool whole = high - low < 4 * span;
      const float mid = whole ? len / 2 : rng() % 2 ? s.x[i] : low + (high - low) * float(rng() / 4294967296.);
      scan(i, s.a[i], 8, mid, whole ? len : span);
      if (both)
        scan(i, !s.a[i], 8, mid, whole ? len : span);
      // The grid is off by some mm, so ask again.
      for (auto &c : spots) {
        gather(i, c.a, c.x, c.y, 0);
        c.v = price(c.x, c.y, 1e30f);
      }
      sort(spots.begin(), spots.end(), [](auto &a, auto &b) { return a.v < b.v; });
      if (spots.size() > 4)
        spots.resize(4);
    }
    for (auto &c : spots) {
      if (best.v <= 0)
        break;
      gather(i, c.a, c.x, c.y, reach);
      c.x = min(max(c.x, p.w), len - p.w), c.y = min(max(c.y, p.h), wide - p.h);
      c.v = descend(i, c.x, c.y, price(c.x, c.y, 1e30f), 8, 1.5f);
      if (c.v < best.v)
        best = c;
    }
    if (best.v > 0) {
      gather(i, best.a, best.x, best.y, reach);
      best.v = descend(i, best.x, best.y, best.v, 1, .1f);
    }
    if (best.v >= before)
      return false;
    s.x[i] = best.x, s.y[i] = best.y, s.a[i] = best.a;
    measure(i);
    return true;
  }
  // The cheapest place in the whole cloth, whatever stood there before.
  void insert(int i) {
    const Item &p = items[i];
    spots.clear();
    scan(i, s.a[i], 12, len / 2, len);
    if (p.turn && !even[p.form])
      scan(i, !s.a[i], 12, len / 2, len);
    Spot best{1e30f, 0, 0, false};
    for (size_t k = 0; k < min(size_t(6), spots.size()) && best.v > 0; ++k) {
      Spot c = spots[k];
      gather(i, c.a, c.x, c.y, 40);
      c.x = min(max(c.x, p.w), len - p.w), c.y = min(max(c.y, p.h), wide - p.h);
      c.v = descend(i, c.x, c.y, price(c.x, c.y, 1e30f), 8, .5f);
      if (c.v < best.v)
        best = c;
    }
    s.x[i] = best.x, s.y[i] = best.y, s.a[i] = best.a;
  }
  // Pairs that overlap get dearer, the deepest ones most. The others slowly forget.
  void reweigh() {
    const float up = .15f / max(*max_element(deep.begin(), deep.end()), 1e-6f);
    float *__restrict w = weight.data();
    const float *__restrict d = deep.data();
    const size_t all = weight.size();
    for (size_t k = 0; k < all; ++k)
      w[k] = d[k] > 0 ? min(1e6f, w[k] * (1.05f + up * d[k])) : max(1.f, w[k] * .95f);
  }
  void begin() {
    clampAll();
    fill(weight.begin(), weight.end(), 1.f);
    for (int i = 0; i < n; ++i)
      measure(i);
  }
  // Move pieces until nothing overlaps, or the best state is `patience` rounds old. Ends in the
  // best state and returns its overlap, the sum of all depths in mm.
  template <class Done> double separate(int patience, Clock::time_point until, Done done) {
    double best = total();
    State keep = s;
    vector<int> turnOf;
    for (int old = 0; best > 0 && old < patience && Clock::now() < until;) {
      turnOf.clear();
      for (int i = 0; i < n; ++i)
        if (!items[i].held) {
          const float *d = deep.data() + size_t(i) * n;
          float sum = 0;
          for (int j = 0; j < n; ++j)
            sum += d[j];
          if (sum > 0)
            turnOf.push_back(i);
        }
      shuffle(turnOf.begin(), turnOf.end(), rng);
      for (int i : turnOf) {
        if (Clock::now() >= until)
          break;
        move(i);
      }
      const double now = total();
      old = now < best * .98 ? 0 : old + 1;
      if (now < best) {
        best = now, keep = s;
        if (now <= 0 || (now < 30 && done()))
          return 0;
      }
      reweigh();
    }
    s = std::move(keep);
    return best;
  }
};
// The large pieces decide the length of a layout. Alone they are few, so a search with overlap turns
// them over quickly. Pack them first, then look for a place for all small ones between them, in a
// cloth clearly shorter than the best layout. The race presses whatever comes out of it.
struct Skeleton {
  using Race = Solver::Race;
  struct Try {
    Apart::State s;
    double score; // length or overlap, less is better
  };
  Solver &z;
  Race &race;
  Apart search;
  mt19937 rng;
  vector<int> large, small; // the small ones by size
  Skeleton(Race &r, unsigned seed) : z(r.z), race(r), search(z.shapes, r.top, z.locked.size(), seed), rng(seed) {
    double most = 0;
    for (auto &p : search.items)
      most = max(most, p.held ? 0 : p.area);
    for (int i = 0; i < search.n; ++i)
      if (!search.items[i].held)
        (search.items[i].area > .15 * most ? large : small).push_back(i);
    stable_sort(small.begin(), small.end(), [&](int a, int b) { return search.items[a].area > search.items[b].area; });
  }
  double dice() { return rng() / 4294967296.; }
  // Take the small pieces out of the cloth, each one to a place of its own.
  void park(bool away) {
    for (int i : small) {
      search.items[i].held = away;
      if (away)
        search.s.x[i] = -1e6f - 1e4f * float(i);
    }
  }
  // Move everything behind a random line to the left, so that it fits into the new length.
  void shorten(double from) {
    auto &s = search.s;
    const float by = float(from - L), line = float(dice() * L);
    for (int i = 0; i < search.n; ++i)
      if (!search.items[i].held && s.x[i] > line)
        s.x[i] -= by;
    search.len = float(L), search.wide = float(W);
  }
  // Two pieces of about the same size change places.
  void swapAlike() {
    auto &s = search.s;
    const auto &p = search.items;
    const int i = large[rng() % large.size()];
    vector<pair<float, int>> like;
    for (int j : large)
      if (p[j].form != p[i].form)
        like.push_back({abs(p[i].w - p[j].w) + abs(p[i].h - p[j].h), j});
    if (like.empty())
      return;
    sort(like.begin(), like.end());
    const int j = like[rng() % min(like.size(), size_t(12))].second;
    swap(s.x[i], s.x[j]), swap(s.y[i], s.y[j]);
    if (p[i].turn && p[j].turn)
      swap(s.a[i], s.a[j]);
  }
  // Shorter and shorter layouts of the large pieces alone, the shortest first.
  vector<Try> pack(Clock::time_point until) {
    auto &s = search.s;
    search.set(race.top), park(true);
    auto right = [&] {
      float x = 0;
      for (int i : large)
        x = max(x, s.x[i] + search.items[i].w);
      return double(x);
    };
    vector<Try> cores{{s, right()}}, open;
    double cut = .01;
    auto aim = [&] {
      s = cores[0].s, L = cores[0].score * (1 - cut), shorten(cores[0].score), search.begin(), open.clear();
    };
    aim();
    for (int fails = 0; Clock::now() < until;) {
      const double loss = search.separate(50, until, [] { return false; });
      if (loss < 3) { // so little goes away later
        cores.insert(cores.begin(), {s, right()}), fails = 0;
        if (cores.size() > 5)
          cores.pop_back();
        aim();
        continue;
      }
      if (++fails % 12 == 0) {
        cut = max(.001, cut * .6), aim();
        continue;
      }
      open.push_back({s, loss});
      sort(open.begin(), open.end(), [](auto &a, auto &b) { return a.score < b.score; });
      if (open.size() > 6)
        open.pop_back();
      const double u = dice();
      s = open[size_t(u * u * double(open.size()))].s, swapAlike(), search.begin();
    }
    return cores;
  }
  // A whole layout around the large pieces of a core. They keep their places, or spread a little.
  void fillUp(const Try &core) {
    auto &s = search.s;
    park(true), s = core.s;
    const float wide = float(1 + (L / core.score - 1) * dice());
    for (int i : large)
      s.x[i] = search.items[i].w + (s.x[i] - search.items[i].w) * wide;
    park(false);
    fill(search.weight.begin(), search.weight.end(), 1.f);
    for (int i : small)
      s.x[i] = -1e6f - 1e4f * float(i);
    for (int i : small)
      search.insert(i);
  }
  // Seconds for the large pieces, and as many again for the small ones.
  void run(double seconds) {
    const auto now = Clock::now();
    const double left = chrono::duration<double>(deadline - now).count();
    if (left < 4 || large.size() < 4 || race.done()) // the tables alone take up to a second
      return;
    const auto half = chrono::microseconds(int64_t(1e6 * min(seconds, .5 * left)));
    const vector<Try> cores = pack(now + half);
    const auto until = now + 2 * half;
    vector<Pose> v = race.top;
    double cut = .02;
    bool won = false;
    for (int k = 0, fails = 0; Clock::now() < until && !race.done() && cut > .003; ++k) {
      const double old = race.best;
      L = max(race.floor, old * (1 - cut));
      search.len = float(L);
      if (won && k % 2) // go on from the last layout
        search.set(race.top), shorten(old);
      else
        fillUp(cores[size_t(fails) % cores.size()]);
      search.begin();
      Race::Entry e;
      bool good = false;
      auto press = [&] {
        search.get(search.s, v), e.fit = z.startFit(v, W);
        return good = race.press(e, 18);
      };
      search.separate(50, until, press);
      if (good || press()) {
        v = race.top, won = true, fails = 0;
        continue;
      }
      race.add(std::move(e)); // the race may get rid of the rest
      if (++fails % 4 == 0)
        cut *= .6;
    }
  }
};

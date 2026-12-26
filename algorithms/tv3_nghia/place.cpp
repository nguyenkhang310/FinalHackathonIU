// Part A of the TV3 solver: put the pieces down one by one, as far left as they go, then search
// for a better order. Reads one problem from stdin and prints every shorter layout at once.
#include "place_columns.hpp"
#include "place_strips.hpp"
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <iostream>
#include <numeric>
#include <random>
using namespace std;

struct Type {
  int count = 0, wanted = 0; // copies in all, copies still to place around the locks
  bool turn = false, big = false;
  double area = 0, w = 0, h = 0;
  Outline way[2];
  // By half turn. One entry each, or none: on the grid, and against the upper edge of the fabric
  // when that is not on the grid.
  vector<Chords> plain[2], upper[2];
};

struct Problem {
  double W = 0, limit = 0, seconds = 0, bound = 1e18; // bound: length a new layout has to beat
  long long seed = 0, style = 0;
  vector<Type> types;
  vector<Placed> locks;
  vector<vector<Placed>> starts;

  bool read(istream &in) {
    int k, p, b;
    if (!(in >> W >> limit >> seconds >> seed >> style >> k))
      return false;
    types.resize(k);
    for (Type &t : types) {
      int m;
      in >> t.count >> t.turn >> m;
      vector<Point> v(m);
      for (Point &q : v)
        in >> q.x >> q.y;
      t.area = abs(signedArea(v));
      t.way[0] = makeOutline(v);
      for (Point &q : v)
        q = {-q.x, -q.y};
      t.way[1] = makeOutline(v);
      t.w = t.way[0].x1 - t.way[0].x0, t.h = t.way[0].y1 - t.way[0].y0;
      t.wanted = t.count;
    }
    in >> p;
    locks.resize(p);
    for (Placed &q : locks) {
      in >> q.type >> q.half >> q.x >> q.y;
      --types[q.type].wanted;
    }
    in >> b;
    starts.resize(b);
    for (auto &s : starts) {
      int n;
      in >> n;
      s.resize(n);
      for (Placed &q : s)
        in >> q.type >> q.half >> q.x >> q.y;
      bound = min(bound, length(s));
    }
    return bool(in);
  }

  const Outline &shape(const Placed &p) const { return types[p.type].way[p.half]; }

  double length(const vector<Placed> &s) const {
    double x = 0;
    for (const Placed &p : s)
      x = max(x, p.x + shape(p).x1);
    return x;
  }

  bool valid(const vector<Placed> &s) const {
    constexpr double tol = .0015;
    for (size_t i = 0; i < s.size(); ++i) {
      const Outline &a = shape(s[i]);
      if (i >= locks.size() && (s[i].x + a.x0 < -tol || s[i].y + a.y0 < -tol || s[i].y + a.y1 > W + tol))
        return false;
      for (size_t j = max(i + 1, locks.size()); j < s.size(); ++j)
        if (!apart(a, s[i], shape(s[j]), s[j], tol))
          return false;
    }
    return true;
  }
};

// All pieces slide along one axis as far to the low side as they can, passing nobody. Which piece
// is on which side of which stays as it is, so the best positions are a longest path. The locks
// stand first in the list and never move.
struct Slider {
  struct Rule { // position[to] >= position[from] + gap
    int from, to;
    double gap, key;
  };
  vector<Rule> rules;
  vector<double> now, next;

  void slideAll(const Problem &p, vector<Placed> &s, int axis) {
    const int n = int(s.size()), fixed = int(p.locks.size());
    constexpr double near = 250, none = 1e9;
    rules.clear(), now.resize(n), next.resize(n);
    auto low = [&](const Outline &o, int a) { return a ? o.y0 : o.x0; };
    auto high = [&](const Outline &o, int a) { return a ? o.y1 : o.x1; };
    for (int i = 0; i < n; ++i) {
      now[i] = axis ? s[i].y : s[i].x;
      next[i] = i < fixed ? now[i] : min(now[i], -low(p.shape(s[i]), axis));
    }
    for (int i = 0; i < n; ++i)
      for (int j = max(i + 1, fixed); j < n; ++j) {
        const Outline &a = p.shape(s[i]), &b = p.shape(s[j]);
        const double du = now[j] - now[i], dv = axis ? s[j].x - s[i].x : s[j].y - s[i].y;
        if (high(a, !axis) <= low(b, !axis) + dv || high(b, !axis) + dv <= low(a, !axis))
          continue;
        const double after = low(b, axis) + du - high(a, axis),
                     before = low(a, axis) - high(b, axis) - du;
        if (after < near && before < 0) {
          const double g = slide(a.along[axis], b.along[axis], du, dv, none);
          if (g < none)
            rules.push_back({i, j, du - g, now[i]});
        } else if (after >= near)
          rules.push_back({i, j, high(a, axis) - low(b, axis), now[i]});
        if (before < near && after < 0) {
          const double g = slide(b.along[axis], a.along[axis], -du, -dv, none);
          if (g < none)
            rules.push_back({j, i, -du - g, now[j]});
        } else if (before >= near)
          rules.push_back({j, i, high(b, axis) - low(a, axis), now[j]});
      }
    sort(rules.begin(), rules.end(), [](const Rule &a, const Rule &b) { return a.key < b.key; });
    for (int pass = 0;; ++pass) {
      if (pass == 60)
        return; // contacts in a ring that rounding keeps pushing, leave the layout alone
      bool moved = false;
      for (const Rule &r : rules)
        if (r.to >= fixed && next[r.from] + r.gap > next[r.to] + 1e-7)
          next[r.to] = next[r.from] + r.gap, moved = true;
      if (!moved)
        break;
    }
    for (int i = fixed; i < n; ++i)
      (axis ? s[i].y : s[i].x) = min(now[i], next[i]);
  }
};

struct Search {
  using Clock = chrono::steady_clock;
  const Clock::time_point begin = Clock::now();
  Problem p;
  mt19937_64 rng;
  int rows = 0, pieces = 0;
  double dy = 0;
  bool started = false;

  // One piece in the order, and where it stood in the layout the order comes from: a position in
  // put(), and x. The next layout keeps it there unless another place is clearly better.
  struct Turn {
    int type, at = -1, x = 0;
  };
  struct Plan {
    vector<Turn> order;
    double dead = 0; // weight of the cloth shut in behind a piece
  };
  // A finished or running layout. saves[i] is the fabric before piece i * every. `held` pieces
  // stand on the fabric from the start and are not part of the order.
  struct Draft {
    Plan plan;
    vector<Placed> held;
    vector<Fabric> saves;
    vector<Placed> poses;
    double cost = 1e18, length = 1e18;
  };
  static constexpr int stay = 5 * int(unit); // how much better a new place has to be
  Fabric empty, fabric;
  Layers layers; // of fabric
  int every = 8;
  vector<int> cost;
  Slider slider;

  double seconds() const { return chrono::duration<double>(Clock::now() - begin).count(); }
  bool expired() const { return seconds() >= p.seconds; }
  double uniform() { return double(rng() >> 11) * 0x1p-53; }
  int pick(int n) { return int(uniform() * n); }

  // False when some piece is too tall for the fabric.
  bool prepare() {
    rng.seed(uint64_t(p.seed) * 1000003 + 17);
    rows = max(1, int(ceil(p.W / 4)));
    dy = p.W / rows;
    empty.assign(rows, Strip());
    for (Type &t : p.types) {
      pieces += t.wanted;
      for (int half = 0; half <= int(t.turn); ++half) {
        const Outline &o = t.way[half];
        if (t.h > p.W + .002)
          return false;
        // A piece higher than the fabric within the tolerance sticks out half on each side.
        t.plain[half].emplace_back(o, dy, min(0., (p.W - t.h) / 2), rows);
        const double up = t.plain[half][0].rows * dy - t.h;
        if (up > 1e-6)
          t.upper[half].emplace_back(o, dy, up);
      }
    }
    for (const Placed &q : p.locks)
      hold(empty, q);
    every = max(4, pieces / 20);
    double most = 0;
    for (const Type &t : p.types)
      most = max(most, t.area);
    for (Type &t : p.types)
      t.big = t.area > .3 * most;
    return true;
  }

  // Takes up the place of a piece that stands anywhere, not on the grid of the strips.
  void hold(Fabric &f, const Placed &q) const {
    const Outline &o = p.shape(q);
    const int row = clamp(int(floor((q.y + o.y0) / dy)), 0, rows - 1);
    const Chords c(o, dy, max(0., q.y + o.y0 - row * dy));
    const int x = int(floor((q.x + o.x0) * unit));
    for (int j = 0; j < c.rows && row + j < rows; ++j)
      f[row + j].occupy(x + c.l[j], x + c.r[j] + 1);
  }

  // Best place for one more piece of a type: smallest x plus the weighted dead cloth behind it.
  Placed put(Turn &one, double dead, bool replay) {
    const Type &t = p.types[one.type];
    const Chords *item[4];
    int first[4], from[5] = {0}, n = 0;
    for (int half = 0; half <= int(t.turn); ++half) {
      const Chords &c = t.plain[half][0];
      item[n] = &c, first[n] = 0, from[n + 1] = from[n] + rows - c.rows + 1, ++n;
      if (!t.upper[half].empty())
        item[n] = &t.upper[half][0], first[n] = rows - c.rows, from[n + 1] = from[n] + 1, ++n;
    }
    const int m = from[n];
    // Open the most promising position first, then every other one that may still beat it.
    int bound = far, best = -1, bestX = 0;
    auto open = [&](int at) {
      int kind = 0;
      while (at >= from[kind + 1])
        ++kind;
      const Chords &c = *item[kind];
      const Strip *s = fabric.data() + first[kind] + at - from[kind];
      const int x = firstFit(s, c, bound);
      if (x >= bound)
        return;
      double lost = 0;
      if (dead > 0) {
        for (int j = 0; j < c.rows; ++j) {
          int g = 0;
          while (s[j].b[g] < x + c.r[j])
            ++g;
          lost += min(x + c.l[j] - s[j].a[g], deadMost);
        }
        lost *= dead / c.rows;
      }
      if (x + int(lost) < bound)
        bound = x + int(lost), best = at, bestX = x;
    };
    if (replay)
      best = one.at, bestX = one.x;
    else {
      if (one.at >= 0) {
        open(one.at);
        bound -= stay;
      }
      cost.resize(m);
      for (int k = 0; k < n; ++k)
        lowerBounds(fabric, layers, *item[k], first[k], from[k + 1] - from[k], dead, cost.data() + from[k]);
      open(int(min_element(cost.begin(), cost.end()) - cost.begin()));
      for (int at = 0; at < m; ++at)
        if (cost[at] < bound)
          open(at);
    }
    one.at = best, one.x = bestX;
    int kind = 0;
    while (best >= from[kind + 1])
      ++kind;
    const Chords &c = *item[kind];
    const int row = first[kind] + best - from[kind];
    occupy(fabric, layers, c, row, bestX);
    const int half = kind >= 1 + int(!t.upper[0].empty());
    return {one.type, half, bestX / unit + c.x, row * dy + c.y};
  }

  double meanEnd() const {
    double sum = 0;
    for (const Strip &s : fabric)
      sum += s.end() / unit;
    return sum / rows;
  }

  // Places d.plan.order from piece `start` on. False when it passes `most`, or when the time is
  // up, but the very first layout is always finished.
  bool build(Draft &d, const vector<Fabric> &saves, int start, double most) {
    const int slot = start / every, n = int(d.plan.order.size());
    fabric = saves.empty() ? empty : saves[slot];
    layers.load(fabric);
    d.saves.resize(n / every + 1);
    d.poses.resize(n);
    double right = 0;
    for (const Placed &q : d.held)
      right = max(right, q.x + p.shape(q).x1);
    for (int i = 0; i < slot * every; ++i)
      right = max(right, d.poses[i].x + p.shape(d.poses[i]).x1);
    for (int i = slot * every; i < n; ++i) {
      if (i % every == 0)
        d.saves[i / every] = fabric;
      const Placed q = d.poses[i] = put(d.plan.order[i], d.plan.dead, i < start);
      right = max(right, q.x + p.shape(q).x1);
      if (right > most || (started && expired()))
        return false;
    }
    started = true;
    d.length = right;
    // Between layouts of one length, the one with more room at its end is closer to a shorter one.
    d.cost = right + .1 * meanEnd();
    return true;
  }

  void show(char kind, const vector<Placed> &s, double length) {
    printf("%c %.17g %zu\n", kind, length, s.size());
    for (const Placed &q : s)
      printf("%d %d %.17g %.17g\n", q.type, q.half, q.x, q.y);
    fflush(stdout);
  }

  // The best finished layout of every way to begin: one per sorting key, then the columns.
  struct Finished {
    vector<Placed> s;
    double length = 1e18;
    bool shown = false;
  };
  static constexpr int keys = 5;
  Finished family[keys + 1], top; // top: the last layout printed as M
  vector<vector<Placed>> spares;  // printed as S

  // Most of the big pieces lie nearly where the same piece lies in the other layout.
  bool similar(const vector<Placed> &a, const vector<Placed> &b) const {
    vector<char> used(b.size());
    int all = 0, same = 0;
    for (const Placed &q : a) {
      if (!p.types[q.type].big)
        continue;
      ++all;
      const Outline &o = p.shape(q);
      for (size_t i = 0; i < b.size(); ++i) {
        if (used[i] || b[i].type != q.type)
          continue;
        const Outline &r = p.shape(b[i]);
        const double dx = q.x + (o.x0 + o.x1) / 2 - b[i].x - (r.x0 + r.x1) / 2,
                     dy = q.y + (o.y0 + o.y1) / 2 - b[i].y - (r.y0 + r.y1) / 2;
        if (dx * dx + dy * dy < 150 * 150) {
          used[i] = 1, ++same;
          break;
        }
      }
    }
    return same > .7 * all;
  }

  // Prints layouts of another structure than the best one, for nest to begin from as well.
  void offer() {
    vector<Finished *> v;
    for (Finished &f : family)
      if (!f.shown && f.length <= top.length * 1.05)
        v.push_back(&f);
    sort(v.begin(), v.end(), [](auto *a, auto *b) { return a->length < b->length; });
    for (Finished *f : v) {
      if (spares.size() >= 6 || seconds() > 2)
        return;
      bool other = !similar(f->s, top.s);
      for (auto &s : spares)
        other = other && !similar(f->s, s);
      if (other && p.valid(f->s))
        f->shown = true, spares.push_back(f->s), show('S', f->s, f->length);
    }
  }

  // Slides a draft together on the real outlines and prints it when it is the shortest so far.
  void finish(const Draft &d, int kind) {
    vector<Placed> s = p.locks;
    s.insert(s.end(), d.held.begin(), d.held.end());
    s.insert(s.end(), d.poses.begin(), d.poses.end());
    double x = p.length(s);
    for (int round = 0; round < 6; ++round) {
      slider.slideAll(p, s, 0);
      const double now = p.length(s);
      if (now > x - .01 && round)
        break;
      x = now;
      slider.slideAll(p, s, 1);
    }
    slider.slideAll(p, s, 0);
    x = p.length(s);
    if (x < family[kind].length - 1e-3)
      family[kind] = {s, x};
    if (x < min(top.length, p.bound) - 1e-3 && (p.limit <= 0 || x <= p.limit) && p.valid(s))
      show('M', s, x), top = {s, x};
  }

  // Largest first by one measure of size. Noise swaps pieces of nearly the same size.
  vector<Turn> sorted(int key, double noise, bool small = false) {
    vector<pair<double, int>> v;
    for (int i = 0; i < int(p.types.size()); ++i) {
      const Type &t = p.types[i];
      if (small && t.big)
        continue;
      const double size[] = {t.area, t.w * t.w, t.h * t.h, t.w * t.w + t.h * t.h, t.w * t.h};
      for (int c = 0; c < t.wanted; ++c)
        v.push_back({-size[key] * exp(noise * (uniform() - .5)), i});
    }
    stable_sort(v.begin(), v.end());
    vector<Turn> out;
    for (auto &q : v)
      out.push_back({q.second});
    return out;
  }

  // A layout with the big pieces in columns, moved together on the real outlines, and the others
  // around them. No cost when there is none.
  Draft columns() {
    Columns stacks(p.W, rng);
    vector<Columns::Item> items;
    for (int i = 0; i < int(p.types.size()); ++i) {
      const Type &t = p.types[i];
      stacks.add(t.way, t.turn);
      for (int c = 0; t.big && c < t.wanted; ++c)
        items.push_back({i, t.turn ? pick(2) : 0});
    }
    vector<Columns::Column> best = stacks.divide(items, 40000), trial;
    Draft d;
    if (best.empty())
      return d;
    // Which columns stand side by side, and where in a column the spare width goes, decides how
    // far they slide into each other.
    double shortest = 1e18;
    vector<double> y;
    vector<int> spare(best.size()), was = spare;
    for (int step = 0; step < 60; ++step) {
      trial = best, spare = was;
      if (step) {
        const int a = pick(int(trial.size())), b = pick(int(trial.size()));
        if (uniform() < .6)
          swap(trial[a], trial[b]), swap(spare[a], spare[b]);
        else
          spare[a] = pick(4);
      }
      vector<Placed> s;
      double x = 0;
      for (size_t c = 0; c < trial.size(); ++c) {
        const double left = p.W - stacks.height(trial[c], &y);
        const int n = int(trial[c].size());
        double wide = 0;
        for (int i = 0; i < n; ++i) {
          const auto [type, half, shift] = trial[c][i];
          const Outline &o = p.types[type].way[half];
          // 0 spread evenly, 1 all above, 2 all below, 3 one gap in the middle
          const double share[] = {n > 1 ? double(i) / (n - 1) : 0., 0, 1, double(i >= (n + 1) / 2)};
          s.push_back({type, half, x + shift * stacks.cell - o.x0, y[i] + max(0., left) * share[spare[c]] - o.y0});
          wide = max(wide, shift * stacks.cell + o.x1 - o.x0);
        }
        x += wide;
      }
      slider.slideAll(p, s, 0);
      const double length = p.length(s);
      if (length <= shortest)
        shortest = length, best = trial, was = spare, d.held = s;
    }
    vector<Fabric> base(1, empty);
    for (const Placed &q : d.held)
      hold(base[0], q);
    Draft t = d;
    for (double dead : {0., 1.})
      for (int key : {0, 1, 3}) {
        t.plan = {sorted(key, .2, true), dead};
        if (build(t, base, 0, 1e18) && t.cost < d.cost)
          swap(d, t);
      }
    if (d.cost < 1e18)
      finish(d, keys);
    return d;
  }

  // One change of the order. Takes a slightly worse layout now and then, less often over time.
  void improve(Draft &now, int kind, long step) {
    const int n = int(now.plan.order.size());
    const double heat = .001 * pow(.02, double(step % 3000) / 3000);
    trial.plan = now.plan, trial.held = now.held;
    vector<Turn> &o = trial.plan.order;
    int i = pick(n), j = i;
    const double way = uniform();
    if (way < .6) {
      // One of the pieces at the right end goes down earlier.
      int seen = 0;
      for (int k = 0; k < n; ++k)
        if (now.poses[k].x + p.shape(now.poses[k]).x1 > now.length * .99 && pick(++seen) == 0)
          i = k;
      j = pick(i + 1);
      if (way < .4) {
        const Turn v = o[i];
        o.erase(o.begin() + i), o.insert(o.begin() + j, v);
      } else
        swap(o[i], o[j]);
    } else if (way < .75) {
      j = pick(n);
      swap(o[i], o[j]);
    } else if (way < .9) {
      j = pick(n);
      const Turn v = o[i];
      o.erase(o.begin() + i), o.insert(o.begin() + j, v);
    } else {
      j = min(n, i + 3 + pick(8));
      shuffle(o.begin() + i, o.begin() + j, rng);
    }
    int start = 0;
    while (start < n && o[start].type == now.plan.order[start].type)
      o[start] = now.plan.order[start], ++start;
    if (start == n)
      return;
    trial.poses = now.poses;
    const double most = now.cost - heat * now.length * log(1 - uniform());
    if (!build(trial, now.saves, start, most) || trial.cost > most)
      return;
    for (int s = 0; s <= start / every; ++s)
      swap(trial.saves[s], now.saves[s]);
    swap(now, trial);
    if (now.length < top.length * 1.01 && now.cost != trial.cost)
      finish(now, kind);
  }
  Draft trial;

  void run() {
    if (!prepare())
      return;
    Draft now;
    if (!pieces) {
      if (!p.locks.empty())
        finish(now, 0);
      return;
    }
    const double weights[] = {0, .3, 1}, noise = p.seed > 1 ? .2 : 0;
    int from = 0;
    for (double dead : weights)
      for (int key = 0; key < keys; ++key) {
        trial.plan = {sorted(key, noise), dead};
        if (!build(trial, {}, 0, 1e18))
          return;
        finish(trial, key);
        if (trial.cost < now.cost)
          swap(now, trial), from = key;
      }
    // Two families from here on: `now` changes the order of all pieces, `stacked` keeps the big
    // ones in columns. The shorter one gets most of the time.
    Draft stacked;
    if (p.locks.empty() && !expired())
      stacked = columns();
    offer();
    double next = 0;
    for (long step = 0; !expired(); ++step) {
      if (seconds() > next)
        offer(), next = seconds() + .2;
      const bool open = stacked.length < now.length * 1.05;
      if (open && step % 60 == 59) {
        Draft d = columns();
        if (d.cost < stacked.cost)
          stacked = move(d);
      }
      const bool ahead = stacked.length < now.length;
      if (open && !stacked.plan.order.empty() && (step % 4 == 0) != ahead)
        improve(stacked, keys, step);
      else
        improve(now, from, step);
    }
  }
};

int main() {
  ios::sync_with_stdio(false);
  Search s;
  if (!s.p.read(cin)) {
    fputs("bad input\n", stderr);
    return 2;
  }
  s.run();
  puts("E");
  return 0;
}

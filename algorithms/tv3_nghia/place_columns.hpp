// Large pieces such as front and back panels are nearly as long as each other, so they pack best
// as columns: each column is a stack across the fabric, of any sizes and parts, that just fills
// the width. This finds the fewest columns that take all of them.
#pragma once
#include "place_exact.hpp"
#include <random>
#include <vector>

struct Columns {
  static constexpr double cell = 2; // mm along the fabric. Some widths fit by 2 mm only.
  static constexpr int most = 50;   // cells a piece may stand back in its column to nest deeper
  struct Item {
    int type, half, shift = 0; // cells from the left end of the column
  };
  using Column = std::vector<Item>;
  // Lower and upper rim of a piece, seen from its lower left corner, never less than the outline.
  struct Rim {
    std::vector<float> low, high;
    double tall = 0, wide = 0;
  };
  double W;
  std::mt19937_64 &rng;
  std::vector<Rim> rims[2]; // by half turn, then by type
  std::vector<char> turns;
  std::vector<float> sky;

  Columns(double width, std::mt19937_64 &random) : W(width), rng(random) {}
  double uniform() { return double(rng() >> 11) * 0x1p-53; }
  int pick(size_t n) { return int(uniform() * double(n)); }

  void add(const Outline *way, bool turn) {
    turns.push_back(turn);
    for (int half = 0; half <= int(turn); ++half) {
      const Outline &o = way[half];
      Rim r;
      r.tall = o.y1 - o.y0, r.wide = o.x1 - o.x0;
      const int n = std::max(1, int(std::ceil(r.wide / cell - 1e-9)));
      r.low.assign(n, float(r.tall)), r.high.assign(n, 0);
      for (size_t i = 0, k = o.v.size() - 1; i < o.v.size(); k = i++) {
        Point a = o.v[k], b = o.v[i];
        if (a.x > b.x)
          std::swap(a, b);
        const int from = std::clamp(int((a.x - o.x0) / cell - 1e-6), 0, n - 1),
                  to = std::clamp(int((b.x - o.x0) / cell + 1e-6), 0, n - 1);
        // Both ends of the edge inside the cell. An upright edge gives its two corners.
        for (int j = from; j <= to; ++j)
          for (int end : {0, 1}) {
            double y = end ? b.y : a.y;
            if (b.x > a.x) {
              const double x = std::clamp((j + end) * cell + o.x0, a.x, b.x);
              y = a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x);
            }
            r.low[j] = std::min(r.low[j], float(y - o.y0 - 1e-3));
            r.high[j] = std::max(r.high[j], float(y - o.y0 + 1e-3));
          }
      }
      rims[half].push_back(std::move(r));
    }
    if (!turn)
      rims[1].emplace_back();
  }

  const Rim &rim(Item i) const { return rims[i.half][i.type]; }

  // Height of a stack whose pieces settle into each other, and where every piece stands in it.
  double height(const Column &c, std::vector<double> *y = nullptr) {
    double top = 0;
    size_t used = 0;
    if (y)
      y->clear();
    for (Item i : c) {
      const Rim &r = rim(i);
      const size_t at = i.shift, m = r.low.size(), n = at + m;
      if (sky.size() < n)
        sky.resize(n);
      if (used < n)
        std::fill(sky.begin() + used, sky.begin() + n, 0.f), used = n;
      const float *low = r.low.data(), *high = r.high.data();
      float *s = sky.data() + at, up = 0;
      for (size_t k = 0; k < m; ++k)
        up = std::max(up, s[k] - low[k]);
      for (size_t k = 0; k < m; ++k)
        s[k] = up + high[k];
      if (y)
        y->push_back(up);
      top = std::max(top, up + r.tall);
    }
    return top;
  }

  // Overflow is what counts. The length of the column makes pieces of one length find together.
  struct Price {
    double over, cost;
  };
  Price price(const Column &c) {
    double wide = 0;
    for (Item i : c)
      wide = std::max(wide, rim(i).wide + i.shift * cell);
    const double over = std::max(0., height(c) - W);
    return {over, 3 * over + wide};
  }

  // Semi-greedy start: tall pieces first, each into one of the two columns it fits best.
  std::vector<Column> start(std::vector<Item> items, int k) {
    std::vector<std::pair<double, Item>> v;
    for (Item i : items)
      v.push_back({-rim(i).tall * (1 + .1 * uniform()), i});
    std::sort(v.begin(), v.end(), [](auto &a, auto &b) { return a.first < b.first; });
    std::vector<Column> c(k);
    for (auto &[key, i] : v) {
      std::vector<std::pair<double, int>> room;
      for (int a = 0; a < k; ++a) {
        c[a].push_back(i);
        const double left = W - height(c[a]);
        c[a].pop_back();
        room.push_back({left >= 0 ? left : 1e4 - left, a});
      }
      std::sort(room.begin(), room.end());
      c[room[pick(std::min(2, k))].second].push_back(i);
    }
    return c;
  }

  // Anneals until nothing overflows, or to the end when `polish` also wants short columns.
  // Leaves the best layout found in c and tells whether it fits.
  bool anneal(std::vector<Column> &c, int steps, bool polish) {
    std::vector<Price> now;
    double over = 0, cost = 0;
    for (auto &q : c)
      now.push_back(price(q)), over += now.back().over, cost += now.back().cost;
    std::vector<Column> best = c;
    double bestCost = over <= 0 ? cost : 1e18;
    Column x, y;
    for (int step = 0; step < steps && (polish || over > 1e-9); ++step) {
      const double heat = (polish ? 10. : 40.) * std::pow(.01, double(step) / steps);
      const int a = pick(c.size()), b = uniform() < .3 ? a : pick(c.size());
      if (c[a].empty())
        continue;
      x = c[a], y = c[b];
      const int i = pick(x.size());
      const double u = uniform();
      if (a == b) {
        if (u < .4 && turns[x[i].type])
          x[i].half ^= 1;
        else if (u < .8)
          x[i].shift = uniform() < .3 ? 0 : std::clamp(x[i].shift + pick(21) - 10, 0, most);
        else
          std::swap(x[i], x[pick(x.size())]);
      } else if (u < .7 && !y.empty())
        std::swap(x[i], y[pick(y.size())]);
      else {
        y.insert(y.begin() + pick(y.size() + 1), x[i]);
        x.erase(x.begin() + i);
      }
      const Price p = price(x), q = a == b ? Price{0, 0} : price(y);
      const Price was = a == b ? Price{0, 0} : now[b];
      const double worse = p.cost + q.cost - now[a].cost - was.cost;
      if (worse > 0 && uniform() >= std::exp(-worse / heat))
        continue;
      c[a].swap(x), now[a] = p;
      if (a != b)
        c[b].swap(y), now[b] = q;
      over = cost = 0;
      for (const Price &r : now)
        over += r.over, cost += r.cost;
      if (over <= 1e-9 && cost < bestCost - 1e-9)
        best = c, bestCost = cost;
    }
    if (bestCost < 1e18)
      c = best;
    return bestCost < 1e18;
  }

  // Fewest columns for all items, or none when even plenty of columns do not work.
  std::vector<Column> divide(const std::vector<Item> &items, int steps) {
    double tall = 0;
    for (Item i : items)
      tall += rim(i).tall;
    std::vector<Column> best, c = start(items, int(std::ceil(tall / W)) + 1);
    while (anneal(c, steps, false)) {
      best = c;
      if (c.size() < 2)
        break;
      // Empty the column with the least in it and go on from there.
      size_t least = 0;
      for (size_t i = 1; i < c.size(); ++i)
        if (height(c[i]) < height(c[least]))
          least = i;
      const Column rest = c[least];
      c.erase(c.begin() + least);
      for (Item i : rest) {
        size_t low = 0;
        for (size_t k = 1; k < c.size(); ++k)
          if (height(c[k]) < height(c[low]))
            low = k;
        c[low].push_back(i);
      }
    }
    if (!best.empty())
      anneal(best, steps / 2, true);
    return best;
  }
};

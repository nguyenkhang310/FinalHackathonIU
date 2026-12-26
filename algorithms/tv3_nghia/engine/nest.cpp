// SeamNest. Internal coordinates include a half-gap border around the fabric.
// A strip stores outer bounds, never samples at its centre. This makes all
// accepted contacts conservative even on narrow tips and concave edges.
#include <algorithm>
#include <chrono>
#include <climits>
#include <cmath>
#include <cstring>
#include <deque>
#include <iomanip>
#include <iostream>
#include <limits>
#include <map>
#include <memory>
#include <numeric>
#include <random>
#include <tuple>
#include <vector>
using namespace std;
using Clock = chrono::steady_clock;
constexpr double pi = 3.14159265358979323846, inf = 1.e25;
double L, W, R, dy;
int H;
Clock::time_point deadline;
bool expired() { return Clock::now() >= deadline; }
struct Point {
  double x, y;
};
struct Shape {
  int count;
  double area, angle, radius;
  vector<Point> v;
};
struct Pose {
  int id;
  double a, x, y;
};
struct Profile {
  int id;
  double a, x, y, w, h;
  vector<double> l, r;
  double sum = 0;
  int size() const { return (int)l.size(); }
  // A pinned piece can begin anywhere inside a strip.
  Profile(int i, const Shape &s, double angle, bool box, double sub = 0,
          bool edgeBoxes = false, bool euclidean = false)
      : id(i), a(angle) {
    vector<Point> v;
    double x0 = inf, y0 = inf, x1 = -inf, y1 = -inf;
    if (s.radius > 0) {
      x0 = y0 = -s.radius;
      x1 = y1 = s.radius;
    }
    for (auto p : s.v) {
      Point q{p.x * cos(a) - p.y * sin(a), p.x * sin(a) + p.y * cos(a)};
      v.push_back(q);
      x0 = min(x0, q.x);
      x1 = max(x1, q.x);
      y0 = min(y0, q.y);
      y1 = max(y1, q.y);
    }
    x = R - x0;
    y = R - y0 + sub;
    w = x1 - x0 + 2 * R;
    h = y1 - y0 + 2 * R + sub;
    if (w > L + 1e-7 || h > W + dy + 1e-7)
      return;
    for (auto &p : v) {
      p.x += x;
      p.y += y;
    }
    int rows = max(1, (int)ceil(h / dy - 1e-10));
    for (int j = 0; j < rows; ++j) {
      double low = j * dy - R, high = (j + 1) * dy + R;
      double lo = inf, hi = -inf;
      auto take = [&](double t) {
        lo = min(lo, t - R);
        hi = max(hi, t + R);
      };
      if (euclidean) {
        const double bottom = j * dy, top = (j + 1) * dy;
        auto roundEnd = [&](Point q, double radius) {
          double d = max({0., bottom - q.y, q.y - top});
          if (d > radius)
            return;
          double dx = sqrt(max(0., radius * radius - d * d));
          lo = min(lo, q.x - dx);
          hi = max(hi, q.x + dx);
        };
        if (s.radius > 0)
          roundEnd({x, y}, s.radius + R);
        else {
          // The boundary of a segment swept by a disk consists of two
          // parallel lines and two semicircles. Clip each to the strip.
          auto prev = v.back();
          for (auto q : v) {
            roundEnd(q, R);
            if (min(prev.y, q.y) <= high && max(prev.y, q.y) >= low &&
                prev.y != q.y) {
              double dx = q.x - prev.x, sy = q.y - prev.y,
                     t = R / hypot(dx, sy);
              for (double sign : {t, -t}) {
                double px = prev.x - sign * sy, py = prev.y + sign * dx;
                for (double cut : {bottom, top}) {
                  double alpha = (cut - py) / sy;
                  if (alpha >= 0 && alpha <= 1) {
                    lo = min(lo, px + alpha * dx);
                    hi = max(hi, px + alpha * dx);
                  }
                }
              }
            }
            prev = q;
          }
        }
      } else if (s.radius > 0) {
        double dist = max({0., low - y, y - high});
        double b = sqrt(max(0., s.radius * s.radius - dist * dist));
        take(x - b);
        take(x + b);
      } else if (!box) {
        Point prev = v.back();
        for (auto q : v) {
          // In the orthogonal preview, reserve each entire edge's box
          // in every strip it touches. This also separates the projections
          // of long parallel edges for conservative CAD viewers.
          if (edgeBoxes) {
            if (min(q.y, prev.y) <= high && max(q.y, prev.y) >= low) {
              take(q.x);
              take(prev.x);
            }
            prev = q;
            continue;
          }
          if (q.y >= low && q.y <= high)
            take(q.x);
          for (double cut : {low, high})
            if ((q.y > cut) != (prev.y > cut))
              take(prev.x + (q.x - prev.x) * (cut - prev.y) / (q.y - prev.y));
          prev = q;
        }
      }
      if (lo > hi) {
        lo = 0;
        hi = w;
      }
      l.push_back(lo);
      r.push_back(hi);
      sum += lo;
    }
  }
};
struct Item {
  Profile p;
  vector<Pose> parts;
  // If a hole search fails, new empty space can only appear at or beyond
  // a former row end. Keep a conservative lower bound for the next search.
  vector<double> floor{};
  int anchor = 0;
  void reset() {
    floor.assign(H - p.size() + 1, 0.);
    for (int t = 1; t < p.size(); t++)
      if (p.r[t] - p.l[t] > p.r[anchor] - p.l[anchor])
        anchor = t;
  }
};
struct Layout {
  vector<Pose> poses;
  double used = 0;
  int n = 0, pairs = 0, filled = 0, repairs = 0, mixed = 0;
};
struct Row {
  double end = 0, widest = 0;
  vector<pair<double, double>> holes;
  // Subtract one occupied interval. Handles arbitrary fixed pieces too.
  void mark(double a, double b) {
    if (a >= end - 1e-8) {
      if (a > end + .05) {
        holes.push_back({end, a});
        widest = max(widest, a - end);
      }
    } else {
      for (int i = (int)holes.size() - 1; i >= 0; --i) {
        auto [left, right] = holes[i];
        if (right <= a)
          break;
        if (left >= b)
          continue;
        holes.erase(holes.begin() + i);
        if (right > b + .05)
          holes.insert(holes.begin() + i, {b, right});
        if (left < a - .05)
          holes.insert(holes.begin() + i, {left, a});
      }
      widest = 0;
      for (auto [u, v] : holes)
        widest = max(widest, v - u);
    }
    end = max(end, b);
  }
};
#include "compact.hpp"

// A policy is small enough to mutate many times inside a single deadline.
// Keep feasibility independent of the weights used to rank valid contacts.
struct Policy {
  vector<int> ids;
  double cavity = 135., width = .66, join = .25;
  int bias = 0;
};
struct Solver {
  vector<Shape> shapes;
  vector<vector<Item>> singles;
  vector<int> order;
  vector<Pose> locked, warm;
  int mode;
  bool targetOnly = false;
  void prepare() {
    singles.resize(shapes.size());
    for (int i = 0; i < int(shapes.size()); i++) {
      order.push_back(i);
      for (int j = 0; j < 4; j++) {
        Profile f(i, shapes[i], shapes[i].angle + j % 2 * pi + j / 2 * pi / 2, false, 0, false, true);
        if (f.size() && f.size() <= H && f.w <= L + 1e-8)
          singles[i].push_back({f, {{i, f.a, f.x, f.y}}});
      }
    }
    stable_sort(order.begin(), order.end(), [&](int a, int b) { return shapes[a].area > shapes[b].area; });
  }
  struct Branch {
    Layout plan;
    vector<Row> rows;
    vector<int> starts, ends;
    double rank = 0;
    size_t laid = 0; // the first pieces came as lanes
  };
  // Mean front of a branch. Voids that the smallest type still fits into count less.
  double skyline(const Branch &b, double smallest) const {
    double sum = 0, rough = 0;
    for (int t = 0; t < H; ++t) {
      auto &row = b.rows[t];
      sum += row.end;
      if (row.widest > smallest)
        for (auto [l, r] : row.holes)
          sum -= .55 * max(0., r - l - .6 * smallest);
      if (t)
        rough += abs(row.end - b.rows[t - 1].end);
    }
    return sum / H + b.plan.used * .08 + .004 * rough;
  }
#include "relocate.hpp"
#include "place.hpp"
#include "laneplan.hpp"
#include "bands.hpp"
#include "ties.hpp"
#include "lanes.hpp"
};
int main() {
  ios::sync_with_stdio(false);
  cin.tie(nullptr);
  int k, upper, lower, rounds, ms;
  double step, gap;
  Solver s;
  if (!(cin >> L >> W >> gap >> step >> k >> s.mode >> upper >> lower >>
        rounds >> ms))
    return 1;
  deadline = Clock::now() + chrono::milliseconds(ms);
  R = gap / 2.;
  L += gap;
  W += gap;
  H = max(1, int(ceil(W / step)));
  dy = W / H;
  s.shapes.resize(k);
  for (auto &p : s.shapes) {
    int m;
    cin >> p.count >> p.area >> p.angle >> p.radius >> m;
    p.v.resize(m);
    for (auto &q : p.v)
      cin >> q.x >> q.y;
  }
  int pins;
  cin >> pins;
  s.locked.resize(pins);
  for (auto &b : s.locked)
    cin >> b.id >> b.a >> b.x >> b.y;
  int size = 0;
  if (cin >> size) {
    s.warm.resize(size);
    for (auto &b : s.warm)
      cin >> b.id >> b.a >> b.x >> b.y;
    if (!cin)
      return 2;
  }
  cin >> s.targetOnly;
  if (!cin || s.mode != 40)
    return 3;
  auto res = lower <= upper ? s.laneDrafts(lower, rounds) : Layout{};
  cout << setprecision(17) << res.n << " " << res.used << " " << res.pairs
       << " " << res.filled << " " << res.repairs << " " << expired();
  cout << "\n";
  for (auto &p : res.poses)
    cout << p.id << " " << p.a << " " << p.x << " " << p.y << "\n";
}

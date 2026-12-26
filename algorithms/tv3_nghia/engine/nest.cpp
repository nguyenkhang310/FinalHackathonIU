// Markers on cloth of a fixed width, as short as possible. Every piece stands at 0 or 180 degrees
// and may touch its neighbours. The program reads one problem, prints every shorter layout it finds
// and goes on from there until its time is over. The format is in main().
#include <algorithm>
#include <chrono>
#include <climits>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <deque>
#include <iomanip>
#include <iostream>
#include <map>
#include <memory>
#include <numeric>
#include <random>
#include <tuple>
#include <vector>
using namespace std;
using Clock = chrono::steady_clock;
constexpr double pi = 3.14159265358979323846, inf = 1.e25;
// The cloth of the present search. L is the length to reach, it shrinks with every layout found.
// The width is cut into H strips of dy mm.
double L, W, dy;
int H;
Clock::time_point deadline;
bool expired() { return Clock::now() >= deadline; }
double since(Clock::time_point t) { return chrono::duration<double>(Clock::now() - t).count(); }
struct Point {
  double x, y;
};
struct Shape {
  int count;
  bool turn; // may also stand at 180 degrees
  double area, w, h;
  Point mid;       // of the box, in the coordinates of the input
  vector<Point> v; // around that middle
};
// Where the middle of a piece lies. a is 1 when the piece is turned by 180 degrees.
struct Pose {
  int id, a;
  double x, y;
};
// Outer bounds of a piece in every strip it touches. x, y is the middle inside the profile.
struct Profile {
  int id, a;
  double x, y, w, h;
  vector<double> l, r;
  double sum = 0;
  int size() const { return int(l.size()); }
  // A piece can begin anywhere inside its first strip, sub mm above the lower edge.
  Profile(int i, const Shape &s, int half, double sub = 0)
      : id(i), a(half), x(s.w / 2), y(s.h / 2 + sub), w(s.w), h(s.h + sub) {
    const int rows = max(1, int(ceil(h / dy - 1e-10)));
    l.assign(rows, inf), r.assign(rows, -inf);
    const double t = a ? -1 : 1;
    Point p{x + t * s.v.back().x, y + t * s.v.back().y};
    for (auto v : s.v) {
      const Point q{x + t * v.x, y + t * v.y};
      const double lo = min(p.y, q.y), hi = max(p.y, q.y);
      const int j0 = clamp(int(floor(lo / dy)), 0, rows - 1), j1 = clamp(int(floor(hi / dy)), 0, rows - 1);
      for (int j = j0; j <= j1; ++j) {
        double from = p.x, to = q.x;
        if (hi > lo) {
          const double slope = (q.x - p.x) / (q.y - p.y);
          from = p.x + slope * (clamp(j * dy, lo, hi) - p.y), to = p.x + slope * (clamp((j + 1) * dy, lo, hi) - p.y);
        }
        l[j] = min({l[j], from, to}), r[j] = max({r[j], from, to});
      }
      p = q;
    }
    sum = accumulate(l.begin(), l.end(), 0.);
  }
};
// The chords of a piece at the middle of n strips, wider by some mm on both sides or smaller when
// that is negative. x, y is the middle of the piece in the frame of the first strip.
void chords(const Shape &s, int a, double x, double y, int n, double wider, vector<double> &l, vector<double> &r) {
  l.assign(n, inf), r.assign(n, -inf);
  const double t = a ? -1 : 1;
  Point p{x + t * s.v.back().x, y + t * s.v.back().y};
  for (auto v : s.v) {
    const Point q{x + t * v.x, y + t * v.y};
    if (q.y != p.y) {
      const int j0 = max(0, int(ceil(min(q.y, p.y) / dy - .5))), j1 = min(n - 1, int(floor(max(q.y, p.y) / dy - .5)));
      const double slope = (q.x - p.x) / (q.y - p.y), more = wider * min(2., sqrt(1 + slope * slope));
      for (int j = j0; j <= j1; ++j) {
        const double at = q.x + slope * ((j + .5) * dy - q.y);
        l[j] = min(l[j], at - more), r[j] = max(r[j], at + more);
      }
    }
    p = q;
  }
  // A tip can vanish between its sides. A strip just outside the outline gets the width of the next one.
  int good = -1;
  for (int j = 0; j < n; ++j)
    if (l[j] < inf) {
      if (l[j] >= r[j])
        l[j] = (l[j] + r[j]) / 2 - .005, r[j] = l[j] + .01;
      if (good < 0)
        good = j;
    }
  for (int j = 0; j < n; ++j)
    if (l[j] < inf)
      good = j;
    else if (good >= 0)
      l[j] = l[good], r[j] = r[good];
    else
      l[j] = x - s.w / 2, r[j] = x + s.w / 2;
}
// The strips of the search, replaced for a while.
struct Strips {
  const double width = W, old = dy;
  const int count = H;
  Strips(double height, double strip) { W = height, H = max(1, int(ceil(height / strip - 1e-9))), dy = W / H; }
  ~Strips() { W = width, dy = old, H = count; }
  Strips(const Strips &) = delete;
};
#include "compact.hpp"
struct Solver {
  vector<Shape> shapes;
  vector<int> order;    // types, the largest first
  vector<Pose> locked;  // stand still, first in every layout
  vector<Pose> pins;    // the same as they came
  double reach = 0;     // no layout is shorter than its locked pieces
#include "relocate.hpp"
#include "patch.hpp"
#include "polish.hpp"
#include "race.hpp"
};
#include "nfp.hpp" // in this order

#include "apart.hpp"
void solve(Solver &s, const vector<vector<Pose>> &starts, double limit, unsigned seed, int) {
  for (auto &p : s.shapes)
    if (p.count && p.h > W + .002)
      return; // no cloth is long enough
  s.prepare();
  Solver::Race race(s, limit, seed);
  for (auto &v : starts)
    race.keep(v, false);
  if (race.top.empty())
    race.begin();
  if (race.top.empty())
    return;
  // The large pieces take 15% of the time, and nothing shorter shows up until then. With a lot of time
  // a quick round goes first.
  Skeleton skeleton(race, seed);
  double pack = .15 * chrono::duration<double>(deadline - Clock::now()).count();
  if (pack > 4)
    skeleton.run(2), pack -= 2;
  skeleton.run(pack);
  race.run();
}
// Input, mm: W limit seconds seed style | K, then count turn m x1 y1 .. xm ym per type | P locked
// pieces "type half x y" | B layouts to start from, each N and N lines like that, locked ones first.
// A vertex v of a piece lies at (half ? -v : v) + (x, y). Every better layout leaves as "M length N"
// and its pieces, "E" closes the output.
int main() {
  ios::sync_with_stdio(false);
  cin.tie(nullptr);
  double limit, seconds;
  unsigned seed;
  int style, n;
  Solver s;
  if (!(cin >> W >> limit >> seconds >> seed >> style >> n) || n < 1)
    return 1;
  deadline = Clock::now() + chrono::microseconds(int64_t(1e6 * seconds));
  s.shapes.resize(n);
  for (auto &p : s.shapes) {
    int m = 0;
    cin >> p.count >> p.turn >> m;
    if (!cin || m < 3)
      return 1;
    p.v.resize(m);
    double x0 = inf, y0 = inf, x1 = -inf, y1 = -inf, twice = 0;
    for (auto &q : p.v)
      cin >> q.x >> q.y, x0 = min(x0, q.x), x1 = max(x1, q.x), y0 = min(y0, q.y), y1 = max(y1, q.y);
    p.mid = {(x0 + x1) / 2, (y0 + y1) / 2}, p.w = x1 - x0, p.h = y1 - y0;
    for (auto &q : p.v)
      q.x -= p.mid.x, q.y -= p.mid.y;
    Point a = p.v.back();
    for (auto b : p.v)
      twice += a.x * b.y - a.y * b.x, a = b;
    p.area = abs(twice) / 2;
  }
  auto pieces = [&](vector<Pose> &to, vector<Pose> *raw = nullptr) {
    int many = 0;
    cin >> many;
    if (!cin || many < 0)
      return false;
    to.resize(many);
    for (auto &p : to) {
      cin >> p.id >> p.a >> p.x >> p.y;
      if (!cin || p.id < 0 || p.id >= n)
        return false;
      if (raw)
        raw->push_back(p);
      const Point &m = s.shapes[p.id].mid;
      p.x += p.a ? -m.x : m.x, p.y += p.a ? -m.y : m.y;
    }
    return true;
  };
  int many = 0;
  if (!pieces(s.locked, &s.pins) || !(cin >> many))
    return 1;
  vector<vector<Pose>> starts(many);
  for (auto &v : starts)
    if (!pieces(v))
      return 1;
  solve(s, starts, limit, seed, style);
  cout << "E" << endl;
}

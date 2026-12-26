// nest.cpp with apart.hpp in front of its race. The problem and the output are the same.
#define main nest_main
#include "nest.cpp"
#undef main
#include "nfp.hpp"

#include "apart.hpp"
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
  for (auto &p : s.shapes)
    if (p.count && p.h > W + .002)
      starts.clear(), seconds = 0; // no cloth is long enough
  if (seconds > 0) {
    s.prepare();
    Solver::Race race(s, limit, seed);
    for (auto &v : starts)
      race.keep(v, false);
    if (race.top.empty())
      race.begin();
    if (!race.top.empty()) {
      Skeleton(race, seed).run();
      race.run();
    }
  }
  cout << "E" << endl;
}

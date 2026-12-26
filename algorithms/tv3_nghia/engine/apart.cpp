// The same problem and the same output as nest.cpp, solved by apart.hpp.
#define main nest_main
#include "nest.cpp"
#undef main
#ifdef TV3_TRACE
const auto born = Clock::now();
#define TRACE(x) x
#else
#define TRACE(x)
#endif
#include "nfp.hpp"
#include "apart.hpp"
struct Search {
  Solver &z;
  Solver::Race &race;
  Apart search;
  mt19937 rng;
  struct Try {
    Apart::State s;
    double loss;
  };
  vector<Try> pool;
  double cut = KNOB(CUT, .003), pressing = 0;
  int presses = 0;
  Search(Solver::Race &r, unsigned seed) : z(r.z), race(r), search(z.shapes, r.top, z.locked.size(), seed), rng(seed) {}
  // Move everything behind a random line to the left, so that it fits into the new length.
  void shorten(double from) {
    auto &s = search.s;
    const float by = float(from - L), line = float(rng() / 4294967296. * L);
    for (int i = 0; i < search.n; ++i)
      if (!search.items[i].held && s.x[i] > line)
        s.x[i] -= by;
    search.len = float(L), search.wide = float(W);
  }
  // Two large pieces change places, and the small ones on top of them go along.
  void swapLarge() {
    auto &s = search.s;
    vector<int> large;
    double most = 0;
    for (auto &p : search.items)
      most = max(most, p.held ? 0 : p.area);
    for (int i = 0; i < search.n; ++i)
      if (!search.items[i].held && search.items[i].area > .3 * most)
        large.push_back(i);
    for (int k = 0; k < 20 && large.size() > 1; ++k) {
      const int i = large[rng() % large.size()], j = large[rng() % large.size()];
      if (search.items[i].form == search.items[j].form)
        continue;
      const float dx = s.x[j] - s.x[i], dy = s.y[j] - s.y[i];
      vector<pair<int, int>> along;
      for (int q = 0; q < search.n; ++q) {
        const auto &p = search.items[q];
        if (q == i || q == j || p.held || p.area > .3 * most)
          continue;
        auto on = [&](int b) { return abs(s.x[q] - s.x[b]) < search.items[b].w && abs(s.y[q] - s.y[b]) < search.items[b].h; };
        if (on(i))
          along.push_back({q, 1});
        else if (on(j))
          along.push_back({q, -1});
      }
      s.x[i] += dx, s.y[i] += dy, s.x[j] -= dx, s.y[j] -= dy;
      for (auto [q, t] : along)
        s.x[q] += float(t) * dx, s.y[q] += float(t) * dy;
      return;
    }
  }
  // Two pieces of about the same size change places.
  void swapAlike() {
    auto &s = search.s;
    const auto &p = search.items;
    vector<int> loose;
    double sum = 0;
    for (int i = 0; i < search.n; ++i)
      if (!p[i].held)
        loose.push_back(i), sum += sqrt(p[i].area);
    double at = rng() / 4294967296. * sum;
    int i = loose[0];
    for (int k : loose)
      if ((at -= sqrt(p[k].area)) <= 0) {
        i = k;
        break;
      }
    vector<pair<float, int>> like;
    for (int j : loose)
      if (p[j].form != p[i].form)
        like.push_back({abs(p[i].w - p[j].w) + abs(p[i].h - p[j].h), j});
    if (like.empty())
      return;
    sort(like.begin(), like.end());
    const int j = like[rng() % min(like.size(), size_t(KNOB(ALIKE, 12)))].second;
    swap(s.x[i], s.x[j]), swap(s.y[i], s.y[j]);
    if (p[i].turn && p[j].turn)
      swap(s.a[i], s.a[j]);
  }
  // From the shortest layout to the present length: cut at a random line, then share the overlap.
  bool restart() {
    search.set(race.top), shorten(race.best), search.clampAll();
    if (KNOB(EASE, 1) > 0) {
      vector<Pose> v = race.top;
      search.get(search.s, v);
      Fit f = z.startFit(v, W);
      if (!Solver::smooth(f, 12)) {
        const double old = race.best;
        race.keep(Solver::Race::poses(f), true);
        return race.best < old;
      }
      search.set(Solver::Race::poses(f));
    }
    search.begin();
    return false;
  }
  bool press() {
    vector<Pose> v = race.top;
    search.get(search.s, v);
    const double old = race.best;
    Fit f = z.startFit(v, W);
    const auto began = Clock::now();
    const double left = Solver::smooth(f, 20);
    pressing += since(began), ++presses;
    if (left > 0)
      return false;
    race.keep(Solver::Race::poses(f), true);
    return race.best < old;
  }
  void run(Clock::time_point until) {
    int fails = 0;
    auto aim = [&] {
      pool.clear();
      for (;;) {
        L = max(race.floor, race.best * (1 - cut));
        if (Clock::now() >= until || race.done() || !restart())
          return;
        cut = min(.01, cut * KNOB(GROW, 1.3));
      }
    };
    aim();
    while (Clock::now() < until && !race.done()) {
      const auto began = Clock::now();
      bool good = false;
      const double loss = search.separate(int(KNOB(PATIENCE, 100)), until, [&] { return good = press(); });
      good = good || (loss <= 0 && press());
      TRACE(cerr << "t " << since(born) << " L " << L << " loss " << loss << " took " << since(began) << " best " << race.best << " rounds "
                 << search.rounds << " scans " << search.scans << " tries " << search.tries << " tables " << search.tables.count << " presses "
                 << presses << " " << pressing << " s\n");
      if (good) {
        cut = min(.01, cut * KNOB(GROW, 1.3)), fails = 0, aim();
        continue;
      }
      if (++fails % int(KNOB(FAILS, 6)) == 0) {
        cut = max(.0003, cut * .5), aim();
        continue;
      }
      pool.push_back({search.s, loss});
      sort(pool.begin(), pool.end(), [](auto &a, auto &b) { return a.loss < b.loss; });
      if (pool.size() > 6)
        pool.pop_back();
      const double u = rng() / 4294967296., kind = rng() / 4294967296.;
      if (kind < KNOB(FRESH, .2)) {
        if (restart())
          aim();
        continue;
      }
      search.s = pool[size_t(u * u * double(pool.size()))].s;
      if (kind > 1 - KNOB(BIG, 0))
        swapLarge();
      else
        for (int k = 0; k < int(KNOB(SWAPS, 1)); ++k)
          swapAlike();
      search.begin();
    }
  }
};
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
      const double left = chrono::duration<double>(deadline - Clock::now()).count();
      Search(race, seed).run(Clock::now() + chrono::microseconds(int64_t(1e6 * KNOB(PART, 1) * left)));
      race.run();
    }
  }
  cout << "E" << endl;
}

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
  bool relays = false;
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
  // Settle the large pieces alone, that is quick, then look for a place for all small ones.
  void relay(Clock::time_point until) {
    auto &s = search.s;
    auto &p = search.items;
    double most = 0;
    for (auto &q : p)
      most = max(most, q.held ? 0 : q.area);
    vector<int> large, small;
    for (int i = 0; i < search.n; ++i)
      if (!p[i].held)
        (p[i].area > KNOB(LARGE, .15) * most ? large : small).push_back(i);
    if (large.size() < 2)
      return;
    for (int i : small)
      p[i].held = true, s.x[i] = -1e6f - 1e4f * float(i);
    for (int k = 0, m = 1 + int(rng() % int(KNOB(MIX, 3))); k < m; ++k) {
      const int i = large[rng() % large.size()], j = large[rng() % large.size()];
      swap(s.x[i], s.x[j]), swap(s.y[i], s.y[j]);
      if (p[i].turn && rng() % 4 == 0)
        s.a[i] = !s.a[i];
    }
    search.begin();
    search.separate(int(KNOB(LONE, 60)), until, [] { return false; });
    stable_sort(small.begin(), small.end(), [&](int a, int b) { return p[a].area > p[b].area; });
    fill(search.weight.begin(), search.weight.end(), 1.f);
    for (int i : small)
      search.insert(i), p[i].held = false;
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
  // Pack the large pieces alone, as short as possible. They decide the length, and without the small
  // ones a round costs little. Then the small ones look for a place between them.
  void skeleton(Clock::time_point until, Clock::time_point later, Clock::time_point latest) {
    auto &s = search.s;
    auto &p = search.items;
    double most = 0;
    for (auto &q : p)
      most = max(most, q.held ? 0 : q.area);
    vector<int> large, small;
    for (int i = 0; i < search.n; ++i)
      if (!p[i].held)
        (p[i].area > KNOB(LARGE, .15) * most ? large : small).push_back(i);
    if (large.size() < 4)
      return;
    stable_sort(small.begin(), small.end(), [&](int a, int b) { return p[a].area > p[b].area; });
    search.set(race.top), search.wide = float(W);
    auto park = [&](bool away) {
      for (int i : small) {
        p[i].held = away;
        if (away)
          s.x[i] = -1e6f - 1e4f * float(i);
      }
    };
    park(true);
    auto right = [&] {
      float x = 0;
      for (int i : large)
        x = max(x, s.x[i] + p[i].w);
      return double(x);
    };
    struct Core {
      double len;
      Apart::State s;
    };
    vector<Core> cores{{right(), s}}; // the shortest first
    vector<Try> tries;
    double shrink = KNOB(CORECUT, .01);
    int fails = 0, solved = 0, all = 0;
    const double whole = race.best;
    auto aim = [&] {
      s = cores[0].s, L = cores[0].len * (1 - shrink), shorten(cores[0].len), search.begin(), tries.clear();
    };
    aim();
    while (Clock::now() < until && !race.done()) {
      const double loss = search.separate(int(KNOB(COREROUNDS, 50)), until, [] { return false; });
      ++all;
      if (loss < KNOB(CORELOSS, 3)) {
        cores.insert(cores.begin(), {right(), s}), ++solved, fails = 0;
        if (cores.size() > 5)
          cores.pop_back();
        aim();
        continue;
      }
      tries.push_back({s, loss});
      sort(tries.begin(), tries.end(), [](auto &a, auto &b) { return a.loss < b.loss; });
      if (tries.size() > 6)
        tries.pop_back();
      if (++fails % int(KNOB(COREFAILS, 12)) == 0) {
        shrink = max(.001, shrink * .6), aim();
        continue;
      }
      const double u = rng() / 4294967296.;
      s = tries[size_t(u * u * double(tries.size()))].s, swapAlike(), search.begin();
    }
    TRACE(cerr << "CORE large " << large.size() << " first " << cores.back().len << " length " << cores[0].len << " solved " << solved << "/" << all
               << " rounds " << search.rounds << " whole " << whole << "\n");
    vector<Pose> v = race.top;
    double cut = KNOB(FILLCUT, .02);
    bool fresh = true;
    for (int k = 0, bad = 0; Clock::now() < later && !race.done() && cut > KNOB(FILLEND, .003); ++k) {
      const double old = race.best;
      L = max(race.floor, old * (1 - cut));
      search.len = float(L);
      const bool again = !fresh && k % 2; // go on from the last success instead
      const Core &core = cores[size_t(bad) % cores.size()];
      double before = 0;
      if (again) {
        park(false), search.set(race.top), shorten(old), search.begin();
      } else {
        park(true), s = core.s;
        // Somewhere between the present place and evenly spread over the new length.
        const float wide = float(1 + (L / core.len - 1) * (rng() / 4294967296.));
        for (int i : large)
          s.x[i] = p[i].w + (s.x[i] - p[i].w) * wide;
        if (rng() / 4294967296. < KNOB(VARY, 0)) // another order of the large pieces
          swapAlike(), search.begin(), search.separate(int(KNOB(VARYROUNDS, 25)), later, [] { return false; });
        park(false);
        for (int i : small)
          s.x[i] = -1e6f - 1e4f * float(i);
        fill(search.weight.begin(), search.weight.end(), 1.f);
        for (int i : small)
          search.insert(i);
        search.begin(), before = search.total();
      }
      Solver::Race::Entry e;
      bool good = false;
      auto press = [&] {
        search.get(search.s, v), e.fit = z.startFit(v, W);
        return good = race.press(e, 18);
      };
      const double loss = search.separate(int(KNOB(FILLROUNDS, 50)), later, press);
      if (!good)
        press();
      TRACE(cerr << "FILL " << k << " again " << again << " cut " << cut << " before " << before << " loss " << loss << " pressed " << e.loss << " best "
                 << race.best << " t " << since(born) << "\n");
      if (good)
        v = race.top, fresh = false, bad = 0, later = max(later, min(latest, Clock::now() + (later - until))); // as long as it pays
      else {
        if (KNOB(GIVE, 1) > 0)
          race.add(std::move(e)); // the race may get rid of the rest
        if (++bad % int(KNOB(FILLFAILS, 4)) == 0)
          cut *= .6;
      }
    }
    park(false);
  }
  // One more way to a new layout next to race.repair(): kick, let the pieces search, press what is left.
  bool separate(Clock::time_point until) {
    using Race = Solver::Race;
    const bool leader = race.pool.empty() || rng() % 100 < unsigned(KNOB(LEAD, 33));
    search.len = float(L), search.wide = float(W);
    if (leader)
      search.set(race.top), shorten(race.best);
    else
      search.set(Race::poses(race.pool[rng() % race.pool.size()].fit));
    if (!leader || rng() % 2)
      swapAlike();
    search.begin();
    vector<Pose> v = race.top;
    Race::Entry e;
    auto press = [&] {
      search.get(search.s, v), e.fit = z.startFit(v, W);
      return race.press(e, 18);
    };
    bool good = false;
    const double loss = search.separate(int(KNOB(PATIENCE, 100)), until, [&] { return good = press(); });
    if (good || press())
      return true;
    TRACE(cerr << "gls loss " << loss << " pressed " << e.loss << " pool " << (race.pool.empty() ? -1 : race.pool[0].loss) << "\n");
    race.add(std::move(e));
    return false;
  }
  // The race of race.hpp with a third kind of step. The time is shared between them.
  void mix() {
    race.retarget();
    auto last = Clock::now();
    const double share[3] = {KNOB(REPAIR, 1), KNOB(POLISH, 1), KNOB(GLS, 0)};
    double cost[3] = {0, 0, 0};
    int won[3] = {0, 0, 0}, many[3] = {0, 0, 0};
    while (!race.done()) {
      int k = 0;
      for (int i = 1; i < 3; ++i)
        if (share[i] > 0 && (share[k] <= 0 || cost[i] / share[i] < cost[k] / share[k]) && !(i == 1 && race.pool.empty()))
          k = i;
      const auto start = Clock::now();
      const bool good = k == 0 ? race.repair() : k == 1 ? race.polish() : separate(deadline);
      cost[k] += since(start), ++many[k], won[k] += good;
      if (good) {
        race.cut = min(.01, race.cut * 1.3), last = Clock::now(), race.retarget();
      } else if (since(last) > 3 && race.cut > .0005) {
        race.cut *= .6, last = Clock::now(), race.retarget();
      }
    }
    TRACE(cerr << "MIX repair " << won[0] << "/" << many[0] << " " << cost[0] << "s polish " << won[1] << "/" << many[1] << " " << cost[1] << "s gls "
               << won[2] << "/" << many[2] << " " << cost[2] << "s rounds " << search.rounds << " tables " << search.tables.count << "\n");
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
      const bool was = relays;
      relays = false;
      const double loss = search.separate(int(KNOB(PATIENCE, 100)), until, [&] { return good = press(); });
      good = good || (loss <= 0 && press());
      TRACE(cerr << (was ? "R " : "- ") << "t " << since(born) << " L " << L << " loss " << loss << " took " << since(began) << " best " << race.best << " rounds "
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
      if (kind > 1 - KNOB(RELAY, .5))
        relay(until), relays = true;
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
      const double all = chrono::duration<double>(deadline - Clock::now()).count();
      auto after = [&](double share) { return deadline - chrono::microseconds(int64_t(1e6 * (1 - share) * all)); };
      if (KNOB(CORE, .15) > 0) {
        Search q(race, seed);
        const auto top = race.top;
        const double best = race.best;
        q.skeleton(after(KNOB(CORE, .15)), after(KNOB(CORE, .15) + KNOB(FILL, .15)), after(KNOB(LATEST, 0)));
        TRACE(cerr << "after core " << race.best << "\n");
        if (race.best < best && race.best > best * (1 - KNOB(CLEAR, .03)) && KNOB(DUEL, .12) > 0) {
          const auto end = deadline;
          struct Side {
            vector<Pose> top;
            double best, cut;
            vector<Solver::Race::Entry> pool;
          } side[2] = {{top, best, .01, {}}, {race.top, race.best, .01, race.pool}};
          for (auto &a : side) {
            race.top = a.top, race.best = a.best, race.pool = a.pool, race.cut = a.cut;
            deadline = min(end, Clock::now() + chrono::microseconds(int64_t(1e6 * KNOB(DUEL, .12) * all)));
            race.run();
            a = {race.top, race.best, race.cut, race.pool};
            TRACE(cerr << "DUEL " << race.best << "\n");
          }
          deadline = end;
          if (side[0].best < side[1].best)
            race.top = side[0].top, race.best = side[0].best, race.pool = side[0].pool, race.cut = side[0].cut;
        }
      }
      if (KNOB(MIXED, 1) > 0)
        Search(race, seed).mix();
      const double left = chrono::duration<double>(deadline - Clock::now()).count();
      Search(race, seed).run(Clock::now() + chrono::microseconds(int64_t(1e6 * KNOB(PART, 1) * left)));
      race.run();
    }
  }
  cout << "E" << endl;
}

// Shorter and shorter layouts, inside Solver after polish.hpp. All layouts of the race are pressed
// into a cloth a little shorter than the best one found so far. The overlap that is left tells how
// close each one is. Whoever gets rid of it is printed, the cloth gets shorter and all go on from
// where they stand.
struct Race {
  struct Entry {
    Fit fit;
    double loss = inf;
    size_t laid = 0; // the first pieces belong to lanes
    int visits = 0;
    double rank() const { return loss * (1 + .5 * visits); }
  };
  static constexpr size_t most = 5;
  Solver &z;
  const double limit;
  mt19937 rng;
  double best = inf; // length of the shortest layout
  vector<Pose> top;
  vector<Entry> pool; // the least overlap first
  double cut = .01;   // the next cloth is shorter by this share
  double floor;       // nothing can be shorter
  struct Cloth { // raster of the repairs, a little higher than the real cloth
    double height;
    deque<Patch::Stock> stocks;
  };
  deque<Cloth> cloths;
  unique_ptr<Polish::Kit> kit;
  Race(Solver &s, double longest, unsigned seed) : z(s), limit(longest), rng(4051 + 977 * seed), floor(s.reach) {
    double area = 0;
    for (auto &p : z.shapes)
      area += p.area * p.count, floor = max(floor, p.w);
    floor = max(floor, area / W);
    kit = make_unique<Polish::Kit>(z);
    for (double rise : {0., 8., 16.}) {
      cloths.push_back({W + rise * min(1., W / 1500), {}});
      const Strips raster(cloths.back().height, 4);
      for (double slack : {.32, .45, .2, .1})
        cloths.back().stocks.emplace_back(z, slack, 0);
    }
  }
  static vector<Pose> poses(const Fit &f) {
    vector<Pose> v;
    for (auto &b : f.v)
      v.push_back({b.id, b.a, b.c.x, b.c.y});
    return v;
  }
  // Take over a valid layout, print it when it is the shortest.
  void keep(vector<Pose> v, bool print) {
    double low = inf, far = 0;
    for (auto &p : v)
      low = min(low, p.x - z.shapes[p.id].w / 2);
    for (auto &p : v) {
      if (z.locked.empty())
        p.x -= low;
      far = max(far, p.x + z.shapes[p.id].w / 2);
    }
    if (far >= best - 1e-7)
      return;
    best = far, top = std::move(v);
    if (!print || (limit > 0 && best > limit + .002))
      return;
    cout << "M " << setprecision(17) << best << " " << top.size() << "\n";
    for (size_t i = 0; i < top.size(); ++i) {
      Pose p = top[i];
      const Point &m = z.shapes[p.id].mid;
      p.x -= p.a ? -m.x : m.x, p.y -= p.a ? -m.y : m.y;
      if (i < z.pins.size())
        p = z.pins[i];
      cout << p.id << " " << p.a << " " << p.x << " " << p.y << "\n";
    }
    cout << flush;
  }
  void add(Entry e) {
    if (pool.size() > 1 && e.loss > 1000)
      return;
    pool.push_back(std::move(e));
    sort(pool.begin(), pool.end(), [](auto &a, auto &b) { return a.loss < b.loss; });
    if (pool.size() > most)
      pool.pop_back();
  }
  // Press into the present cloth. True when the layout is valid.
  bool press(Entry &e, int rounds) {
    e.fit.len = L, e.fit.width = W;
    e.loss = smooth(e.fit, rounds);
    if (!e.loss)
      keep(poses(e.fit), true);
    return !e.loss;
  }
  // Another length for all. A layout that fits at once leads to the next length.
  void retarget() {
    for (bool again = true; again && !expired();) {
      again = false;
      L = max(floor, best * (1 - cut));
      vector<Entry> old;
      swap(old, pool);
      Entry first;
      first.fit = z.startFit(top, W);
      old.insert(old.begin(), std::move(first));
      for (auto &e : old) {
        e.visits = 0;
        again |= press(e, 12);
        if (e.loss)
          add(std::move(e));
      }
    }
  }
  // Repair a layout on the raster until it is some mm shorter, then press it.
  bool repair() {
    const auto &cloth = cloths[rng() % cloths.size()];
    const bool leader = pool.empty() || rng() % 3 == 0;
    const Entry *from = leader ? nullptr : &pool[rng() % pool.size()];
    vector<Pose> v = leader ? top : poses(from->fit);
    Entry e;
    e.laid = leader ? 0 : from->laid;
    if (z.locked.empty())
      for (auto &p : v)
        p.y *= cloth.height / W;
    {
      const Strips raster(cloth.height, 4);
      Patch patch(z, cloth.stocks[rng() % cloth.stocks.size()], v, e.laid, unsigned(rng()));
      patch.begin();
      bool shorter = false;
      const auto start = Clock::now();
      const double time = .25 * (1 << rng() % 3);
      while (since(start) < time && !expired())
        if (patch.work(20))
          v = patch.poses(), patch.begin(), shorter = true;
      if (!shorter)
        return false;
    }
    e.fit = z.startFit(v, W);
    if (press(e, 18))
      return true;
    add(std::move(e));
    return false;
  }
  bool polish() {
    if (pool.empty())
      return false;
    auto &e = *min_element(pool.begin(), pool.end(), [](auto &a, auto &b) { return a.rank() < b.rank(); });
    ++e.visits;
    if (!Polish(z, *kit, e.laid, unsigned(rng())).run(e.fit, e.loss, 1.))
      return false;
    keep(poses(e.fit), true);
    return true;
  }
  void run() {
    retarget();
    auto last = Clock::now();
    double repairs = 0, polishes = 0;
    while (!expired() && best > floor + .01) {
      const auto start = Clock::now();
      const bool raster = pool.empty() || repairs <= polishes;
      const bool good = raster ? repair() : polish();
      (raster ? repairs : polishes) += since(start);
      TRACE(cerr << (raster ? "repair " : "polish ") << good << " best " << best << " L " << L << " loss "
                 << (pool.empty() ? -1 : pool[0].loss) << " pool " << pool.size() << " t " << since(born) << "\n");
      if (good) {
        cut = min(.01, cut * 1.3), last = Clock::now();
        retarget();
      } else if (since(last) > 3 && cut > .0005) {
        cut *= .6, last = Clock::now();
        retarget();
      }
    }
  }
};
void solve(const vector<vector<Pose>> &starts, double limit, unsigned seed, int) {
  prepare();
  double longest = 0, area = 0;
  for (auto &s : shapes)
    area += s.area * s.count, longest = max(longest, s.w);
  L = max({longest, reach, area / W});
  Race race(*this, limit, seed);
  for (auto &v : starts)
    race.keep(v, false);
  if (race.top.empty()) {
    vector<Pose> v = locked;
    vector<int> left;
    for (auto &s : shapes)
      left.push_back(s.count);
    for (auto &p : locked)
      --left[p.id];
    for (size_t i = 0; i < shapes.size(); ++i)
      for (int k = 0; k < left[i]; ++k)
        v.push_back({int(i), 0, -inf, 0});
    for (L = 1.6 * L + 500; !expired() && race.top.empty(); L *= 1.3) {
      Race::Entry e;
      {
        const Strips raster(W, 4);
        Patch patch(*this, race.cloths[0].stocks[0], v, 0, seed);
        if (!patch.complete())
          continue;
        e.fit = startFit(patch.poses(), W);
      }
      const double old = L;
      for (L = min(L, e.fit.right() + 5); L < 1.3 * old && !race.press(e, 40);)
        L *= 1.01;
      L = old;
    }
  }
  TRACE(cerr << "start " << race.best << " t " << since(born) << "\n");
  if (!race.top.empty())
    race.run();
}

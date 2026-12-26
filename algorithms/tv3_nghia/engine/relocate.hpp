// Press a complete layout that may overlap into the cloth, inside Solver.
vector<Outline> outlines;
void prepare() {
  auto thickness = [](const Shape &s) {
    double around = 0;
    Point p = s.v.back();
    for (auto q : s.v)
      around += hypot(q.x - p.x, q.y - p.y), p = q;
    return make_pair(2 * s.area / around, around);
  };
  double thin = inf;
  for (auto &s : shapes)
    thin = min(thin, thickness(s).first);
  for (auto &s : shapes) {
    const auto [thick, around] = thickness(s);
    const double step = thick > 45 ? max(80., around / 24) : max({9., .8 * thin, around / 80});
    for (int a : {0, 1})
      outlines.emplace_back(s, a, step);
  }
  for (size_t i = 0; i < shapes.size(); ++i)
    order.push_back(int(i));
  stable_sort(order.begin(), order.end(), [&](int a, int b) { return shapes[a].area > shapes[b].area; });
  for (auto &p : locked)
    reach = max(reach, p.x + shapes[p.id].w / 2);
}
Fit startFit(const vector<Pose> &poses, double width) const {
  Fit a;
  a.outlines = &outlines;
  a.locked = locked.size();
  a.width = width, a.len = L;
  for (auto &p : poses)
    a.v.push_back({p.id, p.a, {p.x, p.y}});
  return a;
}
// Shrink the layout to the size of the cloth and push the pieces apart. Extrapolate short successful
// steps and keep the best places. Returns the overlap that is left, 0 for a valid layout.
static double smooth(Fit &a, int rounds) {
  const double width = a.width, len = a.len;
  double x = max(len, a.right()), y = width, best = inf;
  for (int i = 0; i < int(a.v.size()); ++i)
    y = max(y, a.v[i].c.y + a.shape(i).h);
  int stalled = 0;
  vector<Body> found;
  vector<V> from(a.v.size());
  for (int t = 0; t < rounds && !expired(); t++) {
    a.len = max(len, x * .991), a.width = max(width, y * .98);
    if (!a.linearize(t < 2 ? 18 : 8))
      break;
    if (a.len == len && a.width == width) {
      const size_t before = a.knots.size();
      if (a.solved())
        return 0;
      if (a.knots.size() > before && !a.linearize(8))
        break;
      if (a.total == 0)
        break;
      stalled = a.total < best * .95 ? 0 : stalled + 1;
      if (a.total < best)
        best = a.total, found = a.v;
      if (stalled >= 4)
        break;
    }
    a.weight = (x > len || y > width) ? .004 : (a.total > 30 ? .001 : 0);
    for (size_t i = 0; i < a.v.size(); ++i)
      from[i] = a.v[i].c;
    a.newton(20, 40, 1 - a.len / x, 1 - a.width / y, .01);
    if (x == len && y == width && t > 0 && a.total > .2 && a.total < 5000) {
      double most = 0;
      for (size_t i = 0; i < a.v.size(); ++i)
        most = max(most, sqrt(norm2(a.v[i].c - from[i])));
      const double more = min(1.4, 2. / (most + 1e-6));
      for (size_t i = a.locked; i < a.v.size(); ++i)
        a.v[i].c = a.v[i].c + (a.v[i].c - from[i]) * more;
    }
    x = a.len, y = a.width;
  }
  a.len = len, a.width = width;
  if (best < inf)
    a.v = std::move(found), a.linearize(8);
  return best;
}
// A strip can hide the corners of a piece between two chords, about this much on both sides.
static double hidden(const Shape &s, double slack) { return slack * min(1., sqrt(s.area) / 92); }
// Horizontal chords through the true outline. Only the search uses them, press() checks the rest.
static void sampleChords(Profile &f, const Shape &s, double slack) {
  if (f.size() < 3)
    return;
  const double span = hidden(s, slack);
  const int n = max(2, int(round((s.h - 2 * span) / dy)));
  f.y = dy * n / 2;
  chords(s, f.a, f.x, f.y, n, -span, f.l, f.r);
  f.sum = accumulate(f.l.begin(), f.l.end(), 0.);
}

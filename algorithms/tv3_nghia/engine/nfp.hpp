// How deep one piece lies in another, read from a table instead of the outlines. For two pieces that
// only slide, all places of the second one where it meets the first form one polygon (the no-fit
// polygon). A table holds the distance to its boundary on a grid, positive inside: that is the
// shortest way that takes the two apart.
//
// The boundary comes from the convolution of both outlines. At any point its winding number counts
// the common parts of the two pieces, so a sweep over every row and column of the grid finds the
// exact places where contact begins. Needs struct Point and <algorithm, cmath, cstdint, memory, vector>.
struct Form { // an outline without needless vertices, counterclockwise, around the middle of its box
  double w = 0, h = 0;
  vector<Point> v;
  vector<double> angle, turn; // of the edge that leaves a vertex, and between the two edges there
  static double wrap(double a) { return a - 2 * M_PI * floor(a / (2 * M_PI)); }
  Form() {}
  Form(vector<Point> p, double slack) {
    double twice = 0;
    for (size_t i = 0; i < p.size(); ++i) {
      const Point a = p[i], b = p[(i + 1) % p.size()];
      twice += a.x * b.y - a.y * b.x;
    }
    if (twice < 0)
      reverse(p.begin(), p.end());
    double x0 = 1e18, x1 = -1e18, y0 = 1e18, y1 = -1e18;
    for (auto &q : p)
      x0 = min(x0, q.x), x1 = max(x1, q.x), y0 = min(y0, q.y), y1 = max(y1, q.y);
    w = x1 - x0, h = y1 - y0;
    for (auto &q : p)
      q.x -= (x0 + x1) / 2, q.y -= (y0 + y1) / 2;
    // Keep the ends of the longest way across, then whatever is further than slack from a chord.
    const int n = p.size();
    int a = 0, b = 0;
    for (int i = 0; i < n; ++i)
      if (hypot(p[i].x - p[0].x, p[i].y - p[0].y) > hypot(p[b].x - p[0].x, p[b].y - p[0].y))
        b = i;
    vector<char> stay(n);
    stay[a] = stay[b] = 1;
    vector<pair<int, int>> open{{a, b}, {b, a + n}};
    while (!open.empty()) {
      const auto [i, k] = open.back();
      open.pop_back();
      const Point s = p[i % n], d{p[k % n].x - s.x, p[k % n].y - s.y};
      const double r = d.x * d.x + d.y * d.y;
      double most = slack;
      int cut = -1;
      for (int j = i + 1; j < k; ++j) {
        const Point q{p[j % n].x - s.x, p[j % n].y - s.y};
        const double t = r > 0 ? clamp((q.x * d.x + q.y * d.y) / r, 0., 1.) : 0;
        const double far = hypot(q.x - t * d.x, q.y - t * d.y);
        if (far > most)
          most = far, cut = j;
      }
      if (cut >= 0)
        stay[cut % n] = 1, open.push_back({i, cut}), open.push_back({cut, k});
    }
    for (int i = 0; i < n; ++i)
      if (stay[i])
        v.push_back(p[i]);
    angles();
  }
  void angles() {
    const size_t n = v.size();
    angle.resize(n), turn.resize(n);
    for (size_t i = 0; i < n; ++i)
      angle[i] = atan2(v[(i + 1) % n].y - v[i].y, v[(i + 1) % n].x - v[i].x);
    for (size_t i = 0; i < n; ++i)
      turn[i] = wrap(angle[i] - angle[(i + n - 1) % n] + M_PI) - M_PI;
  }
  Form turned() const {
    Form f = *this;
    for (auto &q : f.v)
      q = {-q.x, -q.y};
    f.angles();
    return f;
  }
};
struct Table {
  static constexpr float unit = 1 / 16.f; // mm of one step of the numbers
  static constexpr int pitch = 16;        // mm between the nodes of the coarse copy
  static constexpr float step = .25f;      // cost of one step in the coarse copy
  float x0 = 0, y0 = 0, cell = 0, inv = 0;
  int nx = 0, ny = 0;
  vector<int16_t> v;
  int cx = 0, cy = 0, stride = 0; // the coarse copy, and the part of each of its rows that is not empty
  vector<uint8_t> coarse[2];
  vector<pair<int, int>> part[2];
  // What a depth costs. The first millimetre is the dearest, so one deep overlap is better than many
  // small ones, and the piece that causes it moves out.
  static float cost(float depth) { return 3 * sqrt(depth); }
  // Depth of the second piece at d = its middle - the middle of the first one. Negative when apart.
  float at(float dx, float dy) const {
    const float a = (dx - x0) * inv, b = (dy - y0) * inv;
    if (!(a >= 0 && b >= 0 && a < float(nx - 1) && b < float(ny - 1)))
      return -4;
    const int i = int(a), j = int(b);
    const float s = a - float(i), t = b - float(j);
    const int16_t *p = v.data() + size_t(j) * nx + i, *q = p + nx;
    const float low = float(p[0]) + s * float(p[1] - p[0]), high = float(q[0]) + s * float(q[1] - q[0]);
    return (low + t * (high - low)) * unit;
  }
  // The place where the outline of the sum is crossed, on one line of the grid.
  struct Cross {
    float at;
    int step, seg;
  };
  struct Seg {
    double x, y, dx, dy;
    int sign;
  };
  Table(const Form &a, const Form &b, bool half) {
    // The set of all d with a common point is a + (-b).
    static thread_local vector<Seg> segs;
    segs.clear();
    const double s = half ? 1 : -1, turn = half ? 0 : M_PI;
    // An edge goes along with every vertex of the other piece where its direction lies between the
    // two edges. Equal directions count as if the first piece were turned back a hair.
    constexpr double hair = 1e-9;
    auto edges = [&](const Form &p, const Form &q, double ps, double qs, double more) {
      const size_t np = p.v.size(), nq = q.v.size();
      for (size_t i = 0; i < np; ++i) {
        const Point u = p.v[i], w = p.v[(i + 1) % np];
        const double dx = ps * (w.x - u.x), dy = ps * (w.y - u.y);
        for (size_t k = 0; k < nq; ++k) {
          const double t = q.turn[k], in = q.angle[k] - t; // direction of the edge that arrives
          const double rel = p.angle[i] + more - in;
          const bool with = t > 0 ? Form::wrap(rel) < t : Form::wrap(-rel) < -t;
          if (with)
            segs.push_back({ps * u.x + qs * q.v[k].x, ps * u.y + qs * q.v[k].y, dx, dy, t > 0 ? 1 : -1});
        }
      }
    };
    edges(a, b, 1, s, -hair - turn);
    edges(b, a, s, 1, hair + turn);
    const double w = (a.w + b.w) / 2, h = (a.h + b.h) / 2;
    const double size = 2 * min(w, h) > 130 ? 8 : 4;
    cell = float(size), inv = 1 / cell;
    nx = 2 * int(ceil(w / size)) + 3, ny = 2 * int(ceil(h / size)) + 3;
    x0 = -cell * float((nx - 1) / 2), y0 = -cell * float((ny - 1) / 2);
    static thread_local vector<float> px, py, far; // closest known boundary point of each node
    static thread_local vector<char> in;
    const int all = nx * ny;
    px.assign(all, 0), py.assign(all, 0), far.assign(all, 1e12f), in.assign(all, 0);
    sweep(segs, true, px, py, far, in);
    sweep(segs, false, px, py, far, in);
    spread(px, py, far, in);
    v.resize(all);
    const float cap = 2 * cell;
    for (int k = 0; k < all; ++k) {
      const float d = sqrt(far[k]);
      v[k] = int16_t(int((in[k] ? min(d, 2000.f) : -min(d, cap)) / unit + (in[k] ? .5f : -.5f)));
    }
    // The coarse copy, and the same turned by 180 degrees. Eight zeros behind every row.
    const int skip = pitch / int(cell);
    cx = (nx - 1) / skip + 1, cy = (ny - 1) / skip + 1, stride = cx + 8;
    for (int turned : {0, 1}) {
      coarse[turned].assign(size_t(stride) * cy, 0), part[turned].assign(cy, {0, 0});
      for (int j = 0; j < cy; ++j) {
        int from = cx, to = 0;
        for (int i = 0; i < cx; ++i) {
          const int row = turned ? cy - 1 - j : j, col = turned ? cx - 1 - i : i;
          // A piece that is some mm away from a tight gap must still see it, so 8 mm hardly count.
          const float full = float(max<int16_t>(0, v[size_t(row) * skip * nx + col * skip])) * unit;
          const float d = cost(full < 8 ? full / 10 : full - 7.2f);
          coarse[turned][size_t(j) * stride + i] = uint8_t(min(255.f, d / step + .9f));
          if (d > 0)
            from = min(from, i), to = i + 1;
        }
        part[turned][j] = {min(from, to), to};
      }
    }
  }
  // Follow every row (or column) of the grid. Contact begins and ends where the winding number
  // leaves and reaches zero. The nodes near such a place get their distance to that edge.
  void sweep(const vector<Seg> &segs, bool rows, vector<float> &px, vector<float> &py, vector<float> &far, vector<char> &in) {
    const int lines = rows ? ny : nx, nodes = rows ? nx : ny;
    const double l0 = rows ? y0 : x0, n0 = rows ? x0 : y0, step = 1. / cell;
    static thread_local vector<Cross> hits;
    static thread_local vector<int> from;
    from.assign(lines + 2, 0);
    auto each = [&](auto act) {
      for (int k = 0; k < int(segs.size()); ++k) {
        const Seg &s = segs[k];
        const double a = rows ? s.y : s.x, d = rows ? s.dy : s.dx, b = a + d;
        if (d == 0)
          continue;
        const int j0 = max(0, int(ceil((min(a, b) - l0) * step))), j1 = min(lines, int(ceil((max(a, b) - l0) * step)));
        if (j0 < j1)
          act(k, s, a, d, j0, j1);
      }
    };
    each([&](int, const Seg &, double, double, int j0, int j1) {
      for (int j = j0; j < j1; ++j)
        ++from[j + 2];
    });
    for (int j = 2; j < lines + 2; ++j)
      from[j] += from[j - 1];
    hits.resize(from[lines + 1]);
    each([&](int k, const Seg &s, double a, double d, int j0, int j1) {
      const double c = rows ? s.x : s.y, slope = (rows ? s.dx : s.dy) / d;
      const int dir = ((d > 0) == rows ? -1 : 1) * s.sign;
      for (int j = j0; j < j1; ++j)
        hits[from[j + 1]++] = {float(c + slope * (l0 + j * double(cell) - a)), dir, k};
    });
    for (int j = 0; j < lines; ++j) {
      Cross *b = hits.data() + from[j], *e = hits.data() + from[j + 1];
      sort(b, e, [](const Cross &p, const Cross &q) { return p.at < q.at || (p.at == q.at && p.step > q.step); });
      int depth = 0;
      double begin = 0;
      for (Cross *c = b; c < e; ++c) {
        const int old = depth;
        depth += c->step;
        if ((old > 0) == (depth > 0))
          continue;
        near(segs[c->seg], rows, j, c->at, px, py, far);
        if (depth > 0)
          begin = c->at;
        else if (rows) {
          const int i0 = max(0, int(ceil((begin - n0) * step))), i1 = min(nodes - 1, int(floor((c->at - n0) * step)));
          for (int i = i0; i <= i1; ++i)
            in[size_t(j) * nx + i] = 1;
        }
      }
    }
  }
  // Nodes around the crossing of a line with an edge. The part of the edge far from there may be
  // hidden behind another one, so it does not count.
  void near(const Seg &s, bool rows, int line, float at, vector<float> &px, vector<float> &py, vector<float> &far) const {
    const float x = rows ? at : x0 + float(line) * cell, y = rows ? y0 + float(line) * cell : at;
    const float dx = float(s.dx), dy = float(s.dy), r = dx * dx + dy * dy, len = sqrt(r);
    const float here = (float(x - s.x) * dx + float(y - s.y) * dy) / r, reach = 1.5f * cell / len;
    const float lo = max(0.f, here - reach) - here, hi = min(1.f, here + reach) - here;
    const int i0 = int((x - x0) * inv), j0 = int((y - y0) * inv);
    const int ia = max(0, i0 - 1), ib = min(nx - 1, i0 + (rows ? 2 : 1));
    const int ja = max(0, j0 - 1), jb = min(ny - 1, j0 + (rows ? 1 : 2));
    for (int j = ja; j <= jb; ++j)
      for (int i = ia; i <= ib; ++i) {
        const float nxp = x0 + float(i) * cell - x, nyp = y0 + float(j) * cell - y;
        const float t = min(hi, max(lo, (nxp * dx + nyp * dy) / r));
        const float ex = nxp - t * dx, ey = nyp - t * dy, d = ex * ex + ey * ey;
        const size_t k = size_t(j) * nx + i;
        if (d < far[k])
          far[k] = d, px[k] = x + t * dx, py[k] = y + t * dy;
      }
  }
  // Hand the closest boundary point on to the nodes further inside.
  void spread(vector<float> &px, vector<float> &py, vector<float> &far, const vector<char> &in) const {
    auto take = [&](size_t k, size_t from, float x, float y) {
      const float ex = x - px[from], ey = y - py[from], d = ex * ex + ey * ey;
      if (far[from] < 1e11f && d < far[k])
        far[k] = d, px[k] = px[from], py[k] = py[from];
    };
    auto pass = [&](int j0, int j1, int dj) {
      for (int j = j0; j != j1; j += dj) {
        const float y = y0 + float(j) * cell;
        const size_t row = size_t(j) * nx, old = row - ptrdiff_t(dj) * nx;
        for (int k = -1; k <= 1; ++k) {
          float *__restrict fx = px.data() + row, *__restrict fy = py.data() + row, *__restrict f = far.data() + row;
          const float *__restrict gx = px.data() + old + k, *__restrict gy = py.data() + old + k, *__restrict g = far.data() + old + k;
          const char *__restrict is = in.data() + row;
          for (int i = 1; i < nx - 1; ++i) {
            const float ex = x0 + float(i) * cell - gx[i], ey = y - gy[i], d = ex * ex + ey * ey;
            const bool less = is[i] && g[i] < 1e11f && d < f[i];
            f[i] = less ? d : f[i], fx[i] = less ? gx[i] : fx[i], fy[i] = less ? gy[i] : fy[i];
          }
        }
        for (int i = 1; i < nx - 1; ++i)
          if (in[row + i])
            take(row + i, row + i - 1, x0 + float(i) * cell, y);
        for (int i = nx - 2; i > 0; --i)
          if (in[row + i])
            take(row + i, row + i + 1, x0 + float(i) * cell, y);
      }
    };
    pass(1, ny - 1, 1), pass(ny - 2, 0, -1);
  }
};
// The tables of all pairs, each one made when it is needed for the first time.
struct Tables {
  vector<Form> forms;
  vector<unique_ptr<Table>> made;
  int count = 0;
  size_t bytes = 0;
  double seconds = 0;
  int add(const vector<Point> &v, double slack = .1) {
    forms.emplace_back(v, slack);
    return int(forms.size()) - 1;
  }
  void open() { made.clear(), made.resize(forms.size() * forms.size() * 2); }
  // Piece b against a, half when one of them is turned and the other one is not. a <= b.
  const Table &get(int a, int b, bool half) {
    auto &t = made[(size_t(a) * forms.size() + b) * 2 + half];
    if (!t) {
      t = make_unique<Table>(forms[a], forms[b], half);
      ++count, bytes += 2 * (t->v.size() + t->coarse[0].size());
    }
    return *t;
  }
  // For a place of b and a in the cloth, d = b - a.
  float depth(int a, bool turnA, int b, bool turnB, float dx, float dy) {
    if (a > b)
      swap(a, b), swap(turnA, turnB), dx = -dx, dy = -dy;
    if (turnA)
      dx = -dx, dy = -dy;
    return get(a, b, turnA != turnB).at(dx, dy);
  }
};

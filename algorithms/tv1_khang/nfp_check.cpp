// Test program: print the no-fit outline depth for offsets read from stdin.
// Input: two polygons (count, then x y), a turn flag for B, then offsets.
#include "geometry.hpp"
#include <cstdio>
int main() {
  Poly p[2];
  for (Poly &q : p) {
    int n;
    if (scanf("%d", &n) != 1)
      return 1;
    q.resize(n);
    for (Pt &v : q)
      if (scanf("%lf %lf", &v.x, &v.y) != 2)
        return 1;
    if (signedArea(q) < 0)
      std::reverse(q.begin(), q.end());
  }
  double tol;
  if (scanf("%lf", &tol) != 1)
    return 1;
  for (Poly &q : p)
    if (tol > 0)
      q = simplifyOutward(q, tol);
  for (Pt &v : p[1])
    v = v * -1.0;
  auto a = convexParts(p[0]), b = convexParts(p[1]);
  Outline o = outlineOf(a, b);
  double sum = 0;
  for (auto &c : a)
    sum += signedArea(c);
  printf("%zu %zu %zu %.6f %.6f\n", a.size(), b.size(), o.exact.size(), sum, signedArea(p[0]));
  double x, y;
  while (scanf("%lf %lf", &x, &y) == 2)
    printf("%.6f %.6f\n", o.depth(float(x), float(y)), o.depthExact({x, y}));
}

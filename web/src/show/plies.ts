// Plies that were taken apart: real sheets with two sides, an edge and folds.
import { BufferAttribute, BufferGeometry } from "three";
import { box } from "../geometry";
import type { Laid, Put } from "./parts";
import { net, tile } from "./parts";

/** One sheet as a closed body. `y` is 1 on the right side and 0 on the wrong side. */
class Sheet {
  p: number[] = [];
  n: number[] = [];
  uv: number[] = [];
  tint: number[] = [];
  mark: number[] = [];
  heart: number[] = [];
  index: number[] = [];
  constructor(
    private L: number,
    private W: number,
  ) {}
  /** `points` in millimetres, `rim` the points of the outline in order. */
  add(
    points: [number, number][],
    triangles: number[],
    rim: number[],
    tint: number[],
    mark: number[],
    /** The middle and how far the cloth reaches from it, in metres. */
    heart: number[],
  ) {
    const X = (x: number) => (x - this.L / 2) / 1000,
      Z = (y: number) => (this.W / 2 - y) / 1000;
    const put = (i: number, y: number, n: number[]) => {
      const x = X(points[i][0]),
        z = Z(points[i][1]);
      this.p.push(x, y, z);
      this.n.push(...n);
      this.uv.push(x / tile, z / tile);
      this.tint.push(...tint);
      this.mark.push(...mark);
      this.heart.push(...heart);
      return this.p.length / 3 - 1;
    };
    const top = this.p.length / 3;
    points.forEach((_, i) => put(i, 1, [0, 1, 0]));
    const low = this.p.length / 3;
    points.forEach((_, i) => put(i, 0, [0, -1, 0]));
    for (let k = 0; k < triangles.length; k += 3) {
      const [a, b, c] = triangles.slice(k, k + 3);
      this.index.push(top + a, top + b, top + c, low + a, low + c, low + b);
    }
    rim.forEach((a, k) => {
      const b = rim[(k + 1) % rim.length],
        [x0, y0] = points[a],
        [x1, y1] = points[b],
        l = Math.hypot(x1 - x0, y1 - y0) || 1,
        n = [(y1 - y0) / l, 0, (x1 - x0) / l];
      const p = put(a, 0, n),
        q = put(b, 0, n),
        r = put(a, 1, n),
        s = put(b, 1, n);
      this.index.push(p, q, r, r, q, s);
    });
  }
  done() {
    const g = new BufferGeometry();
    for (const [name, list, size] of [
      ["position", this.p, 3],
      ["normal", this.n, 3],
      ["uv", this.uv, 2],
      ["aTint", this.tint, 3],
      ["aMark", this.mark, 3],
      ["aHeart", this.heart, 4],
    ] as const)
      g.setAttribute(name, new BufferAttribute(new Float32Array(list), size));
    g.setIndex(this.index);
    return g;
  }
}
/** One ply after the cut. The marks are the same as on the pieces of the stack. */
export function cutPly(
  laid: Laid,
  items: Put[],
  L: number,
  W: number,
  most: number,
): BufferGeometry {
  const s = new Sheet(L, W),
    mark = laid.caps.getAttribute("aMark"),
    tint = laid.caps.getAttribute("aTint");
  // Large markers get larger triangles, so that every machine can turn them.
  const longest = Math.max(75, Math.sqrt((L * W * 2) / most));
  let first = 0;
  items.forEach((_, i) => {
    const v = laid.outlines[i],
      n = net(v, longest, 0),
      b = box(v);
    // The points of the outline come first and in order.
    const rim: number[] = [];
    for (let k = 0; k < n.rim; k++) rim.push(k);
    const cx = (b.x0 + b.x1) / 2,
      cy = (b.y0 + b.y1) / 2;
    s.add(
      n.p,
      n.index,
      rim,
      [tint.getX(first), tint.getY(first), tint.getZ(first)],
      [mark.getX(first), mark.getY(first), mark.getZ(first)],
      [
        (cx - L / 2) / 1000,
        (W / 2 - cy) / 1000,
        Math.max(60, (b.x1 - b.x0) / 2) / 1000,
        Math.max(60, (b.y1 - b.y0) / 2) / 1000,
      ],
    );
    first += v.length;
  });
  return s.done();
}
/** One ply before the cut, from edge to edge. */
export function wholePly(L: number, W: number): BufferGeometry {
  const s = new Sheet(L, W),
    n = Math.ceil(L / 70),
    m = Math.ceil(W / 50),
    p: [number, number][] = [],
    index: number[] = [];
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= m; j++) p.push([(L * i) / n, (W * j) / m]);
  const at = (i: number, j: number) => i * (m + 1) + j;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++)
      index.push(
        ...[at(i, j), at(i + 1, j), at(i + 1, j + 1)],
        ...[at(i, j), at(i + 1, j + 1), at(i, j + 1)],
      );
  const rim: number[] = [];
  for (let i = 0; i < n; i++) rim.push(at(i, 0));
  for (let j = 0; j < m; j++) rim.push(at(n, j));
  for (let i = n; i > 0; i--) rim.push(at(i, m));
  for (let j = m; j > 0; j--) rim.push(at(0, j));
  // Long cloth hangs over the two long edges only.
  s.add(p, index, rim, [0, 0, 0], [-2, 0, -1], [0, 0, 1e4, W / 2000]);
  return s.done();
}

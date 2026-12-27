import type { Margin, XY } from "./domain";

export type Box = { x0: number; y0: number; x1: number; y1: number };
const boxes = new WeakMap<XY[], Box>();
export function box(v: XY[]): Box {
  let b = boxes.get(v);
  if (!b) {
    b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const [x, y] of v) {
      b.x0 = Math.min(b.x0, x);
      b.x1 = Math.max(b.x1, x);
      b.y0 = Math.min(b.y0, y);
      b.y1 = Math.max(b.y1, y);
    }
    boxes.set(v, b);
  }
  return b;
}
export const shift = (v: XY[], dx: number, dy: number): XY[] =>
  v.map(([x, y]) => [x + dx, y + dy]);
export function turn(v: XY[]): XY[] {
  const { x0, x1, y0, y1 } = box(v);
  return v.map(([x, y]) => [x0 + x1 - x, y0 + y1 - y]);
}
function inside(v: XY[], x: number, y: number) {
  let on = false;
  for (let i = 0, j = v.length - 1; i < v.length; j = i++) {
    const [a, b] = v[i],
      [c, d] = v[j];
    if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) on = !on;
  }
  return on;
}
/** The way back through a flat picture: nine numbers, row by row, and their inverse. */
export function inverse([a, b, c, d, e, f, g, h, i]: number[]) {
  return [
    ...[e * i - f * h, c * h - b * i, b * f - c * e],
    ...[f * g - d * i, a * i - c * g, c * d - a * f],
    ...[d * h - e * g, b * g - a * h, a * e - b * d],
  ];
}
export function through(m: number[], [x, y]: XY): XY {
  const z = m[6] * x + m[7] * y + m[8];
  return [(m[0] * x + m[1] * y + m[2]) / z, (m[3] * x + m[4] * y + m[5]) / z];
}
/** How far a point lies from an outline, 0 inside it. */
export function gap(v: XY[], [x, y]: XY) {
  if (inside(v, x, y)) return 0;
  let least = Infinity;
  for (let i = 0, j = v.length - 1; i < v.length; j = i++) {
    const [a, b] = v[j],
      [dx, dy] = [v[i][0] - a, v[i][1] - b],
      long = dx * dx + dy * dy;
    const t = long
      ? Math.min(1, Math.max(0, ((x - a) * dx + (y - b) * dy) / long))
      : 0;
    least = Math.min(least, Math.hypot(a + t * dx - x, b + t * dy - y));
  }
  return least;
}
/** Does a flaw touch a piece? `rim` is the outline of the flaw, or one tapped point. */
export function touches(v: XY[], rim: XY[], near: number) {
  return (
    rim.some((p) => gap(v, p) <= near) ||
    (rim.length > 2 && v.some(([x, y]) => inside(rim, x, y)))
  );
}
const side = (a: XY, b: XY, c: XY) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
/** A quick look while a piece is being dragged. The server decides after the
 * drop, with core/check.py. Shrinking a little keeps touching pieces calm. `apart` is
 * the cloth that has to stay between two pieces. */
export function clashes(v: XY[], others: XY[][], apart = 0) {
  const b = box(v),
    cx = (b.x0 + b.x1) / 2,
    cy = (b.y0 + b.y1) / 2;
  const f = 1 - 0.4 / Math.max(1, b.x1 - b.x0, b.y1 - b.y0);
  const p = v.map(([x, y]): XY => [cx + (x - cx) * f, cy + (y - cy) * f]);
  const out: number[] = [];
  others.forEach((q, k) => {
    const c = box(q);
    if (
      c.x0 >= b.x1 + apart ||
      c.x1 <= b.x0 - apart ||
      c.y0 >= b.y1 + apart ||
      c.y1 <= b.y0 - apart
    )
      return;
    let hit = inside(q, ...p[0]) || inside(p, ...q[0]);
    for (let i = 0, a = p.length - 1; i < p.length && !hit; a = i++)
      for (let j = 0, d = q.length - 1; j < q.length && !hit; d = j++)
        hit =
          side(p[a], p[i], q[d]) * side(p[a], p[i], q[j]) < 0 &&
          side(q[d], q[j], p[a]) * side(q[d], q[j], p[i]) < 0;
    // Two outlines that do not cross come closest at a corner of one of them.
    const near = (from: XY[], to: XY[]) =>
      from.some((xy) => gap(to, xy) < apart - 0.2);
    if (hit || (apart > 0 && (near(p, q) || near(q, p)))) out.push(k);
  });
  return out;
}

/** The pieces in conflict when one of them is moved by dx, dy. */
export function conflicts(
  items: { key: number; vertices: XY[] }[],
  key: number,
  by: XY,
  W: number,
  margin: Margin,
  table: number | null,
) {
  const mine = shift(items.find((p) => p.key === key)!.vertices, ...by),
    rest = items.filter((p) => p.key !== key),
    b = box(mine);
  const hit = clashes(
    mine,
    rest.map((p) => p.vertices),
    margin.gap,
  ).map((i) => rest[i].key);
  const out =
    b.x0 < -0.01 ||
    b.y0 < margin.bottom - 0.01 ||
    b.y1 > W - margin.top + 0.01 ||
    (table !== null && b.x1 > table + 0.01);
  return hit.length || out ? [key, ...hit] : [];
}

export type Spot = { x: number; y: number; w: number; h: number };
const spots = new WeakMap<XY[], Spot>();
function room(v: XY[], at: number, value: number, axis: 0 | 1) {
  // The free interval around `value` on the line where the other axis is `at`.
  let low = -Infinity,
    high = Infinity;
  const other = axis ? 0 : 1;
  for (let i = 0, j = v.length - 1; i < v.length; j = i++) {
    const a = v[i],
      b = v[j];
    if (a[other] > at === b[other] > at) continue;
    const t = (at - b[other]) / (a[other] - b[other]);
    const cut = b[axis] + t * (a[axis] - b[axis]);
    if (cut <= value) low = Math.max(low, cut);
    else high = Math.min(high, cut);
  }
  return [low, high];
}
/** The widest place inside an outline, for its label. */
export function spot(v: XY[]): Spot {
  let best = spots.get(v);
  if (best) return best;
  const b = box(v);
  best = { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, w: 0, h: 0 };
  let score = -1;
  for (const fy of [0.5, 0.36, 0.64, 0.22, 0.78, 0.1, 0.9])
    for (const fx of [0.5, 0.36, 0.64, 0.2, 0.8]) {
      const px = b.x0 + fx * (b.x1 - b.x0),
        py = b.y0 + fy * (b.y1 - b.y0);
      if (!inside(v, px, py)) continue;
      const [l, r] = room(v, py, px, 0),
        x = (l + r) / 2;
      const [d, u] = room(v, x, py, 1),
        y = (d + u) / 2;
      const w = r - l,
        h = u - d,
        s = Math.min(w, h * 6) * Math.min(h, w * 6);
      if (s > score * 1.12) {
        score = s;
        best = { x, y, w, h };
      }
    }
  spots.set(v, best);
  return best;
}
/** Round steps for a ruler: 1, 2 or 5 times a power of ten. */
export function step(span: number, count: number) {
  const raw = span / Math.max(1, count),
    ten = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 5].find((k) => k * ten >= raw) ?? 10) * ten;
}

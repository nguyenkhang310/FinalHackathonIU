// Outlines turned into meshes for the 3D view. Drawing only: nothing here is
// measured, checked or exported.
import { BufferAttribute, BufferGeometry, ShapeUtils, Vector2 } from "three";
import { tint, type Head, type Route, type Size, type XY } from "../domain";
import { box } from "../geometry";

export type Put = {
  set_id: number;
  size: Size;
  piece_id: string;
  vertices: XY[];
};
/** Metres per repeat of the weave. */
export const tile = 0.04;

/** Fewer points for the same outline, at most `eps` millimetres off. */
export function thin(v: XY[], eps: number): XY[] {
  if (v.length < 5) return v;
  // Start from two far apart points, so that both ends survive.
  let far = 0,
    best = 0;
  v.forEach((p, i) => {
    const d = Math.hypot(p[0] - v[0][0], p[1] - v[0][1]);
    if (d > best) [best, far] = [d, i];
  });
  const keep = new Set([0, far]);
  const walk = (a: number, b: number) => {
    const p = v[a],
      q = v[b % v.length];
    const dx = q[0] - p[0],
      dy = q[1] - p[1],
      l = Math.hypot(dx, dy) || 1;
    let at = -1,
      most = eps;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((v[i][0] - p[0]) * dy - (v[i][1] - p[1]) * dx) / l;
      if (d > most) [most, at] = [d, i];
    }
    if (at < 0) return;
    keep.add(at);
    walk(a, at);
    walk(at, b);
  };
  walk(0, far);
  walk(far, v.length);
  const out = [...keep].sort((a, b) => a - b).map((i) => v[i]);
  return out.length > 2 ? out : v;
}
const turned = (v: XY[]) =>
  v.reduce((s, [x, y], i) => {
    const [a, b] = v[(i + 1) % v.length];
    return s + x * b - y * a;
  }, 0) < 0
    ? [...v].reverse()
    : v;
const triangles = (v: XY[]) =>
  ShapeUtils.triangulateShape(
    v.map(([x, y]) => new Vector2(x, y)),
    [],
  );
export const rgb = (hex: string) => {
  const line = (c: number) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  return [1, 3, 5].map((i) => line(parseInt(hex.slice(i, i + 2), 16) / 255));
};
const attribute = (list: number[], n: number) =>
  new BufferAttribute(new Float32Array(list), n);

/** The way of the knife over one marker, in metres on the table. */
export type Path = {
  /** x, z and the length walked at each corner. */
  at: Float32Array;
  length: number;
  /** Length walked when each piece is done, in the order of the marker. */
  end: number[];
  /** The pieces in cutting order. */
  order: number[];
  /** Moves without cutting: x, z at both ends and the length walked at both. */
  idle: number[][];
};
/** A way that was worked out for this marker, instead of the plain zigzag. */
export type Steer = Head & Pick<Route, "order" | "entry">;
export type Laid = {
  caps: BufferGeometry;
  walls: BufferGeometry;
  lines: BufferGeometry;
  path: Path;
  outlines: XY[][];
};
/** Column by column, up one and down the next. */
function zigzag(outlines: XY[][]) {
  const column = 700;
  const key = outlines.map((v, i) => {
    const b = box(v),
      c = Math.floor((b.x0 + b.x1) / 2 / column),
      y = (b.y0 + b.y1) / 2;
    return { i, c, y: c % 2 ? -y : y };
  });
  return key.sort((a, b) => a.c - b.c || a.y - b.y).map((k) => k.i);
}
/** Moves without cutting pass quicker than they are long. This is the pace of the film
 * only, the lengths that are shown come from core/cutting_path.py. */
const HASTE = 0.3;
/** The way over the outlines and the line it leaves on the cloth. */
export function track(
  items: Put[],
  outlines: XY[][],
  L: number,
  W: number,
  steer?: Steer | null,
): Pick<Laid, "path" | "lines"> {
  const X = (x: number) => (x - L / 2) / 1000,
    Z = (y: number) => (W / 2 - y) / 1000;
  const order = steer?.order ?? zigzag(outlines);
  const at: number[] = [],
    idle: number[][] = [],
    end: number[] = Array(outlines.length).fill(0);
  const line = { p: [] as number[], n: [] as number[], s: [] as number[] },
    lineIndex: number[] = [];
  let s = 0,
    last: XY | null = steer?.start ?? null;
  const move = (to: XY) => {
    if (last) {
      const from = s;
      s += (Math.hypot(to[0] - last[0], to[1] - last[1]) / 1000) * HASTE;
      idle.push([X(last[0]), Z(last[1]), X(to[0]), Z(to[1]), from, s]);
    }
    at.push(X(to[0]), Z(to[1]), s);
  };
  if (last) at.push(X(last[0]), Z(last[1]), 0);
  order.forEach((i, n) => {
    const v = outlines[i];
    // Enter at the chosen corner, or where the head already is.
    const near = steer ? items[i].vertices[steer.entry[n]] : last;
    let first = 0;
    if (near)
      v.forEach((p, k) => {
        const d = (q: XY) => Math.hypot(q[0] - near[0], q[1] - near[1]);
        if (d(p) < d(v[first])) first = k;
      });
    move(v[first]);
    for (let k = 1; k <= v.length; k++) {
      const a = v[(first + k - 1) % v.length],
        b = v[(first + k) % v.length];
      const x0 = X(a[0]),
        z0 = Z(a[1]),
        x1 = X(b[0]),
        z1 = Z(b[1]),
        l = Math.hypot(x1 - x0, z1 - z0);
      if (l < 1e-7) continue;
      const nx = -(z1 - z0) / l,
        nz = (x1 - x0) / l,
        n = line.s.length;
      for (const [x, z, d] of [
        [x0, z0, s],
        [x1, z1, s + l],
      ])
        for (const side of [1, -1]) {
          line.p.push(x, 0, z);
          line.n.push(nx * side, side, nz * side);
          line.s.push(d);
        }
      lineIndex.push(n, n + 1, n + 2, n + 2, n + 1, n + 3);
      s += l;
      at.push(x1, z1, s);
    }
    last = v[first];
    end[i] = s;
  });
  if (steer?.back) move(steer.start);
  const lines = new BufferGeometry()
    .setAttribute("position", attribute(line.p, 3))
    .setAttribute("aSide", attribute(line.n, 3))
    .setAttribute("aWay", attribute(line.s, 1));
  lines.setIndex(lineIndex);
  return {
    lines,
    path: { at: new Float32Array(at), length: s, end, order, idle },
  };
}
/** Every point of a piece knows when it is cut. Another way changes that. */
export function retime({ caps, walls, outlines, path }: Laid) {
  for (const [geometry, times] of [
    [caps, 1],
    [walls, 4],
  ] as const) {
    const mark = geometry.getAttribute("aMark") as BufferAttribute;
    let k = 0;
    outlines.forEach((v, i) => {
      for (let n = 0; n < v.length * times; n++) mark.setY(k++, path.end[i]);
    });
    mark.needsUpdate = true;
  }
}
export function lay(
  items: Put[],
  L: number,
  W: number,
  steer?: Steer | null,
): Laid {
  const outlines = items.map((p) => turned(thin(p.vertices, 0.8)));
  const X = (x: number) => (x - L / 2) / 1000,
    Z = (y: number) => (W / 2 - y) / 1000;
  const { path, lines } = track(items, outlines, L, W, steer),
    { end } = path;

  const cap = {
      p: [] as number[],
      uv: [] as number[],
      c: [] as number[],
      m: [] as number[],
    },
    capIndex: number[] = [];
  const wall = {
      p: [] as number[],
      n: [] as number[],
      c: [] as number[],
      m: [] as number[],
    },
    wallIndex: number[] = [];
  items.forEach((item, i) => {
    const v = outlines[i],
      colour = rgb(tint(item.size)[0]),
      mark = [item.set_id, end[i], i];
    const n = cap.p.length / 3;
    for (const [x, y] of v) {
      cap.p.push(X(x), 0, Z(y));
      cap.uv.push(X(x) / tile, Z(y) / tile);
      cap.c.push(...colour);
      cap.m.push(...mark);
    }
    for (const [a, b, c] of triangles(v)) capIndex.push(n + a, n + b, n + c);
    for (let k = 0; k < v.length; k++) {
      const a = v[k],
        b = v[(k + 1) % v.length],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
        m = wall.p.length / 3;
      for (const q of [a, b])
        for (const y of [0, 1]) {
          wall.p.push(X(q[0]), y, Z(q[1]));
          wall.n.push((b[1] - a[1]) / l, 0, (b[0] - a[0]) / l);
          wall.c.push(...colour);
          wall.m.push(...mark);
        }
      wallIndex.push(m, m + 2, m + 1, m + 1, m + 2, m + 3);
    }
  });
  const caps = new BufferGeometry()
    .setAttribute("position", attribute(cap.p, 3))
    .setAttribute(
      "normal",
      attribute(
        cap.p.map((_, k) => (k % 3 === 1 ? 1 : 0)),
        3,
      ),
    )
    .setAttribute("uv", attribute(cap.uv, 2))
    .setAttribute("aTint", attribute(cap.c, 3))
    .setAttribute("aMark", attribute(cap.m, 3));
  caps.setIndex(capIndex);
  const walls = new BufferGeometry()
    .setAttribute("position", attribute(wall.p, 3))
    .setAttribute("normal", attribute(wall.n, 3))
    .setAttribute("aTint", attribute(wall.c, 3))
    .setAttribute("aMark", attribute(wall.m, 3));
  walls.setIndex(wallIndex);
  return { caps, walls, lines, outlines, path };
}
/** Position of the knife after `s` metres. */
export function along({ at }: Path, s: number): [number, number] {
  let lo = 0,
    hi = at.length / 3 - 1;
  if (hi < 1) return [at[0] ?? 0, at[1] ?? 0];
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (at[m * 3 + 2] <= s) lo = m;
    else hi = m;
  }
  const a = at[lo * 3 + 2],
    b = at[hi * 3 + 2],
    f = Math.min(1, Math.max(0, (s - a) / (b - a || 1)));
  return [
    at[lo * 3] + f * (at[hi * 3] - at[lo * 3]),
    at[lo * 3 + 1] + f * (at[hi * 3 + 1] - at[lo * 3 + 1]),
  ];
}

/** A flat piece cut into small triangles, so that it can bend. */
export type Net = {
  p: XY[];
  index: number[];
  edge: number[];
  /** So many points at the beginning are the outline, in order. */
  rim: number;
};
export function net(outline: XY[], longest: number, eps = 0.6): Net {
  const v = turned(eps ? thin(outline, eps) : outline),
    p: XY[] = [];
  // Points along the outline first.
  v.forEach((a, i) => {
    const b = v[(i + 1) % v.length],
      n = Math.max(
        1,
        Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / longest),
      );
    for (let k = 0; k < n; k++)
      p.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
  const rim = p.length;
  let list = triangles(p) as [number, number, number][];
  const long = (a: number, b: number) =>
    Math.hypot(p[a][0] - p[b][0], p[a][1] - p[b][1]);
  // Halve the longest side until none is long. Neighbours share the new point.
  const middle = new Map<number, number>();
  const done: [number, number, number][] = [];
  while (list.length) {
    const next: typeof list = [];
    for (const t of list) {
      const l = [long(t[0], t[1]), long(t[1], t[2]), long(t[2], t[0])],
        k = l.indexOf(Math.max(...l));
      if (l[k] <= longest * 1.35 || p.length > 9000) {
        done.push(t);
        continue;
      }
      const a = t[k],
        b = t[(k + 1) % 3],
        c = t[(k + 2) % 3];
      const id = Math.min(a, b) * 65536 + Math.max(a, b);
      let m = middle.get(id);
      if (m === undefined) {
        m = p.push([(p[a][0] + p[b][0]) / 2, (p[a][1] + p[b][1]) / 2]) - 1;
        middle.set(id, m);
      }
      next.push([a, m, c], [m, b, c]);
    }
    list = next;
  }
  flip(p, done);
  const edge = p.map(([x, y]) => {
    let d = Infinity;
    for (let i = 0, j = v.length - 1; i < v.length; j = i++) {
      const [x0, y0] = v[j],
        dx = v[i][0] - x0,
        dy = v[i][1] - y0,
        f = Math.min(
          1,
          Math.max(
            0,
            ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy || 1),
          ),
        );
      d = Math.min(d, Math.hypot(x - x0 - f * dx, y - y0 - f * dy));
    }
    return d;
  });
  return { p, index: done.flat(), edge, rim };
}
/** Swap shared sides where that gives rounder triangles. */
function flip(p: XY[], list: [number, number, number][]) {
  const cos = (a: number, b: number, c: number) => {
    // The angle at c.
    const x0 = p[a][0] - p[c][0],
      y0 = p[a][1] - p[c][1],
      x1 = p[b][0] - p[c][0],
      y1 = p[b][1] - p[c][1];
    return (x0 * x1 + y0 * y1) / (Math.hypot(x0, y0) * Math.hypot(x1, y1) || 1);
  };
  const turn = (a: number, b: number, c: number) =>
    (p[b][0] - p[a][0]) * (p[c][1] - p[a][1]) -
    (p[b][1] - p[a][1]) * (p[c][0] - p[a][0]);
  for (let round = 0; round < 6; round++) {
    const side = new Map<number, number>();
    let swaps = 0;
    for (let t = 0; t < list.length; t++)
      for (let k = 0; k < 3; k++) {
        const a = list[t][k],
          b = list[t][(k + 1) % 3],
          c = list[t][(k + 2) % 3];
        const back = side.get(b * 65536 + a);
        side.set(a * 65536 + b, t);
        if (back === undefined || back === t) continue;
        const other = list[back].find((q) => q !== a && q !== b);
        if (other === undefined || !list[back].includes(a)) continue;
        if (!list[back].includes(b)) continue;
        // Delaunay: the two angles over the side must not pass a half turn.
        const x = Math.acos(Math.min(1, Math.max(-1, cos(a, b, c)))),
          y = Math.acos(Math.min(1, Math.max(-1, cos(a, b, other))));
        if (x + y <= Math.PI + 1e-6) continue;
        if (turn(c, a, other) <= 1e-6 || turn(c, other, b) <= 1e-6) continue;
        list[t] = [c, a, other];
        list[back] = [c, other, b];
        swaps++;
        break;
      }
    if (!swaps) return;
  }
}

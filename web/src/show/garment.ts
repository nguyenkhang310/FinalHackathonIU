// Turns the flat pieces of one kit into the garment they make.
// Only the outlines are read: names and file names never decide anything.
// Lengths are millimetres here. The scene works in metres.
import { area, type XY } from "../domain";
import { box, type Box } from "../geometry";

export type P3 = [number, number, number];
/** Where a point of the flat piece goes: x to the side, y up, z to the front. */
export type Wrap = (p: XY) => P3;
export type Part = {
  id: string;
  /** Pattern outline, as in the file. */
  v: XY[];
  /** Order in which it joins the garment. */
  step: number;
  wrap: Wrap;
  /** Hangs on the board beside the garment: a part of the lining or of a seam. */
  loose?: boolean;
  /** Where a row of stitches runs beside the edge. Everywhere when left out. */
  sewn?: (p: XY) => boolean;
  /** How much the cloth has been washed out there, 0 to 1. */
  worn?: (p: XY) => number;
  /** Index in the kit. One long strip can give several parts. */
  at: number;
};
export type Garment = {
  kind: "trousers" | "top" | "bag" | "flat";
  parts: Part[];
  height: number;
  /** Half of the width taken by the garment itself, and by all pieces. */
  half: number;
  reach: number;
  /** Surfaces of the dress form inside, as rows of points. */
  form: P3[][][];
  /** The same cloth close under the parts, also as rows of points. A kit may lack a part
   * that is cut from another cloth. There the garment shows cloth, not the dress form. */
  lining: P3[][][];
  /** Height at which the pole of the stand enters, and of the knob on top. */
  pole: number;
  knob: number;
  /** Stitches and buttons that no piece of the file shows. */
  rows: P3[][];
  buttons: { at: P3; r: number }[];
  /** The board for the loose parts, or for the whole kit. */
  board: { x0: number; x1: number; y0: number; y1: number } | null;
  /** Where the cloth creases most: heights, how far around, how strong. */
  folds: [at: number, reach: number, much: number][];
};
export type Flat = { id: string; v: XY[] };

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a || 1e-9), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Values on even steps of a height, read between the steps. */
class Curve {
  constructor(
    readonly top: number,
    readonly list: number[],
  ) {}
  at(h: number) {
    const n = this.list.length - 1,
      k = clamp((h / this.top) * n, 0, n),
      i = Math.min(n - 1, Math.floor(k));
    return mix(this.list[i], this.list[i + 1], k - i);
  }
  soft(reach: number) {
    const n = this.list.length - 1,
      w = Math.max(1, Math.round((reach / this.top) * n));
    return new Curve(
      this.top,
      this.list.map((_, i) => {
        let sum = 0,
          all = 0;
        for (let k = -w; k <= w; k++) {
          const f = 1 - Math.abs(k) / (w + 1);
          sum += f * this.list[clamp(i + k, 0, n)];
          all += f;
        }
        return sum / all;
      }),
    );
  }
}

/** The outline standing up: h grows from the hem to the waist or the neck. */
type Up = {
  v: XY[];
  b: Box;
  H: number;
  low: number[];
  high: number[];
  size: number;
};
const steps = 120;
function rise(v: XY[], dir: 1 | -1): Up {
  const b0 = box(v);
  const p = v.map(([x, y]): XY => (dir > 0 ? [x - b0.x0, y] : [b0.x1 - x, -y]));
  const H = b0.x1 - b0.x0,
    low: number[] = [],
    high: number[] = [];
  for (let k = 0; k <= steps; k++) {
    const h = clamp((k / steps) * H, H * 1e-4, H * (1 - 1e-4));
    let a = Infinity,
      z = -Infinity;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [x0, y0] = p[j],
        [x1, y1] = p[i];
      if (x0 > h === x1 > h) continue;
      const y = y0 + ((h - x0) / (x1 - x0)) * (y1 - y0);
      a = Math.min(a, y);
      z = Math.max(z, y);
    }
    low.push(a);
    high.push(z);
  }
  return { v: p, b: box(p), H, low, high, size: area(v) };
}
/** Height of the lower edge across the piece, so that a slanted hem can hang level. */
function hem(u: Up) {
  const n = 40,
    // Only as wide as the piece is just above the hem: beside it are the seams.
    // A slanted hem needs a little height before it is all there.
    full = width(u, steps * 0.25),
    k0 = u.low.findIndex((_, k) => k > 3 && width(u, k) > 0.72 * full),
    y0 = u.low[k0],
    d = u.high[k0] - y0,
    list: number[] = [];
  for (let k = 0; k <= n; k++) {
    const y = y0 + d * clamp(k / n, 0.05, 0.95);
    let low = Infinity;
    for (let i = 0, j = u.v.length - 1; i < u.v.length; j = i++) {
      const [x0, a] = u.v[j],
        [x1, b] = u.v[i];
      if (a > y === b > y) continue;
      low = Math.min(low, x0 + ((y - a) / (b - a)) * (x1 - x0));
    }
    list.push(low === Infinity ? 0 : low);
  }
  // A crotch or a cut-out is not a hem.
  const limit = u.H * 0.2,
    flat = new Curve(
      d,
      list.map((h) => (h > limit ? 0 : h)),
    ),
    base = Math.max(...flat.list);
  return {
    base,
    level: (h: number, y: number) =>
      h - flat.at(y - y0) * smooth(u.H * 0.3 + base, 0, h),
  };
}
const width = (u: Up, k: number) => u.high[k] - u.low[k];
const widest = (u: Up) => Math.max(...u.low.map((_, k) => width(u, k)));

/** A crotch: one side comes in fast, the other does not. */
function notch(u: Up, sign: 1 | -1) {
  const out = (k: number) => (sign > 0 ? u.high[k] : -u.low[k]);
  let tip = 0;
  for (let k = 3; k <= steps * 0.92; k++) if (out(k) > out(tip)) tip = k;
  // The slanted waist and the pocket opening come in too, but at the very top.
  const end = Math.round(steps * 0.92),
    next = Math.min(end, tip + Math.round(steps * 0.14)),
    most = widest(u);
  let step = 0;
  for (let k = tip; k <= next; k++) step = Math.max(step, out(tip) - out(k));
  // It must come in from the tip and stay in.
  const stays = out(tip) - out(end) > 0.6 * step;
  return {
    tip: (tip / steps) * u.H,
    depth: stays && tip > steps * 0.08 ? step / most : 0,
  };
}
const mirrored = (a: Up, b: Up) => {
  if (Math.abs(a.H - b.H) > 0.04 * Math.max(a.H, b.H)) return false;
  if (Math.abs(a.size - b.size) > 0.05 * Math.max(a.size, b.size)) return false;
  const ma = widest(a),
    mb = widest(b);
  if (Math.abs(ma - mb) > 0.05 * Math.max(ma, mb)) return false;
  const base = (u: Up) => (u.b.y0 + u.b.y1) / 2;
  let off = 0;
  for (let k = 4; k < steps - 3; k += 4)
    off = Math.max(
      off,
      Math.abs(a.high[k] - base(a) + (b.low[k] - base(b))),
      Math.abs(a.low[k] - base(a) + (b.high[k] - base(b))),
    );
  return off < 0.09 * ma + 6;
};
/** How far the outline is from being its own mirror image, 0 to 1. */
function lean(u: Up) {
  const c = (u.b.y0 + u.b.y1) / 2,
    w = widest(u);
  let off = 0;
  for (let k = 3; k < steps - 2; k += 3)
    off = Math.max(off, Math.abs(u.high[k] + u.low[k] - 2 * c));
  return off / w;
}

// One quarter turn more: a table from arc length to angle on half an ellipse.
const arcs = new Map<number, { at: number[]; all: number }>();
function arc(ratio: number) {
  const key = Math.round(ratio * 50) / 50;
  let t = arcs.get(key);
  if (!t) {
    const at = [0],
      n = 180;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const a = (Math.PI * i) / n,
        b = (Math.PI * (i + 1)) / n;
      sum += Math.hypot(
        Math.sin(b) - Math.sin(a),
        key * (Math.cos(b) - Math.cos(a)),
      );
      at.push(sum);
    }
    t = { at, all: sum };
    arcs.set(key, t);
  }
  return t;
}
/** A point on half an ellipse, from the front middle over the side to the back
 * middle. `length` is the length of that half, `q` the share walked. */
function round(length: number, q: number, ratio: number): [number, number] {
  const t = arc(ratio),
    goal = clamp(q, 0, 1) * t.all;
  let lo = 0,
    hi = t.at.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (t.at[m] <= goal) lo = m;
    else hi = m;
  }
  const f = (goal - t.at[lo]) / (t.at[hi] - t.at[lo] || 1),
    psi = (Math.PI * (lo + f)) / (t.at.length - 1),
    a = length / t.all;
  return [a * Math.sin(psi), a * ratio * Math.cos(psi)];
}
const lerp3 = (a: P3, b: P3, t: number): P3 => [
  mix(a[0], b[0], t),
  mix(a[1], b[1], t),
  mix(a[2], b[2], t),
];
/** Push a surface along its own normal. */
function lift(
  f: (h: number, d: number) => P3,
  h: number,
  d: number,
  by: number,
): P3 {
  const p = f(h, d);
  if (!by) return p;
  const e = 4,
    a = f(h + e, d),
    b = f(h - e, d),
    c = f(h, d + e),
    g = f(h, d - e);
  const u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    w = [c[0] - g[0], c[1] - g[1], c[2] - g[2]];
  let n = [
    u[1] * w[2] - u[2] * w[1],
    u[2] * w[0] - u[0] * w[2],
    u[0] * w[1] - u[1] * w[0],
  ];
  const l = Math.hypot(n[0], n[1], n[2]) || 1,
    // Outwards is away from the middle of the body.
    s = n[0] * p[0] + n[2] * p[2] >= 0 ? by / l : -by / l;
  n = n.map((x) => x * s);
  return [p[0] + n[0], p[1] + n[1], p[2] + n[2]];
}

type Pair = [number, number];
function pairs(list: Up[], free: number[]): Pair[] {
  const out: Pair[] = [],
    used = new Set<number>();
  for (const i of free)
    for (const j of free) {
      if (j <= i || used.has(i) || used.has(j)) continue;
      if (mirrored(list[i], list[j])) {
        out.push([i, j]);
        used.add(i).add(j);
      }
    }
  return out;
}

/** Which way is up is shared by the whole kit: pieces lie along the grain. */
function trousers(flat: Flat[]): Garment | null {
  for (const dir of [1, -1] as const) {
    const list = flat.map((f) => rise(f.v, dir));
    const most = Math.max(...list.map((u) => u.size)),
      tall = Math.max(
        ...list.filter((u) => u.size > most * 0.5).map((u) => u.H),
      );
    const big = list
      .map((u, i) => {
        const a = notch(u, 1),
          b = notch(u, -1);
        const sign: 1 | -1 = a.depth >= b.depth ? 1 : -1;
        const n = sign > 0 ? a : b,
          other = sign > 0 ? b : a;
        return {
          i,
          u,
          sign,
          ...n,
          depth: n.depth - other.depth * 0.7,
        };
      })
      .filter((c) => c.u.size > most * 0.3 && c.u.H > tall * 0.55)
      .sort((a, b) => b.u.size - a.u.size);
    const cut = big.filter((c) => c.depth > 0.07);
    if (cut.length < 2 || !cut.some((c) => c.sign > 0)) continue;
    if (!cut.some((c) => c.sign < 0)) continue;
    // Trousers have no large panel folded at its middle.
    if (big.slice(0, 2).some((c) => lean(c.u) < 0.06)) continue;

    type C = (typeof big)[number];
    const pool: C[] = big.slice(0, 6);
    const find = (from: C[], sign: number) =>
      from.find((c) => c.sign === sign) ?? null;
    // The two larger panels are the back, the next two the front.
    // A pocket opening looks like a crotch too, but only one of the two sits
    // as high as the crotch of the back.
    const level = pool[0].tip;
    for (const c of pool.slice(1)) {
      const at = ([1, -1] as const)
        .map((s) => ({ sign: s, ...notch(c.u, s) }))
        .filter((n) => n.depth > 0.05)
        .sort((a, b) => Math.abs(a.tip - level) - Math.abs(b.tip - level))[0];
      if (at) Object.assign(c, at);
    }
    // Without a crotch of its own, a panel follows its mirror image.
    const twins = pairs(
      list,
      pool.map((c) => c.i),
    );
    for (const pair of twins) {
      const [a, b] = pair.map((i) => pool.find((c) => c.i === i)!);
      if (a.sign !== b.sign) continue;
      if (a.depth > b.depth) b.sign = -a.sign as 1 | -1;
      else a.sign = -b.sign as 1 | -1;
    }
    const one = pool[0],
      others = pool.slice(1);
    let mate = find(others, -one.sign),
      left = others.filter((c) => c !== mate);
    if (!find(left, 1) || !find(left, -1)) {
      // The file has a single back panel.
      mate = null;
      left = others;
    }
    const front = find(left, 1),
      second = find(left, -1);
    if (!front || !second) continue;
    const sides: [C, C | null][] = [
      [one, mate],
      [front, second],
    ];
    return dress(flat, list, sides, dir);
  }
  return null;

  function dress(
    flat: Flat[],
    list: Up[],
    sides: [
      { i: number; u: Up; sign: 1 | -1; tip: number },
      { i: number; u: Up; sign: 1 | -1; tip: number } | null,
    ][],
    dir: 1 | -1,
  ): Garment {
    const top = Math.max(...sides.flat().map((c) => (c ? c.u.H : 0)));
    // Edges of each panel: the side seam and the seam in the middle.
    const trace = ({ u, sign }: { u: Up; sign: 1 | -1 }) => {
      const n = 160;
      const side: number[] = [],
        mid: number[] = [];
      const corner = (s: number) =>
        u.v.reduce((a, p) => (p[0] + s * p[1] > a[0] + s * a[1] ? p : a));
      const inner = corner(sign),
        outer = corner(-sign);
      let last = 0;
      const base = hem(u).base + 3;
      for (let k = 0; k <= n; k++) {
        const h = Math.max(base, (k / n) * top),
          at = (x: number) =>
            Math.round((clamp(x, 0, u.H * 0.995) / u.H) * steps);
        // Seen with the crotch on the positive side.
        const lo = sign > 0 ? u.low : u.high,
          hi = sign > 0 ? u.high : u.low;
        const s = sign * lo[at(Math.min(h, outer[0]))],
          m = sign * hi[at(Math.min(h, inner[0]))];
        // A pocket opening cuts into the side. The seam itself goes on.
        const calm = k ? Math.min(s, last + (0.12 * top) / n) : s;
        side.push(calm);
        mid.push(m);
        last = calm;
      }
      return { side: new Curve(top, side), mid: new Curve(top, mid) };
    };
    const edges = sides.map(([c]) => trace(c));
    const span = edges.map(
      (e) =>
        new Curve(
          top,
          e.mid.list.map((m, k) => Math.max(20, m - e.side.list[k])),
        ),
    );
    const soft = span.map((s) => s.soft(top * 0.045));
    const crotch = (sides[0][0].tip + sides[1][0].tip) / 2;
    const waist = (sides[0][0].u.H + sides[1][0].u.H) / 2;
    const full = (h: number) => soft[0].at(h) + soft[1].at(h);
    const thigh = full(crotch) / (2 * Math.PI),
      hips = full(crotch + 0.42 * (waist - crotch)),
      hip = round(hips, 0.5, 0.72)[0];
    /** q runs from the front middle over the side seam to the back middle. */
    const leg = (h: number, q: number, s: number): P3 => {
      const L = full(h),
        r = L / (2 * Math.PI);
      const phi = 2 * Math.PI * clamp(q, 0, 1);
      const below = Math.max(0, crotch - h);
      // A thigh is deeper than wide. Outside it goes on from the hip.
      const wall = r * 0.86,
        cx = Math.max(wall + 3, hip * 0.93 - below * 0.055 - wall),
        // Inside the two legs meet at the crotch.
        inner = mix(wall, cx - 1, smooth(-90, 0, h - crotch));
      // Soft folds, strongest behind the knee and at the ankle.
      const fold =
        Math.sin(h * 0.034 + 2.2 * Math.sin(phi) + s) *
        Math.sin(h * 0.0113 + phi * 2) *
        (1.2 + 3.4 * smooth(0.22, 0, h / crotch)) *
        Math.min(1, crotch / 600);
      const tube: P3 = [
        cx - ((Math.cos(phi) > 0 ? inner : wall) + fold) * Math.cos(phi),
        h,
        (r * 1.12 + fold) * Math.sin(phi),
      ];
      const above = (h - crotch) / (waist - crotch),
        t = smooth(-0.04, 0.5, above);
      // The cloth of the crotch goes between the legs, not to the hips.
      const [x, z] = round(
        Math.min(L, hips),
        q,
        mix(0.72, 0.6, clamp(above, 0, 1)),
      );
      // The seat is fuller than the front.
      const seat = 1 + 0.12 * smooth(0, -1, z / 60) * (1 - t);
      const body: P3 = [x, h, z * seat];
      const p = lerp3(tube, body, t);
      return [p[0] * s, p[1], p[2]];
    };
    const front = (h: number, d: number, s: number) =>
      leg(h, (span[1].at(h) - d) / (span[0].at(h) + span[1].at(h)), s);
    const back = (h: number, d: number, s: number) =>
      leg(h, (span[1].at(h) + d) / (span[0].at(h) + span[1].at(h)), s);

    const parts: Part[] = [],
      used = new Set<number>();
    const up = (p: XY, v: XY[]): XY => {
      const b = box(v);
      return dir > 0 ? [p[0] - b.x0, p[1]] : [b.x1 - p[0], -p[1]];
    };
    sides.forEach((pair, k) => {
      const face = k ? front : back;
      pair.forEach((c, j) => {
        const model = c ?? pair[0]!;
        // The right side of the cloth faces up on the table and out on the body.
        const sign = c ? c.sign : -model.sign;
        const s = k ? sign : -sign;
        // Each panel has its own place in the file, so its own edges too.
        const own = model.sign,
          e = trace(model),
          v = flat[model.i].v,
          low = hem(model.u);
        // A kit with one back panel is cut from cloth laid face to face: the
        // same piece gives the other half as its mirror image.
        const seat = (p: XY) => {
          const [h, y] = up(p, v);
          return [h, own * y - e.side.at(h)] as const;
        };
        parts.push({
          id: flat[model.i].id,
          v,
          at: model.i,
          step: k ? 1 + j * 0.5 : j * 0.5,
          // Hem, waist and the seam in the middle are stitched on the outside.
          sewn: (p) => {
            const [h, d] = seat(p);
            return (
              h < low.base + 60 ||
              h > model.u.H - 40 ||
              (h > model.tip && d > e.mid.at(h) - e.side.at(h) - 45) ||
              (k === 1 && h > model.u.H * 0.8 && d < 90)
            );
          },
          worn: (p) => {
            const [h, d] = seat(p),
              w = Math.max(60, e.mid.at(h) - e.side.at(h)),
              x = d / w - 0.5,
              ridge = Math.exp(-(x * x) / 0.045);
            const f = h / Math.max(1, model.tip);
            return k
              ? ridge *
                  (0.85 * smooth(0.18, 0.5, f) * smooth(1.25, 0.95, f) + 0.12)
              : ridge *
                  (0.45 * smooth(0.2, 0.5, f) * smooth(1.0, 0.8, f) +
                    0.5 * smooth(0.98, 1.1, f) * smooth(1.45, 1.2, f));
          },
          wrap: (p) => {
            const [h, y] = up(p, v);
            return face(
              low.level(h, y),
              Math.max(0, own * y - e.side.at(h)),
              s,
            );
          },
        });
        used.add(model.i);
      });
    });

    // --- Waistband: one strip around, or two halves.
    const Hf = sides[1][0].u.H,
      Hb = sides[0][0].u.H;
    const girth = 2 * full(waist);
    const strips = flat
      .map((f, i) => {
        const b = box(f.v),
          w = b.x1 - b.x0,
          d = b.y1 - b.y0;
        return { i, long: Math.max(w, d), thin: Math.min(w, d), along: w > d };
      })
      .filter((s) => !used.has(s.i) && s.long > 3 * s.thin && s.thin > 22);
    const near = (x: number) => Math.abs(Math.log(x / girth));
    // Belt loops are as long as a band but thinner, so the larger strip wins.
    const bands = strips.filter((s) => near(s.long) < 0.36).map((s) => [s]);
    for (const a of strips)
      for (const b of strips)
        if (
          a.i < b.i &&
          Math.abs(a.long - b.long) < 0.06 * a.long &&
          near(a.long + b.long) < 0.36
        )
          bands.push([a, b]);
    const room = (g: typeof strips) =>
      g.reduce((s, x) => s + x.long * x.thin, 0);
    const band = bands.sort((a, b) => room(b) - room(a))[0] ?? [];
    let tall = Math.max(Hf, Hb),
      belt = 0;
    band.forEach((s, j) => {
      const v = flat[s.i].v,
        b = box(v),
        n = band.length;
      // A curved band is straightened along its middle line.
      const u = rise(s.along ? v : v.map(([x, y]): XY => [y, -x]), 1);
      const line = new Curve(
        u.H,
        u.low.map((l, k) => (l + u.high[k]) / 2),
      ).soft(u.H * 0.02);
      const thick = median(u.low.map((_, k) => width(u, k)));
      tall = Math.max(tall, Math.max(Hf, Hb) + thick * 0.6);
      belt = thick;
      parts.push({
        id: flat[s.i].id,
        v,
        at: s.i,
        step: 2.6 + j * 0.2,
        wrap: ([x, y]) => {
          const along = s.along ? x - b.x0 : y - b.y0,
            across = s.along ? y : -x;
          const f = along / s.long,
            off = across - line.at(along);
          // Start at the front middle and go once around.
          const turn = n === 1 ? f : (j + f) / 2;
          const half = turn < 0.5 ? turn * 2 : 2 - turn * 2;
          const h = mix(Hf, Hb, smooth(0.15, 0.85, half)) + off + thick * 0.12;
          const [px, pz] = round(girth / 2 + 10, half, 0.6);
          return [turn < 0.5 ? px : -px, h, pz];
        },
      });
      used.add(s.i);
    });

    // Without a band in one or two parts the waist is finished with one.
    const made = belt ? 0 : 38;
    if (made) {
      belt = made;
      tall += made * 0.6;
    }

    // --- Yokes, back pockets and pocket facings come as mirrored pairs.
    const free = () => flat.map((_, i) => i).filter((i) => !used.has(i));
    const two = pairs(list, free()).concat(
      // Two copies of one pocket are the same outline.
      same(list, free()),
    );
    const frontAt = (h: number) => span[1].at(h);
    const backWidth = span[0].at(Hb),
      frontWidth = span[1].at(Hf);
    const put = (
      i: number,
      face: typeof back,
      s: number,
      h0: number,
      d0: number,
      by: number,
      step: number,
    ) => {
      // The right side of the cloth stays outside.
      const flip = face === back ? -s : s;
      const v = flat[i].v,
        b = list[i].b;
      parts.push({
        id: flat[i].id,
        v,
        at: i,
        step,
        wrap: (p) => {
          const [h, y] = up(p, v);
          const d = d0 + flip * (y - (b.y0 + b.y1) / 2);
          return lift((a, c) => face(a, c, s), h + h0, Math.max(1, d), by);
        },
      });
      used.add(i);
    };
    const shape = (p: Pair) => {
      const u = list[p[0]],
        w = u.b.y1 - u.b.y0;
      return { h: u.H, w, size: u.size };
    };
    const claim = (
      test: (s: { h: number; w: number; size: number }) => boolean,
    ) => {
      const k = two
        .map((p, i) => ({ i, ...shape(p) }))
        .filter((s) => !two[s.i].some((i) => used.has(i)) && test(s))
        .sort((a, b) => b.size - a.size)[0];
      return k ? two[k.i] : null;
    };
    const yoke = claim(
      (s) =>
        s.w > backWidth * 0.55 && s.w < backWidth * 1.35 && s.h < s.w * 0.62,
    );
    // Where the piece is deeper: on its positive side or not.
    const deep = (i: number) =>
      depthAt(list[i], 0.85) >= depthAt(list[i], 0.15) ? 1 : -1;
    const apart = (p: Pair, sign: number) => {
      const a = sign * deep(p[0]);
      return [a, -a];
    };
    if (yoke)
      // The deeper end sits at the middle of the back.
      apart(yoke, -1).forEach((s, j) => {
        const i = yoke[j];
        put(
          i,
          back,
          s,
          Hb - list[i].H * 0.96,
          backWidth / 2,
          2.5,
          2 + j * 0.15,
        );
      });
    const pocket = claim(
      (s) =>
        s.h > 95 &&
        s.w > 95 &&
        s.w < backWidth * 0.86 &&
        s.h < 1.5 * s.w &&
        s.w < 1.7 * s.h,
    );
    if (pocket)
      pocket.forEach((i, j) =>
        put(
          i,
          back,
          j ? -1 : 1,
          Hb - (yoke ? list[yoke[0]].H * 0.92 : 55) - list[i].H - 14,
          backWidth * 0.52,
          4,
          3.2 + j * 0.2,
        ),
      );
    const facing = claim(
      (s) => s.h > 90 && s.w > 60 && s.w < frontWidth * 0.95 && s.h < 2.6 * s.w,
    );
    if (facing)
      apart(facing, -1).forEach((s, j) => {
        // Its outer edge is the side seam, which the pocket opening leaves free.
        const i = facing[j],
          u = list[i],
          v = flat[i].v;
        const edge = new Curve(u.H, s > 0 ? u.low : u.high.map((y) => -y));
        parts.push({
          id: flat[i].id,
          v,
          at: i,
          step: 2.2 + j * 0.15,
          sewn: () => false,
          wrap: (p) => {
            const [h, y] = up(p, v);
            return lift(
              (a, c) => front(a, c, s),
              h + Hf - u.H,
              Math.max(0, s * y - edge.at(h)),
              -4,
            );
          },
        });
        used.add(i);
      });
    // --- The fly shield lies behind the front opening.
    const fly = free()
      .filter((i) => {
        const u = list[i],
          w = u.b.y1 - u.b.y0;
        return (
          u.H > 100 && u.H < waist - crotch && w > 25 && w < 90 && u.H > 1.9 * w
        );
      })
      .sort((a, b) => list[b].size - list[a].size)[0];
    if (fly !== undefined) {
      const u = list[fly],
        w = u.b.y1 - u.b.y0;
      put(fly, front, 1, Hf - u.H, frontWidth - w * 0.52, -5, 1.7);
    }

    // --- The long strip is cut into belt loops.
    const waistAt = (half: number, h: number, out: number): P3 => {
      const [px, pz] = round(girth / 2 + 10 + out * 3, half, 0.6);
      return [px, mix(Hf, Hb, smooth(0.15, 0.85, half)) + h, pz];
    };
    const strip = free()
      .map((i) => {
        const b = box(flat[i].v),
          w = b.x1 - b.x0,
          d = b.y1 - b.y0;
        return {
          i,
          b,
          long: Math.max(w, d),
          thin: Math.min(w, d),
          lies: w > d,
        };
      })
      .filter(
        (q) =>
          q.long > 7 * q.thin && q.thin > 18 && q.thin < 62 && q.long > 260,
      )
      .sort((a, b) => b.long - a.long)[0];
    if (strip && belt) {
      const { b, long, thin, lies } = strip,
        places = [0.3, -0.3, 0.62, -0.62, 1, 0.84, -0.84],
        n = clamp(Math.floor(long / (belt + 26)), 1, 7),
        each = long / n;
      for (let k = 0; k < n; k++) {
        const place = places[k],
          at = Math.abs(place),
          s = Math.sign(place);
        const v: XY[] = (
          [
            [k * each, 0],
            [(k + 1) * each, 0],
            [(k + 1) * each, thin],
            [k * each, thin],
          ] as XY[]
        ).map(([x, y]) => (lies ? [b.x0 + x, b.y0 + y] : [b.x0 + y, b.y0 + x]));
        parts.push({
          id: flat[strip.i].id,
          v: lies ? v : v.reverse(),
          at: strip.i,
          step: 3.3 + k * 0.04,
          sewn: () => true,
          wrap: ([x, y]) => {
            const along = (lies ? x - b.x0 : y - b.y0) - k * each,
              // The strip is folded in three.
              across = ((lies ? y - b.y0 : x - b.x0) - thin / 2) / 3;
            const f = along / each,
              h = mix(-10, belt * 0.98 + 1, f),
              out = 5 + 3 * Math.sin(Math.PI * f);
            const side = (across * (lies ? 1 : -1) * 2) / girth,
              q = clamp(at - side * s, 0, 2),
              p = waistAt(q > 1 ? 2 - q : q, h - belt * 0.38, out);
            return [p[0] * s * (q > 1 ? -1 : 1), p[1], p[2]];
          },
        });
      }
      used.add(strip.i);
    }

    /** A point of the body, `gap` below the cloth. */
    const centres = new Map<number, number>();
    const inside = (h: number, q: number, s: number, gap: number): P3 => {
      // Heights below the hem are negative, so the side needs room of its own.
      const key = (Math.round(h * 4) + 1e6) * s;
      let mid = centres.get(key);
      if (mid === undefined) {
        const t = smooth(-0.04, 0.42, (h - crotch) / (waist - crotch));
        let sum = 0;
        for (let j = 0; j < 29; j++) sum += leg(h, j / 28, s)[0];
        centres.set(key, (mid = (sum / 29) * (1 - t)));
      }
      const [x, y, z] = leg(h, q, s),
        r = Math.hypot(x - mid, z) || 1,
        f = Math.max(0.1, 1 - gap / r);
      return [mid + (x - mid) * f, y, z * f];
    };
    // --- The lining: from the hem to the middle of the band.
    const lining = [1, -1].map((s) =>
      Array.from({ length: 53 }, (_, k) =>
        Array.from({ length: 49 }, (_, j) => {
          const q = j / 48,
            high = mix(Hf, Hb, smooth(0.15, 0.85, q)) + belt * 0.3;
          return inside(mix(5, high, k / 52), q, s, 6);
        }),
      ),
    );
    const around = (h: number, out: number): P3[] =>
      Array.from({ length: 97 }, (_, j) => {
        const q = j / 48,
          [x, y, z] = waistAt(q > 1 ? 2 - q : q, h, out);
        return [q > 1 ? -x : x, y, z];
      });
    if (made)
      lining.push([-0.3, 0, 0.3, 0.62, 0.7].map((f) => around(made * f, 0)));
    // --- Dress form: two legs that become hips, a little smaller than the cloth.
    const form: P3[][][] = [];
    const short = top < 700,
      from = short ? -170 : 30;
    for (const s of [1, -1]) {
      const rows: P3[][] = [];
      const n = 34;
      for (let k = 0; k <= n; k++) {
        const h = mix(from, waist + 26, k / n);
        rows.push(
          Array.from({ length: 29 }, (_, j) => inside(h, j / 28, s, 9)),
        );
      }
      // Closed ends.
      const end = (row: P3[], up: number) => {
        const c = row.reduce((a, p) => a + p[0], 0) / row.length;
        return [0.8, 0.45, 0.02].map((f, i) =>
          row.map(([x, y, z]): P3 => [
            up > 0 ? x * f : c + (x - c) * f,
            y + up * [5, 9, 10][i],
            z * f,
          ]),
        );
      };
      const last = rows[rows.length - 1],
        first = rows[0];
      form.push([...end(first, -1).reverse(), ...rows, ...end(last, 1)]);
    }
    // --- The curved row of stitches of the fly, and its button.
    const J: P3[] = [];
    for (let k = 0; k <= 26; k++) {
      const f = k / 26,
        h = Hf - 6 - f * Math.min(165, (Hf - crotch) * 0.78),
        bend =
          38 * Math.sqrt(Math.max(0, 1 - Math.max(0, (f - 0.72) / 0.28) ** 2));
      J.push(lift((a, c) => front(a, c, 1), h, frontAt(h) - bend, 1.2));
    }
    const rows = [
      J,
      J.map(([x, y, z], i): P3 => [
        x + (i < 20 ? 4 : 3),
        y - (i < 20 ? 0 : 4),
        z,
      ]),
    ];
    const button = waistAt(0.035, belt * 0.12, 4);
    return finish(
      "trousers",
      flat,
      parts,
      used,
      tall,
      Math.max(full(waist) / 2.2, thigh * 2.1),
      {
        form,
        lining,
        pole: crotch - 12,
        knob: waist + 36,
        rows: made
          ? [...rows, around(made * -0.2, 0.3), around(made * 0.6, 0.3)]
          : rows,
        buttons: belt ? [{ at: button, r: 8.5 }] : [],
        // Behind the knee, at the ankle and where the legs begin.
        folds: short
          ? [[crotch, 90, 0.8]]
          : [
              [crotch, 110, 0.9],
              [crotch * 0.54, 130, 0.6],
              [30, 170, 1],
            ],
      },
    );
  }
}
const depthAt = (u: Up, f: number) => {
  // Height of the piece on a line across it.
  const y = mix(u.b.y0, u.b.y1, f);
  let a = Infinity,
    b = -Infinity;
  for (let k = 0; k <= steps; k++)
    if (u.low[k] <= y && u.high[k] >= y) {
      a = Math.min(a, k);
      b = Math.max(b, k);
    }
  return b >= a ? b - a : 0;
};
const median = (a: number[]) =>
  [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
function same(list: Up[], free: number[]): Pair[] {
  const out: Pair[] = [];
  for (const i of free)
    for (const j of free)
      if (
        j > i &&
        !out.some((p) => p.includes(i) || p.includes(j)) &&
        Math.abs(list[i].size - list[j].size) < 0.01 * list[i].size &&
        Math.abs(list[i].H - list[j].H) < 0.01 * list[i].H
      )
        out.push([i, j]);
  return out;
}

/** A jacket or a shirt: a back in one piece, two fronts and two sleeves. */
function top(flat: Flat[]): Garment | null {
  for (const dir of [1, -1] as const) {
    const list = flat.map((f) => rise(f.v, dir)),
      order = list.map((_, i) => i).sort((a, b) => list[b].size - list[a].size);
    // A sleeve is nearly its own mirror image too, but there are two of them.
    const large = order.slice(0, 4);
    const back = large.find(
      (i) =>
        lean(list[i]) < 0.05 &&
        widest(list[i]) > 350 &&
        list[i].H > 300 &&
        !large.some((j) => j !== i && mirrored(list[i], list[j])),
    );
    if (back === undefined) continue;
    const B = list[back];
    const narrows = (u: Up) => width(u, steps - 4) / widest(u);
    if (narrows(B) > 0.7) continue;
    const two = pairs(
      list,
      order.filter((i) => i !== back && list[i].size > B.size * 0.25),
    );
    const sleeve = two.find((p) => {
      const u = list[p[0]],
        tip = (s: 1 | -1) => notch(u, s).depth;
      return tip(1) > 0.1 && tip(-1) > 0.1 && narrows(u) < 0.6;
    });
    const fronts = two.find(
      (p) =>
        p !== sleeve && list[p[0]].H > B.H * 0.7 && narrows(list[p[0]]) < 1,
    );
    if (!sleeve || !fronts) continue;
    const F = list[fronts[0]],
      S = list[sleeve[0]];
    // The middle of the front is its straighter long edge.
    const wander = (edge: number[]) => {
      const part = edge.slice(2, Math.round(steps * 0.78));
      return Math.max(...part) - Math.min(...part);
    };
    const centre = (u: Up): 1 | -1 =>
      wander(u.high) <= wander(u.low) ? 1 : -1;
    const n = 160,
      tall = Math.max(B.H, F.H);
    const wide = (u: Up) =>
      new Curve(
        u.H,
        u.low.map((_, k) => width(u, clamp(k, 2, steps - 2))),
      );
    const wb = wide(B),
      wf = wide(F),
      ws = wide(S);
    const pit = (u: Up, k = 0.94) => {
      const w = widest(u);
      let at = 0;
      for (let i = 0; i <= steps; i++) if (width(u, i) >= k * w) at = i;
      return (at / steps) * u.H;
    };
    const hu = Math.min(pit(B), pit(F)),
      su = pit(S, 0.97);
    const neck = tall;
    const chest = wb.at(hu * 0.8) + 2 * wf.at(hu * 0.8);
    const cap = (h: number) => su + ((h - hu) / (neck - hu)) * (S.H - su);
    const all = new Curve(
      tall,
      Array.from({ length: n + 1 }, (_, k) => {
        const h = Math.max(hu, (k / n) * tall);
        return wb.at(h) + 2 * wf.at(h) + 2 * ws.at(cap(h));
      }),
    ).soft(tall * 0.03);
    const cuff = widest(S) / (2 * Math.PI);
    const mixAt = (h: number) => smooth(0, 1, (h - hu) / (neck - hu));
    const flatness = 0.66;
    /** `q` is the share from the middle to the side, on the front or the back. */
    const body = (h: number, q: number, s: number, face: 1 | -1): P3 => {
      const wave = 1 + 0.012 * Math.sin(q * 9 + h * 0.012) * smooth(hu, 0, h);
      const [x0, z0] = round(
        (chest / 2) * wave,
        face > 0 ? q / 2 : 1 - q / 2,
        flatness,
      );
      const own =
        face > 0 ? wf.at(Math.min(h, F.H)) : wb.at(Math.min(h, B.H)) / 2;
      const P = all.at(h) / 2;
      const walked = (q * own) / P;
      const [x1, z1] = round(P, face > 0 ? walked : 1 - walked, flatness);
      const t = mixAt(h);
      return [s * mix(x0, x1, t), h, mix(z0, z1, t)];
    };
    const side = round(chest / 2, 0.5, flatness)[0];
    const arm = (a: number, y: number, s: number): P3 => {
      // y runs across the sleeve: 0 to 1 from the front edge to the back edge.
      const w = ws.at(a);
      const h = a > su ? hu + ((a - su) / (S.H - su)) * (neck - hu) : hu;
      const phi = 2 * Math.PI * y,
        r = (a > su ? cuff : w / (2 * Math.PI)) * 0.98;
      const down = Math.max(0, su - a);
      const fold =
        Math.sin(a * 0.05 + 2 * Math.sin(phi)) * 3.4 * smooth(su, su * 0.5, a);
      const cx = side + cuff + down * 0.3,
        cy = hu - down * 0.954;
      const tube: P3 = [
        cx - (r + fold) * Math.cos(phi) * 0.96,
        cy + (r + fold) * Math.cos(phi) * (a > su ? 0 : 0.28) + (h - hu),
        (r + fold) * Math.sin(phi) + down * 0.05,
      ];
      const P = all.at(h) / 2,
        q = (wf.at(Math.min(h, F.H)) + y * w) / P;
      const [x, z] = round(P, q, flatness);
      const p = lerp3(tube, [x, h, z], a > su ? mixAt(h) : 0);
      return [p[0] * s, p[1], p[2]];
    };
    const up = (p: XY, v: XY[]): XY => {
      const b = box(v);
      return dir > 0 ? [p[0] - b.x0, p[1]] : [b.x1 - p[0], -p[1]];
    };
    const parts: Part[] = [],
      used = new Set<number>([back, ...fronts, ...sleeve]);
    const mid = (B.b.y0 + B.b.y1) / 2;
    parts.push({
      id: flat[back].id,
      v: flat[back].v,
      at: back,
      step: 0,
      wrap: (p) => {
        const [h, y] = up(p, flat[back].v),
          d = y - mid;
        return body(h, (2 * Math.abs(d)) / wb.at(h), d >= 0 ? 1 : -1, -1);
      },
    });
    fronts.forEach((i, j) => {
      const u = list[i],
        c = centre(u),
        s = c,
        edge = median(
          (c > 0 ? u.high : u.low).slice(4, Math.round(steps * 0.7)),
        );
      parts.push({
        id: flat[i].id,
        v: flat[i].v,
        at: i,
        step: 1 + j * 0.4,
        wrap: (p) => {
          const [h, y] = up(p, flat[i].v);
          return body(h, clamp((c * (edge - y)) / wf.at(h), 0, 1), s, 1);
        },
      });
    });
    // The higher side of a sleeve head belongs to the back.
    sleeve.forEach((i, j) => {
      const u = list[i],
        k = steps - 5,
        c = (u.b.y0 + u.b.y1) / 2,
        toBack = u.high[k] + u.low[k] - 2 * c >= 0 ? 1 : -1;
      const lo = new Curve(u.H, u.low),
        hi = new Curve(u.H, u.high);
      const s = -toBack;
      parts.push({
        id: flat[i].id,
        v: flat[i].v,
        at: i,
        step: 2 + j * 0.4,
        wrap: (p) => {
          const [h, y] = up(p, flat[i].v),
            a = clamp(h, u.H * 0.01, u.H * 0.985);
          const f = clamp((y - lo.at(a)) / (hi.at(a) - lo.at(a) || 1), 0, 1);
          return arm(h, toBack > 0 ? f : 1 - f, s);
        },
      });
    });
    // --- Plackets: two strips as long as the front opening.
    const free = () => flat.map((_, i) => i).filter((i) => !used.has(i));
    const strips = pairs(list, free()).concat(same(list, free()));
    const front = (h: number, d: number, s: number) =>
      body(h, clamp(d / wf.at(h), 0, 1), s, 1);
    const placket = strips.find(([i]) => {
      const w = list[i].b.y1 - list[i].b.y0;
      return w > 25 && w < 90 && Math.abs(list[i].H / F.H - 1) < 0.14;
    });
    placket?.forEach((i, j) => {
      const s = j ? -1 : 1,
        u = list[i],
        c = (u.b.y0 + u.b.y1) / 2,
        w = u.b.y1 - u.b.y0;
      parts.push({
        id: flat[i].id,
        v: flat[i].v,
        at: i,
        step: 3 + j * 0.2,
        wrap: (p) => {
          const [h, y] = up(p, flat[i].v);
          // Folded in half, one side over the other.
          return lift(
            (a, d) => front(a, d, s),
            h * (F.H / u.H),
            Math.max(0.5, w / 4 + (s * (y - c)) / 2),
            j ? 2 : 3.5,
          );
        },
      });
      used.add(i);
    });
    // --- Pocket flaps: the widest short pair, a little slanted.
    const flap = pairs(list, free())
      .concat(same(list, free()))
      .find(([i]) => {
        const b = box(flat[i].v),
          a = b.x1 - b.x0,
          d = b.y1 - b.y0;
        return (
          Math.max(a, d) > 140 &&
          Math.max(a, d) < 300 &&
          Math.min(a, d) > 60 &&
          Math.min(a, d) < 105
        );
      });
    flap?.forEach((i, j) => {
      const s = j ? -1 : 1,
        b = box(flat[i].v),
        lies = b.x1 - b.x0 > b.y1 - b.y0,
        w = wf.at(hu * 0.4);
      parts.push({
        id: flat[i].id,
        v: flat[i].v,
        at: i,
        step: 3.4 + j * 0.2,
        wrap: ([x, y]) => {
          const along = lies ? x - (b.x0 + b.x1) / 2 : y - (b.y0 + b.y1) / 2,
            thick = lies ? y - (b.y0 + b.y1) / 2 : -(x - (b.x0 + b.x1) / 2);
          const h = hu * 0.4 + along * 0.82 + thick * 0.5,
            d = w * 0.56 - (along * 0.5 - thick * 0.82) * 1;
          return lift((a, c) => front(a, c, s), h, d, 3);
        },
      });
      used.add(i);
    });
    // --- Dress form: the body without arms, a neck and a cap.
    const n2 = 32,
      ring = (h: number, inset: number, k = 1): P3[] =>
        Array.from({ length: 49 }, (_, j) => {
          const a = j / 48,
            face = a < 0.25 || a > 0.75 ? 1 : -1,
            s = a < 0.5 ? 1 : -1,
            q = 1 - Math.abs((a % 0.5) * 4 - 1),
            p = body(clamp(h, 0, neck), q, s, face);
          const r = Math.hypot(p[0], p[2]) || 1,
            f = Math.max(0.05, 1 - inset / r) * k;
          return [p[0] * f, h, p[2] * f];
        });
    const form = [
      ...[0.05, 0.5, 0.85].map((k) => ring(-75, 10, k)),
      ...Array.from({ length: n2 + 1 }, (_, k) =>
        ring(mix(-70, neck, k / n2), 10),
      ),
      ...[25, 55].map((d) => ring(neck + d, 14)),
      ...[0.8, 0.45, 0.03].map((k, i) => ring(neck + 58 + i * 3, 14, k)),
    ];
    const buttons = Array.from({ length: 6 }, (_, k) => ({
      at: lift((a, d) => front(a, d, 1), F.H * (0.06 + 0.17 * k), 1, 6),
      r: 7,
    }));
    return finish(
      "top",
      flat,
      parts,
      used,
      tall,
      side + 2 * cuff + su * 0.3 + 20,
      {
        form: [form],
        lining: [
          Array.from({ length: 41 }, (_, k) =>
            ring(mix(5, neck - 2, k / 40), 5),
          ),
        ],
        pole: -70,
        knob: neck + 62,
        rows: [],
        buttons: placket ? buttons : [],
        folds: [
          [neck * 0.4, 130, 0.7],
          [neck * 0.78, 80, 0.7],
        ],
      },
    );
  }
  return null;
}

/** A jacket with a yoke over the shoulders. Its sleeves may be of another cloth,
 * so the dress form has arms and shows where they would be. */
function yoked(flat: Flat[]): Garment | null {
  for (const dir of [1, -1] as const) {
    const list = flat.map((f) => rise(f.v, dir)),
      order = list.map((_, i) => i).sort((a, b) => list[b].size - list[a].size);
    const wide = (i: number) => list[i].b.y1 - list[i].b.y0;
    // How deep the neck is cut into the upper edge, in the middle of the piece.
    const neckline = (i: number) => {
      const u = list[i],
        c = (u.b.y0 + u.b.y1) / 2,
        top = (y: number) => {
          let h = 0;
          for (let a = 0, b = u.v.length - 1; a < u.v.length; b = a++) {
            const [x0, y0] = u.v[b],
              [x1, y1] = u.v[a];
            if (y0 > y !== y1 > y)
              h = Math.max(h, x0 + ((y - y0) / (y1 - y0)) * (x1 - x0));
          }
          return h;
        };
      return Math.min(top(c - wide(i) * 0.2), top(c + wide(i) * 0.2)) - top(c);
    };
    const yoke = order.find(
      (i) =>
        lean(list[i]) < 0.06 &&
        wide(i) > 420 &&
        list[i].H < 0.5 * wide(i) &&
        neckline(i) > 30,
    );
    if (yoke === undefined) continue;
    const back = order.find(
      (i) =>
        i !== yoke && lean(list[i]) < 0.06 && wide(i) > 350 && list[i].H > 180,
    );
    const two = pairs(
      list,
      order.filter((i) => i !== back && i !== yoke),
    );
    const fronts =
      back !== undefined &&
      two.find(
        ([i]) =>
          list[i].size > list[back].size * 0.35 &&
          list[i].H > 0.8 * list[back].H,
      );
    if (back === undefined || !fronts) continue;
    const B = list[back],
      F = list[fronts[0]],
      Y = list[yoke],
      used = new Set([back, yoke, ...fronts]),
      parts: Part[] = [];
    const free = () => flat.map((_, i) => i).filter((i) => !used.has(i));
    const strip = (i: number) => {
      const b = box(flat[i].v),
        w = b.x1 - b.x0,
        d = b.y1 - b.y0;
      return { i, b, long: Math.max(w, d), thin: Math.min(w, d), lies: w > d };
    };
    const near = (a: number, b: number, off: number) =>
      Math.abs(a / b - 1) < off;
    const strips = () =>
      free()
        .map(strip)
        .filter((q) => q.long > 2.4 * q.thin);
    const couple = (test: (q: ReturnType<typeof strip>) => boolean) => {
      const l = strips().filter(test);
      for (const a of l)
        for (const b of l)
          if (
            a.i < b.i &&
            near(a.long, b.long, 0.02) &&
            near(a.thin, b.thin, 0.03)
          )
            return [a, b];
      return null;
    };
    const band = strips()
      .filter(
        (q) => near(q.long, wide(back), 0.08) && q.thin > 40 && q.thin < 140,
      )
      .sort((a, b) => b.long - a.long)[0];
    const low = band?.thin ?? 0;
    if (band) used.add(band.i);
    const bands =
      band &&
      couple(
        (q) => near(q.long, wide(fronts[0]), 0.09) && near(q.thin, low, 0.12),
      );
    bands?.forEach((q) => used.add(q.i));
    const open = couple((q) => near(q.long, F.H + low, 0.12) && q.thin < 75);
    open?.forEach((q) => used.add(q.i));
    const cuffs = couple(
      (q) => near(q.thin, low || 90, 0.25) && q.long > 220 && q.long < 400,
    );
    cuffs?.forEach((q) => used.add(q.i));
    const sleeve = couple((q) => q.long > 300 && q.long < 700 && q.thin > 90);
    sleeve?.forEach((q) => used.add(q.i));
    const collar = strips()
      .filter(
        (q) => q.long > 260 && q.long < 620 && q.thin > 45 && q.thin < 130,
      )
      .sort((a, b) => b.long - a.long)[0];
    if (collar) used.add(collar.i);

    // --- The body: an oval that narrows over the shoulders into the neck.
    const chest = wide(back) + widest(F) * 2,
      neck = low + B.H + 165,
      pit = low + B.H * 0.8,
      throat = 205;
    const half = (h: number) => {
      const t = clamp((h - pit) / (neck - pit), 0, 1);
      return mix(chest / 2, throat, 1 - Math.sqrt(Math.max(0, 1 - t ** 2.4)));
    };
    /** d runs from the middle to the side, and past it to the other face. */
    const body = (h: number, d: number, s: number, face: 1 | -1): P3 => {
      const P = half(h),
        q = clamp(d / P, 0, 1),
        wave = 1 + 0.01 * Math.sin(q * 11 + h * 0.014) * smooth(pit, 0, h);
      const [x, z] = round(P * wave, face > 0 ? q : 1 - q, 0.6);
      return [s * x, h, z];
    };
    const shoulder: P3 = [
      body(neck - 58, half(neck - 58) / 2, 1, 1)[0] - 6,
      neck - 76,
      0,
    ];
    const armLong = (sleeve?.[0].long ?? 430) + 70,
      wrist = (cuffs?.[0].long ?? 300) / (2 * Math.PI);
    /** a runs down the arm, phi around it from the outside to the front. */
    const arm = (a: number, phi: number, s: number, out = 0): P3 => {
      const f = a / armLong,
        r =
          mix(78, wrist * 0.98, clamp(f, 0, 1)) * smooth(-0.13, 0.1, f + 0.02) +
          out;
      const bend = 0.3 - 0.07 * f,
        x =
          shoulder[0] + a * Math.sin(bend) + r * Math.cos(phi) * Math.cos(bend),
        y =
          shoulder[1] - a * Math.cos(bend) + r * Math.cos(phi) * Math.sin(bend);
      return [s * x, y, r * Math.sin(phi) + 26 * f * f];
    };
    const up = (p: XY, v: XY[]): XY => {
      const b = box(v);
      return dir > 0 ? [p[0] - b.x0, p[1]] : [b.x1 - p[0], -p[1]];
    };
    const add = (i: number, step: number, wrap: Wrap) =>
      parts.push({ id: flat[i].id, v: flat[i].v, at: i, step, wrap });
    const middle = (u: Up) => (u.b.y0 + u.b.y1) / 2;
    add(back, 0, (p) => {
      const [h, y] = up(p, flat[back].v),
        d = y - middle(B);
      return body(low + h, Math.abs(d), d >= 0 ? 1 : -1, -1);
    });
    // The straighter long edge of a front is its middle.
    const wander = (edge: number[]) => {
      const part = edge.slice(3, steps - 3);
      return Math.max(...part) - Math.min(...part);
    };
    fronts.forEach((i, j) => {
      const u = list[i],
        c = wander(u.high) <= wander(u.low) ? 1 : -1,
        edge = c > 0 ? u.b.y1 : u.b.y0;
      add(i, 0.7 + j * 0.3, (p) => {
        const [h, y] = up(p, flat[i].v);
        return body(low + h, Math.max(0, c * (edge - y)), c, 1);
      });
    });
    // The yoke hangs from the neck over the back and the shoulders.
    const deep = neckline(yoke);
    add(yoke, 1.6, (p) => {
      const [h, y] = up(p, flat[yoke].v),
        d = y - middle(Y),
        at = neck - (Y.H - deep) + h - 6;
      return lift(
        (a, b) => body(a, Math.max(0, b), d >= 0 ? 1 : -1, -1),
        Math.min(at, neck - 2),
        Math.abs(d),
        3,
      );
    });
    /** A strip: its share along the length and its distance across the middle. */
    const run = (q: ReturnType<typeof strip>, [x, y]: XY): XY =>
      q.lies
        ? [(x - q.b.x0) / q.long, y - (q.b.y0 + q.b.y1) / 2]
        : [(y - q.b.y0) / q.long, -(x - (q.b.x0 + q.b.x1) / 2)];
    if (band)
      add(band.i, 2, (p) => {
        const [f, t] = run(band, p),
          d = (0.5 - f) * wide(back);
        return body(low / 2 + t, Math.abs(d), d >= 0 ? 1 : -1, -1);
      });
    bands?.forEach((q, j) => {
      const s = j ? -1 : 1;
      add(q.i, 2.2 + j * 0.15, (p) => {
        const [f, t] = run(q, p);
        return body(low / 2 + t, (s > 0 ? f : 1 - f) * wide(fronts[0]), s, 1);
      });
    });
    open?.forEach((q, j) => {
      const s = j ? -1 : 1;
      add(q.i, 2.6 + j * 0.15, (p) => {
        const [f, t] = run(q, p);
        return lift(
          (a, b) => body(a, Math.max(0, b), s, 1),
          f * (F.H + low),
          Math.max(0.5, q.thin / 4 - (s * t) / 2),
          j ? 2 : 3.5,
        );
      });
    });
    sleeve?.forEach((q, j) => {
      const s = j ? -1 : 1;
      add(q.i, 2.9 + j * 0.15, (p) => {
        const [f, t] = run(q, p),
          a = 14 + f * q.long,
          r = mix(78, wrist, a / armLong);
        return arm(a, (-s * t) / r, s, 3);
      });
    });
    cuffs?.forEach((q, j) => {
      const s = j ? -1 : 1;
      add(q.i, 3.2 + j * 0.15, (p) => {
        const [f, t] = run(q, p);
        return arm(armLong - 20 - t, -s * (f - 0.5) * 2 * Math.PI, s, 4);
      });
    });
    if (collar) {
      const u = rise(
          collar.lies
            ? flat[collar.i].v
            : flat[collar.i].v.map(([x, y]): XY => [y, -x]),
          1,
        ),
        line = new Curve(
          u.H,
          u.low.map((l, k) => (l + u.high[k]) / 2),
        ).soft(u.H * 0.02);
      add(collar.i, 3.6, ([x, y]) => {
        const along = collar.lies ? x - collar.b.x0 : y - collar.b.y0,
          t = (collar.lies ? y : -x) - line.at(along),
          d =
            (0.5 - along / collar.long) *
            Math.min(collar.long, 4 * throat * 0.94),
          s = d >= 0 ? 1 : -1;
        const P = throat + 8 + 10 * smooth(0, collar.thin, t + collar.thin / 2),
          [px, pz] = round(P, clamp(1 - Math.abs(d) / P, 0, 1), 0.72);
        return [s * px, neck + 4 + t + collar.thin * 0.42, pz];
      });
    }
    // --- Dress form with arms.
    const ring = (h: number, k = 1, inset = 11): P3[] =>
      Array.from({ length: 49 }, (_, j) => {
        const a = j / 48,
          s = a < 0.5 ? 1 : -1,
          q = 1 - Math.abs((a % 0.5) * 4 - 1),
          front = a < 0.25 || a > 0.75;
        const H = clamp(h, 0, neck),
          P = half(H),
          p = body(H, front ? (q * P) / 2 : P / 2 + ((1 - q) * P) / 2, s, 1);
        const r = Math.hypot(p[0], p[2]) || 1,
          f = Math.max(0.05, 1 - inset / r) * k;
        return [p[0] * f, h, p[2] * f];
      });
    const trunk = [
      ...[0.05, 0.5, 0.85].map((k) => ring(-75, k)),
      ...Array.from({ length: 41 }, (_, k) => ring(mix(-70, neck, k / 40))),
      ...[20, 50].map((d) => ring(neck + d)),
      ...[0.8, 0.45, 0.03].map((k, i) => ring(neck + 54 + i * 3, k)),
    ];
    const limb = (s: number): P3[][] =>
      Array.from({ length: 30 }, (_, k) => {
        const a = mix(-62, armLong + 34, k / 29),
          close = k > 27 ? (k === 28 ? 0.75 : 0.04) : 1;
        const c = arm(a, 0, s, 0).map(
          (v, i) => (v + arm(a, Math.PI, s, 0)[i]) / 2,
        );
        return Array.from(
          { length: 25 },
          (_, j) =>
            arm(a, (j / 24) * 2 * Math.PI, s, -3).map(
              (v, i) => c[i] + (v - c[i]) * close,
            ) as P3,
        );
      });
    const buttons = open
      ? Array.from({ length: 5 }, (_, k) => ({
          at: lift(
            (a, d) => body(a, d, 1, 1),
            (F.H + low) * (0.08 + 0.2 * k),
            1,
            6,
          ),
          r: 8,
        }))
      : [];
    const out = arm(armLong, 0, 1)[0] + 40;
    return finish("top", flat, parts, used, neck + (collar?.thin ?? 0), out, {
      form: [trunk, limb(1), limb(-1)],
      lining: [
        Array.from({ length: 41 }, (_, k) =>
          ring(mix(5, neck - 2, k / 40), 1, 5),
        ),
      ],
      pole: -70,
      knob: neck + 58,
      rows: [],
      buttons,
      folds: [
        [neck * 0.45, 120, 0.7],
        [neck * 0.8, 80, 0.6],
      ],
    });
  }
  return null;
}

/** The part of an outline that lies within `half` of `mid` on one axis. */
function cut(v: XY[], axis: 0 | 1, mid: number, half: number): XY[] {
  let out = v;
  for (const s of [1, -1]) {
    const room = (p: XY) => half - s * (p[axis] - mid);
    out = out.flatMap((p, i): XY[] => {
      const q = out[(i + 1) % out.length],
        a = room(p),
        b = room(q);
      const own: XY[] = a >= 0 ? [p] : [];
      if (a * b < 0) {
        const f = a / (a - b);
        own.push([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]);
      }
      return own;
    });
  }
  return out;
}

/** A tote bag: one sheet with a notch in the middle of both long sides, folded there. */
function bag(flat: Flat[]): Garment | null {
  const order = flat
    .map((f, i) => ({ i, b: box(f.v), size: area(f.v) }))
    .sort((a, b) => b.size - a.size);
  const main = order[0],
    v = flat[main.i].v;
  const lies = main.b.x1 - main.b.x0 > main.b.y1 - main.b.y0;
  const turn = (p: XY): XY => (lies ? p : [p[1], -p[0]]);
  const u = rise(v.map(turn), 1),
    w = widest(u);
  if (u.H < w * 1.2 || lean(u) > 0.03 || u.size < 0.85 * u.H * w) return null;
  const narrow = u.low.map((_, k) => width(u, k) < w - 24);
  const first = narrow.findIndex((n, k) => n && k > 6),
    last = steps - [...narrow].reverse().findIndex((n, k) => n && k > 6);
  if (first < steps * 0.3 || last > steps * 0.7 || last <= first) return null;
  const notch = (w - width(u, Math.round((first + last) / 2))) / 2,
    base = ((last - first) / steps) * u.H,
    tall = (u.H - base) / 2,
    inner = w - 2 * notch,
    mid = (u.b.y0 + u.b.y1) / 2;
  // The mouth is less deep than the bottom.
  const sheet = (h: number, d: number, face: 1 | -1, out = 0): P3 => {
    const t = clamp(h / tall, 0, 1),
      z0 = mix(notch, notch * 0.62, t) + 9 * Math.sin(Math.PI * t) + out,
      x0 = inner / 2 + (notch * 0.38 * t) / 2,
      e = Math.max(0, Math.abs(d) - inner / 2) / notch;
    const s = Math.sign(d) || 1;
    if (!e)
      return [
        (d / (inner / 2)) * x0,
        h,
        face *
          (z0 + 7 * Math.cos((d / inner) * Math.PI) * Math.sin(Math.PI * t)),
      ];
    return [
      s * (x0 + out - 7 * Math.sin((Math.PI * e) / 2) * t),
      h,
      face * z0 * (1 - Math.min(1, e)),
    ];
  };
  const parts: Part[] = [],
    used = new Set([main.i]),
    b0 = box(v.map(turn));
  parts.push({
    id: flat[main.i].id,
    v,
    at: main.i,
    step: 0,
    wrap: (p) => {
      const [x, y] = turn(p),
        a = x - b0.x0,
        d = y - mid;
      if (a <= tall) return sheet(tall - a, d, 1);
      if (a >= tall + base) return sheet(a - tall - base, d, -1);
      return [d, 0, notch - ((a - tall) / base) * 2 * notch];
    },
  });
  const strips = order
    .slice(1)
    .map(({ i, b }) => {
      const x = b.x1 - b.x0,
        y = b.y1 - b.y0;
      return { i, b, long: Math.max(x, y), thin: Math.min(x, y), lies: x > y };
    })
    .filter((q) => q.long > 3 * q.thin);
  const run = (q: (typeof strips)[number], [x, y]: XY): XY =>
    q.lies
      ? [x - (q.b.x0 + q.b.x1) / 2, y - (q.b.y0 + q.b.y1) / 2]
      : [y - (q.b.y0 + q.b.y1) / 2, -(x - (q.b.x0 + q.b.x1) / 2)];
  // Bands along the mouth, one outside and one inside.
  strips
    .filter((q) => q.long < w * 1.1 && q.long > w * 0.7)
    .slice(0, 2)
    .forEach((q, j) => {
      parts.push({
        id: flat[q.i].id,
        v: flat[q.i].v,
        at: q.i,
        step: 1 + j * 0.4,
        wrap: (p) => {
          const [a, t] = run(q, p);
          return sheet(tall - q.thin / 2 - 3 + t, a, j ? -1 : 1, j ? -3 : 2.5);
        },
      });
      used.add(q.i);
    });
  // The long strip gives two handles, folded lengthwise, one on each side of the mouth.
  const strap = strips.filter((q) => q.long > w * 1.5)[0];
  let high = 0;
  if (strap) {
    const each = strap.long / 2,
      wide = inner * 0.27,
      sew = Math.min(75, tall * 0.3),
      free = each / 2 - sew;
    // Half an oval whose length is that of the free strap.
    let lo = 0.2,
      hi = 12;
    for (let k = 0; k < 40; k++) {
      const m = (lo + hi) / 2;
      if (arc(m).all * wide * 0.5 < free) lo = m;
      else hi = m;
    }
    high = wide * lo;
    const mouth = sheet(tall, wide, 1, 4)[2];
    const line = (a: number): XY => {
      const s = Math.sign(a) || 1,
        far = Math.abs(a);
      if (far > free) return [s * wide, tall - (far - free)];
      const [px, pz] = round(free * 2, far / free / 2, lo);
      return [s * px, tall + pz];
    };
    for (const j of [0, 1]) {
      const v = strap.lies
        ? cut(flat[strap.i].v, 0, strap.b.x0 + each * (j + 0.5), each / 2)
        : cut(flat[strap.i].v, 1, strap.b.y0 + each * (j + 0.5), each / 2);
      parts.push({
        id: flat[strap.i].id,
        v,
        at: strap.i,
        step: 2 + j * 0.4,
        wrap: (p) => {
          const [all, t] = run(strap, p),
            a = all - (j - 0.5) * each;
          const [x, y] = line(a),
            c = line(a - 2),
            d = line(a + 2),
            l = Math.hypot(d[0] - c[0], d[1] - c[1]) || 1;
          // Flat against the bag below, leaning a little to the middle above.
          const z =
            y < tall
              ? sheet(y, x, 1, 4)[2]
              : mouth * (1 - 0.45 * smooth(0, 1, (y - tall) / high));
          return [
            x - ((d[1] - c[1]) / l) * (t / 2),
            y + ((d[0] - c[0]) / l) * (t / 2),
            j ? -z : z,
          ];
        },
      });
    }
    used.add(strap.i);
  }
  return finish("bag", flat, parts, used, tall + high, w / 2 + 40, {
    form: [],
    lining: [],
    pole: 0,
    knob: 0,
    rows: [],
    buttons: [],
    folds: [],
  });
}

/** Nothing recognised: the kit stands as a board, pairs left and right. */
function board(flat: Flat[]): Garment {
  const list = flat.map((f) => rise(f.v, 1)),
    all = list.map((_, i) => i),
    two = pairs(list, all);
  const twin = new Set(two.flat());
  const groups = [
    ...two.map((p) => [...p]),
    ...all.filter((i) => !twin.has(i)).map((i) => [i]),
  ].sort((a, b) => list[b[0]].size * b.length - list[a[0]].size * a.length);
  const gap = 26,
    parts: Part[] = [];
  const widthOf = (i: number) => list[i].b.y1 - list[i].b.y0;
  const limit = Math.max(
    1150,
    ...groups.map((g) => g.reduce((s, i) => s + widthOf(i) + gap, 0)),
  );
  // Rows from the floor up. A pair opens to both sides of its row.
  const rows: number[][] = [];
  for (const g of groups) {
    const need = g.reduce((s, i) => s + widthOf(i) + gap, 0);
    const row = rows.find(
      (r) => r.reduce((s, i) => s + widthOf(i) + gap, 0) + need <= limit,
    );
    if (!row) rows.push([...g]);
    else if (g.length === 2) {
      row.unshift(g[0]);
      row.push(g[1]);
    } else row.splice(Math.floor(row.length / 2), 0, g[0]);
  }
  let y0 = 40,
    step = 0;
  for (const row of rows) {
    const deep = Math.max(...row.map((i) => list[i].H)),
      sum = row.reduce((s, i) => s + widthOf(i) + gap, -gap);
    let x = -sum / 2;
    for (const i of row) {
      const u = list[i],
        v = flat[i].v,
        b = box(v),
        left = x,
        base = y0 + (deep - u.H) / 2;
      parts.push({
        id: flat[i].id,
        v,
        at: i,
        step: (step += 0.22),
        wrap: ([px, py]) => {
          return [left + (b.y1 - py), base + px - b.x0, 0];
        },
      });
      x += widthOf(i) + gap;
    }
    y0 += deep + gap;
  }
  const scale = Math.min(1, 1500 / y0);
  if (scale < 1)
    for (const p of parts) {
      const wrap = p.wrap;
      p.wrap = (q) => wrap(q).map((n) => n * scale) as P3;
    }
  const half = (limit / 2) * scale;
  return {
    kind: "flat",
    parts,
    height: y0 * scale,
    half,
    reach: half,
    form: [],
    lining: [],
    pole: 0,
    knob: 0,
    rows: [],
    buttons: [],
    folds: [],
    board: { x0: -half - 45, x1: half + 45, y0: -10, y1: y0 * scale + 30 },
  };
}

/** Small parts stand in a neat grid beside the garment. */
function finish(
  kind: Garment["kind"],
  flat: Flat[],
  parts: Part[],
  used: Set<number>,
  height: number,
  half: number,
  more: Pick<
    Garment,
    "form" | "lining" | "pole" | "knob" | "rows" | "buttons" | "folds"
  >,
): Garment {
  const left = flat
    .map((f, i) => ({ i, b: box(f.v), v: f.v }))
    .filter((f) => !used.has(f.i))
    .sort(
      (a, b) =>
        Math.max(b.b.x1 - b.b.x0, b.b.y1 - b.b.y0) -
        Math.max(a.b.x1 - a.b.x0, a.b.y1 - a.b.y0),
    );
  // Columns from the top of the board down.
  const top = Math.min(1180, Math.max(620, height * 0.95)),
    x0b = half + 150;
  let x = x0b + 45,
    y = top,
    column = 0;
  left.forEach(({ i, b, v }, k) => {
    // Long side up.
    const turn = b.y1 - b.y0 > b.x1 - b.x0,
      h = turn ? b.y1 - b.y0 : b.x1 - b.x0,
      w = turn ? b.x1 - b.x0 : b.y1 - b.y0;
    if (y - h < 40 && y < top) {
      x += column + 26;
      y = top;
      column = 0;
    }
    const x0 = x,
      y0 = y - h;
    parts.push({
      id: flat[i].id,
      v,
      at: i,
      loose: true,
      step: 3.6 + k * 0.08,
      wrap: ([px, py]) =>
        turn
          ? [x0 + px - b.x0, y0 + py - b.y0, 0]
          : [x0 + b.y1 - py, y0 + px - b.x0, 0],
    });
    column = Math.max(column, w);
    y -= h + 26;
  });
  return {
    kind,
    parts,
    height,
    half,
    reach: left.length ? x + column + 45 : half,
    ...more,
    board: left.length
      ? { x0: x0b, x1: x + column + 45, y0: -20, y1: top + 45 }
      : null,
  };
}

export const assemble = (kit: Flat[]): Garment =>
  top(kit) ?? yoked(kit) ?? trousers(kit) ?? bag(kit) ?? board(kit);

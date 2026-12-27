export type XY = [number, number];
export type Size = string;
/** XS, S, M, L, XL, 2XL, then numbers, then other names, as in core/data.py. */
function rank(size: Size): [number, number] {
  const name = size.trim().toUpperCase(),
    m = /^(\d*)(X*)([SML])$/.exec(name);
  if (m) {
    const [, many, x, base] = m;
    if (base === "M" && !many && !x) return [0, 0];
    if (base !== "M" && (x || !many)) {
      const steps = 1 + (many ? +many : x.length);
      return [0, base === "L" ? steps : -steps];
    }
  }
  return /^\d+(\.\d+)?$/.test(name) ? [1, +name] : [2, 0];
}
function bySize(a: Size, b: Size) {
  const [p, q] = [rank(a), rank(b)];
  return p[0] - q[0] || p[1] - q[1] || (a < b ? -1 : a > b ? 1 : 0);
}
export const inOrder = (sizes: Iterable<Size>) =>
  [...new Set(sizes)].sort(bySize);
/** The sizes a ratio or an order really has. */
export const sizesOf = (r: Ratio) =>
  inOrder(Object.keys(r).filter((s) => r[s]));
// The usual sizes look the same as on the web, and so do all others.
const fixed: Record<Size, [string, string]> = {
  S: ["#a8d3f5", "#10243c"],
  M: ["#f5ae45", "#2b1a00"],
  L: ["#25796a", "#ffffff"],
  XL: ["#6a3d9f", "#ffffff"],
};
const shades: [string, string][] = [
  ["#f3a6b8", "#3a0d1a"],
  ["#1f4e8c", "#ffffff"],
  ["#c9d86a", "#262b05"],
  ["#b3413a", "#ffffff"],
  ["#8fd6c4", "#07302a"],
  ["#7a5230", "#ffffff"],
  ["#d9b3f0", "#2c0f40"],
  ["#4b5563", "#ffffff"],
  ["#f2d766", "#332a02"],
  ["#a3246e", "#ffffff"],
  ["#c8c2b4", "#2a261c"],
];
/** Fill and text of a size. Neighbours in a row of sizes never look the same. */
export function tint(size: Size): [string, string] {
  if (fixed[size]) return fixed[size];
  const [kind, at] = rank(size),
    n = shades.length;
  const i =
    kind < 2
      ? Math.floor(at)
      : [...size].reduce((h, c) => h * 31 + c.charCodeAt(0), 7) % 9973;
  return shades[((i % n) + n) % n];
}
export const modes: Record<string, string> = {
  one_way: "Tất cả 1 chiều",
  kit_one_way: "Mỗi bộ 1 chiều",
  free: "Tự do",
};
export type Ratio = Partial<Record<Size, number>>;
export type Piece = {
  marker_id: number;
  set_id: number;
  size: Size;
  piece_id: string;
  vertices: XY[];
};
/** Length in metres, efficiency in percent, as in the exported report. */
export type Marker = {
  marker_id: number;
  ratio: Ratio;
  length: number;
  efficiency: number;
};
/** One lay of cloth on the table: a marker and how many layers are cut at once. */
export type Spread = { id: number; marker_id: number; layers: number };
export type Progress = {
  revision: number;
  /** Ids of the spreads that have been cut. */
  completed: number[];
  /** Ids of the spreads on the table right now. They are never planned again. */
  started?: number[];
  /** Counts up when the order changed and the plan was made again. */
  version?: number;
  issue: string;
  issueAt?: number | null;
  /** Width the table measured, when the cloth is narrower than the order. */
  cloth?: { width: number; at: number } | null;
  /** Counts every change on the ticket, also those of the web and other phones. */
  stamp?: number;
  /** Pieces under a flaw of the cloth, and the small markers that cut them again. */
  flaws?: Flaw[];
  recuts?: Recut[];
};
/** One piece spoilt by a flaw, in `layers` layers of a spread. */
export type Flaw = {
  id: number;
  /** Position in the plan. Null when its marker is not cut any more. */
  at: number | null;
  marker_id: number;
  set_id: number;
  piece_id: string;
  size: Size;
  spread: number | null;
  layers: number;
  x: number | null;
  y: number | null;
};
/** A small marker with the spoilt pieces only. Metres; `fabric` counts all layers. */
export type Recut = {
  id: number;
  time: number;
  /** Ids of the flaws it answers. */
  flaws: number[];
  done: boolean;
  layers: number;
  length: number;
  fabric: number;
  efficiency: number;
  pieces: { piece_id: string; size: Size; count: number }[];
  /** The drawing comes with the whole ticket only. */
  items?: Omit<Piece, "marker_id">[];
};
/** What one rotation mode reached on this order. */
export type Reached = { mode: string; efficiency: number; fabric: number };
/** The indicators that the markers and spreads do not tell. Metres, square metres. */
export type Figures = {
  consumption: number;
  consumption_by_size: Ratio;
  waste: number;
  /** Time of the calculation, when the web told it. */
  minutes?: number;
};
/** The cloth in a picture of the table. Corners are fractions of the picture. */
export type Look = {
  size: XY;
  corners: XY[];
  sure: number;
  matrix: number[];
  length: number;
  lost: number;
  angle: number;
  shift: XY;
  blur: number;
  out: boolean;
  /** The SAM model has looked at this picture too. */
  ai?: boolean;
};
export type Sheet = Progress & {
  name: string;
  W: number;
  order: Ratio;
  mode: string;
  margin: { bottom: number; top: number };
  efficiency: number;
  fabric: number;
  created: number;
  expires: number;
  markers: Marker[];
  spreads: Spread[];
  placements: Piece[];
  /** Outlines as in the pattern file. Older tickets do not have them. */
  patterns?: Pattern[];
  /** The way of the knife by marker, for the 3D film. */
  routes?: Record<string, Route>;
  /** The three rotation modes, when the web compared them. */
  modes?: Reached[];
  figures?: Figures;
};
export type Route = {
  order: number[];
  entry: number[];
  start: XY;
  back: boolean;
};
export type Pattern = {
  id: string;
  size: Size;
  quantity: number;
  vertices: XY[];
};
export type Snapshot = { ticket: string; sheet: Sheet; pending: boolean };

/** An untouched practice copy follows the sample in the app. A real ticket, a draft
 * report and marked work are never replaced. */
export function keepSnapshot(cached: Snapshot | null) {
  if (!cached?.sheet?.spreads) return false;
  const { ticket, pending, sheet } = cached;
  return !!(
    ticket ||
    pending ||
    sheet.created ||
    sheet.completed.length ||
    sheet.issue ||
    sheet.issueAt != null
  );
}
/** Every marker has a drawing and every spread points at a marker. */
export const whole = (s: Sheet) =>
  !!s.markers?.length &&
  !!s.spreads?.length &&
  s.spreads.every((p) => s.markers.some((m) => m.marker_id === p.marker_id)) &&
  s.markers.every((m) =>
    s.placements?.some((p) => p.marker_id === m.marker_id),
  );

/** Takes news of the server into the ticket. The answers without drawings keep the
 * drawings that are on the phone, as long as they are still the same ones. */
export function merged(s: Sheet, news: Partial<Sheet>): Sheet {
  const drawn = new Map(s.recuts?.map((r) => [r.id + "|" + r.time, r.items]));
  return {
    ...s,
    ...news,
    recuts: (news.recuts ?? s.recuts)?.map((r) => ({
      ...r,
      items: r.items ?? drawn.get(r.id + "|" + r.time),
    })),
  };
}
/** The plan was made again, or a small marker is new: its drawing is still missing. */
export const redrawn = (s: Sheet, news: Partial<Sheet>) =>
  (news.version ?? 1) !== (s.version ?? 1) ||
  !!merged(s, news).recuts?.some((r) => !r.items);

/** Flaws that still wait for their small marker to be cut. */
export function openFlaws(s: Sheet) {
  const over = new Set(
    s.recuts?.filter((r) => r.done).flatMap((r) => r.flaws) ?? [],
  );
  return (s.flaws ?? []).filter((f) => !over.has(f.id));
}
/** The small marker still answers the list of flaws. */
export const answers = (r: Recut, open: Flaw[]) =>
  r.done || r.flaws.join() === open.map((f) => f.id).join();
/** The spread that lies on the table now, then the last one cut, then the next. */
export function likelySpread(s: Sheet, marker_id: number) {
  const mine = s.spreads.filter((p) => p.marker_id === marker_id);
  return (
    mine.find((p) => s.started?.includes(p.id)) ??
    [...mine].reverse().find((p) => s.completed.includes(p.id)) ??
    mine[0]
  );
}
/** A small marker as a drawing. */
export const recutView = (s: Sheet, r: Recut): View => ({
  L: r.length * 1000,
  W: s.W,
  marker: {
    marker_id: 0,
    ratio: {},
    length: r.length,
    efficiency: r.efficiency,
  },
  items: (r.items ?? []).map((p, index) => ({
    piece: { ...p, marker_id: 0 },
    index,
  })),
});

/** One marker, ready to draw. `items` keep their position in the whole plan. */
export type View = {
  L: number;
  W: number;
  marker: Marker;
  items: { piece: Piece; index: number }[];
};
export function viewOf(s: Sheet, marker_id: number): View {
  const marker =
    s.markers.find((m) => m.marker_id === marker_id) ?? s.markers[0];
  return {
    L: marker.length * 1000,
    W: s.W,
    marker,
    items: s.placements
      .map((piece, index) => ({ piece, index }))
      .filter((i) => i.piece.marker_id === marker.marker_id),
  };
}
export const kitsOf = (v: View) =>
  [...new Set(v.items.map((i) => i.piece.set_id))].sort((a, b) => a - b);
export const ratioText = (r: Ratio) =>
  sizesOf(r)
    .map((s) => `${s}×${r[s]}`)
    .join(" ");

/** Products per size: how many are ordered and how many are already cut. */
export function products(s: Sheet) {
  const done: Ratio = {};
  for (const { id, marker_id, layers } of s.spreads) {
    if (!s.completed.includes(id)) continue;
    const { ratio } = s.markers.find((m) => m.marker_id === marker_id)!;
    for (const k of sizesOf(ratio))
      done[k] = (done[k] ?? 0) + (ratio[k] ?? 0) * layers;
  }
  return sizesOf(s.order).map((k) => ({
    size: k,
    want: s.order[k]!,
    done: done[k] ?? 0,
  }));
}
/** The indicators next to the markers. A ticket from before they were sent, and the
 * practice sheet, get them by the same rule as core/metrics.py. */
export function figuresOf(s: Sheet): Figures {
  if (s.figures) return s.figures;
  const sizes: Ratio = {};
  let fabric = 0,
    waste = 0;
  for (const m of s.markers) {
    const layers = s.spreads.reduce(
      (n, p) => n + (p.marker_id === m.marker_id ? p.layers : 0),
      0,
    );
    const area: Ratio = {};
    let used = 0;
    for (const p of s.placements) {
      if (p.marker_id !== m.marker_id) continue;
      const a = areaOf(p.vertices);
      used += a;
      area[p.size] = (area[p.size] ?? 0) + a;
    }
    fabric += m.length * layers;
    waste += (m.length - used / s.W / 1000) * layers;
    for (const k of sizesOf(area))
      sizes[k] = (sizes[k] ?? 0) + (m.length * layers * area[k]!) / used;
  }
  const order = sizesOf(s.order);
  return {
    consumption: fabric / order.reduce((n, k) => n + s.order[k]!, 0),
    consumption_by_size: Object.fromEntries(
      order.map((k) => [k, (sizes[k] ?? 0) / s.order[k]!]),
    ),
    waste,
  };
}
export const layersOf = (s: Sheet, done: boolean) =>
  s.spreads.reduce(
    (sum, p) => sum + (s.completed.includes(p.id) === done ? p.layers : 0),
    0,
  );

export const number = (n: number, d = 0) =>
  n.toLocaleString("vi-VN", {
    maximumFractionDigits: d,
    minimumFractionDigits: d,
  });
export const label = (name: string) => name.replace(/\.json$/i, "");
export const greeting = (hour: number) => {
  if (hour < 5 || hour >= 18) return "Chào buổi tối";
  if (hour < 11) return "Chào buổi sáng";
  if (hour < 14) return "Chào buổi trưa";
  return "Chào buổi chiều";
};
export function tokenOf(input: string) {
  const value = input.trim();
  if (/^[a-f0-9]{48}$/.test(value)) return value;
  return (
    value.match(
      /^https?:\/\/[^/?#\s]+\/mobile\/#ticket=([a-f0-9]{48})$/,
    )?.[1] ?? ""
  );
}
export function nextProgress(s: Sheet, id: number): Progress {
  if (!s.spreads.some((p) => p.id === id))
    throw Error("Bàn trải này không có trên phiếu.");
  const list = s.completed.includes(id)
    ? s.completed.filter((k) => k !== id)
    : [...s.completed, id].sort((a, b) => a - b);
  return {
    revision: s.revision,
    completed: list,
    started: (s.started ?? []).filter((k) => k !== id),
    issue: s.issue,
    issueAt: s.issueAt ?? null,
  };
}
export type State = "done" | "doing" | "pending";
export const stateOf = (s: Sheet, id: number): State =>
  s.completed.includes(id)
    ? "done"
    : s.started?.includes(id)
      ? "doing"
      : "pending";
/** Puts a spread on the table, or takes it off again before it was cut. */
export function nextStart(s: Sheet, id: number): Progress {
  if (!s.spreads.some((p) => p.id === id) || s.completed.includes(id))
    throw Error("Bàn trải này không còn chờ cắt.");
  const now = s.started ?? [];
  return {
    revision: s.revision,
    completed: s.completed,
    started: now.includes(id)
      ? now.filter((k) => k !== id)
      : [...now, id].sort((a, b) => a - b),
    issue: s.issue,
    issueAt: s.issueAt ?? null,
  };
}

// --- Geometry. The origin is the bottom left corner of the cloth, x runs along it.
export function box(v: XY[]) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const [x, y] of v) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  return { x0, y0, x1, y1 };
}
function areaOf(v: XY[]) {
  let twice = 0;
  for (let i = 0, j = v.length - 1; i < v.length; j = i++)
    twice += v[j][0] * v[i][1] - v[i][0] * v[j][1];
  return Math.abs(twice) / 2;
}
export function contains(v: XY[], x: number, y: number) {
  let inside = false;
  for (let i = 0, j = v.length - 1; i < v.length; j = i++) {
    const [a, b] = v[i],
      [c, d] = v[j];
    if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a)
      inside = !inside;
  }
  return inside;
}
/** The free interval around `value` on the line where the other axis is `at`. */
function room(v: XY[], at: number, value: number, axis: 0 | 1) {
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
/** How far a point lies from an outline, 0 inside it. */
export function gap(v: XY[], [x, y]: XY) {
  if (contains(v, x, y)) return 0;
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
    (rim.length > 2 && v.some(([x, y]) => contains(rim, x, y)))
  );
}
/** A wide place inside an outline, for its label. */
export function heart(v: XY[]) {
  const b = box(v);
  let best = { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, w: 0, h: 0 },
    score = -1;
  for (const fy of [0.5, 0.36, 0.64, 0.22, 0.78])
    for (const fx of [0.5, 0.36, 0.64, 0.2, 0.8]) {
      const px = b.x0 + fx * (b.x1 - b.x0),
        py = b.y0 + fy * (b.y1 - b.y0);
      if (!contains(v, px, py)) continue;
      const [l, r] = room(v, py, px, 0),
        x = (l + r) / 2;
      const [d, u] = room(v, x, py, 1),
        w = r - l,
        h = u - d;
      const s = Math.min(w, h * 6) * Math.min(h, w * 6);
      if (s > score * 1.12) {
        score = s;
        best = { x, y: (d + u) / 2, w, h };
      }
    }
  return best;
}
/** Centre of a piece as fractions of the drawing, the same as `hit` reads them. */
export function spot(view: View, index: number, rotated: boolean) {
  const item = view.items.find((i) => i.index === index);
  if (!item) return null;
  const { x0, y0, x1, y1 } = box(item.piece.vertices);
  const u = (x0 + x1) / (2 * view.L),
    v = (y0 + y1) / (2 * view.W);
  return rotated ? { x: v, y: u } : { x: u, y: 1 - v };
}
/** The upright view turns the cloth so that its start is at the top left. */
export function hit(view: View, x: number, y: number, rotated: boolean) {
  const u = rotated ? y * view.L : x * view.L,
    v = rotated ? x * view.W : (1 - y) * view.W;
  return view.items.find((i) => contains(i.piece.vertices, u, v));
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
/** Pieces under a flaw that was tapped on the picture, and the place on the cloth.
 * The picture is only so sharp: every piece that the flaw may touch counts. `outline`
 * is the whole flaw on the picture, when the AI model has seen it. */
export function under(
  view: View,
  look: Look,
  tapped: XY,
  outline: XY[] | null = null,
) {
  const back = inverse(look.matrix),
    at = through(back, tapped),
    rim = (outline ?? [tapped]).map((p) => through(back, p)),
    near = Math.min(10, Math.max(3, look.blur));
  return {
    at,
    hit: view.items
      .filter((i) => touches(i.piece.vertices, rim, near))
      .map((i) => i.index),
  };
}

/** The marker drawn on a picture, and the pieces that do not lie on the cloth. */
export function layOn(view: View, look: Look, width: number, top: number) {
  const [w, h] = look.size;
  const at = (p: XY) => {
    const [x, y] = through(look.matrix, p);
    return (x * w).toFixed(1) + " " + (y * h).toFixed(1);
  };
  const path = (v: XY[]) => "M" + v.map(at).join("L") + "Z";
  const end = look.length + look.blur,
    off: number[] = [],
    paths: Record<Size, string> = {};
  let wrong = "";
  for (const { piece, index } of view.items) {
    const bad = piece.vertices.some(
      ([x, y]) => y > width - top + 0.01 || x > end,
    );
    if (bad) off.push(index);
    if (bad) wrong += path(piece.vertices);
    else paths[piece.size] = (paths[piece.size] ?? "") + path(piece.vertices);
  }
  const frame = path([
    [0, 0],
    [view.L, 0],
    [view.L, width],
    [0, width],
  ]);
  return { off, wrong, paths, frame, path };
}
/** 1.470 is one thousand four hundred and seventy in Vietnamese. */
export function readWidth(text: string) {
  const s = text.trim();
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s))
    return Number(s.replaceAll(".", "").replace(",", "."));
  return s ? Number(s.replace(",", ".")) : NaN;
}

/** The ticket as the 3D page reads it: an order file and its result. */
export function filmOf(s: Sheet, marker_id: number) {
  let pieces = s.patterns;
  if (!pieces) {
    // Without the pattern file, one piece of each kind stands for it.
    const kinds = new Map<string, Pattern>();
    for (const p of s.placements) {
      const key = p.piece_id + "|" + p.size,
        kit = p.marker_id + "|" + p.set_id;
      const own = kinds.get(key) as (Pattern & { kit: string }) | undefined;
      if (!own)
        kinds.set(key, {
          id: p.piece_id,
          size: p.size,
          quantity: 1,
          vertices: p.vertices,
          kit,
        } as Pattern);
      else if (own.kit === kit) own.quantity++;
    }
    pieces = [...kinds.values()];
  }
  return {
    data: { W: s.W, order: s.order, pieces },
    result: {
      markers: s.markers.map((m) => ({
        marker_id: m.marker_id,
        spreads: s.spreads
          .filter((p) => p.marker_id === m.marker_id)
          .map((p) => p.layers),
      })),
      placements: s.placements,
    },
    routes: s.routes,
    marker: Math.max(
      0,
      s.markers.findIndex((m) => m.marker_id === marker_id),
    ),
  };
}

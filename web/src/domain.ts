export type XY = [number, number];
export type Size = string;
/** The usual sizes. A file may have any others. */
export const usual: Size[] = ["S", "M", "L", "XL"];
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
export type Ratio = Partial<Record<Size, number>>;
export type Piece = {
  id: string;
  size: Size;
  quantity: number;
  vertices: XY[];
};
export type Input = { W: number; order: Ratio; pieces: Piece[] };
export type Source = {
  name: string;
  data: Input;
  note: string;
  /** Patterns of the sizes that were not ordered. A later change may need them. */
  spare?: Piece[];
  /** The file as it came, when the cloth in use is narrower than it says. */
  file?: { name: string; W: number };
};
export type Mode = "one_way" | "kit_one_way" | "free";
/** Cloth that stays empty: along both edges, and between two pieces. The exam lets
 * pieces touch, so there is no `gap` until somebody types one. */
export type Margin = { bottom: number; top: number; gap?: number };
export type Settings = {
  mode: Mode;
  angles: Record<string, number>;
  limits: {
    max_layers: number | null;
    max_sets: number | null;
    max_length: number | null;
  };
  margin: Margin;
};
export const defaults: Settings = {
  mode: "free",
  angles: {},
  limits: { max_layers: null, max_sets: null, max_length: null },
  margin: { bottom: 0, top: 0 },
};
export const modes: Record<Mode, [string, string]> = {
  one_way: ["Tất cả 1 chiều", "Mọi chi tiết giữ 0° như tệp rập."],
  kit_one_way: ["Mỗi bộ 1 chiều", "Cả bộ cùng 0° hoặc cùng 180°."],
  free: ["Tự do", "Từng chi tiết 0° hoặc 180°."],
};
/** From the strictest rule to none. */
export const MODES = Object.keys(modes) as Mode[];

export type Placement = {
  marker_id: number;
  set_id: number;
  size: Size;
  piece_id: string;
  vertices: XY[];
};
export type Result = {
  markers: { marker_id: number; spreads: number[] }[];
  placements: Placement[];
};
export type Metrics = {
  marker_count: number;
  spread_count: number;
  markers: {
    marker_id: number;
    ratio: Ratio;
    spreads: number[];
    length: number;
    efficiency: number;
  }[];
  efficiency: number;
  fabric: number;
  consumption: number;
  consumption_by_size: Ratio;
  waste: number;
  minutes: number;
};
export type Missing = {
  set_id: number;
  size: Size;
  piece_id: string;
  count: number;
};
export type Report = {
  errors: string[];
  markers: {
    marker_id: number;
    ratio: Ratio;
    length: number;
    efficiency: number;
    bad: number[];
    missing: Missing[];
    errors: string[];
  }[];
  metrics: Metrics | null;
  result?: Result;
};
export type Suggested = {
  max_layers: number;
  max_sets: number;
  max_length: number;
};
export type Step = {
  ratio: Ratio;
  state: "wait" | "run" | "done" | "fail";
  length: number | null;
  efficiency: number | null;
};
export type Status = "queued" | "running" | "done" | "stopped" | "failed";
export type Job = {
  id: string;
  kind: "plan" | "marker";
  name: string;
  status: Status;
  created: number;
  elapsed: number;
  seconds: number;
  ratio: Ratio | null;
  rev: number;
  steps: Step[];
  live: {
    ratio: Ratio;
    length: number;
    efficiency: number;
    placements: Omit<Placement, "marker_id">[];
  } | null;
  /** How often better whole plans were put aside while it runs. */
  aside?: number;
  result: {
    // A plan job.
    plans?: { result: Result; metrics: Metrics; suggested: Suggested }[];
    note?: string;
    // A single marker.
    result?: Result;
    report?: Report;
  } | null;
  error: string;
  data?: Input;
  settings?: Settings;
  /** The same for the three rotation modes that were asked for at once. */
  group: string | null;
};
export type Row = Pick<
  Job,
  "id" | "kind" | "name" | "status" | "created" | "elapsed" | "ratio" | "group"
> & { mode: Mode; efficiency: number | null; fabric: number | null };
export type Info = {
  samples: string[];
  jobs: Row[];
  mobile: boolean;
  layers: number;
  /** The three rotation modes are calculated at the same time, not in turn. */
  together: boolean;
};

// --- The way of the knife, as core/cutting_path.py answers it
export type Method = "file" | "serpentine" | "nearest" | "two_opt";
export type Route = {
  /** Positions of the pieces in the marker, in cutting order. */
  order: number[];
  /** The corner where the knife enters and leaves each of them. */
  entry: number[];
  /** Metres that are cut, metres without cutting, and both. */
  cut: number;
  idle: number;
  total: number;
};
export type Way = {
  marker_id: number;
  start: XY;
  back: boolean;
  pieces: number;
  routes: Record<
    Method,
    Route & { name: string; seconds: number; reduction: number }
  >;
  best: Method;
};
export type Head = { start: XY; back: boolean };

// What the interface draws. A key follows one piece through every edit.
export type Item = Placement & { key: number; angle: number; lock?: boolean };
export type Marker = {
  marker_id: number;
  spreads: number[];
  ratio: Ratio;
  items: Item[];
};

/** What to fix first: an incomplete kit, then the marker on the screen. */
export const ranked = (errors: string[], marker?: number) => {
  const here = `Sơ đồ ${marker}:`;
  const rank = (e: string) =>
    (e.includes("thiếu") ? 0 : 2) + (e.startsWith(here) ? 0 : 1);
  return [...errors].sort((a, b) => rank(a) - rank(b));
};

/** The mark on every value the user did not type. */
export const AUTO = "Phần mềm đề xuất";
export const states: Record<Status, string> = {
  queued: "Đang chờ",
  running: "Đang tính",
  done: "Hoàn tất",
  stopped: "Đã dừng",
  failed: "Lỗi",
};
// The colours the exam slides give to the usual sizes, and the text on them.
const fixed: Record<Size, [string, string]> = {
  S: ["#a8d3f5", "#0b2340"],
  M: ["#f5ae45", "#2b1a02"],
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
export const fmt = (n: number, places = 0) =>
  n.toLocaleString("vi-VN", {
    minimumFractionDigits: places,
    maximumFractionDigits: places,
  });
export const total = (r: Ratio) =>
  Object.values(r).reduce<number>((sum, n) => sum + (n ?? 0), 0);
export const ratioText = (r: Ratio) =>
  sizesOf(r)
    .map((s) => s + "×" + r[s])
    .join("  ");
export const bare = (name: string) => name.replace(/\.json$/i, "");
export const date = (n: number) =>
  new Date(n * 1000).toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
export const errorText = (e: unknown) =>
  e instanceof DOMException && e.name === "TimeoutError"
    ? "Máy chủ chưa trả lời. Hãy thử lại."
    : e instanceof TypeError
      ? "Chưa kết nối được máy chủ. Kiểm tra mạng rồi thử lại."
      : e instanceof Error
        ? e.message
        : "Lỗi kết nối máy chủ.";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
/** No answer, or that of a server that is away. Unlike an answer that says no. */
export const away = (e: unknown) =>
  e instanceof TypeError ||
  (e instanceof DOMException && e.name === "TimeoutError") ||
  (e instanceof ApiError &&
    (e.status >= 500 || [402, 403, 404, 429].includes(e.status)));
/** A whole plan is packed before it is sent: the way up is the slow one. */
async function pack(text: string): Promise<[BodyInit, Record<string, string>]> {
  if (text.length < 20_000 || !("CompressionStream" in window))
    return [text, {}];
  const packed = new Blob([text])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  const body = await new Response(packed).blob();
  return [body, { "Content-Encoding": "gzip" }];
}
async function send(
  path: string,
  body?: unknown,
  method?: string,
  headers?: Record<string, string>,
) {
  const [packed, more] = body ? await pack(JSON.stringify(body)) : [];
  const r = await fetch("/api/" + path, {
    method: method ?? (body ? "POST" : "GET"),
    body: packed,
    headers: { "Content-Type": "application/json", ...more, ...headers },
    signal: AbortSignal.timeout(45000),
  });
  if (!r.headers.get("content-type")?.includes("application/json"))
    throw new ApiError(r.status, "Máy chủ đang bận. Vui lòng thử lại.");
  if (!r.ok) {
    const detail = (await r.json()).detail;
    throw new ApiError(
      r.status,
      typeof detail === "string" ? detail : "Dữ liệu chưa hợp lệ.",
    );
  }
  return r;
}
export const api = async <T>(
  path: string,
  body?: unknown,
  method?: string,
  headers?: Record<string, string>,
) => (await (await send(path, body, method, headers)).json()) as T;
export const apiText = async (path: string, body: unknown) =>
  (await send(path, body)).text();

export function download(
  name: string,
  data: string,
  type = "application/json",
) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

// Millimetres, with the Y axis pointing up as in the exam.
// Only the outer group flips the display axis.
export function vectorFile(W: number, length: number, items: Item[]) {
  const parts = items.map(
    (p) =>
      `<polygon points="${p.vertices.join(" ")}" fill="${tint(p.size)[0]}" ` +
      `data-piece="${p.piece_id.replace(/["&<>]/g, "")}" data-size="${p.size}" data-set="${p.set_id}"/>`,
  );
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${length}mm" height="${W}mm" ` +
    `viewBox="0 0 ${length} ${W}"><title>SeamNest · ShipCODE</title>` +
    `<g transform="translate(0 ${W}) scale(1 -1)" stroke="#12203a">${parts.join("")}</g></svg>`
  );
}
export const area = (v: XY[]) =>
  Math.abs(
    v.reduce((sum, [x, y], i) => {
      const [a, b] = v[(i + 1) % v.length];
      return sum + x * b - y * a;
    }, 0),
  ) / 2;

const angleOf = (piece: Piece | undefined, v: XY[]) => {
  if (!piece) return 0;
  const [a, b] = piece.vertices;
  const sign = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) ? 0 : 1;
  const same = (b[sign] - a[sign]) * (v[1][sign] - v[0][sign]);
  return same >= 0 ? 0 : 180;
};
let keys = 0;
export function toItems(
  data: Input,
  placements: Omit<Placement, "marker_id">[],
  marker_id: number,
): Item[] {
  const map = new Map(data.pieces.map((p) => [p.id + "|" + p.size, p]));
  return placements.map((p) => ({
    ...p,
    marker_id,
    key: ++keys,
    angle: angleOf(map.get(p.piece_id + "|" + p.size), p.vertices),
  }));
}
const countSets = (items: { set_id: number; size: Size }[]) => {
  const out: Ratio = {};
  for (const size of new Map(items.map((p) => [p.set_id, p.size])).values())
    out[size] = (out[size] ?? 0) + 1;
  return out;
};
export function toMarkers(data: Input, result: Result): Marker[] {
  return result.markers.map((m) => {
    const items = toItems(
      data,
      result.placements.filter((p) => p.marker_id === m.marker_id),
      m.marker_id,
    );
    return { ...m, ratio: countSets(items), items };
  });
}
/** Only the fields of the exam. Keys, angles and locks stay in the browser. */
export const toResult = (markers: Marker[]): Result => ({
  markers: markers.map(({ marker_id, spreads }) => ({ marker_id, spreads })),
  placements: markers.flatMap((m) =>
    m.items.map(({ marker_id, set_id, size, piece_id, vertices }) => ({
      marker_id,
      set_id,
      size,
      piece_id,
      vertices,
    })),
  ),
});
/** The result file as core/jobs.export writes it, for a layout that has been checked while
 * the server is away. */
export function resultText({ markers, placements }: Result) {
  const mm = (n: number) => (Math.abs(n) < 5e-7 ? 0 : n).toFixed(6);
  const rows = placements.map(({ vertices, ...p }) => {
    const path = vertices.map(([x, y]) => `[${mm(x)}, ${mm(y)}]`).join(", ");
    return `${JSON.stringify(p).slice(0, -1)}, "vertices": [${path}]}`;
  });
  return `{"markers": ${JSON.stringify(markers)},\n "placements": [\n  ${rows.join(",\n  ")}\n]}\n`;
}
export const toPlaced = (items: Item[]) =>
  items.map(({ set_id, size, piece_id, vertices }) => ({
    set_id,
    size,
    piece_id,
    vertices,
  }));
/** Kits are numbered from the smallest size on. Keep locked kits on their size. */
export function renumber(items: Item[], from: Ratio, to: Ratio) {
  const start = (r: Ratio, size: Size) =>
    Object.keys(r)
      .filter((s) => bySize(s, size) < 0)
      .reduce((sum, s) => sum + (r[s] ?? 0), 1);
  return items.flatMap((p) => {
    const nth = p.set_id - start(from, p.size);
    if (nth < 0 || nth >= (to[p.size] ?? 0)) return [];
    return [{ ...p, set_id: start(to, p.size) + nth }];
  });
}
/** Mark the pieces of a new layout that were locked in the old one. */
export function keepLocks(items: Item[], old: Item[]) {
  const locks = old.filter((p) => p.lock);
  return items.map((p) =>
    locks.some(
      (q) =>
        q.set_id === p.set_id &&
        q.piece_id === p.piece_id &&
        Math.hypot(
          q.vertices[0][0] - p.vertices[0][0],
          q.vertices[0][1] - p.vertices[0][1],
        ) < 0.05,
    )
      ? { ...p, lock: true }
      : p,
  );
}
/** The lowest limit that needs no more spreads than `most`, as core/plan.py proposes it. */
export const level = (layers: number[], most: number) => {
  const spreads = (k: number) =>
    layers.reduce((sum, n) => sum + Math.ceil(n / k), 0);
  let k = 1;
  while (k < most && spreads(k) > spreads(most)) k++;
  return k;
};
export const split = (layers: number, most: number) => {
  const full = Array<number>(Math.floor(layers / most)).fill(most);
  return layers % most ? [...full, layers % most] : full;
};

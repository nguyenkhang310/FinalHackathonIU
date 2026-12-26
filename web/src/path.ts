// The way of the knife over a flat marker. The order comes from core/cutting_path.py.
// Every length here is measured again on the outlines of the marker, never typed in.
import { useEffect, useState } from "react";
import {
  api,
  errorText,
  toPlaced,
  type Head,
  type Input,
  type Item,
  type Marker,
  type Method,
  type Route,
  type Settings,
  type Way,
  type XY,
} from "./domain";

export const methods: [Method, string, string][] = [
  ["file", "Thứ tự trong tệp", "Cắt lần lượt như thứ tự mảnh trong kết quả"],
  ["serpentine", "Zíc zắc", "Từng cột 700 mm, lên một cột rồi xuống cột kế"],
  ["nearest", "Mảnh gần nhất", "Cắt xong thì sang mảnh gần nhất chưa cắt"],
  [
    "two_opt",
    "Mảnh gần nhất + 2-opt",
    "Đảo đoạn và dời mảnh đến khi đường chạy rỗng không ngắn thêm",
  ],
];
export const nameOf = (m: Method) => methods.find(([id]) => id === m)![1];

/** How fast the head works. The user types it, no machine was measured. */
export type Pace = { cut: number; idle: number; lift: number };
export const paces: Pace = { cut: 300, idle: 800, lift: 1 };

export type Leg = {
  piece: number;
  /** The move without cutting that leads to the piece, and its metres. */
  from: XY;
  to: XY;
  idle: number;
  /** The closed outline from the entry corner on, and its metres. */
  loop: XY[];
  cut: number;
};
export type Trip = { legs: Leg[]; home: Leg | null; cut: number; idle: number };
const far = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function tripOf(items: Item[], route: Route, head: Head): Trip {
  let last = head.start,
    cut = 0,
    idle = 0;
  const legs = route.order.map((piece, n): Leg => {
    const v = items[piece].vertices,
      k = route.entry[n],
      loop = [...v.slice(k), ...v.slice(0, k), v[k]];
    let long = 0;
    for (let i = 1; i < loop.length; i++) long += far(loop[i - 1], loop[i]);
    const leg = {
      ...{ piece, loop, from: last, to: v[k] },
      idle: far(last, v[k]) / 1000,
      cut: long / 1000,
    };
    last = v[k];
    cut += leg.cut;
    idle += leg.idle;
    return leg;
  });
  const { start } = head,
    way = far(last, start) / 1000;
  const home = head.back
    ? { piece: -1, from: last, to: start, idle: way, loop: [], cut: 0 }
    : null;
  return { legs, home, cut, idle: idle + (home ? way : 0) };
}

/** Seconds for one leg: the move, putting the knife down and up again, the cut. */
const spent = (leg: Leg, p: Pace) => ({
  move: (leg.idle * 1000) / p.idle,
  lift: leg.piece < 0 ? 0 : p.lift,
  cut: (leg.cut * 1000) / p.cut,
});
export const seconds = (trip: Pick<Trip, "legs" | "cut" | "idle">, p: Pace) =>
  (trip.idle * 1000) / p.idle +
  (trip.cut * 1000) / p.cut +
  trip.legs.length * p.lift;

export type Moment = {
  /** Legs that are finished, and the share of the one that is under way. */
  leg: number;
  moved: number;
  sawn: number;
  head: XY;
  cutting: boolean;
  /** Metres so far. */
  cut: number;
  idle: number;
};
/** Where the head is after `t` seconds. */
export function momentOf(trip: Trip, p: Pace, t: number): Moment {
  const all = trip.home ? [...trip.legs, trip.home] : trip.legs;
  let left = t,
    cut = 0,
    idle = 0;
  for (let i = 0; i < all.length; i++) {
    const leg = all[i],
      { move, lift, cut: work } = spent(leg, p);
    if (left < move + lift + work) {
      const f = move ? Math.min(1, left / move) : 1,
        w = work ? Math.max(0, Math.min(1, (left - move - lift) / work)) : 0;
      return {
        ...{ leg: i, moved: f, sawn: w, cutting: left >= move + lift },
        head: w > 0 ? along(leg, w) : mix(leg.from, leg.to, f),
        cut: cut + w * leg.cut,
        idle: idle + f * leg.idle,
      };
    }
    left -= move + lift + work;
    cut += leg.cut;
    idle += leg.idle;
  }
  const end = all[all.length - 1];
  return {
    ...{ leg: all.length, moved: 0, sawn: 0, cutting: false },
    head: end?.to ?? [0, 0],
    ...{ cut, idle },
  };
}
const mix = (a: XY, b: XY, f: number): XY => [
  a[0] + (b[0] - a[0]) * f,
  a[1] + (b[1] - a[1]) * f,
];
function along({ loop, cut }: Leg, f: number): XY {
  let left = f * cut * 1000;
  for (let i = 1; i < loop.length; i++) {
    const l = far(loop[i - 1], loop[i]);
    if (left <= l) return mix(loop[i - 1], loop[i], l ? left / l : 0);
    left -= l;
  }
  return loop[loop.length - 1];
}
export const clock = (s: number) => {
  const n = Math.round(s),
    two = (k: number) => String(k).padStart(2, "0");
  return n < 3600
    ? `${Math.floor(n / 60)}:${two(n % 60)}`
    : `${Math.floor(n / 3600)}:${two(Math.floor(n / 60) % 60)}:${two(n % 60)}`;
};

// --- Asking the server ---------------------------------------------------------

/** A plan whose ways are wanted: the one on the screen, or the one of a ticket. */
export type Work = { data: Input; settings: Settings; markers: Marker[] };
// A marker keeps its ways until one of its pieces moves.
const known = new WeakMap<Item[], Map<string, Way>>();
const keyOf = (h: Head) => h.start.join() + (h.back ? " back" : "");

/** One marker after the other, the one on the screen first. A marker that is edited
 * is asked again only when the pieces have been still for a moment. */
export function useWays(work: Work | null, at: number, head: Head) {
  const [, redraw] = useState(0),
    [error, setError] = useState<{ items: Item[]; text: string } | null>(null);
  const key = keyOf(head);
  const markers = work?.markers ?? [];
  const ways = markers.map((m) => known.get(m.items)?.get(key) ?? null);
  const todo = [at, ...markers.keys()].find((i) => i in ways && !ways[i]);
  const next = todo === undefined ? undefined : markers[todo];
  const failed = !!next && error?.items === next.items;
  const items = next?.items;
  useEffect(() => {
    if (!work || !next || failed) return;
    let gone = false;
    const timer = setTimeout(async () => {
      try {
        const out = await api<{ markers: Way[] }>("path", {
          data: work.data,
          settings: work.settings,
          whole: false,
          head,
          result: {
            // One layer is enough here. Spreads are counted by sumOf().
            markers: [{ marker_id: next.marker_id, spreads: [1] }],
            placements: toPlaced(next.items).map((p) => ({
              marker_id: next.marker_id,
              ...p,
            })),
          },
        });
        const mine = known.get(next.items) ?? new Map<string, Way>();
        known.set(next.items, mine.set(key, out.markers[0]));
        if (!gone) {
          setError(null);
          redraw((n) => n + 1);
        }
      } catch (e) {
        if (!gone) setError({ items: next.items, text: errorText(e) });
      }
    }, 350);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [items, key, failed]);
  return {
    ways,
    busy: !!next && !failed,
    done: ways.filter(Boolean).length,
    error: failed ? error!.text : "",
    retry: () => setError(null),
  };
}
export type Ways = ReturnType<typeof useWays>;

/** What the 3D view needs of a way. The same object as long as the way is the same. */
const slims = new WeakMap<
  Way,
  Head & { before: Way["routes"][Method]; after: Way["routes"][Method] }
>();
export function routesOf(markers: Marker[], ways: (Way | null)[]) {
  return Object.fromEntries(
    markers.flatMap((m, i) => {
      const w = ways[i];
      if (!w) return [];
      let s = slims.get(w);
      if (!s) {
        const { start, back, routes } = w;
        s = { start, back, before: routes.serpentine, after: routes[w.best] };
        slims.set(w, s);
      }
      return [[String(m.marker_id), s]];
    }),
  );
}

/** The whole plan. The knife goes through a spread once, however many layers it has. */
export function sumOf(markers: Marker[], ways: (Way | null)[], pace: Pace) {
  const sum = { cut: 0, before: 0, after: 0, spreads: 0, pieces: 0 };
  markers.forEach((m, i) => {
    const w = ways[i],
      n = m.spreads.length;
    if (!w) return;
    sum.cut += n * w.routes.serpentine.cut;
    sum.before += n * w.routes.serpentine.idle;
    sum.after += n * w.routes[w.best].idle;
    sum.spreads += n;
    sum.pieces += n * w.pieces;
  });
  const time = (idle: number) =>
    (sum.cut * 1000) / pace.cut +
    (idle * 1000) / pace.idle +
    sum.pieces * pace.lift;
  return {
    ...{ ...sum, pace },
    saved: sum.before ? (100 * (sum.before - sum.after)) / sum.before : 0,
    slow: time(sum.before),
    quick: time(sum.after),
  };
}

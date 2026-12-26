// One stage serves every visit to the 3D view. It is made ready while nobody
// waits for it, so opening the view only has to show it.
import type { Head, Piece, Ratio, Route } from "../domain";
import type { Swatch } from "./fabric";
import { fetchHall } from "./hall";
import type { Put, Steer } from "./parts";
import { central, Stage, type Play } from "./stage";

export type Film = {
  W: number;
  order: Ratio;
  pieces: Piece[];
  markers: {
    marker_id: number;
    spreads: number[];
    ratio: Ratio;
    items: Put[];
  }[];
  /** The ways of the knife that are known, by number of the marker. */
  routes?: Record<
    string,
    Head & { before?: Tour; after: Tour } // without `before` a plain zigzag
  >;
};
type Tour = Pick<Route, "order" | "entry">;
/** Colours of the moves without cutting. The shortest way is red and beats. */
export const trails = { before: "#e8590c", after: "#ff1020" };
export const calm = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;
export const kitsOf = (items: Put[]) =>
  new Map(items.map((p) => [p.set_id, p.size]));

export function playOf(
  film: Film,
  at: number,
  layers: number,
  old = false,
): Play {
  const gives: Ratio = {};
  for (const m of film.markers)
    for (const [size, n] of Object.entries(m.ratio)) {
      const s = size as keyof Ratio;
      gives[s] = (gives[s] ?? 0) + n! * m.spreads.reduce((a, b) => a + b, 0);
    }
  const { W, order, pieces } = film;
  const { marker_id, items } = film.markers[at];
  const way = film.routes?.[marker_id],
    tour = old ? way?.before : way?.after;
  return {
    ...{ W, order, pieces, items, layers, gives },
    steer: way && tour ? steerOf(way, tour) : null,
    idle: way && trails[old ? "before" : "after"],
    beats: !!way && !old,
  };
}

// The stage tells by identity whether the way is still the same.
const steers = new WeakMap<Tour, Steer>();
function steerOf({ start, back }: Head, tour: Tour) {
  let s = steers.get(tour);
  if (!s) steers.set(tour, (s = { ...tour, start, back }));
  return s;
}

let kept: Stage | null = null;
export async function borrow(dark: boolean): Promise<Stage> {
  const files = await fetchHall();
  if (kept && (kept.dark !== dark || kept.lost)) {
    kept.dispose();
    kept = null;
  }
  return (kept ??= new Stage(dark, calm(), files));
}

const idle = () =>
  new Promise<void>((done) =>
    "requestIdleCallback" in window
      ? requestIdleCallback(() => done(), { timeout: 1500 })
      : setTimeout(done, 60),
  );
let turn = 0;
/** Gets the stage ready for this plan. Stops as soon as somebody opens it. */
export async function prepare(
  film: Film,
  dark: boolean,
  at: number,
  cloth: Swatch,
) {
  const mine = ++turn;
  try {
    await fetchHall();
    await idle();
    if (mine !== turn || kept?.awake) return;
    const s = await borrow(dark),
      free = () => mine === turn && kept === s && !s.awake && !s.lost;
    await idle();
    if (!free()) return;
    const marker = film.markers[at] ?? film.markers[0];
    // About the size it will have, so that nothing is made twice.
    const wide = window.innerWidth > 900 ? 250 : 0;
    s.resize(window.innerWidth - wide, window.innerHeight - 84);
    s.load(
      playOf(film, film.markers.indexOf(marker), marker.spreads[0]),
      cloth,
      central(marker.items),
    );
    do {
      await idle();
      if (!free()) return;
    } while (!s.sew(10));
    s.rehearse();
  } catch {
    // The view itself tells what is wrong when it is opened.
  }
}

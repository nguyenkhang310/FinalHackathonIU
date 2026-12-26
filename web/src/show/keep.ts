// One stage serves every visit to the 3D view. It is made ready while nobody
// waits for it, so opening the view only has to show it.
import type { Piece, Ratio } from "../domain";
import type { Swatch } from "./fabric";
import { fetchHall } from "./hall";
import type { Put } from "./parts";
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
};
export const calm = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;
export const kitsOf = (items: Put[]) =>
  new Map(items.map((p) => [p.set_id, p.size]));

export function playOf(film: Film, at: number, layers: number): Play {
  const gives: Ratio = {};
  for (const m of film.markers)
    for (const [size, n] of Object.entries(m.ratio)) {
      const s = size as keyof Ratio;
      gives[s] = (gives[s] ?? 0) + n! * m.spreads.reduce((a, b) => a + b, 0);
    }
  const { W, order, pieces } = film;
  return { W, order, pieces, items: film.markers[at].items, layers, gives };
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

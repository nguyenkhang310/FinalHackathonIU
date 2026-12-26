import { useEffect, useState } from "react";
import {
  api,
  errorText,
  type Item,
  type Settings,
  type Source,
  type XY,
} from "./domain";
import { shift } from "./geometry";
import type { Desk } from "./useDesk";

/** Moving a piece by hand, on the overview and on the editing page alike.
 * The server decides where the piece may lie. */
export function useDrop({
  desk,
  source,
  settings,
  auto,
  seconds,
  notify,
}: {
  desk: Desk;
  source: Source;
  settings: Settings;
  /** Nest the rest again after every drop. */
  auto: boolean;
  seconds: number;
  notify: (s: string) => void;
}) {
  const [moving, setMoving] = useState(false),
    [replay, ask] = useState<number | null>(null);
  const { doc } = desk;
  const update = (at: number, next: (list: Item[]) => Item[]) =>
    desk.edit((list) =>
      list.map((m, i) => (i === at ? { ...m, items: next(m.items) } : m)),
    );
  const place = (at: number, key: number, vertices: XY[], lock = false) =>
    update(at, (list) =>
      list.map((p) =>
        p.key === key ? { ...p, vertices, ...(lock ? { lock } : {}) } : p,
      ),
    );
  const again = (at: number) => {
    if (doc)
      void desk.launch(Math.min(seconds, 20), { doc: doc.id, markers: [at] });
  };
  // Nest the rest around the piece that was just dropped.
  useEffect(() => {
    if (replay === null) return;
    ask(null);
    again(replay);
  }, [replay]);
  /** The nearest free place, or as far left as the piece can slide. */
  const settle = async (
    items: Item[],
    key: number,
    vertices: XY[],
    slide = false,
  ) => {
    setMoving(true);
    try {
      const index = items.findIndex((p) => p.key === key);
      const list = items.map(({ set_id, size, piece_id, ...p }, i) => ({
        set_id,
        size,
        piece_id,
        vertices: i === index ? vertices : p.vertices,
      }));
      const { vertices: moved } = await api<{ vertices: XY[] | null }>(
        "nudge",
        { data: source.data, settings, items: list, index, slide },
      );
      if (!moved)
        notify("Không còn chỗ trống gần đó. Mảnh đang chồng lên mảnh khác.");
      return moved;
    } catch (e) {
      notify(errorText(e));
      return null;
    } finally {
      setMoving(false);
    }
  };
  async function drop(
    at: number,
    key: number,
    dx: number,
    dy: number,
    clear: boolean,
  ) {
    const items = doc?.markers[at]?.items ?? [],
      old = items.find((p) => p.key === key);
    if (!old) return;
    const target = shift(old.vertices, dx, dy);
    const moved = clear
      ? target
      : ((await settle(items, key, target)) ?? target);
    place(at, key, moved, auto);
    if (auto) ask(at);
  }
  return { moving, update, place, again, settle, drop };
}

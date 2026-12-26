// Flaws of the cloth. The pieces under them are cut once more from a small marker.
// With a ticket everything lives on the server, so the table and this page always show
// the same. Without one the list stays here, for the plan on the screen.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  ApiError,
  errorText,
  toMarkers,
  type Marker,
  type Piece,
  type Placement,
  type Ratio,
  type Settings,
  type Size,
  type Source,
  type XY,
} from "./domain";

export type Flaw = {
  id: number;
  /** Position of the piece in the plan. Null when its marker is not cut any more. */
  at: number | null;
  marker_id: number;
  set_id: number;
  piece_id: string;
  size: Size;
  turn: 0 | 180;
  spread: number | null;
  layers: number;
  x: number | null;
  y: number | null;
};
export type Recut = {
  id: number;
  flaws: number[];
  done: boolean;
  layers: number;
  /** Metres. `fabric` counts every layer. */
  length: number;
  fabric: number;
  efficiency: number;
  pieces: { piece_id: string; size: Size; count: number }[];
  items?: Omit<Placement, "marker_id">[];
};
type Spread = { id: number; marker_id: number; layers: number };
type Ticket = {
  name: string;
  stamp: number;
  version: number;
  W: number;
  order: Ratio;
  margin: Settings["margin"];
  mode: Settings["mode"];
  completed: number[];
  started: number[];
  spreads: Spread[];
  markers: { marker_id: number }[];
  flaws: Flaw[];
  recuts: Recut[];
  placements?: Placement[];
  patterns?: Piece[];
};
/** The plan that is marked, from the ticket or from the screen. */
export type Table = {
  W: number;
  margin: Settings["margin"];
  patterns: Piece[];
  markers: Marker[];
  spreads: Spread[];
  /** Spreads that were cut or lie on the table, the likely place of a flaw. */
  busy: number[];
};
/** Flaws that still wait for their small marker to be cut. */
export const openFlaws = (flaws: Flaw[], recuts: Recut[]) => {
  const over = new Set(recuts.filter((r) => r.done).flatMap((r) => r.flaws));
  return flaws.filter((f) => !over.has(f.id));
};
/** The small marker still answers the list of flaws. */
export const current = (r: Recut, open: Flaw[]) =>
  r.done || r.flaws.join() === open.map((f) => f.id).join();

const none: { flaws: Flaw[]; recuts: Recut[] } = { flaws: [], recuts: [] };

export function useFlaws(
  token: string,
  source: Source | undefined,
  settings: Settings,
  markers: Marker[] | undefined,
  shown: boolean,
  gone: () => void,
) {
  const [ticket, setTicket] = useState<Ticket | null>(null),
    [mine, setMine] = useState(none),
    [busy, setBusy] = useState(""),
    [error, setError] = useState("");
  const auth = useMemo(() => ({ Authorization: "Bearer " + token }), [token]);
  const held = useRef<Ticket | null>(null);
  held.current = ticket;

  // The answers without drawings keep the drawings that are here already.
  const take = useCallback((next: Ticket) => {
    setTicket((old) => {
      if (old && next.stamp < old.stamp) return old;
      const same = old?.version === next.version,
        drawn = new Map(old?.recuts.map((r) => [r.id, r.items]));
      return {
        ...next,
        placements: next.placements ?? (same ? old?.placements : undefined),
        patterns: next.patterns ?? (same ? old?.patterns : undefined),
        recuts: next.recuts.map((r) => ({
          ...r,
          items: r.items ?? drawn.get(r.id),
        })),
      };
    });
  }, []);
  const load = useCallback(
    async (whole: boolean) => {
      const next = await api<Ticket>(
        "ticket" + (whole ? "?plan=true" : ""),
        undefined,
        undefined,
        auth,
      );
      const old = held.current,
        redrawn = next.recuts.some(
          (r) =>
            old?.recuts.find((q) => q.id === r.id)?.flaws.join() !==
            r.flaws.join(),
        );
      if (!whole && (old?.version !== next.version || redrawn))
        return take(
          await api<Ticket>("ticket?plan=true", undefined, undefined, auth),
        );
      take(next);
    },
    [auth, take],
  );
  useEffect(() => {
    setTicket(null);
    setError("");
  }, [token]);
  useEffect(() => {
    if (!token || !shown) return;
    let over = false,
      timer = 0;
    const poll = async () => {
      try {
        await load(!held.current);
        if (!over) setError("");
      } catch (e) {
        if (over) return;
        if (e instanceof ApiError && [401, 410].includes(e.status)) {
          gone();
          return;
        }
        setError(errorText(e));
      }
      if (!over)
        timer = window.setTimeout(poll, document.hidden ? 15000 : 3000);
    };
    void poll();
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [token, shown, load, gone]);
  // Another plan on the screen starts with an empty list.
  const print = markers?.[0]?.items[0]?.key ?? 0;
  useEffect(() => setMine(none), [print]);

  const table = useMemo<Table | null>(() => {
    if (token) {
      if (!ticket?.placements) return null;
      const { W, margin, spreads, placements, patterns = [] } = ticket;
      return {
        ...{ W, margin, spreads, patterns },
        busy: [...ticket.started, ...ticket.completed],
        markers: toMarkers(
          { W, order: ticket.order, pieces: patterns },
          {
            markers: ticket.markers.map(({ marker_id }) => ({
              marker_id,
              spreads: spreads
                .filter((s) => s.marker_id === marker_id)
                .map((s) => s.layers),
            })),
            placements,
          },
        ),
      };
    }
    if (!source || !markers) return null;
    let id = 0;
    return {
      ...{ W: source.data.W, margin: settings.margin, markers, busy: [] },
      patterns: source.data.pieces,
      spreads: markers.flatMap(({ marker_id, spreads }) =>
        spreads.map((layers) => ({ id: ++id, marker_id, layers })),
      ),
    };
  }, [
    token,
    ticket?.placements,
    ticket?.spreads,
    ticket?.started.join(),
    ticket?.completed.join(),
    source,
    settings.margin,
    markers,
  ]);

  const { flaws, recuts } = token ? (ticket ?? none) : mine;
  const open = openFlaws(flaws, recuts);

  /** One thing at a time, and what went wrong with it. */
  const once = async (name: string, work: () => Promise<void>) => {
    if (busy) return false;
    setBusy(name);
    setError("");
    try {
      await work();
      return true;
    } catch (e) {
      setError(errorText(e));
      if (token && e instanceof ApiError && e.status === 409)
        await load(true).catch(() => {});
      return false;
    } finally {
      setBusy("");
    }
  };
  const call = async (path: string, body?: unknown, method?: string) =>
    take(await api<Ticket>("ticket" + path, body, method, auth));

  /** The piece at position `at` of the whole plan is spoilt in some layers. */
  const add = (
    at: number,
    layers: number,
    spread: number | null = null,
    spot: XY | null = null,
  ) =>
    once("add", async () => {
      const [x, y] = spot ?? [null, null];
      if (token)
        return call("/flaws", {
          ...{ version: ticket!.version, at, layers, spread, x, y },
        });
      const piece = table!.markers.flatMap((m) => m.items)[at];
      setMine((old) => {
        const same = open.find((f) => f.at === at && f.spread === spread);
        const id = same?.id ?? 1 + Math.max(0, ...old.flaws.map((f) => f.id));
        const { marker_id, set_id, piece_id, size } = piece;
        const flaw: Flaw = {
          ...{ id, at, marker_id, set_id, piece_id, size, layers, spread },
          ...{ turn: piece.angle ? 180 : 0, x, y },
        };
        return {
          ...old,
          flaws: [...old.flaws.filter((f) => f.id !== id), flaw],
        };
      });
    });
  const drop = (id: number) =>
    once("drop", async () => {
      if (token) return call("/flaws/" + id, undefined, "DELETE");
      setMine((old) => ({
        ...old,
        flaws: old.flaws.filter((f) => f.id !== id),
      }));
    });
  const make = () =>
    once("make", async () => {
      if (token) return call("/recut", {});
      const made = await api<Omit<Recut, "id" | "flaws" | "done">>("recut", {
        data: source!.data,
        settings: {
          ...settings,
          angles: settings.mode === "free" ? settings.angles : {},
          limits: { max_layers: null, max_sets: null, max_length: null },
        },
        spoilt: open.map(({ piece_id, size, turn, layers }) => ({
          ...{ piece_id, size, turn, layers },
        })),
      });
      setMine((old) => {
        const done = old.recuts.filter((r) => r.done);
        const id = 1 + Math.max(0, ...done.map((r) => r.id));
        return {
          ...old,
          recuts: [
            ...done,
            { ...made, id, done: false, flaws: open.map((f) => f.id) },
          ],
        };
      });
    });
  const finish = (id: number, done: boolean) =>
    once("finish", async () => {
      if (token) return call("/recut/" + id, { done });
      setMine((old) => ({
        ...old,
        recuts: old.recuts.map((r) => (r.id === id ? { ...r, done } : r)),
      }));
    });
  return {
    ...{ table, open, recuts, busy, error, add, drop, make, finish },
    /** The list is on the ticket, where the table sees it too. */
    shared: !!token,
    version: ticket?.version ?? 0,
  };
}
export type Flaws = ReturnType<typeof useFlaws>;

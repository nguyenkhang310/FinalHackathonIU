import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  ApiError,
  errorText,
  keepLocks,
  modes,
  renumber,
  sizesOf,
  split,
  toItems,
  toPlaced,
  toMarkers,
  toResult,
  total,
  type Job,
  type Marker,
  type Metrics,
  type Mode,
  type Ratio,
  type Report,
  type Settings,
  type Source,
  type Suggested,
} from "./domain";

/** One layout on the desk: a plan, or a single marker, with its edits. */
export type Doc = {
  id: number;
  markers: Marker[];
  past: Marker[][];
  future: Marker[][];
  suggested: Suggested | null;
  minutes: number;
  /** The settings that produced it, to tell when they have changed since. */
  made: string;
  checked: { markers: Marker[]; settings: string } | null;
  report: Report | null;
};
type Target = {
  doc: number;
  markers: number[];
  /** Seconds for a whole new plan when the kits no longer fit on the table. */
  replan?: number;
};
let ids = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What the solver sees. Angles count in free rotation only. */
export const effective = (s: Settings, kind: "plan" | "marker"): Settings => ({
  ...s,
  angles: s.mode === "free" ? s.angles : {},
  limits:
    kind === "plan"
      ? s.limits
      : { max_layers: null, max_sets: null, max_length: s.limits.max_length },
});

/** Changing the layer limit alone does not make a layout out of date. */
const signature = (s: Settings, kind: "plan" | "marker", ratio: Ratio) =>
  JSON.stringify([
    { ...s, limits: { ...s.limits, max_layers: null } },
    kind === "marker" && sizesOf(ratio).map((k) => [k, ratio[k]]),
  ]);

/** The layer limit only splits spreads. It needs no new nesting. */
const resplit = (list: Doc[], most: number) =>
  list.map((d) => {
    const next = d.markers.map((m) => {
      const sum = m.spreads.reduce((a, b) => a + b, 0),
        spreads = split(sum, most);
      return spreads.join() === m.spreads.join() ? m : { ...m, spreads };
    });
    return next.every((m, i) => m === d.markers[i])
      ? d
      : {
          ...d,
          markers: next,
          suggested: d.suggested && { ...d.suggested, max_layers: most },
        };
  });
const bestOf = (docs: Doc[]) =>
  docs.reduce(
    (at, d, i) =>
      (d.report?.metrics?.efficiency ?? -1) >
      (docs[at].report?.metrics?.efficiency ?? -1) + 1e-9
        ? i
        : at,
    0,
  );
/** What one rotation mode reached, for the switch and the comparison. */
export type Reached = {
  efficiency: number;
  fabric: number;
  markers: number;
  minutes: number;
  /** Other settings have changed since. */
  old: boolean;
};
type Shelf = { docs: Doc[]; index: number; at: number; note: string };

export function useDesk(
  kind: "plan" | "marker",
  source: Source | undefined,
  settings: Settings,
  ratio: Ratio,
  layers: number,
  notify: (s: string) => void,
) {
  const [docs, setDocs] = useState<Doc[]>([]),
    [index, setIndex] = useState(0),
    [at, setAt] = useState(0),
    [job, setJob] = useState<Job | null>(null),
    [note, setNote] = useState(""),
    [error, setError] = useState(""),
    [stopping, setStopping] = useState(false);
  const turn = useRef(0);
  const rules = useMemo(() => effective(settings, kind), [settings, kind]);
  const key = JSON.stringify(rules),
    made = signature(rules, kind, ratio);
  const doc = docs[index] as Doc | undefined,
    busy = job?.status === "queued" || job?.status === "running";

  const change = useCallback(
    (id: number, next: Partial<Doc> | ((d: Doc) => Partial<Doc>)) =>
      setDocs((list) =>
        list.map((d) =>
          d.id === id
            ? { ...d, ...(typeof next === "function" ? next(d) : next) }
            : d,
        ),
      ),
    [],
  );
  const edit = useCallback(
    (id: number, next: (m: Marker[]) => Marker[]) =>
      change(id, (d) => ({
        markers: next(d.markers),
        past: [...d.past.slice(-99), d.markers],
        future: [],
      })),
    [change],
  );
  const step = (from: "past" | "future") => {
    if (!doc?.[from].length) return;
    const to = from === "past" ? "future" : "past";
    change(doc.id, (d) => ({
      markers: d[from][d[from].length - 1],
      [from]: d[from].slice(0, -1),
      [to]: [...d[to], d.markers],
    }));
  };

  // Every change of a layout or of a setting goes through core/check.py.
  const waiting =
    source &&
    [doc, ...docs].find(
      (d) =>
        d && (d.checked?.markers !== d.markers || d.checked.settings !== key),
    );
  useEffect(() => {
    if (!waiting || !source) return;
    let gone = false;
    const { id, markers } = waiting;
    const run = async () => {
      try {
        const report = await api<Report>("check", {
          data: source.data,
          settings: rules,
          result: toResult(markers),
          whole: kind === "plan",
          ratios: Object.fromEntries(
            markers.map((m) => [m.marker_id, m.ratio]),
          ),
        });
        if (!gone) change(id, { report, checked: { markers, settings: key } });
      } catch (e) {
        if (gone) return;
        notify(errorText(e));
        await sleep(3000);
        if (!gone)
          change(id, (d) => ({ checked: d.checked && { ...d.checked } }));
      }
    };
    void run();
    return () => {
      gone = true;
    };
  }, [waiting, source, key, rules, kind, change, notify]);

  const most = rules.limits.max_layers ?? layers;
  useEffect(() => {
    if (kind === "plan") setDocs((list) => resplit(list, most));
  }, [most, kind]);

  // Each rotation mode keeps its own result, so that a number on the screen always
  // belongs to the mode that is chosen.
  const shelf = useRef(new Map<Mode, Shelf>());
  const swap = (to: Mode) => {
    shelf.current.set(settings.mode, { docs, index, at, note });
    const kept = shelf.current.get(to);
    turn.current++;
    setDocs(
      kept ? (kind === "plan" ? resplit(kept.docs, most) : kept.docs) : [],
    );
    setIndex(kept?.index ?? 0);
    setAt(kept?.at ?? 0);
    setNote(kept?.note ?? "");
    setJob(null);
    setError("");
  };
  const reached = (mode: Mode): Reached | null => {
    const list =
      mode === settings.mode ? docs : (shelf.current.get(mode)?.docs ?? []);
    const d = list[bestOf(list)] as Doc | undefined,
      m = d?.report?.metrics;
    if (!d || !m) return null;
    return {
      efficiency: m.efficiency,
      fabric: m.fabric,
      markers: m.marker_count,
      minutes: d.minutes,
      old:
        d.made !==
        signature(effective({ ...settings, mode }, kind), kind, ratio),
    };
  };

  const finish = useCallback(
    (done: Job, input: Source, wish: Target | null, from: string) => {
      const out = done.result;
      if (!out) return;
      if (out.plans) {
        const list = out.plans.map((p): Doc => ({
          id: ++ids,
          markers: toMarkers(input.data, p.result),
          past: [],
          future: [],
          suggested: p.suggested,
          minutes: p.metrics.minutes,
          made: from,
          checked: null,
          report: null,
        }));
        setDocs(list);
        setIndex(0);
        setAt(0);
        setNote(out.note ?? "");
        return;
      }
      const [fresh] = toMarkers(input.data, out.result!),
        minutes = out.report!.metrics!.minutes;
      if (wish) {
        edit(wish.doc, (list) =>
          list.map((m, i) =>
            i === wish.markers[0]
              ? {
                  ...m,
                  ratio: fresh.ratio,
                  items: keepLocks(
                    fresh.items.map((p) => ({
                      ...p,
                      marker_id: m.marker_id,
                    })),
                    m.items,
                  ),
                }
              : m,
          ),
        );
        change(wish.doc, { minutes, made: from });
      } else {
        setDocs([
          {
            id: ++ids,
            markers: [fresh],
            past: [],
            future: [],
            suggested: null,
            minutes,
            made: from,
            checked: null,
            report: null,
          },
        ]);
        setIndex(0);
        setAt(0);
      }
    },
    [change, edit],
  );

  /** Follow a job until it ends. A newer job makes this one silent. */
  const follow = useCallback(
    async (id: string, input: Source, wish: Target | null, from: string) => {
      const mine = turn.current;
      let rev = 0,
        fails = 0;
      while (mine === turn.current) {
        try {
          const next = await api<Partial<Job>>(`jobs/${id}?rev=${rev}`);
          if (mine !== turn.current) return null;
          fails = 0;
          rev = next.rev ?? rev;
          setJob((j) => ({ ...(j ?? ({} as Job)), ...next }));
          if (next.status !== "queued" && next.status !== "running") {
            // The last short answer may leave out the result.
            const full =
              next.result !== undefined ? next : await api<Job>(`jobs/${id}`);
            if (mine !== turn.current) return null;
            const last = full as Job;
            setJob((j) => ({ ...(j ?? last), ...last }));
            setStopping(false);
            setError(last.error);
            finish(last, input, wish, from);
            return last;
          }
        } catch (e) {
          if (mine !== turn.current) return null;
          if (e instanceof ApiError && e.status === 404) {
            setJob((j) => j && { ...j, status: "stopped", live: null });
            setError(
              "Máy chủ vừa khởi động lại nên lượt tính đã mất. Hãy tính lại.",
            );
            setStopping(false);
            return null;
          }
          if (++fails === 3) setError(errorText(e) + " Đang thử kết nối lại…");
        }
        await sleep(fails ? 1500 : 350);
      }
      return null;
    },
    [finish],
  );

  const launch = useCallback(
    async (seconds: number, wish: Target | null = null) => {
      if (!source) return;
      const mine = ++turn.current;
      setError("");
      setStopping(false);
      const live = wish && docs.find((d) => d.id === wish.doc);
      const marker = live ? live.markers[wish!.markers[0]] : null;
      const kindNow = marker || kind === "marker" ? "marker" : "plan";
      const want = kind === "marker" ? ratio : (marker?.ratio ?? {});
      let locks: ReturnType<typeof toPlaced> = [],
        start = locks;
      if (marker) {
        const old = marker.items,
          now = kind === "marker" ? renumber(old, marker.ratio, want) : old;
        const kept = now.filter((p) => p.lock);
        if (kept.length < old.filter((p) => p.lock).length)
          notify("Bộ bị bớt có mảnh khóa. Mảnh đó được bỏ khóa.");
        locks = toPlaced(kept);
        // The solver goes on from what is on the screen.
        start = toPlaced(now);
      }
      setJob({
        id: "",
        kind: kindNow,
        name: source.name,
        status: "queued",
        created: Date.now() / 1000,
        elapsed: 0,
        seconds,
        ratio: want,
        rev: 0,
        steps: [],
        live: null,
        result: null,
        error: "",
      });
      try {
        const { id } = await api<{ id: string }>("jobs", {
          kind: kindNow,
          name: source.name,
          data: source.data,
          settings: rules,
          seconds,
          ...(kindNow === "marker" ? { ratio: want, locks, start } : {}),
        });
        if (mine !== turn.current) return;
        setJob((j) => j && { ...j, id });
        const last = await follow(id, source, wish, made);
        // Several markers wait for their turn when the cloth has changed.
        if (last?.status === "done" && wish && wish.markers.length > 1)
          setQueue({
            wish: { ...wish, markers: wish.markers.slice(1) },
            seconds,
          });
        if (last?.status === "failed" && wish?.replan) {
          notify("Số bộ cũ không còn vừa bàn cắt. Đang lập lại kế hoạch.");
          setQueue({ wish: null, seconds: wish.replan });
        }
      } catch (e) {
        if (mine !== turn.current) return;
        setJob((j) => j && { ...j, status: "failed" });
        setError(errorText(e));
      }
    },
    [source, docs, kind, ratio, rules, made, follow, notify],
  );
  const [queue, setQueue] = useState<{
    wish: Target | null;
    seconds: number;
  } | null>(null);
  useEffect(() => {
    if (!queue) return;
    setQueue(null);
    void launch(queue.seconds, queue.wish);
  }, [queue, launch]);

  const stop = useCallback(async () => {
    if (!job?.id) return;
    setStopping(true);
    setQueue(null);
    try {
      await api(`jobs/${job.id}/stop`, {});
    } catch (e) {
      notify(errorText(e));
      setStopping(false);
    }
  }, [job?.id, notify]);

  const clear = useCallback(() => {
    turn.current++;
    shelf.current.clear();
    setDocs([]);
    setJob(null);
    setNote("");
    setError("");
    setQueue(null);
    setIndex(0);
    setAt(0);
    setStopping(false);
  }, []);
  /** Show a job from the history, running or finished. */
  const open = useCallback(
    async (saved: Job, input: Source) => {
      clear();
      setJob({ ...saved, live: saved.live ?? null });
      const from = signature(
        effective(saved.settings!, saved.kind),
        saved.kind,
        saved.ratio ?? {},
      );
      if (saved.status === "queued" || saved.status === "running")
        await follow(saved.id, input, null, from);
      else {
        setError(saved.error);
        finish(saved, input, null, from);
      }
    },
    [clear, finish, follow],
  );

  const marker = doc?.markers[Math.min(at, doc.markers.length - 1)];
  // While a job runs, show the best layout found so far.
  const live = useMemo<Marker | null>(() => {
    if (!busy || !job?.live || !source) return null;
    return {
      marker_id: 1,
      spreads: [1],
      ratio: job.live.ratio,
      items: toItems(source.data, job.live.placements, 1),
    };
  }, [busy, job?.live, source]);
  // The most efficient plan. Hand edits can change which one it is.
  const best = bestOf(docs);
  const report = doc?.report ?? null;
  const metrics: Metrics | null = report?.metrics
    ? { ...report.metrics, minutes: doc!.minutes }
    : null;
  return {
    kind,
    docs,
    doc,
    index,
    best,
    setIndex: (i: number) => {
      setIndex(i);
      setAt(0);
    },
    at: Math.min(at, Math.max(0, (doc?.markers.length ?? 1) - 1)),
    setAt,
    marker,
    live,
    job,
    busy: !!busy,
    stopping,
    note,
    error,
    setError,
    report,
    metrics,
    /** True until the check of the current layout has come back. */
    checking: !!doc && waiting?.id === doc.id,
    /** Every layout of this mode has been checked. */
    settled: docs.every((d) => d.checked?.markers === d.markers),
    /** Take the result of another rotation mode. Call it before the mode changes. */
    swap,
    reached: Object.fromEntries(
      (Object.keys(modes) as Mode[]).map((m) => [m, reached(m)]),
    ) as Record<Mode, Reached | null>,
    /** Changes when a setting that needs a new nesting changes. */
    made,
    stale: !!doc && doc.made !== made,
    kits: marker ? total(marker.ratio) : 0,
    edit: (next: (m: Marker[]) => Marker[]) => doc && edit(doc.id, next),
    undo: () => step("past"),
    redo: () => step("future"),
    launch,
    stop,
    clear,
    open,
  };
}
export type Desk = ReturnType<typeof useDesk>;

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  ApiError,
  away,
  errorText,
  keepLocks,
  level,
  MODES,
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
  rules: Settings;
  /** What the solver said, until the layout is checked here. */
  told: Metrics | null;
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
/** A job as it looks before the server has answered. */
const asked = (
  kind: "plan" | "marker",
  name: string,
  seconds: number,
): Job => ({
  ...{ id: "", kind, name, seconds, status: "queued", rev: 0, elapsed: 0 },
  ...{ created: Date.now() / 1000, steps: [], ratio: null, group: null },
  ...{ live: null, result: null, error: "" },
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What the solver sees. Angles count in free rotation only. */
export const effective = (s: Settings, kind: "plan" | "marker"): Settings => ({
  ...s,
  // No gap and a gap of 0 are the same rules.
  margin: {
    ...{ bottom: s.margin.bottom, top: s.margin.top },
    ...(s.margin.gap ? { gap: s.margin.gap } : {}),
  },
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

type From = { made: string; rules: Settings };
const origin = (
  rules: Settings,
  kind: "plan" | "marker",
  ratio: Ratio,
): From => ({ rules, made: signature(rules, kind, ratio) });

/** The layer limit only splits spreads. It needs no new nesting. Without a limit it is
 * the lowest one that needs no more spreads than `usual`. */
const resplit = (list: Doc[], typed: number | null, usual: number) =>
  list.map((d) => {
    const sums = d.markers.map((m) => m.spreads.reduce((a, b) => a + b, 0)),
      most = typed ?? level(sums, usual);
    const next = d.markers.map((m, i) => {
      const spreads = split(sums[i], most);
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
const covered = (d: Doc | undefined, source: Source | undefined) => {
  if (!d?.told || !source) return null;
  const { W } = source.data,
    { top, bottom } = d.rules.margin;
  const share = ((d.told.efficiency / 100) * W) / (W - top - bottom);
  return share >= 0.2 && share <= 1 ? share : null;
};
/** What the server said of a layout that nobody has touched since. It went through the
 * same check before it was sent, so it holds while the server is away. */
const vouched = (d: Doc, key: string): Report | null =>
  d.told &&
  !d.past.length &&
  JSON.stringify(d.rules) === key &&
  d.told.markers.length === d.markers.length
    ? {
        errors: [],
        metrics: d.told,
        markers: d.told.markers.map((m) => ({
          ...{ marker_id: m.marker_id, ratio: m.ratio, length: m.length },
          ...{ efficiency: m.efficiency, bad: [], missing: [], errors: [] },
        })),
      }
    : null;
const metricsOf = (d: Doc | undefined) =>
  d ? (d.checked ? (d.report?.metrics ?? null) : d.told) : null;
const bestOf = (docs: Doc[]) =>
  docs.reduce(
    (at, d, i) =>
      (metricsOf(d)?.efficiency ?? -1) >
      (metricsOf(docs[at])?.efficiency ?? -1) + 1e-9
        ? i
        : at,
    0,
  );
/** A plan that keeps a strict rotation rule keeps every freer one too. So when a freer
 * mode came out with more cloth on the same settings, it takes the better plan over. */
function shared(all: Record<Mode, Shelf>) {
  let out = all;
  const plain = (r: Settings) => JSON.stringify({ ...r, mode: "" });
  MODES.slice(1).forEach((m, i) => {
    const { docs } = out[m],
      from = out[MODES[i]].docs;
    const mine = docs[bestOf(docs)] as Doc | undefined,
      other = from[bestOf(from)] as Doc | undefined;
    if (!mine?.suggested || !other?.suggested || other.past.length) return;
    if (docs.some((d) => d.past.length)) return;
    if (Object.keys(mine.rules.angles).length) return;
    if (plain(mine.rules) !== plain(other.rules)) return;
    const [a, b] = [metricsOf(mine), metricsOf(other)];
    if (!a || !b || b.efficiency <= a.efficiency + 1e-6) return;
    const copy: Doc = {
      ...other,
      ...origin(mine.rules, "plan", {}),
      id: ++ids,
    };
    copy.minutes = mine.minutes;
    copy.checked = copy.report = null;
    const list = [copy, ...docs].slice(0, Math.max(3, docs.length));
    out = { ...out, [m]: { ...out[m], docs: list, index: 0, at: 0 } };
  });
  return out;
}
/** What one rotation mode reached with its best plan, for the comparison. */
export type Reached = {
  metrics: Metrics;
  /** Other settings have changed since. */
  old: boolean;
};
/** Each rotation mode keeps its own results and its own job, so that a number on the
 * screen always belongs to the mode that is chosen. */
type Shelf = {
  docs: Doc[];
  index: number;
  at: number;
  note: string;
  job: Job | null;
  error: string;
};
export type Kept = Record<Mode, Shelf>;
const bare: Shelf = {
  ...{ docs: [], index: 0, at: 0, note: "", job: null, error: "" },
};
const each = <T>(make: (m: Mode) => T) =>
  Object.fromEntries(MODES.map((m) => [m, make(m)])) as Record<Mode, T>;
const active = (job: Job | null) =>
  job?.status === "queued" || job?.status === "running";

export function useDesk(
  kind: "plan" | "marker",
  source: Source | undefined,
  settings: Settings,
  ratio: Ratio,
  layers: number,
  notify: (s: string) => void,
) {
  const { mode } = settings;
  const [shelves, setShelves] = useState(() => each(() => bare)),
    [stopping, setStopping] = useState(false);
  /** Change what one mode holds, the chosen one unless another is named. */
  const put = useCallback(
    (
      next: Partial<Shelf> | ((old: Shelf) => Partial<Shelf>),
      to: Mode = mode,
    ) =>
      setShelves((all) => ({
        ...all,
        [to]: {
          ...all[to],
          ...(typeof next === "function" ? next(all[to]) : next),
        },
      })),
    [mode],
  );
  const { docs, index, at, job, note, error } = shelves[mode];
  const turn = useRef(each(() => 0));
  const rules = useMemo(() => effective(settings, kind), [settings, kind]);
  const key = JSON.stringify(rules),
    { made } = origin(rules, kind, ratio);
  // The layer limit only splits spreads, in all modes at once.
  const most = rules.limits.max_layers;
  useEffect(() => {
    if (kind === "plan")
      setShelves((all) =>
        each((m) => ({ ...all[m], docs: resplit(all[m].docs, most, layers) })),
      );
  }, [most, layers, kind]);
  const doc = docs[index] as Doc | undefined,
    busy = active(job),
    working = MODES.filter((m) => active(shelves[m].job));

  const change = useCallback(
    (id: number, next: Partial<Doc> | ((d: Doc) => Partial<Doc>)) =>
      setShelves((all) =>
        each((m) =>
          all[m].docs.some((d) => d.id === id)
            ? {
                ...all[m],
                docs: all[m].docs.map((d) =>
                  d.id === id
                    ? { ...d, ...(typeof next === "function" ? next(d) : next) }
                    : d,
                ),
              }
            : all[m],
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
    const { id, markers } = waiting,
      known = vouched(waiting, key);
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
        if (known && away(e))
          return change(id, {
            report: known,
            checked: { markers, settings: key },
          });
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

  const reached = (m: Mode): Reached | null => {
    const list = m === mode ? docs : shelves[m].docs;
    const d = list[bestOf(list)] as Doc | undefined,
      numbers = metricsOf(d);
    if (!d || !numbers) return null;
    const now = effective({ ...settings, mode: m }, kind);
    return {
      metrics: { ...numbers, minutes: d.minutes },
      old: d.made !== signature(now, kind, ratio),
    };
  };

  const finish = useCallback(
    (done: Job, input: Source, wish: Target | null, from: From, to: Mode) => {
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
          ...from,
          told: p.metrics,
          checked: null,
          report: null,
        }));
        const best = (docs: Doc[]) =>
          Math.max(0, ...docs.map((d) => metricsOf(d)?.efficiency ?? 0));
        put(
          ({ docs }) =>
            // A run that was stopped early does not take a better plan away.
            done.status === "stopped" &&
            docs.some((d) => d.made === from.made) &&
            best(docs) >= best(list)
              ? {}
              : { docs: list, index: 0, at: 0, note: out.note ?? "" },
          to,
        );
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
        change(wish.doc, { minutes, ...from });
      } else {
        const only: Doc = {
          ...{ id: ++ids, markers: [fresh], past: [], future: [] },
          ...{ suggested: null, minutes, ...from },
          ...{ told: out.report!.metrics, checked: null, report: null },
        };
        put({ docs: [only], index: 0, at: 0 }, to);
      }
    },
    [change, edit, put],
  );

  const quit = useRef(false);
  /** Follow a job until it ends. A newer job of the same mode makes this one silent. */
  const follow = useCallback(
    async (
      id: string,
      input: Source,
      wish: Target | null,
      from: From,
      to: Mode,
    ) => {
      const mine = turn.current[to];
      let rev = 0,
        fails = 0;
      // The best whole plans so far. The machines may go away at any moment, when their
      // credit is used up for one, and these are the result then.
      let spare: Job["result"] = null,
        have = 0,
        asking = false,
        heard = 0,
        since = 0,
        spent = 0,
        long = 0;
      const keep = async (aside: number) => {
        if (asking || aside <= have) return;
        asking = true;
        try {
          spare = await api<Job["result"]>(`jobs/${id}/kept`);
          have = aside;
        } catch {
          // The next better plan is asked for again.
        }
        asking = false;
      };
      while (mine === turn.current[to]) {
        try {
          const next = await api<Partial<Job>>(`jobs/${id}?rev=${rev}`);
          if (mine !== turn.current[to]) return null;
          fails = 0;
          heard = Date.now();
          spent = next.elapsed ?? spent;
          long = next.seconds ?? long;
          if (next.status === "running") void keep(next.aside ?? have);
          if (quit.current) void api(`jobs/${id}/stop`, {}).catch(() => {});
          rev = next.rev ?? rev;
          put(({ job }) => ({ job: { ...(job ?? ({} as Job)), ...next } }), to);
          if (next.status !== "queued" && next.status !== "running") {
            // The last short answer may leave out the result.
            const full =
              next.result !== undefined ? next : await api<Job>(`jobs/${id}`);
            if (mine !== turn.current[to]) return null;
            const last = full as Job;
            put(
              ({ job }) => ({ job: { ...job, ...last }, error: last.error }),
              to,
            );
            finish(last, input, wish, from, to);
            return last;
          }
        } catch (e) {
          if (mine !== turn.current[to]) return null;
          if (!fails) since = Date.now();
          const said = e instanceof ApiError,
            down = (Date.now() - since) / 1000,
            lost = said && e.status === 404 && down > 6;
          // The network of this computer may be the one that is down. Then the job still
          // runs, and its own end is worth waiting for.
          const ended = (Date.now() - heard) / 1000 > long - spent + 30,
            over = quit.current || (down > 15 && (said || ended));
          if (spare && (lost || over)) {
            const last: Job = {
              ...{ ...asked("plan", input.name, long), id },
              ...{ status: "stopped", elapsed: spent, result: spare },
            };
            put(({ job }) => ({ job: { ...job, ...last }, error: "" }), to);
            finish(last, input, wish, from, to);
            return last;
          }
          if (lost) {
            const error =
              "Máy chủ vừa khởi động lại nên lượt tính đã mất. Hãy tính lại.";
            put(
              ({ job }) => ({
                job: job && { ...job, status: "stopped", live: null },
                error,
              }),
              to,
            );
            return null;
          }
          if (++fails === 3 && !(spare && said))
            put({ error: errorText(e) + " Đang thử kết nối lại…" }, to);
        }
        await sleep(fails ? 1500 : 350);
      }
      return null;
    },
    [finish, put],
  );
  // Once all modes are through, a freer one is never worse than a stricter one.
  useEffect(() => {
    if (kind === "plan" && !working.length) setShelves(shared);
  }, [kind, working.length, shelves]);
  // Nobody waits for a job to stop once none is left.
  useEffect(() => {
    if (working.length) return;
    setStopping(false);
    quit.current = false;
  }, [working.length]);

  const launch = useCallback(
    async (seconds: number, wish: Target | null = null) => {
      if (!source) return;
      const mine = ++turn.current[mode];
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
      const waits = { ...asked(kindNow, source.name, seconds), ratio: want };
      put({ job: waits, error: "" });
      try {
        const { id } = await api<{ id: string }>("jobs", {
          kind: kindNow,
          name: source.name,
          data: source.data,
          settings: rules,
          seconds,
          ...(kindNow === "marker" ? { ratio: want, locks, start } : {}),
        });
        if (mine !== turn.current[mode]) return;
        put(({ job }) => ({ job: job && { ...job, id } }));
        const last = await follow(id, source, wish, { made, rules }, mode);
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
        if (mine !== turn.current[mode]) return;
        put(({ job }) => ({
          job: job && { ...job, status: "failed" },
          error: errorText(e),
        }));
      }
    },
    [source, docs, kind, ratio, rules, made, mode, follow, notify, put],
  );
  /** The whole order in all three rotation modes. They run next to each other when the
   * server has machines for that, otherwise one after another, the shown one first. */
  const launchAll = useCallback(
    async (seconds: number) => {
      if (!source) return false;
      const group = crypto
        .getRandomValues(new Uint8Array(16))
        .reduce((s, n) => s + n.toString(16).padStart(2, "0"), "");
      setStopping(false);
      let ahead = () => {};
      const first = new Promise<void>((go) => (ahead = go));
      const done = await Promise.all(
        MODES.map(async (m) => {
          const mine = ++turn.current[m],
            wish = effective({ ...settings, mode: m }, "plan");
          const waits = asked("plan", source.name, seconds);
          put({ job: { ...waits, group }, error: "" }, m);
          try {
            if (m !== settings.mode) await first;
            if (mine !== turn.current[m]) return null;
            const { id } = await api<{ id: string }>("jobs", {
              ...{ kind: "plan", name: source.name, data: source.data },
              ...{ settings: wish, seconds, group },
            }).finally(() => m === settings.mode && ahead());
            if (mine !== turn.current[m]) return null;
            put(({ job }) => ({ job: job && { ...job, id } }), m);
            return await follow(
              ...([id, source, null, origin(wish, "plan", {}), m] as const),
            );
          } catch (e) {
            if (mine === turn.current[m])
              put(
                ({ job }) => ({
                  job: job && { ...job, status: "failed" },
                  error: errorText(e),
                }),
                m,
              );
            return null;
          }
        }),
      );
      return done.every((job) => job?.status === "done");
    },
    [source, settings, follow, put],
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

  const ids_ = working.map((m) => shelves[m].job!.id).join();
  const stop = useCallback(async () => {
    const list = ids_.split(",").filter(Boolean);
    if (!list.length) return;
    setStopping(true);
    setQueue(null);
    try {
      await Promise.all(list.map((id) => api(`jobs/${id}/stop`, {})));
    } catch (e) {
      // `follow` stops them as soon as there is an answer, or takes what is there.
      if (away(e)) return void (quit.current = true);
      notify(errorText(e));
      setStopping(false);
    }
  }, [ids_, notify]);

  const clear = useCallback(() => {
    for (const m of MODES) turn.current[m]++;
    setShelves(each(() => bare));
    setQueue(null);
    setStopping(false);
  }, []);
  /** Show a job from the history, running or finished, in its own mode. */
  const open = useCallback(
    async (saved: Job, input: Source) => {
      const to = saved.settings!.mode;
      turn.current[to]++;
      put({ ...bare, job: { ...saved, live: saved.live ?? null } }, to);
      const from = origin(
        effective(saved.settings!, saved.kind),
        saved.kind,
        saved.ratio ?? {},
      );
      if (active(saved)) await follow(saved.id, input, null, from, to);
      else {
        put({ error: saved.error }, to);
        finish(saved, input, null, from, to);
      }
    },
    [finish, follow, put],
  );

  /** All results as they are, to show them again without the server. */
  const restore = useCallback((all: Kept) => {
    for (const m of MODES) turn.current[m]++;
    setShelves(all);
  }, []);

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
    setIndex: (i: number) => put({ index: i, at: 0 }),
    at: Math.min(at, Math.max(0, (doc?.markers.length ?? 1) - 1)),
    setAt: (i: number) => put({ at: i }),
    marker,
    live,
    job,
    busy,
    /** The modes that are being calculated, and the job of each mode. */
    working,
    jobs: each((m) => shelves[m].job),
    faults: each((m) => shelves[m].error),
    stopping,
    note,
    error,
    report,
    metrics,
    /** True until the check of the current layout has come back. */
    checking: !!doc && waiting?.id === doc.id,
    reached: each(reached),
    /** Some layout of some mode was changed by hand. */
    edited: MODES.some((m) => shelves[m].docs.some((d) => d.past.length)),
    /** Changes when a setting that needs a new nesting changes. */
    made,
    stale: !!doc && doc.made !== made,
    /** The limits of this plan, while it answers to all that is typed. */
    suggested:
      doc?.made === made && doc.rules.limits.max_layers === most
        ? doc.suggested
        : null,
    /** The share of the cloth inside the margins that this order has reached. */
    rate: covered(doc, source),
    kits: marker ? total(marker.ratio) : 0,
    edit: (next: (m: Marker[]) => Marker[]) => doc && edit(doc.id, next),
    undo: () => step("past"),
    redo: () => step("future"),
    launch,
    launchAll,
    stop,
    clear,
    open,
    results: shelves as Kept,
    restore,
  };
}
export type Desk = ReturnType<typeof useDesk>;

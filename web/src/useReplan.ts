// The order changes while the table is cutting. The ticket knows what has been cut,
// the server plans the rest, and nothing changes on the ticket before the user says so.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  ApiError,
  errorText,
  inOrder,
  sizesOf,
  type Input,
  type Job,
  type Metrics,
  type Mode,
  type Piece,
  type Placement,
  type Ratio,
  type Result,
  type Settings,
  type Size,
  type Step,
} from "./domain";
import type { Flaw, Recut } from "./useFlaws";

export type State = "done" | "doing" | "pending";
export type Row = {
  size: Size;
  /** Ordered at the beginning, ordered now, and ordered after the change. */
  first: number;
  now: number;
  order: number;
  done: number;
  doing: number;
  pending: number;
  need: number;
  surplus: number;
};
export type Tally = { sizes: Row[]; total: Omit<Row, "size"> };
type Table = { id: number; marker_id: number; layers: number };
type Drawn = {
  marker_id: number;
  ratio: Ratio;
  length: number;
  efficiency: number;
};
export type Kind = "keep" | "mix" | "full" | "stop";
export type Version = {
  version: number;
  at: number;
  order: Ratio;
  title: string;
  strategy: "first" | Kind;
  spreads: Table[];
  markers: Drawn[];
  fabric: number;
  efficiency: number;
  completed?: number[];
  started?: number[];
  kept?: number[];
  replaced?: number[];
  change?: { fabric: number; products: number };
};
export type Production = {
  name: string;
  revision: number;
  version: number;
  versions: Version[];
  W: number;
  mode: Mode;
  margin: Settings["margin"];
  cloth: { width: number; at: number } | null;
  limits: Settings["limits"];
  angles: Settings["angles"];
  available: Size[];
  markers: (Drawn & { spreads: number[] })[];
  spreads: (Table & { status: State })[];
  tally: Tally;
  fabric: number;
  efficiency: number;
  issue: string;
  issueAt: number | null;
  /** Pieces on a flaw of the cloth, and the small markers that cut them again. */
  flaws: Flaw[];
  recuts: Recut[];
  expires: number;
};
export type Impact = {
  tally: Tally;
  spreads: { id: number; status: State; fits: boolean; why: string }[];
  need: Ratio;
};
export type Option = {
  kind: Kind;
  title: string;
  result: Result;
  metrics: Metrics | null;
  tables: (Omit<Table, "id"> & { id: number | null })[];
  kept: number[];
  replaced: number[];
  compare: {
    fabric: number;
    total: number;
    change: number;
    efficiency: number | null;
    new_markers: number;
    markers: number;
    spreads: number;
    kept: number;
    changed: number;
    added: number;
    seconds: number;
  };
};
export type Again = Pick<
  Job,
  "id" | "status" | "elapsed" | "seconds" | "error" | "live"
> & {
  steps: Step[];
  data?: Input;
  result: {
    plans: Option[];
    best: number;
    note: string;
    order: Ratio;
  } | null;
};
export type Drawings = { placements: Placement[]; patterns?: Piece[] };

/** The same rule as core/replanning.py, so that the numbers follow every key. */
export function tallyOf(now: Production, order: Ratio): Tally {
  const all = inOrder([
    ...now.tally.sizes.map((r) => r.size),
    ...sizesOf(order),
  ]);
  const rows = all.flatMap((size) => {
    const old = now.tally.sizes.find((r) => r.size === size),
      { first = 0, done = 0, doing = 0, pending = 0 } = old ?? {},
      want = order[size] ?? 0,
      fixed = done + doing;
    const row = {
      ...{ size, first, now: old?.now ?? 0, order: want, done, doing, pending },
      need: Math.max(0, want - fixed),
      surplus: Math.max(0, fixed - want),
    };
    return old || want ? [row] : [];
  });
  const sum = (k: keyof Tally["total"]) => rows.reduce((n, r) => n + r[k], 0);
  return {
    sizes: rows,
    total: {
      ...{ first: sum("first"), now: sum("now"), order: sum("order") },
      ...{ done: sum("done"), doing: sum("doing"), pending: sum("pending") },
      ...{ need: sum("need"), surplus: sum("surplus") },
    },
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const running = (j: Again | null) =>
  j?.status === "queued" || j?.status === "running";

export function useReplan(
  token: string,
  shown: boolean,
  gone: () => void,
  notify: (s: string) => void,
) {
  const [now, setNow] = useState<Production | null>(null),
    [typed, setOrder] = useState<Ratio | null>(null),
    [bounds, setLimits] = useState<Settings["limits"] | null>(null),
    [seconds, setSeconds] = useState(40),
    [seen, setSeen] = useState<{ key: string; impact: Impact } | null>(null),
    [job, setJob] = useState<Again | null>(null),
    [asked, setAsked] = useState(""),
    [index, setIndex] = useState(0),
    [error, setError] = useState(""),
    [link, setLink] = useState(true),
    [sending, setSending] = useState("");
  const turn = useRef(0);
  const auth = useMemo(() => ({ Authorization: "Bearer " + token }), [token]);
  const call = useCallback(
    <T>(path: string, body?: unknown) =>
      api<T>("ticket" + path, body, undefined, auth),
    [auth],
  );
  const order = typed ?? now?.versions.at(-1)?.order ?? {},
    limits = bounds ?? now?.limits ?? null;
  // What an answer of the server belongs to. Any change makes the answer old.
  const key = JSON.stringify([
    ...[token, sizesOf(order).map((s) => [s, order[s]]), limits],
    ...[now?.revision, now?.version, now?.cloth?.width],
  ]);

  const reset = useCallback(() => {
    turn.current++;
    setOrder(null);
    setLimits(null);
    setSeen(null);
    setJob(null);
    setIndex(0);
    setError("");
  }, []);
  useEffect(() => {
    reset();
    setNow(null);
  }, [token, reset]);

  const load = useCallback(async () => {
    try {
      const next = await call<Production>("/production");
      setNow((old) =>
        JSON.stringify(old) === JSON.stringify(next) ? old : next,
      );
      setLink(true);
    } catch (e) {
      // 410 is over, 403 belongs to another browser.
      if (e instanceof ApiError && [401, 403, 410].includes(e.status)) {
        gone();
        notify(errorText(e));
      } else setLink(false);
    }
  }, [call, gone, notify]);
  // The table reports its progress at any moment.
  useEffect(() => {
    if (!token || !shown) return;
    let over = false,
      timer = 0;
    const poll = async () => {
      await load();
      if (!over)
        timer = window.setTimeout(poll, document.hidden ? 15000 : 4000);
    };
    void poll();
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [token, shown, load]);

  /** Run something once, and say what went wrong. */
  const once = async (name: string, work: () => Promise<void>) => {
    if (sending) return false;
    setSending(name);
    setError("");
    try {
      await work();
      return true;
    } catch (e) {
      setError(errorText(e));
      if (e instanceof ApiError && e.status === 409) await load();
      return false;
    } finally {
      setSending("");
    }
  };
  const change = () => ({ order, limits: limits ?? {} });
  const preview = () =>
    once("preview", async () => {
      const impact = await call<Impact>("/impact", change());
      setSeen({ key, impact });
    });
  const mark = (id: number, to: State) =>
    once("mark", async () => {
      const at = (s: State) =>
        now!.spreads
          .filter((t) => (t.id === id ? to : t.status) === s)
          .map((t) => t.id);
      await call("", {
        revision: now!.revision,
        completed: at("done"),
        started: at("doing"),
        ...{ issue: now!.issue, issueAt: now!.issueAt },
      });
      await load();
    });

  async function run() {
    const mine = ++turn.current;
    setJob(null);
    setAsked(key);
    setIndex(0);
    const started = await once("run", async () => {
      const [{ id }, impact] = await Promise.all([
        call<{ id: string }>("/replan", { ...change(), seconds }),
        call<Impact>("/impact", change()),
      ]);
      setSeen({ key, impact });
      setJob({
        ...{ id, status: "queued", elapsed: 0, seconds, error: "" },
        ...{ live: null, steps: [], result: null },
      });
    });
    if (started) void 0;
    else if (mine === turn.current) setJob(null);
  }
  // Follow the job until it ends.
  const id = job?.id,
    busy = running(job);
  useEffect(() => {
    if (!id || !busy) return;
    const mine = turn.current;
    let rev = 0,
      fails = 0;
    const follow = async () => {
      while (mine === turn.current) {
        await sleep(fails ? 1500 : 400);
        try {
          let next = await api<Partial<Again> & { rev?: number }>(
            `jobs/${id}?rev=${rev}`,
          );
          const over = next.status !== "queued" && next.status !== "running";
          // The short answers leave out the data that the drawings need.
          if (over) next = await api<Again>("jobs/" + id);
          if (mine !== turn.current) return;
          fails = 0;
          rev = next.rev ?? rev;
          setJob((j) => ({ ...j!, ...next }));
          if (!over) continue;
          setIndex(next.result?.best ?? 0);
          setError(next.error ?? "");
          return void load();
        } catch (e) {
          if (mine !== turn.current) return;
          if (e instanceof ApiError && e.status === 404) {
            setJob(null);
            return setError(
              "Lượt tính không còn trên máy chủ. Hãy lập lại kế hoạch.",
            );
          }
          if (++fails === 3) setError(errorText(e) + " Đang thử kết nối lại…");
        }
      }
    };
    void follow();
  }, [id, busy, load]);
  const stop = () =>
    once("stop", async () => {
      await api(`jobs/${id}/stop`, {});
    });
  const apply = async () => {
    const best = index;
    return once("apply", async () => {
      const next = await call<Production>("/apply", {
        ...{ job: id, plan: best, revision: now!.revision },
      });
      reset();
      setNow(next);
    });
  };
  const drawings = useCallback(
    (version: number) => call<Drawings>("/versions/" + version),
    [call],
  );

  const fresh = asked === key;
  const plans = (!busy && job?.result?.plans) || null;
  return {
    ...{ now, order, limits, seconds, setSeconds, key, error, setError },
    ...{ job, busy, sending, link, index, setIndex, load, drawings },
    ...{ preview, mark, run, stop, apply, reset },
    /** The order or the limits differ from what is in force. */
    edited: typed !== null || bounds !== null,
    setOrder,
    setLimits,
    tally: useMemo(() => now && tallyOf(now, order), [now, key]),
    impact: seen?.key === key ? seen.impact : null,
    plans,
    best: job?.result?.best ?? 0,
    note: job?.result?.note ?? "",
    /** The ways still answer the order and the progress on the screen. */
    fresh,
    option: plans?.[index] ?? null,
  };
}
export type Replanning = ReturnType<typeof useReplan>;

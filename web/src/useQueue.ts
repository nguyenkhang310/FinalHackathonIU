import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  ApiError,
  away,
  errorText,
  type Mode,
  type Settings,
} from "./domain";

export const MOST = 10;
const MEGABYTE = 1024 * 1024,
  PLACE = "sn-queue";

/** What a file has reached: one number for each rotation mode that was calculated. */
export type Got = {
  rates: Partial<Record<Mode, number>>;
  jobs: Partial<Record<Mode, string>>;
  /** The mode that needs least cloth. */
  best: Mode;
  seconds: number;
};
export type Entry = {
  key: string;
  name: string;
  text: string;
  state: "wait" | "run" | "done" | "stopped" | "failed";
  /** Why there is no result, or why it came early. */
  fault: string;
  /** The jobs of this file on the server, to find them again after a reload. */
  jobs: string[];
  got: Got | null;
};
/** The setup strip of the queue. A reload would forget it. */
export type Kept = { seconds: number; all: boolean; settings: Settings };
type Saved = { list: Entry[]; on: boolean; kept: Kept };

export function savedQueue(): Saved | null {
  try {
    return JSON.parse(sessionStorage.getItem(PLACE) ?? "null");
  } catch {
    return null;
  }
}

/** Up to ten orders, calculated one after another with the settings of the strip. Every
 * file goes the way of a single one: it is opened, checked and calculated on the desk. */
export function useQueue(p: {
  saved: Saved | null;
  kept: Kept;
  /** Nothing opens and nothing is calculated. */
  idle: boolean;
  /** Put a file on the desk. Throws the reason when it is no order. */
  open: (name: string, text: string) => Promise<unknown>;
  /** Calculate what is on the desk. Settles when that is over. */
  run: () => Promise<unknown>;
  /** The jobs on the server of the file on the desk. */
  jobs: string[];
  /** What the desk holds now that the calculation is over. */
  harvest: (key: string) => {
    got: Got | null;
    /** Every mode came to its end, or has a result at least. */
    whole: boolean;
    full: boolean;
    fault: string;
  };
  finished: (list: Entry[]) => void;
  /** The server is away and files are left. */
  lost: () => void;
}) {
  const [list, setList] = useState<Entry[]>(p.saved?.list ?? []),
    [on, setOn] = useState(!!p.saved?.on);
  // Of the file whose turn it is. "back" waits for the page to find it after a reload.
  const [phase, setPhase] = useState<
    "" | "back" | "open" | "ready" | "run" | "end" | "rest"
  >(() => (list.some((e) => e.state === "run") ? "back" : ""));
  const latest = useRef(p),
    order = useRef(on);
  latest.current = p;
  const { idle, kept } = p;
  const current = list.find((e) => e.state === "run");
  const mark = useCallback(
    (key: string, next: Partial<Entry>) =>
      setList((all) => all.map((e) => (e.key === key ? { ...e, ...next } : e))),
    [],
  );
  const go = useCallback((next: boolean) => {
    order.current = next;
    setOn(next);
  }, []);

  useEffect(() => {
    try {
      if (list.length)
        sessionStorage.setItem(PLACE, JSON.stringify({ list, on, kept }));
      else sessionStorage.removeItem(PLACE);
    } catch {
      // Too much for the browser to keep. The queue lives as long as the page then.
      sessionStorage.removeItem(PLACE);
    }
  }, [list, on, kept.seconds, kept.all, kept.settings]);

  // Ten files take more than an hour and a half. A computer that falls asleep would not start the next.
  useEffect(() => {
    if (!on || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | undefined,
      gone = false;
    const hold = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock.request("screen").then(
        (it) => (gone ? void it.release() : (lock = it)),
        () => {}, // saving power, for one: the queue works without it
      );
    };
    hold();
    document.addEventListener("visibilitychange", hold);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", hold);
      void lock?.release();
    };
  }, [on]);

  // The next file.
  useEffect(() => {
    if (!on || !idle || phase) return;
    const next = list.find((e) => e.state === "wait");
    if (!next) {
      go(false);
      latest.current.finished(list);
      return;
    }
    setPhase("open");
    mark(next.key, { state: "run", fault: "", jobs: [], got: null });
    const lay = async (left: number) => {
      try {
        await latest.current.open(next.name, next.text);
        mark(next.key, { fault: "" });
        setPhase("ready");
      } catch (e) {
        if (!away(e)) {
          mark(next.key, { state: "failed", fault: errorText(e) });
          return setPhase("");
        }
        // A poor connection must not cost the rest of the queue. It waits a few minutes,
        // a shorter time for a server that is gone, and then stands still with every file
        // in its place.
        mark(next.key, { fault: errorText(e) });
        const rest = left - (e instanceof ApiError ? 3 : 1);
        if (rest > 0) await new Promise((go) => setTimeout(go, 3000));
        if (rest > 0 && order.current) return void lay(rest);
        mark(next.key, { state: "wait", fault: "" });
        if (order.current) latest.current.lost();
        go(false);
        setPhase("");
      }
    };
    void lay(60);
  }, [on, idle, phase, list, mark, go]);

  // It is on the desk. Whoever stopped the queue meanwhile gets no calculation.
  useEffect(() => {
    if (phase !== "ready" || !idle || !current) return;
    if (!on) {
      mark(current.key, { state: "wait" });
      setPhase("");
      return;
    }
    setPhase("run");
    void latest.current.run().then(() => setPhase("end"));
  }, [phase, idle, on, current, mark]);

  const ids = p.jobs.join();
  useEffect(() => {
    if (phase === "run" && ids && current && current.jobs.join() !== ids)
      mark(current.key, { jobs: ids.split(",") });
  }, [phase, ids, current, mark]);

  // It is over. The result stays on the screen for a moment before the next file.
  useEffect(() => {
    if (!idle || (phase !== "end" && phase !== "rest")) return;
    const timer = setTimeout(
      () => {
        if (phase === "rest") return setPhase("");
        if (current) {
          const { got, whole, full, fault } = latest.current.harvest(
            current.key,
          );
          // Machines that went away early leave the best plans they had.
          const early = !whole && full && order.current;
          mark(current.key, {
            state:
              got && (whole || early)
                ? "done"
                : order.current
                  ? "failed"
                  : "stopped",
            got,
            fault: early ? "Dừng sớm, giữ kết quả tốt nhất đã có." : fault,
          });
        }
        setPhase("rest");
      },
      phase === "end" ? 80 : on ? 1500 : 0,
    );
    return () => clearTimeout(timer);
  }, [phase, idle, on, current, mark]);

  /** Take files in. Those that are no order are told at once, not when it is their turn. */
  async function add(files: File[]) {
    const kept = list.filter((e) => e.state === "wait");
    const room = MOST - kept.length,
      taken = files.slice(0, room);
    const fresh = await Promise.all(
      taken.map(async (f, i): Promise<Entry> => {
        const entry: Entry = {
          ...{ key: `${Date.now()}-${i}`, name: f.name, text: "" },
          ...{ state: "wait", fault: "", jobs: [], got: null },
        };
        try {
          if (f.size > 30 * MEGABYTE) throw Error("Tệp vượt quá 30 MB.");
          entry.text = await f.text();
          await inspect(entry.text);
          return entry;
        } catch (e) {
          if (away(e)) return entry; // it is read again when its turn comes
          return { ...entry, state: "failed", fault: errorText(e) };
        }
      }),
    );
    setList([...kept, ...fresh]);
    go(true);
    return files.slice(Math.max(0, room)).map((f) => f.name);
  }
  return {
    list,
    on,
    /** A file is at work, or the next one is about to be. */
    busy: on || !!phase,
    current,
    lost: phase === "back",
    add,
    pause: () => go(false),
    resume: () => go(true),
    again: (key: string) => {
      mark(key, { state: "wait", fault: "" });
      go(true);
    },
    remove: (key: string) =>
      setList((all) => all.filter((e) => e.key !== key || e.state === "run")),
    clear: () => setList([]),
    /** After a reload: follow the job of the current file, or start it once more. */
    found: (over: Promise<unknown> | null) => {
      if (over) {
        setPhase("run");
        void over.then(() => setPhase("end"));
        return;
      }
      if (current) mark(current.key, { state: "wait", jobs: [] });
      setPhase("");
    },
  };
}
export type Queue = ReturnType<typeof useQueue>;

/** Read a file the way the server does. A result file gets a hint of its own. */
export async function inspect<T>(text: string) {
  if (/"placements"\s*:/.test(text) && !/"pieces"\s*:/.test(text))
    throw Error(
      "Đây là tệp kết quả, chưa phải tệp đề. Mở tệp này ở mục Kiểm tra.",
    );
  return api<T>("inspect", { text });
}

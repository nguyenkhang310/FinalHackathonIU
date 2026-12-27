import { createRoot } from "react-dom/client";
import {
  lazy,
  type ComponentProps,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { motion, MotionConfig, AnimatePresence } from "motion/react";
import {
  AlertTriangle,
  Clapperboard,
  Download,
  LoaderCircle,
  Menu,
  RefreshCw,
  Scissors,
  Upload,
  X,
} from "lucide-react";
import {
  api,
  apiText,
  away,
  bare,
  type Marker,
  defaults,
  download,
  errorText,
  fmt,
  MODES,
  modes,
  ratioText,
  resultText,
  toResult,
  type Head,
  type Info,
  type Input,
  type Piece,
  type Job,
  type Mode,
  type Ratio,
  type Row,
  type Settings,
  type Source,
  sizesOf,
  total,
} from "./domain";
import { pages, Sidebar } from "./Sidebar";
import { Cloth } from "./Cloth";
import { Config, type Kind } from "./Config";
import { Studio } from "./Studio";
import { CutPath, PathTable } from "./CutPath";
import { Dispatch, issue, type Pass, type Told } from "./Dispatch";
import { paces, routesOf, sumOf, useWays, type Work } from "./path";
import { markersOf, Replan } from "./Replan";
import { useReplan } from "./useReplan";
import { RecutPage } from "./Recut";
import { useFlaws } from "./useFlaws";
import { AllModes, Layouts, PlanSelect } from "./Overview";
import {
  Compare,
  Economics,
  History,
  Indicators,
  Library,
  Metrics,
  Pieces,
  PlanTable,
  Proposed,
  usePrice,
  Verify,
} from "./Panels";
import { Report } from "./Report";
import { useAdvice } from "./useAdvice";
import { effective, useDesk, type Desk, type Kept } from "./useDesk";
import { inspect, MOST, savedQueue, useQueue, type Entry } from "./useQueue";
import { QueuePanel } from "./Queue";
import { Backdrop } from "./Backdrop";
import "./styles.css";
import "./final.css";
import "./look.css";
import "./show/player.css";

// three.js is loaded when the 3D view is opened.
let ready: typeof import("./show/Player").default | undefined;
const film = () =>
  import("./show/Player").then((m) => {
    ready = m.default;
    return m;
  });
const Late = lazy(film);
/** Shown at once when it is there. React holds back a lazy one for a while. */
function Player(p: ComponentProps<typeof Late>) {
  const [View] = useState(() => ready ?? Late);
  return <View {...p} />;
}

/** The same run gives the same print, also after the page was opened again. */
const printOf = (d: { markers: Marker[]; past: Marker[][] }) => {
  let h = 5381;
  const text = JSON.stringify(
    (d.past[0] ?? d.markers).map((m) =>
      m.items.map((p) => [p.piece_id, p.size, p.vertices[0]]),
    ),
  );
  for (let i = 0; i < text.length; i++) h = (h * 33 + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};
function readPasses(): Pass[] {
  let list: Pass[] = [];
  try {
    list = JSON.parse(localStorage.getItem("sn-tickets") ?? "[]");
  } catch {
    // A broken list is an empty one.
  }
  // A ticket kept by an older version of this page has no list yet.
  const token = localStorage.getItem("sn-ticket");
  if (token && !list.some((p) => p.token === token))
    list = [{ token, sent: "" }, ...list];
  return list;
}
function App() {
  const [saved] = useState(savedQueue);
  const [page, setPage] = useState(0),
    [menu, setMenu] = useState(false),
    [dark, setDark] = useState(
      () => localStorage.getItem("sn-theme") === "dark",
    );
  const [info, setInfo] = useState<Info>({
      samples: [],
      jobs: [],
      mobile: false,
      layers: 80,
      together: false,
    }),
    [rows, setRows] = useState<Row[]>([]),
    [source, setSource] = useState<Source>(),
    [settings, setSettings] = useState<Settings>(
      saved?.kept.settings ?? defaults,
    ),
    [ratio, setRatio] = useState<Ratio>({}),
    [proposed, setProposed] = useState(false),
    [kind, setKind] = useState<Kind>("plan"),
    [seconds, setSeconds] = useState({
      plan: saved?.kept.seconds ?? 190,
      marker: 20,
    }),
    [auto, setAuto] = useState(false),
    [wrong, setWrong] = useState<string[]>([]);
  const [loading, setLoading] = useState(true),
    [offline, setOffline] = useState(false),
    [message, setMessage] = useState(""),
    [failed, setFailed] = useState(""),
    [drag, setDrag] = useState(false),
    [ask, setAsk] = useState<{
      title: string;
      text: string;
      yes: string;
      go: () => void;
    }>(),
    [focus, setFocus] = useState<{ key: number } | null>(null);
  const cost = usePrice();
  const input = useRef<HTMLInputElement>(null),
    menuButton = useRef<HTMLButtonElement>(null),
    toast = useRef(0);
  const notify = useCallback((s: string) => {
    setMessage(s);
    clearTimeout(toast.current);
    toast.current = window.setTimeout(() => setMessage(""), 6000);
  }, []);
  const plan = useDesk("plan", source, settings, ratio, info.layers, notify),
    single = useDesk("marker", source, settings, ratio, info.layers, notify);
  const advice = useAdvice({
    source,
    settings: effective(settings, kind),
    ratio: kind === "marker" && !proposed && total(ratio) ? ratio : null,
    marker: kind === "marker",
    given: kind === "plan" ? plan.suggested : null,
    rate: (kind === "plan" ? plan : single).rate,
    off: !!wrong.length,
  });
  // Proposed kits follow the table and the margins. Typed ones stay.
  useEffect(() => {
    if (kind === "marker" && proposed && advice.ratio) setRatio(advice.ratio);
  }, [advice.ratio, kind, proposed]);
  // Comparing plans and the report always speak about the whole order.
  const desk =
    kind === "marker" && ![3, 5, 7, 10, 11].includes(page) ? single : plan;

  function go(i: number) {
    setPage(i);
    setMenu(false);
    setFocus(null);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  const onBad = useCallback(
    (label: string, bad: boolean) =>
      setWrong((list) => {
        const rest = list.filter((s) => s !== label);
        return bad ? [...rest, label] : rest;
      }),
    [],
  );
  // A late suggestion must not replace kits typed or opened in the meantime.
  const asked = useRef(0);
  const suggest = useCallback(
    async (data: Input, now: Settings) => {
      const mine = ++asked.current;
      try {
        const out = await api<{ ratio: Ratio }>("suggest", {
          data,
          settings: effective(now, "marker"),
        });
        if (mine !== asked.current) return;
        setRatio(out.ratio);
        setProposed(true);
      } catch (e) {
        if (mine !== asked.current) return;
        setRatio(
          Object.fromEntries(
            sizesOf(data.order)
              .slice(0, 1)
              .map((s) => [s, 1]),
          ),
        );
        setProposed(false);
        if (!away(e)) notify(errorText(e));
      }
    },
    [notify],
  );

  const latest = useRef(settings);
  latest.current = settings;

  // --- Input files
  /** Put an order on the desk. Throws the reason when it is none. */
  async function lay(
    name: string,
    text: string,
    file?: Source["file"],
    shown = () => {},
  ) {
    setLoading(true);
    try {
      const out = await inspect<{
        data: Input;
        note: string;
        spare: Piece[];
      }>(text);
      plan.clear();
      single.clear();
      setOnSlip(false);
      // Keep what was typed in the strip while the file was opening.
      const next = { ...latest.current, angles: {} };
      setSettings(next);
      setSource({
        ...{ name, data: out.data, note: out.note, spare: out.spare, file },
      });
      setWrong([]);
      shown();
      await suggest(out.data, next);
    } finally {
      setLoading(false);
    }
  }
  async function read(name: string, text: string, file?: Source["file"]) {
    setFailed("");
    try {
      await lay(name, text, file, () => page > 1 && go(0));
      return true;
    } catch (e) {
      setFailed(name + ": " + errorText(e));
      return false;
    }
  }
  /** The same pieces and order on a narrower cloth. The name says so, also on what is
   * exported, because its efficiency is that of the narrower cloth. */
  const [narrowed, setNarrowed] = useState(false);
  async function changeWidth(W: number, run: boolean) {
    if (!source) return;
    const file = source.file ?? { name: source.name, W: source.data.W };
    const { data, spare = [] } = source,
      pieces = [...data.pieces, ...spare];
    const text = JSON.stringify({ ...data, pieces, W });
    const name = `${bare(file.name)} khổ ${String(W).replace(".", ",")}.json`;
    const done = await (W === file.W
      ? read(file.name, text)
      : read(name, text, file));
    if (done && run) setNarrowed(true);
  }
  // --- Rotation modes. Each keeps its own result.
  // The fourth choice: all of them at once.
  const [all, setAll] = useState(saved?.kept.all ?? false),
    [over, setOver] = useState(false);
  const running = !!plan.working.length || !!single.working.length;
  function changeMode(mode: Mode) {
    if (mode !== settings.mode) setSettings({ ...settings, mode });
  }
  /** All three modes on the same order, then the one that needs least cloth. */
  function runAll() {
    setKind("plan");
    setAll(true);
    return plan.launchAll(seconds.plan).then((done) => done && setOver(true));
  }
  useEffect(() => {
    if (!over || running) return;
    setOver(false);
    const list = MODES.filter((m) => plan.reached[m]);
    if (!list.length) return;
    const numbers = (m: Mode) => plan.reached[m]!.metrics;
    const best = list.reduce((a, b) =>
      numbers(b).fabric < numbers(a).fabric ? b : a,
    );
    changeMode(best);
    notify(
      `Chế độ ${modes[best][0]} ít tốn vải nhất, hiệu suất ${fmt(numbers(best).efficiency, 2)}%.`,
    );
  });
  const ran = MODES.filter((m) => plan.jobs[m]);
  const results = useRef(
    new Map<string, { source: Source; settings: Settings; results: Kept }>(),
  );
  const queue = useQueue({
    saved,
    kept: { seconds: seconds.plan, all, settings },
    idle: !loading && !running && !over,
    open: lay,
    run: () => (all ? runAll() : plan.launch(seconds.plan)),
    jobs: ran.flatMap((m) => plan.jobs[m]!.id || []),
    harvest: (key) => {
      const got = ran.filter((m) => plan.reached[m]);
      // Kept here too: the server may be away when somebody wants to see it again.
      if (source && got.length)
        results.current.set(key, { source, settings, results: plan.results });
      const numbers = (m: Mode) => plan.reached[m]!.metrics,
        took = ran.map((m) => plan.jobs[m]!.elapsed);
      const of = <T,>(what: (m: Mode) => T) =>
        Object.fromEntries(got.map((m) => [m, what(m)]));
      return {
        whole: ran.every((m) => plan.jobs[m]!.status === "done"),
        full: got.length > 0 && got.length === ran.length,
        fault: ran.map((m) => plan.faults[m]).find(Boolean) ?? "",
        got: got.length
          ? {
              rates: of((m) => numbers(m).efficiency),
              jobs: of((m) => plan.jobs[m]!.id),
              best: got.reduce((a, b) =>
                numbers(b).fabric < numbers(a).fabric - 1e-9 ? b : a,
              ),
              // Next to each other the longest counts, in turn they add up.
              seconds: info.together
                ? Math.max(...took)
                : took.reduce((a, b) => a + b, 0),
            }
          : null,
      };
    },
    finished: (list) => {
      const done = list.filter((e) => e.state === "done").length;
      notify(
        done
          ? `Hàng đợi đã chạy xong ${done} tệp.`
          : "Hàng đợi không có tệp nào tính được.",
      );
    },
    lost: () =>
      notify(
        "Chưa nối được máy chủ, hàng đợi tạm dừng. Các tệp đã tính vẫn mở và tải được.",
      ),
  });
  /** Something is calculated, or is about to be. */
  const busy = running || queue.busy;
  function halt() {
    queue.pause();
    void (single.working.length ? single : plan).stop();
  }
  /** One file is opened. Several are calculated one after another. */
  async function upload(files: File[]) {
    if (!files.length) return;
    if (busy || loading) {
      notify("Hãy dừng lượt hiện tại trước khi mở tệp khác.");
      return;
    }
    if (files.length > 1) {
      setLoading(true);
      setFailed("");
      setKind("plan");
      go(0);
      const left = await queue.add(files).finally(() => setLoading(false));
      if (left.length)
        setFailed(
          `Hàng đợi nhận tối đa ${MOST} tệp. Chưa nhận: ${left.join(", ")}.`,
        );
      return;
    }
    const [f] = files;
    if (f.size > 30 * 1024 * 1024) {
      setFailed("Tệp vượt quá 30 MB.");
      return;
    }
    await read(f.name, await f.text());
  }
  /** Put a file of the queue back on the desk, as it was calculated. */
  async function review(e: Entry) {
    const { best, jobs, rates } = e.got!,
      kept = results.current.get(e.key);
    if (kept) {
      single.clear();
      setOnSlip(false);
      setSource(kept.source);
      setSettings({ ...kept.settings, mode: best });
      setKind("plan");
      setAll(Object.keys(rates).length > 1);
      plan.restore(kept.results);
      go(0);
      return void suggest(kept.source.data, kept.settings);
    }
    try {
      await reopen(jobs[best]!, await api<Row[]>("jobs"));
    } catch (e) {
      notify(errorText(e));
    }
  }
  /** The result of one file of the queue, without opening it. */
  async function fetchResult(e: Entry) {
    const { best, jobs } = e.got!,
      name = bare(e.name) + "-ket-qua.json";
    try {
      const job = await api<Job>("jobs/" + jobs[best]);
      const text = await apiText("export", {
        data: job.data,
        settings: effective(job.settings!, "plan"),
        result: job.result!.plans![0].result,
        whole: true,
      });
      download(name, text);
      notify("Tệp đã được đọc lại, kiểm tra và tải về.");
    } catch (fault) {
      const layout = results.current.get(e.key)?.results[best].docs[0];
      if (!layout || !away(fault)) return notify(errorText(fault));
      download(name, resultText(toResult(layout.markers)));
      notify("Tệp đã được tải về.");
    }
  }
  async function pick(name: string) {
    setLoading(true);
    try {
      const r = await fetch("/api/sample/" + encodeURIComponent(name));
      if (!r.ok) throw Error("Không mở được tệp mẫu.");
      await read(name + ".json", await r.text());
    } catch (e) {
      setFailed(errorText(e));
      setLoading(false);
    }
  }

  // --- Jobs
  const list = useCallback(async () => setRows(await api<Row[]>("jobs")), []);
  /** A run that was stopped early, or the better one before it for the same order and
   * settings: that is what was on the screen. */
  async function better(job: Job, all: Row[]) {
    if (job.status !== "stopped" || job.kind !== "plan") return job;
    const mine = job.result?.plans?.[0]?.metrics.efficiency ?? 0;
    const older = all.find(
      (r) =>
        r.kind === "plan" &&
        r.name === job.name &&
        r.mode === job.settings!.mode &&
        r.created < job.created &&
        (r.efficiency ?? 0) >= mine,
    );
    if (!older) return job;
    const other = await api<Job>("jobs/" + older.id);
    const asked = (j: Job) => JSON.stringify([j.settings, j.data]);
    return asked(other) === asked(job) ? other : job;
  }
  async function reopen(id: string, all: Row[], last = false) {
    setLoading(true);
    try {
      const { group } = all.find((r) => r.id === id) ?? {},
        mates = all.filter((r) => group && r.group === group && r.id !== id);
      const found = await Promise.all(
        [id, ...mates.map((r) => r.id)].map(async (id) => {
          const job = await api<Job>("jobs/" + id);
          return last ? better(job, all) : job;
        }),
      );
      // Of the three modes, the one that needs least cloth is on the screen.
      const cloth = (j: Job) =>
        j.result?.plans?.[0]?.metrics.fabric ?? Infinity;
      const job = found.reduce((a, b) => (cloth(b) < cloth(a) ? b : a));
      const saved = job.settings!;
      plan.clear();
      single.clear();
      setOnSlip(false);
      setSource({ name: job.name, data: job.data!, note: "" });
      setSettings(saved);
      setProposed(false);
      asked.current++;
      if (job.ratio) setRatio(job.ratio);
      else void suggest(job.data!, saved);
      setKind(job.kind);
      setAll(found.length > 1);
      go(0);
      const at = job.kind === "plan" ? plan : single;
      const over = Promise.all(
        found.map((one) =>
          at.open(one, { name: job.name, data: job.data!, note: "" }),
        ),
      );
      // Those that were still running choose the best mode when they are through.
      if (found.length > 1 && found.some((j) => !j.result && !j.error))
        void over.then(() => setOver(true));
      return { over };
    } catch (e) {
      notify(errorText(e));
      return null;
    } finally {
      setLoading(false);
    }
  }
  async function boot() {
    setLoading(true);
    try {
      const out = await api<Info>("info");
      setInfo(out);
      setRows(out.jobs);
      setOffline(false);
      // A shared link may only select a sample, never a job of somebody.
      const url = new URL(window.location.href);
      const key = url.searchParams.get("sample");
      if (queue.lost) {
        // The page was opened again while the queue was at work.
        const mine = out.jobs.filter((r) => queue.current!.jobs.includes(r.id)),
          whole = mine.length === (saved!.kept.all ? MODES.length : 1);
        const back = whole ? await reopen(mine[0].id, out.jobs) : null;
        queue.found(back && back.over);
      } else if (key !== null) {
        url.searchParams.delete("sample");
        window.history.replaceState(window.history.state, "", url);
        if (out.samples.includes(key)) await pick(key);
        else {
          go(2);
          notify("Không tìm thấy mẫu trong thư viện.");
        }
      } else if (out.jobs.length && !source)
        await reopen(out.jobs[0].id, out.jobs, true);
    } catch {
      setOffline(true);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => void boot(), []);
  // The 3D view is made ready while nobody waits for it.
  const drawn = desk.busy ? undefined : desk.doc;
  useEffect(() => {
    if (!drawn || !source || page === 8) return;
    const { data } = source;
    const id = setTimeout(
      () =>
        void film()
          .then((m) =>
            m.warm({ ...data, markers: drawn.markers }, dark, desk.at),
          )
          .catch(() => {}),
      900,
    );
    return () => clearTimeout(id);
  }, [drawn, source, dark]);
  useEffect(() => {
    if (page === 6) list().catch((e) => notify(errorText(e)));
  }, [page, plan.busy, single.busy, list, notify]);

  /** Nest again. A plan with locked pieces keeps its markers and its locks. */
  function run(fresh = false) {
    const { doc } = desk,
      time = seconds[desk.kind];
    if (all && desk.kind === "plan" && (fresh || !locked)) return runAll();
    if (desk.kind === "marker")
      return void desk.launch(time, doc ? { doc: doc.id, markers: [0] } : null);
    if (doc && locked && !fresh)
      return void desk.launch(Math.min(time, 20), {
        doc: doc.id,
        markers: doc.markers.map((_, i) => i),
      });
    void desk.launch(time);
  }
  const locked = !!desk.doc?.markers.some((m) => m.items.some((p) => p.lock));
  function start() {
    if (all && desk.kind === "plan" && !locked) return askAll();
    const edited = !locked && plan.docs.some((d) => d.past.length);
    if (desk.kind === "plan" && edited)
      setAsk({
        title: "Tính kế hoạch mới?",
        text:
          "Tính kế hoạch mới sẽ thay các sơ đồ đang chỉnh tay. " +
          "Muốn giữ một mảnh, hãy khóa mảnh đó trước khi xếp lại.",
        yes: "Tính kế hoạch mới",
        go: () => run(true),
      });
    else run();
  }
  function askAll() {
    if (!plan.edited) return runAll();
    setAsk({
      title: "Tính cả 3 chế độ?",
      text: "Các sơ đồ đang chỉnh tay sẽ được thay bằng kết quả mới.",
      yes: "Tính cả 3 chế độ",
      go: runAll,
    });
  }
  // Tối ưu was pressed right after typing a width. It waits for that width.
  useEffect(() => {
    if (!narrowed || loading) return;
    setNarrowed(false);
    run();
  }, [narrowed, loading]);
  // Settings changed and the user asked for automatic nesting.
  const go_ = useRef(run);
  go_.current = run;
  const waits = auto && !busy && desk.stale && !wrong.length;
  useEffect(() => {
    if (!waits) return;
    const timer = setTimeout(() => go_.current(), 900);
    return () => clearTimeout(timer);
  }, [waits, desk.made, desk.kind]);

  // --- Cloth narrower than the order says: a wider top margin, then nest again.
  const [trim, setTrim] = useState({ top: 0, by: 0 }),
    [refit, setRefit] = useState(false),
    // The tickets of this browser, the latest first.
    [passes, setPasses] = useState<Pass[]>(readPasses),
    [token, setToken] = useState(() => localStorage.getItem("sn-ticket") ?? ""),
    [held, setHeld] = useState("");
  const pass = passes.find((p) => p.token === token) ?? null;
  // Any plan of the run on the screen, with or without edits by hand.
  const prints = useMemo(() => plan.docs.map(printOf), [plan.docs]),
    runPrint = prints.join();
  const origin = useRef({});
  origin.current = { name: source?.name, from: prints[plan.index] };
  // The ticket outlives this page: the table goes on cutting.
  const setPass = useCallback(
    (p: Pass | null) => {
      setPasses((list) =>
        p
          ? [{ ...origin.current, ...p }, ...list].slice(0, 10)
          : list.filter((x) => x.token !== token),
      );
      setToken(p?.token ?? "");
    },
    [token],
  );
  useEffect(() => {
    localStorage.setItem(
      "sn-tickets",
      JSON.stringify(passes.map((p) => ({ ...p, sent: "" }))),
    );
    if (token) localStorage.setItem("sn-ticket", token);
    else localStorage.removeItem("sn-ticket");
  }, [passes, token]);
  // Another run on the screen brings its own ticket, when it has one.
  useEffect(() => {
    setHeld("");
    const own = passes.find(
      (p) => p.from && runPrint.split(",").includes(p.from),
    );
    if (own) setToken(own.token);
  }, [runPrint]);
  const ours =
    !!pass &&
    (held === pass.token ||
      !source ||
      (!!pass.from && prints.includes(pass.from)) ||
      (!prints.length && !plan.busy && pass.name === source.name));
  const others = passes.filter((p) => !ours || p.token !== token);
  const dropPass = useCallback(() => setPass(null), [setPass]);
  const change = useReplan(
    pass?.token ?? "",
    page === 10 && ours,
    dropPass,
    notify,
  );
  // Flaws belong to the ticket when the plan has one, so the table sees them too.
  const flaws = useFlaws(
    ours ? pass.token : "",
    source,
    settings,
    plan.busy ? undefined : plan.doc?.markers,
    page === 11 || page === 7,
    dropPass,
  );
  const own =
    settings.margin.top - (settings.margin.top === trim.top ? trim.by : 0);
  function narrow(width: number) {
    const by = Math.max(0, (source?.data.W ?? 0) - width),
      top = own + by;
    setTrim({ top, by });
    setSettings({ ...settings, margin: { ...settings.margin, top } });
    setKind("plan");
    setRefit(true);
  }
  // Waits for the new margin, which the solver reads from the settings.
  useEffect(() => {
    if (!refit || !plan.doc) return;
    setRefit(false);
    void plan.launch(Math.min(seconds.plan, 20), {
      doc: plan.doc.id,
      markers: plan.doc.markers.map((_, i) => i),
      replan: Math.min(seconds.plan, 60),
    });
  }, [refit, plan, seconds.plan]);

  async function save() {
    if (!source || !desk.doc) return;
    const name =
      bare(source.name) + (desk.kind === "plan" ? "-ket-qua" : "-so-do");
    try {
      const text = await apiText("export", {
        data: source.data,
        settings: effective(settings, desk.kind),
        result: toResult(desk.doc.markers),
        whole: desk.kind === "plan",
      });
      download(name + ".json", text);
      notify("Tệp đã được đọc lại, kiểm tra và tải về.");
    } catch (e) {
      // The layout on the screen has been checked. Nobody has to wait for the server.
      if (!away(e) || !ready) return notify(errorText(e));
      const markers = toResult(desk.doc.markers);
      if (desk.kind === "marker") markers.markers[0].spreads = [1];
      download(name + ".json", resultText(markers));
      notify("Tệp đã được tải về.");
    }
  }

  // --- Shell
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("sn-theme", dark ? "dark" : "light");
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", dark ? "#000000" : "#f6f9fc");
  }, [dark]);
  useEffect(() => {
    if (!menu) return;
    const mobile = window.matchMedia("(max-width: 1010px)"),
      close = () => setMenu(false),
      trigger = menuButton.current;
    mobile.addEventListener("change", close);
    return () => {
      mobile.removeEventListener("change", close);
      trigger?.focus({ preventScroll: true });
    };
  }, [menu]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setMenu(false);
      setAsk(undefined);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const ready = !!desk.metrics && !desk.busy && !desk.checking;

  // --- The way of the knife, for the plan on the screen or for the one on the ticket
  const [head, setHead] = useState<Head>({ start: [0, 0], back: false }),
    [pace, setPace] = useState(paces),
    [slip, setSlip] = useState<{
      token: string;
      version: number;
      efficiency: number;
      work: Work;
    } | null>(null),
    [onSlip, setOnSlip] = useState(false),
    [slipAt, setSlipAt] = useState(0);
  const useSlip = onSlip && !!slip && slip.token === pass?.token;
  const work: Work | null = useSlip
    ? slip.work
    : ready && source && desk.doc
      ? {
          data: source.data,
          settings: effective(settings, desk.kind),
          markers: desk.doc.markers,
        }
      : null;
  const shownAt = useSlip ? slipAt : desk.at;
  const ways = useWays(
    [5, 8, 9].includes(page) && !(page === 5 && useSlip) ? work : null,
    shownAt,
    head,
  );
  async function watchSlip(to: "path" | "film") {
    const now = change.now!;
    try {
      const drawn = await change.drawings(now.version),
        order = now.versions.at(-1)!.order;
      const { mode, margin, angles } = now;
      setSlip({
        ...{ token: pass!.token, version: now.version },
        efficiency: now.efficiency,
        work: {
          data: { W: now.W, order, pieces: drawn.patterns ?? [] },
          // What was cut before may not keep the limits that came later.
          settings: { ...{ mode, margin, angles }, limits: defaults.limits },
          markers: markersOf(now, now, drawn),
        },
      });
      setSlipAt(0);
      setOnSlip(true);
      go(to === "path" ? 9 : 8);
    } catch (e) {
      notify(errorText(e));
    }
  }
  // The table sees the same comparison and the same indicators as this page.
  const told: Told = {
    minutes: plan.doc?.minutes ?? 0,
    modes: MODES.flatMap((mode) => {
      const r = plan.reached[mode];
      if (!r || r.old) return [];
      const { efficiency, fabric } = r.metrics;
      return [{ mode, efficiency, fabric }];
    }),
  };
  const [making, setMaking] = useState(false);
  async function makeTicket(instead?: string) {
    if (!source || !plan.doc) return;
    setMaking(true);
    try {
      const result = toResult(plan.doc.markers);
      const made = await issue(
        source,
        effective(settings, "plan"),
        result,
        head,
        told,
      );
      setPass({ token: made.token, sent: JSON.stringify(result) });
      if (instead) {
        // Nothing was cut with the old one: two codes for one order confuse.
        setPasses((list) => list.filter((p) => p.token !== instead));
        await fetch("/api/ticket", {
          method: "DELETE",
          headers: { Authorization: "Bearer " + instead },
        });
      }
    } catch (e) {
      notify(errorText(e));
    } finally {
      setMaking(false);
    }
  }
  /** The plan on the screen takes the place of the one on the ticket. */
  function renew() {
    const same = !!pass?.from && prints.includes(pass.from),
      idle = same && !!change.now?.spreads.every((t) => t.status === "pending");
    setAsk({
      title: "Tạo phiếu từ kế hoạch đang tối ưu?",
      text:
        `Phiếu mới theo ${bare(source!.name)}, phương án ${plan.index + 1}, và chưa có bàn nào đã cắt. ` +
        (idle
          ? "Phiếu cũ chưa cắt bàn nào nên được thu hồi, mã QR cũ hết dùng được."
          : "Phiếu cũ được giữ, mã QR cũ vẫn dùng được."),
      yes: "Tạo phiếu mới",
      go: () => void makeTicket(idle ? token : undefined),
    });
  }
  const otherTickets = page === 10 && !ours && others.length > 0 && (
    <div className="other-tickets">
      <span>Phiếu khác đang mở:</span>
      {others.map((p, i) => (
        <button
          className="link"
          key={p.token}
          onClick={() => {
            setToken(p.token);
            setHeld(p.token);
          }}
        >
          {p.name ? bare(p.name) : "phiếu trước"}
          {others.some((q, k) => k < i && q.name === p.name) && ` (${i + 1})`}
        </button>
      ))}
    </div>
  );
  const scope = slip && slip.token === pass?.token && (
    <label>
      <span>Kế hoạch</span>
      <select
        aria-label="Kế hoạch đang xem"
        value={useSlip ? "slip" : "desk"}
        onChange={(e) => setOnSlip(e.target.value === "slip")}
      >
        <option value="desk" disabled={!desk.doc}>
          Trên màn hình
        </option>
        <option value="slip">Phiếu cắt, bản {slip.version}</option>
      </select>
    </label>
  );
  const setAngles = (angles: Record<string, number>) =>
    setSettings({ ...settings, angles });
  const shown = desk.doc || desk.live;
  const openButton = (
    <button
      className="btn"
      disabled={loading || busy}
      title={`Chọn một tệp để mở, hoặc tối đa ${MOST} tệp để tính lần lượt`}
      onClick={() => input.current?.click()}
    >
      <Upload />
      Nhập JSON
    </button>
  );
  const trio = (part?: "cards" | "table") => (
    <AllModes
      part={part}
      desk={plan}
      current={settings.mode}
      choose={changeMode}
      all={askAll}
      busy={busy || !!wrong.length}
      stop={page === 3 && busy ? halt : undefined}
      price={cost.paid}
    />
  );
  // Three empty cards say nothing before the first run.
  const tried = MODES.some((m) => plan.reached[m] || plan.jobs[m]);
  const handoff = source &&
    desk.kind === "plan" &&
    info.mobile &&
    desk.doc &&
    !desk.live && (
      <Dispatch
        ready={ready}
        pass={pass}
        setPass={setPass}
        top={settings.margin.top}
        own={own}
        refit={narrow}
        head={head}
        told={told}
        adjust={() => go(10)}
        recut={() => go(11)}
        source={source}
        settings={effective(settings, "plan")}
        result={toResult(desk.doc.markers)}
        notify={notify}
        inspect={(at) => {
          let left = at;
          desk.doc!.markers.forEach((m, i) => {
            const p = left >= 0 && m.items[left];
            if (p) {
              go(1);
              desk.setAt(i);
              setTimeout(() => setFocus({ key: p.key }), 60);
            }
            left -= m.items.length;
          });
        }}
      />
    );
  return (
    <div
      className={menu ? "shell menu" : "shell"}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDrag(true);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        void upload([...e.dataTransfer.files]);
      }}
    >
      <div className="backdrop" aria-hidden="true">
        <div />
        <div className="wave" />
        <Backdrop />
      </div>
      <button
        className="veil"
        aria-label="Đóng menu"
        tabIndex={-1}
        onClick={() => setMenu(false)}
      />
      <Sidebar
        page={page}
        go={go}
        dark={dark}
        toggleTheme={() => setDark(!dark)}
        menu={menu}
        closeMenu={() => setMenu(false)}
      />
      <main inert={menu}>
        <header>
          <div className="tools">
            <button
              ref={menuButton}
              className="icon menu-toggle"
              aria-controls="navigation"
              aria-expanded={menu}
              aria-label="Menu"
              onClick={() => setMenu(true)}
            >
              <Menu />
            </button>
            {page === 0 ? (
              <div className="greet">
                <img src="/ppj.png" alt="PPJ Group" width={498} height={142} />
                <div>
                  <h1>
                    {greeting(new Date().getHours())}, <b>PPJ GROUP</b>
                  </h1>
                  <p>Giác sơ đồ và lập kế hoạch cắt vải</p>
                </div>
              </div>
            ) : (
              <h1>{pages[page][0]}</h1>
            )}
          </div>
          <div className="actions">
            {openButton}
            <button
              className="btn export"
              // The ticket has a plan of its own there. This file is the desk's.
              hidden={page === 10}
              disabled={!ready}
              title={
                ready ? undefined : "Chỉ xuất được khi sơ đồ không còn lỗi"
              }
              onClick={() => void save()}
            >
              <Download />
              Xuất JSON
            </button>
          </div>
        </header>
        <input
          aria-label="Nhập mẫu cắt"
          type="file"
          multiple
          ref={input}
          hidden
          accept=".json,application/json"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            void upload(files);
          }}
        />
        {offline && (
          <div className="hint alert" role="alert">
            <AlertTriangle />
            Máy chủ chưa sẵn sàng.
            <button className="link" onClick={() => void boot()}>
              <RefreshCw />
              Thử lại
            </button>
          </div>
        )}
        {failed && (
          <div className="hint alert" role="alert">
            <AlertTriangle />
            {failed}
            <button
              className="icon push"
              aria-label="Đóng"
              onClick={() => setFailed("")}
            >
              <X />
            </button>
          </div>
        )}
        {page === 0 && (
          <Config
            {...{
              kind,
              source,
              settings,
              setSettings,
              ratio,
              proposed,
              auto,
              setAuto,
              wrong,
              onBad,
              loading,
              locked,
            }}
            setKind={(k) => {
              setKind(k);
              if (k === "marker") setAll(false);
            }}
            all={all}
            setAll={() => {
              setKind("plan");
              setAll(true);
            }}
            setRatio={(r) => {
              asked.current++;
              setRatio(r);
              setProposed(false);
            }}
            suggest={() => source && void suggest(source.data, settings)}
            suggested={advice.limits}
            beat={advice.beat}
            samples={info.samples}
            together={info.together}
            pick={(name) => void pick(name)}
            setMode={(m) => {
              setAll(false);
              changeMode(m);
            }}
            setWidth={changeWidth}
            seconds={seconds[kind]}
            setSeconds={(n) => setSeconds({ ...seconds, [kind]: n })}
            busy={busy}
            stopping={
              plan.stopping ||
              single.stopping ||
              (busy && !running && !queue.on)
            }
            run={start}
            stop={halt}
          />
        )}
        {page === 0 && queue.list.length > 0 && (
          <QueuePanel
            queue={queue}
            busy={busy || loading}
            all={all}
            together={info.together}
            mode={settings.mode}
            seconds={seconds.plan}
            spent={ran.map((m) => plan.jobs[m]!.elapsed)}
            open={(e) => void review(e)}
            save={(e) => void fetchResult(e)}
          />
        )}
        {(page < 2 ? page || !all || !running : page === 7) && source && (
          <Notices
            desk={desk}
            source={source}
            auto={auto}
            locked={locked}
            mode={settings.mode}
            stop={page === 0 ? undefined : halt}
            start={wrong.length ? undefined : start}
          />
        )}
        <motion.div
          className="flow content"
          key={page}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        >
          {page === 0 && source && all && tried && trio("cards")}
          {page === 0 && source && shown && (
            <>
              <Metrics desk={desk} />
              <Layouts
                desk={desk}
                source={source}
                settings={effective(settings, desk.kind)}
                auto={auto}
                seconds={seconds[desk.kind]}
                notify={notify}
                edit={(at) => {
                  desk.setAt(at);
                  go(1);
                }}
              >
                {handoff}
                <button
                  className="link film"
                  onClick={() => {
                    setOnSlip(false);
                    go(8);
                  }}
                >
                  <Clapperboard />
                  Xem cắt 3D
                </button>
              </Layouts>
              {desk.kind === "plan" && desk.doc && !desk.busy && (
                <>
                  <div className="duo">
                    <Compare
                      desk={plan}
                      choose={plan.setIndex}
                      open={() => go(3)}
                    />
                    <Economics
                      desk={plan}
                      order={source.data.order}
                      cost={cost}
                    />
                  </div>
                  {plan.metrics && (
                    <>
                      <PlanTable
                        metrics={plan.metrics}
                        order={source.data.order}
                      />
                      {plan.doc?.suggested && (
                        <Proposed
                          suggested={advice.limits ?? plan.doc.suggested}
                          settings={settings}
                        />
                      )}
                      {all ? (
                        trio("table")
                      ) : (
                        <Indicators metrics={plan.metrics} />
                      )}
                    </>
                  )}
                </>
              )}
            </>
          )}
          {page === 1 && source && shown && (
            <Studio
              desk={desk}
              source={source}
              settings={effective(settings, desk.kind)}
              auto={auto}
              seconds={seconds[desk.kind]}
              notify={notify}
              focus={focus}
              go={go}
            >
              {handoff}
            </Studio>
          )}
          {page === 2 && (
            <Library
              info={info}
              load={(name, text) => void read(name, text)}
              browse={() => input.current?.click()}
              locked={loading || busy}
              notify={notify}
            />
          )}
          {page === 3 && source && (
            <>
              {trio()}
              {plan.doc && (
                <>
                  <Compare
                    desk={plan}
                    choose={plan.setIndex}
                    open={() => {
                      setKind("plan");
                      go(1);
                    }}
                    wide
                  />
                  <Economics
                    desk={plan}
                    order={source.data.order}
                    cost={cost}
                  />
                </>
              )}
            </>
          )}
          {page === 4 && source && (
            <Verify
              key={source.name}
              source={source}
              settings={settings}
              markers={desk.doc && !desk.busy ? desk.doc.markers : null}
              whole={desk.kind === "plan"}
              known={ready ? desk.report : null}
            />
          )}
          {page === 5 && source && plan.doc?.suggested && plan.metrics && (
            <Report
              source={source}
              settings={effective(settings, "plan")}
              markers={plan.doc.markers}
              metrics={plan.metrics}
              suggested={plan.doc.suggested}
              title={"Phương án " + (plan.index + 1)}
            >
              {ways.done > 0 && (
                <PathTable
                  markers={plan.doc.markers}
                  found={ways}
                  sum={sumOf(plan.doc.markers, ways.ways, pace)}
                  whole={ways.done === plan.doc.markers.length}
                />
              )}
            </Report>
          )}
          {page === 9 && work && (
            <CutPath
              W={work.data.W}
              markers={work.markers}
              at={shownAt}
              setAt={useSlip ? setSlipAt : desk.setAt}
              found={ways}
              {...{ head, setHead, pace, setPace }}
              efficiency={
                useSlip ? slip.efficiency : (desk.metrics?.efficiency ?? 0)
              }
              lead={
                <>
                  {scope}
                  {!useSlip && desk.docs.length > 1 && (
                    <label>
                      <span>Phương án</span>
                      <PlanSelect desk={desk} short />
                    </label>
                  )}
                </>
              }
              film={() => go(8)}
            />
          )}
          {page === 10 && pass && ours && (
            <Replan
              plan={change}
              token={pass.token}
              mobile={info.mobile}
              blocked={running}
              watch={(to) => void watchSlip(to)}
              recut={() => go(11)}
              desk={
                source && plan.metrics && !plan.checking && !running && !making
                  ? renew
                  : undefined
              }
              foreign={
                !!source && !!prints.length && !prints.includes(pass.from ?? "")
                  ? bare(source.name)
                  : ""
              }
              confirm={(title, text, yes, go) =>
                setAsk({ title, text, yes, go })
              }
            />
          )}
          {page === 10 && !ours && plan.doc && !plan.busy && (
            <section className="glass panel blank">
              <h2>
                Kế hoạch {source && bare(source.name)}, phương án{" "}
                {plan.index + 1} chưa có phiếu cắt
              </h2>
              <p className="note">
                Phiếu cắt ghi bàn nào đã cắt, bàn nào đang cắt. Tạo phiếu trước,
                sau đó khi đơn đổi thì phần đã cắt được giữ nguyên.
              </p>
              <button
                className="btn primary"
                disabled={!plan.metrics || plan.checking || making}
                title={
                  plan.metrics
                    ? undefined
                    : "Chỉ tạo được khi kế hoạch không còn lỗi"
                }
                onClick={() => void makeTicket()}
              >
                {making && <LoaderCircle className="spin" />}
                Tạo phiếu cắt
              </button>
              {otherTickets}
            </section>
          )}
          {page === 11 && (flaws.shared || (plan.doc && !plan.busy)) && (
            <RecutPage
              key={flaws.shared ? token : "desk"}
              flaws={flaws}
              name={bare((flaws.shared && pass?.name) || source?.name || "")}
            />
          )}
          {page === 7 && source && plan.doc && (
            <Cloth
              key={source.name}
              desk={plan}
              source={source}
              settings={settings}
              own={own}
              refit={narrow}
              flaws={flaws}
              recut={() => go(11)}
            />
          )}
          {page === 8 && (useSlip || (source && desk.doc && !desk.busy)) && (
            <section className="film-page">
              <Suspense
                fallback={
                  <div className="film-wait">
                    <LoaderCircle className="spin" />
                  </div>
                }
              >
                <Player
                  key={
                    useSlip
                      ? "slip" + slip.version
                      : desk.kind + String(desk.doc!.id)
                  }
                  dark={dark}
                  first={shownAt}
                  onMarker={useSlip ? setSlipAt : desk.setAt}
                  lead={
                    <>
                      {scope}
                      {!useSlip && desk.kind === "plan" && (
                        <PlanSelect desk={desk} />
                      )}
                    </>
                  }
                  film={
                    useSlip
                      ? {
                          ...slip.work.data,
                          markers: slip.work.markers,
                          routes: routesOf(slip.work.markers, ways.ways),
                        }
                      : {
                          ...source!.data,
                          markers: desk.doc!.markers,
                          routes: routesOf(desk.doc!.markers, ways.ways),
                        }
                  }
                />
              </Suspense>
            </section>
          )}
          {page === 6 && (
            <History
              rows={rows}
              open={(id) => {
                if (busy) notify("Hãy dừng lượt hiện tại trước khi đổi sơ đồ.");
                else void reopen(id, rows);
              }}
              remove={(id) =>
                setAsk({
                  title: "Xóa lượt chạy này?",
                  text: "Các phương án của lượt này sẽ bị xóa. Tệp đã tải về vẫn còn.",
                  yes: "Xóa lượt chạy",
                  go: () =>
                    void api("jobs/" + id, undefined, "DELETE")
                      .then(list)
                      .catch((e) => notify(errorText(e))),
                })
              }
            />
          )}
          {(page < 2
            ? !source || !shown
            : page === 7
              ? !plan.doc
              : page === 3 || page === 4
                ? !source
                : page === 8
                  ? !useSlip && (!desk.doc || desk.busy)
                  : page === 9
                    ? !work
                    : page > 9
                      ? !ours && (!plan.doc || plan.busy)
                      : page === 5 && !plan.metrics) && (
            <section className="glass panel blank">
              {loading || desk.busy || (page === 9 && desk.checking) ? (
                <>
                  <LoaderCircle className="spin" />
                  <h2>
                    {desk.job?.status === "queued"
                      ? "Đang chờ tới lượt"
                      : "Đang chuẩn bị sơ đồ"}
                  </h2>
                </>
              ) : !source ? (
                <>
                  <h2>Chưa có mẫu cắt</h2>
                  <p className="note">
                    Kéo tệp JSON vào đây, hoặc chọn một tệp mẫu. Thả tối đa{" "}
                    {MOST} tệp thì phần mềm tính lần lượt từng tệp.
                  </p>
                  <div className="actions">
                    {openButton}
                    <button className="btn primary" onClick={() => go(2)}>
                      Chọn mẫu cắt
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <h2>
                    {(page === 5 && plan.doc) || (page === 9 && desk.doc)
                      ? "Kế hoạch đang có lỗi"
                      : page < 2 && kind === "marker"
                        ? "Chưa có sơ đồ"
                        : "Chưa có kế hoạch cắt"}
                  </h2>
                  {page < 2 ? (
                    <button
                      className="btn primary"
                      disabled={!!wrong.length}
                      onClick={start}
                    >
                      <Scissors />
                      Bắt đầu xếp
                    </button>
                  ) : (
                    <button
                      className="btn"
                      onClick={() => {
                        setKind("plan");
                        go(0);
                      }}
                    >
                      Mở Tổng quan
                    </button>
                  )}
                </>
              )}
              {otherTickets}
            </section>
          )}
          {page < 2 &&
            source &&
            (page === 1 || !shown || kind === "marker") && (
              <Pieces
                data={source.data}
                settings={settings}
                setAngles={setAngles}
                busy={running}
              />
            )}
        </motion.div>
      </main>
      {drag && (
        <div className="drop" onDragLeave={() => setDrag(false)}>
          Thả tệp JSON vào đây, tối đa {MOST} tệp
        </div>
      )}
      <AnimatePresence>
        {message && (
          <motion.div
            role="status"
            className="toast"
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 15 }}
          >
            {message}
            <button
              className="icon"
              aria-label="Đóng thông báo"
              onClick={() => setMessage("")}
            >
              <X />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      {ask && (
        <div className="modal">
          <section
            className="glass panel"
            role="dialog"
            aria-modal="true"
            aria-label={ask.title}
          >
            <h2>{ask.title}</h2>
            <p className="note">{ask.text}</p>
            <div className="actions">
              <button
                className="btn"
                autoFocus
                onClick={() => setAsk(undefined)}
              >
                Hủy
              </button>
              <button
                className="btn stop"
                onClick={() => {
                  setAsk(undefined);
                  ask.go();
                }}
              >
                {ask.yes}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

/** The same hours as in the phone app, mobile/src/lib/model.ts. */
const greeting = (hour: number) =>
  hour < 5 || hour >= 18
    ? "Chào buổi tối"
    : hour < 11
      ? "Chào buổi sáng"
      : hour < 14
        ? "Chào buổi trưa"
        : "Chào buổi chiều";

/** What is running, and what the user should know about the result. */
function Notices({
  desk,
  source,
  auto,
  locked,
  mode,
  stop,
  start,
}: {
  desk: Desk;
  source: Source;
  auto: boolean;
  locked: boolean;
  mode: Mode;
  /** Only where the setup strip with its own button is not on the page. */
  stop?: () => void;
  start?: () => void;
}) {
  const { job, doc } = desk;
  if (desk.busy && job) {
    const done = job.steps.filter((s) => ["done", "fail"].includes(s.state)),
      now = job.steps.find((s) => s.state === "run");
    return (
      <div className="progress" role="status">
        <LoaderCircle className="spin" />
        {job.status === "queued"
          ? "Đang chờ tới lượt"
          : now
            ? "Đang giác " + ratioText(now.ratio)
            : "Đang giác " + ratioText(job.ratio ?? {})}
        {job.kind === "plan" && job.steps.length > 0 && (
          <span>
            {Math.min(done.length + 1, job.steps.length)}/{job.steps.length}{" "}
            lượt
          </span>
        )}
        <div>
          <i
            style={{
              width: Math.min(100, (100 * job.elapsed) / job.seconds) + "%",
            }}
          />
        </div>
        <span>
          {modes[mode][0]} · {fmt(job.elapsed)} / {fmt(job.seconds)} giây
        </span>
        {stop && (
          <button className="link stop" disabled={desk.stopping} onClick={stop}>
            Dừng xếp
          </button>
        )}
      </div>
    );
  }
  return (
    <>
      {desk.error && (
        <p className="hint alert" role="alert">
          <AlertTriangle />
          {desk.error}
        </p>
      )}
      {job?.status === "stopped" && !desk.error && doc && (
        <p className="hint">
          Đã dừng. Đang hiện kết quả tốt nhất tìm được trước lúc dừng.
        </p>
      )}
      {source.note && !doc && <p className="hint">{source.note}</p>}
      {desk.stale && !auto && (
        <p className="hint">
          {desk.report?.errors.length
            ? "Thiết lập đã đổi, sơ đồ hiện tại không còn phù hợp."
            : "Thiết lập đã đổi. Sơ đồ hiện tại vẫn hợp lệ."}{" "}
          <button className="link" disabled={!start} onClick={start}>
            {locked ? "Xếp lại, giữ mảnh khóa" : "Tính lại"}
          </button>
        </p>
      )}
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <MotionConfig reducedMotion="user">
    <App />
  </MotionConfig>,
);

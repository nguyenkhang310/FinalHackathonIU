import { createRoot } from "react-dom/client";
import {
  lazy,
  type ComponentProps,
  Suspense,
  useCallback,
  useEffect,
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
  bare,
  defaults,
  download,
  errorText,
  fmt,
  modes,
  ratioText,
  toResult,
  type Info,
  type Input,
  type Job,
  type Mode,
  type Ratio,
  type Row,
  type Settings,
  type Source,
  sizesOf,
} from "./domain";
import { pages, Sidebar } from "./Sidebar";
import { Cloth } from "./Cloth";
import { Config, type Kind } from "./Config";
import { Studio } from "./Studio";
import { Dispatch, type Pass } from "./Dispatch";
import { Layouts, Modes, PlanSelect } from "./Overview";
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
  Verify,
} from "./Panels";
import { Report } from "./Report";
import { effective, useDesk, type Desk } from "./useDesk";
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

function App() {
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
    }),
    [rows, setRows] = useState<Row[]>([]),
    [source, setSource] = useState<Source>(),
    [settings, setSettings] = useState<Settings>(defaults),
    [ratio, setRatio] = useState<Ratio>({}),
    [proposed, setProposed] = useState(false),
    [kind, setKind] = useState<Kind>("plan"),
    [seconds, setSeconds] = useState({ plan: 585, marker: 20 }),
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
  // Comparing plans and the report always speak about the whole order.
  const desk = kind === "marker" && ![3, 5, 7].includes(page) ? single : plan;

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
        notify(errorText(e));
      }
    },
    [notify],
  );

  const latest = useRef(settings);
  latest.current = settings;

  // --- Input files
  async function read(name: string, text: string, file?: Source["file"]) {
    setLoading(true);
    setFailed("");
    try {
      if (/"placements"\s*:/.test(text) && !/"pieces"\s*:/.test(text))
        throw Error(
          "Đây là tệp kết quả, chưa phải tệp đề. Mở tệp này ở mục Kiểm tra.",
        );
      const out = await api<{ data: Input; note: string }>("inspect", { text });
      plan.clear();
      single.clear();
      // Keep what was typed in the strip while the file was opening.
      const next = { ...latest.current, angles: {} };
      setSettings(next);
      setSource({ name, data: out.data, note: out.note, file });
      setWrong([]);
      if (page > 1) go(0);
      await suggest(out.data, next);
    } catch (e) {
      setFailed(name + ": " + errorText(e));
    } finally {
      setLoading(false);
    }
  }
  /** The same pieces and order on another cloth. The name says so, also on what is
   * exported, because such a result does not answer the file any more. */
  function changeWidth(W: number) {
    if (!source) return;
    const file = source.file ?? { name: source.name, W: source.data.W };
    const text = JSON.stringify({ ...source.data, W });
    if (W === file.W) return void read(file.name, text);
    void read(`${bare(file.name)} khổ thử ${W}.json`, text, file);
  }
  // --- Rotation modes. Each keeps its own result.
  const [tour, setTour] = useState<{ now: Mode | null; left: Mode[] } | null>(
    null,
  );
  const running = plan.busy || single.busy || !!tour;
  function changeMode(mode: Mode) {
    if (mode === settings.mode) return;
    plan.swap(mode);
    single.swap(mode);
    setSettings({ ...settings, mode });
  }
  /** All three modes on the same order, then the one that needs least cloth. */
  function runAll() {
    setKind("plan");
    setTour({ now: null, left: Object.keys(modes) as Mode[] });
  }
  useEffect(() => {
    if (!tour || plan.busy || !plan.settled) return;
    if (tour.now) {
      if (plan.job?.status === "stopped") return setTour(null);
      // Not started yet: the settings of this mode have just arrived.
      if (!plan.job) return void plan.launch(seconds.plan);
    }
    const [next, ...left] = tour.left;
    if (next) {
      setTour({ now: next, left });
      if (next !== settings.mode) changeMode(next);
      else void plan.launch(seconds.plan);
      return;
    }
    setTour(null);
    const list = (Object.keys(modes) as Mode[]).filter((m) => plan.reached[m]);
    if (!list.length) return;
    const best = list.reduce((a, b) =>
      plan.reached[b]!.fabric < plan.reached[a]!.fabric ? b : a,
    );
    changeMode(best);
    notify(
      `Chế độ ${modes[best][0]} ít tốn vải nhất, hiệu suất ${fmt(plan.reached[best]!.efficiency, 2)}%.`,
    );
  });
  const halt = () => {
    setTour(null);
    void desk.stop();
  };
  async function upload(f: File) {
    if (running) {
      notify("Hãy dừng lượt hiện tại trước khi mở tệp khác.");
      return;
    }
    if (f.size > 30 * 1024 * 1024) {
      setFailed("Tệp vượt quá 30 MB.");
      return;
    }
    await read(f.name, await f.text());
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
  async function reopen(id: string) {
    setLoading(true);
    try {
      const job = await api<Job>("jobs/" + id);
      const saved = job.settings!;
      plan.clear();
      single.clear();
      setSource({ name: job.name, data: job.data!, note: "" });
      setSettings(saved);
      setProposed(false);
      asked.current++;
      if (job.ratio) setRatio(job.ratio);
      else void suggest(job.data!, saved);
      setKind(job.kind);
      go(0);
      const at = job.kind === "plan" ? plan : single;
      void at.open(job, { name: job.name, data: job.data!, note: "" });
    } catch (e) {
      notify(errorText(e));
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
      if (key !== null) {
        url.searchParams.delete("sample");
        window.history.replaceState(window.history.state, "", url);
        if (out.samples.includes(key)) await pick(key);
        else {
          go(2);
          notify("Không tìm thấy mẫu trong thư viện.");
        }
      } else if (out.jobs.length && !source) await reopen(out.jobs[0].id);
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
    if (!plan.docs.some((d) => d.past.length)) return runAll();
    setAsk({
      title: "Tính cả 3 chế độ?",
      text: "Các sơ đồ đang chỉnh tay sẽ được thay bằng kết quả mới.",
      yes: "Tính cả 3 chế độ",
      go: runAll,
    });
  }
  // Settings changed and the user asked for automatic nesting.
  const go_ = useRef(run);
  go_.current = run;
  const waits = auto && !tour && desk.stale && !wrong.length;
  useEffect(() => {
    if (!waits) return;
    const timer = setTimeout(() => go_.current(), 900);
    return () => clearTimeout(timer);
  }, [waits, desk.made, desk.kind]);

  // --- Cloth narrower than the order says: a wider top margin, then nest again.
  const [trim, setTrim] = useState({ top: 0, by: 0 }),
    [refit, setRefit] = useState(false),
    [pass, setPass] = useState<Pass | null>(null);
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
    try {
      const text = await apiText("export", {
        data: source.data,
        settings: effective(settings, desk.kind),
        result: toResult(desk.doc.markers),
        whole: desk.kind === "plan",
      });
      const tail = desk.kind === "plan" ? "-ket-qua" : "-so-do";
      download(bare(source.name) + tail + ".json", text);
      notify("Tệp đã được đọc lại, kiểm tra và tải về.");
    } catch (e) {
      notify(errorText(e));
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
  const setAngles = (angles: Record<string, number>) =>
    setSettings({ ...settings, angles });
  const shown = desk.doc || desk.live;
  const openButton = (
    <button
      className="btn"
      disabled={loading || running}
      onClick={() => input.current?.click()}
    >
      <Upload />
      Nhập JSON
    </button>
  );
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
        if (e.dataTransfer.files[0]) void upload(e.dataTransfer.files[0]);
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
          ref={input}
          hidden
          accept=".json,application/json"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void upload(f);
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
              setKind,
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
            setRatio={(r) => {
              asked.current++;
              setRatio(r);
              setProposed(false);
            }}
            suggest={() => source && void suggest(source.data, settings)}
            suggested={plan.doc?.suggested ?? null}
            samples={info.samples}
            pick={(name) => void pick(name)}
            setMode={changeMode}
            setWidth={changeWidth}
            seconds={seconds[kind]}
            setSeconds={(n) => setSeconds({ ...seconds, [kind]: n })}
            busy={running}
            stopping={desk.stopping}
            run={start}
            stop={halt}
          />
        )}
        {(page < 2 || page === 7 || (page === 3 && running)) && source && (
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
                <button className="link film" onClick={() => go(8)}>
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
                    <Economics desk={plan} order={source.data.order} />
                  </div>
                  {plan.metrics && (
                    <>
                      <PlanTable
                        metrics={plan.metrics}
                        order={source.data.order}
                      />
                      {plan.doc?.suggested && (
                        <Proposed
                          suggested={plan.doc.suggested}
                          settings={settings}
                        />
                      )}
                      <Indicators metrics={plan.metrics} />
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
              locked={loading || running}
              notify={notify}
            />
          )}
          {page === 3 && source && (
            <>
              <Modes
                current={settings.mode}
                reached={plan.reached}
                busy={running || !!wrong.length}
                choose={changeMode}
                all={askAll}
              />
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
                  <Economics desk={plan} order={source.data.order} />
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
            />
          )}
          {page === 8 && source && desk.doc && !desk.busy && (
            <section className="film-page">
              <Suspense
                fallback={
                  <div className="film-wait">
                    <LoaderCircle className="spin" />
                  </div>
                }
              >
                <Player
                  key={desk.kind + desk.doc.id}
                  dark={dark}
                  first={desk.at}
                  onMarker={desk.setAt}
                  lead={desk.kind === "plan" && <PlanSelect desk={desk} />}
                  film={{ ...source.data, markers: desk.doc.markers }}
                />
              </Suspense>
            </section>
          )}
          {page === 6 && (
            <History
              rows={rows}
              open={(id) => {
                if (running)
                  notify("Hãy dừng lượt hiện tại trước khi đổi sơ đồ.");
                else void reopen(id);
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
                  ? !desk.doc || desk.busy
                  : page === 5 && !plan.metrics) && (
            <section className="glass panel blank">
              {loading || desk.busy ? (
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
                    Kéo tệp JSON vào đây, hoặc chọn một tệp mẫu.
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
                    {page === 5 && plan.doc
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
          Thả tệp JSON vào đây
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

const greeting = (hour: number) =>
  hour < 11
    ? "Chào buổi sáng"
    : hour < 13
      ? "Chào buổi trưa"
      : hour < 18
        ? "Chào buổi chiều"
        : "Chào buổi tối";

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

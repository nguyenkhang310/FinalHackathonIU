import { createRoot } from "react-dom/client";
import { useCallback, useEffect, useRef, useState } from "react";
import { motion, MotionConfig, AnimatePresence } from "motion/react";
import {
  AlertTriangle,
  Box,
  Download,
  Info as InfoIcon,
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
  ratioText,
  toResult,
  type Info,
  type Input,
  type Job,
  type Ratio,
  type Row,
  type Settings,
  type Source,
} from "./domain";
import { pages, Sidebar } from "./Sidebar";
import { Config, type Kind } from "./Config";
import { Studio } from "./Studio";
import { Dispatch } from "./Dispatch";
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
import "./styles.css";
import "./final.css";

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
    [seconds, setSeconds] = useState({ plan: 60, marker: 20 }),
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
  const desk = kind === "marker" && page !== 3 && page !== 5 ? single : plan;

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
        setRatio(data.order.S ? { S: 1 } : {});
        setProposed(false);
        notify(errorText(e));
      }
    },
    [notify],
  );

  const latest = useRef(settings);
  latest.current = settings;

  // --- Input files
  async function read(name: string, text: string) {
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
      setSource({ name, data: out.data, note: out.note });
      setWrong([]);
      if (page > 1) go(0);
      await suggest(out.data, next);
    } catch (e) {
      setFailed(name + ": " + errorText(e));
    } finally {
      setLoading(false);
    }
  }
  const running = plan.busy || single.busy;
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
  // Settings changed and the user asked for automatic nesting.
  const go_ = useRef(run);
  go_.current = run;
  const waits = auto && desk.stale && !wrong.length;
  useEffect(() => {
    if (!waits) return;
    const timer = setTimeout(() => go_.current(), 900);
    return () => clearTimeout(timer);
  }, [waits, desk.made, desk.kind]);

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
            <h1>{pages[page][0]}</h1>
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
        {page < 2 && (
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
            seconds={seconds[kind]}
            setSeconds={(n) => setSeconds({ ...seconds, [kind]: n })}
            busy={desk.busy}
            stopping={desk.stopping}
            run={start}
            stop={() => void desk.stop()}
            library={() => go(2)}
          />
        )}
        {page < 2 && source && (
          <Notices desk={desk} source={source} auto={auto} locked={locked} />
        )}
        <motion.div
          className="flow content"
          key={page}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        >
          {page < 2 && source && shown && (
            <>
              <Metrics desk={desk} />
              <Studio
                desk={desk}
                source={source}
                settings={effective(settings, desk.kind)}
                auto={auto}
                seconds={seconds[desk.kind]}
                notify={notify}
                focus={focus}
                page={page}
                go={go}
              >
                {desk.kind === "plan" && info.mobile && ready && desk.doc && (
                  <Dispatch
                    key={desk.doc.id}
                    source={source}
                    settings={effective(settings, "plan")}
                    result={toResult(desk.doc.markers)}
                    notify={notify}
                    inspect={(at) => {
                      let left = at;
                      desk.doc!.markers.forEach((m, i) => {
                        const p = left >= 0 && m.items[left];
                        if (p) {
                          desk.setAt(i);
                          setTimeout(() => setFocus({ key: p.key }), 60);
                        }
                        left -= m.items.length;
                      });
                    }}
                  />
                )}
              </Studio>
              {page === 0 && desk.kind === "plan" && desk.doc && !desk.live && (
                <>
                  <div className="duo">
                    <Compare
                      desk={plan}
                      choose={plan.setIndex}
                      onExpand={() => go(3)}
                    />
                    <Economics desk={plan} order={source.data.order} />
                  </div>
                  {plan.metrics && (
                    <>
                      <PlanTable
                        metrics={plan.metrics}
                        order={source.data.order}
                        current={plan.at}
                        choose={plan.setAt}
                      />
                      <div className="duo">
                        <Indicators metrics={plan.metrics} />
                        {plan.doc?.suggested && (
                          <Proposed
                            suggested={plan.doc.suggested}
                            settings={settings}
                          />
                        )}
                      </div>
                    </>
                  )}
                </>
              )}
            </>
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
          {page === 3 && source && plan.doc && (
            <>
              <Compare
                desk={plan}
                choose={(i) => {
                  setKind("plan");
                  plan.setIndex(i);
                  go(1);
                }}
                wide
              />
              <Economics desk={plan} order={source.data.order} />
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
            : page === 3
              ? !plan.doc
              : page === 4
                ? !source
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
                  <Box />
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
                  <Box />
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
                busy={desk.busy}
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

/** What is running, and what the user should know about the result. */
function Notices({
  desk,
  source,
  auto,
  locked,
}: {
  desk: Desk;
  source: Source;
  auto: boolean;
  locked: boolean;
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
          {fmt(job.elapsed)} / {fmt(job.seconds)} giây
        </span>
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
          <InfoIcon />
          Đã dừng. Đang hiện kết quả tốt nhất tìm được trước lúc dừng.
        </p>
      )}
      {source.note && !doc && (
        <p className="hint">
          <InfoIcon />
          {source.note}
        </p>
      )}
      {desk.stale && !auto && (
        <p className="hint">
          <InfoIcon />
          {desk.report?.errors.length
            ? "Thiết lập đã đổi, sơ đồ hiện tại không còn phù hợp."
            : "Thiết lập đã đổi. Sơ đồ hiện tại vẫn hợp lệ."}{" "}
          Chọn {locked ? "Xếp lại" : "Tối ưu"} để cập nhật.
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

import { createRoot } from "react-dom/client";
import { useCallback, useEffect, useRef, useState } from "react";
import { motion, MotionConfig, AnimatePresence } from "motion/react";
import {
  AlertTriangle,
  Download,
  FileText,
  FolderOpen,
  Info as InfoIcon,
  LoaderCircle,
  Menu,
  RefreshCw,
  Shapes,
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
  total,
  type Info,
  type Input,
  type Job,
  type Ratio,
  type Row,
  type Settings,
  type Source,
} from "./domain";
import { pages, Sidebar } from "./Sidebar";
import { AUTO, Files, Modal, Pieces, Setup } from "./Setup";
import { Studio } from "./Studio";
import { Dispatch } from "./Dispatch";
import { Indicators, PlanTable, Proposed, Steps } from "./Tables";
import { History, Report, Verify } from "./Pages";
import { effective, useDesk, type Desk } from "./useDesk";
import "./styles.css";
import "./studio.css";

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
    [seconds, setSeconds] = useState({ plan: 60, marker: 20 }),
    [auto, setAuto] = useState(false),
    [wrong, setWrong] = useState<string[]>([]);
  const [loading, setLoading] = useState(true),
    [offline, setOffline] = useState(false),
    [message, setMessage] = useState(""),
    [failed, setFailed] = useState(""),
    [files, showFiles] = useState(false),
    [drag, setDrag] = useState(false),
    [ask, setAsk] = useState<{ text: string; yes: string; go: () => void }>(),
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
  const desk = page === 1 ? single : plan;

  function go(i: number) {
    setPage(i);
    setMenu(false);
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

  // --- Input files
  async function read(name: string, text: string) {
    setLoading(true);
    setFailed("");
    try {
      if (/"placements"\s*:/.test(text) && !/"pieces"\s*:/.test(text))
        throw Error(
          "Đây là tệp kết quả, chưa phải tệp đề. Mở tệp này ở mục Kiểm tra tệp.",
        );
      const out = await api<{ data: Input; note: string }>("inspect", { text });
      const next = { ...settings, angles: {} };
      plan.clear();
      single.clear();
      setSettings(next);
      setSource({ name, data: out.data, note: out.note });
      showFiles(false);
      if (page > 1) go(0);
      await suggest(out.data, next);
    } catch (e) {
      setFailed(name + ": " + errorText(e));
    } finally {
      setLoading(false);
    }
  }
  async function upload(f: File) {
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
      go(job.kind === "plan" ? 0 : 1);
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
      if (out.jobs.length && !source) await reopen(out.jobs[0].id);
    } catch {
      setOffline(true);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => void boot(), []);
  useEffect(() => {
    if (page === 4) list().catch((e) => notify(errorText(e)));
  }, [page, plan.busy, single.busy, list, notify]);

  /** Nest again. A plan with locked pieces keeps its markers and its locks. */
  function run(fresh = false) {
    const { doc } = desk,
      time = seconds[desk.kind];
    if (desk.kind === "marker")
      return void desk.launch(time, doc ? { doc: doc.id, markers: [0] } : null);
    const locked = doc?.markers.some((m) => m.items.some((p) => p.lock));
    if (doc && locked && !fresh)
      return void desk.launch(Math.min(time, 20), {
        doc: doc.id,
        markers: doc.markers.map((_, i) => i),
      });
    void desk.launch(time);
  }
  function start() {
    const edited = plan.docs.some((d) => d.past.length);
    if (desk.kind === "plan" && edited)
      setAsk({
        text:
          "Tính kế hoạch mới sẽ thay các sơ đồ đang chỉnh tay. " +
          "Muốn giữ mảnh đã khóa, dùng nút Giác lại phần còn lại dưới sơ đồ.",
        yes: "Tính kế hoạch mới",
        go: () => run(true),
      });
    else run(true);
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
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    mobile.addEventListener("change", close);
    window.addEventListener("keydown", key);
    return () => {
      mobile.removeEventListener("change", close);
      window.removeEventListener("keydown", key);
      trigger?.focus({ preventScroll: true });
    };
  }, [menu]);

  const ready = !!desk.metrics && !desk.busy && !desk.checking;
  const chooser = (
    <Files
      samples={info.samples}
      busy={loading}
      browse={() => input.current?.click()}
      pick={(s) => void pick(s)}
    />
  );
  const alert = (text: string) => (
    <p className="hint alert" role="alert">
      <AlertTriangle />
      {text}
    </p>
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
            <button className="btn" onClick={() => showFiles(true)}>
              <FolderOpen />
              Mở tệp
            </button>
            {page < 3 && source && desk.doc && (
              <>
                {page === 0 && info.mobile && ready && (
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
                {page === 0 && (
                  <button
                    className="btn"
                    disabled={!ready}
                    onClick={() => go(2)}
                  >
                    <FileText />
                    Báo cáo
                  </button>
                )}
                <button
                  className="btn export"
                  disabled={!ready}
                  title={
                    ready ? undefined : "Chỉ tải được khi sơ đồ không còn lỗi"
                  }
                  onClick={() => void save()}
                >
                  <Download />
                  Tải JSON
                </button>
              </>
            )}
          </div>
        </header>
        <input
          aria-label="Tệp đề JSON"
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
            Chưa kết nối được máy chủ.
            <button className="link" onClick={() => void boot()}>
              <RefreshCw />
              Thử lại
            </button>
          </div>
        )}
        {failed && !files && (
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
        {page < 2 && source && (
          <Setup
            key={desk.kind}
            {...{
              source,
              settings,
              setSettings,
              ratio,
              proposed,
              auto,
              setAuto,
              wrong,
              onBad,
            }}
            kind={desk.kind}
            setRatio={(r) => {
              asked.current++;
              setRatio(r);
              setProposed(false);
            }}
            suggest={() => void suggest(source.data, settings)}
            suggested={plan.doc?.suggested ?? null}
            seconds={seconds[desk.kind]}
            setSeconds={(n) => setSeconds({ ...seconds, [desk.kind]: n })}
            busy={desk.busy}
            stopping={desk.stopping}
            run={start}
            stop={() => void desk.stop()}
            openFiles={() => showFiles(true)}
            setAngles={(angles) => setSettings({ ...settings, angles })}
          />
        )}
        {page < 2 && source && (
          <Notices desk={desk} source={source} auto={auto} run={run} />
        )}
        <motion.div
          className="flow content"
          key={page}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        >
          {page < 2 && !source && (
            <section className="glass panel start">
              {loading && !info.samples.length ? (
                <div className="blank">
                  <LoaderCircle className="spin" />
                  <h2>Đang mở</h2>
                </div>
              ) : (
                <>
                  <Steps />
                  {chooser}
                </>
              )}
            </section>
          )}
          {page < 2 && source && (
            <>
              {page === 0 ? <Plans desk={plan} /> : <Single desk={single} />}
              {(desk.doc || desk.live) && (
                <Studio
                  desk={desk}
                  source={source}
                  settings={effective(settings, desk.kind)}
                  auto={auto}
                  seconds={seconds[desk.kind]}
                  notify={notify}
                  focus={focus}
                />
              )}
              {!desk.doc && !desk.live && desk.busy && (
                <section className="glass panel">
                  <div className="skeleton">
                    <LoaderCircle className="spin" />
                    {desk.job?.status === "queued"
                      ? "Đang chờ tới lượt"
                      : "Đang xếp sơ đồ đầu tiên"}
                  </div>
                </section>
              )}
              {page === 0 && plan.metrics && !plan.busy && (
                <div className="results">
                  <PlanTable
                    metrics={plan.metrics}
                    order={source.data.order}
                    current={plan.at}
                    choose={(i) => {
                      plan.setAt(i);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                  />
                  {plan.doc?.suggested && (
                    <Proposed
                      suggested={plan.doc.suggested}
                      settings={settings}
                    />
                  )}
                  <Indicators metrics={plan.metrics} />
                </div>
              )}
              {!desk.doc && !desk.busy && (
                <section className="glass panel">
                  <h2>
                    <Shapes />
                    Bộ rập
                  </h2>
                  <Pieces
                    source={source}
                    settings={settings}
                    setAngles={(angles) => setSettings({ ...settings, angles })}
                  />
                </section>
              )}
            </>
          )}
          {page === 2 &&
            (source && plan.doc?.suggested && plan.metrics && !plan.busy ? (
              <Report
                source={source}
                settings={effective(settings, "plan")}
                markers={plan.doc.markers}
                metrics={plan.metrics}
                suggested={plan.doc.suggested}
                title={"Phương án " + (plan.index + 1)}
              />
            ) : (
              <section className="glass panel blank">
                <FileText />
                <h2>
                  {plan.busy
                    ? "Đang tính kế hoạch"
                    : plan.doc
                      ? "Kế hoạch đang có lỗi"
                      : "Chưa có kế hoạch cắt"}
                </h2>
                <button className="btn" onClick={() => go(0)}>
                  Mở Kế hoạch cắt
                </button>
              </section>
            ))}
          {page === 3 &&
            (source ? (
              <Verify key={source.name} source={source} settings={settings} />
            ) : (
              <section className="glass panel start">
                <p className="note">
                  Mở tệp đề trước, rồi chọn tệp kết quả cần đối chiếu.
                </p>
                {chooser}
              </section>
            ))}
          {page === 4 && (
            <History
              rows={rows}
              open={(id) => void reopen(id)}
              remove={(id) =>
                setAsk({
                  text: "Xóa lượt tính này khỏi lịch sử? Tệp đã tải về vẫn còn.",
                  yes: "Xóa lượt tính",
                  go: () =>
                    void api("jobs/" + id, undefined, "DELETE")
                      .then(list)
                      .catch((e) => notify(errorText(e))),
                })
              }
            />
          )}
        </motion.div>
      </main>
      {files && (
        <Modal
          wide
          title={
            <>
              <FolderOpen />
              Mở tệp đề
            </>
          }
          close={() => {
            showFiles(false);
            setFailed("");
          }}
        >
          {failed && alert(failed)}
          {chooser}
        </Modal>
      )}
      {ask && (
        <Modal title={ask.yes} close={() => setAsk(undefined)}>
          <p className="note">{ask.text}</p>
          <div className="actions">
            <button className="btn" onClick={() => setAsk(undefined)}>
              Hủy
            </button>
            <button
              className="btn primary"
              onClick={() => {
                setAsk(undefined);
                ask.go();
              }}
            >
              {ask.yes}
            </button>
          </div>
        </Modal>
      )}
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
    </div>
  );
}

/** What is running, and what the user should know about the result. */
function Notices({
  desk,
  source,
  auto,
  run,
}: {
  desk: Desk;
  source: Source;
  auto: boolean;
  run: () => void;
}) {
  const { job, doc } = desk;
  if (desk.busy && job) {
    const done = job.steps.filter((s) => ["done", "fail"].includes(s.state)),
      now = job.steps.find((s) => s.state === "run");
    return (
      <div className="progress" role="status">
        <LoaderCircle className="spin" />
        <b>
          {job.status === "queued"
            ? "Đang chờ tới lượt"
            : job.kind === "plan"
              ? `Đang giác sơ đồ ${Math.min(done.length + 1, job.steps.length)}/${job.steps.length}`
              : "Đang giác " + ratioText(job.ratio ?? {})}
        </b>
        {now && (
          <span className="soft">
            {ratioText(now.ratio)}
            {now.efficiency !== null && ` · ${fmt(now.efficiency, 2)}%`}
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
      {desk.note && (
        <p className="hint">
          <InfoIcon />
          {desk.note}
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
            : "Thiết lập đã đổi. Sơ đồ hiện tại vẫn hợp lệ."}
          <button className="link" onClick={run}>
            <RefreshCw />
            Giác lại theo thiết lập mới
          </button>
        </p>
      )}
    </>
  );
}

/** The plans side by side. The most efficient one comes first. */
function Plans({ desk }: { desk: Desk }) {
  if (!desk.docs.length || desk.live) return null;
  const best = desk.docs.reduce(
    (at, d, i) =>
      (d.report?.metrics?.efficiency ?? -1) >
      (desk.docs[at].report?.metrics?.efficiency ?? -1) + 1e-9
        ? i
        : at,
    0,
  );
  return (
    <section className="stats plans" aria-label="Các phương án">
      <div className="plan-list" role="radiogroup" aria-label="Chọn phương án">
        {desk.docs.map((d, i) => {
          const m = d.report?.metrics;
          return (
            <button
              key={d.id}
              role="radio"
              aria-checked={i === desk.index}
              disabled={desk.busy}
              className="stat"
              onClick={() => desk.setIndex(i)}
            >
              <span className="name">
                Phương án {i + 1}
                {i === best && m && (
                  <span className="chip auto" title="Hiệu suất cao nhất">
                    {AUTO}
                  </span>
                )}
              </span>
              <span className="value">
                {m ? fmt(m.efficiency, 2) : "—"}
                <em>%</em>
              </span>
              <span className="more">
                {m
                  ? `${fmt(m.fabric, 2)} m vải · ${m.marker_count} sơ đồ · ${m.spread_count} bàn trải`
                  : d.report
                    ? `Có ${d.report.errors.length} lỗi`
                    : "Đang kiểm tra"}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
function Single({ desk }: { desk: Desk }) {
  const live = desk.busy ? desk.job?.live : null,
    m = desk.report?.markers[0];
  if (!live && !m) return null;
  const valid = live || desk.metrics;
  const rows = [
    ["Chiều dài sơ đồ", fmt(live ? live.length / 1000 : m!.length, 3), "m"],
    [
      "Hiệu suất",
      valid ? fmt(live ? live.efficiency : m!.efficiency, 2) : "—",
      "%",
    ],
    [
      "Số bộ trên sơ đồ",
      fmt(total(live ? live.ratio : (desk.marker?.ratio ?? {}))),
      "bộ",
    ],
    [
      "Thời gian xử lý",
      fmt(live ? desk.job!.elapsed / 60 : (desk.doc?.minutes ?? 0), 2),
      "phút",
    ],
  ];
  return (
    <section className="stats" aria-label="Kết quả giác sơ đồ">
      <dl>
        {rows.map(([label, value, unit]) => (
          <div className="stat" key={label}>
            <dt>{label}</dt>
            <dd>
              {value}
              <span>{unit}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
createRoot(document.getElementById("root")!).render(
  <MotionConfig reducedMotion="user">
    <App />
  </MotionConfig>,
);

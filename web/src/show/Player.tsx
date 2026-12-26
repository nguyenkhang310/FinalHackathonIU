// The 3D view with its controls. Used by the web page and by the phone app.
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  Expand,
  LoaderCircle,
  Minus,
  Palette,
  Pause,
  Play as PlayIcon,
  Plus,
  RotateCcw,
  Shrink,
  Video,
} from "lucide-react";
import { fmt, ratioText, tint } from "../domain";
import { swatches } from "./fabric";
import { borrow, calm, kitsOf, playOf, prepare, type Film } from "./keep";
import {
  beginOf,
  central,
  phases,
  total,
  type Hit,
  type Stage,
  type Tick,
  type View,
} from "./stage";

const speeds = [1, 2, 0.5];
/** Makes the scene ready before somebody opens it. */
export const warm = (film: Film, dark: boolean, at: number) =>
  void prepare(film, dark, at, swatches[0]);

export default function Player({
  film,
  dark,
  first = 0,
  onMarker,
  lead,
}: {
  film: Film;
  dark: boolean;
  first?: number;
  /** Tells the flat drawing which marker is on the table. */
  onMarker?: (at: number) => void;
  /** Stands before the choices of the player. */
  lead?: ReactNode;
}) {
  const [at, setAt] = useState(first),
    [spread, setSpread] = useState(0),
    [kit, setKit] = useState<number | null>(null),
    [cloth, setCloth] = useState(0),
    [colours, setColours] = useState(true),
    [open, setOpen] = useState(0),
    [burst, setBurst] = useState(0),
    [speed, setSpeed] = useState(0),
    [old, setOld] = useState(false),
    [full, setFull] = useState(false),
    [hit, setHit] = useState<Hit>(null),
    [broken, setBroken] = useState(false),
    [ready, setReady] = useState(false),
    [scene, setScene] = useState<Stage | null>(null),
    [losses, setLosses] = useState(0),
    [tick, setTick] = useState<Tick>({
      t: 0,
      phase: 0,
      playing: false,
      view: "auto",
      label: "",
    });
  const home = useRef<HTMLDivElement>(null),
    root = useRef<HTMLDivElement>(null),
    stage = useRef<Stage>(null),
    begun = useRef(false);

  const marker = film.markers[at] ?? film.markers[0],
    layers = marker.spreads[spread] ?? marker.spreads[0];
  const kits = useMemo(() => kitsOf(marker.items), [marker]);
  const way = film.routes?.[marker.marker_id];
  const chosen = kit !== null && kits.has(kit) ? kit : central(marker.items);

  // The stage stays when this view is left. Another theme needs another one.
  useEffect(() => {
    let gone = false,
      s: Stage | null = null,
      watch: ResizeObserver | null = null;
    setReady(false);
    borrow(dark)
      .then((next) => {
        if (gone) return;
        s = stage.current = next;
        s.wake(home.current!);
        s.onLost = () => setLosses((n) => n + 1);
        s.onTick = setTick;
        s.onHover = setHit;
        s.onKit = setKit;
        const box = home.current!.parentElement!;
        const fit = () => s!.resize(box.clientWidth, box.clientHeight);
        fit();
        watch = new ResizeObserver(fit);
        watch.observe(box);
        setScene(s);
      })
      .catch(() => !gone && setBroken(true));
    return () => {
      gone = true;
      watch?.disconnect();
      s?.sleep();
      stage.current = null;
      setScene(null);
    };
  }, [dark, losses]);
  useEffect(() => {
    const s = scene;
    if (!s) return;
    s.load(
      playOf(film, film.markers.indexOf(marker), layers, old),
      swatches[cloth],
      chosen,
    );
    s.colours(colours);
    s.open = open;
    s.burst = burst;
    s.speed = speeds[speed];
    if (begun.current) s.seek(tick.t);
    s.settle();
    // Another theme brings a new stage, which goes on where the old one was.
    // The clock starts when the first picture is on the screen, not before.
    const run = begun.current ? tick.playing : !calm();
    begun.current = true;
    s.onDrawn = () => {
      s.onDrawn = undefined;
      setReady(true);
      if (run) s.set(true);
    };
    // The other choices have their own effects and do not rebuild the table.
  }, [film.markers, film.pieces, marker, layers, scene]);
  // Another way of the knife leaves the table and the clock as they are.
  useEffect(() => {
    stage.current?.load(
      playOf(film, film.markers.indexOf(marker), layers, old),
      swatches[cloth],
      chosen,
    );
  }, [old, way]);
  useEffect(() => stage.current?.choose(chosen), [chosen]);
  useEffect(() => stage.current?.wear(swatches[cloth]), [cloth]);
  useEffect(() => stage.current?.colours(colours), [colours]);
  useEffect(() => {
    if (!stage.current) return;
    stage.current.open = open;
    stage.current.seek(tick.t);
  }, [open]);
  useEffect(() => {
    if (stage.current) stage.current.speed = speeds[speed];
  }, [speed]);
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === root.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  const go = (i: number) => {
    stage.current?.seek(beginOf(i));
    stage.current?.set(!calm());
    if (calm()) stage.current?.seek(beginOf(i) + phases[i][1] * 0.8);
  };
  const views: [View, string][] = [
    ["auto", "Tự động"],
    ["whole", "Toàn cảnh"],
    ["top", "Từ trên"],
  ];
  const done = tick.t >= total - 0.01,
    // On the table the plies come apart, later the garment does.
    worn = tick.phase >= 5,
    apart = worn ? burst : open;
  return (
    <div
      ref={root}
      className="player"
      onKeyDown={(e) => {
        const tag = (e.target as HTMLElement).tagName;
        if (["SELECT", "INPUT", "BUTTON"].includes(tag)) return;
        if (e.key === " ") {
          e.preventDefault();
          stage.current?.set(!tick.playing);
        }
      }}
    >
      <div className="player-bar">
        {lead}
        {film.markers.length > 1 && (
          <label>
            Sơ đồ
            <select
              aria-label="Sơ đồ"
              value={at}
              onChange={(e) => {
                setAt(Number(e.target.value));
                onMarker?.(Number(e.target.value));
                setSpread(0);
                setKit(null);
              }}
            >
              {film.markers.map((m, i) => (
                <option key={i} value={i}>
                  {m.marker_id} · {ratioText(m.ratio)}
                </option>
              ))}
            </select>
          </label>
        )}
        {marker.spreads.length > 1 && (
          <label>
            Lượt trải
            <select
              aria-label="Lượt trải"
              value={spread}
              onChange={(e) => setSpread(Number(e.target.value))}
            >
              {marker.spreads.map((n, i) => (
                <option key={i} value={i}>
                  {i + 1} · {n} lớp
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Bộ
          <select
            aria-label="Bộ"
            value={chosen}
            onChange={(e) => setKit(Number(e.target.value))}
          >
            {[...kits].map(([id, size]) => (
              <option key={id} value={id}>
                {id} · cỡ {size}
              </option>
            ))}
          </select>
        </label>
        {way && (
          <label title="Thứ tự cắt và nét chạy không cắt trong cảnh Cắt">
            Đường dao
            <select
              aria-label="Đường dao"
              value={old ? "before" : "after"}
              onChange={(e) => {
                setOld(e.target.value === "before");
                // To the scene that shows it.
                if (tick.phase !== 2) go(2);
              }}
            >
              <option value="after">Tối ưu</option>
              <option value="before">Zíc zắc</option>
            </select>
          </label>
        )}
        <div className="player-cloth" role="group" aria-label="Màu vải">
          {swatches.map((s, i) => (
            <button
              key={s.id}
              aria-label={s.name}
              title={s.name}
              aria-pressed={cloth === i}
              style={
                {
                  "--warp": s.warp,
                  "--weft": s.weft,
                } as CSSProperties
              }
              onClick={() => setCloth(i)}
            />
          ))}
        </div>
        <button
          className="btn tiny"
          aria-pressed={colours}
          onClick={() => setColours(!colours)}
        >
          <Palette />
          Màu theo cỡ
        </button>
      </div>
      <div className="player-view" tabIndex={0} aria-label="Cảnh 3D">
        <div ref={home} />
        {!broken && (
          <div className="player-veil" data-off={ready}>
            <LoaderCircle className="spin" />
          </div>
        )}
        {broken && (
          <p className="player-none" role="alert">
            Không mở được cảnh 3D. Trình duyệt cần hỗ trợ WebGL và kết nối tới
            máy chủ.
          </p>
        )}
        {tick.label && !broken && (
          <p className="player-label">
            <b>{phases[tick.phase][0]}</b>
            {tick.label}
          </p>
        )}
        <div className="player-eye">
          {views.map(([id, name]) => (
            <button
              key={id}
              aria-pressed={tick.view === id}
              onClick={() => stage.current?.watch(id)}
            >
              {id === "auto" && <Video />}
              {name}
            </button>
          ))}
        </div>
        <div className="player-zoom">
          <button
            aria-label="Phóng to"
            onClick={() => stage.current?.zoom(1 / 1.35)}
          >
            <Plus />
          </button>
          <button
            aria-label="Thu nhỏ"
            onClick={() => stage.current?.zoom(1.35)}
          >
            <Minus />
          </button>
          {document.fullscreenEnabled && (
            <button
              aria-label={full ? "Thoát toàn màn hình" : "Toàn màn hình"}
              onClick={() =>
                full
                  ? void document.exitFullscreen()
                  : void root.current?.requestFullscreen()
              }
            >
              {full ? <Shrink /> : <Expand />}
            </button>
          )}
        </div>
        {hit && (
          <span
            className="player-hit"
            style={{
              transform: `translate(${hit.x}px, ${hit.y}px) translate(-50%, -140%)`,
              background: tint[hit.item.size][0],
              color: tint[hit.item.size][1],
            }}
          >
            {hit.item.piece_id} · {hit.item.size} · bộ {hit.item.set_id}
          </span>
        )}
      </div>
      <div className="player-time">
        <button
          className="btn primary player-play"
          aria-label={tick.playing ? "Dừng" : done ? "Xem lại" : "Phát"}
          onClick={() => stage.current?.set(!tick.playing)}
        >
          {tick.playing ? <Pause /> : done ? <RotateCcw /> : <PlayIcon />}
        </button>
        <div className="player-track">
          <input
            type="range"
            min={0}
            max={total}
            step={0.05}
            value={tick.t}
            aria-label="Thời gian"
            aria-valuetext={phases[tick.phase][0] + ", " + tick.label}
            style={{ "--at": (100 * tick.t) / total + "%" } as CSSProperties}
            onChange={(e) => {
              stage.current?.set(false);
              stage.current?.seek(Number(e.target.value));
            }}
          />
          <div className="player-steps">
            {phases.map(([name, long], i) => (
              <button
                key={name}
                style={{ flexGrow: long }}
                aria-current={tick.phase === i ? "step" : undefined}
                onClick={() => go(i)}
              >
                {name}
              </button>
            ))}
          </div>
        </div>
        <button
          className="btn tiny"
          aria-label="Tốc độ"
          onClick={() => setSpeed((speed + 1) % speeds.length)}
        >
          {fmt(speeds[speed], speeds[speed] % 1 ? 1 : 0)}×
        </button>
        <label className="player-open">
          {worn ? "Bung chi tiết" : "Tách lớp"}
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={apart}
            style={{ "--at": 100 * apart + "%" } as CSSProperties}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (!worn) return setOpen(n);
              // The garment holds still while somebody takes it apart.
              stage.current?.set(false);
              if (stage.current) stage.current.burst = n;
              setBurst(n);
            }}
          />
        </label>
      </div>
    </div>
  );
}

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useId,
  useState,
  type ReactNode,
} from "react";
import {
  Grid2X2,
  Type,
  Maximize,
  Minimize,
  Move,
  Pause,
  Play,
  RotateCcw,
  Scan,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { fmt, sizes, tint, type Item, type Size } from "./domain";
import { box, conflicts, step } from "./geometry";
import { Cut, Edges, Raised, reach } from "./Drawing";

type View = { s: number; x: number; y: number };
type Drag = {
  key: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  moved: boolean;
  node: Element | null;
};

export function Board({
  W,
  items,
  margin,
  table,
  fit,
  bad,
  selected,
  reveal,
  onSelect,
  onMove,
  onKey,
  editable,
  busy,
  tabs,
  tools,
  children,
}: {
  W: number;
  items: Item[];
  margin: { bottom: number; top: number };
  /** Length of the cutting table, when the user gave one. */
  table: number | null;
  /** The view returns to the whole marker when this changes. */
  fit: string;
  bad: number[];
  selected: number | null;
  /** Counts the choices made without pointing at the piece, which may be out of sight. */
  reveal: number;
  onSelect: (key: number | null) => void;
  onMove?: (key: number, dx: number, dy: number, clear: boolean) => void;
  onKey?: (e: React.KeyboardEvent) => void;
  editable: boolean;
  /** The solver is running, so the marker may change its length. */
  busy: boolean;
  tabs?: ReactNode;
  tools?: ReactNode;
  /** Shown right under the cloth, also when it fills the screen. */
  children?: ReactNode;
}) {
  const frame = useRef<HTMLDivElement>(null),
    stage = useRef<SVGSVGElement>(null);
  const [area, setArea] = useState({ w: 0, h: 0 }),
    [view, setView] = useState<View>({ s: 0.1, x: 0, y: 0 }),
    [large, setLarge] = useState(false),
    [grid, setGrid] = useState(true),
    [told, setTold] = useState(false),
    [only, setOnly] = useState<{ size?: Size; set?: number; id?: string }>({}),
    [shownCount, setCount] = useState<number | null>(null),
    [playing, setPlaying] = useState(false),
    [clash, setClash] = useState<number[]>([]);
  const now = useRef(view);
  now.current = view;
  const length = reach(items) || W;
  // The height follows the marker that was opened, not every small move.
  const shape = useRef({ fit: "", length: 0 });
  // While the solver runs it also follows a marker that outgrows the frame.
  const grown =
    length > shape.current.length || length < shape.current.length * 0.9;
  if (shape.current.fit !== fit || (busy && grown))
    shape.current = { fit, length };
  const start = shape.current.length;

  const whole = useCallback(
    (w: number, h: number): View => {
      // A phone shows the full width of the cloth and scrolls along it.
      const s = w < 620 ? h / W : Math.min(w / start, h / W);
      return { s, x: 0, y: h - (h - W * s) / 2 };
    },
    [W, start],
  );
  useLayoutEffect(() => {
    const el = frame.current!;
    const read = () => {
      const w = el.clientWidth,
        free = window.innerHeight * (large ? 0.7 : 0.62);
      const h = Math.round(
        Math.min(free, Math.max(w < 620 ? 230 : 190, (w / start) * W)),
      );
      setArea((a) => (a.w === w && a.h === h ? a : { w, h }));
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    window.addEventListener("resize", read);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", read);
    };
  }, [W, start, large]);
  useLayoutEffect(() => {
    if (area.w) setView(whole(area.w, area.h));
  }, [area, whole, fit]);
  useEffect(() => {
    setOnly({});
    setCount(null);
    setPlaying(false);
  }, [fit]);

  const base = area.w ? whole(area.w, area.h).s : 0.1;
  const hold = useCallback(
    (v: View): View => {
      // Keep part of the marker in sight.
      const right = area.w - 80,
        wide = (length + W * 0.3) * v.s;
      return {
        s: v.s,
        x: Math.min(right, Math.max(80 - wide, v.x)),
        y: Math.min(area.h - 60 + W * v.s, Math.max(60, v.y)),
      };
    },
    [area, length, W],
  );
  const reset = () => setView(whole(area.w, area.h));
  const zoom = useCallback(
    (by: number, px = area.w / 2, py = area.h / 2) =>
      setView((v) => {
        const s = Math.min(base * 24, Math.max(base * 0.5, v.s * by)),
          k = s / v.s;
        return hold({ s, x: px - (px - v.x) * k, y: py - (py - v.y) * k });
      }),
    [area, base, hold],
  );
  // React listens to the wheel passively, so the page would zoom as well.
  useEffect(() => {
    const el = stage.current!;
    const wheel = (e: WheelEvent) => {
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        zoom(Math.exp(-e.deltaY / 180), e.clientX - r.left, e.clientY - r.top);
      } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        e.preventDefault();
        setView((v) => hold({ ...v, x: v.x - e.deltaX }));
      }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoom, hold]);
  // Bring the selected piece into view, for the keyboard and for error links.
  useEffect(() => {
    const p = items.find((i) => i.key === selected);
    if (!p || !area.w) return;
    const b = box(p.vertices),
      v = now.current;
    const cx = v.x + ((b.x0 + b.x1) / 2) * v.s,
      cy = v.y - ((b.y0 + b.y1) / 2) * v.s;
    if (cx < 40 || cx > area.w - 20 || cy < 10 || cy > area.h - 20)
      setView({
        ...v,
        x: v.x + area.w / 2 - cx,
        y: v.y + area.h / 2 - cy,
      });
    // A piece that was clicked is in sight already. The view must not move then.
  }, [reveal]);
  // Replay the marker from the start of the cloth to its end.
  const n = items.length,
    count = Math.min(shownCount ?? n, n);
  const rank = useMemo(() => {
    const order = [...items].sort(
      (a, b) => box(a.vertices).x0 - box(b.vertices).x0,
    );
    return new Map(order.map((p, i) => [p.key, i]));
  }, [items]);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(
      () => setCount((k) => (k ?? 0) + Math.max(1, Math.ceil(n / 150))),
      40,
    );
    return () => clearInterval(timer);
  }, [playing, n]);
  useEffect(() => {
    if (!playing || count < n) return;
    setPlaying(false);
    setCount(null);
  }, [playing, count, n]);
  useEffect(() => {
    if (!large) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLarge(false);
    };
    window.addEventListener("keydown", key);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", key);
      document.body.style.overflow = "";
    };
  }, [large]);

  // --- Pointer: drag a piece, drag the view, or pinch.
  const fingers = useRef(new Map<number, [number, number]>()),
    drag = useRef<Drag | null>(null),
    pan = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const spread = () => {
    const [a, b] = [...fingers.current.values()];
    const r = stage.current!.getBoundingClientRect();
    return {
      d: Math.hypot(a[0] - b[0], a[1] - b[1]),
      x: (a[0] + b[0]) / 2 - r.left,
      y: (a[1] + b[1]) / 2 - r.top,
    };
  };
  const drop = () => {
    const d = drag.current;
    drag.current = null;
    d?.node?.removeAttribute("transform");
    d?.node?.classList.remove("moving");
    setClash([]);
    return d;
  };
  const down = (e: React.PointerEvent) => {
    if (e.button > 0) return;
    fingers.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.current.size > 1) {
      drop();
      pan.current = null;
      return;
    }
    const node = (e.target as Element).closest("[data-piece]"),
      key = Number(node?.getAttribute("data-piece")),
      item = items.find((p) => p.key === key);
    const { clientX: x, clientY: y } = e;
    pan.current = { x, y, moved: false };
    // With a finger, only the chosen piece moves. Others let the page scroll.
    const ready = e.pointerType === "mouse" || selected === key;
    if (item && editable && !item.lock && ready)
      drag.current = { key, x, y, dx: 0, dy: 0, moved: false, node };
  };
  const move = (e: React.PointerEvent) => {
    const last = fingers.current.get(e.pointerId);
    if (!last) return;
    if (fingers.current.size === 2) {
      const a = spread();
      fingers.current.set(e.pointerId, [e.clientX, e.clientY]);
      const b = spread();
      setView((v) => {
        const s = Math.min(
            base * 24,
            Math.max(base * 0.5, (v.s * b.d) / Math.max(1, a.d)),
          ),
          k = s / v.s;
        return hold({ s, x: b.x - (a.x - v.x) * k, y: b.y - (a.y - v.y) * k });
      });
      return;
    }
    fingers.current.set(e.pointerId, [e.clientX, e.clientY]);
    const d = drag.current,
      p = pan.current;
    if (!p) return;
    if (!p.moved) {
      // A shaky click on a piece must not move it. The chosen piece follows sooner.
      const slack = d && d.key !== selected ? 10 : 5;
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < slack) return;
      p.moved = true;
      stage.current!.setPointerCapture(e.pointerId);
      if (d) onSelect(d.key);
    }
    if (!d) {
      setView((v) =>
        hold({
          ...v,
          x: v.x + e.clientX - last[0],
          y: v.y + e.clientY - last[1],
        }),
      );
      return;
    }
    d.moved = true;
    d.dx = (e.clientX - d.x) / view.s;
    d.dy = -(e.clientY - d.y) / view.s;
    // One attribute per frame. The other pieces are not drawn again.
    d.node?.setAttribute("transform", `translate(${d.dx} ${d.dy})`);
    d.node?.classList.add("moving");
    const found = touching(d);
    setClash((c) => (c.join() === found.join() ? c : found));
  };
  const touching = (d: Drag) =>
    conflicts(items, d.key, [d.dx, d.dy], W, margin, table);
  const up = (e: React.PointerEvent, done: boolean) => {
    fingers.current.delete(e.pointerId);
    const p = pan.current;
    pan.current = null;
    const d = drop();
    if (!p || !done) return;
    if (d?.moved) {
      onMove?.(d.key, d.dx, d.dy, touching(d).length === 0);
      return;
    }
    if (p.moved) return;
    const node = (e.target as Element).closest("[data-piece]");
    const key = node ? Number(node.getAttribute("data-piece")) : null;
    onSelect(key === selected ? null : key);
  };

  // Labels keep their size on screen. Redraw them only at every half zoom step.
  const level = 2 ** (Math.round(Math.log2(view.s) * 2) / 2);
  const sets = useMemo(
    () =>
      [...new Map(items.map((p) => [p.set_id, p.size]))].sort(
        (a, b) => a[0] - b[0],
      ),
    [items],
  );
  const names = useMemo(
    () => [...new Set(items.map((p) => p.piece_id))].sort(),
    [items],
  );
  const wrong = new Set(bad.map((i) => items[i]?.key));
  const id = useId();
  const present = sizes.filter((s) => items.some((p) => p.size === s));
  const x = step(area.w / view.s, area.w / 76),
    y = step(area.h / view.s, area.h / 42);
  const lines = (from: number, to: number, by: number) => {
    const out: number[] = [];
    for (let i = Math.ceil(from / by); i * by <= to; i++) out.push(i * by);
    return out;
  };
  const xs = lines(
      Math.max(0, -view.x / view.s),
      (area.w - view.x + 1) / view.s,
      x,
    ),
    ys = lines(
      Math.max(0, (view.y - area.h - 1) / view.s),
      Math.min(W, (view.y + 1) / view.s),
      y,
    );
  const wide = Math.max(length, table ?? 0),
    zoomed = view.s > base * 1.05;
  return (
    <div className={"viewer " + (large ? "full" : "")}>
      <div className="board-tools">
        <div className="tools wrap">
          {tabs}
          <select
            aria-label="Lọc theo bộ"
            value={only.set ?? 0}
            onChange={(e) =>
              setOnly(+e.target.value ? { set: +e.target.value } : {})
            }
          >
            <option value={0}>Tất cả bộ</option>
            {sets.map(([id, s]) => (
              <option key={id} value={id}>
                Bộ {id} · {s}
              </option>
            ))}
          </select>
          <select
            aria-label="Lọc theo loại mảnh"
            value={only.id ?? ""}
            onChange={(e) =>
              setOnly(e.target.value ? { id: e.target.value } : {})
            }
          >
            <option value="">Tất cả mảnh</option>
            {names.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        <div className="tools">
          {tools}
          <button
            className="icon"
            title="Tên và chiều đặt trên từng mảnh"
            aria-label="Tên mảnh"
            aria-pressed={told}
            onClick={() => setTold(!told)}
          >
            <Type />
          </button>
          <button
            className="icon"
            title="Lưới đo 100 mm"
            aria-label="Lưới đo"
            aria-pressed={grid}
            onClick={() => setGrid(!grid)}
          >
            <Grid2X2 />
          </button>
          <i />
          <button
            className="icon"
            title="Thu nhỏ (phím −)"
            aria-label="Thu nhỏ"
            onClick={() => zoom(0.8)}
          >
            <ZoomOut />
          </button>
          <button className="scale" title="Đặt lại khung nhìn" onClick={reset}>
            {fmt((view.s / base) * 100)}%
          </button>
          <button
            className="icon"
            title="Phóng to (phím +)"
            aria-label="Phóng to"
            onClick={() => zoom(1.25)}
          >
            <ZoomIn />
          </button>
          <button
            className="icon"
            title={large ? "Thoát toàn màn hình" : "Toàn màn hình"}
            aria-label={large ? "Thoát toàn màn hình" : "Toàn màn hình"}
            onClick={() => setLarge(!large)}
          >
            {large ? <Minimize /> : <Maximize />}
          </button>
        </div>
      </div>
      <div className="board-frame">
        <div className="xaxis" aria-hidden="true">
          {xs.map((v) => (
            <span key={v} style={{ left: view.x + v * view.s }}>
              {fmt(v)}
            </span>
          ))}
        </div>
        <div className="yaxis" aria-hidden="true">
          {ys.map((v) => (
            <span key={v} style={{ bottom: area.h - view.y + v * view.s }}>
              {fmt(v)}
            </span>
          ))}
        </div>
        <span className="axis-unit">mm</span>
        <div
          ref={frame}
          className={"fabric " + (zoomed ? "zoomed" : "")}
          style={{ height: area.h || 260 }}
        >
          <svg
            ref={stage}
            role="application"
            tabIndex={0}
            aria-label={
              `Sơ đồ ${n} mảnh, dài ${fmt(length)} mm. ` +
              "Phím [ và ] để chọn mảnh, mũi tên để dời, R để xoay, K để khóa, Delete để bỏ."
            }
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={(e) => up(e, true)}
            onPointerCancel={(e) => up(e, false)}
            onKeyDown={(e) => {
              if (e.key === "+" || e.key === "=") zoom(1.25);
              else if (e.key === "-") zoom(0.8);
              else if (e.key === "0") reset();
              else onKey?.(e);
            }}
          >
            <defs>
              <pattern
                id={id}
                width="100"
                height="100"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M0 100V0H100"
                  stroke="currentColor"
                  fill="none"
                  strokeWidth={0.6 / view.s}
                  opacity=".3"
                />
              </pattern>
            </defs>
            <g
              transform={`translate(${view.x} ${view.y}) scale(${view.s} ${-view.s})`}
            >
              {table !== null && (
                <rect className="table" width={table} height={W} />
              )}
              <rect className="cloth" width={length} height={W} />
              {grid && <rect width={wide} height={W} fill={`url(#${id})`} />}
              <Edges W={W} length={wide} margin={margin} />
              <rect
                className="outline"
                width={length}
                height={W}
                vectorEffect="non-scaling-stroke"
              />
              <Raised
                items={items.filter((p) => rank.get(p.key)! < count)}
                size={only.size}
                lift={4 / view.s}
                draw={(item, away) => (
                  <Cut
                    key={item.key}
                    item={item}
                    most={13 / level}
                    least={(level < 2.5 ? 8 : 6) / level}
                    text={!told ? "none" : level < 2.5 ? "short" : "full"}
                    bad={wrong.has(item.key) || clash.includes(item.key)}
                    active={item.key === selected}
                    dim={
                      away ||
                      (!!only.set && only.set !== item.set_id) ||
                      (!!only.id && only.id !== item.piece_id)
                    }
                    still={!editable}
                  />
                )}
              />
              {table !== null && (
                <path
                  className="table-end"
                  vectorEffect="non-scaling-stroke"
                  d={`M${table} 0V${W}`}
                />
              )}
            </g>
          </svg>
          {!n && <span className="empty-fabric">Sơ đồ chưa có mảnh nào</span>}
        </div>
      </div>
      {children}
      <div className="timeline">
        <button
          className="icon"
          title={playing ? "Tạm dừng" : "Phát lại quá trình xếp"}
          disabled={!n}
          onClick={() => {
            if (count === n) setCount(0);
            onSelect(null);
            setPlaying(!playing);
          }}
        >
          {playing ? <Pause /> : <Play />}
        </button>
        <input
          aria-label="Số mảnh hiển thị"
          type="range"
          min="0"
          max={n}
          value={count}
          style={{ backgroundSize: (100 * count) / Math.max(1, n) + "% 100%" }}
          onChange={(e) => {
            setCount(+e.target.value === n ? null : +e.target.value);
            setPlaying(false);
            onSelect(null);
          }}
        />
        <span>
          {count} / {n} mảnh
        </span>
        <button
          title="Hiện toàn bộ"
          className="icon"
          onClick={() => {
            setCount(null);
            setPlaying(false);
            setOnly({});
            onSelect(null);
            reset();
          }}
        >
          <RotateCcw />
        </button>
      </div>
      <div className="legend">
        {present.map((s) => (
          <button
            key={s}
            aria-pressed={only.size === s}
            onClick={() => setOnly(only.size === s ? {} : { size: s })}
          >
            <i style={{ background: tint[s][0] }} />
            Cỡ {s}
          </button>
        ))}
        {(margin.top > 0 || margin.bottom > 0) && (
          <span>
            <i className="edge-key" />
            Biên bỏ trống
          </span>
        )}
      </div>
      {large && (
        <small>
          {zoomed ? (
            <>
              <Move /> Kéo để di chuyển
            </>
          ) : (
            <>
              <Scan /> {fmt(length)} × {fmt(W)} mm
            </>
          )}{" "}
          · Esc để thoát
        </small>
      )}
    </div>
  );
}

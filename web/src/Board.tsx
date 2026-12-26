import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Grid2X2,
  Maximize,
  Minimize,
  Scan,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { fmt, sizes, tint, type Item, type Size } from "./domain";
import { box, clashes, shift, step } from "./geometry";
import { Cut, Edges, reach } from "./Drawing";

const PAD = { left: 48, right: 16, top: 12, bottom: 30 };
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
  onSelect,
  onMove,
  onKey,
  editable,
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
  onSelect: (key: number | null) => void;
  onMove?: (key: number, dx: number, dy: number, clear: boolean) => void;
  onKey?: (e: React.KeyboardEvent) => void;
  editable: boolean;
  tools?: ReactNode;
  /** Shown under the drawing, also when it fills the screen. */
  children?: ReactNode;
}) {
  const frame = useRef<HTMLDivElement>(null),
    stage = useRef<SVGSVGElement>(null);
  const [area, setArea] = useState({ w: 0, h: 0 }),
    [view, setView] = useState<View>({ s: 0.1, x: 0, y: 0 }),
    [large, setLarge] = useState(false),
    [grid, setGrid] = useState(true),
    [only, setOnly] = useState<{ size?: Size; set?: number }>({}),
    [clash, setClash] = useState<number[]>([]);
  const now = useRef(view);
  now.current = view;
  const length = reach(items) || W;
  // The height follows the marker that was opened, not every small move.
  const shape = useRef({ fit: "", length: 0 });
  // While the solver runs it also follows a marker that outgrows the frame.
  const grown =
    length > shape.current.length || length < shape.current.length * 0.9;
  if (shape.current.fit !== fit || (!editable && grown))
    shape.current = { fit, length };
  const start = shape.current.length;

  const whole = useCallback(
    (w: number, h: number): View => {
      const inW = w - PAD.left - PAD.right,
        inH = h - PAD.top - PAD.bottom;
      // A phone shows the full width of the cloth and scrolls along it.
      const s =
        w < 620 ? inH / W : Math.min(inW / Math.max(start, W * 0.35), inH / W);
      return { s, x: PAD.left, y: PAD.top + inH - (inH - W * s) / 2 };
    },
    [W, start],
  );
  useLayoutEffect(() => {
    const el = frame.current!;
    const read = () => {
      const w = el.clientWidth;
      const free = window.innerHeight * (large ? 1 : 0.6);
      const want =
        ((w - PAD.left - PAD.right) / start) * W + PAD.top + PAD.bottom;
      const h = large
        ? el.clientHeight
        : Math.round(Math.max(w < 620 ? 300 : 280, Math.min(want, free, 760)));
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
  useEffect(() => setOnly({}), [fit]);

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
    // Only when the choice changes. Moving a piece must not move the view.
  }, [selected]);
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
  const others = useMemo(
    () => new Map(items.map((p) => [p.key, p.vertices])),
    [items],
  );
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
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < 4) return;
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
  const touching = (d: Drag) => {
    const mine = shift(others.get(d.key)!, d.dx, d.dy),
      b = box(mine);
    const rest = [...others].filter(([k]) => k !== d.key);
    const hit = clashes(
      mine,
      rest.map(([, v]) => v),
    ).map((i) => rest[i][0]);
    const out =
      b.x0 < -0.01 ||
      b.y0 < margin.bottom - 0.01 ||
      b.y1 > W - margin.top + 0.01 ||
      (table !== null && b.x1 > table + 0.01);
    return hit.length || out ? [d.key, ...hit] : [];
  };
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
  const present = sizes.filter((s) => items.some((p) => p.size === s));
  const x = step(area.w / view.s, area.w / 90),
    y = step(area.h / view.s, area.h / 60);
  const lines = (from: number, to: number, by: number) => {
    const out: number[] = [];
    for (let i = Math.ceil(from / by); i * by <= to; i++) out.push(i * by);
    return out;
  };
  const xs = lines(
      Math.max(0, (PAD.left - view.x) / view.s),
      (area.w - view.x) / view.s,
      x,
    ),
    ys = lines(
      Math.max(0, (view.y - area.h + PAD.bottom) / view.s),
      Math.min(W, view.y / view.s),
      y,
    );
  const wide = Math.max(length, table ?? 0);
  return (
    <div className={"viewer" + (large ? " full" : "")}>
      <div className="board-tools">
        <div className="tools legend">
          {present.map((s) => (
            <button
              key={s}
              aria-pressed={only.size === s}
              title={"Làm nổi các mảnh cỡ " + s}
              onClick={() => setOnly(only.size === s ? {} : { size: s })}
            >
              <i style={{ background: tint[s][0] }} />
              {s}
            </button>
          ))}
          <select
            aria-label="Làm nổi một bộ"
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
        </div>
        <div className="tools">
          {tools}
          <button
            className="icon"
            title="Lưới đo"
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
            onClick={() => zoom(0.75)}
          >
            <ZoomOut />
          </button>
          <button
            className="scale"
            title="Vừa khung (phím 0)"
            aria-label="Vừa khung"
            onClick={() => setView(whole(area.w, area.h))}
          >
            <Scan />
            {fmt((view.s / base) * 100)}%
          </button>
          <button
            className="icon"
            title="Phóng to (phím +)"
            aria-label="Phóng to"
            onClick={() => zoom(1.34)}
          >
            <ZoomIn />
          </button>
          <button
            className="icon"
            title={large ? "Thoát toàn màn hình (Esc)" : "Toàn màn hình"}
            aria-label={large ? "Thoát toàn màn hình" : "Toàn màn hình"}
            onClick={() => setLarge(!large)}
          >
            {large ? <Minimize /> : <Maximize />}
          </button>
        </div>
      </div>
      <div
        ref={frame}
        className="stage"
        style={large ? undefined : { height: area.h || 320 }}
      >
        <svg
          ref={stage}
          role="application"
          tabIndex={0}
          aria-label={
            `Sơ đồ ${items.length} mảnh, dài ${fmt(length)} mm. ` +
            "Phím [ và ] để chọn mảnh, mũi tên để dời, R để xoay, K để khóa, Delete để bỏ."
          }
          className={view.s > base * 1.05 ? "zoomed" : ""}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={(e) => up(e, true)}
          onPointerCancel={(e) => up(e, false)}
          onKeyDown={(e) => {
            if (e.key === "+" || e.key === "=") zoom(1.34);
            else if (e.key === "-") zoom(0.75);
            else if (e.key === "0") setView(whole(area.w, area.h));
            else onKey?.(e);
          }}
        >
          <g
            transform={`translate(${view.x} ${view.y}) scale(${view.s} ${-view.s})`}
          >
            {table !== null && (
              <rect className="table" width={table} height={W} />
            )}
            <rect className="cloth" width={length} height={W} />
            <Edges W={W} length={wide} margin={margin} />
            {grid && (
              <path
                className="grid"
                vectorEffect="non-scaling-stroke"
                d={
                  lines(x, wide, x)
                    .map((v) => `M${v} 0V${W}`)
                    .join("") +
                  lines(y, W - 1, y)
                    .map((v) => `M0 ${v}H${wide}`)
                    .join("")
                }
              />
            )}
            <rect
              className="outline"
              width={length}
              height={W}
              vectorEffect="non-scaling-stroke"
            />
            {items.map((item, i) => (
              <Cut
                key={item.key}
                item={item}
                most={14 / level}
                least={6.5 / level}
                bad={bad.includes(i) || clash.includes(item.key)}
                active={item.key === selected}
                dim={
                  (!!only.size && only.size !== item.size) ||
                  (!!only.set && only.set !== item.set_id)
                }
                still={!editable}
              />
            ))}
            {table !== null && (
              <path
                className="table-end"
                vectorEffect="non-scaling-stroke"
                d={`M${table} 0V${W}`}
              />
            )}
          </g>
          <g className="ruler" aria-hidden="true">
            <rect width={PAD.left - 6} height={area.h} />
            <rect
              y={area.h - PAD.bottom + 8}
              width={area.w}
              height={PAD.bottom}
            />
            {xs.map((v) => (
              <g key={v} transform={`translate(${view.x + v * view.s} 0)`}>
                <path d={`M0 ${area.h - PAD.bottom + 8}v5`} />
                <text y={area.h - 5} textAnchor="middle">
                  {fmt(v)}
                </text>
              </g>
            ))}
            {ys.map((v) => (
              <g key={v} transform={`translate(0 ${view.y - v * view.s})`}>
                <path d={`M${PAD.left - 6} 0h-5`} />
                <text x={PAD.left - 14} y="4" textAnchor="end">
                  {fmt(v)}
                </text>
              </g>
            ))}
            <text x="6" y={area.h - 5} className="unit">
              mm
            </text>
          </g>
        </svg>
        {!items.length && (
          <span className="empty-fabric">Sơ đồ chưa có mảnh nào</span>
        )}
      </div>
      {children}
    </div>
  );
}

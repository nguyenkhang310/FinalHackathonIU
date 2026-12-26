import { memo, useRef, useState } from "react";
import { fmt, tint, type Item, type Size } from "./domain";
import { box, conflicts, spot, step, type Spot } from "./geometry";

// Average width of a letter over the font size. Names are bold capitals.
const WIDE = 0.6,
  BOLD = 0.72;
/** Name, size, kit and direction, as large as the piece allows up to `most` mm. */
export function label(
  item: Item,
  at: Spot,
  most: number,
  least: number,
  brief = false,
) {
  const kit = item.size + " · bộ " + item.set_id;
  const upright = at.h > 1.7 * at.w;
  const w = upright ? at.h : at.w,
    h = upright ? at.w : at.h;
  // The arrow always follows the x axis, also when the text stands up.
  const arrow = (upright ? "↓↑" : "→←")[item.angle ? 1 : 0];
  const way = arrow + " " + item.angle + "°";
  let best = { lines: [] as string[], size: 0 };
  const all = [
    [item.piece_id, kit, way],
    [item.piece_id, kit + "  " + way],
    [item.piece_id + "  " + kit + "  " + way],
    [item.piece_id, item.size + item.set_id + arrow],
    [item.piece_id + " " + item.size + item.set_id + arrow],
  ];
  for (const lines of brief ? [[item.piece_id + " " + arrow]] : all) {
    const long = Math.max(...lines.map((s, i) => s.length * (i ? WIDE : BOLD)));
    const size = Math.min(
      most,
      (0.94 * w) / long,
      (0.9 * h) / (lines.length * 1.18),
    );
    if (size > best.size * 1.15) best = { lines, size };
  }
  return best.size < least ? null : { ...best, upright };
}

type Props = {
  item: Item;
  /** Largest and smallest label in mm, so text keeps its size on screen. */
  most: number;
  least: number;
  bad?: boolean;
  dim?: boolean;
  active?: boolean;
  still?: boolean;
  /** What stands on the piece: nothing, name and direction, or everything. */
  text?: "none" | "short" | "full";
};
export const Cut = memo(function Cut({
  item,
  most,
  least,
  bad,
  dim,
  active,
  still,
  text: told = "full",
}: Props) {
  const [fill, ink] = tint(item.size),
    at = spot(item.vertices);
  const text =
    told === "none" ? null : label(item, at, most, least, told === "short");
  const pad = Math.min(most * 1.5, at.w * 0.3, at.h * 0.3);
  return (
    <g
      className={
        "cut" +
        (bad ? " bad" : "") +
        (dim ? " dim" : "") +
        (active ? " active" : "") +
        (item.lock ? " locked" : "") +
        (still ? " still" : "")
      }
      data-piece={item.key}
      data-name={item.piece_id}
      data-set={item.set_id}
      data-angle={item.angle}
    >
      <title>
        {`${item.piece_id} · cỡ ${item.size} · bộ ${item.set_id} · ${item.angle}°` +
          (item.lock ? " · đã khóa" : "")}
      </title>
      <polygon
        points={item.vertices.join(" ")}
        fill={fill}
        vectorEffect="non-scaling-stroke"
      />
      {text && (
        <text
          transform={
            `translate(${at.x} ${at.y}) scale(1 -1)` +
            (text.upright ? " rotate(-90)" : "")
          }
          fontSize={text.size}
          fill={ink}
        >
          {text.lines.map((s, i) => (
            <tspan
              key={i}
              x="0"
              y={(i - (text.lines.length - 1) / 2) * 1.18 + 0.35 + "em"}
              fontWeight={i ? 500 : 700}
            >
              {s}
            </tspan>
          ))}
        </text>
      )}
      {item.lock && (
        <g
          className="padlock"
          transform={`translate(${at.x - at.w / 2 + pad * 0.7} ${at.y + at.h / 2 - pad * 0.7}) scale(${pad / 24} ${-pad / 24})`}
        >
          <circle cx="12" cy="13" r="15" />
          <path d="M5 11h14v9H5zM8 11V7a4 4 0 0 1 8 0v4" />
        </g>
      )}
    </g>
  );
});

/** Pieces of the chosen size float above the others. */
export function Raised({
  items,
  size,
  lift,
  draw,
}: {
  items: Item[];
  size?: Size | null;
  /** How high they float, in mm of the drawing. */
  lift: number;
  draw: (item: Item, dim: boolean) => React.ReactNode;
}) {
  if (!size) return <>{items.map((p) => draw(p, false))}</>;
  return (
    <>
      <g>{items.filter((p) => p.size !== size).map((p) => draw(p, true))}</g>
      <g
        className="raised"
        key={size}
        style={{ "--lift": lift + "px" } as React.CSSProperties}
      >
        {items.filter((p) => p.size === size).map((p) => draw(p, false))}
      </g>
    </>
  );
}

type Grip = {
  key: number;
  /** Pointer at the start, in mm of the drawing. */
  from: DOMPoint;
  x: number;
  y: number;
  by: [number, number];
  moved: boolean;
  node: Element;
};
/** One marker with its rulers. With `onDrop` its pieces can be dragged. */
export function Sheet({
  W,
  items,
  margin,
  length,
  names = false,
  size,
  table = null,
  tall,
  bad,
  onDrop,
  onPick,
}: {
  W: number;
  items: Item[];
  /** Pixels that a short marker may take in height. */
  tall?: number;
  /** Names and directions on the larger pieces. */
  names?: boolean;
  margin: { bottom: number; top: number };
  length: number;
  /** The size to bring forward. */
  size?: Size | null;
  table?: number | null;
  /** Indexes of the pieces that break a rule. */
  bad?: number[];
  onDrop?: (key: number, dx: number, dy: number, clear: boolean) => void;
  /** A click on a piece, and where it was on the cloth in mm. */
  onPick?: (index: number, at: [number, number]) => void;
}) {
  const plane = useRef<SVGGElement>(null),
    grip = useRef<Grip | null>(null);
  const [clash, setClash] = useState<number[]>([]),
    [active, setActive] = useState<number | null>(null);
  // Aim at 1000 units across, whatever the length is, or at the height that is there.
  const wide = tall ? length : Math.max(length, W * 0.8),
    k = Math.min(1000 / wide, tall ? tall / W : Infinity);
  const x = step(wide, Math.max(1, (12 * k * wide) / 1000)),
    y = step(W, 4);
  const u = (n: number) => n / k;
  const spot = (e: React.MouseEvent) =>
    new DOMPoint(e.clientX, e.clientY).matrixTransform(
      plane.current!.getScreenCTM()!.inverse(),
    );
  const down = (e: React.PointerEvent) => {
    if (!onDrop || e.button > 0 || !e.isPrimary) return;
    const node = (e.target as Element).closest("[data-piece]");
    if (!node) return setActive(null);
    const key = Number(node.getAttribute("data-piece")),
      item = items.find((p) => p.key === key);
    // A finger scrolls the drawing. It moves only the piece that was tapped first.
    if (!item || item.lock) return;
    if (e.pointerType !== "mouse" && active !== key) return setActive(key);
    grip.current = {
      key,
      node,
      from: spot(e),
      x: e.clientX,
      y: e.clientY,
      by: [0, 0],
      moved: false,
    };
  };
  const move = (e: React.PointerEvent) => {
    const g = grip.current;
    if (!g) return;
    if (!g.moved) {
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5) return;
      g.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      setActive(g.key);
    }
    const at = spot(e);
    g.by = [at.x - g.from.x, at.y - g.from.y];
    g.node.setAttribute("transform", `translate(${g.by[0]} ${g.by[1]})`);
    g.node.classList.add("moving");
    const found = conflicts(items, g.key, g.by, W, margin, table);
    setClash((c) => (c.join() === found.join() ? c : found));
  };
  const up = (done: boolean) => {
    const g = grip.current;
    grip.current = null;
    if (!g) return;
    g.node.removeAttribute("transform");
    g.node.classList.remove("moving");
    setClash([]);
    if (!g.moved) return setActive(active === g.key ? null : g.key);
    if (done)
      onDrop!(
        g.key,
        ...g.by,
        !conflicts(items, g.key, g.by, W, margin, table).length,
      );
  };
  const pick = (e: React.MouseEvent) => {
    const node = (e.target as Element).closest("[data-piece]"),
      key = Number(node?.getAttribute("data-piece")),
      index = node ? items.findIndex((p) => p.key === key) : -1;
    if (index < 0) return;
    const at = spot(e);
    onPick!(index, [at.x, at.y]);
  };
  const wrong = new Set(bad?.map((i) => items[i]?.key));
  return (
    <svg
      className={
        "sheet-drawing" + (onDrop ? " free" : "") + (onPick ? " pick" : "")
      }
      viewBox={`${u(-42)} ${u(-8)} ${wide + u(56)} ${W + u(34)}`}
      role="img"
      aria-label={`Sơ đồ dài ${fmt(length)} mm, khổ ${fmt(W)} mm`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={() => up(true)}
      onPointerCancel={() => up(false)}
      onClick={onPick && pick}
    >
      <g ref={plane} transform={`translate(0 ${W}) scale(1 -1)`}>
        <rect className="cloth" width={length} height={W} />
        <Edges W={W} length={length} margin={margin} />
        <rect className="outline" width={length} height={W} />
        <Raised
          items={items}
          size={size}
          lift={u(3.5)}
          draw={(item, dim) => (
            <Cut
              key={item.key}
              item={item}
              most={u(13)}
              least={u(8)}
              text={names ? "short" : "none"}
              dim={dim}
              active={item.key === active}
              bad={clash.includes(item.key) || wrong.has(item.key)}
              still={!onDrop && !onPick}
            />
          )}
        />
      </g>
      <g className="ruler" fontSize={u(11)}>
        {Array.from({ length: Math.floor(wide / x) + 1 }, (_, i) => (
          <text key={i} x={i * x} y={W + u(18)} textAnchor="middle">
            {fmt(i * x)}
          </text>
        ))}
        {Array.from({ length: Math.floor(W / y) + 1 }, (_, i) => (
          <text key={i} x={u(-8)} y={W - i * y + u(4)} textAnchor="end">
            {fmt(i * y)}
          </text>
        ))}
      </g>
    </svg>
  );
}
/** The two strips along the edges of the cloth that stay empty. */
export function Edges({
  W,
  length,
  margin,
}: {
  W: number;
  length: number;
  margin: { bottom: number; top: number };
}) {
  return (
    <>
      {margin.bottom > 0 && (
        <rect className="edge" width={length} height={margin.bottom} />
      )}
      {margin.top > 0 && (
        <rect
          className="edge"
          y={W - margin.top}
          width={length}
          height={margin.top}
        />
      )}
    </>
  );
}
export const reach = (items: { vertices: Item["vertices"] }[]) =>
  items.reduce((most, p) => Math.max(most, box(p.vertices).x1), 0);

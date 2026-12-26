import { memo } from "react";
import { fmt, tint, type Item } from "./domain";
import { box, spot, step, type Spot } from "./geometry";

// Average width of a letter over the font size. Names are bold capitals.
const WIDE = 0.6,
  BOLD = 0.72;
/** Name, size, kit and direction, as large as the piece allows up to `most` mm. */
export function label(item: Item, at: Spot, most: number, least: number) {
  const kit = item.size + " · bộ " + item.set_id;
  const upright = at.h > 1.7 * at.w;
  const w = upright ? at.h : at.w,
    h = upright ? at.w : at.h;
  // The arrow always follows the x axis, also when the text stands up.
  const arrow = (upright ? "↓↑" : "→←")[item.angle ? 1 : 0];
  const way = arrow + " " + item.angle + "°";
  let best = { lines: [] as string[], size: 0 };
  for (const lines of [
    [item.piece_id, kit, way],
    [item.piece_id, kit + "  " + way],
    [item.piece_id + "  " + kit + "  " + way],
    [item.piece_id, item.size + item.set_id + arrow],
    [item.piece_id + " " + item.size + item.set_id + arrow],
  ]) {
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
};
export const Cut = memo(function Cut({
  item,
  most,
  least,
  bad,
  dim,
  active,
  still,
}: Props) {
  const [fill, ink] = tint[item.size],
    at = spot(item.vertices);
  const text = label(item, at, most, least);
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

/** A still drawing of one marker for the report and the file check. */
export function Sheet({
  W,
  items,
  margin,
  length,
}: {
  W: number;
  items: Item[];
  margin: { bottom: number; top: number };
  length: number;
}) {
  // Aim at 1000 units across, whatever the length is.
  const k = 1000 / Math.max(length, W * 0.8),
    wide = Math.max(length, W * 0.8);
  const x = step(wide, 12),
    y = step(W, 4);
  const u = (n: number) => n / k;
  return (
    <svg
      className="sheet-drawing"
      viewBox={`${u(-42)} ${u(-8)} ${wide + u(56)} ${W + u(34)}`}
      role="img"
      aria-label={`Sơ đồ dài ${fmt(length)} mm, khổ ${fmt(W)} mm`}
    >
      <g transform={`translate(0 ${W}) scale(1 -1)`}>
        <rect className="cloth" width={length} height={W} />
        <Edges W={W} length={length} margin={margin} />
        {items.map((item) => (
          <Cut key={item.key} item={item} most={u(13)} least={u(4.5)} still />
        ))}
        <rect className="outline" width={length} height={W} />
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

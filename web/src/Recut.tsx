import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  Download,
  LoaderCircle,
  Scissors,
  Undo2,
  X,
} from "lucide-react";
import {
  download,
  fmt,
  toItems,
  vectorFile,
  type Item,
  type Piece,
  type XY,
} from "./domain";
import { NumberField } from "./Config";
import { reach, Sheet } from "./Drawing";
import { Tag } from "./Panels";
import { current, type Flaws, type Recut } from "./useFlaws";

/** One layer unless somebody says more. Never more than lie on the table. */
export const layersOn = (most: number, wish: number) =>
  Math.min(most, Math.max(1, Math.round(wish)));

/** Mark the pieces that lie on a flaw, and cut exactly those again. */
export function RecutPage({
  flaws,
  name,
}: {
  flaws: Flaws;
  /** For the names of the files. */
  name: string;
}) {
  const { table, open, recuts, busy } = flaws;
  const [at, setAt] = useState(0),
    [picked, setPicked] = useState<number | null>(null),
    [layers, setLayers] = useState(1);
  const markers = table?.markers ?? [],
    marker = markers[Math.min(at, markers.length - 1)];
  const lays = useMemo(
    () => table?.spreads.filter((s) => s.marker_id === marker?.marker_id) ?? [],
    [table?.spreads, marker?.marker_id],
  );
  // What lies on the table now is the likely place, then what was cut last.
  const likely =
    lays.find((s) => table!.busy.includes(s.id)) ?? lays[0] ?? null;
  const lay = lays.find((s) => s.id === picked) ?? likely;
  useEffect(() => setPicked(null), [marker?.marker_id]);
  if (!table || !marker)
    return (
      <section className="glass panel blank">
        {flaws.error ? (
          <p className="hint alert" role="alert">
            <AlertTriangle />
            {flaws.error}
          </p>
        ) : (
          <>
            <LoaderCircle className="spin" />
            <h2>Đang mở kế hoạch</h2>
          </>
        )}
      </section>
    );
  const before = markers
    .slice(0, markers.indexOf(marker))
    .reduce((n, m) => n + m.items.length, 0);
  const hit = open
    .filter((f) => f.at !== null && f.marker_id === marker.marker_id)
    .map((f) => f.at! - before);
  const pick = (index: number, spot: XY) => {
    const old = open.find(
      (f) => f.at === before + index && f.spread === (lay?.id ?? null),
    );
    if (old) void flaws.drop(old.id);
    else
      void flaws.add(
        before + index,
        layersOn(lay?.layers ?? 1, layers),
        lay?.id ?? null,
        spot,
      );
  };
  const waiting = recuts.find((r) => !r.done),
    fresh = !!waiting && current(waiting, open);
  return (
    <div className="cloth-page recut-page">
      <section className="glass panel">
        <div className="title">
          <h2>Bấm vào mảnh bị lỗi vải</h2>
          {markers.length > 1 && (
            <div className="examples" role="tablist" aria-label="Sơ đồ">
              {markers.map((m) => (
                <button
                  key={m.marker_id}
                  role="tab"
                  aria-selected={m === marker}
                  onClick={() => setAt(markers.indexOf(m))}
                >
                  Sơ đồ {m.marker_id}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="strip">
          <Sheet
            W={table.W}
            items={marker.items}
            margin={table.margin}
            length={reach(marker.items)}
            names
            bad={hit}
            onPick={pick}
          />
        </div>
        <div className="fields recut-where">
          <label>
            Bàn trải
            <select
              aria-label="Bàn trải có lỗi"
              value={lay?.id ?? ""}
              onChange={(e) => setPicked(+e.target.value)}
            >
              {lays.map((s) => (
                <option key={s.id} value={s.id}>
                  Bàn {s.id} · {fmt(s.layers)} lớp
                </option>
              ))}
            </select>
          </label>
          <NumberField
            label="Số lớp bị lỗi"
            name="Số lớp bị lỗi"
            whole
            value={layersOn(lay?.layers ?? 1, layers)}
            onChange={(n) => setLayers(n ?? 1)}
            onBad={() => {}}
          />
        </div>
      </section>
      <section className="glass panel cloth-side">
        <h2>Mảnh cần cắt lại</h2>
        {flaws.error && (
          <p className="hint alert" role="alert">
            <AlertTriangle />
            {flaws.error}
          </p>
        )}
        {open.length ? (
          <ul className="spoilt" aria-label="Mảnh cần cắt lại">
            {open.map((f) => (
              <li key={f.id}>
                <Tag size={f.size} />
                <span className="what">
                  <b>{f.piece_id}</b>
                  <small>
                    Bộ {f.set_id} · Sơ đồ {f.marker_id}
                    {f.spread !== null && ` · Bàn ${f.spread}`} ·{" "}
                    {fmt(f.layers)} lớp
                  </small>
                </span>
                <button
                  className="icon"
                  aria-label={`Bỏ ${f.piece_id} bộ ${f.set_id}`}
                  disabled={!!busy}
                  onClick={() => void flaws.drop(f.id)}
                >
                  <X />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="note">
            Chưa có mảnh nào. Đơn hàng không đổi, chỉ cắt lại đúng mảnh hỏng.
          </p>
        )}
        {open.length > 0 && !fresh && (
          <button
            className="btn primary"
            disabled={!!busy}
            onClick={() => void flaws.make()}
          >
            {busy === "make" ? <LoaderCircle className="spin" /> : <Scissors />}
            {waiting ? "Lập lại sơ đồ cắt bù" : "Lập sơ đồ cắt bù"}
          </button>
        )}
        <p className="note">
          {flaws.shared
            ? "Danh sách này dùng chung với app của tổ cắt."
            : "Tạo phiếu cắt để tổ cắt thấy danh sách này trên app."}
        </p>
      </section>
      {[...recuts].reverse().map((r) => (
        <Small
          key={r.id}
          {...{ r, name }}
          patterns={table.patterns}
          W={table.W}
          margin={table.margin}
          old={!current(r, open)}
          busy={!!busy}
          last={r.id === recuts.at(-1)!.id}
          finish={(done) => void flaws.finish(r.id, done)}
        />
      ))}
    </div>
  );
}

const TALL = 320; // px, as in final.css

/** The small marker with what the table needs to lay and cut it. */
function Small({
  r,
  W,
  margin,
  patterns,
  name,
  old,
  busy,
  last,
  finish,
}: {
  r: Recut;
  W: number;
  margin: { bottom: number; top: number };
  patterns: Piece[];
  name: string;
  /** The list of flaws has changed since. */
  old: boolean;
  busy: boolean;
  last: boolean;
  finish: (done: boolean) => void;
}) {
  const items = useMemo<Item[]>(
    () => toItems({ W, order: {}, pieces: patterns }, r.items ?? [], r.id),
    [r.items, W, patterns, r.id],
  );
  const facts: [string, string][] = [
    ["Số lớp", fmt(r.layers)],
    ["Dài", fmt(r.length, 3) + " m"],
    ["Vải cắt bù", fmt(r.fabric, 2) + " m"],
    ["Số mảnh", fmt(r.pieces.reduce((n, p) => n + p.count, 0))],
  ];
  return (
    <section
      className="glass panel recut-small"
      aria-label={"Sơ đồ cắt bù " + r.id}
    >
      <div className="title">
        <div className="tools wrap">
          <h2>Sơ đồ cắt bù {r.id}</h2>
          {r.done && (
            <span className="chip mint">
              <Check />
              Đã cắt bù
            </span>
          )}
        </div>
        <div className="tools">
          <button
            className="link"
            disabled={!items.length}
            onClick={() =>
              download(
                `${name}-cat-bu-${r.id}.svg`,
                vectorFile(W, r.length * 1000, items),
                "image/svg+xml",
              )
            }
          >
            <Download />
            SVG
          </button>
          {(last || !r.done) && (
            <button
              className={r.done ? "btn" : "btn primary"}
              disabled={busy || (old && !r.done)}
              onClick={() => finish(!r.done)}
            >
              {r.done ? <Undo2 /> : <Check />}
              {r.done ? "Hoàn tác" : "Đã cắt bù"}
            </button>
          )}
        </div>
      </div>
      {old && (
        <p className="hint">
          Danh sách lỗi đã đổi. Lập lại sơ đồ trước khi cắt.
        </p>
      )}
      <dl className="cloth-facts">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {items.length > 0 && (
        <div className="strip">
          <Sheet
            W={W}
            items={items}
            margin={margin}
            length={r.length * 1000}
            tall={TALL}
            names
          />
        </div>
      )}
    </section>
  );
}

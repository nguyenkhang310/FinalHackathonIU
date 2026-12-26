import { useEffect, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  CircleCheck,
  Download,
  LoaderCircle,
  Pencil,
  Undo2,
} from "lucide-react";
import {
  bare,
  download,
  fmt,
  modes,
  ranked,
  ratioText,
  sizes,
  vectorFile,
  type Marker,
  type Mode,
  type Settings,
  type Size,
  type Source,
} from "./domain";
import { reach, Sheet } from "./Drawing";
import { layerText, Tag } from "./Panels";
import type { Desk, Reached } from "./useDesk";
import { useDrop } from "./useDrop";

/** Whether the layout on the desk may be cut. */
export function Verdict({ desk }: { desk: Desk }) {
  const errors = desk.busy ? 0 : (desk.report?.errors.length ?? 0);
  return (
    <div role="status">
      {desk.busy ? (
        <span className="chip sky">
          <LoaderCircle className="spin" />
          {desk.live ? "Sơ đồ tốt nhất đang có" : "Đang giác"}
        </span>
      ) : errors ? (
        <span className="chip danger">
          <AlertTriangle />
          {errors} lỗi
        </span>
      ) : desk.checking || !desk.report ? (
        <span className="chip">
          <LoaderCircle className="spin" />
          Đang kiểm tra
        </span>
      ) : (
        <span className="chip mint verdict">
          <CircleCheck />
          Hợp lệ
        </span>
      )}
    </div>
  );
}

/** Which plan every page shows. */
export function PlanSelect({ desk, busy }: { desk: Desk; busy?: boolean }) {
  if (!desk.docs.length) return null;
  return (
    <select
      className="strategy"
      value={desk.index}
      aria-label="Phương án đang xem"
      disabled={busy}
      onChange={(e) => desk.setIndex(+e.target.value)}
    >
      {desk.docs.map((d, i) => {
        const m = d.report?.metrics;
        return (
          <option key={d.id} value={i}>
            Phương án {i + 1} · {m ? fmt(m.efficiency, 2) + "%" : "có lỗi"}
            {i === desk.best ? " (đề xuất)" : ""}
          </option>
        );
      })}
    </select>
  );
}

/** The markers of the chosen plan. Pieces can be dragged; turning, locking and
 * removing them is on the editing page. */
export function Layouts({
  desk,
  source,
  settings,
  auto,
  seconds,
  notify,
  edit,
  children,
}: {
  desk: Desk;
  source: Source;
  settings: Settings;
  auto: boolean;
  seconds: number;
  notify: (s: string) => void;
  /** Open one marker on the editing page. */
  edit: (at: number) => void;
  children?: ReactNode;
}) {
  const { W } = source.data,
    plan = desk.kind === "plan";
  const hand = useDrop({ desk, source, settings, auto, seconds, notify });
  // The size brought forward, and the marker it was chosen on.
  const [picked, pick] = useState<{ size: Size; at: number } | null>(null);
  useEffect(() => pick(null), [desk.doc?.id, desk.busy]);
  const errors = ranked(desk.report?.errors ?? [], desk.marker?.marker_id);
  const markers = desk.live
    ? [desk.live]
    : desk.busy && desk.job?.kind === "plan"
      ? []
      : (desk.doc?.markers ?? []);
  const card = (m: Marker, i: number) => {
    const long = reach(m.items),
      told = desk.live ? null : desk.report?.markers[i];
    const size = picked?.at === i ? picked.size : null;
    const reached = desk.live ? desk.job?.live?.efficiency : told?.efficiency;
    return (
      <article className="layout" key={desk.live ? "live" : m.marker_id}>
        <div className="title">
          <h3>
            {plan && !desk.live
              ? "Sơ đồ " + m.marker_id
              : "Sơ đồ " + ratioText(m.ratio)}
          </h3>
          <dl>
            {plan && !desk.live && (
              <div>
                <dt>Số bộ</dt>
                <dd className={"ratio" + (size ? " chosen" : "")}>
                  {sizes
                    .filter((s) => m.ratio[s])
                    .map((s) => (
                      <button
                        key={s}
                        aria-label={`Làm nổi cỡ ${s} trên sơ đồ ${m.marker_id}`}
                        title={`Làm nổi các mảnh cỡ ${s}`}
                        aria-pressed={size === s}
                        onClick={() =>
                          pick(size === s ? null : { size: s, at: i })
                        }
                      >
                        <Tag size={s} /> {m.ratio[s]}
                      </button>
                    ))}
                </dd>
              </div>
            )}
            <div>
              <dt>Dài</dt>
              <dd>{fmt(long / 1000, 3)} m</dd>
            </div>
            <div>
              <dt>Hiệu suất</dt>
              <dd>{reached == null ? "—" : fmt(reached, 2) + "%"}</dd>
            </div>
            {plan && !desk.live && (
              <div>
                <dt>Số lớp</dt>
                <dd>{layerText(m.spreads)}</dd>
              </div>
            )}
          </dl>
          {!desk.busy && (
            <div className="tools">
              <button
                className="link"
                title="Tải sơ đồ SVG theo milimét"
                aria-label={"Tải SVG sơ đồ " + m.marker_id}
                onClick={() =>
                  download(
                    `${bare(source.name)}-so-do-${m.marker_id}.svg`,
                    vectorFile(W, long, m.items),
                    "image/svg+xml",
                  )
                }
              >
                <Download />
                SVG
              </button>
              <button
                className="link"
                aria-label={"Chỉnh sửa sơ đồ " + m.marker_id}
                onClick={() => edit(i)}
              >
                <Pencil />
                Chỉnh sửa
              </button>
            </div>
          )}
        </div>
        <div className="strip">
          <Sheet
            W={W}
            items={m.items}
            margin={settings.margin}
            length={long}
            size={size}
            table={settings.limits.max_length}
            bad={desk.busy ? undefined : told?.bad}
            onDrop={
              desk.busy || hand.moving
                ? undefined
                : (...move) => void hand.drop(i, ...move)
            }
          />
        </div>
      </article>
    );
  };
  return (
    <section className="glass panel layouts" aria-label="Kết quả">
      <div className="title">
        <div className="tools wrap">
          <h2>Sơ đồ cắt vải</h2>
          <Verdict desk={desk} />
        </div>
        <div className="tools">
          {!desk.busy && !!desk.doc?.past.length && (
            <button className="btn" onClick={desk.undo}>
              <Undo2 />
              Hoàn tác
            </button>
          )}
          {plan && !desk.busy && <PlanSelect desk={desk} />}
        </div>
      </div>
      {!desk.busy && errors.length > 0 && (
        <div className="hint alert" role="alert">
          <AlertTriangle />
          {errors[0]}
          {errors.length > 1 && ` Còn ${errors.length - 1} lỗi khác.`}
          <button className="link push" onClick={() => edit(desk.at)}>
            Mở để sửa
          </button>
        </div>
      )}
      {markers.map(card)}
      {!desk.busy && <div className="board-foot">{children}</div>}
    </section>
  );
}

/** The three rotation modes on the same order. */
export function Modes({
  current,
  reached,
  busy,
  choose,
  all,
}: {
  current: Mode;
  reached: Record<Mode, Reached | null>;
  busy: boolean;
  choose: (m: Mode) => void;
  all: () => void;
}) {
  const list = Object.keys(modes) as Mode[];
  const least = Math.min(...list.map((m) => reached[m]?.fabric ?? Infinity));
  return (
    <section className="glass panel">
      <div className="title">
        <h2>So sánh chế độ quay</h2>
        <button className="btn" disabled={busy} onClick={all}>
          Tính cả 3 chế độ
        </button>
      </div>
      <div className="tablebox">
        <table>
          <thead>
            <tr>
              <th>Chế độ</th>
              <th>Cách đặt chi tiết</th>
              <th className="num">Hiệu suất (%)</th>
              <th className="num">Vải sử dụng (m)</th>
              <th className="num">Tốn thêm (m)</th>
              <th className="num">Số sơ đồ</th>
            </tr>
          </thead>
          <tbody>
            {list.map((m) => {
              const r = reached[m];
              return (
                <tr key={m} aria-current={m === current || undefined}>
                  <td>
                    <button
                      className="link"
                      disabled={busy}
                      onClick={() => choose(m)}
                    >
                      {modes[m][0]}
                    </button>
                  </td>
                  <td>
                    {modes[m][1]}
                    {r?.old && " Kết quả tính trước khi đổi thiết lập."}
                  </td>
                  <td className="num">
                    <b>{r ? fmt(r.efficiency, 2) : "Chưa tính"}</b>
                  </td>
                  <td className="num">{r ? fmt(r.fabric, 2) : "—"}</td>
                  <td className="num">
                    {r ? fmt(Math.max(0, r.fabric - least), 2) : "—"}
                  </td>
                  <td className="num">{r ? r.markers : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

import { useEffect, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  CircleCheck,
  Download,
  LoaderCircle,
  Pencil,
  Square,
  Undo2,
} from "lucide-react";
import {
  bare,
  download,
  fmt,
  MODES,
  modes,
  ranked,
  ratioText,
  sizesOf,
  vectorFile,
  type Marker,
  type Metrics,
  type Mode,
  type Settings,
  type Size,
  type Source,
} from "./domain";
import { reach, Sheet } from "./Drawing";
import { layerText, Tag } from "./Panels";
import type { Desk } from "./useDesk";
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
export function PlanSelect({
  desk,
  busy,
  short,
}: {
  desk: Desk;
  busy?: boolean;
  /** The word Phương án stands above the field already. */
  short?: boolean;
}) {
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
            {short ? "" : "Phương án "}
            {i + 1} · {m ? fmt(m.efficiency, 2) + "%" : "có lỗi"}
            {i === desk.best ? (short ? " đề xuất" : " (đề xuất)") : ""}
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
                  {sizesOf(m.ratio).map((s) => (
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
      {!desk.busy && (
        <>
          <div className="board-foot">{children}</div>
          <p className="note">
            Thuật toán tối ưu lập sơ đồ, bộ kiểm tra riêng soát từng mảnh, người
            dùng duyệt trước khi cắt.
          </p>
        </>
      )}
    </section>
  );
}

const STATE = { queued: "Đang chờ", running: "Đang tính" } as const;

/** The eight indicators of the exam for all three rotation modes, and what each rule
 * about the direction costs. */
export function AllModes({
  desk,
  current,
  choose,
  all,
  busy,
  stop,
  price,
  part,
}: {
  desk: Desk;
  current: Mode;
  choose: (m: Mode) => void;
  all: () => void;
  /** Something runs, or a setting is not a number. */
  busy: boolean;
  /** Only while something runs, where the setup strip is not on the page. */
  stop?: () => void;
  /** Đồng for a metre of cloth, null when it is not known. */
  price: number | null;
  /** The overview has the cards on top and the table at the end. */
  part?: "cards" | "table";
}) {
  const { reached, jobs, faults, working } = desk;
  const got = MODES.flatMap((m) => reached[m] ?? []);
  const least = Math.min(...got.map((r) => r.metrics.fabric)),
    whole = got.length === MODES.length && !working.length;
  const list = (rows: [string, string][]) => (
    <ul>
      {rows.map(([a, b]) => (
        <li key={a}>
          <span>{a}</span> <b>{b}</b>
        </li>
      ))}
    </ul>
  );
  const more = (m: Metrics) => Math.max(0, m.fabric - least);
  const rows: [string, string, (m: Metrics) => ReactNode][] = [
    ["Số lượng sơ đồ", "Sơ đồ", (m) => fmt(m.marker_count)],
    ["Số bàn trải", "Bàn", (m) => fmt(m.spread_count)],
    [
      "Chiều dài từng sơ đồ",
      "m",
      (m) =>
        list(m.markers.map((k) => ["Sơ đồ " + k.marker_id, fmt(k.length, 3)])),
    ],
    [
      "Hiệu suất giác sơ đồ",
      "%",
      (m) =>
        list([
          ...m.markers.map((k): [string, string] => [
            "Sơ đồ " + k.marker_id,
            fmt(k.efficiency, 2),
          ]),
          ["Toàn đơn hàng", fmt(m.efficiency, 2)],
        ]),
    ],
    ["Tổng lượng vải sử dụng", "m", (m) => fmt(m.fabric, 2)],
    [
      "Định mức bình quân và định mức từng cỡ",
      "m/sản phẩm",
      (m) =>
        list([
          ["Bình quân", fmt(m.consumption, 4)],
          ...sizesOf(m.consumption_by_size).map((s): [string, string] => [
            "Cỡ " + s,
            fmt(m.consumption_by_size[s]!, 4),
          ]),
        ]),
    ],
    ["Lượng vải thừa", "m", (m) => fmt(m.waste, 2)],
    ["Thời gian xử lý", "Phút", (m) => fmt(m.minutes, 2)],
  ];
  const cost: typeof rows = [
    ["Tốn thêm so với chế độ ít vải nhất", "m", (m) => fmt(more(m), 2)],
  ];
  if (price !== null)
    cost.push(["Thành tiền theo giá vải", "đ", (m) => fmt(more(m) * price)]);
  const line = ([name, unit, value]: (typeof rows)[number], i?: number) => (
    <tr key={name}>
      <td>{i === undefined ? "" : i + 1}</td>
      <th scope="row">{name}</th>
      {MODES.map((m) => (
        <td key={m} aria-current={m === current || undefined}>
          {reached[m] ? value(reached[m].metrics) : "—"}
        </td>
      ))}
      <td>{unit}</td>
    </tr>
  );
  const table = got.length > 0 && (
    <div className="tablebox">
      <table>
        <thead>
          <tr>
            <th>STT</th>
            <th>Chỉ tiêu</th>
            {MODES.map((m) => (
              <th key={m} aria-current={m === current || undefined}>
                {modes[m][0]}
              </th>
            ))}
            <th>Đơn vị</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(line)}
          {got.length > 1 && cost.map((row) => line(row))}
        </tbody>
      </table>
    </div>
  );
  if (part === "table")
    return (
      <section className="glass panel trio" aria-label="Bảng chỉ tiêu">
        <h2>Bảng chỉ tiêu</h2>
        {table}
      </section>
    );
  return (
    <section className="glass panel trio" aria-label="So sánh chế độ quay">
      <div className="title">
        <div className="tools wrap">
          <h2>Cả 3 chế độ quay</h2>
          {whole && (
            <span className="chip mint">
              Trung bình{" "}
              {fmt(
                got.reduce((n, r) => n + r.metrics.efficiency, 0) / got.length,
                2,
              )}
              %
            </span>
          )}
        </div>
        {part ? null : stop ? (
          <button className="btn" disabled={desk.stopping} onClick={stop}>
            <Square />
            Dừng xếp
          </button>
        ) : (
          <button className="btn" disabled={busy} onClick={all}>
            Tính cả 3 chế độ
          </button>
        )}
      </div>
      <div
        className="trio-cards"
        role="radiogroup"
        aria-label="Chế độ đang xem"
      >
        {MODES.map((m) => {
          const r = reached[m],
            job = jobs[m],
            runs = working.includes(m) && job;
          return (
            <button
              key={m}
              role="radio"
              aria-checked={m === current}
              title={modes[m][1]}
              onClick={() => choose(m)}
            >
              <span>
                {modes[m][0]}
                {whole && r!.metrics.fabric === least && (
                  <small>Ít vải nhất</small>
                )}
              </span>
              <b>
                {runs ? (
                  <LoaderCircle className="spin" />
                ) : r ? (
                  fmt(r.metrics.efficiency, 2) + "%"
                ) : (
                  "—"
                )}
              </b>
              <em>
                {runs
                  ? STATE[job.status as keyof typeof STATE] +
                    (job.status === "running"
                      ? ` ${fmt(Math.min(job.elapsed, job.seconds))} / ${fmt(job.seconds)} giây`
                      : "")
                  : r
                    ? fmt(r.metrics.fabric, 2) + " m vải"
                    : faults[m] || "Chưa tính"}
              </em>
              {r?.old && !runs && <em>Tính trước khi đổi thiết lập</em>}
              <i
                className="bar"
                style={{
                  width: runs
                    ? Math.min(100, (100 * job.elapsed) / job.seconds) + "%"
                    : (r?.metrics.efficiency ?? 0) + "%",
                }}
              />
            </button>
          );
        })}
      </div>
      {!part && table}
    </section>
  );
}

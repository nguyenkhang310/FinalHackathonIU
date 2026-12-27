import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Bandage,
  Clapperboard,
  Copy,
  Eye,
  History as Clock,
  LoaderCircle,
  LockKeyhole,
  Printer,
  QrCode,
  RefreshCw,
  Route as Way,
  Square,
  Undo2,
  WandSparkles,
  X,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import {
  bare,
  date,
  errorText,
  fmt,
  ratioText,
  inOrder,
  total,
  toMarkers,
  type Marker,
} from "./domain";
import { NumberField, spell, times } from "./Config";
import { reach, Sheet } from "./Drawing";
import { layerText, Tag } from "./Panels";
import { openFlaws } from "./useFlaws";
import type {
  Drawings,
  Option,
  Production,
  Replanning,
  State,
  Tally,
  Version,
} from "./useReplan";

const STATES: Record<State, string> = {
  pending: "Chưa cắt",
  doing: "Đang cắt",
  done: "Đã cắt",
};
const signed = (n: number, places = 0) =>
  (n > 0 ? "+" : n < 0 ? "−" : "") + fmt(Math.abs(n), places);

// --- Progress ------------------------------------------------------------------

const parts = [
  ["done", "Đã cắt"],
  ["doing", "Đang cắt"],
  ["rest", "Chưa cắt"],
  ["extra", "Phát sinh"],
  ["surplus", "Dư"],
] as const;
/** The order in five parts. What was cut beyond the order counts as surplus once. */
function partsOf(tally: Tally, before: boolean) {
  const sum = { done: 0, doing: 0, rest: 0, extra: 0, surplus: 0 };
  for (const r of tally.sizes) {
    const fixed = r.done + r.doing,
      want = before ? r.now : r.order;
    const over = Math.max(0, fixed - want),
      need = Math.max(0, want - fixed),
      old = Math.max(0, r.now - fixed);
    const doing = Math.max(0, r.doing - over);
    sum.doing += doing;
    sum.done += r.done - (over - (r.doing - doing));
    sum.surplus += over;
    sum.extra += Math.max(0, need - old);
    sum.rest += Math.min(need, old);
  }
  return sum;
}
function Progress({ tally }: { tally: Tally }) {
  const bars = [
    ["Trước", partsOf(tally, true), tally.total.now],
    ["Sau", partsOf(tally, false), tally.total.order],
  ] as const;
  const most = Math.max(
    1,
    ...bars.map(([, p]) => parts.reduce((n, [k]) => n + p[k], 0)),
  );
  return (
    <section className="glass panel flow-bars" aria-label="Tiến độ đơn hàng">
      <h2>Tiến độ trước và sau thay đổi</h2>
      {bars.map(([name, p, order]) => (
        <div className="flow-row" key={name}>
          <span>{name}</span>
          <div
            className="flow-bar"
            role="img"
            aria-label={
              `${name}: ` +
              parts
                .filter(([k]) => p[k])
                .map(([k, text]) => `${text.toLowerCase()} ${fmt(p[k])}`)
                .join(", ")
            }
          >
            {parts.map(
              ([k, text]) =>
                p[k] > 0 && (
                  <i
                    key={k}
                    className={k}
                    style={{ width: (100 * p[k]) / most + "%" }}
                    title={`${text}: ${fmt(p[k])} sản phẩm`}
                  >
                    {p[k] / most > 0.05 && fmt(p[k])}
                  </i>
                ),
            )}
          </div>
          <b>{fmt(order)}</b>
        </div>
      ))}
      <p className="flow-key">
        {parts.map(([k, text]) => (
          <span key={k}>
            <i className={k} />
            {text}
          </span>
        ))}
      </p>
    </section>
  );
}

// --- Quantities ------------------------------------------------------------------

function Amounts({ plan, tally }: { plan: Replanning; tally: Tally }) {
  const now = plan.now!,
    wrong = useRef(new Set<string>()),
    [bad, setBad] = useState(0);
  const onBad = (name: string, is: boolean) => {
    wrong.current[is ? "add" : "delete"](name);
    setBad(wrong.current.size);
  };
  // A size without a pattern in the file can never be cut.
  const rows = inOrder([...now.available, ...tally.sizes.map((r) => r.size)]);
  const none = { first: 0, now: 0, order: 0, done: 0, doing: 0 };
  return (
    <section className="glass panel amounts">
      <div className="title">
        <h2>Số lượng theo cỡ</h2>
        {plan.edited && (
          <button
            className="link"
            disabled={plan.busy}
            onClick={() => plan.reset()}
          >
            <Undo2 />
            Về đơn đang chạy
          </button>
        )}
      </div>
      <div className="tablebox">
        <table>
          <thead>
            <tr>
              <th>Cỡ</th>
              <th className="num">Đơn ban đầu</th>
              <th className="num">Đã cắt</th>
              <th className="num">Đang cắt</th>
              <th>Đơn mới</th>
              <th className="num">Chênh lệch</th>
              <th className="num">Còn cần cắt</th>
              <th className="num">Dư</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const r = tally.sizes.find((k) => k.size === s) ?? {
                ...none,
                ...{ need: 0, surplus: 0 },
              };
              const by = r.order - r.now;
              return (
                <tr key={s}>
                  <td>
                    <Tag size={s} />
                  </td>
                  <td className="num">{fmt(r.first)}</td>
                  <td className="num">{fmt(r.done)}</td>
                  <td className="num">{fmt(r.doing)}</td>
                  <td className="amount">
                    <fieldset disabled={plan.busy}>
                      <NumberField
                        label=""
                        name={"Đơn mới cỡ " + s}
                        whole
                        empty={0}
                        placeholder="0"
                        value={plan.order[s] ?? 0}
                        onChange={(n) =>
                          plan.setOrder({ ...plan.order, [s]: n ?? 0 })
                        }
                        onBad={onBad}
                        title={
                          now.versions.length > 1
                            ? `Đơn đang chạy: ${fmt(r.now)}`
                            : undefined
                        }
                      />
                    </fieldset>
                  </td>
                  <td className={"num" + (by ? " moved" : "")}>
                    {by ? signed(by) : "0"}
                  </td>
                  <td className="num">
                    <b>{fmt(r.need)}</b>
                  </td>
                  <td className={"num" + (r.surplus ? " over" : "")}>
                    {fmt(r.surplus)}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th>Tổng</th>
              <td className="num">{fmt(tally.total.first)}</td>
              <td className="num">{fmt(tally.total.done)}</td>
              <td className="num">{fmt(tally.total.doing)}</td>
              <td className="amount-sum">{fmt(tally.total.order)}</td>
              <td className="num">
                {signed(tally.total.order - tally.total.now)}
              </td>
              <td className="num">{fmt(tally.total.need)}</td>
              <td className="num">{fmt(tally.total.surplus)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      {tally.total.surplus > 0 && (
        <p className="hint alert">
          <AlertTriangle />
          Đã cắt hoặc đang cắt nhiều hơn đơn mới{" "}
          {tally.sizes
            .filter((r) => r.surplus)
            .map((r) => `${fmt(r.surplus)} chiếc cỡ ${r.size}`)
            .join(", ")}
          . Phần này được giữ lại và ghi là hàng dư.
        </p>
      )}
      <fieldset className="fields bounds" disabled={plan.busy}>
        {(
          [
            ["max_layers", "Số lớp tối đa", true],
            ["max_sets", "Số bộ tối đa", true],
            ["max_length", "Chiều dài bàn (mm)", false],
          ] as const
        ).map(([k, name, whole]) => (
          <NumberField
            key={k}
            label={name}
            name={name}
            whole={whole}
            value={plan.limits?.[k] ?? null}
            placeholder={k === "max_layers" ? "80" : "Không giới hạn"}
            onChange={(n) => plan.setLimits({ ...plan.limits!, [k]: n })}
            onBad={onBad}
            title="Đổi nếu xưởng chuyển bàn cắt. Chỉ áp dụng cho phần chưa cắt."
          />
        ))}
      </fieldset>
      <Actions plan={plan} tally={tally} bad={bad > 0} />
    </section>
  );
}

function Actions({
  plan,
  tally,
  bad,
}: {
  plan: Replanning;
  tally: Tally;
  bad: boolean;
}) {
  const { job, busy, sending } = plan;
  const why = bad
    ? "Có ô nhập chưa đúng"
    : !tally.total.order
      ? "Đơn mới chưa có sản phẩm nào"
      : "";
  return (
    <div className="replan-actions">
      <button
        className="btn"
        disabled={busy || !!sending || !!why}
        title={why || "Xem bàn nào giữ được, chưa tính sơ đồ mới"}
        onClick={() => void plan.preview()}
      >
        {sending === "preview" ? <LoaderCircle className="spin" /> : <Eye />}
        Xem trước thay đổi
      </button>
      {busy ? (
        <button
          className="btn stop"
          disabled={!!sending}
          onClick={() => void plan.stop()}
        >
          <Square />
          Dừng tối ưu
        </button>
      ) : (
        <button
          className="btn primary"
          disabled={!!sending || !!why}
          title={why || "Chỉ tính phần còn lại, chưa đổi phiếu"}
          onClick={() => void plan.run()}
        >
          <WandSparkles />
          Tự động lập lại kế hoạch
        </button>
      )}
      <label>
        Thời gian
        <select
          aria-label="Thời gian lập lại"
          value={plan.seconds}
          disabled={busy}
          onChange={(e) => plan.setSeconds(+e.target.value)}
        >
          {[...new Set([...times.plan, 40])]
            .sort((a, b) => a - b)
            .map((t) => (
              <option key={t} value={t}>
                {spell(t)}
              </option>
            ))}
        </select>
      </label>
      {busy && job && (
        <div className="progress" role="status">
          <LoaderCircle className="spin" />
          {job.status === "queued"
            ? "Đang chờ tới lượt"
            : "Đang giác " +
              ratioText(
                job.steps.find((s) => s.state === "run")?.ratio ??
                  job.live?.ratio ??
                  {},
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
      )}
    </div>
  );
}

// --- Spreads ----------------------------------------------------------------------

/** What happens to a spread, as far as it is known by now. */
function verdict(
  t: Production["spreads"][number],
  plan: Replanning,
): [string, string, ReactNode?] {
  if (t.status !== "pending")
    return [
      "locked",
      t.status === "done" ? "Giữ nguyên, đã cắt" : "Giữ nguyên, đang cắt",
      <LockKeyhole aria-label="Khóa" />,
    ];
  const { option, fresh, impact } = plan;
  if (option && fresh)
    return option.kept.includes(t.id)
      ? ["stays", "Giữ lại"]
      : ["goes", option.kind === "stop" ? "Bỏ, đã đủ hàng" : "Tối ưu lại"];
  const row = impact?.spreads.find((s) => s.id === t.id);
  if (!row) return ["", "—"];
  return row.fits ? ["stays", "Có thể giữ"] : ["goes", row.why];
}
function Spreads({
  plan,
  look,
}: {
  plan: Replanning;
  look: (marker: number) => void;
}) {
  const now = plan.now!,
    ratio = new Map(now.markers.map((m) => [m.marker_id, m.ratio]));
  const { option, fresh } = plan,
    fresh_ = option && fresh ? option.tables.filter((t) => t.id === null) : [],
    made = new Map(
      option?.metrics?.markers.map((m) => [m.marker_id, m.ratio]) ?? [],
    );
  return (
    <section className="glass panel spreads-panel">
      <div className="title">
        <h2>Bàn trải</h2>
        <span className="chip">
          {fmt(now.spreads.filter((t) => t.status === "done").length)}/
          {fmt(now.spreads.length)} đã cắt
        </span>
      </div>
      <div className="tablebox tall">
        <table>
          <thead>
            <tr>
              <th>Bàn</th>
              <th>Sơ đồ</th>
              <th>Tỷ lệ cỡ</th>
              <th className="num">Số lớp</th>
              <th className="num">Sản phẩm</th>
              <th>Trạng thái</th>
              <th>Quyết định</th>
            </tr>
          </thead>
          <tbody>
            {now.spreads.map((t) => {
              const [kind, text, icon] = verdict(t, plan),
                r = ratio.get(t.marker_id) ?? {};
              return (
                <tr key={t.id} data-decision={kind}>
                  <td>{t.id}</td>
                  <td>
                    <button
                      className="link"
                      onClick={() => look(t.marker_id)}
                      title="Xem sơ đồ"
                    >
                      {t.marker_id}
                    </button>
                  </td>
                  <td>{ratioText(r)}</td>
                  <td className="num">{fmt(t.layers)}</td>
                  <td className="num">{fmt(total(r) * t.layers)}</td>
                  <td>
                    <select
                      className={"state " + t.status}
                      aria-label={"Trạng thái bàn " + t.id}
                      value={t.status}
                      disabled={plan.busy || !!plan.sending || !plan.link}
                      onChange={(e) =>
                        void plan.mark(t.id, e.target.value as State)
                      }
                    >
                      {(Object.keys(STATES) as State[]).map((s) => (
                        <option key={s} value={s}>
                          {STATES[s]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <span className={"decision " + kind}>
                      {icon}
                      {text}
                    </span>
                  </td>
                </tr>
              );
            })}
            {fresh_.map((t, i) => {
              const r = made.get(t.marker_id) ?? {};
              return (
                <tr key={"new" + i} data-decision="new">
                  <td>Mới</td>
                  <td>{t.marker_id}</td>
                  <td>{ratioText(r)}</td>
                  <td className="num">{fmt(t.layers)}</td>
                  <td className="num">{fmt(total(r) * t.layers)}</td>
                  <td>—</td>
                  <td>
                    <span className="decision new">
                      {ratio.has(t.marker_id)
                        ? "Thêm bàn, sơ đồ cũ"
                        : "Thêm bàn, sơ đồ mới"}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// --- The ways to go on ---------------------------------------------------------------

const about: Record<Option["kind"], string> = {
  keep: "Dùng lại sơ đồ đã duyệt, chỉ giác thêm phần còn thiếu",
  mix: "Giữ các sơ đồ hiệu suất cao, giác lại phần còn lại",
  full: "Bỏ mọi bàn chưa cắt và lập kế hoạch mới cho phần còn cần",
  stop: "Phần đã cắt đủ cho đơn mới",
};
function Options({
  plan,
  apply,
  detail,
}: {
  plan: Replanning;
  apply: () => void;
  detail: () => void;
}) {
  const plans = plan.plans!,
    now = plan.now!;
  const least = Math.min(...plans.map((p) => p.compare.fabric)),
    calm = Math.min(...plans.map((p) => p.compare.changed));
  const rows: [string, (p: Option) => string, string?][] = [
    ["Vải cho phần còn lại", (p) => fmt(p.compare.fabric, 2) + " m"],
    [
      "Tổng vải cả đơn",
      (p) => fmt(p.compare.total, 2) + " m",
      "Gồm cả phần đã cắt và đang cắt",
    ],
    [
      "So với kế hoạch đang chạy",
      (p) => signed(p.compare.change, 2) + " m",
      `Kế hoạch đang chạy dùng ${fmt(now.fabric, 2)} m`,
    ],
    [
      "Hiệu suất phần còn lại",
      (p) =>
        p.compare.efficiency === null
          ? "—"
          : fmt(p.compare.efficiency, 2) + "%",
    ],
    ["Bàn giữ lại", (p) => fmt(p.compare.kept)],
    ["Bàn bị thay", (p) => fmt(p.compare.changed)],
    ["Bàn thêm mới", (p) => fmt(p.compare.added)],
    ["Sơ đồ mới", (p) => fmt(p.compare.new_markers)],
    ["Thời gian tính", (p) => fmt(p.compare.seconds, 1) + " giây"],
  ];
  return (
    <section className="glass panel options">
      <div className="title">
        <h2>So sánh phương án</h2>
        {!plan.fresh && (
          <span className="chip danger">Số liệu đã đổi, cần tính lại</span>
        )}
      </div>
      <div
        className="option-cards"
        role="radiogroup"
        aria-label="Phương án lập lại"
      >
        {plans.map((p, i) => (
          <button
            key={p.kind}
            role="radio"
            aria-checked={i === plan.index}
            className="option"
            onClick={() => plan.setIndex(i)}
          >
            <span className="option-name">
              <b>{p.title}</b>
              {i === plan.best && (
                <em className="chip mint">
                  {plans.length > 1 ? "Khuyến nghị" : "Duy nhất"}
                </em>
              )}
            </span>
            <small>{about[p.kind]}</small>
            <span className="option-tags">
              {plans.length > 1 && p.compare.fabric <= least + 1e-6 && (
                <em className="chip sky">Ít vải nhất</em>
              )}
              {plans.length > 1 && p.compare.changed === calm && (
                <em className="chip">Đổi ít bàn nhất</em>
              )}
            </span>
            <dl>
              {rows.map(([name, read, title]) => (
                <div key={name} title={title}>
                  <dt>{name}</dt>
                  <dd>{read(p)}</dd>
                </div>
              ))}
            </dl>
          </button>
        ))}
      </div>
      {plan.note && <p className="hint">{plan.note}</p>}
      {plans.length > 1 && (
        <p className="note">
          Khuyến nghị là phương án ít vải nhất. Trong khoảng 0,5% vải thì chọn
          phương án đổi ít bàn hơn.
        </p>
      )}
      <div className="replan-actions">
        <button
          className="btn"
          disabled={!plan.option?.result.markers.length}
          onClick={detail}
        >
          <Eye />
          Xem chi tiết phương án
        </button>
        <button
          className="btn primary"
          disabled={!plan.fresh || !!plan.sending || !plan.option}
          onClick={apply}
        >
          {plan.sending === "apply" && <LoaderCircle className="spin" />}
          Áp dụng kế hoạch mới
        </button>
      </div>
    </section>
  );
}

// --- Dialogs ---------------------------------------------------------------------------

export function Dialog({
  title,
  close,
  wide,
  children,
}: {
  title: string;
  close: () => void;
  wide?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return createPortal(
    <dialog
      ref={ref}
      className={"dispatch" + (wide ? " wide" : "")}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="title">
        <h2>{title}</h2>
        <button className="icon" aria-label="Đóng" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>,
    document.body,
  );
}
function Drawn({
  W,
  margin,
  markers,
}: {
  W: number;
  margin: { bottom: number; top: number };
  markers: Marker[];
}) {
  return markers.map((m) => (
    <section className="report-marker" key={m.marker_id}>
      <h3>
        Sơ đồ {m.marker_id} · {ratioText(m.ratio)}
      </h3>
      <p className="note">
        Dài {fmt(reach(m.items) / 1000, 3)} m · {fmt(m.items.length)} mảnh ·
        trải {layerText(m.spreads)} lớp
      </p>
      <Sheet
        W={W}
        items={m.items}
        margin={margin}
        length={reach(m.items)}
        names
      />
    </section>
  ));
}
const spreadsBy = (v: Version | Production) => {
  const by = new Map<number, number[]>();
  for (const t of v.spreads)
    by.set(t.marker_id, [...(by.get(t.marker_id) ?? []), t.layers]);
  return by;
};
export function markersOf(
  now: Production,
  v: Version | Production,
  d: Drawings,
) {
  const by = spreadsBy(v);
  return toMarkers(
    { W: now.W, order: {}, pieces: d.patterns ?? [] },
    {
      markers: [...by].map(([marker_id, spreads]) => ({ marker_id, spreads })),
      placements: d.placements,
    },
  );
}

/** One version of the ticket, or only one of its markers. */
function VersionView({
  plan,
  version,
  only,
}: {
  plan: Replanning;
  version: Version;
  only?: number;
}) {
  const [drawn, setDrawn] = useState<Drawings>(),
    [error, setError] = useState("");
  const { drawings } = plan;
  useEffect(() => {
    let gone = false;
    setDrawn(undefined);
    drawings(version.version)
      .then((d) => !gone && setDrawn(d))
      .catch((e) => !gone && setError(errorText(e)));
    return () => {
      gone = true;
    };
  }, [drawings, version.version]);
  const markers = useMemo(
    () => drawn && markersOf(plan.now!, version, drawn),
    [drawn, version],
  );
  if (error) return <p className="hint alert">{error}</p>;
  if (!markers) return <LoaderCircle className="spin" />;
  return (
    <Drawn
      W={plan.now!.W}
      margin={plan.now!.margin}
      markers={markers.filter((m) => only == null || m.marker_id === only)}
    />
  );
}
function Changes({ plan }: { plan: Replanning }) {
  const now = plan.now!,
    [open, setOpen] = useState<number | null>(null);
  return (
    <ol className="versions">
      {[...now.versions].reverse().map((v, i) => {
        const past = now.versions[now.versions.length - 2 - i];
        return (
          <li key={v.version}>
            <div className="title">
              <b>
                Bản {v.version} · {v.title}
              </b>
              <span className={"chip" + (i ? "" : " mint")}>
                {i ? "Đã thay" : "Đang dùng"}
              </span>
            </div>
            <p className="note">
              {date(v.at)} · {fmt(total(v.order))} sản phẩm (
              {ratioText(v.order)})
              {v.change && !!v.change.products && (
                <> · đơn {signed(v.change.products)}</>
              )}
            </p>
            <p className="note">
              {v.spreads.length} bàn · {fmt(v.fabric, 2)} m vải · hiệu suất{" "}
              {fmt(v.efficiency, 2)}%
              {v.change && <> · vải {signed(v.change.fabric, 2)} m</>}
            </p>
            {past?.replaced && (
              <p className="note">
                Đã cắt lúc đổi: {past.completed?.length || 0} bàn · giữ{" "}
                {past.kept?.length || 0} bàn chưa cắt
                {past.replaced.length > 0 && (
                  <> · thay bàn {past.replaced.join(", ")}</>
                )}
              </p>
            )}
            <button
              className="link"
              onClick={() => setOpen(open === v.version ? null : v.version)}
            >
              {open === v.version ? "Ẩn sơ đồ" : "Xem sơ đồ"}
            </button>
            {open === v.version && <VersionView plan={plan} version={v} />}
          </li>
        );
      })}
    </ol>
  );
}
/** The same code as before. Phones that have it open are told about the new plan. */
function Release({
  plan,
  token,
  mobile,
}: {
  plan: Replanning;
  token: string;
  mobile: boolean;
}) {
  const now = plan.now!,
    last = now.versions.at(-1)!,
    before = now.versions.at(-2),
    [told, setTold] = useState("");
  const link = location.origin + "/mobile/#ticket=" + token;
  const known = new Set(before?.spreads.map((t) => t.id)),
    added = last.spreads.filter((t) => !known.has(t.id));
  return (
    <div className="release">
      <p>
        <b>
          {bare(now.name)} · bản {now.version}
        </b>
        <br />
        {date(last.at)} · {fmt(total(last.order))} sản phẩm
      </p>
      {mobile ? (
        <div className="qr">
          <QRCodeSVG value={link} size={196} level="M" marginSize={4} />
        </div>
      ) : (
        <p className="hint">
          Máy chủ này chưa đóng gói app điện thoại nên chưa có mã quét. Chạy npm
          run app rồi mở lại trang.
        </p>
      )}
      {before && (
        <ul className="release-list">
          {!!before.replaced?.length && (
            <li>Không cắt nữa: bàn {before.replaced.join(", ")}</li>
          )}
          {!!added.length && (
            <li>
              Cắt thêm:{" "}
              {added
                .map(
                  (t) => `bàn ${t.id} (sơ đồ ${t.marker_id}, ${t.layers} lớp)`,
                )
                .join(", ")}
            </li>
          )}
          <li>
            Giữ nguyên {fmt(last.spreads.length - added.length)} bàn đã có trên
            phiếu
          </li>
        </ul>
      )}
      <p className="note">
        Mã QR không đổi. Điện thoại đang mở phiếu sẽ báo có kế hoạch mới. Mã
        dùng đến {date(now.expires)}.
      </p>
      <div className="actions">
        {mobile && (
          <button
            className="btn"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                setTold("Đã sao chép liên kết.");
              } catch {
                setTold(link);
              }
            }}
          >
            <Copy />
            Sao chép
          </button>
        )}
        <button className="btn primary" onClick={() => window.print()}>
          <Printer />
          In phiếu
        </button>
      </div>
      {told && (
        <p className="note" role="status">
          {told}
        </p>
      )}
    </div>
  );
}

// --- The page ----------------------------------------------------------------------------

export function Replan({
  plan,
  token,
  mobile,
  confirm,
  watch,
  recut,
  desk,
  foreign,
  blocked,
}: {
  plan: Replanning;
  token: string;
  mobile: boolean;
  confirm: (title: string, text: string, yes: string, go: () => void) => void;
  /** Show the plan of the ticket as a knife path or in 3D. */
  watch: (page: "path" | "film") => void;
  /** Opens the page with the pieces to cut again. */
  recut: () => void;
  /** Makes a ticket from the plan on the screen instead. */
  desk?: () => void;
  /** The file on the screen, when this ticket belongs to another run. */
  foreign: string;
  /** Another run is under way on the desk. */
  blocked: boolean;
}) {
  const { now, tally } = plan;
  const [open, setOpen] = useState<
    "history" | "release" | "detail" | { marker: number } | null
  >(null);
  const option = plan.option;
  const drawn = useMemo(
    () =>
      option && plan.job?.data ? toMarkers(plan.job.data, option.result) : [],
    [option, plan.job?.data],
  );
  if (!now || !tally)
    return (
      <section className="glass panel blank" role="status">
        <LoaderCircle className="spin" />
        <h2>{plan.link ? "Đang mở phiếu cắt" : "Đang kết nối máy chủ"}</h2>
      </section>
    );
  const latest = now.versions.at(-1)!,
    spoilt = openFlaws(now.flaws, now.recuts).length;
  const facts: [string, number, string, string?][] = [
    ["Đơn ban đầu", tally.total.first, ""],
    [
      "Đơn mới",
      tally.total.order,
      tally.total.order === tally.total.now
        ? ""
        : signed(tally.total.order - tally.total.now),
      "So với đơn đang chạy",
    ],
    ["Đã cắt", tally.total.done, ""],
    ["Đang cắt", tally.total.doing, ""],
    ["Còn cần cắt", tally.total.need, ""],
    ["Dư", tally.total.surplus, ""],
  ];
  const put = () =>
    confirm(
      "Áp dụng kế hoạch mới?",
      `Phiếu sang bản ${now.version + 1} theo phương án “${option!.title}”. ` +
        `${fmt(now.spreads.filter((t) => t.status !== "pending").length)} bàn đã cắt hoặc đang cắt giữ nguyên, ` +
        `${fmt(option!.compare.changed)} bàn chưa cắt bị thay, thêm ${fmt(option!.compare.added)} bàn. Mã QR không đổi.`,
      "Áp dụng",
      () => void plan.apply().then((ok) => ok && setOpen("release")),
    );
  return (
    <>
      <section className="glass panel ticket-bar">
        <div>
          <b>{bare(now.name)}</b>
          <span className="chip sky">Bản {now.version}</span>
          <small>
            {latest.title} · {date(latest.at)}
          </small>
        </div>
        <div className="tools">
          <button className="link" onClick={() => setOpen("history")}>
            <Clock />
            Xem lịch sử thay đổi
          </button>
          <button className="link" onClick={() => watch("path")}>
            <Way />
            Xem đường cắt
          </button>
          <button className="link" onClick={() => watch("film")}>
            <Clapperboard />
            Xem cắt 3D
          </button>
          <button
            className="link"
            disabled={!desk}
            title="Lấy phương án đang chọn ở Tổng quan"
            onClick={desk}
          >
            <RefreshCw />
            Tạo phiếu mới
          </button>
          <button className="btn" onClick={() => setOpen("release")}>
            <QrCode />
            Phát hành phiếu cắt cập nhật
          </button>
        </div>
      </section>
      {foreign && (
        <p className="hint">
          Đây là phiếu {bare(now.name)} đang mở lại, không phải kế hoạch{" "}
          {foreign} vừa tối ưu.
        </p>
      )}
      {!plan.link && (
        <p className="hint alert" role="alert">
          <AlertTriangle />
          Mất kết nối máy chủ, số liệu có thể đã cũ. Đang thử lại…
        </p>
      )}
      {plan.error && (
        <p className="hint alert" role="alert">
          <AlertTriangle />
          {plan.error}
          <button
            className="icon push"
            aria-label="Đóng lỗi"
            onClick={() => plan.setError("")}
          >
            <X />
          </button>
        </p>
      )}
      {now.issue && (
        <p className="hint alert">
          <AlertTriangle />
          Xưởng báo: {now.issue}
        </p>
      )}
      {spoilt > 0 && (
        <p className="hint">
          <Bandage />
          {fmt(spoilt)} mảnh bị lỗi vải, cần cắt bù.
          <button className="link push" onClick={recut}>
            Mở cắt bù
          </button>
        </p>
      )}
      {now.cloth && (
        <p className="hint">
          Xưởng đo khổ vải còn {fmt(now.cloth.width)} mm. Phần còn lại sẽ được
          giác trên khổ này.
        </p>
      )}
      <section className="stats six" aria-label="Tổng quan đơn hàng">
        <dl>
          {facts.map(([name, value, by, title]) => (
            <div className="stat" key={name} title={by ? title : undefined}>
              <dt>{name}</dt>
              <dd>
                {fmt(value)}
                <span>{by}</span>
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <Progress tally={tally} />
      <fieldset className="bare" disabled={blocked}>
        <div className="flow">
          <Amounts key={token + now.version} {...{ plan, tally }} />
        </div>
      </fieldset>
      {blocked && (
        <p className="hint">
          Đang có lượt xếp khác chạy. Chờ xong hoặc dừng lượt đó rồi lập lại kế
          hoạch.
        </p>
      )}
      {plan.plans && (
        <Options plan={plan} apply={put} detail={() => setOpen("detail")} />
      )}
      {plan.job?.status === "failed" && !plan.error && (
        <p className="hint alert" role="alert">
          <RefreshCw />
          Chưa lập lại được kế hoạch. Hãy tăng thời gian rồi thử lại.
        </p>
      )}
      <Spreads plan={plan} look={(marker) => setOpen({ marker })} />
      {open === "history" && (
        <Dialog title="Lịch sử thay đổi" close={() => setOpen(null)} wide>
          <Changes plan={plan} />
        </Dialog>
      )}
      {open === "release" && (
        <Dialog title="Phiếu cắt" close={() => setOpen(null)}>
          <Release plan={plan} token={token} mobile={mobile} />
        </Dialog>
      )}
      {open === "detail" && option && (
        <Dialog title={option.title} close={() => setOpen(null)} wide>
          <Drawn W={now.W} margin={now.margin} markers={drawn} />
        </Dialog>
      )}
      {open && typeof open === "object" && (
        <Dialog title={"Sơ đồ " + open.marker} close={() => setOpen(null)} wide>
          <VersionView plan={plan} version={latest} only={open.marker} />
        </Dialog>
      )}
    </>
  );
}

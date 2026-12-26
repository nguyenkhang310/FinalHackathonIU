import { useMemo, useRef, useState } from "react";
import {
  CircleCheck,
  FileCheck2,
  History as HistoryIcon,
  Printer,
  Trash2,
  Upload,
} from "lucide-react";
import {
  api,
  bare,
  date,
  errorText,
  fmt,
  modes,
  ratioText,
  sizes,
  states,
  toMarkers,
  total,
  type Marker,
  type Metrics,
  type Report as Check,
  type Row,
  type Settings,
  type Source,
  type Suggested,
} from "./domain";
import { Sheet, reach } from "./Drawing";
import { Indicators, layerText, PlanTable, Proposed, Tag } from "./Tables";
import { effective } from "./useDesk";

/** The Cutting Plan report. The browser prints it or saves it as a PDF. */
export function Report({
  source,
  settings,
  markers,
  metrics,
  suggested,
  title,
}: {
  source: Source;
  settings: Settings;
  markers: Marker[];
  metrics: Metrics;
  suggested: Suggested;
  title: string;
}) {
  const { order, W } = source.data,
    { margin } = settings;
  const angles = Object.entries(settings.angles);
  const [printed] = useState(() => date(Date.now() / 1000));
  return (
    <>
      <div className="report-bar">
        <p className="note">
          Trong hộp thoại in, chọn “Lưu thành PDF” và khổ giấy A4 ngang.
        </p>
        <button className="btn primary" onClick={() => window.print()}>
          <Printer />
          In hoặc lưu PDF
        </button>
      </div>
      <article className="report" data-theme="light">
        <header>
          <img src="/shipcode.png" alt="ShipCODE" />
          <div>
            <h1>Báo cáo Cutting Plan</h1>
            <p>
              Mã hàng <b>{bare(source.name)}</b> · {title} · Lập lúc {printed}
            </p>
          </div>
          <strong>
            {fmt(metrics.efficiency, 2)}%<span>hiệu suất toàn đơn</span>
          </strong>
        </header>
        <dl className="report-facts">
          <div>
            <dt>Khổ vải</dt>
            <dd>{fmt(W, W % 1 ? 1 : 0)} mm</dd>
          </div>
          <div>
            <dt>Đơn hàng</dt>
            <dd>
              {sizes
                .filter((s) => order[s])
                .map((s) => (
                  <span key={s}>
                    <Tag size={s} /> {fmt(order[s]!)}{" "}
                  </span>
                ))}
              · {fmt(total(order))} sản phẩm
            </dd>
          </div>
          <div>
            <dt>Chế độ quay</dt>
            <dd>
              {modes[settings.mode][0]}
              {settings.mode === "free" &&
                angles.length > 0 &&
                " · " + angles.map(([id, a]) => `${id} ${a}°`).join(", ")}
            </dd>
          </div>
          <div>
            <dt>Biên vải</dt>
            <dd>
              Trên {fmt(margin.top)} mm · dưới {fmt(margin.bottom)} mm
            </dd>
          </div>
        </dl>
        <PlanTable metrics={metrics} order={order} />
        <Proposed suggested={suggested} settings={settings} />
        <Indicators metrics={metrics} />
        {markers.map((m, i) => (
          <section className="report-marker" key={m.marker_id}>
            <h2>
              Sơ đồ {m.marker_id} <span>{ratioText(m.ratio)}</span>
            </h2>
            <p>
              Dài {fmt(metrics.markers[i].length, 3)} m · hiệu suất{" "}
              {fmt(metrics.markers[i].efficiency, 2)}% · {m.items.length} mảnh ·
              trải {layerText(m.spreads)} lớp
            </p>
            <Sheet
              W={W}
              items={m.items}
              margin={margin}
              length={reach(m.items)}
            />
          </section>
        ))}
        <footer>
          Kế hoạch và sơ đồ do phần mềm ShipCODE đề xuất, đã qua kiểm tra hình
          học và số lượng. Người phụ trách xem lại trước khi cắt. Mũi tên và số
          độ trên mảnh là chiều đặt so với tệp rập.
        </footer>
      </article>
    </>
  );
}

/** Read a result file again and judge it against the open input file. */
export function Verify({
  source,
  settings,
}: {
  source: Source;
  settings: Settings;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [out, setOut] = useState<{ name: string; report: Check }>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const rules = useMemo(() => effective(settings, "plan"), [settings]);
  async function read(f: File) {
    setBusy(true);
    setError("");
    setOut(undefined);
    try {
      const report = await api<Check>("check", {
        data: source.data,
        settings: rules,
        result: await f.text(),
      });
      setOut({ name: f.name, report });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const report = out?.report;
  const markers = useMemo(
    () =>
      report?.result && report.metrics
        ? toMarkers(source.data, report.result)
        : [],
    [report, source],
  );
  return (
    <>
      <section className="glass panel">
        <div className="title">
          <h2>
            <FileCheck2 />
            Kiểm tra tệp kết quả
          </h2>
          <button
            className="btn primary"
            disabled={busy}
            onClick={() => file.current?.click()}
          >
            <Upload />
            Chọn tệp kết quả
          </button>
        </div>
        <p className="note">
          Đối chiếu với đơn hàng và bộ rập của {bare(source.name)}, chế độ{" "}
          {modes[settings.mode][0]}, cùng giới hạn và biên đang nhập ở Kế hoạch
          cắt.
        </p>
        <input
          ref={file}
          type="file"
          hidden
          aria-label="Tệp kết quả"
          accept=".json,application/json"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void read(f);
          }}
        />
        {error && (
          <p className="hint alert" role="alert">
            {error}
          </p>
        )}
        {report &&
          (report.errors.length ? (
            <div className="issues" role="alert">
              <b>
                {out!.name} có {report.errors.length} lỗi
              </b>
              {report.errors.slice(0, 40).map((e, i) => (
                <p key={i}>{e}</p>
              ))}
            </div>
          ) : (
            <p className="hint success" role="status">
              <CircleCheck />
              {out!.name} hợp lệ: đúng hình, không chồng, đủ bộ và đúng đơn
              hàng.
            </p>
          ))}
      </section>
      {report?.metrics && (
        <>
          {markers.map((m, i) => (
            <section className="glass panel" key={m.marker_id}>
              <h2>
                Sơ đồ {m.marker_id} · {ratioText(m.ratio)} ·{" "}
                {fmt(report.metrics!.markers[i].efficiency, 2)}%
              </h2>
              <Sheet
                W={source.data.W}
                items={m.items}
                margin={settings.margin}
                length={reach(m.items)}
              />
            </section>
          ))}
          <PlanTable metrics={report.metrics} order={source.data.order} />
        </>
      )}
    </>
  );
}

export function History({
  rows,
  open,
  remove,
}: {
  rows: Row[];
  open: (id: string) => void;
  remove: (id: string) => void;
}) {
  return (
    <section className="glass panel">
      <h2>
        <HistoryIcon />
        Các lượt tính trên trình duyệt này
      </h2>
      <p className="note">
        Người khác không xem được. Máy chủ giữ 10 lượt gần nhất.
      </p>
      {rows.length ? (
        <div className="tablebox">
          <table>
            <thead>
              <tr>
                <th>Tệp</th>
                <th>Loại</th>
                <th>Chế độ quay</th>
                <th>Trạng thái</th>
                <th className="num">Hiệu suất (%)</th>
                <th className="num">Thời gian (phút)</th>
                <th>Lúc</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <button className="link" onClick={() => open(r.id)}>
                      {bare(r.name)}
                    </button>
                  </td>
                  <td>
                    {r.kind === "plan"
                      ? "Kế hoạch cắt"
                      : "Sơ đồ " + ratioText(r.ratio ?? {})}
                  </td>
                  <td>{modes[r.mode][0]}</td>
                  <td>{states[r.status]}</td>
                  <td className="num">
                    {r.efficiency === null ? "—" : fmt(r.efficiency, 2)}
                  </td>
                  <td className="num">{fmt(r.elapsed / 60, 2)}</td>
                  <td>{date(r.created)}</td>
                  <td>
                    <button
                      className="icon"
                      aria-label={"Xóa lượt " + bare(r.name)}
                      title="Xóa lượt này"
                      disabled={r.status === "running" || r.status === "queued"}
                      onClick={() => remove(r.id)}
                    >
                      <Trash2 />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="note">Chưa có lượt tính nào.</p>
      )}
    </section>
  );
}

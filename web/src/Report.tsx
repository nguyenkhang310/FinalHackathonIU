import { useState, type ReactNode } from "react";
import { Printer } from "lucide-react";
import {
  bare,
  date,
  fmt,
  modes,
  ratioText,
  sizesOf,
  total,
  type Marker,
  type Metrics,
  type Settings,
  type Source,
  type Suggested,
} from "./domain";
import { reach, Sheet } from "./Drawing";
import { Indicators, layerText, PlanTable, Proposed, Tag } from "./Panels";

/** The Cutting Plan report. The browser prints it or saves it as a PDF. */
export function Report({
  source,
  settings,
  markers,
  metrics,
  suggested,
  title,
  children,
}: {
  source: Source;
  settings: Settings;
  markers: Marker[];
  metrics: Metrics;
  suggested: Suggested;
  title: string;
  /** Stands after the numbers of the plan. */
  children?: ReactNode;
}) {
  const { order, W } = source.data,
    { margin } = settings;
  const angles = Object.entries(settings.angles);
  const [printed] = useState(() => date(Date.now() / 1000));
  return (
    <>
      <div className="report-bar">
        <p className="note">Khổ giấy A4 ngang</p>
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
              {sizesOf(order).map((s) => (
                <span key={s} style={{ whiteSpace: "nowrap" }}>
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
            <dt>Khoảng cách giữa các mảnh</dt>
            <dd>
              {margin.gap
                ? `Từ ${fmt(margin.gap, margin.gap % 1 ? 1 : 0)} mm`
                : "0 mm, được chạm nhau"}
            </dd>
          </div>
        </dl>
        <PlanTable metrics={metrics} order={order} />
        <Proposed suggested={suggested} settings={settings} />
        <Indicators metrics={metrics} />
        {children}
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
              names
            />
          </section>
        ))}
        <footer>Mũi tên trên mảnh là chiều đặt so với tệp rập.</footer>
      </article>
    </>
  );
}

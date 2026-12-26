import { useState } from "react";
import { Printer } from "lucide-react";
import {
  bare,
  date,
  fmt,
  modes,
  ratioText,
  sizes,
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

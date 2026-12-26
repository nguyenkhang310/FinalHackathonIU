import { CircleCheck, ClipboardList, Gauge, Sparkles } from "lucide-react";
import {
  fmt,
  sizes,
  tint,
  total,
  type Metrics,
  type Ratio,
  type Settings,
  type Suggested,
} from "./domain";
import { AUTO } from "./Setup";

export const Tag = ({ size }: { size: (typeof sizes)[number] }) => (
  <i
    className="size-tag"
    style={{ background: tint[size][0], color: tint[size][1] }}
  >
    {size}
  </i>
);
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

export function PlanTable({
  metrics,
  order,
  current,
  choose,
}: {
  metrics: Metrics;
  order: Ratio;
  current?: number;
  choose?: (i: number) => void;
}) {
  const used = sizes.filter((s) => order[s]);
  return (
    <section className="glass panel plan-table">
      <h2>
        <ClipboardList />
        Kế hoạch cắt
      </h2>
      <div className="tablebox">
        <table>
          <thead>
            <tr>
              <th>Sơ đồ</th>
              {used.map((s) => (
                <th key={s} className="num">
                  <Tag size={s} />
                </th>
              ))}
              <th className="num">Bàn trải</th>
              <th>Số lớp từng bàn</th>
              <th className="num">Dài (m)</th>
              <th className="num">Hiệu suất (%)</th>
            </tr>
          </thead>
          <tbody>
            {metrics.markers.map((m, i) => (
              <tr key={m.marker_id} aria-current={i === current || undefined}>
                <td>
                  {choose ? (
                    <button className="link" onClick={() => choose(i)}>
                      Sơ đồ {m.marker_id}
                    </button>
                  ) : (
                    "Sơ đồ " + m.marker_id
                  )}
                </td>
                {used.map((s) => (
                  <td key={s} className="num">
                    {m.ratio[s] ?? 0}
                  </td>
                ))}
                <td className="num">{m.spreads.length}</td>
                <td className="spreads">{layerText(m.spreads)}</td>
                <td className="num">{fmt(m.length, 3)}</td>
                <td className="num">{fmt(m.efficiency, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>Đối chiếu đơn hàng</h3>
      <div className="tablebox">
        <table>
          <thead>
            <tr>
              <th>Sản phẩm</th>
              {used.map((s) => (
                <th key={s} className="num">
                  <Tag size={s} />
                </th>
              ))}
              <th className="num">Tổng</th>
            </tr>
          </thead>
          <tbody>
            {(() => {
              const made = Object.fromEntries(
                used.map((s) => [
                  s,
                  sum(
                    metrics.markers.map(
                      (m) => (m.ratio[s] ?? 0) * sum(m.spreads),
                    ),
                  ),
                ]),
              ) as Ratio;
              const row = (name: string, r: Ratio) => (
                <tr key={name}>
                  <td>{name}</td>
                  {used.map((s) => (
                    <td key={s} className="num">
                      {fmt(r[s] ?? 0)}
                    </td>
                  ))}
                  <td className="num">
                    <b>{fmt(total(r))}</b>
                  </td>
                </tr>
              );
              const gap = Object.fromEntries(
                used.map((s) => [s, (made[s] ?? 0) - (order[s] ?? 0)]),
              ) as Ratio;
              const even = used.every((s) => !gap[s]);
              return (
                <>
                  {row("Đặt hàng", order)}
                  {row("Cắt được", made)}
                  <tr className={even ? "even" : "odd"}>
                    <td>Thừa / thiếu</td>
                    {used.map((s) => (
                      <td key={s} className="num">
                        {gap[s]! > 0 ? "+" : ""}
                        {fmt(gap[s]!)}
                      </td>
                    ))}
                    <td className="num">
                      {even ? (
                        <span className="ok">
                          <CircleCheck />
                          Đúng đơn
                        </span>
                      ) : (
                        "Lệch đơn"
                      )}
                    </td>
                  </tr>
                </>
              );
            })()}
          </tbody>
        </table>
      </div>
    </section>
  );
}
export function layerText(spreads: number[]) {
  const same = new Map<number, number>();
  for (const n of spreads) same.set(n, (same.get(n) ?? 0) + 1);
  return [...same]
    .map(([n, k]) =>
      k > 2 ? `${k} bàn × ${n} lớp` : Array(k).fill(n).join(" + "),
    )
    .join(" + ");
}

export function Proposed({
  suggested,
  settings,
}: {
  suggested: Suggested;
  settings: Settings;
}) {
  const { limits } = settings;
  const rows = [
    {
      name: "Số lớp tối đa trên một bàn trải",
      typed: limits.max_layers,
      value: suggested.max_layers,
      unit: "lớp",
      why: "Mỗi lớp dài như nhau nên số lớp không đổi hiệu suất.",
    },
    {
      name: "Số bộ tối đa trên một sơ đồ",
      typed: limits.max_sets,
      value: suggested.max_sets,
      unit: "bộ",
      why: "Số bộ lớn nhất trên các sơ đồ của phương án này.",
    },
    {
      name: "Chiều dài bàn cắt",
      typed: limits.max_length,
      value: suggested.max_length,
      unit: "mm",
      why: "Vừa đủ cho sơ đồ dài nhất của phương án này.",
    },
  ];
  return (
    <section className="glass panel proposed">
      <h2>
        <Sparkles />
        Giá trị đề xuất
      </h2>
      <dl>
        {rows.map((r) => (
          <div key={r.name}>
            <dt>
              {r.name}
              <span className={"chip " + (r.typed ? "" : "auto")}>
                {r.typed ? "Bạn nhập" : AUTO}
              </span>
            </dt>
            <dd>
              {fmt(r.typed ?? r.value)} <em>{r.unit}</em>
            </dd>
            {!r.typed && <p className="note">{r.why}</p>}
          </div>
        ))}
      </dl>
    </section>
  );
}

/** The eight indicators of section 3.2, with the names and units of the exam. */
export function Indicators({ metrics: m }: { metrics: Metrics }) {
  const list = (values: [string, string][]) => (
    <ul>
      {values.map(([a, b]) => (
        <li key={a}>
          <span>{a}</span> <b>{b}</b>
        </li>
      ))}
    </ul>
  );
  const rows: [string, React.ReactNode, string][] = [
    ["Số lượng sơ đồ", fmt(m.marker_count), "Sơ đồ"],
    ["Số bàn trải", fmt(m.spread_count), "Bàn"],
    [
      "Chiều dài từng sơ đồ",
      list(m.markers.map((k) => ["Sơ đồ " + k.marker_id, fmt(k.length, 3)])),
      "m",
    ],
    [
      "Hiệu suất giác sơ đồ",
      list([
        ...m.markers.map((k): [string, string] => [
          "Sơ đồ " + k.marker_id,
          fmt(k.efficiency, 2),
        ]),
        ["Toàn đơn hàng", fmt(m.efficiency, 2)],
      ]),
      "%",
    ],
    ["Tổng lượng vải sử dụng", fmt(m.fabric, 2), "m"],
    [
      "Định mức bình quân và định mức từng cỡ",
      list([
        ["Bình quân", fmt(m.consumption, 4)],
        ...sizes
          .filter((s) => m.consumption_by_size[s] !== undefined)
          .map((s): [string, string] => [
            "Cỡ " + s,
            fmt(m.consumption_by_size[s]!, 4),
          ]),
      ]),
      "m/sản phẩm",
    ],
    ["Lượng vải thừa", fmt(m.waste, 2), "m"],
    ["Thời gian xử lý", fmt(m.minutes, 2), "Phút"],
  ];
  return (
    <section className="glass panel indicators">
      <h2>
        <Gauge />
        Bảng chỉ tiêu
      </h2>
      <div className="tablebox">
        <table>
          <thead>
            <tr>
              <th>STT</th>
              <th>Chỉ tiêu</th>
              <th className="num">Giá trị</th>
              <th>Đơn vị</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, value, unit], i) => (
              <tr key={name}>
                <td>{i + 1}</td>
                <td>{name}</td>
                <td className="num">
                  {typeof value === "string" ? <b>{value}</b> : value}
                </td>
                <td>{unit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
export const Steps = () => (
  <ol className="steps">
    {[
      ["Mở tệp đề", "Kéo tệp JSON vào, hoặc thử một tệp mẫu."],
      [
        "Bấm Tính kế hoạch",
        "Giữ thiết lập mặc định, hoặc nhập giới hạn riêng.",
      ],
      ["Tải kết quả", "Tải tệp JSON và in báo cáo PDF."],
    ].map(([a, b], i) => (
      <li key={a}>
        <i>{i + 1}</i>
        <span>
          <b>{a}</b>
          {b}
        </span>
      </li>
    ))}
  </ol>
);

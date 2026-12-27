import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  CircleAlert,
  CircleCheck,
  Download,
  FileJson2,
  Info as InfoIcon,
  Link2,
  Maximize2,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import {
  api,
  away,
  area,
  AUTO,
  bare,
  date,
  download,
  errorText,
  fmt,
  modes,
  ratioText,
  inOrder,
  sizesOf,
  states,
  tint,
  type Size,
  toMarkers,
  toResult,
  total,
  type Info,
  type Input,
  type Marker,
  type Metrics as Numbers,
  type Piece,
  type Ratio,
  type Report,
  type Row,
  type Settings,
  type Source,
  type Suggested,
} from "./domain";
import { box } from "./geometry";
import { reach, Sheet } from "./Drawing";
import { effective, type Desk } from "./useDesk";

export const Tag = ({ size }: { size: Size }) => (
  <i
    className="size-tag"
    style={{ background: tint(size)[0], color: tint(size)[1] }}
  >
    {size}
  </i>
);
const Order = ({ order }: { order: Ratio }) => (
  <span className="order">
    {sizesOf(order).map((s) => (
      <span key={s}>
        <Tag size={s} /> {fmt(order[s]!)}
      </span>
    ))}
    <b>{fmt(total(order))} sản phẩm</b>
  </span>
);

export function Metrics({ desk }: { desk: Desk }) {
  const live = desk.busy ? desk.job?.live : null,
    // Old numbers must not stand there while a new plan is on its way.
    fresh = desk.busy && desk.job?.kind === "plan" && !live,
    m = fresh ? null : desk.metrics,
    marker = desk.report?.markers[0];
  const rows: [string, string, string, string][] =
    desk.kind === "plan" && !live
      ? [
          [
            "Tận dụng vải",
            m ? fmt(m.efficiency, 2) : "—",
            "%",
            "Toàn đơn hàng, chia cho cả khổ vải",
          ],
          [
            "Vải sử dụng",
            m ? fmt(m.fabric, 2) : "—",
            "m",
            m ? fmt(m.consumption, 4) + " m cho một sản phẩm" : "",
          ],
          ["Vải thừa", m ? fmt(m.waste, 2) : "—", "m", ""],
          [
            "Thời gian chạy",
            fresh ? "—" : fmt(desk.doc?.minutes ?? 0, 2),
            "phút",
            desk.docs.length + " phương án",
          ],
        ]
      : [
          [
            "Tận dụng vải",
            live ? fmt(live.efficiency, 2) : m ? fmt(m.efficiency, 2) : "—",
            "%",
            "Chia cho cả khổ vải",
          ],
          [
            "Chiều dài sơ đồ",
            fmt(live ? live.length / 1000 : (marker?.length ?? 0), 3),
            "m",
            "",
          ],
          [
            "Bộ hoàn chỉnh",
            fmt(total(live?.ratio ?? desk.marker?.ratio ?? {})),
            "bộ",
            ratioText(live?.ratio ?? desk.marker?.ratio ?? {}),
          ],
          [
            "Thời gian chạy",
            fmt(live ? desk.job!.elapsed / 60 : (desk.doc?.minutes ?? 0), 2),
            "phút",
            "",
          ],
        ];
  return (
    <section className="stats" aria-label="Kết quả giác sơ đồ">
      <dl>
        {rows.map(([label, value, unit, title]) => (
          <div className="stat" key={label} title={title || undefined}>
            <dt>{label}</dt>
            <dd>
              {value}
              <span>{unit}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** The plans of this run side by side. The most efficient one is proposed. */
export function Compare({
  desk,
  choose,
  open,
  wide = false,
}: {
  desk: Desk;
  choose: (i: number) => void;
  /** To the full table, or from there to the drawing. */
  open: () => void;
  wide?: boolean;
}) {
  const rows = desk.docs.map((d, i) => ({
    i,
    name: "Phương án " + (i + 1),
    errors: d.report?.errors.length ?? 0,
    m: d.report?.metrics ?? null,
  }));
  const best = rows[desk.best];
  const most = Math.max(0, ...rows.map((r) => r.m?.fabric ?? 0)),
    saved = best?.m ? most - best.m.fabric : 0;
  const exportTable = () =>
    download(
      "seamnest.csv",
      "\uFEFFPhương án,Hiệu suất (%),Vải sử dụng (m),Vải thừa (m),Số sơ đồ,Số bàn trải\n" +
        rows
          .filter((r) => r.m)
          .map(({ name, m }) =>
            [
              name,
              m!.efficiency.toFixed(4),
              m!.fabric.toFixed(4),
              m!.waste.toFixed(4),
              m!.marker_count,
              m!.spread_count,
            ].join(","),
          )
          .join("\n"),
      "text/csv",
    );
  return (
    <section className="glass panel">
      <div className="title">
        <h2>So sánh phương án</h2>
        <div className="tools">
          <button onClick={exportTable} title="Tải bảng CSV" className="link">
            <Download />
            CSV
          </button>
          {wide && (
            <button className="link" onClick={open}>
              Mở sơ đồ <ArrowRight />
            </button>
          )}
        </div>
      </div>
      <div className="chart" role="radiogroup" aria-label="Chọn phương án">
        {rows.map(({ i, name, m, errors }) => (
          <button
            key={i}
            role="radio"
            aria-checked={i === desk.index}
            disabled={desk.busy}
            className={
              "bar-row " +
              (i === desk.index ? "chosen " : "") +
              (i === desk.best ? "winner" : "")
            }
            onClick={() => choose(i)}
          >
            <span>
              {name}
              {i === desk.best && m && <small>Đề xuất</small>}
            </span>
            <div className="bar">
              <i style={{ width: Math.max(0.3, m?.efficiency ?? 0) + "%" }} />
            </div>
            <b>{m ? fmt(m.efficiency, 2) + "%" : errors ? "Có lỗi" : "…"}</b>
            <em>{m ? fmt(m.fabric, 2) + " m" : "—"}</em>
          </button>
        ))}
      </div>
      {best?.m && (
        <div className="hint success">
          {AUTO} {best.name}
          {saved > 0.005 &&
            `, ít hơn ${fmt(saved, 2)} m vải so với phương án tốn vải nhất`}
        </div>
      )}
      {desk.note && (
        <p className="hint">
          <InfoIcon />
          {desk.note}
        </p>
      )}
      {!wide && (
        <button className="link all-results" onClick={open}>
          Xem chi tiết {rows.length} phương án <ArrowRight />
        </button>
      )}
      {wide && (
        <div className="tablebox">
          <table>
            <thead>
              <tr>
                <th>Phương án</th>
                <th>Hiệu suất (%)</th>
                <th>Vải sử dụng (m)</th>
                <th>Vải thừa (m)</th>
                <th>Số sơ đồ</th>
                <th>Số bàn trải</th>
                <th>Số bộ từng sơ đồ</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ i, name, m }) => (
                <tr key={i}>
                  <td>
                    <button className="link" onClick={() => choose(i)}>
                      {name}
                    </button>
                  </td>
                  <td>{m ? fmt(m.efficiency, 2) : "—"}</td>
                  <td>{m ? fmt(m.fabric, 2) : "—"}</td>
                  <td>{m ? fmt(m.waste, 2) : "—"}</td>
                  <td>{desk.docs[i].markers.length}</td>
                  <td>
                    {desk.docs[i].markers.reduce(
                      (n, k) => n + k.spreads.length,
                      0,
                    )}
                  </td>
                  <td className="spreads">
                    {desk.docs[i].markers
                      .map((k) => ratioText(k.ratio))
                      .join(" · ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** The price of a metre as it was typed, kept for the next visit, and as a number. */
export function usePrice() {
  const [price, setPrice] = useState(
    () => localStorage.getItem("seam-price") || "",
  );
  const paid = price && +price >= 0 && +price < 1e12 ? +price : null;
  const type = (text: string) => {
    setPrice(text);
    localStorage.setItem("seam-price", text);
  };
  return { price, paid, type };
}
export function Economics({
  desk,
  order,
  cost: { price, paid, type },
}: {
  desk: Desk;
  order: Ratio;
  cost: ReturnType<typeof usePrice>;
}) {
  const m = desk.metrics;
  const rest = desk.docs.flatMap((d) => d.report?.metrics?.fabric ?? []),
    gain = m ? Math.max(m.fabric, ...rest) - m.fabric : 0;
  return (
    <section className="glass panel">
      <div className="title">
        <h2>Hiệu quả sản xuất</h2>
        <span
          className="chip subtle"
          title="Tính theo chiều dài vải của phương án đang xem và đơn giá bạn nhập."
        >
          Ước tính
        </span>
      </div>
      <div className="fields">
        <label>
          Đơn hàng (sản phẩm)
          <input value={fmt(total(order))} readOnly />
        </label>
        <label>
          Giá vải (đ/m)
          <input
            type="number"
            value={price}
            min={0}
            placeholder="Nhập đơn giá"
            onChange={(e) => type(e.target.value)}
          />
        </label>
      </div>
      {m ? (
        <>
          <div className="kv">
            <span>Định mức bình quân</span>
            <b>{fmt(m.consumption, 4)} m/sản phẩm</b>
          </div>
          <div className="kv">
            <span>Vải giảm so với phương án tốn vải nhất</span>
            <b>{fmt(gain, 2)} m</b>
          </div>
          <div className="kv">
            <span>Chi phí vải cho đơn hàng</span>
            <b>{paid === null ? "—" : fmt(m.fabric * paid) + " đ"}</b>
          </div>
          <div className="benefit">
            Chi phí giảm{" "}
            <strong>{paid === null ? "—" : fmt(gain * paid) + " đ"}</strong>
          </div>
        </>
      ) : (
        <p className="note">
          {desk.checking
            ? "Đang kiểm tra sơ đồ."
            : "Sửa lỗi trên sơ đồ để tính lại."}
        </p>
      )}
    </section>
  );
}

export function Shape({ piece }: { piece: Pick<Piece, "vertices"> }) {
  const { x0, y0, x1, y1 } = box(piece.vertices);
  return (
    <svg
      aria-hidden="true"
      className="shape"
      viewBox={[x0, y0, x1 - x0, y1 - y0].join(" ")}
    >
      <polygon
        points={piece.vertices.join(" ")}
        transform={`translate(0 ${y0 + y1}) scale(1 -1)`}
      />
    </svg>
  );
}
/** The pattern. In free rotation each piece can be held at 0° or 180°. */
export function Pieces({
  data,
  settings,
  setAngles,
  busy,
}: {
  data: Input;
  settings?: Settings;
  setAngles?: (a: Record<string, number>) => void;
  busy?: boolean;
}) {
  const list = [...new Map(data.pieces.map((p) => [p.id, p])).values()];
  const free = settings?.mode === "free" && setAngles;
  return (
    <section className="glass panel">
      <div className="title">
        <h2>
          Các mảnh trong bộ <span className="chip">{list.length} loại</span>
        </h2>
        <Order order={data.order} />
      </div>
      {free && <p className="note">0° là chiều trong tệp rập</p>}
      <div className="pieces">
        {list.map((p) => {
          const same = data.pieces.filter((q) => q.id === p.id);
          return (
            <div key={p.id}>
              <Shape piece={p} />
              <span>
                <b>{p.id}</b>
                <small>
                  Cỡ {inOrder(same.map((q) => q.size)).join(", ")} ·{" "}
                  {fmt(area(p.vertices) / 100)}&nbsp;cm²
                </small>
                {free && (
                  <select
                    aria-label={"Góc của " + p.id}
                    disabled={busy}
                    value={settings.angles[p.id] ?? ""}
                    onChange={(e) => {
                      const next = { ...settings.angles };
                      if (e.target.value === "") delete next[p.id];
                      else next[p.id] = +e.target.value;
                      setAngles(next);
                    }}
                  >
                    <option value="">Góc tự động</option>
                    <option value="0">Giữ 0°</option>
                    <option value="180">Giữ 180°</option>
                  </select>
                )}
              </span>
              <em>×{p.quantity}</em>
            </div>
          );
        })}
      </div>
    </section>
  );
}

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

export function PlanTable({
  metrics,
  order,
  current,
  choose,
}: {
  metrics: Numbers;
  order: Ratio;
  current?: number;
  choose?: (i: number) => void;
}) {
  const used = sizesOf(order);
  return (
    <section className="glass panel plan-table">
      <h2>Kế hoạch cắt</h2>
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
    },
    {
      name: "Số bộ tối đa trên một sơ đồ",
      typed: limits.max_sets,
      value: suggested.max_sets,
      unit: "bộ",
    },
    {
      name: "Chiều dài bàn cắt",
      typed: limits.max_length,
      value: suggested.max_length,
      unit: "mm",
    },
  ];
  return (
    <section className="glass panel proposed">
      <h2>Giá trị đề xuất</h2>
      <dl>
        {rows.map((r) => (
          <div key={r.name}>
            <dt>
              {r.name}
              {r.typed && <span className="source">Bạn nhập</span>}
            </dt>
            <dd>
              {fmt(r.typed ?? r.value)} <em>{r.unit}</em>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** The eight indicators of section 3.2, with the names and units of the exam. */
export function Indicators({ metrics: m }: { metrics: Numbers }) {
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
        ...inOrder(Object.keys(m.consumption_by_size)).map(
          (s): [string, string] => [
            "Cỡ " + s,
            fmt(m.consumption_by_size[s]!, 4),
          ],
        ),
      ]),
      "m/sản phẩm",
    ],
    ["Lượng vải thừa", fmt(m.waste, 2), "m"],
    ["Thời gian xử lý", fmt(m.minutes, 2), "Phút"],
  ];
  return (
    <section className="glass panel indicators">
      <h2>Bảng chỉ tiêu</h2>
      <div className="tablebox">
        <table>
          <thead>
            <tr>
              <th>STT</th>
              <th>Chỉ tiêu</th>
              <th>Giá trị</th>
              <th>Đơn vị</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, value, unit], i) => (
              <tr key={name}>
                <td>{i + 1}</td>
                <td>{name}</td>
                <td>{typeof value === "string" ? <b>{value}</b> : value}</td>
                <td>{unit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
export function Library({
  info,
  load,
  browse,
  locked,
  notify,
}: {
  info: Info;
  load: (name: string, text: string) => void;
  browse: () => void;
  locked: boolean;
  notify: (s: string) => void;
}) {
  const [search, setSearch] = useState(""),
    [selected, setName] = useState(""),
    [preview, setPreview] = useState<{
      name: string;
      text: string;
      data: Input;
      note: string;
    }>();
  const list = useMemo(
    () =>
      info.samples.filter((v) =>
        v.toLowerCase().includes(search.toLowerCase().replace(".json", "")),
      ),
    [info, search],
  );
  const name = selected || list[0] || "";
  const data = preview?.name === name ? preview.data : undefined;
  useEffect(() => {
    if (!name) return;
    let active = true;
    const open = async () => {
      const r = await fetch("/api/sample/" + encodeURIComponent(name));
      if (!r.ok) throw Error("Không mở được tệp mẫu.");
      const text = await r.text();
      const out = await api<{ data: Input; note: string }>("inspect", { text });
      if (active) setPreview({ name, text, ...out });
    };
    open().catch((e) => {
      if (active) notify(errorText(e));
    });
    return () => {
      active = false;
    };
  }, [name, notify]);
  return (
    <div className="library">
      <section className="glass panel">
        <div className="title">
          <h2>Tệp mẫu</h2>
          <span className="chip">{list.length} tệp</span>
        </div>
        <label className="search">
          <Search />
          <input
            aria-label="Tìm mẫu"
            placeholder="Tên mã hàng"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setName("");
            }}
          />
        </label>
        <div className="list">
          {list.map((f) => (
            <button
              key={f}
              className={f === name ? "active" : ""}
              onClick={() => setName(f)}
            >
              <FileJson2 />
              {f}.json
              <ArrowRight />
            </button>
          ))}
          {!list.length && (
            <>
              <p className="note">
                {info.samples.length
                  ? "Không tìm thấy mẫu."
                  : "Máy này chưa có tệp mẫu của Ban Tổ chức."}
              </p>
              <button onClick={browse}>
                <Upload />
                Nhập JSON từ máy
              </button>
            </>
          )}
        </div>
      </section>
      <div className="flow">
        {data && (
          <>
            <section className="glass panel">
              <div className="title">
                <h2>{name}.json</h2>
                <div className="tools">
                  <button
                    className="icon"
                    aria-label="Sao chép liên kết mẫu"
                    title="Sao chép liên kết mẫu"
                    onClick={async () => {
                      const url = new URL("/", window.location.origin);
                      url.searchParams.set("sample", name);
                      try {
                        await navigator.clipboard.writeText(url.href);
                        notify("Đã sao chép liên kết mẫu.");
                      } catch {
                        notify("Trình duyệt chưa cho phép sao chép.");
                      }
                    }}
                  >
                    <Link2 />
                  </button>
                  <button
                    className="btn"
                    onClick={() => download(name + ".json", preview!.text)}
                  >
                    <Download />
                    JSON
                  </button>
                  <button
                    className="btn primary"
                    disabled={locked}
                    onClick={() => load(name + ".json", preview!.text)}
                  >
                    Dùng mẫu
                    <ArrowRight />
                  </button>
                </div>
              </div>
              <p className="note">
                Khổ vải {fmt(data.W, data.W % 1 ? 1 : 0)} mm · Đơn hàng{" "}
                {fmt(total(data.order))} sản phẩm
                {preview!.note && " · " + preview!.note}
              </p>
            </section>
            <Pieces data={data} />
          </>
        )}
      </div>
    </div>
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
      <div className="title">
        <h2>Các lượt chạy</h2>
        <span className="chip">{rows.length} lượt</span>
      </div>
      <p className="note">Giữ 30 lượt gần nhất, chỉ trình duyệt này xem được</p>
      <div className="tablebox">
        <table>
          <thead>
            <tr>
              <th>Tệp mẫu</th>
              <th>Thời điểm</th>
              <th>Cần tính</th>
              <th>Chế độ quay</th>
              <th>Tận dụng</th>
              <th>Thời gian</th>
              <th>Trạng thái</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <button className="link" onClick={() => open(r.id)}>
                    {r.name}
                    <Maximize2 />
                  </button>
                </td>
                <td>{date(r.created)}</td>
                <td>
                  {r.kind === "plan" ? "Cả đơn hàng" : ratioText(r.ratio ?? {})}
                </td>
                <td>{modes[r.mode][0]}</td>
                <td>
                  {r.efficiency === null ? "—" : fmt(r.efficiency, 2) + "%"}
                </td>
                <td>{fmt(r.elapsed / 60, 2)} phút</td>
                <td>{states[r.status]}</td>
                <td>
                  <button
                    title="Xóa lượt chạy"
                    aria-label={"Xóa lượt " + bare(r.name)}
                    className="icon"
                    disabled={["queued", "running"].includes(r.status)}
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
      {!rows.length && <p className="note">Chưa có lượt chạy.</p>}
    </section>
  );
}

/** Judge the layout on the screen, or a result file opened again. */
export function Verify({
  source,
  settings,
  markers,
  whole,
  known,
}: {
  source: Source;
  settings: Settings;
  markers: Marker[] | null;
  whole: boolean;
  /** What the check said of these markers when they were laid. */
  known: Report | null;
}) {
  const [file, setFile] = useState<{ name: string; text: string }>(),
    [report, setReport] = useState<Report>(),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const rules = useMemo(
    () => effective(settings, file || whole ? "plan" : "marker"),
    [settings, file, whole],
  );
  const name = file?.name ?? "Sơ đồ đang chọn";
  // Only the latest check may write its answer.
  const turn = useRef(0);
  async function go(open = file) {
    const mine = ++turn.current;
    setBusy(true);
    setMessage("");
    setReport(undefined);
    try {
      const next = await api<Report>("check", {
        data: source.data,
        settings: open ? effective(settings, "plan") : rules,
        result: open ? open.text : toResult(markers!),
        whole: open ? true : whole,
      });
      if (mine === turn.current) setReport(next);
    } catch (e) {
      if (mine !== turn.current) return;
      if (!open && known && away(e)) setReport(known);
      else setMessage(errorText(e));
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  }
  // Opening the page is already the request to check what is on the board.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !markers) return;
    opened.current = true;
    void go();
  });
  const drawn = useMemo(
    () =>
      !report?.metrics
        ? []
        : report.result
          ? toMarkers(source.data, report.result)
          : (markers ?? []),
    [report, source, markers],
  );
  return (
    <>
      <section className="glass panel">
        <div className="title">
          <h2>Kiểm tra tọa độ</h2>
          <div className="tools wrap">
            <label className="btn">
              <Upload />
              Mở kết quả JSON
              <input
                hidden
                type="file"
                aria-label="Tệp kết quả"
                accept=".json,application/json"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  const next = { name: f.name, text: await f.text() };
                  setFile(next);
                  await go(next);
                }}
              />
            </label>
            <button
              className="btn primary"
              disabled={!(file ?? markers) || busy}
              onClick={() => void go()}
            >
              Kiểm tra
            </button>
          </div>
        </div>
        <p className="note">
          {source.name} · {name} · {modes[settings.mode][0]}
          {file && " · Cùng giới hạn và biên đang nhập ở Tổng quan"}
        </p>
        {message && (
          <p className="hint alert" role="alert">
            <CircleAlert />
            {message}
          </p>
        )}
        {report &&
          (report.errors.length ? (
            <>
              <div className="hint alert" role="alert">
                <CircleAlert />
                {name} có {report.errors.length} lỗi
                {report.errors.length > 40 && " · Hiện tối đa 40 lỗi"}
              </div>
              <div className="issues">
                {report.errors.slice(0, 40).map((e, i) => (
                  <p key={i}>{e}</p>
                ))}
              </div>
            </>
          ) : (
            <div className="hint success" role="status">
              <CircleCheck />
              {name} hợp lệ
              {report.metrics && ` · ${fmt(report.metrics.efficiency, 2)}%`} ·
              Đúng hình, không chồng, đủ bộ
              {(file || whole) && " và đúng đơn hàng"}
            </div>
          ))}
      </section>
      {drawn.map((m, i) => (
        <section className="glass panel" key={m.marker_id}>
          <div className="title">
            <h2>Sơ đồ {m.marker_id}</h2>
            <span className="dim">
              {ratioText(m.ratio)} ·{" "}
              {fmt(report!.metrics!.markers[i].length, 3)} m ·{" "}
              {fmt(report!.metrics!.markers[i].efficiency, 2)}%
            </span>
          </div>
          <Sheet
            W={source.data.W}
            items={m.items}
            margin={settings.margin}
            length={reach(m.items)}
          />
        </section>
      ))}
    </>
  );
}

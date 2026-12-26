import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  AlertTriangle,
  Clapperboard,
  LoaderCircle,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import {
  fmt,
  ratioText,
  tint,
  type Head,
  type Item,
  type Marker,
  type Method,
  type Way,
} from "./domain";
import { NumberField } from "./Config";
import { reach } from "./Drawing";
import { spot } from "./geometry";
import {
  clock,
  methods,
  momentOf,
  nameOf,
  paces,
  seconds,
  sumOf,
  tripOf,
  type Pace,
  type Trip,
  type Ways,
} from "./path";

type Layers = { cut: boolean; idle: boolean; order: boolean; fill: boolean };
const layers: [keyof Layers, string][] = [
  ["cut", "Đường cắt"],
  ["idle", "Chạy rỗng"],
  ["order", "Số thứ tự"],
  ["fill", "Màu theo cỡ"],
];
const speeds = [0.5, 1, 2, 4];
const LONG = 45; // seconds that the slower side takes to play at 1×

/** The marker, its cuts and its moves. The film only changes attributes in here. */
const Field = memo(function Field({
  W,
  length,
  items,
  trip,
  show,
  side,
}: {
  W: number;
  length: number;
  items: Item[];
  trip: Trip;
  show: Layers;
  side: "before" | "after";
}) {
  const wide = Math.max(length, W * 0.8),
    u = wide / 1000;
  const moves = trip.home ? [...trip.legs, trip.home] : trip.legs;
  return (
    <>
      <rect className="cloth" width={length} height={W} />
      {show.fill &&
        items.map((p) => (
          <polygon
            key={p.key}
            points={p.vertices.join(" ")}
            fill={tint[p.size][0]}
            opacity={0.34}
          />
        ))}
      <g
        className="way-cuts"
        display={show.cut ? undefined : "none"}
        strokeWidth={2.6 * u}
      >
        {trip.legs.map((leg, i) => {
          const p = items[leg.piece],
            d = "M" + leg.loop.join("L");
          return (
            <g key={p.key}>
              <title>{`${i + 1}. ${p.piece_id} · cỡ ${p.size} · bộ ${p.set_id}`}</title>
              <path d={d} className="plan" />
              <path d={d} className="cut-now" pathLength={1} />
            </g>
          );
        })}
      </g>
      <g
        className={"way-moves " + side}
        display={show.idle ? undefined : "none"}
      >
        {moves.map((leg, i) => (
          <line
            key={i}
            x1={leg.from[0]}
            y1={leg.from[1]}
            x2={leg.to[0]}
            y2={leg.to[1]}
            strokeWidth={3.2 * u}
            strokeDasharray={`${10 * u} ${7 * u}`}
          />
        ))}
      </g>
      {show.order && (
        <g className="way-order">
          {trip.legs.map((leg, i) => {
            const at = spot(items[leg.piece].vertices),
              text = String(i + 1);
            const size = Math.min(
              21 * u,
              (at.w * 0.8) / (0.62 * text.length),
              at.h * 0.7,
            );
            return (
              <text
                key={i}
                transform={`translate(${at.x} ${at.y}) scale(1 -1)`}
                fontSize={size}
                strokeWidth={size * 0.2}
                dy="0.35em"
              >
                {text}
              </text>
            );
          })}
        </g>
      )}
    </>
  );
});

/** One side of the comparison, `t` seconds after both heads have left. */
function Side({
  title,
  side,
  t,
  pace,
  choose,
  method,
  way,
  ...field
}: {
  title: string;
  side: "before" | "after";
  t: number;
  pace: Pace;
  method: Method;
  way: Way;
  choose: (m: Method) => void;
  W: number;
  length: number;
  items: Item[];
  trip: Trip;
  show: Layers;
}) {
  const { trip, W, length, show } = field,
    root = useRef<SVGGElement>(null),
    drawn = useRef(-1);
  const now = momentOf(trip, pace, t),
    all = seconds(trip, pace),
    pieces = trip.legs.length;
  const wide = Math.max(length, W * 0.8),
    u = wide / 1000,
    pad = 14 * u;
  // A new trip or other layers draw everything again, so nothing is known any more.
  useLayoutEffect(() => {
    drawn.current = -1;
  }, [trip, show]);
  useLayoutEffect(() => {
    const cuts = root.current!.querySelectorAll<SVGElement>(".cut-now"),
      moves = root.current!.querySelectorAll<SVGElement>(".way-moves line");
    const from = drawn.current < 0 ? 0 : Math.min(drawn.current, now.leg),
      to = drawn.current < 0 ? moves.length : Math.max(drawn.current, now.leg);
    for (let i = from; i <= to; i++) {
      const done = i < now.leg ? 1 : i > now.leg ? 0 : now.sawn;
      cuts[i]?.setAttribute("stroke-dasharray", `${done} 2`);
      cuts[i]?.setAttribute("data-done", String(+(done > 0)));
      moves[i]?.setAttribute("data-done", String(+(i <= now.leg && t > 0)));
    }
    drawn.current = now.leg;
  });
  return (
    <section className="glass panel way-side" aria-label={title}>
      <div className="title">
        <h2>{title}</h2>
        <select
          aria-label={"Thuật toán " + title.toLowerCase()}
          value={method}
          onChange={(e) => choose(e.target.value as Method)}
        >
          {methods.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
              {id === way.best ? " · ngắn nhất" : ""}
            </option>
          ))}
        </select>
      </div>
      <svg
        className="way-field"
        viewBox={`${-pad} ${-pad} ${wide + 2 * pad} ${W + 2 * pad}`}
        role="img"
        aria-label={`${nameOf(method)}: cắt ${fmt(trip.cut, 2)} m, chạy rỗng ${fmt(trip.idle, 2)} m`}
      >
        <g transform={`translate(0 ${W}) scale(1 -1)`} ref={root}>
          <Field {...field} side={side} />
          <g
            className={"way-head " + side}
            transform={`translate(${now.head.join(" ")})`}
            data-cutting={now.cutting}
          >
            <circle r={18 * u} />
            <circle r={7 * u} />
          </g>
        </g>
      </svg>
      <dl className="way-facts">
        <div>
          <dt>Mảnh</dt>
          <dd>
            {fmt(Math.min(pieces, now.leg + +(now.sawn > 0)))}/{fmt(pieces)}
          </dd>
        </div>
        <div>
          <dt>Đã cắt</dt>
          <dd>{fmt(now.cut, 1)} m</dd>
        </div>
        <div>
          <dt>Đã chạy rỗng</dt>
          <dd>
            {fmt(now.idle, 1)}/{fmt(trip.idle, 2)} m
          </dd>
        </div>
        <div>
          <dt>Xong sau</dt>
          <dd>{clock(all)}</dd>
        </div>
      </dl>
    </section>
  );
}

/** The knife before and after, on one clock. */
export function CutPath({
  W,
  markers,
  at,
  setAt,
  found,
  head,
  setHead,
  pace,
  setPace,
  efficiency,
  lead,
  film,
}: {
  W: number;
  markers: Marker[];
  at: number;
  setAt: (i: number) => void;
  found: Ways;
  head: Head;
  setHead: (h: Head) => void;
  pace: Pace;
  setPace: (p: Pace) => void;
  /** Of the whole plan. The way of the knife does not change it. */
  efficiency: number;
  /** Which plan is shown, when there are several. */
  lead?: ReactNode;
  film: () => void;
}) {
  const marker = markers[at] ?? markers[0],
    way = found.ways[at] ?? null;
  const [left, setLeft] = useState<Method>("serpentine"),
    [chosen, setRight] = useState<Method | null>(null),
    [show, setShow] = useState<Layers>({
      ...{ cut: true, idle: true, order: false, fill: true },
    });
  const right = chosen ?? way?.best ?? "two_opt";
  const length = useMemo(() => reach(marker.items), [marker]);
  const trips = useMemo(
    () =>
      way && {
        before: tripOf(marker.items, way.routes[left], way),
        after: tripOf(marker.items, way.routes[right], way),
      },
    [way, marker.items, left, right],
  );
  const sum = sumOf(markers, found.ways, pace),
    whole = found.done === markers.length;

  // --- The clock of both sides
  const end = trips
    ? Math.max(seconds(trips.before, pace), seconds(trips.after, pace))
    : 1;
  const [t, setT] = useState(0),
    [playing, setPlaying] = useState(false),
    [speed, setSpeed] = useState(1);
  useEffect(() => {
    setT(0);
    setPlaying(false);
  }, [way]);
  useEffect(() => {
    if (!playing) return;
    let frame = 0,
      last = performance.now();
    const step = (now: number) => {
      const by = ((now - last) / 1000) * (end / LONG) * speeds[speed];
      last = now;
      setT((n) => Math.min(end, n + by));
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing, end, speed]);
  const over = t >= end - 1e-6;
  useEffect(() => {
    if (over) setPlaying(false);
  }, [over]);
  const wrongs = useRef(new Set<string>()),
    onBad = (name: string, bad: boolean) =>
      void wrongs.current[bad ? "add" : "delete"](name);

  const field = { W, length, items: marker.items, show, pace, t };
  const old = way?.routes.serpentine,
    best = way && way.routes[way.best];
  const corners: [string, [number, number]][] = [
    ["Góc dưới, đầu bàn", [0, 0]],
    ["Góc trên, đầu bàn", [0, W]],
    ["Góc dưới, cuối sơ đồ", [Math.round(length), 0]],
  ];
  const corner = corners.findIndex(
    ([, p]) => p[0] === head.start[0] && p[1] === head.start[1],
  );
  return (
    <>
      <section
        className="stats way-stats"
        aria-label="Kết quả tối ưu đường cắt"
      >
        <dl>
          {(
            [
              [
                "Tổng đường cắt",
                old && fmt(old.cut, 2),
                "m",
                "Chu vi mọi chi tiết, không đổi theo thứ tự cắt",
              ],
              [
                "Chạy rỗng zíc zắc",
                old && fmt(old.idle, 2),
                "m",
                "Đầu dao di chuyển mà không cắt, theo thứ tự zíc zắc",
              ],
              [
                "Chạy rỗng tối ưu",
                best && fmt(best.idle, 2),
                "m",
                best ? nameOf(way.best) : "",
              ],
              [
                "Giảm chạy rỗng",
                best && fmt(best.reduction, 1),
                "%",
                "So với zíc zắc trên cùng sơ đồ",
              ],
            ] as const
          ).map(([name, value, unit, title]) => (
            <div className="stat" key={name} title={title}>
              <dt>{name}</dt>
              <dd>
                {value ?? "—"}
                <span>{unit}</span>
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="glass panel way-bar">
        <div className="fields">
          {lead}
          <label>
            <span>Sơ đồ</span>
            <select
              aria-label="Sơ đồ"
              value={at}
              onChange={(e) => {
                setAt(+e.target.value);
                setRight(null);
              }}
            >
              {markers.map((m, i) => (
                <option key={m.marker_id} value={i}>
                  {m.marker_id} · {ratioText(m.ratio)}
                </option>
              ))}
            </select>
          </label>
          <label title="Nơi đầu dao đứng trước khi cắt mảnh đầu tiên">
            <span>Gốc đầu dao</span>
            <select
              aria-label="Gốc đầu dao"
              value={corner < 0 ? 0 : corner}
              onChange={(e) =>
                setHead({ ...head, start: corners[+e.target.value][1] })
              }
            >
              {corners.map(([name], i) => (
                <option key={name} value={i}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <NumberField
            label="Tốc độ cắt (mm/s)"
            name="Tốc độ cắt"
            value={pace.cut}
            placeholder={String(paces.cut)}
            onChange={(n) => setPace({ ...pace, cut: n ?? paces.cut })}
            onBad={onBad}
          />
          <NumberField
            label="Chạy rỗng (mm/s)"
            name="Tốc độ chạy rỗng"
            value={pace.idle}
            placeholder={String(paces.idle)}
            onChange={(n) => setPace({ ...pace, idle: n ?? paces.idle })}
            onBad={onBad}
          />
          <NumberField
            label="Nâng, hạ dao (giây)"
            name="Nâng hạ dao"
            value={pace.lift}
            empty={0}
            placeholder="0"
            onChange={(n) => setPace({ ...pace, lift: n ?? 0 })}
            onBad={onBad}
            title="Cho mỗi mảnh"
          />
        </div>
        <div className="way-switches">
          {layers.map(([id, name]) => (
            <label key={id}>
              <input
                type="checkbox"
                checked={show[id]}
                onChange={() => setShow({ ...show, [id]: !show[id] })}
              />
              {name}
            </label>
          ))}
          <label title="Tính cả quãng đường về gốc sau mảnh cuối">
            <input
              type="checkbox"
              checked={head.back}
              onChange={() => setHead({ ...head, back: !head.back })}
            />
            Về gốc khi xong
          </label>
          <span className="way-key">
            <i className="cuts" /> cắt
            <i className="before" /> chạy rỗng trước
            <i className="after" /> chạy rỗng sau
          </span>
        </div>
      </section>
      {found.error && (
        <p className="hint alert" role="alert">
          <AlertTriangle />
          {found.error}
          <button className="link" onClick={found.retry}>
            <RefreshCw />
            Thử lại
          </button>
        </p>
      )}
      {way && trips ? (
        <>
          {/* Half a page is too low for a long marker: the films go one under the other. */}
          <div className={"way-pair" + (length > 4.5 * W ? " long" : "")}>
            <Side
              {...field}
              title="Trước"
              side="before"
              trip={trips.before}
              method={left}
              choose={setLeft}
              way={way}
            />
            <Side
              {...field}
              title="Sau"
              side="after"
              trip={trips.after}
              method={right}
              choose={setRight}
              way={way}
            />
          </div>
          <section className="glass panel way-clock" aria-label="Mô phỏng">
            <button
              className="btn primary"
              onClick={() => {
                if (over) setT(0);
                setPlaying(!playing);
              }}
            >
              {playing ? <Pause /> : <Play />}
              {playing ? "Tạm dừng" : "Phát"}
            </button>
            <button
              className="btn"
              onClick={() => {
                setT(0);
                setPlaying(true);
              }}
            >
              <RotateCcw />
              Chạy lại
            </button>
            <input
              type="range"
              aria-label="Thời điểm mô phỏng"
              aria-valuetext={clock(t)}
              min={0}
              max={end}
              step={end / 1000}
              value={t}
              style={{ "--at": (100 * t) / end + "%" } as CSSProperties}
              onChange={(e) => {
                setPlaying(false);
                setT(+e.target.value);
              }}
            />
            <output>
              {clock(t)} / {clock(end)}
            </output>
            <label>
              Tốc độ
              <select
                aria-label="Tốc độ phát"
                value={speed}
                onChange={(e) => setSpeed(+e.target.value)}
              >
                {speeds.map((n, i) => (
                  <option key={n} value={i}>
                    {fmt(n, n % 1 ? 1 : 0)}×
                  </option>
                ))}
              </select>
            </label>
            <button className="link" onClick={film}>
              <Clapperboard />
              Xem trong Cắt 3D
            </button>
            <p className="note">
              Hai bên chạy chung một đồng hồ. Thời gian là ước tính theo tốc độ
              nhập ở trên. Đường dao chỉ để mô phỏng, chưa phải lệnh cho máy
              cắt.
            </p>
          </section>
        </>
      ) : (
        !found.error && (
          <section className="glass panel blank" role="status">
            <LoaderCircle className="spin" />
            <h2>Đang tính đường cắt</h2>
          </section>
        )
      )}
      <>
        <section className="glass panel">
          <h2>So sánh thuật toán</h2>
          <div className="tablebox">
            <table>
              <thead>
                <tr>
                  <th>Thứ tự cắt</th>
                  <th className="num">Chạy rỗng (m)</th>
                  <th className="num">Tổng (m)</th>
                  <th className="num">So với zíc zắc</th>
                  <th className="num">Ước tính</th>
                </tr>
              </thead>
              <tbody>
                {methods.map(([id, name, about]) => {
                  const r = way?.routes[id];
                  return (
                    <tr key={id} aria-current={way?.best === id || undefined}>
                      <td title={about}>
                        {name}
                        {way?.best === id && (
                          <span className="chip mint">Ngắn nhất</span>
                        )}
                      </td>
                      <td className="num">{r ? fmt(r.idle, 2) : "—"}</td>
                      <td className="num">{r ? fmt(r.total, 2) : "—"}</td>
                      <td className="num">
                        {!r || id === "serpentine"
                          ? "—"
                          : change(-r.reduction, 1) + "%"}
                      </td>
                      <td className="num">
                        {r
                          ? clock(
                              seconds(
                                { ...r, legs: { length: way!.pieces } as [] },
                                pace,
                              ),
                            )
                          : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="note">
            Hiệu suất vải giữ nguyên {fmt(efficiency, 2)}% vì không mảnh nào đổi
            chỗ.
          </p>
        </section>
        <PathTable {...{ markers, found, sum, whole }} choose={setAt} at={at} />
      </>
    </>
  );
}
const change = (n: number, places: number) =>
  (n > 0.05 ? "+" : n < -0.05 ? "−" : "") + fmt(Math.abs(n), places);

/** Every marker once, then the whole plan by the number of its spreads. */
export function PathTable({
  markers,
  found,
  sum,
  whole,
  at,
  choose,
}: {
  markers: Marker[];
  found: Pick<Ways, "ways" | "done">;
  sum: ReturnType<typeof sumOf>;
  whole: boolean;
  at?: number;
  choose?: (i: number) => void;
}) {
  return (
    <section className="glass panel way-table">
      <div className="title">
        <h2>Đường cắt cả kế hoạch</h2>
        {!whole && (
          <span className="chip" role="status">
            {found.done}/{markers.length} sơ đồ
          </span>
        )}
      </div>
      <div className="tablebox">
        <table>
          <thead>
            <tr>
              <th>Sơ đồ</th>
              <th className="num">Mảnh</th>
              <th className="num">Bàn trải</th>
              <th className="num">Đường cắt (m)</th>
              <th className="num">Rỗng trước (m)</th>
              <th className="num">Rỗng sau (m)</th>
              <th className="num">Giảm</th>
            </tr>
          </thead>
          <tbody>
            {markers.map((m, i) => {
              const w = found.ways[i],
                old = w?.routes.serpentine,
                best = w?.routes[w.best];
              return (
                <tr key={m.marker_id} aria-current={i === at || undefined}>
                  <td>
                    {choose ? (
                      <button className="link" onClick={() => choose(i)}>
                        {m.marker_id} · {ratioText(m.ratio)}
                      </button>
                    ) : (
                      m.marker_id + " · " + ratioText(m.ratio)
                    )}
                  </td>
                  <td className="num">{fmt(m.items.length)}</td>
                  <td className="num">{fmt(m.spreads.length)}</td>
                  <td className="num">{old ? fmt(old.cut, 2) : "…"}</td>
                  <td className="num">{old ? fmt(old.idle, 2) : "…"}</td>
                  <td className="num">{best ? fmt(best.idle, 2) : "…"}</td>
                  <td className="num">
                    {best ? fmt(best.reduction, 1) + "%" : "…"}
                  </td>
                </tr>
              );
            })}
          </tbody>
          {whole && (
            <tfoot>
              <tr>
                <th>Tổng theo bàn trải</th>
                <td className="num">{fmt(sum.pieces)}</td>
                <td className="num">{fmt(sum.spreads)}</td>
                <td className="num">{fmt(sum.cut, 2)}</td>
                <td className="num">{fmt(sum.before, 2)}</td>
                <td className="num">{fmt(sum.after, 2)}</td>
                <td className="num">{fmt(sum.saved, 1)}%</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {whole && (
        <p className="note">
          Mỗi bàn trải cắt một lượt cho mọi lớp. Ước tính cả kế hoạch{" "}
          {clock(sum.slow)} khi cắt zíc zắc và {clock(sum.quick)} theo đường tối
          ưu, chưa kể trải vải. Giả định dao cắt {fmt(sum.pace.cut)} mm/s, chạy
          rỗng {fmt(sum.pace.idle)} mm/s, nâng hạ{" "}
          {fmt(sum.pace.lift, sum.pace.lift % 1 ? 1 : 0)} giây mỗi mảnh.
        </p>
      )}
    </section>
  );
}

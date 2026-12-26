import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  ChevronDown,
  Clock3,
  FileJson2,
  FolderOpen,
  Layers3,
  LockKeyhole,
  Minus,
  Play,
  Plus,
  RotateCw,
  Ruler,
  SlidersHorizontal,
  Sparkles,
  Square,
  Upload,
  X,
} from "lucide-react";
import {
  bare,
  fmt,
  modes,
  sizes,
  tint,
  total,
  type Mode,
  type Piece,
  type Ratio,
  type Settings,
  type Source,
  type Suggested,
} from "./domain";
import { box } from "./geometry";

/** The mark on every value the user did not type. */
export const AUTO = "Phần mềm đề xuất";

function read(text: string) {
  const s = text.trim();
  // 5.000 is five thousand in Vietnamese, 12,5 is twelve and a half.
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s))
    return Number(s.replaceAll(".", "").replace(",", "."));
  return Number(s.replace(",", "."));
}
export function NumberField({
  label,
  icon,
  value,
  onChange,
  onBad,
  unit,
  whole,
  empty,
  placeholder,
  chosen,
  title,
}: {
  label: string;
  icon?: ReactNode;
  value: number | null;
  onChange: (n: number | null) => void;
  onBad: (label: string, bad: boolean) => void;
  unit?: string;
  whole?: boolean;
  /** Value of an empty field. Without it an empty field means "propose". */
  empty?: number;
  placeholder?: string;
  chosen?: string;
  title?: string;
}) {
  const [text, setText] = useState(value === null ? "" : String(value));
  const id = useId();
  const shown = text.trim() === "" ? (empty ?? null) : read(text);
  // Another file or the history may set the value from outside.
  useEffect(() => {
    if (shown !== value) setText(value === null ? "" : String(value));
  }, [value]);
  const check = (s: string) => {
    if (s.trim() === "") return "";
    const n = read(s);
    if (!Number.isFinite(n)) return "Nhập một con số";
    if (whole && !Number.isInteger(n)) return "Nhập số nguyên";
    if (empty === undefined ? n <= 0 : n < 0) return "Cần lớn hơn 0";
    return "";
  };
  const wrong = check(text);
  return (
    <div className="field" title={title}>
      <label htmlFor={id}>
        {icon}
        {label}
      </label>
      <span className="unit-input">
        <input
          id={id}
          inputMode={whole ? "numeric" : "decimal"}
          autoComplete="off"
          value={text}
          placeholder={placeholder}
          aria-invalid={!!wrong}
          aria-describedby={id + "-note"}
          onChange={(e) => {
            const s = e.target.value,
              bad = check(s);
            setText(s);
            onBad(label, !!bad);
            if (!bad) onChange(s.trim() === "" ? (empty ?? null) : read(s));
          }}
        />
        {unit && <em>{unit}</em>}
      </span>
      <small id={id + "-note"} className={wrong ? "wrong" : ""}>
        {wrong || chosen || ""}
      </small>
    </div>
  );
}

export function ModePicker({
  value,
  onChange,
}: {
  value: Mode;
  onChange: (m: Mode) => void;
}) {
  return (
    <fieldset className="field mode">
      <legend>
        <RotateCw />
        Chế độ quay
      </legend>
      <div className="segments">
        {(Object.keys(modes) as Mode[]).map((m) => (
          <label key={m} title={modes[m][1]}>
            <input
              type="radio"
              name="mode"
              checked={value === m}
              onChange={() => onChange(m)}
            />
            <span>{modes[m][0]}</span>
          </label>
        ))}
      </div>
      <small>{modes[value][1]}</small>
    </fieldset>
  );
}

export function Shape({ piece }: { piece: Piece }) {
  const { x0, y0, x1, y1 } = box(piece.vertices);
  return (
    <svg
      aria-hidden="true"
      className="shape"
      viewBox={[x0, y0, x1 - x0, y1 - y0].join(" ")}
    >
      <polygon
        points={piece.vertices.join(" ")}
        fill={tint[piece.size][0]}
        transform={`translate(0 ${y0 + y1}) scale(1 -1)`}
      />
    </svg>
  );
}
/** The pattern pieces. In free rotation each one can be held at 0° or 180°. */
export function Pieces({
  source,
  settings,
  setAngles,
}: {
  source: Source;
  settings: Settings;
  setAngles: (a: Record<string, number>) => void;
}) {
  const { pieces } = source.data;
  const list = [...new Map(pieces.map((p) => [p.id, p])).values()];
  const free = settings.mode === "free";
  const set = (id: string, angle: number | null) => {
    const next = { ...settings.angles };
    if (angle === null) delete next[id];
    else next[id] = angle;
    setAngles(next);
  };
  return (
    <div className="pieces">
      {list.map((p) => (
        <div key={p.id} className="piece">
          <Shape piece={p} />
          <span>
            <b>{p.id}</b>
            <small>
              {p.quantity} chi tiết mỗi bộ ·{" "}
              {pieces
                .filter((q) => q.id === p.id)
                .map((q) => q.size)
                .join(", ")}
            </small>
          </span>
          {free && (
            <div
              className="segments small"
              role="group"
              aria-label={"Góc của " + p.id}
            >
              {([null, 0, 180] as const).map((a) => (
                <button
                  key={String(a)}
                  aria-pressed={(settings.angles[p.id] ?? null) === a}
                  onClick={() => set(p.id, a)}
                >
                  {a === null ? "Tự động" : a + "°"}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function Modal({
  title,
  close,
  children,
  wide,
}: {
  title: ReactNode;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={"dialog" + (wide ? " wide" : "")}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="title">
        <h2>{title}</h2>
        <button className="icon" aria-label="Đóng" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}

/** Where a file comes from: the computer, or the samples of the organisers. */
export function Files({
  samples,
  browse,
  pick,
  busy,
}: {
  samples: string[];
  browse: () => void;
  pick: (name: string) => void;
  busy: boolean;
}) {
  return (
    <div className="files">
      <button className="dropzone" onClick={browse} disabled={busy}>
        <Upload />
        <b>Kéo tệp JSON vào đây</b>
        <span>hoặc bấm để chọn tệp trên máy</span>
      </button>
      {samples.length > 0 && (
        <div>
          <h3>Tệp mẫu của Ban Tổ chức</h3>
          <div className="samples">
            {samples.map((s) => (
              <button key={s} disabled={busy} onClick={() => pick(s)}>
                <FileJson2 />
                <span>{s}</span>
                <ArrowRight />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export const times = {
  plan: [10, 30, 60, 120, 300],
  marker: [5, 10, 20, 60, 120],
};
type Props = {
  kind: "plan" | "marker";
  source: Source;
  settings: Settings;
  setSettings: (s: Settings) => void;
  ratio: Ratio;
  setRatio: (r: Ratio) => void;
  proposed: boolean;
  suggest: () => void;
  suggested: Suggested | null;
  seconds: number;
  setSeconds: (n: number) => void;
  auto: boolean;
  setAuto: (on: boolean) => void;
  wrong: string[];
  onBad: (label: string, bad: boolean) => void;
  busy: boolean;
  stopping: boolean;
  run: () => void;
  stop: () => void;
  openFiles: () => void;
  setAngles: (a: Record<string, number>) => void;
};
export function Setup(p: Props) {
  const { source, settings, ratio } = p,
    { data } = source,
    { limits, margin } = settings;
  const [open, setOpen] = useState(true),
    [angles, showAngles] = useState(false);
  const limit = (next: Partial<Settings["limits"]>) =>
    p.setSettings({ ...settings, limits: { ...limits, ...next } });
  const edge = (next: Partial<Settings["margin"]>) =>
    p.setSettings({ ...settings, margin: { ...margin, ...next } });
  const plan = p.kind === "plan",
    fixed = Object.keys(settings.angles).length;
  const chosen = (value: number | null, n?: number) =>
    value === null && n ? "Đề xuất: " + fmt(n) : "";
  const kits = total(ratio);
  const table = (
    <NumberField
      label={plan ? "Chiều dài bàn cắt" : "Dài bàn cắt"}
      icon={<Ruler />}
      unit="mm"
      value={limits.max_length}
      onChange={(n) => limit({ max_length: n })}
      onBad={p.onBad}
      placeholder={plan ? "Tự đề xuất" : "Tùy ý"}
      chosen={plan ? chosen(limits.max_length, p.suggested?.max_length) : ""}
      title={
        "Chiều dài lớn nhất của một sơ đồ." +
        (plan ? "" : " Để trống thì không giới hạn.")
      }
    />
  );
  return (
    <section className="glass config" aria-label="Thiết lập">
      <div className="config-head">
        <button
          className="file-select"
          onClick={p.openFiles}
          title={"Đổi tệp · " + source.name}
        >
          <FolderOpen />
          <span>{bare(source.name)}</span>
          <ChevronDown />
        </button>
        <span
          className="fact"
          title="Khổ vải cố định theo tệp đề, không sửa được"
        >
          <LockKeyhole />
          Khổ vải <b>{fmt(data.W, data.W % 1 ? 1 : 0)} mm</b>
        </span>
        <span className="fact order">
          Đơn hàng
          {sizes.map(
            (s) =>
              data.order[s] && (
                <i
                  key={s}
                  style={{ background: tint[s][0], color: tint[s][1] }}
                >
                  {s} <b>{fmt(data.order[s])}</b>
                </i>
              ),
          )}
          <b>{fmt(total(data.order))} sản phẩm</b>
        </span>
        <button
          className="icon mobile-settings"
          aria-label="Thiết lập"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <SlidersHorizontal />
        </button>
        {p.busy ? (
          <button
            className="btn run stop"
            onClick={p.stop}
            disabled={p.stopping}
          >
            <Square />
            {p.stopping ? "Đang dừng" : "Dừng"}
          </button>
        ) : (
          <button
            className="btn run primary"
            onClick={p.run}
            disabled={p.wrong.length > 0 || (!plan && !kits)}
          >
            <Play />
            {plan ? "Tính kế hoạch" : "Giác sơ đồ"}
          </button>
        )}
      </div>
      <div className={"config-row " + p.kind + (open ? "" : " folded")}>
        {!plan && (
          <div
            className="field kits"
            role="group"
            aria-label="Số bộ trên sơ đồ"
          >
            <span>
              <Layers3 />
              Số bộ trên sơ đồ
              <button className="btn suggest" onClick={p.suggest}>
                <Sparkles />
                Gợi ý số bộ
              </button>
            </span>
            <div>
              {sizes.map((s) => {
                const none = !data.order[s],
                  n = ratio[s] ?? 0;
                const set = (v: number) =>
                  p.setRatio({ ...ratio, [s]: Math.max(0, Math.min(99, v)) });
                return (
                  <div
                    key={s}
                    className="kit"
                    title={none ? "Đơn hàng không có cỡ " + s : undefined}
                  >
                    <b style={{ background: tint[s][0], color: tint[s][1] }}>
                      {s}
                    </b>
                    <button
                      aria-label={"Bớt một bộ cỡ " + s}
                      disabled={none || !n}
                      onClick={() => set(n - 1)}
                    >
                      <Minus />
                    </button>
                    <input
                      aria-label={"Số bộ cỡ " + s}
                      inputMode="numeric"
                      disabled={none}
                      value={none ? "–" : n}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) =>
                        set(Number(e.target.value.replace(/\D/g, "")) || 0)
                      }
                    />
                    <button
                      aria-label={"Thêm một bộ cỡ " + s}
                      disabled={none}
                      onClick={() => set(n + 1)}
                    >
                      <Plus />
                    </button>
                  </div>
                );
              })}
            </div>
            <small>
              {kits ? `${kits} bộ trên một sơ đồ` : "Nhập ít nhất một bộ"}
              {p.proposed && <span className="chip auto">{AUTO}</span>}
            </small>
          </div>
        )}
        <ModePicker
          value={settings.mode}
          onChange={(mode) => p.setSettings({ ...settings, mode })}
        />
        {plan && (
          <>
            <NumberField
              label="Số lớp tối đa"
              icon={<Layers3 />}
              unit="lớp"
              whole
              value={limits.max_layers}
              onChange={(n) => limit({ max_layers: n })}
              onBad={p.onBad}
              placeholder="Tự đề xuất"
              chosen={chosen(limits.max_layers, p.suggested?.max_layers)}
              title="Số lớp vải nhiều nhất trên một bàn trải"
            />
            <NumberField
              label="Số bộ tối đa"
              icon={<Layers3 />}
              unit="bộ"
              whole
              value={limits.max_sets}
              onChange={(n) => limit({ max_sets: n })}
              onBad={p.onBad}
              placeholder="Tự đề xuất"
              chosen={chosen(limits.max_sets, p.suggested?.max_sets)}
              title="Tổng số bộ của mọi cỡ trên một sơ đồ"
            />
          </>
        )}
        {table}
        <NumberField
          label="Biên trên"
          unit="mm"
          value={margin.top}
          empty={0}
          placeholder="0"
          onChange={(n) => edge({ top: n ?? 0 })}
          onBad={p.onBad}
          title="Dải vải bỏ trống dọc mép trên. Hiệu suất vẫn chia cho cả khổ vải."
        />
        <NumberField
          label="Biên dưới"
          unit="mm"
          value={margin.bottom}
          empty={0}
          placeholder="0"
          onChange={(n) => edge({ bottom: n ?? 0 })}
          onBad={p.onBad}
          title="Dải vải bỏ trống dọc mép dưới. Hiệu suất vẫn chia cho cả khổ vải."
        />
        <label className="field time">
          <span>
            <Clock3 />
            Thời gian tính
          </span>
          <select
            value={p.seconds}
            onChange={(e) => p.setSeconds(+e.target.value)}
          >
            {times[p.kind].map((t) => (
              <option key={t} value={t}>
                {t < 60 ? t + " giây" : t / 60 + " phút"}
              </option>
            ))}
          </select>
          <small />
        </label>
      </div>
      <div className={"config-foot" + (open ? "" : " folded")}>
        {settings.mode === "free" && (
          <button className="link" onClick={() => showAngles(true)}>
            <RotateCw />
            Đặt góc từng chi tiết
            {fixed > 0 && <span className="chip sky">{fixed} đã đặt</span>}
          </button>
        )}
        <label className="switch">
          <input
            type="checkbox"
            role="switch"
            checked={p.auto}
            onChange={(e) => p.setAuto(e.target.checked)}
          />
          <i />
          Tự giác lại khi đổi thiết lập hoặc thả mảnh
        </label>
      </div>
      {angles && (
        <Modal
          wide
          title={
            <>
              <RotateCw />
              Góc từng chi tiết
            </>
          }
          close={() => showAngles(false)}
        >
          <p className="note">
            0° là chiều trong tệp rập. Để Tự động thì phần mềm chọn góc tốn ít
            vải hơn cho từng mảnh.
          </p>
          <Pieces source={source} settings={settings} setAngles={p.setAngles} />
          <div className="actions">
            <button
              className="btn"
              disabled={!fixed}
              onClick={() => p.setAngles({})}
            >
              Để tất cả tự động
            </button>
            <button className="btn primary" onClick={() => showAngles(false)}>
              Xong
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}

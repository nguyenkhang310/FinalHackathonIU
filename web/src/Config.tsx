import { useEffect, useState, type ReactNode } from "react";
import {
  ChevronDown,
  ChevronUp,
  Clock3,
  FileJson2,
  LockKeyhole,
  RotateCw,
  Ruler,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Square,
  Target,
} from "lucide-react";
import {
  AUTO,
  fmt,
  modes,
  sizes,
  total,
  type Mode,
  type Ratio,
  type Settings,
  type Source,
  type Suggested,
} from "./domain";
import { Tag } from "./Panels";

function read(text: string) {
  const s = text.trim();
  // 5.000 is five thousand in Vietnamese, 12,5 is twelve and a half.
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s))
    return Number(s.replaceAll(".", "").replace(",", "."));
  return Number(s.replace(",", "."));
}
function NumberField({
  label,
  name,
  value,
  onChange,
  onBad,
  whole,
  empty,
  chosen,
  placeholder = "Tự đề xuất",
  title,
}: {
  label: ReactNode;
  name: string;
  value: number | null;
  onChange: (n: number | null) => void;
  onBad: (name: string, bad: boolean) => void;
  whole?: boolean;
  /** Value of an empty field. Without it an empty field means "propose". */
  empty?: number;
  /** What the software picked for an empty field. */
  chosen?: number;
  placeholder?: string;
  title?: string;
}) {
  const [text, setText] = useState(value === null ? "" : String(value));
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
    <label title={title}>
      <span>{label}</span>
      <input
        aria-label={name}
        inputMode={whole ? "numeric" : "decimal"}
        autoComplete="off"
        value={text}
        className={value === null && chosen ? "chosen" : ""}
        placeholder={chosen ? "Đề xuất " + fmt(chosen) : placeholder}
        aria-invalid={!!wrong}
        onChange={(e) => {
          const s = e.target.value,
            bad = check(s);
          setText(s);
          onBad(name, !!bad);
          if (!bad) onChange(s.trim() === "" ? (empty ?? null) : read(s));
        }}
      />
      {wrong && (
        <small className="wrong" role="alert">
          {wrong}
        </small>
      )}
    </label>
  );
}

export const times = {
  plan: [10, 30, 60, 120, 300],
  marker: [5, 10, 20, 60, 120],
};
export type Kind = "plan" | "marker";
type Props = {
  kind: Kind;
  setKind: (k: Kind) => void;
  source: Source | undefined;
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
  onBad: (name: string, bad: boolean) => void;
  busy: boolean;
  loading: boolean;
  locked: boolean;
  stopping: boolean;
  run: () => void;
  stop: () => void;
  library: () => void;
};
/** The setup strip: the first line as before, then the limits of the exam. */
export function Config(p: Props) {
  const { source, settings, ratio, busy } = p,
    { limits, margin } = settings,
    plan = p.kind === "plan",
    order = source?.data.order ?? {},
    W = source?.data.W;
  const [expanded, setExpanded] = useState(true);
  const fold = expanded ? "" : " hide-mobile";
  const limit = (next: Partial<Settings["limits"]>) =>
    p.setSettings({ ...settings, limits: { ...limits, ...next } });
  const edge = (next: Partial<Settings["margin"]>) =>
    p.setSettings({ ...settings, margin: { ...margin, ...next } });
  return (
    <section className="glass config" aria-label="Thiết lập">
      <button
        className="mobile-settings"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <SlidersHorizontal />
        <span>{source?.name || "Thiết lập"}</span>
        {expanded ? <ChevronUp /> : <ChevronDown />}
      </button>
      <div className={"control-row" + fold}>
        <label>
          <span>
            <FileJson2 />
            Mẫu cắt
          </span>
          <button
            title={source?.name}
            className="file-select"
            onClick={p.library}
          >
            <span>{source?.name || "Chọn mẫu"}</span>
            <ChevronDown />
          </button>
        </label>
        <label>
          <span>
            <Target />
            Cần tính
          </span>
          <select
            aria-label="Cần tính"
            value={p.kind}
            onChange={(e) => p.setKind(e.target.value as Kind)}
          >
            <option value="plan">Cả đơn hàng</option>
            <option value="marker">Một sơ đồ</option>
          </select>
        </label>
        <label title={modes[settings.mode][1]}>
          <span>
            <RotateCw />
            Chế độ quay
          </span>
          <select
            aria-label="Chế độ quay"
            value={settings.mode}
            onChange={(e) =>
              p.setSettings({ ...settings, mode: e.target.value as Mode })
            }
          >
            {Object.entries(modes).map(([id, [name]]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>
            <Clock3 />
            Thời gian
          </span>
          <select
            aria-label="Thời gian"
            value={p.seconds}
            onChange={(e) => p.setSeconds(+e.target.value)}
          >
            {times[p.kind].map((t) => (
              <option key={t} value={t}>
                {t < 60 ? t + " giây" : t / 60 + " phút"}
              </option>
            ))}
          </select>
        </label>
      </div>
      {busy ? (
        <button className="btn run stop" onClick={p.stop} disabled={p.stopping}>
          <Square />
          {p.stopping ? "Đang dừng" : "Dừng xếp"}
        </button>
      ) : (
        <button
          className="btn run primary"
          disabled={
            !source || p.loading || !!p.wrong.length || (!plan && !total(ratio))
          }
          onClick={p.run}
        >
          {p.locked ? <LockKeyhole /> : <Scissors />}
          {p.locked ? "Xếp lại" : "Tối ưu"}
        </button>
      )}
      <div className={`control-row limits ${p.kind}${fold}`}>
        <label title="Khổ vải cố định theo tệp mẫu, không sửa được">
          <span>
            <LockKeyhole />
            Khổ vải (mm)
          </span>
          <input
            aria-label="Khổ vải"
            readOnly
            value={W ? fmt(W, W % 1 ? 1 : 0) : ""}
            placeholder="—"
          />
        </label>
        {plan ? (
          <>
            <NumberField
              label="Số lớp tối đa"
              name="Số lớp tối đa"
              whole
              value={limits.max_layers}
              onChange={(n) => limit({ max_layers: n })}
              onBad={p.onBad}
              chosen={p.suggested?.max_layers}
              title="Số lớp vải nhiều nhất trên một bàn trải"
            />
            <NumberField
              label="Số bộ tối đa"
              name="Số bộ tối đa"
              whole
              value={limits.max_sets}
              onChange={(n) => limit({ max_sets: n })}
              onBad={p.onBad}
              chosen={p.suggested?.max_sets}
              title="Tổng số bộ của mọi cỡ trên một sơ đồ"
            />
          </>
        ) : (
          <div className="kits" role="group" aria-label="Số bộ trên sơ đồ">
            {sizes.map((s) => (
              <label
                key={s}
                title={order[s] ? undefined : "Đơn hàng không có cỡ " + s}
              >
                <span>
                  <Tag size={s} /> bộ
                </span>
                <input
                  type="number"
                  min={0}
                  max={99}
                  aria-label={"Số bộ cỡ " + s}
                  disabled={!order[s]}
                  value={order[s] ? (ratio[s] ?? 0) : ""}
                  onChange={(e) =>
                    p.setRatio({
                      ...ratio,
                      [s]: Math.max(
                        0,
                        Math.min(99, Math.floor(+e.target.value) || 0),
                      ),
                    })
                  }
                />
              </label>
            ))}
            <button
              className="btn suggest"
              disabled={!source || busy}
              onClick={p.suggest}
              title="Phần mềm chọn số bộ từng cỡ theo đơn hàng"
            >
              <Sparkles />
              Gợi ý số bộ
            </button>
            {p.proposed && <small className="auto">{AUTO}</small>}
          </div>
        )}
        <NumberField
          label={
            <>
              <Ruler />
              Bàn cắt (mm)
            </>
          }
          name="Chiều dài bàn cắt"
          value={limits.max_length}
          onChange={(n) => limit({ max_length: n })}
          onBad={p.onBad}
          chosen={plan ? p.suggested?.max_length : undefined}
          placeholder={plan ? undefined : "Tùy ý"}
          title="Chiều dài bàn cắt, cũng là chiều dài lớn nhất của một sơ đồ"
        />
        <NumberField
          label="Biên trên (mm)"
          name="Biên trên"
          value={margin.top}
          empty={0}
          placeholder="0"
          onChange={(n) => edge({ top: n ?? 0 })}
          onBad={p.onBad}
          title="Dải vải bỏ trống dọc mép trên. Hiệu suất vẫn chia cho cả khổ vải."
        />
        <NumberField
          label="Biên dưới (mm)"
          name="Biên dưới"
          value={margin.bottom}
          empty={0}
          placeholder="0"
          onChange={(n) => edge({ bottom: n ?? 0 })}
          onBad={p.onBad}
          title="Dải vải bỏ trống dọc mép dưới. Hiệu suất vẫn chia cho cả khổ vải."
        />
      </div>
      <button
        className={"switch-theme auto-switch" + fold}
        role="switch"
        aria-checked={p.auto}
        title="Tự xếp lại khi đổi thiết lập hoặc thả một mảnh"
        onClick={() => p.setAuto(!p.auto)}
      >
        Tự giác lại
        <i className={p.auto ? "on" : ""} />
      </button>
    </section>
  );
}

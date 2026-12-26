import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ChevronDown,
  ChevronUp,
  LockKeyhole,
  LockKeyholeOpen,
  Scissors,
  SlidersHorizontal,
  Square,
} from "lucide-react";
import {
  AUTO,
  bare,
  fmt,
  MODES,
  modes,
  sizesOf,
  usual,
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
export function NumberField({
  label,
  name,
  value,
  onChange,
  onBad,
  whole,
  empty,
  chosen,
  beat = 0,
  placeholder = "Tự đề xuất",
  title = "",
}: {
  label: ReactNode;
  name: string;
  value: number | null;
  onChange: (n: number | null) => void;
  onBad: (name: string, bad: boolean) => void;
  whole?: boolean;
  /** Value of an empty field. Without it an empty field means "propose". */
  empty?: number;
  /** What the software picked for an empty field, and how often it has done so. */
  chosen?: number;
  beat?: number;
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
    <label
      title={
        value === null && chosen
          ? title + ". Để trống thì phần mềm đề xuất, đổi ô khác là tính lại."
          : title || undefined
      }
    >
      <span>{label}</span>
      <input
        aria-label={name}
        inputMode={whole ? "numeric" : "decimal"}
        autoComplete="off"
        value={text}
        className={value === null && chosen ? "chosen beat" + (beat % 2) : ""}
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

/** The width comes with the order and is locked. Unlocked, it takes a cloth narrower than
 * the file says, never a wider one. That starts over, so it waits for Enter or for the
 * field to be left. An empty field goes back to the file. */
function WidthField(p: {
  source: Source;
  disabled: boolean;
  onChange: (W: number, run: boolean) => void;
  onBad: (name: string, bad: boolean) => void;
}) {
  const { W } = p.source.data,
    own = p.source.file?.W ?? W;
  const write = (n: number) => String(n).replace(".", ",");
  const [text, setText] = useState(write(W)),
    [open, setOpen] = useState(W < own),
    field = useRef<HTMLInputElement>(null);
  const most = fmt(own, own % 1 ? 1 : 0);
  const width = (s: string) => (s.trim() === "" ? own : read(s)),
    fault = (n: number) =>
      n > own
        ? "Lớn nhất " + most + " mm"
        : n >= 1
          ? ""
          : "Nhập một con số lớn hơn 0";
  const n = width(text),
    wrong = fault(n);
  const done = (run: boolean) => {
    if (wrong) return;
    setText(write(W)); // until the new width is accepted
    if (n !== W) p.onChange(n, run);
  };
  const shut = !open && !p.disabled;
  return (
    <label
      className="width"
      title={
        open
          ? `Khổ trong tệp: ${most} mm. Vải hẹp hơn thì nhập số nhỏ hơn, để trống thì về khổ trong tệp.`
          : `Khổ vải cố định theo tệp mẫu: ${most} mm. Bấm ổ khóa nếu cây vải thật hẹp hơn.`
      }
    >
      <span>{W < own ? `Khổ vải (tệp ${most})` : "Khổ vải (mm)"}</span>
      <input
        ref={field}
        aria-label="Khổ vải"
        readOnly={!open}
        inputMode="decimal"
        autoComplete="off"
        value={text}
        disabled={p.disabled}
        placeholder={most}
        aria-invalid={!!wrong}
        onChange={(e) => {
          setText(e.target.value);
          p.onBad("Khổ vải", !!fault(width(e.target.value)));
        }}
        // Leaving the field by pressing Tối ưu asks for the new width and for the run.
        onBlur={(e) => done(!!e.relatedTarget?.closest(".run"))}
        onKeyDown={(e) => e.key === "Enter" && done(false)}
      />
      {(shut || (open && W === own)) && (
        <button
          type="button"
          className="icon"
          aria-label={open ? "Khóa khổ vải" : "Mở khóa khổ vải"}
          aria-pressed={!open}
          disabled={p.disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setText(write(W));
            p.onBad("Khổ vải", false);
            setOpen(!open);
            if (!open) field.current?.focus();
          }}
        >
          {open ? <LockKeyholeOpen /> : <LockKeyhole />}
        </button>
      )}
      {wrong && (
        <small className="wrong" role="alert">
          {wrong}
        </small>
      )}
    </label>
  );
}

export const times = {
  // The exam gives ten minutes to a file, for all three modes: 190 seconds each when
  // they run in turn, 570 when each of them has a machine.
  plan: [10, 30, 60, 120, 190, 300, 570],
  marker: [5, 10, 20, 60, 120],
};
/** 570 seconds leave time to open the machines and save the file: ten minutes in all. */
export const spell = (t: number) =>
  t < 60 || t === 190 ? t + " giây" : Math.round(t / 60) + " phút";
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
  beat: number;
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
  samples: string[];
  together: boolean;
  pick: (name: string) => void;
  setMode: (m: Mode) => void;
  /** All three modes are asked for at once. */
  all: boolean;
  setAll: () => void;
  setWidth: (W: number, run: boolean) => void;
};
/** The setup strip: pattern, scope, rotation and time, then the limits. */
export function Config(p: Props) {
  const { source, settings, ratio, busy } = p,
    { limits, margin } = settings,
    plan = p.kind === "plan",
    order = source?.data.order ?? {},
    ordered = sizesOf(order),
    // The usual four stay in their places, also those that the order lacks.
    shown = ordered.every((s) => usual.includes(s)) ? usual : ordered,
    W = source?.data.W;
  const sample = source ? bare(source.name) : "";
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
          <span>Mẫu cắt</span>
          <select
            aria-label="Mẫu cắt"
            title={source?.name}
            disabled={busy || p.loading}
            value={sample}
            onChange={(e) => p.pick(e.target.value)}
          >
            {!p.samples.includes(sample) && (
              <option value={sample} disabled={!source}>
                {sample || "Chọn mẫu"}
              </option>
            )}
            {p.samples.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Cần tính</span>
          <select
            aria-label="Cần tính"
            value={p.kind}
            disabled={busy}
            onChange={(e) => p.setKind(e.target.value as Kind)}
          >
            <option value="plan">Cả đơn hàng</option>
            <option value="marker">Một sơ đồ</option>
          </select>
        </label>
        <label
          title={
            !p.all
              ? undefined
              : p.together
                ? "Ba chế độ tính cùng lúc, mỗi chế độ trên một máy"
                : "Ba chế độ tính lần lượt trên máy này"
          }
        >
          <span>Thời gian</span>
          <select
            aria-label="Thời gian"
            value={p.seconds}
            disabled={busy}
            onChange={(e) => p.setSeconds(+e.target.value)}
          >
            {times[p.kind].map((t) => (
              <option key={t} value={t}>
                {spell(t) + (p.all && !p.together ? " × 3" : "")}
              </option>
            ))}
          </select>
        </label>
        <div className="modes">
          <span id="modes">Chế độ quay</span>
          <div className="segments" role="radiogroup" aria-labelledby="modes">
            {MODES.map((m) => (
              <button
                key={m}
                role="radio"
                aria-checked={!p.all && m === settings.mode}
                disabled={busy || p.loading}
                title={modes[m][1]}
                onClick={() => (p.all || m !== settings.mode) && p.setMode(m)}
              >
                {modes[m][0]}
              </button>
            ))}
            <button
              role="radio"
              aria-checked={p.all}
              disabled={busy || p.loading}
              title="Tính cả 3 chế độ trên cùng đơn hàng và so sánh chỉ tiêu."
              onClick={p.setAll}
            >
              Cả 3 chế độ
            </button>
          </div>
        </div>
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
        {source ? (
          <WidthField
            key={source.name + W}
            source={source}
            disabled={busy || p.loading}
            onChange={p.setWidth}
            onBad={p.onBad}
          />
        ) : (
          <label title="Khổ vải lấy theo tệp mẫu">
            <span>Khổ vải (mm)</span>
            <input aria-label="Khổ vải" readOnly value="" placeholder="—" />
          </label>
        )}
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
              beat={p.beat}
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
              beat={p.beat}
              title="Tổng số bộ của mọi cỡ trên một sơ đồ"
            />
          </>
        ) : (
          <div
            className={"kits" + (shown.length > 4 ? " many" : "")}
            role="group"
            aria-label="Số bộ trên sơ đồ"
          >
            {shown.map((s) => (
              <label
                key={s}
                title={order[s] ? undefined : "Đơn hàng không có cỡ " + s}
              >
                <span>
                  <Tag size={s} /> bộ
                </span>
                <input
                  type="number"
                  className={p.proposed && order[s] ? "chosen" : ""}
                  title={p.proposed && order[s] ? AUTO : undefined}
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
              Gợi ý số bộ
            </button>
          </div>
        )}
        <NumberField
          label="Bàn cắt (mm)"
          name="Chiều dài bàn cắt"
          value={limits.max_length}
          onChange={(n) => limit({ max_length: n })}
          onBad={p.onBad}
          chosen={p.suggested?.max_length}
          beat={p.beat}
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

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bandage,
  Camera,
  Check,
  FlipHorizontal2,
  ImageUp,
  LoaderCircle,
  RotateCcw,
  Scan,
  Scissors,
  Square,
} from "lucide-react";
import { NumberField } from "./Config";
import { reach } from "./Drawing";
import { gap, inverse, through, touches } from "./geometry";
import type { Flaws } from "./useFlaws";
import {
  api,
  errorText,
  fmt,
  inOrder,
  tint,
  type Settings,
  type Source,
  type XY,
} from "./domain";
import type { Desk } from "./useDesk";

/** The answer of /api/cloth. Corners are fractions of the picture. */
type Look = {
  corners: XY[];
  sure: number;
  /** Millimetres on the marker to fractions of the picture, row by row. */
  matrix: number[];
  length: number;
  width: number;
  lost: number;
  angle: number;
  shift: XY;
  blur: number;
  out: boolean;
  /** The SAM model has looked at this picture too. */
  ai: boolean;
};
type Shot = { src: string; w: number; h: number };
const MOST = 1280;
const names = ["Đầu dưới", "Cuối dưới", "Cuối trên", "Đầu trên"];

function shoot(from: HTMLVideoElement | HTMLImageElement): Shot {
  const video = from instanceof HTMLVideoElement;
  const wide = video ? from.videoWidth : from.naturalWidth,
    high = video ? from.videoHeight : from.naturalHeight;
  const k = Math.min(1, MOST / Math.max(wide, high));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(wide * k);
  canvas.height = Math.round(high * k);
  canvas.getContext("2d")!.drawImage(from, 0, 0, canvas.width, canvas.height);
  const src = canvas.toDataURL("image/jpeg", 0.88);
  return { src, w: canvas.width, h: canvas.height };
}

/** Lay the marker on a picture of the table and follow the cloth when it moves. */
export function Cloth({
  desk,
  source,
  settings,
  own,
  refit,
  flaws,
  recut,
}: {
  desk: Desk;
  source: Source;
  settings: Settings;
  /** The top margin the user typed, without the strip taken for a narrow cloth. */
  own: number;
  /** Nest every marker again on a cloth of this width. */
  refit: (width: number) => void;
  flaws: Flaws;
  /** To the page with the pieces to cut again. */
  recut: () => void;
}) {
  const W = source.data.W,
    marker = desk.marker!;
  const span = useMemo(() => reach(marker.items), [marker.items]);
  const [camera, setCamera] = useState<MediaStream | null>(null),
    [watch, setWatch] = useState(false),
    [shot, setShot] = useState<Shot | null>(null),
    [seen, setSeen] = useState<Look | null>(null),
    [base, setBase] = useState<{ corners: XY[]; length: number } | null>(null),
    [first, setFirst] = useState(true),
    [width, setWidth] = useState<number | null>(null),
    [drag, setDrag] = useState<{ at: number; corners: XY[] } | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    // Taps on the picture mark flaws of the cloth.
    [marking, setMarking] = useState(false),
    [rim, setRim] = useState<XY[] | null>(null),
    [finding, setFinding] = useState(false);
  const video = useRef<HTMLVideoElement>(null),
    file = useRef<HTMLInputElement>(null),
    turn = useRef(0),
    typed = useRef<number>(undefined);
  const live = !!camera && (watch || !shot);

  const measure = useCallback(
    async (
      picture: Shot,
      from: typeof base,
      more: { corners?: XY[]; length?: number; quick?: boolean } = {},
    ) => {
      const mine = ++turn.current;
      setBusy(true);
      try {
        const out = await api<Look>("cloth", {
          W,
          span,
          size: [picture.w, picture.h],
          base: from,
          ...(more.corners ? more : { image: picture.src, quick: more.quick }),
        });
        if (mine !== turn.current) return false;
        setSeen((old) =>
          more.corners && old ? { ...out, sure: Math.max(old.sure, 1) } : out,
        );
        setFirst(!from);
        if (from) {
          // Noise of the camera alone must not keep changing the width.
          const next = W - out.lost;
          setWidth((old) =>
            old !== null && Math.abs(old - next) <= out.blur ? old : next,
          );
        } else {
          setBase({ corners: out.corners, length: more.length ?? out.length });
          setWidth(null);
        }
        setRim(null);
        setError("");
        return true;
      } catch (e) {
        if (mine === turn.current) setError(errorText(e));
        return false;
      } finally {
        if (mine === turn.current) setBusy(false);
      }
    },
    [W, span],
  );

  // --- Pictures
  async function open() {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "environment",
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      });
      setShot(null);
      setSeen(null);
      setBase(null);
      setWidth(null);
      setCamera(stream);
    } catch {
      setError(
        window.isSecureContext
          ? "Chưa mở được camera. Hãy cho phép camera hoặc chọn ảnh."
          : "Camera chỉ mở được trên HTTPS hoặc localhost. Hãy chọn ảnh.",
      );
    }
  }
  useEffect(() => {
    if (video.current) video.current.srcObject = camera;
  }, [camera]);
  useEffect(
    () => () => camera?.getTracks().forEach((track) => track.stop()),
    [camera],
  );
  function take() {
    if (!video.current?.videoWidth) return;
    const next = shoot(video.current);
    setShot(next);
    void measure(next, base);
  }
  async function pick(f: File) {
    setCamera(null);
    setWatch(false);
    const img = new Image();
    img.src = URL.createObjectURL(f);
    try {
      await img.decode();
      const next = shoot(img);
      setShot(next);
      void measure(next, base);
    } catch {
      setError("Không đọc được ảnh. Hãy chọn ảnh JPEG hoặc PNG.");
    } finally {
      URL.revokeObjectURL(img.src);
    }
  }
  function again() {
    typed.current = undefined;
    turn.current++;
    setBusy(false);
    setWatch(false);
    setShot(null);
    setSeen(null);
    setBase(null);
    setWidth(null);
    setMarking(false);
    setError("");
  }
  // Follow the cloth. The next picture waits for the answer to the last one.
  useEffect(() => {
    if (!watch || !base || !camera) return;
    let gone = false,
      timer = 0;
    const loop = async () => {
      if (video.current?.videoWidth && !document.hidden) {
        const next = shoot(video.current);
        setShot(next);
        // The camera must not wait for the AI model on every picture.
        await measure(next, base, { quick: true });
      }
      if (!gone) timer = window.setTimeout(loop, 700);
    };
    void loop();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [watch, base, camera, measure]);

  // --- Corners by hand
  const corners = drag?.corners ?? seen?.corners;
  function put(next: XY[]) {
    const length = first ? typed.current : undefined;
    // Shown at once, so that quick key presses add up.
    setSeen((old) => old && { ...old, corners: next });
    if (shot)
      void measure(shot, first ? null : base, { corners: next, length });
  }
  const nudge = (i: number, dx: number, dy: number) =>
    seen!.corners.map((p, k): XY => (k === i ? [p[0] + dx, p[1] + dy] : p));

  // --- Marker on the picture
  const loss = width === null ? 0 : Math.max(0, W - width);
  const roof = W - loss - own,
    end = seen ? seen.length + seen.blur : Infinity;
  const drawn = useMemo(() => {
    if (!seen || !shot) return null;
    const at = (p: XY) => {
      const [x, y] = through(seen.matrix, p);
      return (x * shot.w).toFixed(1) + " " + (y * shot.h).toFixed(1);
    };
    const path = (v: XY[]) => "M" + v.map(at).join("L") + "Z";
    const off = marker.items.filter((p) =>
      p.vertices.some(([x, y]) => y > roof + 0.01 || x > end),
    );
    return {
      off,
      path,
      groups: inOrder(marker.items.map((p) => p.size)).map((s) => ({
        s,
        d: marker.items
          .filter((p) => p.size === s && !off.includes(p))
          .map((p) => path(p.vertices))
          .join(""),
      })),
      bad: off.map((p) => path(p.vertices)).join(""),
      frame: path([
        [0, 0],
        [span, 0],
        [span, W - loss],
        [0, W - loss],
      ]),
    };
  }, [seen, shot, marker.items, roof, end, span, W, loss]);

  // The plan on the ticket may be another one than the plan on the screen.
  const sheet = flaws.table?.markers[desk.at],
    before = (flaws.table?.markers.slice(0, desk.at) ?? []).reduce(
      (n, m) => n + m.items.length,
      0,
    );
  const same =
    !!sheet &&
    sheet.items.length === marker.items.length &&
    sheet.items.every(
      (p, i) =>
        p.piece_id === marker.items[i].piece_id &&
        gap(marker.items[i].vertices, p.vertices[0]) < 1,
    );
  const spoilt = same
    ? flaws.open.flatMap((f) =>
        f.at === null ? [] : (marker.items[f.at - before] ?? []),
      )
    : [];
  /** The picture is only so sharp: every piece that the flaw may touch is marked. */
  async function mark(e: React.MouseEvent<SVGSVGElement>) {
    if (!seen || !shot || finding) return;
    const r = e.currentTarget.getBoundingClientRect(),
      back = inverse(seen.matrix),
      mine = turn.current;
    const at: XY = [
      (e.clientX - r.left) / r.width,
      (e.clientY - r.top) / r.height,
    ];
    const spot = through(back, at);
    setRim(null);
    setFinding(true);
    // Without the model or the network the tapped point still counts.
    const found = await api<{ outline: XY[] | null }>("cloth/flaw", {
      image: shot.src,
      at,
    }).catch(() => null);
    setFinding(false);
    if (mine !== turn.current) return;
    setRim(found?.outline ?? null);
    const flaw = (found?.outline ?? [at]).map((p) => through(back, p));
    const near = Math.min(10, Math.max(3, seen.blur));
    const hit = marker.items.flatMap((p, i) =>
      touches(p.vertices, flaw, near) ? [i] : [],
    );
    if (!hit.length)
      return setError("Chỗ này không có mảnh nào, không cần cắt bù.");
    setError("");
    const { busy: lying, spreads } = flaws.table!;
    const lay =
      spreads.find(
        (s) => s.marker_id === marker.marker_id && lying.includes(s.id),
      ) ?? spreads.find((s) => s.marker_id === marker.marker_id);
    for (const i of hit)
      if (!spoilt.includes(marker.items[i]))
        await flaws.add(before + i, 1, lay?.id ?? null, spot);
  }

  const unsure = !!seen && seen.sure < 0.6;
  const change =
    width !== null && Math.abs(own + loss - settings.margin.top) > 0.01;
  const short = seen ? span - seen.length : 0;
  const px = shot ? Math.max(shot.w, shot.h) / 100 : 10;
  const facts: [string, string][] = seen
    ? [
        ["Chiều dài vải", fmt(seen.length) + " mm"],
        ["Sơ đồ " + marker.marker_id, fmt(span) + " mm"],
        ...(first
          ? []
          : ([
              ["Lệch dọc", fmt(Math.round(seen.shift[0]) + 0) + " mm"],
              ["Lệch ngang", fmt(Math.round(seen.shift[1]) + 0) + " mm"],
              ["Góc xoay", fmt(Math.round(seen.angle * 10) / 10 + 0, 1) + "°"],
            ] as [string, string][])),
        ["Sai số ảnh", "±" + fmt(Math.max(1, seen.blur)) + " mm"],
      ]
    : [];
  return (
    <div className="cloth-page">
      <section className="glass panel cloth-view">
        <div className="title">
          <h2>Sơ đồ trên vải</h2>
          {desk.doc!.markers.length > 1 && (
            <div className="examples" role="tablist" aria-label="Sơ đồ">
              {desk.doc!.markers.map((m, i) => (
                <button
                  key={m.marker_id}
                  role="tab"
                  aria-selected={desk.at === i}
                  onClick={() => desk.setAt(i)}
                >
                  Sơ đồ {m.marker_id}
                </button>
              ))}
            </div>
          )}
        </div>
        <div
          className="cloth-stage"
          style={{ aspectRatio: shot ? `${shot.w} / ${shot.h}` : "16 / 10" }}
        >
          {camera && (
            <video ref={video} autoPlay playsInline muted hidden={!live} />
          )}
          {shot && !live && <img src={shot.src} alt="Bàn cắt" />}
          {!shot && !camera && (
            <div className="cloth-empty">
              <p>Chụp bàn cắt sao cho thấy đủ bốn góc vải.</p>
              <div className="actions">
                <button className="btn primary" onClick={() => void open()}>
                  <Camera />
                  Mở camera
                </button>
                <button className="btn" onClick={() => file.current?.click()}>
                  <ImageUp />
                  Chọn ảnh
                </button>
              </div>
            </div>
          )}
          {shot && drawn && corners && (
            <svg
              viewBox={`0 0 ${shot.w} ${shot.h}`}
              aria-label="Sơ đồ đặt lên ảnh"
              className={marking ? "marking" : undefined}
              onClick={(e) => marking && void mark(e)}
            >
              {!drag && (
                <g className="laid">
                  {drawn.groups.map(({ s, d }) => (
                    <path key={s} d={d} fill={tint(s)[0]} />
                  ))}
                  <path className="off" d={drawn.bad} />
                  <path
                    className="spoilt"
                    d={spoilt.map((p) => drawn.path(p.vertices)).join("")}
                  />
                  <path className="frame" d={drawn.frame} />
                </g>
              )}
              {marking && rim && (
                <polygon
                  className="flaw"
                  points={rim
                    .map(([x, y]) => [x * shot.w, y * shot.h].join())
                    .join(" ")}
                />
              )}
              <polygon
                className="rim"
                points={corners
                  .map(([x, y]) => [x * shot.w, y * shot.h].join())
                  .join(" ")}
              />
              {!watch &&
                !marking &&
                corners.map(([x, y], i) => (
                  <g
                    key={i}
                    className="corner"
                    role="slider"
                    tabIndex={0}
                    aria-label={"Góc " + names[i].toLowerCase()}
                    aria-valuenow={Math.round(x * 100)}
                    aria-valuetext={`${fmt(x * 100)}% ngang, ${fmt(y * 100)}% dọc`}
                    transform={`translate(${x * shot.w} ${y * shot.h})`}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setDrag({ at: i, corners: seen!.corners });
                    }}
                    onPointerMove={(e) => {
                      if (drag?.at !== i) return;
                      const r =
                        e.currentTarget.ownerSVGElement!.getBoundingClientRect();
                      const to: XY = [
                        (e.clientX - r.left) / r.width,
                        (e.clientY - r.top) / r.height,
                      ];
                      setDrag({
                        at: i,
                        corners: drag.corners.map((p, k) => (k === i ? to : p)),
                      });
                    }}
                    onPointerUp={() => {
                      if (drag) put(drag.corners);
                      setDrag(null);
                    }}
                    onPointerCancel={() => setDrag(null)}
                    onKeyDown={(e) => {
                      const step = e.shiftKey ? 10 : 1;
                      const go = {
                        ArrowLeft: [-step, 0],
                        ArrowRight: [step, 0],
                        ArrowUp: [0, -step],
                        ArrowDown: [0, step],
                      }[e.key];
                      if (!go) return;
                      e.preventDefault();
                      put(nudge(i, go[0] / shot.w, go[1] / shot.h));
                    }}
                  >
                    <circle className="grip" r={px * 3} />
                    <circle r={px * (i ? 0.9 : 1.3)} />
                  </g>
                ))}
            </svg>
          )}
          {finding && (
            <span className="cloth-wait" role="status">
              <LoaderCircle className="spin" />
              AI đang khoanh vết lỗi
            </span>
          )}
          {busy && !watch && (
            <span className="cloth-wait" role="status">
              <LoaderCircle className="spin" />
              Đang tìm vải
            </span>
          )}
        </div>
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          aria-label="Chọn ảnh bàn cắt"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void pick(f);
          }}
        />
        {(shot || camera) && (
          <div className="actions">
            {camera && !watch && (
              <button className="btn primary" disabled={busy} onClick={take}>
                <Camera />
                {base ? "Chụp lại" : "Chụp bàn cắt"}
              </button>
            )}
            {camera && base && (
              <button className="btn" onClick={() => setWatch(!watch)}>
                {watch ? <Square /> : <Scan />}
                {watch ? "Dừng theo dõi" : "Theo dõi vải"}
              </button>
            )}
            {!camera && (
              <button
                className="btn"
                disabled={busy}
                onClick={() => file.current?.click()}
              >
                <ImageUp />
                {base ? "Ảnh sau khi vải dời" : "Chọn ảnh"}
              </button>
            )}
            {seen && first && (
              <button
                className="btn"
                disabled={busy}
                onClick={() =>
                  put([...seen.corners.slice(2), ...seen.corners.slice(0, 2)])
                }
              >
                <FlipHorizontal2 />
                Đổi đầu vải
              </button>
            )}
            {seen && !watch && (
              <button
                className={marking ? "btn primary" : "btn"}
                aria-pressed={marking}
                disabled={!same}
                title={
                  same
                    ? "Bấm vào chỗ rách, ố hoặc lỗi sợi trên ảnh"
                    : "Phiếu cắt đang theo kế hoạch khác. Chọn mảnh ở mục Cắt bù."
                }
                onClick={() => setMarking(!marking)}
              >
                <Bandage />
                {marking ? "Xong đánh dấu" : "Đánh dấu lỗi vải"}
              </button>
            )}
            <button className="btn" onClick={again}>
              <RotateCcw />
              Làm lại
            </button>
          </div>
        )}
      </section>
      <section className="glass panel cloth-side">
        <h2>Tình trạng vải</h2>
        {error && (
          <p className="hint alert" role="alert">
            <AlertTriangle />
            {error}
          </p>
        )}
        {!seen ? (
          <p className="note">Giữ camera một chỗ. Ảnh đầu tiên làm mốc.</p>
        ) : (
          <>
            {unsure ? (
              <p className="hint alert" role="status">
                <AlertTriangle />
                Chưa thấy rõ mép vải. Kéo bốn chấm vào đúng góc.
              </p>
            ) : seen.out ? (
              <p className="hint alert" role="status">
                <AlertTriangle />
                Có góc vải nằm ngoài ảnh. Lùi camera rồi chụp lại.
              </p>
            ) : short > seen.blur ? (
              <p className="hint alert" role="status">
                <AlertTriangle />
                Vải ngắn hơn sơ đồ {fmt(short)} mm. Hãy trải thêm vải.
              </p>
            ) : drawn!.off.length ? (
              <p className="hint alert" role="status">
                <AlertTriangle />
                {fmt(drawn!.off.length)} mảnh nằm ngoài phần vải dùng được.
              </p>
            ) : (
              <p className="hint success" role="status">
                <Check />
                Sơ đồ nằm trọn trên vải.
              </p>
            )}
            {seen.ai && (
              <p className="note">
                AI (SAM 2.1) đã giúp tìm góc vải. Hãy nhìn lại bốn chấm trước khi
                cắt.
              </p>
            )}
            <dl className="cloth-facts">
              {facts.map(([name, value]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            {first && (
              <div className="fields">
                <NumberField
                  label="Chiều dài vải (mm)"
                  name="Chiều dài vải"
                  value={Math.round(base?.length ?? seen.length)}
                  onChange={(n) => {
                    if (n && n >= 100 && n !== Math.round(base!.length)) {
                      typed.current = n;
                      put(seen.corners);
                    }
                  }}
                  onBad={() => {}}
                />
              </div>
            )}
          </>
        )}
        <div className="fields">
          <NumberField
            label="Khổ vải đo được (mm)"
            name="Khổ vải đo được"
            value={width}
            onChange={(n) =>
              setWidth(n === null ? null : Math.min(W, Math.max(1, n)))
            }
            onBad={() => {}}
            placeholder={"Đủ khổ " + fmt(W)}
          />
        </div>
        {change && (
          <button
            className="btn primary"
            disabled={desk.busy || roof < 1}
            onClick={() => {
              setWatch(false);
              refit(width!);
            }}
          >
            <Scissors />
            {loss
              ? `Giác lại trên khổ ${fmt(W - loss)} mm`
              : "Giác lại đủ khổ vải"}
          </button>
        )}
        {marking && (
          <p className="hint" role="status">
            <Bandage />
            {flaws.error || "Bấm vào chỗ lỗi trên ảnh."}
          </p>
        )}
        {spoilt.length > 0 && (
          <button className="btn" onClick={recut}>
            <Bandage />
            {fmt(flaws.open.length)} mảnh cần cắt bù
          </button>
        )}
        {settings.margin.top > 0 && (
          <p className="note">
            Khổ đang dùng {fmt(W - settings.margin.top)} mm
          </p>
        )}
      </section>
    </div>
  );
}

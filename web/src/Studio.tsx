import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftToLine,
  CircleCheck,
  LoaderCircle,
  LockKeyhole,
  LockKeyholeOpen,
  MousePointer2,
  Plus,
  Redo2,
  RefreshCw,
  RotateCw,
  ScanLine,
  Trash2,
  Undo2,
} from "lucide-react";
import {
  api,
  errorText,
  fmt,
  ratioText,
  tint,
  type Item,
  type Marker,
  type Missing,
  type Settings,
  type Source,
  type XY,
} from "./domain";
import { box, shift, turn } from "./geometry";
import { Board } from "./Board";
import { reach } from "./Drawing";
import type { Desk } from "./useDesk";

/** The drawing with everything that can be done to it by hand. */
export function Studio({
  desk,
  source,
  settings,
  auto,
  seconds,
  notify,
  focus,
}: {
  desk: Desk;
  source: Source;
  settings: Settings;
  auto: boolean;
  seconds: number;
  notify: (s: string) => void;
  /** A piece reported from the cutting table. */
  focus?: { key: number } | null;
}) {
  const { doc, busy, report } = desk,
    { W, pieces } = source.data;
  const shown = desk.live ?? desk.marker;
  const [selected, select] = useState<number | null>(null),
    [moving, setMoving] = useState(false);
  const [replay, ask] = useState(0); // asks for a new nesting after a drop
  const items = shown?.items ?? [],
    editable = !busy && !moving && !!doc;
  const item = editable ? items.find((p) => p.key === selected) : undefined;
  const judged = report?.markers[desk.at],
    errors = useMemo(() => {
      // An incomplete kit comes first, then the marker on the screen.
      const here = `Sơ đồ ${shown?.marker_id}:`;
      const rank = (e: string) =>
        (e.includes("thiếu") ? 0 : 2) + (e.startsWith(here) ? 0 : 1);
      return busy
        ? []
        : [...(report?.errors ?? [])].sort((a, b) => rank(a) - rank(b));
    }, [busy, report, shown?.marker_id]);
  const { mode, margin } = settings;
  const fixed = item && mode === "free" ? settings.angles[item.piece_id] : null;
  const locks = items.filter((p) => p.lock).length;

  useEffect(() => select(null), [doc?.id, desk.at, busy]);
  useEffect(() => {
    if (focus) select(focus.key);
  }, [focus]);
  const update = (next: (list: Item[]) => Item[]) =>
    desk.edit((list) =>
      list.map((m, i) => (i === desk.at ? { ...m, items: next(m.items) } : m)),
    );
  const place = (key: number, vertices: XY[]) =>
    update((list) => list.map((p) => (p.key === key ? { ...p, vertices } : p)));
  const again = () => {
    if (doc)
      void desk.launch(Math.min(seconds, 20), {
        doc: doc.id,
        markers: [desk.at],
      });
  };
  // Nest the rest around the piece that was just dropped.
  useEffect(() => {
    if (!replay) return;
    ask(0);
    again();
  }, [replay]);
  const settle = async (key: number, vertices: XY[], slide = false) => {
    setMoving(true);
    try {
      const index = items.findIndex((p) => p.key === key);
      const list = items.map(({ set_id, size, piece_id, ...p }, i) => ({
        set_id,
        size,
        piece_id,
        vertices: i === index ? vertices : p.vertices,
      }));
      const { vertices: moved } = await api<{ vertices: XY[] | null }>(
        "nudge",
        { data: source.data, settings, items: list, index, slide },
      );
      if (!moved)
        notify("Không còn chỗ trống gần đó. Mảnh đang chồng lên mảnh khác.");
      return moved;
    } catch (e) {
      notify(errorText(e));
      return null;
    } finally {
      setMoving(false);
    }
  };
  async function drop(key: number, dx: number, dy: number, clear: boolean) {
    const old = items.find((p) => p.key === key)!;
    const target = shift(old.vertices, dx, dy);
    const moved = clear ? target : ((await settle(key, target)) ?? target);
    place(key, moved);
    if (auto) {
      update((list) =>
        list.map((p) => (p.key === key ? { ...p, lock: true } : p)),
      );
      ask(Date.now());
    }
  }
  async function slide() {
    if (!item || item.lock) return;
    const moved = await settle(item.key, item.vertices, true);
    if (moved) place(item.key, moved);
  }
  function rotate() {
    if (!item || item.lock || mode === "one_way" || fixed != null) return;
    // One direction per kit: the whole kit turns, piece by piece.
    const same = (p: Item) =>
      mode === "kit_one_way" ? p.set_id === item.set_id : p.key === item.key;
    if (items.some((p) => same(p) && p.lock)) {
      notify("Bộ này có mảnh khóa. Mở khóa trước khi xoay cả bộ.");
      return;
    }
    update((list) =>
      list.map((p) =>
        same(p)
          ? { ...p, angle: 180 - p.angle, vertices: turn(p.vertices) }
          : p,
      ),
    );
  }
  const lock = () =>
    item &&
    update((list) =>
      list.map((p) => (p.key === item.key ? { ...p, lock: !p.lock } : p)),
    );
  const remove = () => {
    if (!item || item.lock) return;
    update((list) => list.filter((p) => p.key !== item.key));
    select(null);
  };
  function restore(m: Missing) {
    const piece = pieces.find((p) => p.id === m.piece_id && p.size === m.size)!;
    const mate = items.find((p) => p.set_id === m.set_id);
    const angle =
      mode === "kit_one_way"
        ? (mate?.angle ?? 0)
        : mode === "free"
          ? (settings.angles[m.piece_id] ?? 0)
          : 0;
    const v = angle ? turn(piece.vertices) : piece.vertices,
      b = box(v),
      key = Math.max(0, ...items.map((p) => p.key)) + Math.random();
    // Beside the marker, where there is always room.
    const vertices = shift(v, reach(items) - b.x0, margin.bottom - b.y0);
    update((list) => [
      ...list,
      {
        marker_id: desk.marker!.marker_id,
        set_id: m.set_id,
        size: m.size,
        piece_id: m.piece_id,
        vertices,
        angle,
        key,
      },
    ]);
    select(key);
  }
  function keys(e: React.KeyboardEvent) {
    const mod = e.ctrlKey || e.metaKey,
      k = e.key.toLowerCase();
    if (!editable) return;
    const act = (fn: () => void) => {
      e.preventDefault();
      fn();
    };
    if (mod && k === "z") return act(e.shiftKey ? desk.redo : desk.undo);
    if (mod && k === "y") return act(desk.redo);
    if (mod || !items.length) return;
    if (k === "[" || k === "]")
      return act(() => {
        const i = items.findIndex((p) => p.key === selected),
          n = items.length;
        const to = i < 0 ? 0 : (i + (k === "]" ? 1 : n - 1)) % n;
        select(items[to].key);
      });
    if (k === "escape") return select(null);
    if (!item) return;
    if (k === "r") return act(rotate);
    if (k === "k") return act(lock);
    if (k === "delete" || k === "backspace") return act(remove);
    const far = e.shiftKey ? 10 : 1;
    const by = {
      arrowleft: [-far, 0],
      arrowright: [far, 0],
      arrowup: [0, far],
      arrowdown: [0, -far],
    }[k];
    if (by && !item.lock)
      act(() => place(item.key, shift(item.vertices, by[0], by[1])));
  }
  /** Show the piece an error talks about. */
  function find(error: string) {
    const id = +(error.match(/^Sơ đồ (\d+)/)?.[1] ?? 0),
      set = +(error.match(/bộ (\d+)/)?.[1] ?? 0);
    const i = doc!.markers.findIndex((m) => m.marker_id === id);
    if (i < 0) return;
    if (i !== desk.at) return desk.setAt(i);
    const piece = error.match(/: (\S+) cỡ/)?.[1];
    const mine = items.filter((p) => !set || p.set_id === set);
    select((mine.find((p) => p.piece_id === piece) ?? mine[0])?.key ?? null);
  }

  const missing = busy ? [] : (judged?.missing ?? []);
  const bad = useMemo(() => {
    if (busy || !judged) return [];
    // An edit is drawn before its check returns. Old positions still fit then.
    return judged.bad.filter((i) => i < items.length);
  }, [busy, judged, items.length]);
  const why =
    mode === "one_way"
      ? "Chế độ Tất cả 1 chiều giữ mọi mảnh ở 0°"
      : fixed != null
        ? `Góc của ${item?.piece_id} đang đặt cố định ${fixed}°`
        : undefined;
  const tab = (m: Marker, i: number) => (
    <button
      key={m.marker_id}
      role="tab"
      aria-selected={i === desk.at}
      disabled={busy}
      onClick={() => desk.setAt(i)}
    >
      <b>Sơ đồ {m.marker_id}</b>
      <span>{ratioText(m.ratio)}</span>
      {!!report?.markers[i]?.errors.length && !busy && (
        <AlertTriangle aria-label="Có lỗi" />
      )}
    </button>
  );
  if (!shown) return null;
  return (
    <section className="glass panel mainboard" aria-label="Sơ đồ cắt">
      <div className="title">
        {desk.live || desk.kind === "marker" ? (
          <h2>
            <ScanLine />
            {ratioText(shown.ratio)}
          </h2>
        ) : (
          <div className="tabs" role="tablist" aria-label="Các sơ đồ">
            {doc!.markers.map(tab)}
          </div>
        )}
        <div className="tools" role="status">
          {busy ? (
            <span className="chip sky">
              <LoaderCircle className="spin" />
              {desk.live ? "Sơ đồ tốt nhất đang có" : "Đang giác lại"}
            </span>
          ) : errors.length ? (
            <span className="chip danger">
              <AlertTriangle />
              {errors.length} lỗi
            </span>
          ) : desk.checking || !report ? (
            <span className="chip">
              <LoaderCircle className="spin" />
              Đang kiểm tra
            </span>
          ) : (
            <span className="chip mint">
              <CircleCheck />
              Hợp lệ
            </span>
          )}
          <span className="dim">
            Dài {fmt(reach(items) / 1000, 3)} m · {items.length} mảnh
          </span>
        </div>
      </div>
      <Board
        W={W}
        items={items}
        margin={margin}
        table={settings.limits.max_length}
        fit={[
          doc?.id,
          desk.at,
          desk.job?.id,
          busy,
          desk.live && ratioText(desk.live.ratio),
        ].join()}
        bad={bad}
        selected={item ? selected : null}
        onSelect={(k) => editable && select(k)}
        onMove={drop}
        onKey={keys}
        editable={editable}
        tools={
          <>
            <button
              className="icon"
              title="Hoàn tác (Ctrl+Z)"
              aria-label="Hoàn tác"
              disabled={!editable || !doc?.past.length}
              onClick={desk.undo}
            >
              <Undo2 />
            </button>
            <button
              className="icon"
              title="Làm lại (Ctrl+Shift+Z)"
              aria-label="Làm lại"
              disabled={!editable || !doc?.future.length}
              onClick={desk.redo}
            >
              <Redo2 />
            </button>
            <i />
          </>
        }
      >
        <div className="handbar" aria-label="Chỉnh tay" role="group">
          {item ? (
            <>
              <span className="picked" aria-live="polite">
                <i
                  className="size-tag"
                  style={{
                    background: tint[item.size][0],
                    color: tint[item.size][1],
                  }}
                >
                  {item.size}
                </i>
                <b>{item.piece_id}</b>
                <span>
                  bộ {item.set_id} · {item.angle}°{item.lock && " · đã khóa"}
                </span>
              </span>
              <button
                className="btn"
                disabled={item.lock || !!why}
                title={why ?? "Phím R"}
                onClick={rotate}
              >
                <RotateCw />
                {mode === "kit_one_way" ? "Xoay cả bộ 180°" : "Xoay 180°"}
              </button>
              <button
                className="btn"
                disabled={item.lock}
                title="Đẩy mảnh sang trái đến khi chạm mảnh khác"
                onClick={() => void slide()}
              >
                <ArrowLeftToLine />
                Dồn trái
              </button>
              <button className="btn" title="Phím K" onClick={lock}>
                {item.lock ? <LockKeyholeOpen /> : <LockKeyhole />}
                {item.lock ? "Mở khóa" : "Khóa"}
              </button>
              <button
                className="btn stop"
                disabled={item.lock}
                title="Phím Delete"
                onClick={remove}
              >
                <Trash2 />
                Bỏ mảnh
              </button>
            </>
          ) : (
            <span className="tip">
              <MousePointer2 />
              {busy
                ? "Sơ đồ sẽ chỉnh được khi tính xong hoặc khi bạn bấm Dừng."
                : "Chọn một mảnh để kéo, xoay hoặc khóa. Giữ Ctrl và lăn chuột để phóng to."}
            </span>
          )}
          <div className="push">
            {locks > 0 && !busy && (
              <button
                className="link"
                onClick={() =>
                  update((list) => list.map((p) => ({ ...p, lock: false })))
                }
              >
                Mở khóa {locks} mảnh
              </button>
            )}
            <button
              className="btn"
              disabled={!editable}
              onClick={again}
              title={`Tối đa ${Math.min(seconds, 20)} giây. Mảnh khóa đứng yên.`}
            >
              <RefreshCw />
              Giác lại phần còn lại
            </button>
          </div>
        </div>
        {(errors.length > 0 || missing.length > 0) && (
          <div className="issues" role="alert">
            {errors.slice(0, 4).map((e) => (
              <button key={e} onClick={() => find(e)}>
                <AlertTriangle />
                {e}
              </button>
            ))}
            {errors.length > 4 && (
              <span className="note">và {errors.length - 4} lỗi khác</span>
            )}
            {missing.length > 0 && (
              <div className="tools wrap">
                {missing.slice(0, 6).map((m) => (
                  <button
                    className="btn"
                    key={m.set_id + m.piece_id}
                    onClick={() => restore(m)}
                  >
                    <Plus />
                    Thêm lại {m.piece_id} cho bộ {m.set_id}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </Board>
    </section>
  );
}

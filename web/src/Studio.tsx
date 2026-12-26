import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowLeftToLine,
  ArrowRight,
  Clapperboard,
  Download,
  LockKeyhole,
  LockKeyholeOpen,
  Plus,
  Redo2,
  RefreshCw,
  RotateCw,
  Ruler,
  Trash2,
  Undo2,
} from "lucide-react";
import {
  bare,
  download,
  fmt,
  ranked,
  ratioText,
  vectorFile,
  type Item,
  type Missing,
  type Settings,
  type Source,
  type XY,
} from "./domain";
import { box, shift, turn } from "./geometry";
import { Tag } from "./Panels";
import { PlanSelect, Verdict } from "./Overview";
import { Board } from "./Board";
import { reach } from "./Drawing";
import type { Desk } from "./useDesk";
import { useDrop } from "./useDrop";

/** The cutting board with everything that can be done to it by hand. */
export function Studio({
  desk,
  source,
  settings,
  auto,
  seconds,
  notify,
  focus,
  go,
  children,
}: {
  desk: Desk;
  source: Source;
  settings: Settings;
  auto: boolean;
  seconds: number;
  notify: (s: string) => void;
  /** A piece reported from the cutting table. */
  focus?: { key: number } | null;
  go: (page: number) => void;
  /** Extra tools at the foot of the board. */
  children?: ReactNode;
}) {
  const { doc, busy, report } = desk,
    { W, pieces } = source.data;
  const shown = desk.live ?? desk.marker;
  const [selected, select] = useState<number | null>(null),
    [reveal, show] = useState(0);
  const hand = useDrop({ desk, source, settings, auto, seconds, notify });
  const items = shown?.items ?? [],
    editable = !busy && !hand.moving && !!doc;
  const item = editable ? items.find((p) => p.key === selected) : undefined;
  const judged = report?.markers[desk.at],
    errors = useMemo(
      () => (busy ? [] : ranked(report?.errors ?? [], shown?.marker_id)),
      [busy, report, shown?.marker_id],
    );
  const { mode, margin } = settings;
  const fixed = item && mode === "free" ? settings.angles[item.piece_id] : null;
  const locks = items.filter((p) => p.lock).length;

  useEffect(() => select(null), [doc?.id, desk.at, busy]);
  useEffect(() => {
    if (!focus) return;
    select(focus.key);
    show((n) => n + 1);
  }, [focus]);
  const update = (next: (list: Item[]) => Item[]) => hand.update(desk.at, next);
  const place = (key: number, vertices: XY[]) =>
    hand.place(desk.at, key, vertices);
  const again = () => hand.again(desk.at);
  async function slide() {
    if (!item || item.lock) return;
    const moved = await hand.settle(items, item.key, item.vertices, true);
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
    show((n) => n + 1);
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
        show((n) => n + 1);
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
    show((n) => n + 1);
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
  if (!shown) return null;
  const long = reach(items);
  return (
    <section className="glass panel mainboard studio" aria-label="Sơ đồ cắt">
      <div className="title">
        <div className="tools wrap">
          <h2>Vị trí các mảnh</h2>
          <Verdict desk={desk} />
        </div>
        <div className="tools">
          <span className="dim">
            {fmt(long)} × {fmt(W, W % 1 ? 1 : 0)} mm
          </span>
          <button
            className="link vector"
            title="Tải sơ đồ SVG theo milimét"
            disabled={busy}
            onClick={() =>
              download(
                `${bare(source.name)}-so-do-${shown.marker_id}.svg`,
                vectorFile(W, long, items),
                "image/svg+xml",
              )
            }
          >
            <Download />
            SVG
          </button>
          {desk.kind === "plan" && !desk.live && (
            <PlanSelect desk={desk} busy={busy} />
          )}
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
        reveal={reveal}
        onSelect={(k) => editable && select(k)}
        onMove={(...move) => void hand.drop(desk.at, ...move)}
        onKey={keys}
        editable={editable}
        busy={busy}
        tabs={
          desk.kind === "plan" &&
          !desk.live && (
            <div className="examples" role="tablist" aria-label="Các sơ đồ">
              {doc!.markers.map((m, i) => (
                <button
                  key={m.marker_id}
                  role="tab"
                  aria-selected={i === desk.at}
                  className={report?.markers[i]?.errors.length ? "wrong" : ""}
                  disabled={busy}
                  title={ratioText(m.ratio)}
                  onClick={() => desk.setAt(i)}
                >
                  Sơ đồ {m.marker_id}
                </button>
              ))}
            </div>
          )
        }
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
        {!item && !busy && (
          <p className="note picked idle">
            Chọn một mảnh để kéo, xoay hoặc khóa
          </p>
        )}
        {item && (
          <div className="selected picked" role="group" aria-label="Chỉnh tay">
            <b title={item.piece_id}>
              <Tag size={item.size} /> {item.piece_id}
            </b>
            <span aria-live="polite">
              Bộ {item.set_id} · {item.angle}°{item.lock && " · Đã khóa"}
            </span>
            <button
              disabled={item.lock || !!why}
              title={why ?? "Phím R"}
              onClick={rotate}
            >
              <RotateCw />
              {mode === "kit_one_way" ? "Xoay cả bộ 180°" : "Xoay 180°"}
            </button>
            <button
              disabled={item.lock}
              title="Đẩy mảnh sang trái đến khi chạm mảnh khác"
              onClick={() => void slide()}
            >
              <ArrowLeftToLine />
              Dồn trái
            </button>
            <button title="Phím K" onClick={lock}>
              {item.lock ? <LockKeyholeOpen /> : <LockKeyhole />}
              {item.lock ? "Mở khóa" : "Khóa mảnh"}
            </button>
            <button
              className="danger"
              disabled={item.lock}
              title="Phím Delete"
              onClick={remove}
            >
              <Trash2 />
              Bỏ mảnh
            </button>
            <button className="push" onClick={() => select(null)}>
              Đóng
            </button>
          </div>
        )}
        {(errors.length > 0 || missing.length > 0) && (
          <div className="issues" role="alert">
            {errors.slice(0, 4).map((e) => (
              <button key={e} onClick={() => find(e)}>
                <AlertTriangle />
                {e}
              </button>
            ))}
            {errors.length > 4 && (
              <p className="note">và {errors.length - 4} lỗi khác</p>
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
        {locks > 0 && !busy && (
          <div className="selected">
            <LockKeyhole />
            {locks} mảnh đã khóa
            <button
              onClick={() =>
                update((list) => list.map((p) => ({ ...p, lock: false })))
              }
            >
              Mở khóa tất cả
            </button>
          </div>
        )}
      </Board>
      <div className="board-foot">
        <span>
          <Ruler />
          {desk.kind === "plan" && !desk.live && `Sơ đồ ${shown.marker_id} dài`}
          {(desk.kind === "marker" || desk.live) && "Chiều dài"}{" "}
          <b>{fmt(long / 1000, 3)} m</b>
        </span>
        <span>{ratioText(shown.ratio)}</span>
        {children}
        <button
          className="link again"
          disabled={!editable}
          onClick={again}
          title={`Tối đa ${Math.min(seconds, 20)} giây. Mảnh khóa đứng yên.`}
        >
          <RefreshCw />
          Giác lại phần còn lại
        </button>
        {!!doc && !busy && (
          <button className="link film" onClick={() => go(8)}>
            <Clapperboard />
            Xem cắt 3D
          </button>
        )}
        <button className="link push" onClick={() => go(4)}>
          Kiểm tra tọa độ
          <ArrowRight />
        </button>
      </div>
    </section>
  );
}

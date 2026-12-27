import type { ReactNode } from "react";
import {
  CircleCheck,
  Download,
  ListOrdered,
  LoaderCircle,
  Maximize2,
  Play,
  RotateCcw,
  X,
} from "lucide-react";
import { bare, fmt, MODES, modes, type Mode } from "./domain";
import type { Entry, Queue } from "./useQueue";

const mean = (list: number[]) =>
  list.length ? list.reduce((a, b) => a + b, 0) / list.length : null;
const share = (n: number | null | undefined) =>
  n == null ? "—" : fmt(n, 2) + "%";
const clock = (s: number) =>
  s < 59.5 ? `${Math.round(s)} giây` : `${fmt(s / 60, 1)} phút`;

const states: Record<Entry["state"], ReactNode> = {
  wait: <span className="chip">Đang chờ</span>,
  run: (
    <span className="chip sky">
      <LoaderCircle className="spin" />
      Đang tính
    </span>
  ),
  done: (
    <span className="chip mint">
      <CircleCheck />
      Xong
    </span>
  ),
  stopped: <span className="chip">Đã dừng</span>,
  failed: <span className="chip danger">Có lỗi</span>,
};

/** The files that are calculated one after another, and what each of them reached. */
export function QueuePanel(p: {
  queue: Queue;
  busy: boolean;
  all: boolean;
  /** Every mode has a machine of its own. */
  together: boolean;
  mode: Mode;
  seconds: number;
  /** Seconds of the modes of the current file so far. */
  spent: number[];
  open: (e: Entry) => void;
  save: (e: Entry) => void;
}) {
  const { queue, busy } = p,
    { list, on } = queue;
  const of = (state: Entry["state"]) => list.filter((e) => e.state === state);
  const waits = of("wait").length,
    done = of("done"),
    over = list.length - waits - (queue.current ? 1 : 0);
  // The modes of the finished files, and those that the strip asks for now.
  const cols = MODES.filter(
    (m) =>
      list.some((e) => e.got?.rates[m] != null) ||
      ((busy || !done.length) && (p.all || m === p.mode)),
  );
  const three = cols.length === MODES.length;
  const turns = p.all && !p.together ? MODES.length : 1;
  const each = p.seconds * turns,
    spent =
      turns > 1 ? p.spent.reduce((a, b) => a + b, 0) : Math.max(0, ...p.spent);
  const left = waits * each + (queue.current ? Math.max(0, each - spent) : 0);
  const rates = (m: Mode) => done.flatMap((e) => e.got!.rates[m] ?? []);
  const whole = (e: Entry) =>
    e.got && MODES.every((m) => e.got!.rates[m] != null)
      ? mean(MODES.map((m) => e.got!.rates[m]!))
      : null;
  return (
    <section className="glass panel queue" aria-label="Hàng đợi">
      <div className="title">
        <div className="tools wrap">
          <h2>
            <ListOrdered />
            Hàng đợi
          </h2>
          <span className="chip" role="status">
            {queue.current
              ? `Tệp ${over + 1}/${list.length}`
              : `Xong ${done.length}/${list.length} tệp`}
          </span>
          {on && left > 0 && (
            <span className="note">Còn khoảng {clock(left)}</span>
          )}
        </div>
        <div className="tools">
          {!on && waits > 0 && (
            <button className="btn" disabled={busy} onClick={queue.resume}>
              <Play />
              Chạy tiếp {waits} tệp
            </button>
          )}
          {!busy && (
            <button
              className="icon"
              aria-label="Đóng hàng đợi"
              title="Đóng hàng đợi. Kết quả vẫn còn ở mục Lịch sử."
              onClick={queue.clear}
            >
              <X />
            </button>
          )}
        </div>
      </div>
      <div className="tablebox">
        <table>
          <thead>
            <tr>
              <th>Tệp</th>
              {cols.map((m) => (
                <th key={m}>{modes[m][0]}</th>
              ))}
              {three && <th>Trung bình</th>}
              <th>Thời gian</th>
              <th>Trạng thái</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((e) => (
              <tr key={e.key} data-state={e.state}>
                <td>
                  {e.got ? (
                    <button
                      className="link"
                      disabled={busy}
                      title={
                        busy
                          ? "Mở được khi hàng đợi dừng hoặc chạy xong"
                          : "Mở kết quả của tệp này"
                      }
                      onClick={() => p.open(e)}
                    >
                      {e.name}
                      <Maximize2 />
                    </button>
                  ) : (
                    e.name
                  )}
                  {e.fault && <small>{e.fault}</small>}
                </td>
                {cols.map((m) => (
                  <td
                    key={m}
                    className={three && e.got?.best === m ? "best" : undefined}
                  >
                    {share(e.got?.rates[m])}
                  </td>
                ))}
                {three && <td>{share(whole(e))}</td>}
                <td>{e.got ? clock(e.got.seconds) : "—"}</td>
                <td>{states[e.state]}</td>
                <td>
                  <div className="tools">
                    {e.state === "done" && (
                      <button
                        className="icon"
                        aria-label={"Tải kết quả " + bare(e.name)}
                        title="Tải tệp JSON kết quả"
                        onClick={() => p.save(e)}
                      >
                        <Download />
                      </button>
                    )}
                    {(e.state === "stopped" ||
                      (e.state === "failed" && e.jobs.length > 0)) && (
                      <button
                        className="icon"
                        aria-label={"Tính lại " + bare(e.name)}
                        title="Tính lại tệp này"
                        onClick={() => queue.again(e.key)}
                      >
                        <RotateCcw />
                      </button>
                    )}
                    {(e.state === "wait" || e.state === "failed") && (
                      <button
                        className="icon"
                        aria-label={"Bỏ " + bare(e.name)}
                        title="Bỏ khỏi hàng đợi"
                        onClick={() => queue.remove(e.key)}
                      >
                        <X />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
          {done.length > 1 && (
            <tfoot>
              <tr>
                <th>Trung bình {done.length} tệp</th>
                {cols.map((m) => (
                  <td key={m}>{share(mean(rates(m)))}</td>
                ))}
                {three && (
                  <td>{share(mean(done.flatMap((e) => whole(e) ?? [])))}</td>
                )}
                <td colSpan={3} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </section>
  );
}

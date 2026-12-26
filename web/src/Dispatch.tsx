import { useEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import {
  Bandage,
  Copy,
  ExternalLink,
  ListRestart,
  QrCode,
  X,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import {
  api,
  errorText,
  fmt,
  type Head,
  type Mode,
  type Result,
  type Settings,
  type Source,
} from "./domain";
import { openFlaws, type Flaw, type Recut } from "./useFlaws";

type Status = {
  version: number;
  completed: number[];
  spreads: { id: number; marker_id: number; layers: number }[];
  issue: string;
  issueAt: number | null;
  expires: number;
  /** Width the table measured, when the cloth is narrower than the order. */
  cloth: { width: number; at: number } | null;
  flaws: Flaw[];
  recuts: Recut[];
};
/** What the table reads next to the plan: the three modes, and the time it took. */
export type Told = {
  modes: { mode: Mode; efficiency: number; fabric: number }[];
  minutes: number;
};
/** The code of the ticket and the plan it was made from. */
export type Pass = {
  token: string;
  sent: string;
  /** The file, and the layouts of the run this ticket was made from. */
  name?: string;
  from?: string;
};
/** A checked plan becomes a ticket. Its code opens this plan only. */
export const issue = (
  source: Source,
  settings: Settings,
  result: Result,
  head: Head,
  told: Told,
) =>
  api<Status & { token: string }>("tickets", {
    ...{ name: source.name, data: source.data, settings, result, head },
    ...told,
    spare: source.spare ?? [],
  });
const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
export function Dispatch({
  source,
  settings,
  result,
  inspect,
  notify,
  ready,
  pass,
  setPass,
  top,
  own,
  refit,
  head,
  told,
  adjust,
  recut,
}: {
  source: Source;
  settings: Settings;
  result: Result;
  inspect: (i: number) => void;
  notify: (s: string) => void;
  /** The plan has no errors and may go to the table. */
  ready: boolean;
  /** Kept outside, so that leaving this page does not lose the ticket. */
  pass: Pass | null;
  setPass: (p: Pass | null) => void;
  top: number;
  own: number;
  refit: (width: number) => void;
  /** Where the knife waits, for the routes on the ticket. */
  head: Head;
  told: Told;
  /** Opens the page that changes the ticket. */
  adjust: () => void;
  /** Opens the page with the pieces to cut again. */
  recut: () => void;
}) {
  const { token, sent } = pass ?? { token: "", sent: "" };
  const [status, setStatus] = useState<Status>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const current = JSON.stringify(result);
  const link = location.origin + "/mobile/#ticket=" + token;
  useEffect(() => {
    if (!show) return;
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, [show]);
  useEffect(() => {
    if (!token) return;
    let closed = false,
      timer: number;
    const poll = async () => {
      try {
        const r = await fetch("/api/ticket", {
          headers: { Authorization: "Bearer " + token },
          signal: AbortSignal.timeout(18000),
        });
        if (closed) return;
        if (r.status === 410) {
          setPass(null);
          setStatus(undefined);
          setMessage("Phiếu đã hết hạn hoặc bị thu hồi.");
          return;
        }
        if (!r.ok) throw Error();
        const data: Status = await r.json();
        if (!closed) {
          setStatus(data);
          setMessage("");
        }
      } catch {
        if (!closed) setMessage("Đang kết nối lại với xưởng…");
      }
      if (!closed)
        timer = window.setTimeout(
          poll,
          document.hidden ? 15000 : show ? 2500 : 5000,
        );
    };
    void poll();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [token, show, setPass]);
  // The table measured a narrower cloth, or the cloth is back to its full width.
  const width = status ? (status.cloth?.width ?? source.data.W) : null;
  const wanted = width === null ? top : own + source.data.W - width;
  const narrow = !!status?.cloth && Math.abs(wanted - top) > 0.01;
  const measured = status?.cloth?.at;
  useEffect(() => {
    if (measured) notify("Xưởng vừa gửi khổ vải đo được. Mở phiếu để xem.");
  }, [measured, notify]);
  const spoilt = status ? openFlaws(status.flaws, status.recuts).length : 0;
  async function create() {
    setBusy(true);
    setMessage("");
    try {
      const data = await issue(source, settings, result, head, told);
      setStatus(data);
      setPass({ token: data.token, sent: current });
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function revoke() {
    if (!confirm("Thu hồi phiếu và ngừng nhận cập nhật từ mã này?")) return;
    setBusy(true);
    try {
      const r = await fetch("/api/ticket", {
        method: "DELETE",
        headers: { Authorization: "Bearer " + token },
      });
      if (!r.ok && r.status !== 410) throw Error("Chưa thu hồi được phiếu.");
      setPass(null);
      setStatus(undefined);
      setShow(false);
      notify("Đã thu hồi phiếu cắt.");
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        className="link dispatch-button"
        disabled={!token && !ready}
        onClick={() => {
          setMessage("");
          setShow(true);
        }}
      >
        <QrCode />
        {token ? "Theo dõi phiếu" : "Giao việc"}
      </button>
      {show &&
        createPortal(
          <dialog
            className="dispatch"
            ref={ref}
            aria-label="Phiếu cắt"
            onCancel={(e) => {
              e.preventDefault();
              if (!busy) setShow(false);
            }}
          >
            <div className="title">
              <h2>Phiếu cắt</h2>
              <button
                className="icon"
                disabled={busy}
                aria-label="Đóng phiếu"
                onClick={() => setShow(false)}
              >
                <X />
              </button>
            </div>
            {token ? (
              <>
                <div className="qr">
                  <QRCodeSVG value={link} size={196} level="M" marginSize={4} />
                </div>
                {status && (
                  <div role="status">
                    <div className="title">
                      <b>Đã cắt</b>
                      <strong>
                        {status.completed.length} / {status.spreads.length} bàn
                        trải
                      </strong>
                    </div>
                    <progress
                      value={status.completed.length}
                      max={status.spreads.length}
                    />
                    {status.issue && (
                      <>
                        <p className="hint alert">{status.issue}</p>
                        {status.issueAt != null && (
                          <button
                            className="link"
                            onClick={() => {
                              setShow(false);
                              inspect(status.issueAt!);
                            }}
                          >
                            Xem mảnh báo lỗi
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
                {spoilt > 0 && (
                  <button
                    className="link"
                    onClick={() => {
                      setShow(false);
                      recut();
                    }}
                  >
                    <Bandage />
                    {fmt(spoilt)} mảnh bị lỗi vải, cần cắt bù
                  </button>
                )}
                {status?.cloth && (
                  <>
                    <p className="hint">
                      Xưởng đo khổ vải còn {fmt(status.cloth.width)} mm, hẹp hơn
                      đơn {fmt(source.data.W - status.cloth.width)} mm.
                    </p>
                    {narrow && (
                      <button
                        className="btn primary"
                        disabled={!ready}
                        onClick={() => {
                          setShow(false);
                          refit(status.cloth!.width);
                        }}
                      >
                        Giác lại trên khổ {fmt(status.cloth.width)} mm
                      </button>
                    )}
                  </>
                )}
                {status && status.version > 1 ? (
                  <p className="hint">
                    Phiếu đang ở bản {status.version} sau khi điều chỉnh đơn.
                  </p>
                ) : (
                  // A ticket from before the page was opened again is not compared.
                  sent &&
                  sent !== current && (
                    <p className="hint">
                      Kế hoạch đã đổi sau khi giao. Thu hồi phiếu rồi tạo mã
                      mới.
                    </p>
                  )
                )}
                <button
                  className="link"
                  onClick={() => {
                    setShow(false);
                    adjust();
                  }}
                >
                  <ListRestart />
                  Đơn đổi? Điều chỉnh kế hoạch
                </button>
                <p className="note">
                  Mã dùng trong 24 giờ.
                  {local &&
                    " Điện thoại chỉ quét được khi web mở bằng địa chỉ Wi-Fi hoặc HTTPS."}
                </p>
                <div className="actions">
                  <button
                    className="btn"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(link);
                        setMessage("Đã sao chép liên kết.");
                      } catch {
                        setMessage(link);
                      }
                    }}
                  >
                    <Copy />
                    Sao chép
                  </button>
                  <a
                    className="btn primary"
                    href={link}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    Mở phiếu
                    <ExternalLink />
                  </a>
                </div>
                <button
                  className="link revoke"
                  disabled={busy}
                  onClick={revoke}
                >
                  Thu hồi phiếu
                </button>
              </>
            ) : (
              <>
                <p className="note">
                  Tổ cắt quét mã để xem sơ đồ và báo tiến độ. Mã dùng trong 24
                  giờ.
                </p>
                <button
                  className="btn primary"
                  disabled={busy || !ready}
                  onClick={create}
                >
                  {busy ? "Đang kiểm tra…" : "Tạo mã QR"}
                </button>
              </>
            )}
            {message && (
              <p className="note" role="status">
                {message}
              </p>
            )}
          </dialog>,
          document.body,
        )}
    </>
  );
}

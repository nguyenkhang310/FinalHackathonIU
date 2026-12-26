import { useEffect, useState } from "react";
import { Copy, ExternalLink, QrCode } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import {
  api,
  errorText,
  fmt,
  type Result,
  type Settings,
  type Source,
} from "./domain";
import { Modal } from "./Setup";

type Status = {
  completed: number[];
  spreads: { id: number; marker_id: number; layers: number }[];
  issue: string;
  issueAt: number | null;
  expires: number;
};
const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);

/** Hand the plan to the cutting table with a QR code, and follow the work. */
export function Dispatch({
  source,
  settings,
  result,
  inspect,
  notify,
}: {
  source: Source;
  settings: Settings;
  result: Result;
  inspect: (at: number) => void;
  notify: (s: string) => void;
}) {
  const [token, setToken] = useState(""),
    [status, setStatus] = useState<Status>(),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [show, setShow] = useState(false),
    [sent, setSent] = useState("");
  const current = JSON.stringify(result);
  const link = location.origin + "/mobile/#ticket=" + token;
  useEffect(() => {
    if (!token || !show) return;
    let closed = false,
      timer = 0;
    const poll = async () => {
      try {
        const r = await fetch("/api/ticket", {
          headers: { Authorization: "Bearer " + token },
          signal: AbortSignal.timeout(18000),
        });
        if (closed) return;
        if (r.status === 410) {
          setToken("");
          setStatus(undefined);
          setMessage("Phiếu đã hết hạn hoặc bị thu hồi.");
          return;
        }
        if (!r.ok) throw Error();
        setStatus((await r.json()) as Status);
        setMessage("");
      } catch {
        if (!closed) setMessage("Đang kết nối lại…");
      }
      if (!closed)
        timer = window.setTimeout(poll, document.hidden ? 15000 : 2500);
    };
    void poll();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [token, show]);
  async function create() {
    setBusy(true);
    setMessage("");
    try {
      const made = await api<Status & { token: string }>("tickets", {
        name: source.name,
        data: source.data,
        settings,
        result,
      });
      setStatus(made);
      setSent(current);
      setToken(made.token);
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function revoke() {
    setBusy(true);
    try {
      const r = await fetch("/api/ticket", {
        method: "DELETE",
        headers: { Authorization: "Bearer " + token },
      });
      if (!r.ok && r.status !== 410) throw Error("Chưa thu hồi được phiếu.");
      setToken("");
      setStatus(undefined);
      setShow(false);
      notify("Đã thu hồi phiếu cắt.");
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const layers = (all: Status["spreads"]) =>
    all.reduce((sum, s) => sum + s.layers, 0);
  return (
    <>
      <button className="btn" onClick={() => setShow(true)}>
        <QrCode />
        {token ? "Theo dõi cắt" : "Giao xuống xưởng"}
      </button>
      {show && (
        <Modal
          title={
            <>
              <QrCode />
              Phiếu cắt
            </>
          }
          close={() => setShow(false)}
        >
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
                    value={layers(
                      status.spreads.filter((s) =>
                        status.completed.includes(s.id),
                      ),
                    )}
                    max={layers(status.spreads)}
                  />
                  <p className="note">
                    Hết hạn sau{" "}
                    {fmt((status.expires - Date.now() / 1000) / 3600)} giờ
                  </p>
                  {status.issue && (
                    <>
                      <p className="hint alert">{status.issue}</p>
                      {status.issueAt !== null && (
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
              {sent !== current && (
                <p className="hint">
                  Kế hoạch đã đổi sau khi giao. Thu hồi phiếu rồi tạo mã mới để
                  xưởng nhận bản mới.
                </p>
              )}
              <p className="note">
                Ai có mã cũng xem và cập nhật được phiếu trong 24 giờ.
                {local &&
                  " Máy này đang mở bằng địa chỉ nội bộ. Để quét từ điện thoại, mở web bằng địa chỉ Wi-Fi hoặc đường dẫn công khai."}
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
              <button className="link revoke" disabled={busy} onClick={revoke}>
                Thu hồi phiếu
              </button>
            </>
          ) : (
            <>
              <p className="note">
                Tổ cắt quét mã để xem sơ đồ, đánh dấu bàn trải đã cắt và báo
                lỗi. Phiếu dùng được trong 24 giờ.
              </p>
              <button className="btn primary" disabled={busy} onClick={create}>
                {busy ? "Đang kiểm tra…" : "Tạo mã QR"}
              </button>
            </>
          )}
          {message && (
            <p className="note" role="status">
              {message}
            </p>
          )}
        </Modal>
      )}
    </>
  );
}

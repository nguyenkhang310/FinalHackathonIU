/** Giữ nhịp hình: máy nào vẽ không kịp thì hạ dần độ phân giải của các lớp 3D, chữ và bố cục không đổi. */
import gsap from "gsap";

const listen = new Set<() => void>();
let times: number[] = [], before = 0, rest = 90;
export const pace = {
  /** Hệ số độ phân giải, 1 là đủ nét. */
  k: 1,
  on(f: () => void) { listen.add(f); return () => { listen.delete(f); }; },
  /** Bỏ qua các khung hình sắp tới, dùng khi vừa đổi trang hoặc đổi cỡ. */
  hold(frames = 60) { rest = Math.max(rest, frames); times = []; },
};
const tick = () => {
  const now = performance.now(), dt = now - before; before = now;
  if (dt > 250 || document.hidden) return pace.hold();
  if (rest > 0) { rest--; return; }
  times.push(dt); if (times.length < 50) return;
  const middle = times.sort((a, b) => a - b)[Math.floor(times.length * 0.6)]; times = [];
  if (middle > 21 && pace.k > 0.6) { pace.k = Math.max(0.6, pace.k * 0.82); pace.hold(40); for (const f of listen) f(); }
};
gsap.ticker.add(tick);

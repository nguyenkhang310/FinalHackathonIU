/** Kỹ thuật 1. Bước đầu: mảnh B trượt quanh mảnh A, tâm của B vẽ ra vùng cấm. Hai bước sau: chuyển động thật của 32 mảnh lớn, ghi lại từ bộ giải. */
import gsap from "gsap";
import trace from "../data/tach.json";
import zone from "../data/vungcam.json";
import { SIZE, denim } from "../cloth.ts";
import { enterSide, runSteps, side, steps } from "../kit.ts";
import { arrive } from "../motion.ts";
import { $, clamp, el, mix, still, vn } from "../ui.ts";
import type { Build } from "../view.ts";

type Frame = [number, number, number, number[][]];
const T = trace as unknown as { W: number; types: { size: string; v: number[][] }[]; items: number[]; frames: Frame[] };
const WIDE = 1070, TALL = 800, K = 0.282, X0 = 24, Y0 = 34, most = Math.max(...T.frames.map((f) => f[1]));
/** Khung đầu tiên của lần rút ngắn thứ hai: bước 2 dừng trước đó, bước 3 bắt đầu từ đó. */
const TURN = T.frames.findIndex((f) => f[0] < T.frames[0][0] - 1), LAST = T.frames.length - 1;
const GAIN: [string, number][] = [["Đặt từng mảnh", 82.43], ["Ép liên tục", 84.31], ["Thân thành cột", 85.16], ["Mảnh lớn trước", 85.86]];
const ring = zone.nfp as number[][], loop = ring.concat([ring[0]]), far = loop.slice(1).map((p, i) => Math.hypot(p[0] - loop[i][0], p[1] - loop[i][1])), round = far.reduce((a, b) => a + b, 0);
const along = (t: number) => { let d = t * round, i = 0; while (i < far.length - 1 && d > far[i]) d -= far[i++]; const k = far[i] ? d / far[i] : 0; return [mix(loop[i][0], loop[i + 1][0], k), mix(loop[i][1], loop[i + 1][1], k)]; };

export const apart: Build = (s) => {
  const node = el(`<section>${side(s, steps(s.steps!, "Ba ý của kỹ thuật 1"))}<canvas class="ap" aria-hidden="true"></canvas>
    <div class="ap-read" role="img" aria-label="Các mảnh lớn chồng lên nhau rồi tách ra trong lúc tấm vải ngắn dần"><p><span>Chiều dài</span><b class="len"></b></p><p><span>Tổng độ chồng</span><b class="sum"></b></p><p><span>Hệ số phạt lớn nhất</span><b class="max"></b></p></div>
    <ol class="ap-gain">${GAIN.map(([n, v]) => `<li><b>${vn(v, 2)}%</b><span>${n}</span></li>`).join("")}</ol></section>`);
  const canvas = $<HTMLCanvasElement>(node, "canvas"), g = canvas.getContext("2d")!, read = $(node, ".ap-read"), len = $(node, ".len"), sum = $(node, ".sum"), max = $(node, ".max");
  const cloth = denim(); let fabric: CanvasPattern, step = -1, on = false, clock = 0, scale = 1;
  const path = (v: number[][], x: number, y: number, half: number, k: number) => { const q = half ? -1 : 1; g.beginPath(); v.forEach(([a, b], i) => { const px = x + a * q * k, py = y - b * q * k; i ? g.lineTo(px, py) : g.moveTo(px, py); }); g.closePath(); };
  const piece = (v: number[][], x: number, y: number, half: number, k: number, fill: string, deep = 0) => {
    path(v, x, y, half, k); g.fillStyle = fill; g.fill(); if (deep > 0.05) { g.fillStyle = `rgba(232,64,16,${clamp(0.35 + deep / 45, 0, 0.92)})`; g.fill(); }
    g.lineWidth = 1.5; g.strokeStyle = "rgba(10,20,45,.6)"; g.stroke(); path(v, x, y, half, k * 0.93); g.setLineDash([7, 5]); g.lineWidth = 1.4; g.strokeStyle = deep > 0.05 ? "rgba(255,255,255,.75)" : "rgba(255,255,255,.65)"; g.stroke(); g.setLineDash([]);
  };
  const begin = () => { const w = Math.round(WIDE * scale), h = Math.round(TALL * scale); if (canvas.width !== w) { canvas.width = w; canvas.height = h; fabric = g.createPattern(cloth, "repeat")!; } g.setTransform(scale, 0, 0, scale, 0, 0); g.clearRect(0, 0, WIDE, TALL); };
  const drawZone = (t: number) => {
    begin(); const k = 0.68, cx = 535, cy = 385, [bx, by] = along(t % 1), lap = clamp(t); path(ring, cx, cy, 0, k); g.fillStyle = `rgba(239,125,18,${0.14 * lap})`; g.fill();
    piece(zone.a, cx, cy, 0, k, SIZE.M); g.globalAlpha = 0.94; piece(zone.b, cx + bx * k, cy - by * k, 0, k, SIZE.S); g.globalAlpha = 1;
    g.lineWidth = 5; g.lineCap = "round"; g.strokeStyle = "#ef7d12"; g.setLineDash([14, 11]); g.beginPath(); for (let i = 0; i <= 240 * lap; i++) { const [x, y] = along(i / 240); i ? g.lineTo(cx + x * k, cy - y * k) : g.moveTo(cx + x * k, cy - y * k); } g.stroke(); g.setLineDash([]);
    g.beginPath(); g.arc(cx + bx * k, cy - by * k, 10, 0, 7); g.fillStyle = "#0d1a33"; g.fill(); g.lineWidth = 3; g.strokeStyle = "#fff"; g.stroke();
    g.font = 'italic 800 44px "Archivo Variable"'; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#0d1a33"; g.fillText("A", cx, cy + 4); g.fillText("B", cx + bx * k + (bx < 0 ? -52 : 52), cy - by * k + 4);
  };
  const drawTrace = (at: number) => {
    begin(); const i = Math.floor(at), a = T.frames[i], b = T.frames[Math.min(LAST, i + 1)], u = at - i, e = u * u * (3 - 2 * u), long = mix(a[0], b[0], e), w = long * K, h = T.W * K, full = T.frames[0][0] * K;
    g.save(); g.shadowColor = "rgba(8,16,40,.35)"; g.shadowBlur = 26; g.shadowOffsetY = 14; g.fillStyle = "#27477c"; g.fillRect(X0, Y0, w, h); g.restore(); g.save(); g.translate(X0, Y0); g.fillStyle = fabric; g.fillRect(0, 0, w, h); g.restore();
    g.strokeStyle = "rgba(13,26,51,.35)"; g.setLineDash([6, 8]); g.lineWidth = 2; g.strokeRect(X0, Y0, full, h); g.setLineDash([]); g.strokeStyle = "#ffb52e"; g.lineWidth = 4; g.beginPath(); g.moveTo(X0 + w, Y0 - 14); g.lineTo(X0 + w, Y0 + h + 14); g.stroke();
    a[3].forEach((p, q) => { const n = b[3][q], t = T.types[T.items[q]], hop = Math.hypot(n[0] - p[0], n[1] - p[1]) > 260; const x = hop ? (e < 0.5 ? p[0] : n[0]) : mix(p[0], n[0], e), y = hop ? (e < 0.5 ? p[1] : n[1]) : mix(p[1], n[1], e); piece(t.v, X0 + x * K, Y0 + h - y * K, e < 0.5 ? p[2] : n[2], K, SIZE[t.size], mix(p[3], n[3], e)); });
    // Đường tổng độ chồng theo từng vòng tách.
    const top = 520, high = 120, gx = (k: number) => X0 + (k / LAST) * full; g.strokeStyle = "rgba(13,26,51,.16)"; g.lineWidth = 2; g.beginPath(); g.moveTo(X0, top + high); g.lineTo(X0 + full, top + high); g.stroke();
    g.beginPath(); g.moveTo(X0, top + high); for (let k = 0; k <= i; k++) g.lineTo(gx(k), top + high - (T.frames[k][1] / most) * high); g.lineTo(gx(at), top + high - (mix(a[1], b[1], u) / most) * high); g.lineTo(gx(at), top + high); g.closePath(); g.fillStyle = "rgba(232,64,16,.2)"; g.fill(); g.strokeStyle = "#e84010"; g.lineWidth = 3; g.stroke();
    len.textContent = `${Math.round(long).toLocaleString("vi-VN")} mm`; sum.textContent = `${Math.round(mix(a[1], b[1], u)).toLocaleString("vi-VN")} mm`; max.textContent = `×${vn(mix(a[2] || 1, b[2] || 1, u), 2)}`;
  };
  const tick = () => {
    if (!on || step < 0) return; clock += Math.min(0.08, gsap.ticker.deltaRatio(60) / 60);
    if (step === 0) drawZone(clock / 5.6); else { const [a, b, time] = step === 1 ? [0, TURN - 1, 6.1] : [TURN - 1, LAST, 6.4]; drawTrace(mix(a, b, clamp(clock / time))); }
  };
  const run = runSteps(node, (i) => { step = i; clock = 0; read.classList.toggle("off", i === 0); }, 7);
  return {
    el: node,
    enter(tl, { done }) {
      enterSide(tl, node); arrive(tl, canvas, 0.1, { x: 70 }); arrive(tl, node.querySelectorAll(".ap-read, .ap-gain li"), 0.35, { y: 24 }); on = true; scale = clamp(canvas.getBoundingClientRect().width / WIDE * devicePixelRatio, 0.75, 2) || 1;
      if (still()) { run.set(2, 1); step = 2; drawTrace(LAST); return; }
      gsap.ticker.add(tick); step = 0; clock = 0; drawZone(0); run.end = done; run.begin(tl, 0, 0.5);
    },
    leave() { on = false; run.stop(); gsap.ticker.remove(tick); step = -1; }, key: (k) => run.key(k),
  };
};

/** Kỹ thuật 2: 125 tỷ lệ cỡ đã giác thử, quy hoạch nguyên chọn bốn tỷ lệ phủ đúng đơn hàng, rồi ghép đuôi. */
import gsap from "gsap";
import data from "../data/tyle.json";
import cloth from "../data/vai.json";
import { SIZE, SIZE_INK, outline } from "../cloth.ts";
import { enterSide, runSteps, side, steps } from "../kit.ts";
import { arrive } from "../motion.ts";
import { $, $$, el, still, vn } from "../ui.ts";
import type { Build } from "../view.ts";

const SIZES = ["S", "M", "L", "XL"], TONE = ["#ef7d12", "#2b5fa8", "#c03a2b", "#0f8a78"];
const rows = data.rows as [number[], number][], use = data.use as [number[], number][], order = data.order as number[];
const same = (a: number[], b: number[]) => a.every((v, i) => v === b[i]), sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
const W = 1050, H = 372, gx = (kits: number, i: number) => 120 + (kits - 1) * 200 + (((i * 61) % 100) / 100 - 0.5) * 142, gy = (v: number) => 330 - ((v - 63) / 29) * 300;
const chips = (r: number[]) => r.map((n, i) => (n ? `<i style="background:${SIZE[SIZES[i]]};color:${SIZE_INK[SIZES[i]]}">${SIZES[i]}×${n}</i>` : "")).join("");

type Raw = { W: number; types: { size: string; v: number[][] }[]; frames: { len: number; p: number[][] }[] };
/** Sơ đồ thật, dùng làm hai tấm vải ghép đuôi. */
const marker = (flip = false) => { const c = cloth as unknown as Raw, f = c.frames.at(-1)!, k = 0.107; return { w: f.len * k, h: c.W * k, svg: f.p.map(([t, half, x, y]) => { const q = (half ? -1 : 1) * (flip ? -1 : 1), px = flip ? f.len - x : x, py = flip ? c.W - y : y; return `<path fill="${SIZE[c.types[t].size]}" d="${outline(c.types[t].v.map(([a, b]) => [px + q * a, py + q * b]), k, 0, c.W * k)}"/>`; }).join("") }; };

export const plan: Build = (s) => {
  const a = marker(), b = marker(true);
  const node = el(`<section>${side(s, steps(s.steps!, "Ba bước chia đơn hàng"))}
    <svg class="pl-dots" viewBox="0 0 ${W} ${H}" role="img" aria-label="125 tỷ lệ cỡ của tệp 44720, hiệu suất từ 64 đến 91 phần trăm">
      ${[65, 70, 75, 80, 85, 90].map((v) => `<line x1="62" x2="${W}" y1="${gy(v)}" y2="${gy(v)}"/><text x="50" y="${gy(v) + 7}" class="tick">${v}%</text>`).join("")}
      ${[1, 2, 3, 4, 5].map((k) => `<text x="${120 + (k - 1) * 200}" y="${H - 4}" class="kit">${k} bộ</text>`).join("")}
      ${rows.map(([r, v], i) => { const c = use.findIndex(([u]) => same(u, r)); return `<circle cx="${gx(sum(r), i).toFixed(1)}" cy="${gy(v).toFixed(1)}" r="7" class="dot${c >= 0 ? " pick" : ""}"${c >= 0 ? ` style="--t:${TONE[c]}" data-c="${c}"` : ""}/>`; }).join("")}
    </svg>
    <div class="pl-list">${use.map(([r, n], i) => `<p style="--t:${TONE[i]}"><b>${String.fromCharCode(65 + i)}</b><span>${chips(r)}</span><strong>${n} lớp</strong></p>`).join("")}</div>
    <div class="pl-order">${SIZES.map((z, i) => `<div><span style="background:${SIZE[z]};color:${SIZE_INK[z]}">${z}</span><div class="lane" style="width:${(order[i] / 160) * 380}px">${use.map(([r, n], c) => (r[i] ? `<i data-c="${c}" style="left:${(sum(use.slice(0, c).map(([q, m]) => q[i] * m)) / order[i]) * 100}%;width:${((r[i] * n) / order[i]) * 100}%;background:${TONE[c]}"></i>` : "")).join("")}</div><b>${order[i]}</b></div>`).join("")}</div>
    <div class="pl-join"><svg viewBox="0 0 ${W} 230" aria-hidden="true"><rect class="base" x="0" y="26" width="${W}" height="${a.h}"/><g class="one">${`<rect class="under" x="0" y="0" width="${a.w}" height="${a.h}"/>`}${a.svg}</g><g class="two"><rect class="under" x="0" y="0" width="${b.w}" height="${b.h}"/>${b.svg}</g><path class="seam" d="M0 8V${a.h + 44}"/></svg>
      <p><b>88,08%</b><i></i><b class="hot">88,28%</b><span>Ghép đuôi trên chín ô đo thử, cả chín ô đều tăng</span></p></div>
    <p class="pl-cap">Tệp 44720, tự do. Cả đơn đạt ${vn(data.eff, 2)}% với bốn sơ đồ, tổng đúng 160, 160, 125, 85.</p></section>`);
  const svg = $(node, ".pl-dots"), dots = $$<SVGCircleElement>(node, ".dot"), picks = $$(node, ".dot.pick"), cards = $$(node, ".pl-list p"), bars = $$(node, ".lane i"), join = $(node, ".pl-join"), lower = $$(node, ".pl-list, .pl-order"), one = $(node, ".one"), two = $(node, ".two"), seam = $(node, ".seam"), cap = $(node, ".pl-cap");
  let tl: gsap.core.Timeline | null = null;
  const settle = (i: number) => {
    gsap.set(dots, { opacity: i ? 0.22 : 1, scale: 1, transformOrigin: "50% 50%" }); gsap.set(picks, { opacity: 1, scale: i ? 1.9 : 1 }); gsap.set(svg, { opacity: i === 2 ? 0 : 1 }); gsap.set(join, { opacity: i === 2 ? 1 : 0 }); gsap.set(cards, { opacity: i ? 1 : 0, x: 0 }); gsap.set(bars, { scaleX: i ? 1 : 0, transformOrigin: "0 50%" }); gsap.set(lower, { opacity: i === 1 ? 1 : 0 }); gsap.set(cap, { opacity: i === 1 ? 1 : 0 });
    const mid = (W - a.w - b.w) / 2; gsap.set(one, { x: mid, y: 26 }); gsap.set(two, { x: mid + a.w - 4, y: 26 }); gsap.set(seam, { x: mid + a.w - 2, opacity: 1 });
  };
  const show = (i: number) => {
    tl?.kill(); svg.classList.toggle("picked", i > 0); if (still()) return settle(i); settle(i); tl = gsap.timeline();
    if (i === 0) { gsap.set(lower, { opacity: 0 }); tl.fromTo(dots, { opacity: 0, scale: 0 }, { opacity: 1, scale: 1, duration: 0.5, ease: "back.out(2)", stagger: { each: 0.022, from: "random" } }, 0); }
    if (i === 1) { tl.fromTo(picks, { scale: 1 }, { scale: 1.9, duration: 0.7, ease: "back.out(2.4)", stagger: 0.55 }, 0.3); use.forEach((_, c) => { tl!.fromTo(cards[c], { opacity: 0, x: 60 }, { opacity: 1, x: 0, duration: 0.7, ease: "expo.out" }, 0.5 + c * 0.95).fromTo(bars.filter((x) => x.dataset.c === String(c)), { scaleX: 0 }, { scaleX: 1, duration: 0.8, ease: "power2.inOut" }, 0.8 + c * 0.95); }); tl.fromTo(cap, { opacity: 0 }, { opacity: 1, duration: 0.5 }, 4.6); }
    if (i === 2) { const mid = (W - a.w - b.w) / 2; tl.fromTo(join, { opacity: 0 }, { opacity: 1, duration: 0.4 }, 0).fromTo(one, { x: mid - 46 }, { x: mid, duration: 1.6, ease: "power3.inOut" }, 0.8).fromTo(two, { x: mid + a.w + 50 }, { x: mid + a.w - 4, duration: 1.6, ease: "power3.inOut" }, 0.8).fromTo(seam, { opacity: 0 }, { opacity: 1, duration: 0.3 }, 2.3).fromTo($$(join, "p > *"), { opacity: 0, x: -20 }, { opacity: 1, x: 0, duration: 0.7, ease: "expo.out", stagger: 0.18 }, 2.5); }
  };
  const run = runSteps(node, show, 7);
  return {
    el: node,
    enter(t, { done }) { enterSide(t, node); arrive(t, svg, 0.1, { y: 30 }); if (still()) return run.set(1, 1); gsap.set([...cards, ...lower, join, cap], { opacity: 0 }); gsap.set(dots, { opacity: 0 }); run.end = done; run.begin(t, 0, 0.5); },
    leave() { tl?.kill(); run.stop(); }, key: (k) => run.key(k),
  };
};

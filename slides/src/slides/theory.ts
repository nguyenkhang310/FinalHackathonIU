/** Cơ sở lý thuyết: sơ đồ khối 3D tự chạy bên trái, tấm vải 3D bên phải làm đúng việc của khối đang sáng. */
import { enterSide } from "../kit.ts";
import { arrive, lines } from "../motion.ts";
import { pace } from "../pace.ts";
import { FRAMES, createCloth, type State } from "../theory/cloth3d.ts";
import { createFlow, type Beat } from "../theory/flow3d.ts";
import { NODES, TOUR } from "../theory/nodes.ts";
import { $, clamp, el, esc, icon, still, vn } from "../ui.ts";
import type { Build } from "../view.ts";

const last = FRAMES.length - 1, byId = new Map(NODES.map((n) => [n.id, n]));
/** Bản sơ đồ nào đang nằm trên vải trước và sau mỗi khối của lộ trình. */
const KEYS = { open: [0, 1, 2], big: [2, 3], second: [3, last] };
/** Tấm vải làm gì khi khối thứ i của lộ trình chạy tới t. */
function act({ id, index, t }: Beat): Partial<State> & { eff?: number } {
  const again = index >= 9, k = again ? KEYS.second : [3, 3], hold = { from: again && index > 11 ? last : 3, to: again && index > 11 ? last : 3 };
  switch (id) {
    case "data": case "ratio": return { fill: 0 };
    case "open": { if (t < 0.5) return { from: 0, to: 0, fill: t / 0.5, eff: t > 0.45 ? FRAMES[0].eff : undefined }; const u = (t - 0.5) / 0.5, s = u < 0.5 ? 0 : 1; return { from: KEYS.open[s], to: KEYS.open[s + 1], go: clamp((u * 2 - s) * 1.25), eff: FRAMES[KEYS.open[s + (u * 2 - s > 0.8 ? 1 : 0)]].eff }; }
    case "big": return { from: 2, to: 3, bare: clamp(t / 0.4), go: clamp((t - 0.4) / 0.5) };
    case "small": return { from: 3, to: 3, bare: 1 - clamp(t / 0.85) };
    case "valid": return { ...hold, scan: t, eff: undefined };
    case "keep": return { ...hold, flash: Math.sin(Math.PI * clamp(t * 1.6)), eff: FRAMES[hold.to].eff };
    case "shrink": return { from: k[0], to: k[0], squeeze: clamp(t * 1.4) };
    case "lift": return { from: k[0], to: k[0], squeeze: 1, lift: t };
    case "weigh": return { from: k[0], to: k[1], go: clamp(t * 1.15), squeeze: 1 - clamp(t * 1.15) };
    case "ilp": return { ...hold, layers: clamp(t * 1.3), eff: FRAMES[hold.to].eff };
    case "tail": case "plans": return { ...hold, layers: 1, eff: FRAMES[hold.to].eff };
    case "out": return { ...hold, layers: 1, out: clamp(t * 1.6), eff: FRAMES[hold.to].eff };
    default: return { ...hold, eff: FRAMES[hold.to].eff };
  }
}

export const theory: Build = (s) => {
  const node = el(`<section><h1 class="title">${lines(s.title)}</h1>
    <div class="th-flow" data-hold></div><div class="th-cloth" data-hold></div>
    <div class="th-now"><p class="th-no"></p><h2></h2><p class="th-hint"></p></div>
    <dl class="th-num"><div><dt>Hiệu suất</dt><dd class="eff">0</dd></div><div><dt>Dài</dt><dd class="len">0</dd></div></dl>
    <p class="th-cap">Tệp Z80252, 8 bộ, 1 nhân, ghi từ một lượt chạy thật.</p>
    <button class="th-play" aria-label="Dừng sơ đồ" title="Dừng hoặc chạy (K)">${icon("pause", 26)}</button></section>`);
  const left = $(node, ".th-flow"), right = $(node, ".th-cloth"), name = $(node, "h2"), no = $(node, ".th-no"), hint = $(node, ".th-hint"), eff = $(node, ".eff"), len = $(node, ".len"), play = $<HTMLButtonElement>(node, ".th-play");
  const flow = createFlow(left), cloth = createCloth(right);
  if (!flow) left.innerHTML = `<ol class="th-plain">${NODES.map((n) => `<li${n.key ? ' class="key"' : ""}>${esc(n.name)}</li>`).join("")}</ol>`;
  let shown = -1, score = 0;
  const beat = (b: Beat) => {
    if (b.index !== shown) { shown = b.index; const n = byId.get(b.id)!; name.textContent = n.name; hint.textContent = n.hint; no.textContent = `Bước ${b.index + 1} trên ${TOUR.length}`; }
    const { eff: e, ...st } = act(b); cloth?.set(st); if (b.index < 2) score = 0; else if (e) score = e;
    eff.textContent = score ? `${vn(score, 2)}%` : "0%"; len.textContent = b.index < 2 ? "0" : `${vn((cloth?.length ?? FRAMES[last].len) / 1000, 2)} m`;
  };
  const fit = () => { const k = node.getBoundingClientRect().width / 1920 || 1; flow?.resize(left.clientWidth, left.clientHeight, k); cloth?.resize(right.clientWidth, right.clientHeight, k); };
  const sign = () => { play.innerHTML = icon(flow?.playing ? "pause" : "play", 26); play.setAttribute("aria-label", flow?.playing ? "Dừng sơ đồ" : "Chạy sơ đồ"); };
  const toggle = () => { if (flow) { flow.playing = !flow.playing; sign(); } }; play.onclick = toggle;
  let ready = false; pace.on(() => { if (node.classList.contains("on")) fit(); });
  return {
    el: node,
    async warm() { fit(); await flow?.warm(); await cloth?.warm(); },
    enter(tl, { done }) {
      enterSide(tl, node); arrive(tl, [left, right], 0.05, { y: 40 }); arrive(tl, node.querySelectorAll(".th-now, .th-num, .th-cap, .th-play"), 0.3, { y: 30 });
      if (!ready) { ready = true; addEventListener("resize", () => { if (node.classList.contains("on")) fit(); }); } fit();
      if (!flow) { cloth?.set({ from: last, to: last }); cloth?.start(); beat({ id: "keep", index: 13, t: 1 }); return void tl.call(done, [], 8); }
      flow.onBeat = beat; flow.onEnd = done; shown = -1; beat({ id: "data", index: 0, t: 0 }); flow.start(); cloth?.start();
      if (still()) { flow.playing = false; flow.jump(13); beat({ id: "keep", index: 13, t: 1 }); } sign();
    },
    leave() { flow?.stop(); cloth?.stop(); },
    held: () => !still() && !!flow && !flow.playing,
    key(k) { if (k !== "k") return false; toggle(); return true; },
  };
};

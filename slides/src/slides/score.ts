/** Ba con số: 33 miếng vải, mỗi miếng là một ô điểm. Bấm con số nào thì đúng những miếng tạo ra nó sáng lên. */
import gsap from "gsap";
import { MODES, SCORES } from "../content.ts";
import { runSteps, side } from "../kit.ts";
import { arrive, reveal } from "../motion.ts";
import { $$, clamp, el, esc, still, vn } from "../ui.ts";
import type { Build } from "../view.ts";

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
export const BIG = [mean(SCORES.flatMap((r) => r.slice(1) as number[])), mean(SCORES[9].slice(1) as number[]), mean(SCORES[10].slice(1) as number[])];
/** Vải càng đậm thì điểm càng cao. */
const shade = (v: number) => { const t = clamp((v - 78) / 17) ** 1.25, a = [214, 225, 240], b = [23, 48, 96]; return `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * t)).join(" ")})`; };

export const score: Build = (s) => {
  const node = el(`<section>${side(s, `<ol class="steps nums" aria-label="Ba con số">${s.steps!.map((x, i) => `<li><button data-step="${i}"><b>${vn(BIG[i], 2)}<sup>%</sup></b><span>${esc(x.name)}</span></button><i></i></li>`).join("")}</ol>`)}
    <div class="sc" role="table" aria-label="Điểm từng tệp và từng chế độ"><div class="sc-row head" role="row"><span role="columnheader">Tệp</span>${MODES.map((m) => `<span role="columnheader">${m}</span>`).join("")}<span role="columnheader">Trung bình</span></div>
    ${SCORES.map((r, i) => `<div class="sc-row" role="row" data-r="${i}"><span role="rowheader">${esc(r[0])}</span>${(r.slice(1) as number[]).map((v) => `<b role="cell" class="patch${v >= 86.2 ? " deep" : ""}" style="--c:${shade(v)}">${vn(v, 2)}</b>`).join("")}<em role="cell">${vn(mean(r.slice(1) as number[]), 2)}</em></div>`).join("")}</div>
    <p class="sc-cap">Đo ngày 27/12/2026 trên web Modal, 570 giây mỗi chế độ, để trống giới hạn. Mỗi miếng vải là một ô, càng đậm càng cao.</p></section>`);
  const rows = $$(node, ".sc-row[data-r]"), nums = $$(node, ".nums b"), patches = $$(node, ".patch"), seen = [false, false, false];
  const count = (i: number) => { if (seen[i] || still()) return; seen[i] = true; const p = { v: 70 }; gsap.to(p, { v: BIG[i], duration: 1.5, ease: "expo.out", onUpdate: () => { nums[i].firstChild!.textContent = vn(p.v, 2); } }); };
  const run = runSteps(node, (i) => { rows.forEach((r, k) => { r.classList.toggle("lit", i === 0 || (i === 1 ? k === 9 : k === 10)); r.classList.toggle("solo", i > 0 && (i === 1 ? k === 9 : k === 10)); }); count(i); }, 5.5);
  return {
    el: node,
    enter(tl, { done }) {
      reveal(tl, node, 0.06); arrive(tl, node.querySelectorAll(".kicker, .steps"), 0.2);
      if (still()) return run.set(0, 1);
      seen.fill(false); tl.fromTo(patches, { opacity: 0, y: -46, rotate: (i: number) => ((i * 37) % 13) - 6 }, { opacity: 1, y: 0, rotate: 0, duration: 0.6, ease: "back.out(1.5)", stagger: 0.035, clearProps: "transform,opacity" }, 0.3);
      arrive(tl, node.querySelectorAll(".sc-row > span, .sc-row > em, .sc-cap"), 0.35, { y: 12 }, 0.012);
      run.end = done; run.begin(tl, 0, 0.9);
    },
    leave: () => run.stop(), key: (k) => run.key(k),
  };
};

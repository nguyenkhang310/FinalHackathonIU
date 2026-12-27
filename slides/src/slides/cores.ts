/** Kỹ thuật 3: mỗi cuộn chỉ là một nhân CPU, sáng từ 8 lên 32 rồi 96. */
import gsap from "gsap";
import { enterSide, runSteps, side, steps } from "../kit.ts";
import { arrive } from "../motion.ts";
import { studio, type Pose } from "../studio/index.ts";
import { $, el, still, vn } from "../ui.ts";
import type { Build } from "../view.ts";

const CORES = [8, 32, 96], RATE = [88.34, 89.32, 89.5], RACK: Partial<Pose> = { x: 1345, y: 520, rx: 0.02, ry: -0.3, s: 0.98 };
export const cores: Build = (s) => {
  const node = el(`<section>${side(s, steps(s.steps!, "Ba mức máy"))}
    ${studio ? "" : `<div class="co-flat" aria-hidden="true">${"<i></i>".repeat(96)}</div>`}
    <div class="co-num"><b>0</b><span></span></div></section>`);
  const big = $(node, ".co-num b"), text = $(node, ".co-num span"), flat = [...node.querySelectorAll(".co-flat i")], p = { v: 0 };
  const show = (i: number) => {
    studio?.spools.light(CORES[i]); studio?.draw(); flat.forEach((f, k) => f.classList.toggle("on", k < CORES[i])); text.innerHTML = `trung bình 33 ô,<br>${CORES[i]} nhân mỗi chế độ`;
    gsap.to(p, { v: RATE[i], duration: still() ? 0.01 : 0.9, ease: "expo.out", overwrite: true, onUpdate: () => { big.textContent = `${vn(p.v, 2)}%`; } });
  };
  const run = runSteps(node, show, 3.4);
  return {
    el: node, uses: ["spools"],
    enter(tl, { done }) {
      enterSide(tl, node); arrive(tl, $(node, ".co-num"), 0.4, { y: 40 }); p.v = 84; studio?.spools.light(0); studio?.to("spools", RACK, 1.6, "expo.out");
      if (still()) return run.set(2, 1); run.end = done; run.begin(tl, 0, 0.6);
    },
    leave() { run.stop(); gsap.killTweensOf(p); }, key: (k) => run.key(k),
  };
};

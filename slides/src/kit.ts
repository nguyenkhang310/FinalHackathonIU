/** Mảnh dùng lại của các trang: cột chữ bên trái, thanh kéo, danh sách bước. */
import gsap from "gsap";
import type { Slide, Step } from "./content.ts";
import { arrive, lines, reveal } from "./motion.ts";
import { $$, esc, still } from "./ui.ts";

export const steps = (list: Step[], label: string) =>
  `<ol class="steps" aria-label="${esc(label)}">${list.map((s, i) => `<li><button data-step="${i}"><b>${String(i + 1).padStart(2, "0")}</b><span><strong>${esc(s.name)}</strong>${s.text ? `<small>${esc(s.text)}</small>` : ""}</span></button><i></i></li>`).join("")}</ol>`;

/** Cột trái: dòng nhỏ, tiêu đề, câu ngắn, rồi tới phần riêng của trang. */
export const side = (s: Slide, more = "") =>
  `<div class="side">${s.kicker ? `<p class="kicker">${esc(s.kicker)}</p>` : ""}<h1 class="title">${lines(s.title)}</h1>${s.say ? `<p class="say">${esc(s.say)}</p>` : ""}${more}</div>`;

/** Cột trái vào trước, hình bên phải tự lo phần của mình. */
export function enterSide(tl: gsap.core.Timeline, node: ParentNode, at = 0) {
  reveal(tl, node, at + 0.06);
  const more = $$(node, ".side > :not(.title)");
  if (more.length) arrive(tl, more, at + (still() ? 0 : 0.18));
}

type Slider = { id: string; label: string; from: string; to: string; min: number; max: number; step: number; value: number; mark?: { at: number; text: string } };
export const slider = (o: Slider) =>
  `<div class="sl" data-hold><label for="${o.id}" class="sr">${o.label}</label><span>${o.from}</span><span class="sl-line"><input id="${o.id}" type="range" min="${o.min}" max="${o.max}" step="${o.step}" value="${o.value}" />${o.mark ? `<i class="sl-mark" style="--at:${((o.mark.at - o.min) / (o.max - o.min)) * 100}">${o.mark.text}</i>` : ""}</span><span>${o.to}</span></div>`;

/** Danh sách bước tự chạy trong một trang: mỗi bước dừng `hold` giây, bấm thì tới bước đó. Hết bước cuối thì gọi end rồi quay lại bước đầu. */
export function runSteps(node: ParentNode, onStep: (i: number) => void, hold = 4.2) {
  const rows = $$(node, ".steps li"), buttons = $$<HTMLButtonElement>(node, ".steps button"), bars = $$(node, ".steps li > i");
  let now = -1, touched = false, tl: gsap.core.Timeline | null = null;
  const mark = (i: number) => { now = i; rows.forEach((r, k) => r.classList.toggle("on", k === i)); buttons.forEach((b, k) => (k === i ? b.setAttribute("aria-current", "step") : b.removeAttribute("aria-current"))); };
  const api = {
    get now() { return now; },
    end: null as null | (() => void),
    /** Bước đang chạy và đã chạy được bao nhiêu phần, dùng cho trang có video. */
    set(i: number, part: number) { if (i !== now) { mark(i); onStep(i); } bars.forEach((b, k) => { b.style.transform = `scaleX(${k === i ? part : 0})`; }); },
    /** Tự chạy khi vào trang. Người trình bày đã bấm bước nào trước đó thì thôi, không giành lại. */
    begin(when: gsap.core.Timeline, from: number, at: number) { touched = false; when.call(() => { if (!touched) api.play(from); }, [], at); },
    play(from = 0, loop = true) {
      touched = true; tl?.kill(); const p = { t: 0 };
      if (still()) return api.set(from, 1);
      tl = gsap.timeline({ onComplete: () => { if (from === rows.length - 1) api.end?.(); if (loop) api.play((from + 1) % rows.length); } });
      api.set(from, 0); tl.to(p, { t: 1, duration: hold, ease: "none", onUpdate: () => api.set(from, p.t) });
    },
    stop() { touched = true; tl?.kill(); tl = null; mark(-1); bars.forEach((b) => { b.style.transform = "scaleX(0)"; }); },
    pick: null as null | ((i: number) => void),
    key(k: string) { const i = Number(k) - 1; if (!(i >= 0 && i < rows.length)) return false; (api.pick ?? api.play)(i); return true; },
  };
  buttons.forEach((b, i) => { b.onclick = () => (api.pick ?? api.play)(i); });
  return api;
}

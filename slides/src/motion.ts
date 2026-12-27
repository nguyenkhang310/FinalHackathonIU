/** Chuyển động dùng lại giữa các trang. */
import { $$, esc, still } from "./ui.ts";

export const GLIDE = "expo.out";

/** Tiêu đề từng dòng trồi lên khỏi mép che, dòng sau tô màu nhấn. Giữ nguyên câu cho trình đọc màn hình. */
export const lines = (text: string) => {
  const rows = text.split("\n");
  return `<span class="sr">${esc(rows.join(" "))}</span><span aria-hidden="true">${rows.map((r, i) => `<span class="ln"><span>${i && i === rows.length - 1 ? `<em>${esc(r)}</em>` : esc(r)}</span></span>`).join("")}</span>`;
};

export function reveal(tl: gsap.core.Timeline, host: ParentNode, at: number | string = 0, sel = ".title .ln > span") {
  const list = $$(host, sel);
  if (!list.length) return tl;
  if (still()) return tl.set(list, { clearProps: "all" }, at);
  return tl.fromTo(list, { yPercent: 112, skewX: -14 }, { yPercent: 0, skewX: 0, duration: 1.05, ease: GLIDE, stagger: 0.09, clearProps: "transform" }, at);
}

/** Đưa các phần tử vào lần lượt. */
export const arrive = (tl: gsap.core.Timeline, items: gsap.TweenTarget, at: number | string = 0.25, from: gsap.TweenVars = { x: -36 }, each = 0.06) =>
  still() ? tl.set(items, { clearProps: "transform,opacity" }, at) : tl.fromTo(items, { opacity: 0, ...from }, { opacity: 1, x: 0, y: 0, scale: 1, rotate: 0, duration: 0.95, ease: GLIDE, stagger: each, clearProps: "transform,opacity" }, at);

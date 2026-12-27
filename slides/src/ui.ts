/** Những mảnh nhỏ dùng khắp nơi: tạo phần tử, biểu tượng, giảm chuyển động. */
export const STAGE = { w: 1920, h: 1080 };
export const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const url = (path: string) => `${import.meta.env.BASE_URL}${path}`;
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
export const vn = (n: number, digits = 1) => n.toLocaleString("vi-VN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** Ghi thẳng vào style của phần tử: đặt qua biến CSS thì bản dựng tìm ảnh sai thư mục. */
export const mask = (name: string) => `style="-webkit-mask-image:url(${url(`img/${name}.webp`)});mask-image:url(${url(`img/${name}.webp`)})"`;

export function el<T extends HTMLElement = HTMLElement>(html: string): T {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild as T;
}
export const $ = <T extends Element = HTMLElement>(host: ParentNode, sel: string) => host.querySelector<T>(sel)!;
export const $$ = <T extends Element = HTMLElement>(host: ParentNode, sel: string) => [...host.querySelectorAll<T>(sel)];

/** Biểu tượng nét 2 điểm ảnh trên lưới 24, vẽ riêng cho bài này. */
const ICON: Record<string, string> = {
  prev: "M15 5l-7 7 7 7", next: "M9 5l7 7-7 7",
  grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  full: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5", unfull: "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5",
  help: "M9 9.2a3 3 0 1 1 4.4 2.6c-.9.5-1.4 1-1.4 2.2M12 17.5v.1", close: "M6 6l12 12M18 6L6 18",
  phone: "M8 3h8a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 16 21H8a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 8 3zM11 18h2",
  stage: "M3.5 5.5h17v11h-17zM10 9l4 2.2-4 2.3z",
  play: "M8 5.2v13.6L19 12z", pause: "M8.5 5.5v13M15.5 5.5v13", zoom: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L20 20M10.5 7.8v5.4M7.8 10.5h5.4",
  sound: "M4 9.5v5h3.5L12 18.5v-13L7.500 9.500zM15.5 9a4.200 4.200 0 0 1 0 6M18 6.500a7.800 7.800 0 0 1 0 11", mute: "M4 9.5v5h3.5L12 18.5v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5",
  scan: "M4 8V5.500A1.500 1.500 0 0 1 5.500 4H8M16 4h2.500A1.500 1.500 0 0 1 20 5.500V8M20 16v2.500a1.500 1.500 0 0 1-1.500 1.500H16M8 20H5.500A1.500 1.500 0 0 1 4 18.500V16M8.500 9.500h7M8.500 12h7M8.500 14.500h4",
  warp: "M4 6c5-3 11 3 16 0v12c-5 3-11-3-16 0zM4 12c5-3 11 3 16 0M9.300 5.200v12M14.700 6.900v12",
  layers: "M12 3.500l8.500 4.500-8.500 4.500L3.500 8zM3.500 12l8.500 4.500 8.500-4.500M3.500 16l8.500 4.500 8.500-4.500",
  read: "M5 19L10.500 5h1.500l5.500 14M7.200 14h8M19.500 5v14",
  rule: "M12 4v16M8 20h8M5 7.500l7-2 7 2M5 7.500L2.500 13.500a2.700 2.700 0 0 0 5 0zM19 7.500l-2.500 6a2.700 2.700 0 0 0 5 0z",
  lock: "M7.500 11V8a4.500 4.500 0 0 1 9 0v3M5.500 11h13v9h-13zM12 14.500v2",
  key: "M15 4a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM11.300 12.700L4 20M6.800 17.200l2.200 2.200",
  gauge: "M4.500 17a8.500 8.500 0 1 1 15 0M12 15l3.500-5",
  pen: "M14.500 5.500l4 4L8 20H4v-4zM12.500 7.500l4 4M13 20h7",
};
export const icon = (name: keyof typeof ICON | string, size = 24) =>
  `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICON[name] ?? ""}"/></svg>`;
/** Cất màn chờ của lúc mở bài (nằm sẵn trong index.html để hiện ngay khi trang vừa tải). */
export const closeBoot = () => { const b = document.getElementById("boot"); if (!b) return; b.classList.add("off"); setTimeout(() => b.remove(), 450); };

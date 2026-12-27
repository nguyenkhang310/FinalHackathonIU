/** Nền của bài: vải denim may chỉ cam, và nét phấn của chính các mảnh rập trong tệp Z80252. Nét phấn trôi đi một nấc mỗi khi sang trang. */
import cloth from "./data/vai.json";
import { denimUrl, outline } from "./cloth.ts";
import { $ } from "./ui.ts";

type Piece = { id: string; size: string; v: number[][] };
/** Vài mảnh cỡ L to nhỏ khác nhau, đặt thưa ở mép trang. */
const PICK: [string, number, number, number, number][] = [["TT", 1500, 250, 0.62, 12], ["TSP", 1180, 1010, 0.5, 6], ["DAP", 1790, 720, 1.1, -14], ["TUISAU", 760, 150, 0.7, 18], ["LTSUON", 60, 420, 0.8, 8]];
const centred = (v: number[][]) => { const xs = v.map((p) => p[0]), ys = v.map((p) => p[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2; return v.map(([x, y]) => [x - cx, y - cy]); };

export function createBackdrop(host: HTMLElement) {
  const types = cloth.types as Piece[];
  const chalk = PICK.map(([id, x, y, k, turn]) => { const t = types.find((p) => p.id === id && p.size === "L") ?? types[0]; const v = centred(t.v); return `<g transform="translate(${x} ${y}) rotate(${turn})"><path d="${outline(v, k)}"/><path class="in" d="${outline(v, k * 0.9)}"/></g>`; }).join("");
  host.style.setProperty("--denim", `url(${denimUrl()})`);
  host.innerHTML = `<i class="bd-denim"></i><svg class="bd-chalk" viewBox="0 0 1920 1080" aria-hidden="true">${chalk}</svg>
    <i class="bd-panel"></i><svg class="bd-seam" viewBox="0 0 1920 1080" aria-hidden="true"><path d="M1062 -10L992 1090M1080 -10L1010 1090"/></svg>
    <svg class="bd-hem" viewBox="0 0 1920 1080" aria-hidden="true"><path d="M0 92H1920M0 108H1920"/></svg>`;
  const art = $(host, ".bd-chalk") as unknown as SVGElement;
  return { show(n: number) { art.style.setProperty("--go", String(n)); } };
}

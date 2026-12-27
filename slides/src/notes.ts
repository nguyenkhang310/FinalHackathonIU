/** Cửa sổ ghi chú cho người trình bày, chạy cùng trang với màn chiếu qua BroadcastChannel. */
import { DECK, SLIDES, flat, minutes } from "./content.ts";
import { $, clamp, esc } from "./ui.ts";

const wire = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("seamnest-slides");
let current = 1;
wire?.addEventListener("message", (e) => { if (e.data?.ask) wire.postMessage({ now: current }); if (e.data?.go) location.hash = `slides/${e.data.go}`; });
export const share = (n: number) => { current = n; wire?.postMessage({ now: n }); };
export const openNotes = (n: number) => { current = n; window.open(`${location.pathname}?ghi-chu`, "seamnest-notes", "width=760,height=820"); };

export function createNotes(app: HTMLElement) {
  app.className = "mode-notes"; document.title = `Ghi chú | ${DECK.short}`;
  app.innerHTML = `<header><b class="clock">0:00</b><span class="plan"></span><button class="reset">Tính lại từ đầu</button></header><main><p class="n"></p><h1></h1><ul></ul><p class="src"></p></main><footer><button class="prev">Trang trước</button><p class="next-title"></p><button class="next">Trang sau</button></footer>`;
  let n = 1, start = Date.now();
  const show = () => {
    const s = SLIDES[n - 1], before = SLIDES.slice(0, n - 1).reduce((a, x) => a + x.seconds, 0);
    $(app, ".n").textContent = `Trang ${n} / ${SLIDES.length}, dự kiến ${s.seconds} giây`; $(app, "h1").textContent = flat(s.title);
    $(app, "ul").innerHTML = s.notes.map((x) => `<li>${esc(x)}</li>`).join(""); $(app, ".src").textContent = `Nguồn: ${s.source}`;
    $(app, ".next-title").textContent = SLIDES[n] ? `Tiếp theo: ${flat(SLIDES[n].title)}` : "Hết bài"; $(app, ".plan").textContent = `Đúng nhịp thì trang này bắt đầu lúc ${minutes(before)}`;
  };
  const send = (to: number) => { n = clamp(to, 1, SLIDES.length); wire?.postMessage({ go: n }); show(); };
  wire?.addEventListener("message", (e) => { if (e.data?.now) { n = e.data.now; show(); } });
  $(app, ".prev").onclick = () => send(n - 1); $(app, ".next").onclick = () => send(n + 1); $(app, ".reset").onclick = () => { start = Date.now(); };
  addEventListener("keydown", (e) => { if (["ArrowRight", "PageDown"].includes(e.key)) send(n + 1); if (["ArrowLeft", "PageUp"].includes(e.key)) send(n - 1); });
  setInterval(() => { $(app, ".clock").textContent = minutes((Date.now() - start) / 1000); }, 500);
  show(); wire?.postMessage({ ask: true });
}

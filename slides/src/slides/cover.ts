/** Trang bìa: tấm denim may chỉ cam, máy tính và điện thoại đang chạy sản phẩm thật. Trang kết: miếng da khâu lên vải, mang logo đội. */
import { DECK } from "../content.ts";
import { enterSide, side } from "../kit.ts";
import { studio } from "../studio/index.ts";
import { $, el, esc, still, url } from "../ui.ts";
import type { Build } from "../view.ts";

const credit = `<p class="credit"><b>${esc(DECK.team)}</b>${esc(DECK.event)}</p>`;
export const cover: Build = (s) => {
  const node = el(`<section>${side(s, credit)}
    <video class="loop" muted loop playsinline preload="none" aria-hidden="true" tabindex="-1"><source src="${url("media/bia.mp4")}" type="video/mp4" /></video>
    ${studio ? "" : `<img class="big-logo" src="${url("img/logo.webp")}" alt="Logo ShipCODE" />`}</section>`);
  const video = $<HTMLVideoElement>(node, "video"), home = new Image(), hand = new Image(); let on = false, ready = false;
  video.addEventListener("timeupdate", () => { if (on && studio && !ready && video.currentTime > 0.02) { ready = true; studio.show(studio.laptop.screen, video, [0, 0, 1, 1], 0.4); } });
  return {
    el: node, uses: ["laptop", "phone"],
    enter(tl, { first, done }) {
      const quick = still(); on = true; ready = false; enterSide(tl, node, first ? 0.25 : 0); if (!quick) tl.call(done, [], 11); if (!studio) return;
      const st = studio; if (!home.src) { home.src = url("media/bia-dau.webp"); hand.src = url("media/app.webp"); }
      home.decode().then(() => { if (on && !ready) st.show(st.laptop.screen, home, [0, 0, 1, 1], 0.2); }, () => {}); hand.decode().then(() => { if (on) st.show(st.phone.screen, hand, [0, 0, 1, 1], 0.2); }, () => {});
      tl.call(() => st.to("laptop", { x: 1290, y: 820, rx: 0.12, ry: -0.27, rz: 0.01, s: 0.83 }, 1.7, "expo.out"), [], first && !quick ? 0.35 : 0).call(() => st.to("phone", { x: 1762, y: 712, rx: 0.02, ry: -0.26, rz: 0.03, s: 0.64 }, 1.7, "expo.out"), [], first && !quick ? 0.6 : 0.12);
      if (!quick) tl.call(() => { video.preload = "auto"; video.play().catch(() => {}); }, [], 1.1);
    },
    leave() { on = false; video.pause(); setTimeout(() => { if (!on) { video.preload = "none"; video.load(); } }, 500); },
  };
};
export const end: Build = (s) => {
  const node = el(`<section>${side(s, credit)}<div class="patch-logo"><svg viewBox="0 0 700 660" aria-hidden="true"><rect x="22" y="22" width="656" height="616" rx="26"/></svg><img src="${url("img/logo-du.webp")}" alt="ShipCODE. CODE, BUILD, SHIP. Made in Vietnam" width="1000" height="950" /></div></section>`);
  return {
    el: node,
    enter(tl) {
      const quick = still(); enterSide(tl, node, 0.1); const patch = $(node, ".patch-logo"), stitch = $(node, "rect");
      tl.fromTo(patch, { opacity: 0, scale: quick ? 1 : 1.25, rotate: quick ? -2 : -9 }, { opacity: 1, scale: 1, rotate: -2, duration: quick ? 0.2 : 1.1, ease: "expo.out" }, quick ? 0 : 0.25);
      if (!quick) tl.fromTo(stitch, { "--sew": 1 }, { "--sew": 0, duration: 2.2, ease: "power1.inOut" }, 1.1);
    },
  };
};

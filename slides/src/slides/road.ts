/** Hành trình điểm số: cây kim kéo chỉ cam khâu qua từng mốc trên mép vải denim. Chỗ đổi cách đo thì vải và chỉ đều đứt. */
import gsap from "gsap";
import { ROAD } from "../content.ts";
import { denimUrl } from "../cloth.ts";
import { enterSide, side } from "../kit.ts";
import { $, $$, el, esc, still, vn } from "../ui.ts";
import type { Build } from "../view.ts";

const X = [[165, 345, 525, 705, 885, 1065], [1335, 1545, 1755]], BASE = 990;
const Y = (v: number) => 862 - (v - 80.77) * 63;
type P = { x: number; y: number };
/** Đường cong trơn qua các mốc, không vọt quá hai đầu. */
const curve = (p: P[], dy = 0) => p.map((a, i) => { if (!i) return `M${a.x} ${a.y + dy}`; const b = p[i - 1], m = (a.x + b.x) / 2; return `C${m} ${b.y + dy} ${m} ${a.y + dy} ${a.x} ${a.y + dy}`; }).join("");

export const road: Build = (s) => {
  const parts = ROAD.map((r, k) => { const p = r.marks.map((m, i) => ({ x: X[k][i], y: Y(m.value) })); const ends = [{ x: p[0].x - 75, y: p[0].y + 14 }, ...p, { x: p.at(-1)!.x + 75, y: p.at(-1)!.y - 4 }]; return { ...r, p, d: curve(ends), hem: curve(ends, 15), x0: ends[0].x, x1: ends.at(-1)!.x }; });
  const node = el(`<section>${side(s)}
    <svg class="rd-map" viewBox="0 0 1920 1080" role="img" aria-label="${ROAD.map((r) => `${r.how}: ${r.marks.map((m) => `${m.name} ${vn(m.value, 2)}%`).join(", ")}`).join(". ")}">
      <defs><pattern id="vai" width="256" height="256" patternUnits="userSpaceOnUse"><image href="${denimUrl()}" width="256" height="256"/></pattern>
      <linearGradient id="bong" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".16"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000a22" stop-opacity=".35"/></linearGradient>
      ${parts.map((p, k) => `<clipPath id="cat${k}"><rect class="wipe" x="${p.x0}" y="0" width="${p.x1 - p.x0}" height="1080"/></clipPath><mask id="kim${k}" maskUnits="userSpaceOnUse" x="0" y="0" width="1920" height="1080"><path class="show" d="${p.hem}" pathLength="1" fill="none" stroke="#fff" stroke-width="30"/></mask>`).join("")}</defs>
      ${parts.map((p, k) => `<g class="part"><g clip-path="url(#cat${k})"><path class="body" d="${p.d}L${p.x1} ${BASE}L${p.x0} ${BASE}Z" fill="url(#vai)"/><path d="${p.d}L${p.x1} ${BASE}L${p.x0} ${BASE}Z" fill="url(#bong)"/><path d="${p.hem}" class="fold"/></g>
        <g mask="url(#kim${k})"><path d="${p.hem}" class="thread"/></g><path class="guide" d="${p.hem}" fill="none"/>
        ${p.marks.map((m, i) => `<g class="stop" data-x="${p.p[i].x}"><circle class="rivet" cx="${p.p[i].x}" cy="${p.p[i].y + 15}" r="13"/><circle class="pin" cx="${p.p[i].x}" cy="${p.p[i].y + 15}" r="5"/>
          <text class="v${k === 1 && i === 2 ? " top" : ""}" x="${k === 1 && i === 2 ? 1834 : p.p[i].x}" y="${p.p[i].y - (k === 1 && i === 2 ? 74 : 24)}">${vn(m.value, 2)}${k === 1 && i === 2 ? "%" : ""}</text>${m.name.split(", ").map((n, q) => `<text class="n" x="${p.p[i].x}" y="${Math.min(p.p[i].y + 66, 936) + q * 29}">${esc(n)}</text>`).join("")}</g>`).join("")}
        <text class="how" x="${(p.x0 + p.x1) / 2}" y="${BASE - 18}">${esc(p.how)}</text></g>`).join("")}
      <text class="cut" x="1200" y="628">đổi<tspan x="1200" dy="27">cách đo</tspan></text><path class="cutline" d="M1200 500V592M1200 676V980"/>
      <g class="needle"><path d="M-4 0C-2-26 0-120 3-150 6-158 14-158 16-148 17-118 6-30 0 0Z"/><ellipse class="eye" cx="9.500" cy="-138" rx="2.500" ry="9"/></g>
    </svg></section>`);
  const needle = $<SVGGElement>(node, ".needle"), guides = $$<SVGPathElement>(node, ".guide"), shows = $$<SVGPathElement>(node, ".show"), stops = $$(node, ".stop"), wipes = $$(node, ".wipe"), cut = $$(node, ".cut, .cutline"), hows = $$(node, ".how");
  const perPart = ROAD.map((r) => r.marks.length);
  return {
    el: node,
    enter(tl, { done }) {
      enterSide(tl, node);
      if (still()) { tl.set(shows, { strokeDasharray: "none" }, 0).set(stops, { opacity: 1 }, 0).set(needle, { opacity: 0 }, 0).set(wipes, { scaleX: 1 }, 0).set([...cut, ...hows], { opacity: 1 }, 0); return; }
      gsap.set(shows, { strokeDasharray: 1, strokeDashoffset: 1 }); gsap.set(stops, { opacity: 0 }); gsap.set(needle, { opacity: 0 }); gsap.set(cut, { opacity: 0 }); gsap.set(hows, { opacity: 0 });
      let at = 0.5, seen = 0;
      guides.forEach((g, k) => {
        const total = g.getTotalLength(), p = { t: 0 }, wait = k ? 0.35 : 0.8, long = k ? 2 : 3.4, list = stops.slice(seen, seen + perPart[k]); seen += perPart[k];
        tl.fromTo(wipes[k], { scaleX: 0 }, { scaleX: 1, transformOrigin: "0 50%", duration: 1.2, ease: "expo.inOut" }, 0.4 + k * 0.35).to(hows[k], { opacity: 1, duration: 0.5 }, 1.3 + k * 0.35);
        tl.set(needle, { opacity: 1 }, at + wait);
        tl.fromTo(p, { t: 0 }, { t: 1, duration: long, ease: "sine.inOut", onUpdate: () => {
          const a = g.getPointAtLength(total * p.t), b = g.getPointAtLength(Math.min(total, total * p.t + 4)), dip = Math.abs(Math.sin(p.t * total / 34)) * 10;
          needle.setAttribute("transform", `translate(${a.x.toFixed(1)} ${(a.y + 4 - dip).toFixed(1)}) rotate(${(62 + (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI * 0.4).toFixed(1)}) scale(.92)`); shows[k].style.strokeDashoffset = String(1 - p.t);
          for (const n of list) if (a.x >= Number(n.dataset.x) - 6 && !n.dataset.on) { n.dataset.on = "1"; gsap.fromTo(n, { opacity: 0, y: 26 }, { opacity: 1, y: 0, duration: 0.5, ease: "back.out(1.7)" }); }
        } }, at + wait);
        at += wait + long;
        if (!k) { tl.to(needle, { opacity: 0, duration: 0.25 }, at).to(cut, { opacity: 1, duration: 0.6 }, at); at += 0.2; }
      });
      stops.forEach((n) => delete n.dataset.on);
      tl.to(needle, { opacity: 0, duration: 0.4 }, at).call(done, [], at + 4);
    },
    leave() { gsap.killTweensOf([...stops, needle]); },
  };
};

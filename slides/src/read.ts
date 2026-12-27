/** Chế độ đọc cho điện thoại cầm dọc: một cột, cuộn, cùng số trang và cùng địa chỉ với sân khấu. */
import { denimUrl } from "./cloth.ts";
import { DECK, GROUPS, MODES, ROAD, SCORES, SLIDES, flat, type Kind, type Slide, type Step } from "./content.ts";
import { clipOf } from "./slides/film.ts";
import { NODES } from "./theory/nodes.ts";
import { $, $$, clamp, esc, icon, still, url, vn } from "./ui.ts";

const list = (rows: string[] = []) => (rows.length ? `<ul class="rd-list">${rows.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>` : "");
const steps = (rows: Step[] = []) => `<ol class="rd-steps">${rows.map((r, i) => `<li><b>${String(i + 1).padStart(2, "0")}</b><span><strong>${esc(r.name)}</strong>${r.text ? `<small>${esc(r.text)}</small>` : ""}</span></li>`).join("")}</ol>`;
/** Ảnh chụp chính trang đó trên sân khấu. */
const shot = (s: Slide) => `<figure class="rd-fig shot"><img src="${url(`thumbs/${s.id}.webp`)}" alt="${esc(flat(s.title))}" width="960" height="540" loading="lazy" /></figure>`;
const credit = `<p class="rd-cap"><strong>${esc(DECK.team)}</strong>, ${esc(DECK.event)}</p>`;
/** Tô màu dòng sau của tiêu đề, giống sân khấu. */
const title = (s: Slide) => {
  const [a, ...b] = s.title.split("\n");
  return `${esc(a)}${s.kind === "cover" ? "" : " "}${b.length ? `<em>${esc(b.join(" "))}</em>` : ""}`;
};
const film = (s: Slide) => {
  const c = clipOf(s.clip!);
  return `<div class="rd-film${s.device === "phone" ? " tall" : ""}"><video controls muted playsinline preload="none" poster="${url(`media/${s.clip}.webp`)}" width="${c.width}" height="${c.height}" aria-label="Video: ${esc(flat(s.title))}"><source src="${url(`media/${s.clip}.mp4`)}" type="video/mp4" /></video></div>${steps(s.steps)}`;
};
const bars = () => ROAD.map((r) => `<ul class="rd-list rd-bars">${r.marks.map((m) => `<li><span>${esc(m.name)}</span><b>${vn(m.value, 2)}</b><i style="width:${((m.value - 76) / 14) * 100}%"></i></li>`).join("")}</ul><p class="rd-cap">${esc(r.how)}</p>`).join("");
const table = () => `<table class="rd-tab"><thead><tr><th>Tệp</th>${MODES.map((m) => `<th>${m}</th>`).join("")}</tr></thead><tbody>${SCORES.map((r) => `<tr><td>${esc(r[0])}</td>${(r.slice(1) as number[]).map((v) => `<td>${vn(v, 2)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
const body: Record<Kind, (s: Slide) => string> = {
  cover: () => `${credit}<button class="rd-stage wide">Xem dạng trình chiếu</button>`,
  theory: (s) => shot(s) + steps(NODES.filter((n) => n.key).map((n) => ({ name: n.name, text: n.hint }))),
  road: bars,
  score: () => `<p class="rd-big">89,50%</p><p>trung bình 11 tệp × 3 chế độ</p><p class="rd-big blue">92,46%</p><p>Z80252, trung bình 3 chế độ</p><p class="rd-big blue">95,15%</p><p>cao nhất: dev3-105-pcs, đơn một cỡ</p>${table()}`,
  apart: (s) => shot(s) + steps(s.steps),
  plan: (s) => shot(s) + steps(s.steps),
  cores: (s) => shot(s) + steps(s.steps),
  film,
  end: () => credit,
};
const dark = (s: Slide) => s.kind === "cover" || s.ground === "night" || s.ground === "denim";
const page = (s: Slide, i: number) => {
  const kick = s.kind === "end" || s.kind === "cover" ? "" : `<p class="kicker">${esc(s.kicker ?? s.group)}</p>`;
  return `<section id="doc-${i + 1}" data-n="${i + 1}" tabindex="-1" class="rd is-${s.kind} on-${s.ground}${dark(s) ? " dark" : ""}">${kick}<h2>${title(s)}</h2>${s.say ? `<p class="rd-lead">${esc(s.say)}</p>` : ""}${body[s.kind](s)}<details><summary>Ghi chú trình bày</summary>${list(s.notes)}<p class="rd-src">Nguồn: ${esc(s.source)}</p></details></section>`;
};

export function createRead(app: HTMLElement, toStage: () => void) {
  app.className = "mode-read";
  app.style.setProperty("--denim", `url(${denimUrl()})`);
  app.innerHTML = `<header class="rd-top"><a href="#slides/1" aria-label="${DECK.name}, về đầu trang"><img src="${url("img/logo.webp")}" alt="Logo ShipCODE" width="760" height="584" /></a><span class="rd-no" aria-live="off"></span><button class="rd-stage" aria-label="Xem dạng sân khấu" title="Xem dạng sân khấu">${icon("stage", 24)}</button><button class="rd-toc" aria-expanded="false" aria-controls="rd-menu">Mục lục</button><i class="rd-line"></i></header>
  <nav id="rd-menu" hidden aria-label="Mục lục">${GROUPS.map((g) => `<h2>${g}</h2><ol>${SLIDES.map((s, i) => (s.group === g ? `<li><a href="#slides/${i + 1}"><b>${i + 1}</b> ${esc(flat(s.title))}</a></li>` : "")).join("")}</ol>`).join("")}</nav>
  <main>${SLIDES.map(page).join("")}</main>`;
  const menu = $(app, "#rd-menu"), toc = $(app, ".rd-toc"), sections = $$(app, "section.rd"), no = $(app, ".rd-no"), off = new AbortController(), o = { signal: off.signal };
  // Khi đang cuộn tới một trang đã chọn thì không ghi lại các trang lướt qua. Trình duyệt báo cuộn xong, hoặc người xem tự cuộn, mới ghi tiếp.
  let now = 0, quiet = 0;
  const hush = (ms: number) => { clearTimeout(quiet); quiet = window.setTimeout(() => { quiet = 0; }, ms); };
  const open = (on: boolean) => { menu.hidden = !on; toc.setAttribute("aria-expanded", String(on)); };
  const mark = (n: number) => {
    if (n === now) return;
    now = n; no.textContent = `${n} / ${SLIDES.length}`; app.style.setProperty("--done", String(n / SLIDES.length)); document.title = `${n}. ${flat(SLIDES[n - 1].title)} | ${DECK.short}`;
    history.replaceState(null, "", `#slides/${n}`);
  };
  const jump = (smooth = true) => {
    const m = /^#slides\/(-?\d+)$/.exec(location.hash), n = m ? clamp(Number(m[1]), 1, SLIDES.length) : 1;
    open(false); hush(1500); mark(n);
    sections[n - 1].scrollIntoView({ behavior: smooth && !still() ? "smooth" : "auto", block: "start" });
  };
  toc.onclick = () => open(!!menu.hidden);
  $$(app, ".rd-stage").forEach((b) => { b.onclick = toStage; });
  app.addEventListener("click", (e) => { const a = (e.target as Element).closest<HTMLAnchorElement>("a[href^='#slides/']"); if (a && a.getAttribute("href") === location.hash) jump(); }, o);
  const watch = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting && !quiet) mark(Number((e.target as HTMLElement).dataset.n)); }, { rootMargin: "-45% 0px -50% 0px" });
  sections.forEach((s) => watch.observe(s));
  const soft = { ...o, passive: true };
  addEventListener("scroll", () => { if (quiet) hush(1500); }, soft); addEventListener("scrollend", () => { if (quiet) hush(150); }, soft);
  for (const e of ["wheel", "touchmove"]) addEventListener(e, () => { clearTimeout(quiet); quiet = 0; }, soft);
  addEventListener("hashchange", () => jump(), o); addEventListener("keydown", (e) => { if (e.key === "Escape" && !menu.hidden) { open(false); toc.focus(); } }, o);
  requestAnimationFrame(() => jump(false));
  return { dispose() { off.abort(); clearTimeout(quiet); watch.disconnect(); app.innerHTML = ""; } };
}

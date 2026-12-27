/** Khung sân khấu 1920 × 1080: chuyển trang, địa chỉ, phím tắt, vuốt, mục lục, màn đen. */
import gsap from "gsap";
import { DECK, GROUPS, SLIDES, flat, numberOf } from "./content.ts";
import { openNotes, share } from "./notes.ts";
import { BUILD } from "./slides/index.ts";
import { $, $$, STAGE, clamp, closeBoot, esc, icon, still, url } from "./ui.ts";
import { pace } from "./pace.ts";
import type { View } from "./view.ts";
import { createBackdrop } from "./backdrop.ts";
import { mountStudio } from "./studio/index.ts";

const TOTAL = SLIDES.length;
/** Cây kéo chạy ở đầu thước dây. */
const SCISSORS = `<svg viewBox="0 0 64 40" aria-hidden="true"><g class="blade-a"><path d="M26 19 62 8c-3 6-10 11-20 13z"/><circle cx="12" cy="29" r="8.5"/><path class="arm" d="M19 24 34 17"/></g><g class="blade-b"><path d="M26 21 62 32c-3-6-10-11-20-13z"/><circle cx="12" cy="11" r="8.5"/><path class="arm" d="M19 16 34 23"/></g></svg>`;
const pad = (n: number) => String(n).padStart(2, "0");
const HELP: [string, string][] = [
  ["← → hoặc Space", "Trang trước, trang sau"], ["Home, End", "Trang đầu, trang cuối"], ["O", "Tổng quan các trang"], ["F", "Toàn màn hình"],
  ["1 đến 4", "Tới từng bước của trang"], ["K", "Dừng hoặc chạy video"], ["Z", "Phóng to máy đang chiếu"], ["M", "Bật hoặc tắt tiếng"], ["P", "Chạy lại hình của trang"], ["A", "Bật hoặc tắt tự chạy"], ["B", "Màn đen"], ["N", "Mở cửa sổ ghi chú"], ["Esc", "Đóng lớp đang mở"],
];

export function createStage(app: HTMLElement, toRead: () => void) {
  app.className = "mode-stage";
  app.innerHTML = `
  <div class="stage" id="stage">
    <div class="back"></div>
    <div class="room"></div>
    <header class="top">
      <a class="brand" href="#slides/1" aria-label="${DECK.name}, về trang bìa"><img src="${url("img/logo.webp")}" alt="Logo ShipCODE" width="760" height="584" /></a>
      <nav aria-label="Các phần">${GROUPS.map((g) => `<a href="#slides/${SLIDES.findIndex((s) => s.group === g) + 1}">${g}</a>`).join("")}</nav>
    </header>
    <main class="slides" tabindex="-1"></main>
    <footer class="foot"><span class="who"><b>${DECK.short}</b> ${DECK.team}</span><span class="run"><button class="auto" data-do="auto" aria-pressed="false"></button><span class="count" aria-live="polite"></span></span></footer>
    <div class="bar" role="progressbar" aria-label="Tiến độ bài" aria-valuemin="1" aria-valuemax="${TOTAL}"><i></i>${SCISSORS}</div>
  </div>
  <div class="dock" role="toolbar" aria-label="Điều khiển">
    <button data-do="prev" aria-label="Trang trước" title="Trang trước (←)">${icon("prev")}</button>
    <button data-do="next" aria-label="Trang sau" title="Trang sau (→)">${icon("next")}</button>
    <button class="auto" data-do="auto" aria-pressed="false"></button>
    <button data-do="overview" aria-label="Tổng quan" title="Tổng quan (O)">${icon("grid")}</button>
    <button data-do="full" aria-label="Toàn màn hình" title="Toàn màn hình (F)">${icon("full")}</button>
    <button data-do="help" aria-label="Phím tắt" title="Phím tắt (?)">${icon("help")}</button>
  </div>
  <dialog class="overview" aria-label="Tổng quan các trang">
    <div class="ov-head"><h2>Tổng quan</h2><button data-do="read">${icon("phone", 20)} Chế độ đọc</button><button data-do="close" aria-label="Đóng tổng quan">${icon("close")}</button></div>
    <ol>${GROUPS.map((g) => SLIDES.map((s, i) => (s.group === g ? `<li><a href="#slides/${i + 1}"><span class="shot"><img src="${url(`thumbs/${s.id}.webp`)}" alt="" loading="lazy" width="480" height="270" /></span><span class="cap"><b>${pad(i + 1)}</b> ${esc(flat(s.title))}</span></a></li>` : "")).join("")).join("")}</ol>
  </dialog>
  <dialog class="help" aria-label="Phím tắt"><h2>Phím tắt</h2><dl>${HELP.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl><button data-do="close">Đóng</button></dialog>
  <button class="black" hidden aria-label="Màn đen, bấm để trở lại"></button>`;

  const stage = $(app, ".stage"), main = $(app, ".slides"), nav = $(app, "nav"), dock = $(app, ".dock"), black = $<HTMLButtonElement>(app, ".black");
  const overview = $<HTMLDialogElement>(app, ".overview"), help = $<HTMLDialogElement>(app, ".help");
  const backdrop = createBackdrop($(app, ".back")), studio = mountStudio($(app, ".room")); stage.classList.toggle("has-3d", !!studio);
  const views = new Map<number, View>();
  let now = 0, timeline: gsap.core.Timeline | null = null, scale = 1;

  /* ---------- tự chạy ---------- */
  // Mỗi trang báo khi hình đã chạy hết một lượt. Trang nào không báo, ví dụ người xem đang tự kéo thử, thì chờ theo số giây dự kiến kể từ lần chạm cuối.
  const KEEP = "seamnest-tu-chay";
  const recall = () => { try { return localStorage.getItem(KEEP); } catch { return null; } };
  const store = (v: string) => { try { localStorage.setItem(KEEP, v); } catch { return; } };
  let auto = !still() && !new URLSearchParams(location.search).has("tay") && recall() !== "0", ended = false, turn: gsap.core.Tween | null = null, guard: gsap.core.Tween | null = null;
  const busy = () => overview.open || help.open || !black.hidden || !!views.get(now)?.held?.();
  const advance = () => { if (!auto || now >= TOTAL) return; if (busy()) later(0.8); else go(now + 1); };
  const later = (s: number) => { turn?.kill(); turn = gsap.delayedCall(s, advance); };
  const watch = () => { guard?.kill(); if (auto && now && now < TOTAL) guard = gsap.delayedCall(SLIDES[now - 1].seconds + 8, advance); };
  /** Trang này gọi khi đã chạy hết một lượt. */
  const doneOf = (view: View) => () => { if (views.get(now) !== view) return; ended = true; if (auto) later(0.5); };
  const setAuto = (on: boolean, keep = true) => {
    auto = on; if (keep) store(on ? "1" : "0");
    turn?.kill(); if (on && ended) later(0.8); watch();
    for (const b of $$(app, ".auto")) { const t = on ? "Dừng tự chạy" : "Tự chạy các trang"; b.innerHTML = icon(on ? "pause" : "play"); b.setAttribute("aria-pressed", String(on)); b.setAttribute("aria-label", t); b.title = `${t} (A)`; }
  };

  /* ---------- kích thước ---------- */
  const fit = () => {
    const w = innerWidth, h = innerHeight;
    scale = Math.min(w / STAGE.w, h / STAGE.h);
    stage.style.transform = `translate(${((w - STAGE.w * scale) / 2).toFixed(2)}px, ${((h - STAGE.h * scale) / 2).toFixed(2)}px) scale(${scale})`;
    app.style.setProperty("--k", String(scale)); studio?.resize(scale);
  };
  const toStage = (e: { clientX: number; clientY: number }) => { const r = stage.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * STAGE.w, y: ((e.clientY - r.top) / r.height) * STAGE.h }; };

  /* ---------- dựng trang ---------- */
  const build = (n: number) => {
    if (n < 1 || n > TOTAL || views.has(n)) return views.get(n);
    const s = SLIDES[n - 1], view = BUILD[s.kind](s);
    view.el.classList.add("slide", `is-${s.kind}`); view.el.id = `trang-${n}`; view.el.dataset.n = String(n); view.el.dataset.tone = s.ground === "night" || s.ground === "denim" ? "dark" : "light";
    view.el.setAttribute("aria-roledescription", "trang"); view.el.setAttribute("aria-label", `Trang ${n} trên ${TOTAL}`);
    view.el.inert = true; view.el.style.visibility = "hidden";
    main.append(view.el); views.set(n, view);
    return view;
  };

  const show = (n: number) => {
    if (n === now) return;
    const old = views.get(now), s = SLIDES[n - 1], view = build(n)!, quick = still();
    timeline?.kill();
    if (old) {
      const node = old.el;
      old.leave?.(); node.inert = true; gsap.killTweensOf(node);
      gsap.to(node, { opacity: 0, duration: quick ? 0.01 : 0.2, ease: "power1.out", onComplete: () => { node.style.visibility = "hidden"; node.classList.remove("on"); } });
    }
    const first = now === 0; now = n;
    // Cất vật 3D của trang trước rồi mới cho trang này vào, để hai trang không chồng lên nhau.
    const wait = studio?.only(view.uses ?? []) ?? 0; pace.hold(); turn?.kill(); ended = false; watch();
    const node = view.el;
    node.inert = false; node.classList.add("on"); node.style.visibility = "visible"; gsap.killTweensOf(node);
    app.dataset.ground = stage.dataset.ground = s.ground; stage.dataset.kind = s.kind; gsap.delayedCall(quick ? 0 : wait, () => { if (now === n) stage.dataset.room = s.kind; }); stage.classList.toggle("dark", s.ground === "night" || s.ground === "denim"); stage.classList.toggle("calm", first); stage.classList.remove("wide"); backdrop.show(n);
    timeline = gsap.timeline({ delay: old && !quick ? Math.max(0.16, wait) : 0 });
    timeline.fromTo(node, { opacity: 0 }, { opacity: 1, duration: quick ? 0.12 : 0.3, ease: "power1.out" }, 0);
    view.enter(timeline, { first, back: old ? Number(old.el.dataset.n) > n : false, done: doneOf(view) });
    $$(nav, "a").forEach((a, i) => (GROUPS[i] === s.group ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
    $(app, ".count").innerHTML = `<b>${pad(n)}</b> / ${TOTAL}`;
    const bar = $(app, ".bar"); bar.setAttribute("aria-valuenow", String(n)); bar.style.setProperty("--done", String(n / TOTAL));
    document.title = `${n}. ${flat(s.title)} | ${DECK.short}`;
    $$(overview, "li a").forEach((a) => (a.getAttribute("href") === `#slides/${n}` ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
    if (!first) main.focus({ preventScroll: true });
    share(n);
    // Dựng sẵn trang kế bên khi máy rảnh, rồi tải trước video của trang sau.
    const idle = window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 200));
    setTimeout(() => idle(() => { if (now === n) { build(n + 1); build(n - 1); } }), 900);
    setTimeout(() => { if (now === n) views.get(n + 1)?.prime?.(); }, 2600);
  };
  /** Màn chờ lúc mở bài: dựng mọi trang và vẽ thử mọi lớp 3D một lần. Máy yếu thì chờ tối đa 8 giây rồi vẫn mở. */
  const warm = async () => {
    await studio?.ready;
    for (let n = 1; n <= TOTAL && !off.signal.aborted; n++) { await build(n)?.warm?.(); await new Promise((r) => setTimeout(r)); }
  };

  /* ---------- địa chỉ ---------- */
  const read = () => { const m = /^#slides\/(-?\d+)$/.exec(location.hash); return m ? clamp(Number(m[1]), 1, TOTAL) : 1; };
  const go = (n: number) => { const to = clamp(n, 1, TOTAL); if (to !== now) location.hash = `slides/${to}`; };
  let open = false;
  const sync = () => {
    if (!open) return;
    const n = read();
    if (location.hash !== `#slides/${n}`) history.replaceState(null, "", `#slides/${n}`);
    if (overview.open) overview.close();
    show(n);
  };

  /* ---------- lớp phủ ---------- */
  const setBlack = (on: boolean) => { black.hidden = !on; on ? black.focus() : main.focus({ preventScroll: true }); };
  const openOverview = () => { overview.showModal(); const a = $(overview, "[aria-current=page]"); a?.focus(); a?.scrollIntoView({ block: "center" }); };
  const full = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch(() => {});
  const actions: Record<string, () => void> = {
    prev: () => go(read() - 1), next: () => go(read() + 1), overview: openOverview, full, help: () => help.showModal(), again: () => { const v = views.get(now)!; timeline?.kill(); v.leave?.(); timeline = gsap.timeline(); ended = false; turn?.kill(); watch(); v.enter(timeline, { first: false, back: false, done: doneOf(v) }); },
    auto: () => setAuto(!auto),
    close: () => { overview.close(); help.close(); }, read: () => { overview.close(); toRead(); },
  };
  const onClick = (e: MouseEvent) => {
    const b = (e.target as Element).closest<HTMLElement>("[data-do]");
    if (b) return actions[b.dataset.do!]?.();
    if (e.target === overview) overview.close();
    if (e.target === help) help.close();
  };

  /* ---------- bàn phím ---------- */
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const t = e.target as HTMLElement, k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (t.closest?.("input:not([type=range]), textarea, select, [contenteditable]")) return;
    if (!black.hidden) { if (k === "b" || k === "Escape") { e.preventDefault(); setBlack(false); } return; }
    if (help.open) { if (k === "?") help.close(); return; }
    if (overview.open) {
      if (k === "o") return overview.close();
      const links = $$(overview, "li a"), i = links.indexOf(document.activeElement as HTMLElement), row = getComputedStyle($(overview, "ol")).gridTemplateColumns.split(" ").length;
      const step = ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: row, ArrowUp: -row } as Record<string, number>)[k];
      if (step) { e.preventDefault(); links[clamp(i + step, 0, links.length - 1)]?.focus(); }
      return;
    }
    if (t.matches?.("input[type=range], [role=slider]") && /^(Arrow|Home|End|Page)/.test(k)) return;
    if (views.get(now)?.key?.(k)) { watch(); return void e.preventDefault(); }
    const onButton = !!t.closest?.("button, a, summary");
    if (k === " " && onButton) return;
    const map: Record<string, () => void> = {
      ArrowRight: actions.next, PageDown: actions.next, " ": actions.next, ArrowLeft: actions.prev, PageUp: actions.prev, Home: () => go(1), End: () => go(TOTAL),
      a: actions.auto, o: openOverview, f: full, b: () => setBlack(true), "?": actions.help, h: actions.help, p: actions.again, n: () => openNotes(now),
    };
    if (map[k]) { e.preventDefault(); map[k](); }
  };

  /* ---------- chuột và vuốt ---------- */
  const HOLD = "button, a, input, dialog, [data-hold], .dock";
  let start: { x: number; y: number; id: number } | null = null, idle = 0;
  const wake = () => { app.classList.add("awake"); clearTimeout(idle); idle = window.setTimeout(() => app.classList.remove("awake"), 2600); };
  const onDown = (e: PointerEvent) => {
    wake(); watch();
    const free = !(e.target as Element).closest(HOLD);
    start = free && e.pointerType !== "mouse" ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null;
  };
  const onUp = (e: PointerEvent) => {
    if (!start || start.id !== e.pointerId) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y; start = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6 && !getSelection()?.toString()) go(read() + (dx < 0 ? 1 : -1));
  };
  const onMove = (e: PointerEvent) => { wake(); if (e.pointerType === "touch") return; const p = toStage(e); studio?.point(p.x, p.y); };
  const onFull = () => { const b = $(dock, "[data-do=full]"), on = !!document.fullscreenElement; b.innerHTML = icon(on ? "unfull" : "full"); b.setAttribute("aria-label", on ? "Thoát toàn màn hình" : "Toàn màn hình"); };

  const off = new AbortController(), o = { signal: off.signal };
  addEventListener("resize", fit, o); addEventListener("hashchange", sync, o); addEventListener("keydown", onKey, o);
  addEventListener("pointerdown", onDown, o); addEventListener("pointerup", onUp, o); addEventListener("pointercancel", () => { start = null; }, o); addEventListener("pointermove", onMove, { ...o, passive: true });
  document.addEventListener("fullscreenchange", onFull, o); app.addEventListener("click", onClick, o); black.addEventListener("click", () => setBlack(false), o);
  document.addEventListener("visibilitychange", () => (document.hidden ? gsap.globalTimeline.pause() : gsap.globalTimeline.resume()), o);
  overview.addEventListener("close", () => main.focus({ preventScroll: true }), o);
  fit(); setAuto(auto, false); addEventListener("load", fit, o); const unpace = pace.on(fit);
  Promise.race([warm(), new Promise((r) => setTimeout(r, 8000))]).catch(() => {}).then(() => { if (off.signal.aborted) return; open = true; closeBoot(); sync(); watch(); wake(); });
  return { go, dispose: () => { off.abort(); unpace(); timeline?.kill(); turn?.kill(); guard?.kill(); views.get(now)?.leave?.(); studio?.dispose(); app.innerHTML = ""; }, numberOf };
}
export type StageApi = ReturnType<typeof createStage>;

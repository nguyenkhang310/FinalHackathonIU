/** Video quay từ web thật, chiếu trên màn hình máy tính hoặc điện thoại 3D. Các bước bên trái chạy theo video. */
import gsap from "gsap";
import { flat, type Slide } from "../content.ts";
import { enterSide, runSteps, side, steps } from "../kit.ts";
import { arrive } from "../motion.ts";
import { studio, type Pose } from "../studio/index.ts";
import type { Box } from "../studio/screen.ts";
import { $, clamp, el, esc, icon, still, url } from "../ui.ts";
import type { Build, View } from "../view.ts";

/** Phim quay 60 hình mỗi giây nên phải chiếu đúng tốc độ: chiếu nhanh 1,25 lần thì màn hình 60 Hz bỏ khung không đều, nhìn giật. */
export const SPEED = 1;
export type Clip = { width: number; height: number; duration: number; sound: boolean; marks: { at: number; look: { at: number; box: number[] }[] }[] };
const FILES = import.meta.glob<Clip>("../data/clips/*.json", { eager: true, import: "default" });
export const clipOf = (name: string) => FILES[`../data/clips/${name}.json`];

export const DESK: Partial<Pose> = { x: 1334, y: 842, rx: 0.12, ry: -0.34, rz: 0.012, s: 1.02 };
const NEAR: Partial<Pose> = { x: 960, y: 1168, z: 4.9, rx: 0.33, s: 1.46, sway: 0.25 };
const HAND: Partial<Pose> = { x: 1345, y: 588, rx: 0.04, ry: -0.34, rz: 0.05, s: 1.24 }, HAND_NEAR: Partial<Pose> = { x: 960, y: 540, z: 1.2, s: 1.52, sway: 0.25 };

/** Khung nhìn của máy quay: đúng tỷ lệ màn hình, ôm lấy chỗ đang nói tới, không ra ngoài mép. */
const frame = (b: number[]): Box => {
  const w = b[2] - b[0], h = b[3] - b[1], k = clamp(Math.max(w, h * 0.86) * 1.04, 0.56, 1);
  return [clamp((b[0] + b[2]) / 2 - k / 2, 0, 1 - k), clamp((b[1] + b[3]) / 2 - k / 2, 0, 1 - k), k, k];
};

export function film(s: Slide): View {
  const clip = clipOf(s.clip!)!, phone = s.device === "phone", name = phone ? "phone" : "laptop";
  // Sang đoạn mới mà không dặn nhìn vào đâu thì máy quay lùi ra thấy cả màn hình.
  const looks = clip.marks.flatMap((m) => [{ at: m.at, box: [0, 0, 1, 1] }, ...m.look]), ends = clip.marks.map((_m, i) => clip.marks[i + 1]?.at ?? clip.duration);
  const label = `Video: ${flat(s.title)}`;
  const node = el(`<section class="${phone ? "is-phone" : ""}">${side(s, `${steps(s.steps!, "Các đoạn của video")}
    <div class="ctl" role="group" aria-label="Điều khiển video"><button data-v="play" aria-label="Dừng video" title="Dừng hoặc chạy (K)">${icon("pause", 26)}</button>${clip.sound ? `<button data-v="sound" aria-label="Bật tiếng" aria-pressed="false" title="Bật hoặc tắt tiếng (M)">${icon("mute", 26)}</button>` : ""}<button data-v="zoom" aria-label="Phóng to" aria-pressed="false" title="Phóng to (Z)">${icon("zoom", 26)}</button></div>`)}
    <div class="flat"><video muted loop playsinline preload="none" poster="${url(`media/${s.clip}.webp`)}" width="${clip.width}" height="${clip.height}" aria-label="${esc(label)}"><source src="${url(`media/${s.clip}.mp4`)}" type="video/mp4" /></video></div>
    <button class="hit" aria-label="Phóng to hoặc thu nhỏ máy đang chiếu video" tabindex="-1"></button>
  </section>`);
  const video = $<HTMLVideoElement>(node, "video"), play = $<HTMLButtonElement>(node, "[data-v=play]"), sound = node.querySelector<HTMLButtonElement>("[data-v=sound]"), zoom = $<HTMLButtonElement>(node, "[data-v=zoom]"), hit = $<HTMLButtonElement>(node, ".hit");
  // Khung hình đầu của video, tải sẵn khi dựng trang: sang trang là lên màn hình ngay, không còn hình của video trước.
  const poster = new Image(); poster.decoding = "async"; poster.src = url(`media/${s.clip}${still() ? "" : "-dau"}.webp`);
  const eye = { x: 0, y: 0, k: 1 }; let on = false, wide = false, ready = false, told = false, finish = () => {};
  const stage = () => node.closest<HTMLElement>(".stage");

  const run = runSteps(node, () => {});
  /** Mỗi khung hình: bước nào đang chạy, máy quay đang nhìn vào đâu. */
  const tick = () => {
    if (!on) return;
    const t = video.currentTime; let i = 0;
    // Video tự quay lại từ đầu, nên báo hết một lượt ngay trước lúc đó.
    if (t > clip.duration - 0.3) { if (!told) { told = true; finish(); } } else if (t < 1) told = false;
    while (i < clip.marks.length - 1 && t >= clip.marks[i + 1].at - 0.02) i++;
    run.set(i, clamp((t - clip.marks[i].at) / Math.max(0.1, ends[i] - clip.marks[i].at)));
    if (!studio || phone) return;
    let b: number[] = [0, 0, 1, 1]; for (const l of looks) if (t >= l.at) b = l.box;
    const [x, y, k] = wide ? [0, 0, 1] : frame(b), f = still() ? 1 : 1 - Math.exp(-gsap.ticker.deltaRatio(60) / 34);
    eye.x += (x - eye.x) * f; eye.y += (y - eye.y) * f; eye.k += (k - eye.k) * f;
    if (ready) studio.laptop.screen.look([eye.x, eye.y, eye.k, eye.k]);
  };
  const sign = () => { const stop = video.paused; play.innerHTML = icon(stop ? "play" : "pause", 26); play.setAttribute("aria-label", stop ? "Chạy video" : "Dừng video"); };
  /** Chỉ tải video khi người xem dừng ở trang này. Lướt qua mà vẫn tải thì nghẽn mạng, tải lại trang phải chờ. */
  const fetchIt = () => { if (video.preload === "auto") return; video.preload = "auto"; video.defaultPlaybackRate = SPEED; video.load(); video.playbackRate = SPEED; };
  const start = () => { fetchIt(); video.play().catch(() => {}); };
  const toggle = () => { video.paused ? start() : video.pause(); };
  const mute = () => { if (!sound) return; video.muted = !video.muted; sound.innerHTML = icon(video.muted ? "mute" : "sound", 26); sound.setAttribute("aria-pressed", String(!video.muted)); sound.setAttribute("aria-label", video.muted ? "Bật tiếng" : "Tắt tiếng"); };
  const pose = () => (phone ? (wide ? HAND_NEAR : HAND) : wide ? NEAR : DESK);
  const grow = (want = !wide) => { wide = want; stage()?.classList.toggle("wide", wide); zoom.setAttribute("aria-pressed", String(wide)); studio?.to(name, pose(), 1.15, "expo.inOut"); };
  play.onclick = toggle; if (sound) sound.onclick = mute; zoom.onclick = () => grow(); hit.onclick = () => grow();
  video.onplay = video.onpause = sign;
  // Chỉ đưa video lên màn hình 3D khi đã có khung hình đầu, trước đó để ảnh chờ.
  const screen = () => (phone ? studio!.phone.screen : studio!.laptop.screen);
  video.addEventListener("timeupdate", () => { if (on && studio && !ready && video.readyState >= 2 && video.currentTime > 0.02) { ready = true; studio.show(screen(), video, [eye.x, eye.y, eye.k, eye.k], 0.35); } });
  run.pick = (i) => { fetchIt(); video.currentTime = clip.marks[i].at + 0.03; start(); };

  return {
    el: node, uses: phone ? ["phone"] : ["laptop"],
    enter(tl, { done }) {
      finish = done; told = false;
      const quick = still(); on = true; ready = false; wide = false; Object.assign(eye, { x: 0, y: 0, k: 1 });
      if (quick) fetchIt();
      enterSide(tl, node); run.set(0, 0); gsap.ticker.add(tick); sign(); zoom.setAttribute("aria-pressed", "false");
      if (studio) {
        poster.decode().then(() => { if (on && !ready) studio?.show(screen(), poster, [0, 0, 1, 1], 0.18); }, () => {});
        studio.to(name, pose(), 1.5, "expo.out");
      } else arrive(tl, $(node, ".flat"), 0.1, { x: 120 });
      if (!quick) tl.call(start, [], 0.35);
    },
    leave() { on = false; video.pause(); setTimeout(() => { if (!on) { video.preload = "none"; video.load(); } }, 400); if (!video.muted) mute(); gsap.ticker.remove(tick); stage()?.classList.remove("wide"); wide = false; },
    prime: () => { if (!still()) fetchIt(); },
    held: () => wide || (!still() && ready && video.paused),
    key(k: string) {
      if (k === "k") toggle(); else if (k === "z") grow(); else if (k === "m" && sound) mute(); else if (k === "Escape" && wide) grow(false); else return run.key(k);
      return true;
    },
  };
}
export const filmBuild: Build = film;

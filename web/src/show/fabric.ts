// Cloth drawn in code: one small tile of twill per colour.
import {
  CanvasTexture,
  RepeatWrapping,
  SRGBColorSpace,
  Color,
  type Texture,
} from "three";

export type Swatch = {
  id: string;
  name: string;
  warp: string;
  weft: string;
  thread: string;
};
export const swatches: Swatch[] = [
  {
    id: "denim",
    name: "Denim",
    warp: "#1c3866",
    weft: "#5b7299",
    thread: "#d79a4a",
  },
  {
    id: "kaki",
    name: "Kaki",
    warp: "#b99a6b",
    weft: "#d3b98f",
    thread: "#7d6238",
  },
  {
    id: "linen",
    name: "Mộc",
    warp: "#e6dcc8",
    weft: "#d6c8ad",
    thread: "#a08a63",
  },
  {
    id: "black",
    name: "Đen",
    warp: "#24262c",
    weft: "#474b54",
    thread: "#8d93a0",
  },
];
/** The wrong side shows more of the weft and is paler. */
export const wrongSide = (s: Swatch) =>
  new Color(s.weft).lerp(new Color("#ffffff"), 0.16);
/** Shader parts that all cloth shares. `p` is a place on the cloth in metres,
 * x along the roll. */
export const clothNoise = `
float dot2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float soft(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(dot2(i), dot2(i + vec2(1, 0)), f.x), mix(dot2(i + vec2(0, 1)), dot2(i + vec2(1, 1)), f.x), f.y);
}
// Uneven yarn: streaks along the warp, finer and finer. Too fine ones fade far away.
float yarn(vec2 p) {
  float px = max(fwidth(p.x), fwidth(p.y));
  float a = soft(p * vec2(5., 34.)) - .5;
  float b = soft(p * vec2(14., 170.)) - .5;
  float c = soft(p * vec2(30., 620.) + 7.) - .5;
  return a * .3 + b * .7 * smoothstep(.008, .002, px) + c * .95 * smoothstep(.0024, .0006, px);
}
// The surface seen from the slope of a height in metres.
vec3 bent(vec3 n, vec3 at, float h, float side) {
  vec3 dx = dFdx(at), dy = dFdy(at);
  vec3 a = cross(dy, n), b = cross(n, dx);
  float d = dot(dx, a) * side;
  vec3 g = sign(d) * (dFdx(h) * a + dFdy(h) * b);
  return normalize(abs(d) * n - g);
}`;
const parts = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!] as const;
}
function wrap(c: HTMLCanvasElement, colour = true): Texture {
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  if (colour) t.colorSpace = SRGBColorSpace;
  return t;
}
const made = new Map<string, { map: Texture; bump: Texture }>();
export function weave(s: Swatch) {
  const old = made.get(s.id);
  if (old) return old;
  const size = 512,
    threads = 56,
    pitch = size / threads;
  const [a, ga] = canvas(size, size),
    [b, gb] = canvas(size, size);
  const ia = ga.createImageData(size, size),
    ib = gb.createImageData(size, size);
  let seed = 5;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const shade = Array.from(
    { length: threads * 2 },
    () => 0.88 + 0.24 * random(),
  );
  const warp = parts(s.warp),
    weft = parts(s.weft);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = Math.floor(x / pitch) % threads,
        j = Math.floor(y / pitch) % threads;
      // A 3/1 twill: the warp passes over three threads, then under one.
      const over = (i + j) % 4 !== 0;
      const u = (x / pitch) % 1,
        v = (y / pitch) % 1;
      const across = over ? u : v,
        run = over ? (((i + j) % 4) - 1 + v) / 3 : u;
      const dip = Math.sqrt(
        Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, run)))),
      );
      const height = Math.sin(Math.PI * across) * (0.55 + 0.45 * dip);
      const k =
        (0.62 + 0.5 * height) *
        shade[over ? i : threads + j] *
        (0.95 + 0.1 * random());
      const c = over ? warp : weft,
        at = (y * size + x) * 4;
      for (let q = 0; q < 3; q++) {
        ia.data[at + q] = c[q] * k;
        ib.data[at + q] = 255 * height;
      }
      ia.data[at + 3] = ib.data[at + 3] = 255;
    }
  ga.putImageData(ia, 0, 0);
  gb.putImageData(ib, 0, 0);
  const out = { map: wrap(a), bump: wrap(b, false) };
  made.set(s.id, out);
  return out;
}
/** Laminate of a cutting table with rows of air holes, 40 cm a side. */
export function laminate(): Texture {
  const n = 1024,
    [c, g] = canvas(n, n);
  g.fillStyle = "#dcdbd5";
  g.fillRect(0, 0, n, n);
  let seed = 11;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 900; i++) {
    g.globalAlpha = 0.03 + 0.05 * random();
    g.strokeStyle = random() < 0.6 ? "#a8a69c" : "#ffffff";
    g.lineWidth = 0.6 + random();
    const x = random() * n,
      y = random() * n,
      a = random() * 0.5 - 0.25,
      l = 20 + random() * 130;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + l * Math.cos(a), y + l * Math.sin(a));
    g.stroke();
  }
  g.globalAlpha = 1;
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 8; j++) {
      const x = (i + 0.5) * 128,
        y = (j + 0.5) * 128;
      g.fillStyle = "#c3c2bb";
      g.beginPath();
      g.arc(x, y, 6.5, 0, 7);
      g.fill();
      g.fillStyle = "#4e5154";
      g.beginPath();
      g.arc(x, y, 4, 0, 7);
      g.fill();
    }
  return wrap(c);
}
/** A steel tape measure along the edge of the table. */
export function ruler(length: number): Texture {
  const w = 4096,
    h = 64,
    [c, g] = canvas(w, h),
    px = w / length;
  g.fillStyle = "#d8b23a";
  g.fillRect(0, 0, w, h);
  g.strokeStyle = g.fillStyle = "#1d1f22";
  g.font = "700 30px Arial, sans-serif";
  for (let i = 0; i * 0.05 <= length + 1e-6; i++) {
    const x = Math.min(w - 2, Math.max(2, i * 0.05 * px)),
      big = i % 20 === 0,
      ten = i % 2 === 0;
    g.lineWidth = big ? 5 : 2;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, big ? 64 : ten ? 26 : 15);
    g.stroke();
    if (!big) continue;
    const end = x > w - 70;
    g.textAlign = end ? "right" : "left";
    g.fillText(i / 20 + "m", x + (end ? -8 : 8), 56);
  }
  return wrap(c);
}

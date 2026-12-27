/** Màu cỡ, vân denim và dáng mảnh rập dùng chung cho nền, biểu đồ và tấm vải 3D. */
export const SIZE: Record<string, string> = { S: "#a9d3f5", M: "#f5ad47", L: "#24786a", XL: "#6b3fa0" };
export const SIZE_INK: Record<string, string> = { S: "#0d1a33", M: "#0d1a33", L: "#fff", XL: "#fff" };

/** Vải denim dệt chéo, vẽ một lần rồi dùng làm ảnh nền lặp lại. */
export function denim(base = "#27477c", light = "rgba(170,200,245,.2)", dark = "rgba(4,12,34,.3)") {
  const n = 256, c = document.createElement("canvas"); c.width = c.height = n; const g = c.getContext("2d")!;
  g.fillStyle = base; g.fillRect(0, 0, n, n);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  g.lineWidth = 1.5;
  for (let k = -n; k < n * 2; k += 4) for (let y = 0; y < n; y += 8) { const v = rnd(); g.strokeStyle = v > 0.5 ? light : dark; g.globalAlpha = 0.35 + v * 0.5; g.beginPath(); g.moveTo(k + y, y); g.lineTo(k + y + 8, y + 8); g.stroke(); }
  g.globalAlpha = 1;
  for (let i = 0; i < 900; i++) { g.fillStyle = rnd() > 0.5 ? "rgba(255,255,255,.05)" : "rgba(0,6,24,.08)"; g.fillRect(rnd() * n, rnd() * n, 1 + rnd() * 2, 1 + rnd() * 5); }
  return c;
}
let sheet: string | null = null;
export const denimUrl = () => (sheet ??= denim().toDataURL("image/png"));
export const outline = (v: number[][], k = 1, dx = 0, dy = 0) => `M${v.map(([x, y]) => `${(dx + x * k).toFixed(1)} ${(dy - y * k).toFixed(1)}`).join("L")}Z`;

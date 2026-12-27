/** Hình khối dùng chung: tấm bo góc, tấm dày bo góc, bóng đổ mềm, mặt vẽ bằng canvas. */
import { CanvasTexture, ExtrudeGeometry, LinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry, Shape, ShapeGeometry, SRGBColorSpace } from "three";

export function rounded(w: number, h: number, r: number) {
  const s = new Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}
/** Tấm phẳng bo góc, tọa độ ảnh trải đủ 0..1. */
export function plate(w: number, h: number, r: number) {
  const g = new ShapeGeometry(rounded(w, h, r), 16), p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5);
  return g;
}
/** Tấm dày bo góc, mặt trước ở z = 0, dày về phía sau. */
export function slab(w: number, h: number, r: number, depth: number, bevel: number) {
  const g = new ExtrudeGeometry(rounded(w - bevel * 2, h - bevel * 2, Math.max(0.01, r - bevel)), { depth: depth - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 5, curveSegments: 20 });
  return g.translate(0, 0, -depth + bevel);
}
export function painted(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h; draw(canvas.getContext("2d")!);
  const t = new CanvasTexture(canvas); t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
  return t;
}
/** Bóng đổ mềm, nằm trên một tấm phẳng. */
export function shade(w: number, h: number, alpha: number, color = "20,26,48", soft = 0.5) {
  const t = painted(256, 256, (c) => {
    const n = 26; c.clearRect(0, 0, 256, 256); c.fillStyle = `rgba(${color},${(alpha / n) * 1.9})`;
    for (let i = 0; i < n; i++) { const m = 128 * soft * (i / n), r = Math.max(4, 90 * soft * (1 - i / n) + 10); c.beginPath(); c.roundRect(m, m, 256 - m * 2, 256 - m * 2, r); c.fill(); }
  });
  t.minFilter = LinearFilter; t.generateMipmaps = false;
  return new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false }));
}

// One garment that puts itself together: every piece leaves the table, stands
// up in front of its place and bends into it.
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Quaternion,
  Raycaster,
  RepeatWrapping,
  Sphere,
  Vector3,
} from "three";
import { smooth, type Garment, type P3, type Part } from "./garment";
import { net, thin, tile } from "./parts";
import type { XY } from "../domain";
import { clothNoise, weave, wrongSide, type Swatch } from "./fabric";

/** Where a piece lies on the table: its middle, and turned by 180° or not. */
export type Start = { at: Vector3; turned: boolean };
type Piece = {
  from: number;
  to: number;
  /** Which piece of the kit. */
  at: number;
  begin: number;
  q0: Quaternion;
  o0: Vector3;
  q1: Quaternion;
  o1: Vector3;
  out: Vector3;
  /** -1 when the piece is worn the other way round than it lies. */
  side: number;
  /** Hangs on the board beside the garment. */
  loose: boolean;
  /** How far it leaves its place when the garment is taken apart. */
  far: Vector3;
  state: number;
};
const share = 0.36;

/** One stitch and the gap after it, in millimetres. */
const stitchLong = 3.4;
let dash: CanvasTexture | null = null;
function dashes() {
  if (dash) return dash;
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 8;
  const g = c.getContext("2d")!;
  const shade = g.createLinearGradient(0, 0, 26, 0);
  shade.addColorStop(0, "#b9b9b9");
  shade.addColorStop(0.5, "#ffffff");
  shade.addColorStop(1, "#b9b9b9");
  g.fillStyle = shade;
  g.fillRect(1, 0, 25, 8);
  dash = new CanvasTexture(c);
  dash.wrapS = RepeatWrapping;
  dash.anisotropy = 8;
  return dash;
}
/** Two rows of thread beside the edge of a part, bent together with it. */
function stitch(
  part: Part,
  add: (x: number, y: number, at: number[], u: number, v: number) => number,
  index: number[],
  side: number,
) {
  let v = thin(part.v, 0.6);
  const area = v.reduce((s, [x, y], i) => {
    const [a, b] = v[(i + 1) % v.length];
    return s + x * b - y * a;
  }, 0);
  if (area < 0) v = [...v].reverse();
  const small = Math.abs(area) / 2 < 9000,
    n = v.length;
  // The corner of a parallel line lies on the line that halves the angle.
  const inside = (d: number): XY[] =>
    v.map((p, i) => {
      const a = v[(i + n - 1) % n],
        b = v[(i + 1) % n];
      const la = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1,
        lb = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
      const na = [-(p[1] - a[1]) / la, (p[0] - a[0]) / la],
        nb = [-(b[1] - p[1]) / lb, (b[0] - p[0]) / lb];
      const k = Math.max(0.35, 1 + na[0] * nb[0] + na[1] * nb[1]);
      return [
        p[0] + ((na[0] + nb[0]) / k) * d,
        p[1] + ((na[1] + nb[1]) / k) * d,
      ];
    });
  const lifted = (p: XY): number[] => {
    // A little above the cloth, on its right side.
    const e = 2,
      o = part.wrap(p),
      a = part.wrap([p[0] + e, p[1]]),
      b = part.wrap([p[0], p[1] + e]);
    const u = a.map((x, i) => x - o[i]),
      w = b.map((x, i) => x - o[i]);
    const m: P3 = [
        u[1] * w[2] - u[2] * w[1],
        u[2] * w[0] - u[0] * w[2],
        u[0] * w[1] - u[1] * w[0],
      ],
      l = Math.hypot(...m) || 1;
    return o.map((x, i) => (x + (m[i] / l) * 0.7 * side) / 1000);
  };
  for (const d of small ? [4] : [4, 10]) {
    const p = inside(d - 0.6),
      q = inside(d + 0.6);
    let way = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n,
        long = Math.hypot(p[j][0] - p[i][0], p[j][1] - p[i][1]);
      // Skip what turned over at a sharp corner.
      if (
        (p[j][0] - p[i][0]) * (v[j][0] - v[i][0]) +
          (p[j][1] - p[i][1]) * (v[j][1] - v[i][1]) <=
        0
      )
        continue;
      const parts = Math.max(1, Math.ceil(long / 9));
      let last: [number, number] | null = null;
      for (let k = 0; k <= parts; k++) {
        const f = k / parts;
        const at = (r: XY[]): XY => [
          r[i][0] + (r[j][0] - r[i][0]) * f,
          r[i][1] + (r[j][1] - r[i][1]) * f,
        ];
        const a = at(p),
          b = at(q);
        if (part.sewn && !part.sewn(a)) {
          last = null;
          continue;
        }
        const t = (way + long * f) / stitchLong;
        const now: [number, number] = [
          add(...a, lifted(a), t, 0),
          add(...b, lifted(b), t, 1),
        ];
        if (last) index.push(last[0], now[0], last[1], last[1], now[0], now[1]);
        last = now;
      }
      way += long;
    }
  }
}

/** 1 when the drawn side of a bent part looks away from the body, else -1. */
function outside(p: number[][], index: number[], middle: Vector3) {
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    n = new Vector3();
  let round = 0,
    deep = 0,
    all = 0;
  for (let k = 0; k < index.length; k += 3) {
    a.fromArray(p[index[k]]);
    b.fromArray(p[index[k + 1]]).sub(a);
    c.fromArray(p[index[k + 2]]).sub(a);
    n.crossVectors(b, c);
    // A shell that bulges outwards looks away from its own middle.
    round += n.dot(a.sub(middle));
    deep += n.z;
    all += n.length();
  }
  // Parts that are nearly flat lie on the front or on the back.
  return (
    Math.sign(Math.abs(round) > all * 0.012 ? round : deep * middle.z) || 1
  );
}

export class Body {
  readonly group = new Group();
  /** Only the garment turns. Small parts stay beside it. */
  readonly turn = new Group();
  /** The board and what hangs on it. It is pushed away at the end. */
  readonly side = new Group();
  /** The dress form and its stand. */
  readonly form = new Group();
  /** A small table under a bag. It does not turn. */
  readonly desk = new Group();
  private look = {
    uWorn: { value: 0 },
    uHot: { value: -1 },
    uBack: { value: new Color() },
  };
  /** Things of the stage that go away with this garment. */
  readonly extra: { dispose(): void }[] = [];
  private pieces: Piece[] = [];
  private flat!: Float32Array;
  private goal!: Float32Array;
  private bent!: Float32Array;
  private position!: BufferAttribute;
  private normal!: BufferAttribute;
  private solid!: MeshPhysicalMaterial;
  private thread!: MeshStandardMaterial;
  private brass!: MeshStandardMaterial;
  private meshes: Mesh[] = [];
  private solids: Mesh[] = [];
  /** The cloth under the parts. It comes when they are all in place. */
  private lining = new Group();
  /** Rows of stitches and buttons that come last. */
  private trims = new Group();
  private last = -1;

  constructor(
    readonly garment: Garment,
    /** Position of the garment on the floor. */
    private place: Vector3,
    private start: (at: number) => Start,
    readonly main: boolean,
    private fine: number,
  ) {
    this.group.position.copy(place);
    this.group.visible = false;
  }
  /** Builds the garment part by part, so that a film can run meanwhile. */
  *make(): Generator<void, void> {
    const { garment, place, start, main, fine } = this;
    const flat: number[] = [],
      goal: number[] = [],
      uv: number[] = [],
      worn: number[] = [],
      spot: number[] = [],
      which: number[] = [],
      solid: number[] = [],
      loose: number[] = [],
      seams: number[] = [],
      pinned: number[] = [];
    const parts = garment.parts.filter((p) => main || !p.loose);
    const last = Math.max(...parts.map((p) => p.step)) || 1;
    // Seen from the front, a kit laid out as a board is wide and low in detail.
    const longest = garment.kind === "flat" ? 120 : fine;
    for (const part of parts) {
      const n = net(part.v, part.loose ? 120 : longest),
        from = flat.length / 3;
      let cx = 0,
        cy = 0;
      for (const [x, y] of n.p) {
        cx += x / n.p.length;
        cy += y / n.p.length;
      }
      const target = n.p.map((p) => part.wrap(p).map((c) => c / 1000));
      const middle = new Vector3();
      const put = (
        x: number,
        y: number,
        at: number[],
        u: number,
        v: number,
        edge = 0,
      ) => {
        // Where the cloth creases, and where a seam pulls at it.
        let fold = part.loose || garment.kind === "flat" ? 0 : 0.16;
        if (fold)
          for (const [h, reach, much] of garment.folds)
            fold += much * Math.exp(-(((at[1] * 1000 - h) / reach) ** 2));
        spot.push(at[0] + at[2], at[1], fold, edge);
        flat.push((x - cx) / 1000, 0, -(y - cy) / 1000);
        goal.push(...at);
        uv.push(u, v);
        worn.push(part.worn?.([x, y]) ?? 0);
        which.push(part.at);
      };
      n.p.forEach(([x, y], i) => {
        put(
          x,
          y,
          target[i],
          x / 1000 / tile,
          y / 1000 / tile,
          !part.loose && n.edge[i] < 1 ? 1 : 0,
        );
        middle.add(new Vector3(...target[i]));
      });
      middle.divideScalar(n.p.length);
      const side =
        part.loose || garment.kind === "flat"
          ? 1
          : outside(target, n.index, middle);
      const into = part.loose ? loose : solid;
      for (let k = 0; k < n.index.length; k += 3) {
        const [a, b, c] = n.index.slice(k, k + 3);
        into.push(
          from + a,
          ...(side > 0 ? [from + b, from + c] : [from + c, from + b]),
        );
      }
      stitch(
        part,
        (x, y, at, u, v) => {
          put(x, y, at, u, v);
          return flat.length / 3 - 1;
        },
        part.loose || garment.kind === "flat" ? pinned : seams,
        side,
      );
      const to = flat.length / 3;
      // The flat piece stands where it looks most like its bent self.
      const up = new Vector3(),
        across = new Vector3();
      n.p.forEach(([x, y], i) => {
        const d = new Vector3(...target[i]).sub(middle);
        up.addScaledVector(d, x - cx);
        across.addScaledVector(d, y - cy);
      });
      up.normalize();
      across.addScaledVector(up, -across.dot(up)).normalize();
      const out = up.clone().cross(across).normalize();
      if (out.lengthSq() < 0.5) out.set(0, 0, 1);
      const q1 = new Quaternion().setFromRotationMatrix(
        new Matrix4().makeBasis(up, out, across.clone().negate()),
      );
      const s = start(part.at);
      this.pieces.push({
        from,
        to,
        at: part.at,
        begin: ((1 - share) * part.step) / last,
        q0: new Quaternion().setFromAxisAngle(
          new Vector3(0, 1, 0),
          s.turned ? Math.PI : 0,
        ),
        o0: s.at.clone().sub(place),
        q1,
        o1: middle,
        out: out.clone().multiplyScalar(side),
        side,
        loose: !!part.loose,
        far: new Vector3(),
        state: -1,
      });
      yield;
    }
    // Taken apart, large parts stay near and small ones go further out, so
    // that nothing hides behind something else.
    const reach = this.pieces.map((p) => {
      let r = 0;
      for (let i = p.from; i < p.to; i++)
        r = Math.max(r, Math.hypot(flat[i * 3], flat[i * 3 + 2]));
      return r;
    });
    const widest = Math.max(...reach),
      heart = new Vector3(0, garment.height / 2000, 0);
    this.pieces.forEach((p, i) => {
      if (p.loose || garment.kind === "flat") return;
      p.far
        .copy(p.out)
        .multiplyScalar(0.24 + 0.34 * (1 - reach[i] / widest))
        .add(
          p.o1
            .clone()
            .sub(heart)
            .multiply(new Vector3(1.5, 0.5, 0.9)),
        );
    });
    this.flat = new Float32Array(flat);
    this.goal = new Float32Array(goal);
    const shape = new BufferGeometry();
    shape.setAttribute("position", new BufferAttribute(this.goal.slice(), 3));
    shape.setIndex([...solid, ...loose, ...seams, ...pinned]);
    shape.computeVertexNormals();
    this.bent = (
      (shape.getAttribute("normal") as BufferAttribute).array as Float32Array
    ).slice();
    this.position = shape.getAttribute("position") as BufferAttribute;
    this.normal = shape.getAttribute("normal") as BufferAttribute;
    this.position.setUsage(DynamicDrawUsage);
    this.normal.setUsage(DynamicDrawUsage);
    shape.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
    shape.setAttribute("aSpot", new BufferAttribute(new Float32Array(spot), 4));
    shape.setAttribute("aWorn", new BufferAttribute(new Float32Array(worn), 1));
    shape.setAttribute(
      "aPart",
      new BufferAttribute(new Float32Array(which), 1),
    );
    // Points move all the time. One wide ball saves measuring them.
    const ball = new Sphere(new Vector3(), 20);

    this.solid = this.cloth();
    this.thread = new MeshStandardMaterial({
      roughness: 0.7,
      side: DoubleSide,
      map: dashes(),
      alphaTest: 0.45,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.brass = new MeshStandardMaterial({
      color: "#a9793f",
      roughness: 0.36,
      metalness: 0.95,
    });
    // One set of points, several lists of triangles.
    for (const [index, material, home] of [
      [solid, this.solid, this.turn],
      [seams, this.thread, this.turn],
      [loose, this.solid, this.side],
      [pinned, this.thread, garment.kind === "flat" ? this.turn : this.side],
    ] as const) {
      if (!index.length) continue;
      const g = new BufferGeometry();
      for (const name of [
        "position",
        "normal",
        "uv",
        "aWorn",
        "aSpot",
        "aPart",
      ])
        g.setAttribute(name, shape.getAttribute(name));
      g.setIndex(index);
      g.boundingSphere = ball;
      const mesh = new Mesh(g, material);
      if (material === this.solid) this.solids.push(mesh);
      mesh.receiveShadow = true;
      mesh.castShadow = material !== this.thread;
      mesh.frustumCulled = false;
      home.add(mesh);
      this.meshes.push(mesh);
    }
    this.line();
    this.trim();
    this.turn.add(this.lining, this.trims, this.form);
    this.group.add(this.turn, this.side, this.desk);
    this.group.visible = false;
  }
  private line() {
    for (const rows of this.garment.lining) {
      const n = rows[0].length,
        at = rows.flat().map((p) => p.map((c) => c / 1000)),
        index: number[] = [],
        uv: number[] = [],
        spot: number[] = [];
      rows.forEach((row, i) => {
        let way = 0;
        row.forEach((p, j) => {
          const c = row[Math.max(0, j - 1)];
          way += Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]);
          uv.push(p[1] / 1000 / tile, way / 1000 / tile);
          spot.push((p[0] + p[2]) / 1000, p[1] / 1000, 0.2, 0);
          if (!i || !j) return;
          const b = i * n + j,
            a = b - n;
          index.push(a - 1, a, b - 1, b - 1, a, b);
        });
      });
      const middle = at
        .reduce((m, p) => m.add(new Vector3(...p)), new Vector3())
        .divideScalar(at.length);
      if (outside(at, index, middle) < 0) index.reverse();
      const g = new BufferGeometry(),
        none = new Float32Array(at.length);
      g.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(at.flat()), 3),
      );
      g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
      g.setAttribute("aSpot", new BufferAttribute(new Float32Array(spot), 4));
      g.setAttribute("aWorn", new BufferAttribute(none, 1));
      // It is no piece of the kit, so nothing marks it.
      g.setAttribute(
        "aPart",
        new BufferAttribute(
          none.map(() => -9),
          1,
        ),
      );
      g.setIndex(index);
      g.computeVertexNormals();
      const m = new Mesh(g, this.solid);
      m.receiveShadow = true;
      this.lining.add(m);
      this.meshes.push(m);
    }
  }
  /** Rows of stitches over several pieces, and the buttons. */
  private trim() {
    const { rows, buttons } = this.garment;
    for (const row of rows) {
      const p: number[] = [],
        uv: number[] = [],
        index: number[] = [];
      let way = 0;
      row.forEach((a, i) => {
        const b = row[Math.min(row.length - 1, i + 1)],
          c = row[Math.max(0, i - 1)];
        const dx = b[0] - c[0],
          dy = b[1] - c[1],
          l = Math.hypot(dx, dy) || 1;
        if (i) way += Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]);
        for (const s of [1, -1]) {
          p.push(
            (a[0] - (dy / l) * 0.65 * s) / 1000,
            (a[1] + (dx / l) * 0.65 * s) / 1000,
            a[2] / 1000,
          );
          uv.push(way / stitchLong, s > 0 ? 1 : 0);
        }
        if (i)
          index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
      });
      const g = new BufferGeometry();
      g.setAttribute("position", new BufferAttribute(new Float32Array(p), 3));
      g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
      g.setIndex(index);
      g.computeVertexNormals();
      const m = new Mesh(g, this.thread);
      this.trims.add(m);
      this.meshes.push(m);
    }
    for (const { at, r } of buttons)
      for (const [k, h, d] of [
        [1, 3, 0],
        [0.72, 1.4, 2],
      ]) {
        const m = new Mesh(
          new CylinderGeometry(
            (r * k * 0.9) / 1000,
            (r * k) / 1000,
            h / 1000,
            24,
          ).rotateX(Math.PI / 2),
          this.brass,
        );
        m.position.set(at[0] / 1000, at[1] / 1000, (at[2] + d) / 1000);
        m.castShadow = true;
        this.trims.add(m);
        this.meshes.push(m);
      }
  }
  private cloth() {
    const m = new MeshPhysicalMaterial({
      side: DoubleSide,
      roughness: 0.94,
      sheen: 0.4,
      sheenRoughness: 0.7,
      bumpScale: 0.8,
    });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.look);
      s.vertexShader = s.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nattribute float aWorn;\nattribute float aPart;\nattribute vec4 aSpot;\nuniform float uHot;\nvarying float vHot;\nvarying float vWorn;\nvarying vec4 vSpot;\nvarying vec2 vCloth;",
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>\nvWorn = aWorn;\nvHot = 1. - step(.5, abs(aPart - uHot));\nvSpot = aSpot;\nvCloth = uv * ${tile.toFixed(4)};`,
        );
      s.fragmentShader = s.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
varying float vWorn;
varying float vHot;
varying vec4 vSpot;
varying vec2 vCloth;
uniform float uWorn;
uniform vec3 uBack;
${clothNoise}`,
        )
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
// Uneven dye, longer along the warp, and places that were washed out.
float grain = yarn(vCloth);
diffuseColor.rgb *= 1. + .7 * grain;
// Creases run around the limbs, a little slanted.
vec2 way = vec2(vSpot.x * 7., vSpot.y * 27. + vSpot.x * 9.);
way += 1.5 * vec2(soft(way * .6), soft(way * .6 + 9.));
float ridge = 1. - abs(2. * soft(way) - 1.), fine = 1. - abs(2. * soft(way * 2.3 + 4.) - 1.);
float crease = vSpot.z * (ridge * ridge * .0075 + fine * fine * .0022);
// A seam is thicker and puckers.
float seam = smoothstep(.45, .95, vSpot.w);
float pucker = soft(vCloth * 120.);
float relief = crease + seam * (.0009 + .0011 * pucker);
float worn = vWorn * (.8 + 1.1 * grain) + vSpot.z * .35 * ridge * ridge * ridge + seam * smoothstep(.4, .8, pucker) * .75;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.36, .47, .60), clamp(worn, 0., 1.) * uWorn);
// The wrong side of the cloth is paler.
if (!gl_FrontFacing) diffuseColor.rgb = uBack * (1. + .5 * grain);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1., .33, .03), vHot * .42);`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          "#include <normal_fragment_maps>\nnormal = bent(normal, -vViewPosition, relief, faceDirection);",
        );
    };
    return m;
  }
  dress(s: Swatch) {
    const { map, bump } = weave(s);
    this.solid.map = map;
    this.solid.bumpMap = bump;
    this.solid.sheenColor.set(s.weft);
    this.look.uBack.value.copy(wrongSide(s));
    this.solid.needsUpdate = true;
    this.look.uWorn.value = s.id === "denim" ? 0.62 : 0;
    this.thread.color.set(s.thread);
  }
  /** Pieces already in place. */
  count(t: number) {
    return new Set(
      this.pieces.filter((p) => t >= p.begin + share * 0.98).map((p) => p.at),
    ).size;
  }
  get total() {
    return new Set(this.pieces.map((p) => p.at)).size;
  }
  /** Put every piece where it is at `t`, from 0 on the table to 1 sewn. */
  set(t: number, rise = 0, burst = 0) {
    const key = t + burst * 100;
    if (key === this.last) return;
    for (const m of this.meshes) m.visible = t > 0;
    this.trims.visible = t > 0.97 && burst < 0.01;
    // It grows out of the dress form under the last parts, and goes back into it.
    const grown = smooth(0.8, 1, t) * smooth(0.12, 0, burst);
    this.lining.visible = grown > 0;
    this.lining.scale.set(0.95 + 0.05 * grown, 1, 0.95 + 0.05 * grown);
    this.last = key;
    const p = this.position.array as Float32Array,
      n = this.normal.array as Float32Array;
    const q = new Quaternion(),
      o = new Vector3(),
      v = new Vector3(),
      up = new Vector3();
    let changed = false;
    for (const s of this.pieces) {
      const f = Math.min(1, Math.max(0, (t - s.begin) / share));
      const state = f + (f === 1 && !s.loose ? burst * 100 : 0);
      if (state === s.state) continue;
      s.state = state;
      changed = true;
      if (state === 1) {
        p.set(this.goal.subarray(s.from * 3, s.to * 3), s.from * 3);
        n.set(this.bent.subarray(s.from * 3, s.to * 3), s.from * 3);
        continue;
      }
      const apart = state > 1 ? burst : 0,
        go = smooth(0, 0.72, f),
        bend = smooth(0.5, 1, f) * (1 - 0.72 * apart);
      q.slerpQuaternions(s.q0, s.q1, smooth(0.08, 0.66, f));
      o.lerpVectors(s.o0, s.o1, go);
      o.y += Math.sin(Math.PI * go) * 0.32 + rise * (1 - go);
      if (apart) o.copy(s.o1);
      else o.addScaledVector(s.out, 0.2 * go * (1 - bend));
      up.set(0, s.side, 0).applyQuaternion(q);
      for (let i = s.from * 3; i < s.to * 3; i += 3) {
        v.set(this.flat[i], 0, this.flat[i + 2])
          .applyQuaternion(q)
          .add(o);
        p[i] = v.x + (this.goal[i] - v.x) * bend + s.far.x * apart;
        p[i + 1] = v.y + (this.goal[i + 1] - v.y) * bend + s.far.y * apart;
        p[i + 2] = v.z + (this.goal[i + 2] - v.z) * bend + s.far.z * apart;
        n[i] = up.x + (this.bent[i] - up.x) * bend;
        n[i + 1] = up.y + (this.bent[i + 1] - up.y) * bend;
        n[i + 2] = up.z + (this.bent[i + 2] - up.z) * bend;
      }
    }
    if (!changed) return;
    this.position.needsUpdate = true;
    this.normal.needsUpdate = true;
  }
  /** The part under the pointer, as a number in the kit, or -1. */
  touch(ray: Raycaster) {
    const [hit] = ray.intersectObjects(
      this.solids.filter((m) => m.visible && m.parent?.visible),
      false,
    );
    const at = hit?.face?.a;
    return at === undefined
      ? -1
      : (this.pieces.find((p) => at >= p.from && at < p.to)?.at ?? -1);
  }
  mark(at: number) {
    this.look.uHot.value = at;
  }
  /** Where the parts are now, and how strongly their threads show. */
  threads(t: number, burst: number) {
    return this.pieces.map((s) => {
      const f = Math.min(1, Math.max(0, (t - s.begin) / share)),
        fly = f > 0 && f < 1 ? Math.sin(Math.PI * f) ** 0.6 : 0;
      const to = new Vector3();
      const n = s.to - s.from,
        step = Math.max(1, Math.floor(n / 60)),
        p = this.position.array;
      let k = 0;
      for (let i = s.from; i < s.to; i += step, k++)
        to.add(new Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]));
      to.divideScalar(k);
      (s.loose ? this.side : this.turn).localToWorld(to);
      return {
        at: s.at,
        from: s.o0.clone().add(this.place),
        to,
        show: Math.max(fly, burst),
      };
    });
  }
  dispose() {
    for (const x of this.extra) x.dispose();
    for (const m of this.meshes) m.geometry.dispose();
    // A garment may be dropped before it is finished.
    this.solid?.dispose();
    this.thread?.dispose();
    this.brass?.dispose();
  }
}

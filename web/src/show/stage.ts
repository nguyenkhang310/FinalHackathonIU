// The whole story of one spread in 3D: lay the cloth, draw the marker, cut it,
// look between the plies, take one kit and sew it.
// Everything on the screen follows from one number, the time.
import {
  Box3,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Group,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  OrthographicCamera,
  PCFShadowMap,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  PMREMGenerator,
  Raycaster,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
  type Object3D,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  area,
  sizes,
  tint,
  type Piece,
  type Ratio,
  type Size,
  type XY,
} from "../domain";
import { box, spot } from "../geometry";
import { Body, type Start } from "./body";
import { laminate, ruler, weave, wrongSide, type Swatch } from "./fabric";
import { assemble, smooth, type Garment } from "./garment";
import { blot, Hall, type Files } from "./hall";
import { Backdrop } from "./blur";
import {
  clothSide,
  clothTop,
  lineMaterial,
  trailMaterial,
  plyDepth,
  printed,
  shared,
  wasteTop,
} from "./materials";
import {
  along,
  lay,
  retime,
  tile,
  track,
  type Laid,
  type Put,
  type Steer,
} from "./parts";
import { cutPly, wholePly } from "./plies";
import { Threads } from "./threads";

export type Play = {
  W: number;
  order: Ratio;
  pieces: Piece[];
  items: Put[];
  layers: number;
  /** Products of each size this spread gives. */
  gives: Ratio;
  /** The way of the knife. Without one it goes in a plain zigzag. */
  steer?: Steer | null;
  /** The colour of its moves without cutting. */
  idle?: string;
  /** The line of these moves gets brighter and darker all the time. */
  beats?: boolean;
};
export const phases = [
  ["Trải vải", 10],
  ["Sơ đồ", 4],
  ["Cắt", 14],
  ["Tách lớp", 8],
  ["Lấy bộ", 5],
  ["Ghép", 12],
  ["Thành phẩm", 10],
] as const;
const begins = phases.map((_, i) =>
  phases.slice(0, i).reduce((s, p) => s + p[1], 0),
);
export const total = phases.reduce((s, p) => s + p[1], 0);
export const beginOf = (i: number) => begins[i];
export type View = "auto" | "whole" | "top" | "free";
export type Tick = {
  t: number;
  phase: number;
  playing: boolean;
  view: View;
  /** What the picture shows right now. */
  label: string;
};
export type Hit = {
  index: number;
  item: Put;
  x: number;
  y: number;
} | null;

type Pose = {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  far: number;
};
const blend = (a: Pose, b: Pose, t: number): Pose => {
  const m = (k: keyof Pose) => a[k] + (b[k] - a[k]) * t;
  return {
    x: m("x"),
    y: m("y"),
    z: m("z"),
    yaw: m("yaw"),
    pitch: m("pitch"),
    far: Math.exp(Math.log(a.far) * (1 - t) + Math.log(b.far) * t),
  };
};
const ease = (t: number) => t * t * (3 - 2 * t);
const floor = -0.9;
/** Pixels per point of the screen, and the size of the shadow picture. */
const grades = [
  { sharp: 2, shade: 2048 },
  { sharp: 1.5, shade: 2048 },
  { sharp: 1.15, shade: 1024 },
  { sharp: 0.8, shade: 1024 },
];
/** A piece of a kit, and where it lies if it is on this marker. */
type Taken = { p?: Put; id: string; v: XY[] };

/** A box of cloth whose size changes while it is laid. */
class Slab {
  readonly mesh: Mesh;
  private p = new Float32Array(20 * 3);
  private uv = new Float32Array(20 * 2);
  private shape = new BufferGeometry();
  private old = "";
  constructor(top: MeshStandardMaterial, side: MeshStandardMaterial) {
    const index: number[] = [],
      n: number[] = [];
    const face = [
      [0, 1, 0],
      [0, 0, 1],
      [0, 0, -1],
      [1, 0, 0],
      [-1, 0, 0],
    ];
    face.forEach((f, i) => {
      for (let k = 0; k < 4; k++) n.push(...f);
      index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    });
    this.shape.setAttribute("position", new BufferAttribute(this.p, 3));
    this.shape.setAttribute("uv", new BufferAttribute(this.uv, 2));
    this.shape.setAttribute(
      "normal",
      new BufferAttribute(new Float32Array(n), 3),
    );
    this.shape.setIndex(index);
    this.shape.addGroup(0, 6, 0);
    this.shape.addGroup(6, 24, 1);
    this.mesh = new Mesh(this.shape, [top, side]);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }
  set(x0: number, x1: number, y0: number, y1: number, half: number) {
    this.mesh.visible = x1 - x0 > 1e-4 && y1 - y0 > 1e-6;
    const key = [x0, x1, y0, y1].join();
    if (!this.mesh.visible || key === this.old) return;
    this.old = key;
    const a = -half,
      b = half;
    const q = [
      [x0, y1, b, x1, y1, b, x1, y1, a, x0, y1, a],
      [x0, y0, b, x1, y0, b, x1, y1, b, x0, y1, b],
      [x1, y0, a, x0, y0, a, x0, y1, a, x1, y1, a],
      [x1, y0, b, x1, y0, a, x1, y1, a, x1, y1, b],
      [x0, y0, a, x0, y0, b, x0, y1, b, x0, y1, a],
    ].flat();
    this.p.set(q);
    for (let i = 0; i < 20; i++) {
      this.uv[i * 2] = q[i * 3] / tile;
      this.uv[i * 2 + 1] = q[i * 3 + 2] / tile;
    }
    this.shape.attributes.position.needsUpdate = true;
    this.shape.attributes.uv.needsUpdate = true;
  }
  dispose() {
    this.shape.dispose();
  }
}

export class Stage {
  playing = false;
  speed = 1;
  view: View = "auto";
  /** Opened by hand, 0 to 1. */
  open = 0;
  /** The garment taken apart by hand, 0 to 1. */
  burst = 0;
  private pulled = 0;
  onTick?: (t: Tick) => void;
  onHover?: (h: Hit) => void;
  onKit?: (set: number) => void;
  /** Called after a picture has been drawn. */
  onDrawn?: () => void;
  /** The graphics card dropped this stage. */
  onLost?: () => void;
  lost = false;
  /** The picture and the names over it. They move from page to page. */
  readonly canvas = document.createElement("canvas");
  readonly tags = document.createElement("div");

  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(32, 1, 0.05, 90);
  private sun = new DirectionalLight("#ffffff", 2.4);
  private rim = new DirectionalLight("#9fc2ff", 0.8);
  private look = shared();
  private junk: { dispose(): void }[] = [];
  private stop = new AbortController();
  private size = { w: 1, h: 1 };
  private time = 0;
  private clock = 0;
  private last = 0;
  private request = 0;
  /** A garment that is still being made, and the pieces of it so far. */
  private tailor: Generator<void, void> | null = null;
  private grade = 0;
  private gaps: number[] = [];
  private trial = 0;
  private settled = false;
  private weak = false;
  private dirty = true;
  /** The time was set by hand, so nobody walks to the new place. */
  private skipped = true;
  private fingers = new Map<number, { x: number; y: number }>();
  private moved = false;

  private play!: Play;
  private moves?: Mesh<BufferGeometry, ShaderMaterial>;
  private laid!: Laid;
  private L = 6;
  private W = 1.5;
  private N = 1;
  private ply = 0.0012;
  private kit = -1;
  /** The pieces of the chosen kit, as numbers on the marker. */
  private kitItems: number[] = [];
  private world = new Group();
  private under!: Slab;
  private over!: Slab;
  private caps!: Mesh;
  private walls!: Mesh;
  private lines!: Mesh;
  private sheets!: InstancedMesh;
  private leaves!: InstancedMesh;
  private waste = new Group();
  private spreader = new Group();
  private roll!: Mesh;
  private fall!: Mesh;
  private gantry = new Group();
  private head = new Group();
  private knifeBlade!: Object3D;
  private paper!: Mesh;
  private paperRoll!: Mesh;
  private hall: Hall;
  private back: Backdrop;
  private threads = this.own(new Threads(120));
  private tall = false;
  private bodies: { size: Size; body: Body }[] = [];
  private materials!: ReturnType<Stage["cloths"]>;
  private swatch!: Swatch;
  private sweeps: number[] = [];
  private rate = { a: 1, k: 1 };
  private built: { dispose(): void }[] = [];
  private now: Pose = { x: 0, y: 0, z: 0, yaw: -0.7, pitch: 0.6, far: 14 };
  private goal: Pose = { ...this.now };
  private labels: {
    el: HTMLElement;
    at: Vector3;
    on: () => number;
    y?: () => number;
  }[] = [];

  constructor(
    readonly dark: boolean,
    private calm: boolean,
    files: Files,
  ) {
    const { canvas } = this;
    this.tags.className = "player-tags";
    this.tags.ariaHidden = "true";
    const r = (this.renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance",
    }));
    canvas.addEventListener(
      "webglcontextlost",
      () => {
        this.lost = true;
        this.onLost?.();
      },
      { signal: this.stop.signal },
    );
    // Small machines begin lower. All others go down only when they are slow.
    const gl = r.getContext(),
      info = gl.getExtension("WEBGL_debug_renderer_info"),
      card = String(
        gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
      ),
      soft = /swiftshader|llvmpipe|basic render|software/i.test(card),
      memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
    this.weak =
      soft || memory <= 4 || (navigator.hardwareConcurrency || 8) <= 4;
    this.grade = soft ? grades.length - 1 : this.weak ? 1 : 0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = PCFShadowMap;
    // This curve leaves the colours of the cloth as they are.
    r.toneMapping = NeutralToneMapping;
    r.toneMappingExposure = dark ? 0.82 : 1;
    this.hall = new Hall(files, dark, (x) => this.own(x));
    this.scene.add(this.hall.group);
    // The machines and the cloth are lit by the hall itself.
    const gen = new PMREMGenerator(r),
      env = gen.fromScene(this.hall.mirror(dark ? 0.3 : 1), 0, 0.1, 80, {
        size: 128,
      });
    this.scene.environment = env.texture;
    this.scene.environmentIntensity = dark ? 0.9 : 1.12;
    gen.dispose();
    this.junk.push(env);
    const back = new Color(dark ? "#1a1f27" : "#d5dadb");
    this.back = this.own(new Backdrop(back, dark ? 0.3 : 0.42));
    this.scene.background = this.back.picture;
    this.sun.color.set("#fff3e8");
    this.sun.intensity = dark ? 1.7 : 2.7;
    this.rim.intensity = 0.25;
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.012;
    this.sun.shadow.radius = 3;
    this.scene.add(this.sun, this.sun.target, this.rim, this.rim.target);
    this.scene.add(this.world, this.threads.mesh);
    this.touch();
  }
  /** Begins a visit: the picture goes into `home` and the film to its start. */
  wake(home: HTMLElement) {
    home.append(this.canvas, this.tags);
    this.time = 0;
    this.view = "auto";
    this.open = this.burst = this.pulled = 0;
    this.speed = 1;
    this.playing = false;
    this.skipped = true;
    this.gaps = [];
    this.dirty = true;
    this.last = performance.now();
    this.request ||= requestAnimationFrame(this.loop);
  }
  /** Ends a visit. Everything stays ready for the next one. */
  sleep() {
    cancelAnimationFrame(this.request);
    this.request = 0;
    this.playing = false;
    this.onTick = this.onHover = this.onKit = undefined;
    this.onDrawn = this.onLost = undefined;
    this.hover(null);
    this.fingers.clear();
    this.canvas.remove();
    this.tags.remove();
  }
  get awake() {
    return this.request !== 0;
  }
  private own<T extends { dispose(): void }>(x: T) {
    this.junk.push(x);
    return x;
  }
  private mine<T extends { dispose(): void }>(x: T) {
    this.built.push(x);
    return x;
  }

  // --- Building
  private cloths() {
    const u = this.look;
    return {
      sheet: this.own(clothTop(u, "sheet")),
      side: this.own(clothSide(u, false)),
      cap: this.own(clothTop(u, "piece")),
      ply: this.own(clothTop(u, "ply")),
      shadow: this.own(plyDepth(u)),
      wall: this.own(clothSide(u, true)),
      line: this.own(lineMaterial()),
    };
  }
  load(play: Play, swatch: Swatch, kit: number) {
    const old = this.play as Play | undefined;
    if (
      old &&
      old.items === play.items &&
      old.pieces === play.pieces &&
      old.W === play.W &&
      old.layers === play.layers &&
      JSON.stringify(old.gives) === JSON.stringify(play.gives)
    ) {
      // The same table as last time, perhaps with another way of the knife.
      if (old.steer !== play.steer || old.idle !== play.idle) {
        this.play = play;
        const { outlines } = this.laid;
        const next = track(
          play.items,
          outlines,
          this.L * 1000,
          play.W,
          play.steer,
        );
        this.laid = { ...this.laid, ...next };
        retime(this.laid);
        this.lines.geometry = this.mine(next.lines);
        this.drive();
        this.trail();
        this.dirty = true;
      }
      this.wear(swatch);
      this.choose(kit);
      return;
    }
    this.clear();
    this.play = play;
    this.materials ??= this.cloths();
    this.W = play.W / 1000;
    this.N = Math.max(1, play.layers);
    const long = Math.max(...play.items.map((p) => box(p.vertices).x1));
    this.L = long / 1000;
    this.ply = Math.min(0.0013, 0.11 / this.N);
    this.laid = lay(play.items, long, play.W, play.steer);
    const { caps, walls, lines } = this.laid;
    [caps, walls, lines].forEach((g) => this.mine(g));
    this.look.uPly.value = this.ply;
    this.look.uHigh.value = this.high;

    const m = this.materials;
    this.under = this.mine(new Slab(m.sheet, m.side));
    this.over = this.mine(new Slab(m.sheet, m.side));
    this.caps = new Mesh(caps, m.cap);
    this.walls = new Mesh(walls, m.wall);
    this.lines = new Mesh(lines, m.line);
    this.lines.renderOrder = 3;
    this.lines.position.y = this.high + 0.0012;
    m.line.uniforms.uHalf.value = this.L / 2;
    this.look.uFan.value = this.fan;
    this.look.uCorner.value.set(-this.L / 2, this.W / 2);
    this.caps.receiveShadow = true;
    this.caps.castShadow = true;
    // Plies that hang apart are sheets of their own, before and after the cut.
    this.sheets = new InstancedMesh(
      this.mine(wholePly(long, play.W)),
      m.ply,
      this.fan,
    );
    this.leaves = new InstancedMesh(
      this.mine(
        cutPly(this.laid, play.items, long, play.W, this.weak ? 2500 : 6000),
      ),
      m.ply,
      this.fan,
    );
    for (const o of [this.sheets, this.leaves]) {
      o.castShadow = o.receiveShadow = true;
      o.customDepthMaterial = m.shadow;
    }
    this.mine(this.sheets);
    this.mine(this.leaves);
    for (const o of [
      this.caps,
      this.walls,
      this.lines,
      this.sheets,
      this.leaves,
    ])
      o.frustumCulled = false;
    this.skeleton();
    this.world.add(
      this.under.mesh,
      this.over.mesh,
      this.caps,
      this.walls,
      this.lines,
      this.sheets,
      this.leaves,
      this.waste,
    );
    this.table();
    this.machines();
    this.hall.focus(this.L);

    // A few long passes, each laying more plies than the one before.
    const K = Math.min(this.N, 8);
    this.sweeps = [];
    for (let j = 0; j < K; j++)
      this.sweeps.push(
        K === this.N
          ? j + 1
          : Math.max(
              j + 1,
              Math.round(1 + (this.N - 1) * (j / (K - 1)) ** 2.2),
            ),
      );
    this.drive();
    this.trail();
    this.dress(swatch);
    this.gather(kit);
    this.now = { ...this.shotAt(this.time) };
    // All shaders now, so that no scene stutters when it begins.
    this.renderer.compile(this.scene, this.camera);
    this.dirty = true;
  }
  /** The knife starts at a real pace and gathers speed until all is cut. */
  private drive() {
    const { length } = this.laid.path,
      T = phases[2][1] * 0.94,
      slow = Math.min(0.32, length / T);
    let lo = 1e-6,
      hi = 6;
    for (let i = 0; i < 60; i++) {
      const k = (lo + hi) / 2;
      if ((slow / k) * (Math.exp(k * T) - 1) < length) lo = k;
      else hi = k;
    }
    this.rate = { a: slow / lo, k: lo };
  }
  /** A line over the cloth where the knife moves without cutting. */
  private trail() {
    if (this.moves) this.world.remove(this.moves);
    this.moves = undefined;
    const { path } = this.laid;
    this.canvas.dataset.order = path.order.join(" ");
    if (!this.play.idle) return;
    const at: number[] = [],
      side: number[] = [],
      way: number[] = [],
      index: number[] = [];
    for (const [x0, z0, x1, z1, from, to] of path.idle) {
      const l = Math.hypot(x1 - x0, z1 - z0);
      if (l < 1e-6) continue;
      const nx = -(z1 - z0) / l,
        nz = (x1 - x0) / l,
        n = way.length;
      for (const [x, z, s] of [
        [x0, z0, from],
        [x1, z1, to],
      ])
        for (const k of [1, -1]) {
          at.push(x, 0, z);
          side.push(nx * k, k, nz * k);
          way.push(s);
        }
      index.push(n, n + 1, n + 2, n + 2, n + 1, n + 3);
    }
    const numbers = (a: number[], n: number) =>
      new BufferAttribute(new Float32Array(a), n);
    const shape = this.mine(new BufferGeometry())
      .setAttribute("position", numbers(at, 3))
      .setAttribute("aSide", numbers(side, 3))
      .setAttribute("aWay", numbers(way, 1));
    shape.setIndex(index);
    this.moves = new Mesh(shape, this.mine(trailMaterial(this.play.idle)));
    this.moves.position.y = this.high + 0.003;
    this.moves.renderOrder = 4;
    this.moves.frustumCulled = false;
    this.moves.visible = false;
    this.world.add(this.moves);
  }
  private get high() {
    return this.N * this.ply;
  }
  /** Cloth without the pieces: a picture of the marker cuts the holes. */
  private skeleton() {
    const w = Math.min(4096, this.renderer.capabilities.maxTextureSize),
      h = Math.max(256, Math.round((w * this.W) / this.L));
    const mask = this.mine(
      new WebGLRenderTarget(w, Math.min(w, h), {
        samples: 4,
        generateMipmaps: true,
        minFilter: LinearMipmapLinearFilter,
        magFilter: LinearFilter,
      }),
    );
    const flat = new Mesh(
        this.laid.caps,
        this.mine(new MeshBasicMaterial({ color: "#000" })),
      ),
      scene = new Scene();
    scene.background = new Color("#fff");
    scene.add(flat);
    const eye = new OrthographicCamera(
      -this.L / 2,
      this.L / 2,
      this.W / 2,
      -this.W / 2,
      0,
      2,
    );
    eye.position.y = 1;
    eye.up.set(0, 0, -1);
    eye.lookAt(0, 0, 0);
    this.renderer.setRenderTarget(mask);
    this.renderer.render(scene, eye);
    this.renderer.setRenderTarget(null);
    const top = this.mine(wasteTop(this.look, mask.texture)),
      plane = this.mine(
        new PlaneGeometry(this.L, this.W).rotateX(-Math.PI / 2),
      );
    top.color.copy(this.look.uCloth.value);
    this.waste.clear();
    const sides = this.mine(clothSide(this.look, true)),
      rim = this.mine(clothSide(this.look, false));
    sides.transparent = rim.transparent = true;
    // The walls of the holes are the walls of the pieces.
    const hole = new Mesh(this.laid.walls, sides);
    hole.frustumCulled = false;
    const outer = new Mesh(
      this.mine(new BoxGeometry(this.L, this.high, this.W)),
      [rim, rim, this.none, this.none, rim, rim],
    );
    outer.geometry.translate(0, this.high / 2, 0);
    const print = this.mine(wasteTop(this.look, mask.texture));
    print.color.set("#e9e7df");
    for (const y of [this.high, 0]) {
      const o = new Mesh(plane, y ? print : top);
      o.position.y = y;
      // The top is drawn first and hides what lies under it, also while it fades.
      o.renderOrder = y ? 4 : 6;
      this.waste.add(o);
    }
    hole.renderOrder = outer.renderOrder = 5;
    // The marker goes with it, so the cloth shows its own colour at once.
    const drawn = this.mine(printed());
    const marker = new Mesh(this.laid.caps, drawn);
    marker.position.y = this.high + 0.0006;
    marker.renderOrder = 4;
    marker.frustumCulled = false;
    this.waste.add(hole, outer, marker);
    this.waste.userData = { fade: [top, sides, rim, print, drawn] };
  }
  private none = new MeshBasicMaterial({ visible: false });
  private solid(color: string, rough = 0.45, metal = 0.6) {
    return this.mine(
      new MeshStandardMaterial({ color, roughness: rough, metalness: metal }),
    );
  }
  private block(
    parent: Group,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    m: MeshStandardMaterial | MeshBasicMaterial,
    r = 0.012,
  ) {
    const o = new Mesh(
      this.mine(
        r
          ? new RoundedBoxGeometry(
              w,
              h,
              d,
              3,
              Math.min(r, w / 2.2, h / 2.2, d / 2.2),
            )
          : new BoxGeometry(w, h, d),
      ),
      m,
    );
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    parent.add(o);
    return o;
  }
  /** The cutting table: laminate with air holes, steel frame, a shelf with rolls. */
  private table() {
    const { L, W, dark } = this,
      g = new Group(),
      len = L + 2.1,
      deep = W + 0.36,
      low = -0.9;
    const map = this.mine(laminate());
    map.repeat.set(len / 0.4, deep / 0.4);
    const top = this.mine(
        new MeshStandardMaterial({
          map,
          color: dark ? "#b9bcbf" : "#d3d9de",
          roughness: 0.46,
        }),
      ),
      alu = this.solid("#b9bec2", 0.4, 0.9),
      frame = this.solid("#8b949b", 0.5, 0.4),
      shelf = this.solid("#aeb3b5", 0.7, 0.1);
    this.block(g, 0, -0.0225, 0, len, 0.045, deep, top, 0);
    for (const s of [1, -1]) {
      this.block(
        g,
        0,
        -0.0235,
        s * (deep / 2 + 0.004),
        len,
        0.05,
        0.01,
        alu,
        0.003,
      );
      this.block(
        g,
        s * (len / 2 + 0.004),
        -0.0235,
        0,
        0.01,
        0.05,
        deep,
        alu,
        0.003,
      );
      // Rails for the two machines.
      this.block(g, 0, 0.004, s * (W / 2 + 0.165), len, 0.008, 0.012, alu, 0);
    }
    this.block(g, 0, -0.118, 0, len - 0.1, 0.145, deep - 0.09, frame, 0.004);
    const n = Math.max(2, Math.round(len / 1.9));
    for (let i = 0; i <= n; i++) {
      const legs = this.hall.part("legs");
      legs.position.x = -len / 2 + 0.2 + ((len - 0.4) * i) / n;
      legs.scale.z = deep - 0.06;
      // Quiet steel: the only strong colour is the cloth.
      legs.traverse((o) => {
        if ((o as Mesh).isMesh) (o as Mesh).material = frame;
      });
      g.add(legs);
    }
    this.block(g, 0, -0.604, 0, len - 0.3, 0.022, deep - 0.26, shelf, 0);
    const spot = new Mesh(
      this.mine(new PlaneGeometry(len + 0.9, deep + 0.9).rotateX(-Math.PI / 2)),
      this.mine(
        new MeshBasicMaterial({
          map: this.mine(blot()),
          transparent: true,
          opacity: dark ? 0.55 : 0.42,
          depthWrite: false,
          toneMapped: false,
        }),
      ),
    );
    spot.position.y = low + 0.008;
    g.add(spot);
    // A steel measure along the edge.
    const h = 0.03;
    const marks = new Mesh(
      this.mine(new PlaneGeometry(L, h).rotateX(-Math.PI / 2)),
      this.mine(
        new MeshStandardMaterial({
          map: this.mine(ruler(L)),
          roughness: 0.4,
        }),
      ),
    );
    marks.position.set(-0.35, 0.0009, W / 2 + 0.03 + h / 2);
    marks.receiveShadow = true;
    g.add(marks);
    // Both machines rest beyond the right end.
    g.position.x = 0.35;
    this.world.add(g);
  }
  private weaveOver(o: Mesh, u: number, v: number) {
    const uv = o.geometry.attributes.uv as BufferAttribute;
    for (let i = 0; i < uv.count; i++)
      uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v);
  }
  private machines() {
    const { W } = this,
      side = W / 2 + 0.2;
    const pair = (group: Group, name: string, x = 0) => {
      for (const s of [1, -1]) {
        const o = this.hall.part(name);
        o.position.set(x, 0, s * side);
        if (s < 0) o.rotation.y = Math.PI;
        group.add(o);
      }
    };
    const across = (group: Group, name: string, x = 0) => {
      const o = this.hall.part(name);
      o.position.x = x;
      o.scale.z = 2 * side;
      group.add(o);
    };
    // The spreader carries the roll of cloth.
    this.spreader.clear();
    pair(this.spreader, "spreaderSide");
    across(this.spreader, "spreaderBar");
    const panel = this.hall.part("spreaderPanel");
    panel.position.z = -side;
    panel.rotation.y = Math.PI;
    this.spreader.add(panel);
    const steel = this.solid("#aab0b6", 0.3, 1);
    this.roll = new Mesh(
      this.mine(new CylinderGeometry(1, 1, W, 48).rotateX(Math.PI / 2)),
      this.materials.sheet,
    );
    this.weaveOver(this.roll, (2 * Math.PI * 0.11) / tile, W / tile);
    this.roll.position.set(0.02, 0.34, 0);
    this.roll.castShadow = this.roll.receiveShadow = true;
    const axle = new Mesh(
      this.mine(
        new CylinderGeometry(0.022, 0.022, 2 * side, 20).rotateX(Math.PI / 2),
      ),
      steel,
    );
    axle.position.copy(this.roll.position);
    this.fall = new Mesh(
      this.mine(new PlaneGeometry(1, W).rotateX(-Math.PI / 2)),
      this.materials.sheet,
    );
    this.weaveOver(this.fall, 0.35 / tile, W / tile);
    this.fall.castShadow = true;
    this.spreader.add(this.roll, axle, this.fall);
    // The cutter: a beam over the table and a head on it.
    this.gantry.clear();
    this.head.clear();
    pair(this.gantry, "cutterSide", -0.17);
    across(this.gantry, "cutterBar", -0.17);
    this.knifeBlade = this.hall.part("knife");
    this.head.add(this.hall.part("cutterHead"), this.knifeBlade);
    this.gantry.add(this.head);
    // The printed marker comes from a roll of paper.
    const white = this.mine(
      new MeshStandardMaterial({ color: "#e9e7df", roughness: 0.93 }),
    );
    this.paper = new Mesh(
      this.mine(
        new PlaneGeometry(this.L, W)
          .rotateX(-Math.PI / 2)
          .translate(this.L / 2, 0, 0),
      ),
      white,
    );
    this.paper.receiveShadow = true;
    this.paperRoll = new Mesh(
      this.mine(new CylinderGeometry(0.036, 0.036, W, 28).rotateX(Math.PI / 2)),
      white,
    );
    this.paperRoll.castShadow = this.paperRoll.receiveShadow = true;
    this.world.add(this.spreader, this.gantry, this.paper, this.paperRoll);
  }

  wear(s: Swatch) {
    if (this.play && s !== this.swatch) this.dress(s);
  }
  private dress(s: Swatch) {
    this.swatch = s;
    const { map, bump } = weave(s);
    for (const m of [
      this.materials.sheet,
      this.materials.cap,
      this.materials.ply,
    ]) {
      m.map = map;
      m.bumpMap = bump;
      m.bumpScale = 0.7;
      m.needsUpdate = true;
    }
    this.look.uCloth.value.set(s.warp).lerp(new Color(s.weft), 0.3);
    this.look.uBack.value.copy(wrongSide(s));
    const [top] = (this.waste.userData.fade ?? []) as MeshStandardMaterial[];
    top?.color.copy(this.look.uCloth.value);
    for (const { body } of this.bodies) body.dress(s);
    this.dirty = true;
  }
  colours(on: boolean) {
    this.look.uTint.value = on ? 1 : 0;
    this.dirty = true;
  }

  /** Take another kit for the last three scenes. */
  choose(kit: number) {
    if (this.play && kit !== this.kit) this.gather(kit);
  }
  /** The garments are made while the film runs. Nobody waits for them. */
  private gather(kit: number) {
    if (!this.play.items.some((p) => p.set_id === kit)) return;
    this.kit = kit;
    this.look.uKit.value = kit;
    this.kitItems = this.play.items.flatMap((p, i) =>
      p.set_id === kit ? [i] : [],
    );
    this.undress();
    this.tall = this.size.h > this.size.w * 1.1;
    this.tailor = this.make(kit);
    this.notes();
    if (this.phase >= 4) this.sew();
    this.dirty = true;
  }
  /** Goes on with the garments for some milliseconds, or until they are done. */
  sew(ms = Infinity) {
    const end = performance.now() + ms;
    while (this.tailor && performance.now() < end)
      if (this.tailor.next().done) this.tailor = null;
    return !this.tailor;
  }
  private undress() {
    this.tailor = null;
    for (const { body } of this.bodies) {
      this.world.remove(body.group);
      body.dispose();
    }
    this.bodies = [];
  }
  private *make(kit: number): Generator<void, void> {
    const { items, pieces } = this.play;
    const mine = items
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => p.set_id === kit);
    const pattern = new Map(pieces.map((p) => [p.id + "|" + p.size, p]));
    const size = mine[0].p.size;
    const there = sizes.filter(
      (s) =>
        s === size || pieces.some((p) => p.size === s && this.play.order[s]),
    );
    const start = (p: Put | undefined, v: XY[]): Start => {
      const middle = (w: XY[]) => {
        const c: XY = [0, 0];
        for (const [x, y] of w) {
          c[0] += x / w.length;
          c[1] += y / w.length;
        }
        return c;
      };
      if (!p) return { at: new Vector3(0, this.high, 0), turned: false };
      const turned =
        Math.abs(v[1][0] - v[0][0]) > Math.abs(v[1][1] - v[0][1])
          ? (v[1][0] - v[0][0]) * (p.vertices[1][0] - p.vertices[0][0]) < 0
          : (v[1][1] - v[0][1]) * (p.vertices[1][1] - p.vertices[0][1]) < 0;
      const [x, y] = middle(p.vertices);
      return {
        at: new Vector3(
          x / 1000 - this.L / 2,
          this.high + 0.002,
          this.W / 2 - y / 1000,
        ),
        turned,
      };
    };
    const fine = this.size.w < 700 ? 30 : 17;
    const list: { s: Size; kit: Taken[]; garment: Garment }[] = [];
    for (const s of there) {
      const from =
        s === size
          ? mine.map(({ p }) => p)
          : (() => {
              const other = items.find((p) => p.size === s)?.set_id;
              return items.filter((p) => p.set_id === other && p.size === s);
            })();
      const kit: Taken[] = from.length
        ? from.map((p) => ({
            p,
            id: p.piece_id,
            v: pattern.get(p.piece_id + "|" + s)?.vertices ?? p.vertices,
          }))
        : pieces
            .filter((p) => p.size === s)
            .flatMap((p) =>
              Array.from({ length: p.quantity }, () => ({
                id: p.id,
                v: p.vertices,
              })),
            );
      list.push({ s, kit, garment: assemble(kit) });
      yield;
    }
    // Everybody stands in the order S, M, L, XL, on a phone in two rows.
    const wide = Math.max(...list.map((g) => g.garment.half)) / 1000,
      own = there.indexOf(size);
    const x0 = MathUtils.clamp(
      this.middle(kit).x,
      -this.L / 2 + 1,
      Math.max(-this.L / 2 + 1, this.L / 2 - 1),
    );
    const across = this.tall && list.length > 2 ? 2 : list.length;
    const ready: Stage["bodies"] = [];
    for (const [i, { s, kit, garment }] of list.entries()) {
      const h = garment.height / 1000,
        y =
          floor +
          (garment.kind === "top"
            ? 0.74
            : garment.kind === "flat"
              ? Math.max(0.3, 0.95 - h / 2)
              : garment.kind === "bag"
                ? 0.62
                : Math.max(0.13, 1.06 - h));
      const col = (i % across) - (own % across),
        row = Math.floor(i / across) - Math.floor(own / across);
      const body = new Body(
        garment,
        new Vector3(
          x0 + col * (wide * 2 + 0.16) + row * (wide + 0.08),
          y,
          this.W / 2 + 2.35 - row * -1.1,
        ),
        (at) => start(kit[at]?.p, kit[at]?.v ?? garment.parts[0].v),
        s === size,
        s === size ? fine : fine * 1.7,
      );
      yield* body.make();
      this.furnish(body, y - floor);
      ready.push({ size: s, body });
      yield;
    }
    for (const { body } of ready) {
      if (this.swatch) body.dress(this.swatch);
      this.world.add(body.group);
    }
    this.bodies = ready;
    this.notes();
    this.renderer.compile(this.scene, this.camera);
    this.dirty = true;
  }
  /** The dress form on its stand, and the board for the small parts. */
  private furnish(body: Body, high: number) {
    const g = body.garment,
      own = <T extends { dispose(): void }>(x: T) => {
        body.extra.push(x);
        return x;
      };
    const canvas = own(
      new MeshStandardMaterial({ color: "#343a44", roughness: 0.92 }),
    );
    for (const rows of g.form) {
      const n = rows[0].length,
        p = rows.flat(2).map((v) => v / 1000),
        index: number[] = [];
      for (let i = 0; i < rows.length - 1; i++)
        for (let j = 0; j < n - 1; j++) {
          const a = i * n + j;
          index.push(a, a + 1, a + n, a + n, a + 1, a + n + 1);
        }
      const shape = own(new BufferGeometry());
      shape.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(p), 3),
      );
      // The left leg is a mirror image. Its faces must look outside too.
      const mid = Math.floor(rows.length / 2),
        ring = rows[mid],
        c = ring.reduce((s, q) => [s[0] + q[0] / n, s[1] + q[2] / n], [0, 0]);
      const [a, b] = [ring[3], ring[4]];
      const away =
        (b[2] - a[2]) * (rows[mid + 1][3][1] - a[1]) * (a[0] - c[0]) -
        (b[0] - a[0]) * (rows[mid + 1][3][1] - a[1]) * (a[2] - c[1]);
      if (away > 0) index.reverse();
      shape.setIndex(index);
      shape.computeVertexNormals();
      const m = new Mesh(shape, canvas);
      canvas.side = DoubleSide;
      m.castShadow = m.receiveShadow = true;
      body.form.add(m);
    }
    const put = (name: string, y: number, k = 1) => {
      const o = this.hall.part(name);
      o.position.y = y;
      o.scale.y = k;
      body.form.add(o);
    };
    if (g.form.length) {
      put("standFoot", -high);
      put("standPole", 0.1 - high, g.pole / 1000 + high - 0.1);
      put("standKnob", g.knob / 1000);
    }
    if (g.kind === "bag") {
      // A plain table to stand on.
      const top = own(
        new MeshStandardMaterial({ color: "#d9d5cb", roughness: 0.6 }),
      );
      const o = new Mesh(own(new BoxGeometry(0.72, 0.03, 0.5)), top);
      o.position.y = -0.017;
      o.castShadow = o.receiveShadow = true;
      body.desk.add(o);
      put("standFoot", -high);
      put("standPole", 0.1 - high, high - 0.13);
    }
    // Only the garment that is put together needs the board.
    const b = g.board;
    if (!b || (g.kind !== "flat" && !body.main)) return;
    const w = (b.x1 - b.x0) / 1000,
      h = (b.y1 - b.y0) / 1000,
      x = (b.x0 + b.x1) / 2000,
      y = (b.y0 + b.y1) / 2000;
    const cork = own(
        new MeshStandardMaterial({ color: "#d9d4c6", roughness: 0.95 }),
      ),
      frame = own(
        new MeshStandardMaterial({
          color: "#4a545c",
          roughness: 0.45,
          metalness: 0.6,
        }),
      );
    const slab = (
      cx: number,
      cy: number,
      cz: number,
      a: number,
      c: number,
      d: number,
      m: MeshStandardMaterial,
    ) => {
      const o = new Mesh(own(new BoxGeometry(a, c, d)), m);
      o.position.set(cx, cy, cz);
      o.castShadow = o.receiveShadow = true;
      body.side.add(o);
    };
    slab(x, y, -0.013, w, h, 0.018, cork);
    for (const s of [1, -1]) {
      slab(
        x + (s * w) / 2,
        (y + h / 2 - high) / 2 + 0.02,
        -0.013,
        0.025,
        y + h / 2 + high - 0.04,
        0.03,
        frame,
      );
      slab(x, y + (s * h) / 2, -0.013, w, 0.025, 0.03, frame);
      slab(x + (s * w) / 2, 0.035 - high, -0.013, 0.035, 0.03, 0.42, frame);
    }
  }
  private get hero() {
    this.sew();
    return this.bodies.find((b) => b.size === this.worn)!;
  }
  /** The size of the chosen kit. */
  private get worn() {
    return this.play.items.find((p) => p.set_id === this.kit)!.size;
  }
  private middle(kit: number) {
    const b = new Box3();
    for (const p of this.play.items)
      if (p.set_id === kit) {
        const q = box(p.vertices);
        for (const [x, y] of [
          [q.x0, q.y0],
          [q.x1, q.y1],
        ])
          b.expandByPoint(
            new Vector3(x / 1000 - this.L / 2, 0, this.W / 2 - y / 1000),
          );
      }
    return b.getCenter(new Vector3());
  }
  /** Names over the picture. */
  private notes() {
    this.tags.replaceChildren();
    this.labels = [];
    const add = (
      text: string,
      at: Vector3,
      on: () => number,
      size?: Size,
      y?: () => number,
    ) => {
      const el = document.createElement("span");
      el.textContent = text;
      if (size) {
        el.style.background = tint[size][0];
        el.style.color = tint[size][1];
      }
      this.tags.append(el);
      this.labels.push({ el, at, on, y });
    };
    // What the marker leaves over, while the waste is taken off.
    const used = this.play.items.reduce((s, p) => s + area(p.vertices), 0);
    add(
      `Vải thừa ${((1 - used / (this.L * this.W * 1e6)) * 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`,
      new Vector3(),
      () =>
        this.phase === 3
          ? smooth(0.03, 0.07, this.part) * smooth(0.24, 0.18, this.part)
          : 0,
      undefined,
      () => this.waste.position.y + this.high + 0.05,
    );
    add(this.N + " lớp", new Vector3(-this.L / 2, 0, -this.W / 2), () =>
      this.phase === 3
        ? smooth(0.3, 0.45, this.part) * smooth(0.98, 0.9, this.part)
        : 0,
    );
    const size = this.worn;
    add(
      `Bộ ${this.kit} · cỡ ${size}`,
      this.middle(this.kit),
      () => (this.phase === 4 ? smooth(0.3, 0.5, this.part) : 0),
      size,
    );
    if (!this.bodies.length) return;
    // On a phone the names of the row behind stand higher.
    const front = Math.max(...this.bodies.map((b) => b.body.group.position.z));
    for (const b of this.bodies)
      add(
        `${b.size} · ${(this.play.gives[b.size] ?? 0).toLocaleString("vi-VN")} sp`,
        b.body.group.position
          .clone()
          .add(
            new Vector3(
              0,
              b.body.garment.height / 1000 +
                (b.body.group.position.z < front - 0.1 ? 0.42 : 0.12),
              0,
            ),
          ),
        () =>
          this.phase === 6 && !this.pulled
            ? b.size === size
              ? smooth(0.06, 0.14, this.part)
              : smooth(0.5, 0.62, this.part)
            : 0,
        b.size,
      );
  }

  // --- Time
  private get phase() {
    let i = phases.length - 1;
    while (i && this.time < begins[i]) i--;
    return i;
  }
  private get part() {
    const i = this.phase;
    return MathUtils.clamp((this.time - begins[i]) / phases[i][1], 0, 1);
  }
  private at(i: number) {
    return MathUtils.clamp((this.time - begins[i]) / phases[i][1], 0, 1);
  }
  seek(t: number) {
    if (Math.abs(t - this.time) > 0.5) this.skipped = true;
    this.time = MathUtils.clamp(t, 0, total);
    this.dirty = true;
    this.tell();
  }
  set(playing: boolean) {
    if (playing && this.time >= total - 0.01) this.time = 0;
    this.playing = playing;
    this.dirty = true;
    this.tell();
  }
  watch(view: View) {
    this.view = view;
    this.dirty = true;
    this.tell();
  }
  private knife(t = this.at(2)) {
    const T = phases[2][1] * 0.94,
      x = MathUtils.clamp((t * phases[2][1]) / T, 0, 1) * T;
    return Math.min(
      this.laid.path.length,
      this.rate.a * (Math.exp(this.rate.k * x) - 1),
    );
  }
  /** Laid plies, the pass that is running and where the spreader is. */
  private spread() {
    const p = MathUtils.clamp((this.at(0) - 0.05) / 0.9, 0, 1),
      K = this.sweeps.length;
    // The first pass takes twice as long as the others.
    const w = this.sweeps.map((_, j) => (j ? 1 : 1.9)),
      all = w.reduce((a, b) => a + b, 0);
    let walked = p * all,
      j = 0;
    while (j < K - 1 && walked >= w[j]) walked -= w[j++];
    const f = ease(MathUtils.clamp(walked / w[j], 0, 1));
    return {
      below: j ? this.sweeps[j - 1] : 0,
      after: this.sweeps[j],
      f,
      // The last pass always ends on the right.
      back: (K - 1 - j) % 2 === 1,
      done: p >= 1,
    };
  }
  /** How far the plies stand apart, 0 to 1. */
  private get apart() {
    const e = this.at(3),
      own = smooth(0.24, 0.5, e) * smooth(1, 0.82, e);
    return Math.max(own, this.open);
  }
  private label(): string {
    const n = (x: number) => x.toLocaleString("vi-VN");
    switch (this.phase) {
      case 0: {
        const s = this.spread();
        return `Lớp ${s.done ? this.N : Math.max(1, Math.round(s.below + (s.after - s.below) * s.f))}/${this.N}`;
      }
      case 1:
        return `${n(this.play.items.length)} chi tiết · ${n(Math.round(this.L * 100) / 100)} m`;
      case 2: {
        const c = this.knife();
        return `Chi tiết ${n(this.laid.path.end.filter((e) => e <= c + 1e-6).length)}/${n(this.play.items.length)}`;
      }
      case 3: {
        const kits = new Set(this.play.items.map((p) => p.set_id)).size;
        return `${kits} bộ × ${this.N} lớp = ${n(kits * this.N)} sản phẩm`;
      }
      case 4:
        return `Bộ ${this.kit} · cỡ ${this.worn} · ${this.N} sản phẩm`;
      case 5:
        return `${this.hero.body.count(this.sewn)}/${this.hero.body.total} chi tiết`;
      default: {
        const all = sizes.reduce((s, k) => s + (this.play.gives[k] ?? 0), 0);
        return `${n(all)} sản phẩm`;
      }
    }
  }
  private get sewn() {
    return this.time >= begins[6]
      ? 1
      : MathUtils.clamp((this.at(5) - 0.02) / 0.93, 0, 1);
  }
  private tell() {
    this.onTick?.({
      t: this.time,
      phase: this.phase,
      playing: this.playing,
      view: this.view,
      label: this.label(),
    });
  }

  /** Put every object where the time says. */
  private pose() {
    // From here on the garments must be there.
    if (this.phase >= 4) this.sew();
    const u = this.look,
      half = this.L / 2,
      H = this.high;
    const spread = this.spread();
    const s = this.knife(),
      e = this.at(3),
      gone = smooth(0.02, 0.2, e),
      cut = this.time >= begins[3];
    const apart = spread.done ? this.apart : 0;

    // Plies on the table. An opened stack keeps a pack at the bottom.
    const next = spread.done ? this.N : spread.below,
      pack = apart ? this.N - this.fan : next;
    u.uHigh.value = apart ? pack * this.ply : H;
    this.under.mesh.visible = this.over.mesh.visible = false;
    if (!cut) {
      this.under.set(-half, half, 0, pack * this.ply, this.W / 2);
      const x = -half + this.L * (spread.back ? 1 - spread.f : spread.f);
      if (!spread.done)
        this.over.set(
          spread.back ? x : -half,
          spread.back ? half : x,
          spread.below * this.ply,
          spread.after * this.ply,
          this.W / 2,
        );
    }
    // The spreader waits behind the end of the cloth.
    const away = smooth(0.9, 1, this.at(0));
    const x = -half + this.L * (spread.back ? 1 - spread.f : spread.f),
      dir = spread.back ? -1 : 1;
    const enter = smooth(0, 0.05, this.at(0));
    const park = half + 1.02;
    const cx = spread.done
      ? MathUtils.lerp(x, park, away)
      : x - dir * 0.42 * (1 - enter);
    this.spreader.position.x = cx + (spread.done ? 0 : dir * 0.05);
    const left =
      1 - (spread.done ? 1 : (spread.below + spread.f) / this.N) * 0.55;
    const r = 0.055 + 0.075 * left;
    this.roll.scale.set(r, r, 1);
    this.roll.rotation.z = (-dir * cx) / r;
    const from = new Vector3(0.02 - dir * r, 0.34, 0),
      to = new Vector3(
        -dir * 0.05,
        (spread.done ? this.N : spread.after) * this.ply,
        0,
      );
    this.fall.visible = !spread.done && this.at(0) > 0.04;
    this.fall.position.copy(from).add(to).multiplyScalar(0.5);
    this.fall.scale.x = from.distanceTo(to);
    this.fall.rotation.z = Math.atan2(from.y - to.y, from.x - to.x);

    // Marker, knife and cut.
    this.caps.visible = cut ? pack > 0 : !apart && this.time >= begins[1];
    this.caps.position.y = cut ? pack * this.ply : H + 0.0006;
    this.walls.visible = cut && pack > 0;
    u.uCut.value = cut ? 1e6 : this.time >= begins[2] ? s : -1;
    u.uLift.value = 0;
    const line = this.materials.line.uniforms;
    this.lines.visible = !cut && this.time >= begins[1];
    this.lines.position.y =
      (apart ? this.level(this.fan - 1, apart) : H) + 0.0012;
    const roll = smooth(0.02, 0.7, this.at(1)),
      edge = -half + this.L * roll,
      height = apart ? this.level(this.fan - 1, apart) : H;
    this.paper.visible = !cut && roll > 0;
    this.paper.position.set(-half, height + 0.0003, 0);
    this.paper.scale.x = Math.max(1e-4, roll);
    this.paperRoll.visible = !cut && roll > 0 && roll < 1;
    this.paperRoll.position.set(edge, H + 0.036, 0);
    this.paperRoll.rotation.z = -edge / 0.036;
    // The paper goes away with the waste, and the cloth itself is seen.
    u.uPaper.value = this.time >= begins[1] && !cut ? 1 : 0;
    u.uOpen.value = apart;
    u.uStill.value = cut ? 0 : 1;
    this.caps.visible &&= cut || roll >= 1;
    line.uShow.value = edge;
    line.uCut.value = this.time >= begins[2] ? s : -1;
    const [hx, hz] = this.tip(s);
    const cutting =
        this.time >= begins[2] && !cut && s < this.laid.path.length - 1e-6,
      // The blade leaves the cloth between two pieces, while the eye can follow.
      lifted =
        cutting &&
        !!this.play.steer &&
        this.rate.k * (s + this.rate.a) < 1.5 &&
        this.laid.path.idle.some((m) => s >= m[4] && s < m[5]),
      work = cutting && !lifted;
    if (this.moves) {
      // The line follows the knife.
      this.moves.visible = cutting;
      const { uCut, uGlow } = this.moves.material.uniforms;
      uCut.value = s;
      uGlow.value =
        this.play.beats && !this.calm
          ? 0.58 + 0.42 * Math.cos(this.clock * Math.PI * 2.4)
          : 1;
    }
    const rest = half + 0.62,
      come = smooth(0.8, 1, this.at(1)),
      go = smooth(0.94, 1, this.at(2)) || (cut ? 1 : 0);
    const [ax, az] = along(this.laid.path, 0);
    const gx =
        this.time < begins[2]
          ? MathUtils.lerp(-half - 0.36, ax, come)
          : MathUtils.lerp(hx, rest, go),
      gz = this.time < begins[2] ? az * come : hz * (1 - go);
    this.gantry.position.x = gx;
    this.gantry.visible = this.time >= begins[1] - 0.6;
    this.head.position.set(0, H + (work ? 0 : lifted ? 0.022 : 0.05), gz);
    // The blade goes up and down and looks where it cuts.
    const [bx, bz] = along(this.laid.path, Math.max(0, s - 0.012)),
      [fx, fz] = along(this.laid.path, s + 0.012);
    if (work)
      this.knifeBlade.rotation.y = Math.atan2(-(fz - bz), fx - bx) + Math.PI;
    this.knifeBlade.position.y = work
      ? 0.128 - H + 0.012 * Math.sin(this.time * 95)
      : 0.19;

    // Waste leaves, plies open, one kit rises.
    this.waste.visible = cut && gone < 1 && !this.open;
    this.waste.position.y = gone * 0.55;
    for (const m of this.waste.userData.fade as MeshStandardMaterial[])
      m.opacity = 1 - smooth(0.25, 1, gone);
    const k = this.at(4),
      up = smooth(0.05, 0.5, k) * smooth(1.0, 0.1, this.at(5));
    u.uLift.value = up * 0.34;
    u.uDim.value = Math.max(up, k >= 1 ? 0.55 : 0, this.apartness) * 0.8;
    const open = apart > 0;
    // Light from all sides gets in between the plies.
    this.sun.shadow.intensity = 1 - 0.6 * apart;
    this.sheets.visible = open && !cut;
    this.leaves.visible = open && cut;
    if (open) {
      const o = cut ? this.leaves : this.sheets,
        m = new Matrix4();
      for (let i = 0; i < this.fan; i++)
        o.setMatrixAt(i, m.makeTranslation(0, this.level(i, apart), 0));
      o.instanceMatrix.needsUpdate = true;
    }

    // The garment, then its other sizes.
    const p = this.at(6);
    // One whole turn each, so that all of them end with the front to us.
    const spin = (from: number, to: number) =>
      this.calm ? 0 : smooth(from, to, p) * Math.PI * 2;
    for (const { body } of this.bodies) {
      const main = body.main,
        burst = main ? ease(this.apartness) : 0;
      body.group.visible = main
        ? this.time > begins[4] + 2
        : p > 0 && this.apartness < 0.02;
      if (main && body.garment.kind !== "flat") {
        // The board has done its work and is pushed out of the picture.
        const gone = smooth(0.02, 0.2, p) * (1 - burst);
        body.side.position.x = gone * 5;
        body.side.visible = gone < 1;
      }
      const t = main ? this.sewn : MathUtils.clamp((p - 0.24) / 0.42, 0, 1);
      body.set(
        main && this.time < begins[5] ? 0 : t,
        main ? up * 0.34 : 0,
        burst,
      );
      // The form steps aside for the parts.
      const thin = 1 - smooth(0, 0.35, burst);
      for (const o of [body.form, body.desk]) {
        o.visible = thin > 0.01;
        o.scale.set(Math.max(thin, 0.001), 1, Math.max(thin, 0.001));
      }
      body.turn.rotation.y =
        body.garment.kind === "flat"
          ? Math.sin(spin(0, 1)) * 0.25
          : main
            ? spin(0.02, 0.9) * (1 - burst)
            : spin(0.5, 0.96);
    }
    this.world.updateMatrixWorld();
    const main = this.phase >= 5 ? this.hero.body : null;
    this.threads.set(
      (main?.threads(this.sewn, ease(this.apartness)) ?? []).map((t) => ({
        ...t,
        hot: this.kitItems[t.at] === this.hot,
      })),
      this.pixel,
    );
  }
  /** Only a garment can be taken apart, not the plies on the table. */
  private get apartness() {
    return this.phase >= 5 ? this.pulled : 0;
  }
  private get pixel() {
    return (2 * Math.tan((this.camera.fov * Math.PI) / 360)) / this.size.h;
  }
  /** Plies that part from the pack, and the height of each. */
  private get fan() {
    return Math.min(this.N, 9);
  }
  private level(i: number, k: number) {
    const rise = 0.98 / Math.max(3, this.fan);
    return (
      (this.N - this.fan + i + 1) * this.ply +
      // The lowest one hangs clear of the table too.
      k * rise * (i + (this.N > this.fan ? 1 : 0.6))
    );
  }
  /** The head cannot follow the knife any more when it is very fast. */
  private tip(s: number): [number, number] {
    const rate = this.rate.k * (s + this.rate.a),
      w = Math.max(0, rate - 0.8) * 0.14;
    if (w < 0.01) return along(this.laid.path, s);
    let x = 0,
      z = 0;
    const n = 9;
    for (let i = 0; i < n; i++) {
      const q = along(this.laid.path, s + w * (i / (n - 1) - 0.5));
      x += q[0] / n;
      z += q[1] / n;
    }
    return [x, z];
  }

  // --- Camera
  private fit(
    b: [Vector3, Vector3],
    yaw: number,
    pitch: number,
    room = 0.9,
  ): Pose {
    const [a, z] = b,
      c = a.clone().add(z).multiplyScalar(0.5);
    const v = Math.tan((this.camera.fov * Math.PI) / 360);
    const w = v * (this.size.w / this.size.h) * room,
      h = v * room * 0.86;
    const cp = Math.cos(pitch),
      back = new Vector3(
        Math.sin(yaw) * cp,
        Math.sin(pitch),
        Math.cos(yaw) * cp,
      ),
      right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw)),
      up = new Vector3().crossVectors(back, right);
    let far = 0.4;
    for (const x of [a.x, z.x])
      for (const y of [a.y, z.y])
        for (const q of [a.z, z.z]) {
          const p = new Vector3(x, y, q).sub(c),
            d = p.dot(back);
          far = Math.max(
            far,
            d + Math.abs(p.dot(right)) / w,
            d + Math.abs(p.dot(up)) / h,
          );
        }
    return { x: c.x, y: c.y, z: c.z, yaw, pitch, far };
  }
  private bench(yaw = -0.16, pitch = 0.62) {
    const { L, W } = this,
      tall = this.size.h > this.size.w * 1.1;
    const at = this.fit(
      [
        new Vector3(-L / 2 - 0.2, -0.1, -W / 2 - 0.2),
        new Vector3(L / 2 + 0.2, 0.2, W / 2 + 0.2),
      ],
      tall ? 1.25 : yaw,
      tall ? 0.85 : pitch,
      0.96,
    );
    // Somebody in the hall looks from below the lamps, except straight from above.
    if (pitch < 1.2 && at.y + at.far * Math.sin(at.pitch) > 3.7)
      at.pitch = Math.max(0.2, Math.asin(Math.min(1, (3.7 - at.y) / at.far)));
    return at;
  }
  private shotAt(time: number): Pose {
    const old = this.time;
    this.time = time;
    const i = this.phase,
      p = this.part;
    const out = this.shot(i, p);
    this.time = old;
    return out;
  }
  private shot(i: number, p: number): Pose {
    const { L, W } = this,
      whole = this.bench();
    const near = Math.min(L, 2.7);
    const atX = (x: number, wide: number) =>
      MathUtils.clamp(
        x,
        -L / 2 + wide / 2,
        Math.max(-L / 2 + wide / 2, L / 2 - wide / 2),
      );
    if (i === 0) {
      const s = this.spread(),
        x = -L / 2 + L * (s.back ? 1 - s.f : s.f);
      const c = atX(x, near * 0.6);
      const close = this.fit(
        [
          new Vector3(c - near / 2, 0, -W / 2),
          new Vector3(c + near / 2, 0.5, W / 2),
        ],
        -0.62,
        0.42,
      );
      return blend(close, whole, smooth(0.3, 0.6, p));
    }
    if (i === 1)
      return blend(whole, this.bench(-0.05, 0.98), smooth(0, 0.8, p));
    if (i === 2) {
      const [x, z] = this.tip(this.knife());
      const close: Pose = {
        x,
        y: this.high,
        z,
        yaw: 0.95 - p * 0.5,
        pitch: 0.5,
        far: 1.3,
      };
      const from = blend(this.bench(-0.05, 0.98), close, smooth(0, 0.13, p));
      return blend(from, this.bench(-0.1, 0.8), smooth(0.4, 0.72, p));
    }
    if (i === 3) {
      const x = -L / 2 + near * 0.42;
      const side = this.fit(
        [
          new Vector3(x - near * 0.42, 0, -W / 2),
          new Vector3(x + near * 0.4, 1.05, W / 2),
        ],
        -0.78 + p * 0.3,
        MathUtils.lerp(0.4, 0.27, smooth(0.34, 0.66, p)),
        0.96,
      );
      return blend(this.bench(-0.1, 0.8), side, smooth(0.08, 0.4, p));
    }
    const kit = this.kitBox();
    const taken = this.fit(kit, -0.3, 0.55, 0.85);
    if (i === 4) {
      const x = -L / 2 + near * 0.42;
      const side = this.fit(
        [
          new Vector3(x - near * 0.42, 0, -W / 2),
          new Vector3(x + near * 0.4, 1.05, W / 2),
        ],
        -0.48,
        0.3,
        0.96,
      );
      return blend(side, taken, smooth(0, 0.5, p));
    }
    const own = this.hero.body,
      g = own.garment,
      c = own.group.position,
      h = g.height / 1000;
    const body = (reach: number, yaw: number, pitch: number) =>
      this.fit(
        [
          new Vector3(
            c.x - g.half / 1000 - 0.05,
            c.y + h / 2 - Math.max(h, 0.8) / 2,
            c.z - 0.2,
          ),
          new Vector3(
            c.x + reach + 0.05,
            c.y + h / 2 + Math.max(h, 0.8) / 2 + 0.1,
            c.z + 0.2,
          ),
        ],
        yaw,
        pitch,
        0.98,
      );
    if (i === 5) {
      const front = body(g.reach / 1000, -0.4 + p * 0.62, 0.16);
      return blend(taken, front, smooth(0.02, 0.3, p));
    }
    const one = body(g.half / 1000, 0.1, 0.1),
      first = body(g.reach / 1000, 0.22, 0.16);
    const xs = this.bodies.map((b) => b.body.group.position.x),
      ys = this.bodies.map((b) => b.body.group.position.y);
    const wide =
      Math.max(...this.bodies.map((b) => b.body.garment.half)) / 1000;
    const tall =
      Math.max(...this.bodies.map((b) => b.body.garment.height)) / 1000;
    const all = this.fit(
      [
        new Vector3(
          Math.min(...xs) - wide,
          Math.max(floor, Math.min(...ys) - 0.2),
          c.z - 0.25,
        ),
        new Vector3(
          Math.max(...xs) + wide,
          Math.max(...ys) + tall + 0.3,
          c.z + 0.25,
        ),
      ],
      0.02,
      0.13,
      0.92,
    );
    return blend(
      blend(first, one, smooth(0, 0.14, p)),
      all,
      smooth(0.22, 0.52, p),
    );
  }
  /** The parts in front and their places on the table behind them. */
  private exploded(): Pose {
    const { body } = this.hero,
      c = body.group.position,
      h = body.garment.height / 1000,
      w = body.garment.half / 1000;
    // The table stands behind the parts and fills the upper part of the picture.
    return this.fit(
      [
        new Vector3(c.x - w - 0.5, c.y - 0.05, c.z - 0.5),
        new Vector3(
          c.x + Math.max(w + 0.5, body.garment.reach / 1000 + 0.05),
          c.y + h + 0.55,
          c.z + 0.4,
        ),
      ],
      0.3,
      0.3,
      1,
    );
  }
  private kitBox(): [Vector3, Vector3] {
    const b = new Box3();
    for (const p of this.play.items)
      if (p.set_id === this.kit) {
        const q = box(p.vertices);
        b.expandByPoint(
          new Vector3(q.x0 / 1000 - this.L / 2, 0, this.W / 2 - q.y0 / 1000),
        );
        b.expandByPoint(
          new Vector3(q.x1 / 1000 - this.L / 2, 0.45, this.W / 2 - q.y1 / 1000),
        );
      }
    return [b.min, b.max];
  }
  private aim() {
    if (this.view === "free") return;
    if (this.view === "auto") {
      this.goal = this.shot(this.phase, this.part);
      if (this.apartness)
        this.goal = blend(this.goal, this.exploded(), ease(this.apartness));
    } else {
      const garment = this.phase > 4;
      if (garment) {
        this.goal = this.shot(6, this.view === "whole" ? 1 : 0.18);
        if (this.view === "top") this.goal.pitch = 0.9;
      } else
        this.goal =
          this.view === "top" ? this.bench(0, 1.555) : this.bench(-0.28, 0.5);
    }
  }
  private touch() {
    const { canvas } = this,
      o = { signal: this.stop.signal };
    const free = () => {
      if (this.view === "free") return;
      this.goal = { ...this.now };
      this.view = "free";
      this.tell();
    };
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        this.moved = false;
        this.onHover?.(null);
      },
      o,
    );
    canvas.addEventListener(
      "pointermove",
      (e) => {
        const p = this.fingers.get(e.pointerId);
        if (!p) {
          if (e.pointerType === "mouse") this.hover(e);
          return;
        }
        const dx = e.clientX - p.x,
          dy = e.clientY - p.y;
        // A click must leave the picture where it is.
        if (!this.moved && Math.hypot(dx, dy) < 6) return;
        if (!this.moved) canvas.setPointerCapture(e.pointerId);
        this.moved = true;
        free();
        const others = [...this.fingers].filter(([id]) => id !== e.pointerId);
        const slide = (mx: number, my: number) => {
          const m =
            (2 * this.now.far * Math.tan((this.camera.fov * Math.PI) / 360)) /
            this.size.h;
          const { yaw, pitch } = this.now,
            up = Math.sin(pitch);
          this.goal.x -= (mx * Math.cos(yaw) + my * Math.sin(yaw) * up) * m;
          this.goal.z -= (-mx * Math.sin(yaw) + my * Math.cos(yaw) * up) * m;
          this.goal.y += my * Math.cos(pitch) * m;
        };
        if (others.length) {
          const q = others[0][1];
          this.zoom(
            Math.hypot(p.x - q.x, p.y - q.y) /
              Math.max(1, Math.hypot(e.clientX - q.x, e.clientY - q.y)),
          );
          slide(dx / 2, dy / 2);
        } else if (e.buttons & 6 || e.shiftKey) slide(dx, dy);
        else {
          this.goal.yaw -= dx * 0.006;
          this.goal.pitch = MathUtils.clamp(
            this.goal.pitch + dy * 0.005,
            0.02,
            1.555,
          );
        }
        this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        this.dirty = true;
      },
      o,
    );
    const end = (e: PointerEvent) => {
      const clicked = this.fingers.delete(e.pointerId) && !this.moved;
      if (clicked && e.type === "pointerup" && e.button === 0) {
        const hit = this.pick(e);
        if (hit) this.onKit?.(hit.item.set_id);
      }
    };
    canvas.addEventListener("pointerup", end, o);
    canvas.addEventListener("pointercancel", end, o);
    canvas.addEventListener("pointerleave", () => this.hover(null), o);
    canvas.addEventListener("contextmenu", (e) => e.preventDefault(), o);
    canvas.addEventListener(
      "wheel",
      (e) => {
        // The page scrolls as usual. Ctrl or a pinch zooms, as on the board.
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        this.zoom(Math.exp(e.deltaY * 0.004));
        free();
      },
      { ...o, passive: false },
    );
  }
  zoom(k: number) {
    if (this.view !== "free") {
      this.goal = { ...this.now };
      this.view = "free";
      this.tell();
    }
    this.goal.far = MathUtils.clamp(this.goal.far * k, 0.3, 26);
    this.dirty = true;
  }
  private pick(e: PointerEvent): Hit {
    const late = this.phase >= 5;
    if (this.phase < 1 || (!late && this.apart)) return null;
    const r = this.canvas.getBoundingClientRect(),
      x = e.clientX - r.left,
      y = e.clientY - r.top;
    const ray = new Raycaster();
    ray.setFromCamera(
      new Vector2((x / r.width) * 2 - 1, 1 - (y / r.height) * 2),
      this.camera,
    );
    if (late) {
      // A part of the garment tells where on the marker it was cut.
      const part = this.sew() ? this.hero.body.touch(ray) : -1,
        index = this.kitItems[part] ?? -1;
      if (index >= 0) return { index, item: this.play.items[index], x, y };
    }
    const at = new Vector3();
    const find = (h: number, only: boolean) => {
      if (!ray.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -h), at))
        return -1;
      const mx = (at.x + this.L / 2) * 1000,
        my = (this.W / 2 - at.z) * 1000;
      return this.laid.outlines.findIndex((v, i) => {
        if (only !== (this.play.items[i].set_id === this.kit)) return false;
        const b = box(v);
        if (mx < b.x0 || mx > b.x1 || my < b.y0 || my > b.y1) return false;
        let on = false;
        for (let a = 0, c = v.length - 1; a < v.length; c = a++)
          if (
            v[a][1] > my !== v[c][1] > my &&
            mx <
              ((v[c][0] - v[a][0]) * (my - v[a][1])) / (v[c][1] - v[a][1]) +
                v[a][0]
          )
            on = !on;
        return on;
      });
    };
    let index = find(this.high + this.look.uLift.value, true);
    if (index < 0 && !late) index = find(this.high, false);
    return index < 0 ? null : { index, item: this.play.items[index], x, y };
  }
  private hot = -1;
  private hover(e: PointerEvent | null) {
    const hit = e ? this.pick(e) : null,
      index = hit?.index ?? -1;
    if (index !== this.hot) {
      this.hot = index;
      this.look.uOver.value = index;
      const part = this.kitItems.indexOf(index);
      for (const { body } of this.bodies) if (body.main) body.mark(part);
      this.canvas.style.cursor = hit ? "pointer" : "";
      this.dirty = true;
    }
    this.onHover?.(hit);
  }

  // --- Drawing
  resize(w: number, h: number) {
    this.size = { w: Math.max(1, w), h: Math.max(1, h) };
    const { sharp, shade } = grades[this.grade],
      { shadow } = this.sun;
    this.renderer.setPixelRatio(Math.min(sharp, window.devicePixelRatio || 1));
    if (shadow.mapSize.x !== shade) {
      shadow.mapSize.set(shade, shade);
      shadow.map?.dispose();
      shadow.map = null;
    }
    this.renderer.setSize(this.size.w, this.size.h, false);
    this.back.resize(this.size.w, this.size.h);
    this.camera.aspect = this.size.w / this.size.h;
    // The time bar lies over the lower edge, so the middle moves up a little.
    const { w: a, h: b } = this.size;
    this.camera.setViewOffset(a, b, 0, a < 700 ? 0 : 36, a, b);
    if (this.play && this.tall !== this.size.h > this.size.w * 1.1)
      this.gather(this.kit);
    this.dirty = true;
  }
  /** Skip the camera's way to its place. */
  settle() {
    this.pose();
    this.aim();
    this.now = { ...this.goal };
    this.dirty = true;
  }
  private loop = (ms: number) => {
    this.request = requestAnimationFrame(this.loop);
    const gone = (ms - this.last) / 1000;
    this.last = ms;
    if (!this.play) return;
    // Real time decides, but a long pause of the tab must not skip a scene.
    const dt = Math.min(0.1, gone);
    if (this.playing) {
      // A slow picture must not make the film jump.
      this.time = Math.min(total, this.time + Math.min(dt, 0.05) * this.speed);
      if (this.time >= total) this.playing = false;
      this.dirty = true;
      this.tell();
    }
    this.clock += dt;
    if (this.pulled !== this.burst) {
      const way = this.burst - this.pulled;
      this.pulled =
        this.calm || Math.abs(way) < 0.002
          ? this.burst
          : this.pulled + way * (1 - Math.exp(-dt * 9));
      this.dirty = true;
    }
    this.staff(this.calm ? 0 : dt);
    if (!this.calm && this.play.beats && this.moves?.visible) this.dirty = true;
    // Somebody who breathes needs new pictures. A still table does not.
    if (!this.calm && this.hall.operator.root.visible) this.dirty = true;
    this.aim();
    const { now, goal } = this;
    let off = 0;
    const quick =
      this.view === "free"
        ? 14
        : this.phase === 2 && this.at(2) < 0.5
          ? 6
          : 3.2;
    const pull = this.calm ? 1 : 1 - Math.exp(-dt * quick);
    for (const k of ["x", "y", "z", "yaw", "pitch"] as const) {
      off = Math.max(off, Math.abs(goal[k] - now[k]));
      now[k] += (goal[k] - now[k]) * pull;
    }
    off = Math.max(off, Math.abs(Math.log(goal.far / now.far)));
    now.far *= Math.exp(Math.log(goal.far / now.far) * pull);
    if (!this.dirty && off < 1e-4) {
      this.gaps = [];
      this.sew(12);
      return;
    }
    this.dirty = false;
    this.draw();
    this.onDrawn?.();
    if (this.tailor) this.sew(this.playing ? 4 : 12);
    else this.pace(gone * 1000);
  };
  /** Draws once without being seen, so that the first visit finds all warm. */
  rehearse() {
    this.settle();
    this.staff(0);
    this.draw();
  }
  /** Fewer pixels when the pictures come too slowly, as long as that helps. */
  private pace(gap: number) {
    if (this.settled) return;
    this.gaps.push(gap);
    if (this.gaps.length < 40) return;
    const middle = this.gaps.sort((a, b) => a - b)[20];
    this.gaps = [];
    const step = (by: number) => {
      this.grade += by;
      this.resize(this.size.w, this.size.h);
    };
    if (this.trial && middle > this.trial * 0.9) {
      // The screen itself is slow. Take the sharp picture back.
      step(-1);
      this.settled = true;
    } else if (middle > 24 && this.grade < grades.length - 1) {
      this.trial = middle;
      step(1);
    } else this.settled = middle <= 24;
  }
  /** Somebody smooths the cloth while it is spread, then leaves the picture. */
  private staff(dt: number) {
    const w = this.hall.operator,
      half = this.L / 2,
      busy = this.phase === 0 && this.at(0) < 0.93,
      goal = busy ? -half * 0.45 : -half - 7;
    const p = w.root.position,
      way = goal - p.x,
      jump = this.calm || this.skipped,
      step = Math.sign(way) * Math.min(Math.abs(way), dt * 1.5);
    p.z = -(this.W / 2 + 0.66);
    const walking = Math.abs(way) > 0.02 && !jump;
    const turn = walking ? (Math.sign(way) * Math.PI) / 2 : 0;
    w.root.rotation.y += (turn - w.root.rotation.y) * Math.min(1, dt * 7);
    w.act = walking ? "walk" : "smooth";
    w.root.visible = busy || walking;
    if (jump) p.x = goal;
    this.skipped = false;
    this.hall.live(this.clock, this.camera.position.y);
    if (walking) {
      p.x += step;
      w.walk(Math.abs(step));
    }
  }
  private draw() {
    this.pose();
    const { now, camera } = this,
      c = Math.cos(now.pitch);
    camera.position.set(
      now.x + now.far * Math.sin(now.yaw) * c,
      Math.max(floor + 0.08, now.y + now.far * Math.sin(now.pitch)),
      now.z + now.far * Math.cos(now.yaw) * c,
    );
    camera.lookAt(now.x, now.y, now.z);
    // Paper lies a third of a millimetre above the cloth: depth must be fine.
    camera.near = MathUtils.clamp(now.far * 0.05, 0.05, 0.6);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    this.materials.line.uniforms.uPixel.value =
      this.pixel / this.renderer.getPixelRatio();
    if (this.moves)
      this.moves.material.uniforms.uPixel.value =
        this.materials.line.uniforms.uPixel.value;
    // The sun covers what the camera sees, no more.
    const half = MathUtils.clamp(now.far * 0.6, 1.3, this.L * 0.62 + 1);
    const s = this.sun;
    s.target.position.set(now.x, now.y, now.z);
    s.position.set(now.x - 1.9, now.y + 7, now.z + 2.4);
    Object.assign(s.shadow.camera, {
      left: -half,
      right: half,
      top: half,
      bottom: -half,
      near: 0.5,
      far: 22,
    });
    s.shadow.camera.updateProjectionMatrix();
    this.rim.target.position.copy(s.target.position);
    this.rim.position.set(now.x + 4, now.y + 4, now.z - 6);
    this.back.draw(this.renderer, this.scene, camera, camera.position.y < 4.1);
    this.renderer.render(this.scene, camera);
    const v = new Vector3();
    for (const { el, at, on, y } of this.labels) {
      const a = on();
      v.copy(at);
      if (y) v.y = y();
      else if (this.phase === 3)
        v.y = this.level(this.fan - 1, this.apart) + 0.05;
      if (this.phase === 4) v.y = this.high + this.look.uLift.value + 0.06;
      v.project(camera);
      el.style.opacity = String(v.z < 1 ? a : 0);
      el.style.transform = `translate(-50%, -100%) translate(${(((v.x + 1) / 2) * this.size.w).toFixed(1)}px, ${(((1 - v.y) / 2) * this.size.h).toFixed(1)}px)`;
    }
  }
  private clear() {
    this.undress();
    this.world.clear();
    for (const j of this.built) j.dispose();
    this.built = [];
  }
  dispose() {
    cancelAnimationFrame(this.request);
    this.stop.abort();
    this.clear();
    for (const j of this.junk) j.dispose();
    this.none.dispose();
    this.canvas.remove();
    this.tags.remove();
    this.renderer.dispose();
    // The canvas goes with the stage. Browsers keep only a few contexts.
    this.renderer.forceContextLoss();
  }
}
/** The kit in the middle of the table is the easiest one to follow. */
export function central(items: Put[]) {
  const long = Math.max(...items.map((p) => box(p.vertices).x1));
  const sum = new Map<number, { x: number; n: number }>();
  for (const p of items) {
    const s = sum.get(p.set_id) ?? { x: 0, n: 0 };
    s.x += spot(p.vertices).x;
    s.n++;
    sum.set(p.set_id, s);
  }
  let best = items[0].set_id,
    off = Infinity;
  for (const [id, { x, n }] of sum) {
    const d = Math.abs(x / n - long / 2);
    if (d < off) [off, best] = [d, id];
  }
  return best;
}

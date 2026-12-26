// The factory around the table. It was modelled and lit in Blender (web/blender),
// so the web only shows finished pictures on simple shapes.
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Scene,
  ShadowMaterial,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector2,
  LinearFilter,
  LinearMipmapLinearFilter,
  type Bone,
  type Material,
  type Object3D,
  type SkinnedMesh,
} from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { rgb } from "./parts";
import hallFile from "./hall/hall.glb?url";
import machinesFile from "./hall/machines.glb?url";
import floorFile from "./hall/floor.webp?url";
import nearFile from "./hall/near.webp?url";
import shellFile from "./hall/shell.webp?url";
import upperFile from "./hall/upper.webp?url";
import racksFile from "./hall/racks.webp?url";

const pictures = {
  floor: floorFile,
  near: nearFile,
  shell: shellFile,
  upper: upperFile,
  racks: racksFile,
};
/** What is out of focus: walls, roof, racks and the far floor. */
export const FAR = 1;
type Name = keyof typeof pictures;
export type Files = {
  shape: Map<string, BufferGeometry>;
  picture: Record<Name, Texture>;
  /** Machines and other things that move, by name. */
  model: Map<string, Object3D>;
  worker: Object3D;
};
let files: Promise<Files> | null = null;
/** Everything is fetched once and shared by all stages. */
export function fetchHall(): Promise<Files> {
  return (files ??= load().catch((e) => {
    files = null;
    throw e;
  }));
}
/** A picture unpacked away from the main thread, ready for the graphics card. */
async function picture(url: string): Promise<Texture> {
  let t: Texture;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(String(r.status));
    t = new Texture(
      (await createImageBitmap(await r.blob(), {
        colorSpaceConversion: "none",
        premultiplyAlpha: "none",
      })) as unknown as HTMLImageElement,
    );
    t.needsUpdate = true;
  } catch {
    t = await new TextureLoader().loadAsync(url);
  }
  t.colorSpace = SRGBColorSpace;
  t.flipY = false;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = 4;
  return t;
}
async function load(): Promise<Files> {
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const names = Object.keys(pictures) as Name[];
  const [hall, things, ...images] = await Promise.all([
    gltf.loadAsync(hallFile),
    gltf.loadAsync(machinesFile),
    ...names.map((n) => picture(pictures[n])),
  ]);
  const shape = new Map<string, BufferGeometry>();
  hall.scene.updateMatrixWorld(true);
  hall.scene.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    // Packed corners are small whole numbers. The matrix brings them back.
    m.geometry.userData.matrix = m.matrixWorld.clone();
    shape.set(m.name, m.geometry);
  });
  const found = {} as Files["picture"];
  names.forEach((n, i) => (found[n] = images[i]));
  const model = new Map<string, Object3D>();
  for (const o of [...things.scene.children]) {
    // Packing left a scale of its own on every part. The group hides it.
    const g = new Group();
    g.add(o);
    model.set(o.name, g);
  }
  return { shape, picture: found, model, worker: model.get("rig")! };
}

const FLOOR = -0.9;
export class Hall {
  readonly group = new Group();
  private upper: Object3D[] = [];
  readonly operator: Worker;
  constructor(
    private files: Files,
    dark: boolean,
    own: <T extends { dispose(): void }>(x: T) => T,
  ) {
    const g = this.group;
    g.position.y = FLOOR;
    // The late shift has the same lamps but no daylight.
    const day = dark ? 0.5 : 1;
    const add = (name: string, m: Material) => {
      const shape = files.shape.get(name);
      if (!shape) return null;
      const o = new Mesh(shape, m);
      o.applyMatrix4(shape.userData.matrix);
      o.name = name;
      o.matrixAutoUpdate = false;
      g.add(o);
      return o;
    };
    const flat = (map: Texture | null, tint = day) => {
      return own(
        new MeshBasicMaterial({
          map,
          vertexColors: !map,
          toneMapped: false,
          color: new Color(tint, tint, tint * (dark ? 1.06 : 1)),
        }),
      );
    };
    const back = (name: string, m: Material) => {
      const o = add(name, m)!;
      o.layers.set(FAR);
      return o;
    };
    back("shell", flat(files.picture.shell));
    back("racks", flat(files.picture.racks));
    back("floor", flat(files.picture.floor));
    this.upper.push(back("upper", flat(files.picture.upper)));
    this.upper.push(back("lamps", flat(null, 1)));
    const glass = flat(null, 1);
    if (dark) glass.color.set("#141d33");
    back("glass", glass);
    // The sharp picture shows only a part of the floor, see web/blender/paint.py.
    const f = files.picture.near,
      part = { x: 0.28125, y: 0.325, w: 0.4375, h: 0.4125 };
    f.repeat.set(1 / part.w, 1 / part.h);
    f.offset.set(-part.x / part.w, -part.y / part.h);
    // Painted concrete: baked light, plus what it mirrors and the live shadows.
    // It is sharp around the table and gives way to the soft one behind.
    const near = own(
      new MeshStandardMaterial({
        color: "#000",
        emissive: new Color(day, day, day),
        emissiveMap: f,
        roughness: 0.42,
        envMapIntensity: dark ? 0.6 : 0.4,
        toneMapped: false,
        transparent: true,
        depthWrite: false,
      }),
    );
    near.onBeforeCompile = (s) => {
      s.uniforms.uReach = this.reach;
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vSpot;")
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nvSpot = (modelMatrix * vec4(position, 1.)).xz;",
        );
      s.fragmentShader = s.fragmentShader
        .replace(
          "#include <common>",
          "#include <common>\nvarying vec2 vSpot;\nuniform vec2 uReach;",
        )
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
vec2 away = max(abs(vSpot - vec2(0., 1.)) - uReach, 0.);
diffuseColor.a = 1. - smoothstep(0., 4., length(away));`,
        );
    };
    const sharp = add("floor", near)!;
    sharp.renderOrder = -2;
    const shade = new Mesh(
      own(new PlaneGeometry(44, 14).rotateX(-Math.PI / 2)),
      own(new ShadowMaterial({ opacity: 0.34, toneMapped: false })),
    );
    shade.position.y = 0.004;
    shade.renderOrder = -1;
    shade.receiveShadow = true;
    g.add(shade);

    const cloth = own(
      new MeshStandardMaterial({ roughness: 0.9, vertexColors: true }),
    );
    this.operator = new Worker(files.worker, looks, cloth, own);
    this.operator.root.position.set(0, 0, -1.6);
    g.add(this.operator.root);
  }
  /** Half the size of the ground that is in focus. */
  private reach = { value: new Vector2(5, 2.6) };
  focus(length: number) {
    this.reach.value.x = Math.min(9.5, length / 2 + 1.5);
  }
  /** A copy of a machine part, its materials shared. */
  part(name: string) {
    const o = this.files.model.get(name)!.clone(true);
    o.traverse((m) => {
      if ((m as Mesh).isMesh) m.castShadow = m.receiveShadow = true;
    });
    return o;
  }
  /** What the shiny things see: the hall with lamps as bright as real ones. */
  mirror(light: number): Scene {
    const s = new Scene(),
      copy = new Group();
    for (const o of this.group.children) {
      const m = o as Mesh;
      if (!m.isMesh || !m.layers.isEnabled(FAR)) continue;
      const old = m.material as MeshBasicMaterial;
      const boost =
        m.name === "lamps" ? 9 : m.name === "glass" ? light * 2.4 : 1.15;
      const plain = new MeshBasicMaterial({
        map: old.map,
        vertexColors: old.vertexColors,
        color: old.color,
      });
      plain.color.multiplyScalar(boost);
      const o2 = new Mesh(m.geometry, plain);
      o2.applyMatrix4(m.matrix);
      copy.add(o2);
    }
    copy.position.y = FLOOR;
    s.add(copy);
    return s;
  }
  /** The roof is in the way of somebody who looks from above. */
  live(clock: number, high: number) {
    for (const o of this.upper) o.visible = high < 4.1;
    this.operator.move(clock);
  }
}

// --- People
type Act = "stand" | "smooth" | "walk";
// Shirt, trousers, skin, shoes, cap, mask, eyes.
const looks = [
  "#5d6f86",
  "#2b313b",
  "#b98363",
  "#d8d8d4",
  "#50627a",
  "#dfe8ec",
  "#15100e",
];
const deg = Math.PI / 180;
export class Worker {
  readonly root = new Group();
  act: Act = "stand";
  private bones = new Map<string, Bone>();
  private seed = Math.random() * 10;
  private way = 0;
  private hips = 0;
  constructor(
    model: Object3D,
    look: string[],
    cloth: Material,
    own: <T extends { dispose(): void }>(x: T) => T,
  ) {
    const body = clone(model);
    const paint = look.map(rgb);
    body.traverse((o) => {
      if ((o as Bone).isBone) this.bones.set(o.name, o as Bone);
      const m = o as SkinnedMesh;
      if (!m.isSkinnedMesh) return;
      // The red channel of the model says which piece of clothing this is.
      const shape = own(m.geometry.clone()),
        mark = shape.getAttribute("color"),
        c = new Float32Array(mark.count * 3);
      for (let i = 0; i < mark.count; i++)
        c.set(paint[Math.round(mark.getX(i) * 10)] ?? paint[0], i * 3);
      shape.setAttribute("color", new BufferAttribute(c, 3));
      m.geometry = shape;
      m.material = cloth;
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
    });
    this.hips = this.bones.get("hips")!.position.y;
    this.root.add(body);
  }
  private set(bone: string, x: number, y = 0, z = 0) {
    this.bones.get(bone)!.rotation.set(x * deg, y * deg, z * deg);
  }
  move(clock: number) {
    const t = clock + this.seed,
      s = Math.sin,
      hips = this.bones.get("hips")!;
    if (this.act === "walk") return;
    hips.position.y = this.hips + 0.003 * s(t * 1.7);
    this.set("hips", 0, 1.5 * s(t * 0.6));
    for (const k of ["L", "R"]) {
      this.set("leg" + k, 0);
      this.set("shin" + k, 0);
      this.set("foot" + k, 0);
    }
    if (this.act === "stand") {
      this.set("spine", 5 + s(t * 0.9));
      this.set("chest", 3);
      this.set("head", 14 + 4 * s(t * 0.5), 9 * s(t * 0.37));
      this.set("armL", -26, 0, 8);
      this.set("foreL", -58 + 4 * s(t * 1.3), 0, 0);
      this.set("armR", -22, 0, -8);
      this.set("foreR", -50 + 6 * s(t * 1.9), 0, 0);
      return;
    }
    // Hands that smooth the cloth.
    const a = s(t * 1.25),
      b = s(t * 1.25 + 0.25);
    this.set("spine", 13 + 5 * a, 6 * b);
    this.set("chest", 10 + 3 * a);
    this.set("head", 16 - 3 * a, 7 * b);
    this.set("armL", -52 - 13 * a, 0, 9 + 12 * b);
    this.set("armR", -52 - 13 * a, 0, -9 + 12 * b);
    this.set("foreL", -30 + 12 * a);
    this.set("foreR", -30 + 12 * a);
  }
  /** One step of the walk after `d` metres. */
  walk(d: number) {
    this.way += d;
    const p = (this.way / 0.68) * Math.PI,
      s = Math.sin;
    const hips = this.bones.get("hips")!;
    hips.position.y = this.hips - 0.018 + 0.016 * Math.cos(p * 2);
    this.set("hips", 0, 5 * s(p));
    this.set("spine", 3, -5 * s(p));
    this.set("chest", 2, -4 * s(p));
    this.set("head", 2, 4 * s(p));
    for (const [k, q] of [
      ["L", 0],
      ["R", Math.PI],
    ] as const) {
      const f = s(p + q);
      this.set("leg" + k, -25 * f - 3);
      this.set("shin" + k, 6 + 38 * Math.max(0, s(p + q + 1.75)) ** 1.4);
      this.set("foot" + k, -8 * s(p + q + 0.5));
      const side = k === "L" ? 1 : -1;
      this.set("arm" + k, 20 * f, 0, 4 * side);
      this.set("fore" + k, -14 + 9 * f);
    }
  }
}

/** A soft dark spot under things that stand on the floor. */
export function blot(): Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!,
    im = g.createImageData(128, 128);
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 128; x++) {
      const e = (v: number) => Math.min(1, Math.min(v, 127 - v) / 34),
        a = e(x) * e(y);
      im.data[(y * 128 + x) * 4 + 3] = 255 * a * a * (3 - 2 * a);
    }
  g.putImageData(im, 0, 0);
  return new CanvasTexture(c);
}

// The cloth on the table, drawn by one set of rules for whole plies, for cut
// pieces and for the sides of the stack.
import {
  Color,
  DoubleSide,
  FrontSide,
  MeshDepthMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RGBADepthPacking,
  ShaderMaterial,
  Vector2,
  type Texture,
} from "three";
import { clothNoise } from "./fabric";

export const shared = () => ({
  /** Height of the stack and of one ply, in metres. */
  uHigh: { value: 0.1 },
  uPly: { value: 0.0012 },
  /** Metres cut so far. */
  uCut: { value: 0 },
  uTint: { value: 1 },
  /** The chosen kit, how far it stands out, and how dark the others are. */
  uKit: { value: -1 },
  uLift: { value: 0 },
  uDim: { value: 0 },
  uOver: { value: -1 },
  /** 1 when the printed marker lies on top, and 1 when the plies stand apart. */
  uPaper: { value: 0 },
  uOpen: { value: 0 },
  uFan: { value: 1 },
  uCloth: { value: new Color("#27477c") },
  /** The corner of the table where the top ply is turned over. */
  uCorner: { value: new Vector2() },
  /** The wrong side, where the weft shows. */
  uBack: { value: new Color("#8f9db4") },
  /** 1 while the ply on top must stay flat, because the marker lies on it. */
  uStill: { value: 0 },
});
export type Shared = ReturnType<typeof shared>;

/** How a ply that hangs free is bent. `p` is a place on the table in metres and
 * `heart` the middle and the reach of its piece. */
const hang = `
attribute vec4 aHeart;
uniform float uOpen, uPly, uStill, uFan;
uniform vec2 uCorner;
float ply, seed;
float hang(vec2 p) {
  vec2 d = (p - aHeart.xy) / aHeart.zw;
  float reach = min(min(aHeart.z, aHeart.w), .75), far = min(dot(d, d), 2.);
  // The rim sinks, more on large pieces, and folds run out to it.
  float sag = -.075 * reach * far * (1. + .35 * sin(seed));
  vec2 q = p * vec2(9.5, 12.) + vec2(seed, seed * 1.7);
  float fold = sin(q.x + .9 * sin(q.y * .6)) * .55 + sin(q.y * 1.3 - q.x * .5 + seed) * .45;
  float fine = sin(q.x * 2.7 - q.y * 1.4 + seed * 3.) * .22;
  return sag + (.0045 + .013 * min(1., reach * 2.2)) * (fold + fine) * (.35 + .65 * min(far, 1.));
}
float loose() {
  float top = step(uFan - 1.5, ply);
  return uOpen * (1. - top * uStill);
}
void free(int id, float piece) {
  ply = float(id);
  seed = ply * 2.399 + piece * 1.7;
}
// A point of the ply and the direction it looks. side is 1 on top and 0 below.
vec3 place(vec2 p, float side, out vec3 face) {
  float k = loose(), e = .004, h = hang(p) * k;
  face = normalize(vec3(h - hang(p + vec2(e, 0.)) * k, e, h - hang(p + vec2(0., e)) * k));
  vec3 at = vec3(p.x, h, p.y);
  // One corner of the top ply is turned over and shows the wrong side.
  vec2 way = vec2(-.7071, .7071);
  float past = dot(p - uCorner, way) + .5 * k * step(uFan - 1.5, ply);
  if (past > 0. && k > 0.) {
    float r = .055, turn = min(past / r, 2.75);
    float flat_ = max(0., past - turn * r);
    float along = r * sin(turn) + flat_ * cos(turn), up = r * (1. - cos(turn)) + flat_ * sin(turn);
    at.xz += way * (along - past);
    at.y += up;
    face = normalize(vec3(-sin(turn) * way.x, cos(turn), -sin(turn) * way.y) + .5 * vec3(face.x, 0., face.z));
  }
  return at - face * (1. - side) * mix(uPly, .0021, min(1., uOpen * 4.));
}`;
/** The shadow of the bent plies. */
export function plyDepth(u: Shared) {
  const m = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        `#include <common>\nattribute vec3 aMark;${hang}`,
      )
      .replace(
        "#include <begin_vertex>",
        `free(gl_InstanceID, aMark.z);
vec3 face, transformed = place(position.xz, position.y, face);`,
      );
  };
  return m;
}
export function clothTop(u: Shared, kind: "sheet" | "piece" | "ply") {
  const piece = kind !== "sheet",
    ply = kind === "ply";
  const m = new MeshPhysicalMaterial({
    roughness: 0.92,
    side: ply ? FrontSide : DoubleSide,
    sheen: 0.5,
    sheenRoughness: 0.55,
  });
  // The two versions differ inside one function, which three.js cannot see.
  m.customProgramCacheKey = () => "top" + kind;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    // Uneven yarn, and the slow waves of cloth that was just laid down.
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vCloth;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvCloth = position.xz;",
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nvarying vec2 vCloth;\nfloat paper = 0.;${clothNoise}`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
diffuseColor.rgb *= 1. + .55 * yarn(vCloth) * (1. - paper);`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
float wave = soft(vCloth * vec2(2.1, 3.4) + 3.) * .020 + soft(vCloth * vec2(9., 5.) + vec2(soft(vCloth * 3.) * 2.)) * .0042
  + soft(vCloth * vec2(31., 17.)) * .0007;
normal = bent(normalize(mix(normal, nonPerturbedNormal, paper)), -vViewPosition, wave * mix(1., .3, paper), faceDirection);`,
      );
    if (!piece) return;
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute vec3 aTint;
attribute vec3 aMark;
varying vec3 vTint;
varying float vCut;
varying float vMine;
varying float vOver;
varying float vPaper;
uniform float uKit, uLift, uCut, uOver, uPaper;
${ply ? `varying float vFace;\nvarying float vShade;${hang}` : "uniform float uOpen;"}`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vTint = aTint;
vMine = 1. - step(.5, abs(aMark.x - uKit));
vOver = 1. - step(.5, abs(aMark.z - uOver));
vCut = smoothstep(aMark.y - .02, aMark.y + .02, uCut);
${
  ply
    ? `// Only the ply on top carries the paper.
vPaper = uPaper * step(uFan - 1.5, ply) * step(-1.5, aMark.x) * step(.5, normal.y);
vFace = normal.y;
// Less light reaches the cloth between two others.
float roof = 1. - step(uFan - 1.5, ply);
vShade = normal.y < -.5 ? mix(1., .86, uOpen * roof) : 1. - .12 * roof * uOpen;
// No two plies took the dye in quite the same way.
vShade *= .985 + .03 * fract(ply * .618);
transformed = spot;`
    : "vPaper = uPaper * (1. - step(.001, uOpen));"
}
transformed.y += vMine * uLift;`,
      );
    if (ply)
      s.vertexShader = s.vertexShader.replace(
        "#include <beginnormal_vertex>",
        `free(gl_InstanceID, aMark.z);
vec3 face, spot = place(position.xz, position.y, face);
vec3 objectNormal = abs(normal.y) > .5 ? face * normal.y : normal;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vTint;
varying float vCut;
varying float vMine;
varying float vOver;
varying float vPaper;
${ply ? "varying float vFace;\nvarying float vShade;\nuniform vec3 uBack;" : ""}
uniform float uTint, uDim;`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
${
  ply
    ? `// The wrong side is the pale one, and a cut edge shows its fringe.
float under = step(vFace, .5), rim = under * step(-.5, vFace);
vec3 wrong = uBack * (1. + .5 * yarn(vCloth.yx));
wrong *= 1. + rim * (.5 * dot2(floor(vCloth * 900.)) - .2);
diffuseColor.rgb = mix(diffuseColor.rgb, wrong, under) * vShade;`
    : ""
}
vec3 sheet = mix(vec3(.81, .80, .74), vTint * .92 + .03, vCut * uTint * .8);
diffuseColor.rgb = mix(diffuseColor.rgb, sheet, vPaper);
paper = vPaper;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.60, .62, .64), uDim * (1. - vMine));`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * vOver * .45;`,
      );
  };
  return m;
}
/** The printed marker on its own, when it is taken off with the waste. */
export function printed() {
  const m = new MeshStandardMaterial({
    roughness: 0.93,
    side: DoubleSide,
    transparent: true,
  });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec3 aTint;\nvarying vec3 vTint;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvTint = aTint;",
      );
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vTint;")
      .replace(
        "#include <map_fragment>",
        "diffuseColor.rgb = mix(vec3(.81, .80, .74), vTint * .92 + .03, .8);",
      );
  };
  return m;
}
/** The side of a stack shows its plies as fine lines. */
export function clothSide(u: Shared, piece: boolean) {
  const m = new MeshStandardMaterial({ roughness: 0.95, side: DoubleSide });
  m.customProgramCacheKey = () => "side" + piece;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
varying float vHigh;
varying float vAlong;
varying vec3 vTint;
varying float vMine;
uniform float uHigh, uKit, uLift;
${piece ? "attribute vec3 aTint;\nattribute vec3 aMark;" : ""}`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vAlong = position.x + position.z;
${
  piece
    ? `vTint = aTint;
vMine = 1. - step(.5, abs(aMark.x - uKit));
transformed.y *= uHigh;
vHigh = transformed.y;
transformed.y += vMine * uLift;`
    : `vTint = vec3(0.);
vMine = 0.;
vHigh = transformed.y;`
}`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying float vHigh;
varying float vAlong;
varying vec3 vTint;
varying float vMine;
${clothNoise}
uniform vec3 uCloth;
uniform float uPly, uTint, uDim;`,
      )
      .replace(
        "#include <map_fragment>",
        `float k = vHigh / uPly, wide = fwidth(k);
float ply = fract(k), one = floor(k);
float line = smoothstep(0., .3, ply) * smoothstep(1., .7, ply);
float shade = mix(mix(.35, 1.1, line), .8, smoothstep(.45, 1.1, wide));
// Every ply took the dye and the cut a little differently, and has a fringe.
float at = vAlong * 900.;
shade *= .84 + .32 * dot2(vec2(one, 3.)) + (.34 * dot2(vec2(floor(at), one)) - .17) * smoothstep(1.4, .3, fwidth(at));
diffuseColor.rgb = uCloth * shade;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.60, .62, .64), uDim * (1. - vMine));`,
      );
  };
  return m;
}
/** The drawn outline, and the cut that follows it. */
export function lineMaterial() {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: {
      uShow: { value: 0 },
      uCut: { value: 0 },
      uPixel: { value: 0.001 },
      uFade: { value: 1 },
      uInk: { value: new Color("#20262e") },
      uHalf: { value: 1 },
    },
    vertexShader: `
attribute vec3 aSide;
attribute float aWay;
uniform float uPixel;
varying float vWay;
varying float vSide;
varying float vX;
void main() {
  vX = position.x;
  vec4 p = modelMatrix * vec4(position, 1.);
  float far = -(viewMatrix * p).z;
  p.xz += aSide.xz * max(.0009, uPixel * far * .7);
  vWay = aWay;
  vSide = aSide.y;
  gl_Position = projectionMatrix * viewMatrix * p;
}`,
    fragmentShader: `
uniform float uShow, uCut, uFade;
uniform vec3 uInk;
varying float vWay;
varying float vSide;
varying float vX;
void main() {
  if (vX > uShow) discard;
  float soft = 1. - smoothstep(.55, 1., abs(vSide));
  // Printed first, then an open cut.
  vec3 c = uInk;
  float a = .72;
  if (vWay < uCut) {
    c = vec3(.01);
    a = .95;
  }
  gl_FragColor = vec4(c, a * soft * uFade);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
}
/** The way over the cloth without cutting: a wide line with a light edge.
 * The shortest way beats like a lamp, about once a second. */
export function trailMaterial(colour: string) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: {
      uCut: { value: 0 },
      uPixel: { value: 0.001 },
      uGlow: { value: 1 },
      uInk: { value: new Color(colour) },
    },
    vertexShader: `
attribute vec3 aSide;
attribute float aWay;
uniform float uPixel;
varying float vWay;
varying float vSide;
void main() {
  vec4 p = modelMatrix * vec4(position, 1.);
  float far = -(viewMatrix * p).z;
  p.xz += aSide.xz * max(.006, uPixel * far * 3.4);
  vWay = aWay;
  vSide = aSide.y;
  gl_Position = projectionMatrix * viewMatrix * p;
}`,
    fragmentShader: `
uniform float uCut, uGlow;
uniform vec3 uInk;
varying float vWay;
varying float vSide;
void main() {
  if (vWay > uCut) discard;
  float side = abs(vSide);
  vec3 c = mix(uInk, vec3(1.), smoothstep(.6, .74, side));
  gl_FragColor = vec4(c, uGlow * (1. - smoothstep(.86, 1., side)));
  #include <colorspace_fragment>
}`,
  });
}
/** What is left of a ply when the pieces are gone. */
export function wasteTop(u: Shared, mask: Texture) {
  const m = new MeshStandardMaterial({
    roughness: 0.9,
    side: DoubleSide,
    alphaMap: mask,
    // Its holes are sharp at any strength, so the whole thing can fade away.
    transparent: true,
  });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.fragmentShader = s.fragmentShader.replace(
      "#include <alphamap_fragment>",
      "if (texture2D(alphaMap, vAlphaMapUv).g < .5) discard;",
    );
  };
  return m;
}

// The exercise demo's renderer (Grant, 2026-12-17): a rigged 3D mannequin (src/assets/mannequin,
// CC0) whose bones are aimed along lib/pose3d.ts's skeleton, drawn with three.js.
//
// This module and three.js are loaded only when a demo first opens (ExerciseDemo.vue), and are
// cached by the service worker then, not with the app (vite.config.ts): most visits never open
// a demo, so they don't pay for one.
import {
  AmbientLight,
  Box3,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DataTexture,
  DataUtils,
  DirectionalLight,
  Group,
  HalfFloatType,
  HemisphereLight,
  LinearFilter,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OrthographicCamera,
  Quaternion,
  Skeleton as BoneSet,
  RGFormat,
  RedFormat,
  Scene,
  SkinnedMesh,
  SphereGeometry,
  Triangle,
  TorusGeometry,
  Vector3,
  WebGLRenderer,
  type Bone,
  type Material,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import glbUrl from "../assets/mannequin/mannequin.glb?url";
import type { Muscle } from "./api";
import { momentAt, palmAt, poseAt, type Demo, type Gear, type PadOn } from "./demos";
import { BUILDS, reshape, type Build } from "./body-build";
import { MAP, detailMap, glowMap } from "./muscle-detail";
import { muscleLevels } from "./muscle-map";
import { BODY, DEFAULT_VIEW, VIEWS, camera, skeleton, type Skeleton, type V, type View } from "./pose3d";
import type { BodyShape } from "./session";

export interface Colors {
  body: string;
  outline: string;
  /** Plates and floor. */
  prop: string;
  /** The bar and handles. */
  bar: string;
  /** The working muscles (lib/muscle-map.ts): the accent colour. */
  muscle: string;
  /** Cables and ropes: thin, so they take the text colour to stand out on either theme. */
  cable: string;
}

/** The exercise's muscles, from the catalog, to show on the body. */
export interface Muscles {
  primary: readonly Muscle[];
  secondary: readonly Muscle[];
}

export interface Overlap {
  /** How far in, in centimetres. */
  depth: number;
  /** The equipment: the demo's prop, or "gear" (bench, pad, wall...). */
  what: string;
  /** The body bone around that spot. */
  into: string;
}

export interface Stage {
  /** Draw the rep at t (0 start, 1 end), the muscles showing as strongly as `effort` says (0 to
   * 1; pose3d's effort() through the loop). */
  render(t: number, effort?: number): void;
  /** The rep at t as an image (for still frames). */
  snapshot(t: number, effort?: number): string;
  /** Where equipment cuts deepest into the body at t (for the contact sheet), or nothing when it
   * clears it. The hands are left out: they close around what they hold. */
  overlap(t: number): Overlap | undefined;
  /** Look from another side (the next render shows it). */
  setView(v: View): void;
  /** Close in on the hands or feet at t (for the film strip), from the side setView picked. */
  closeUp(t: number, on: "hand" | "foot"): string;
  setColors(c: Colors): void;
  /** Match the canvas's drawing size to its size on screen. */
  resize(): void;
  dispose(): void;
}

const Y = new Vector3(0, 1, 0);
/** Model units per our centimetre is the model's height over this. */
const HEIGHT_CM = 172;
/** How strongly the muscles' shape shows (Grant picked 1.2 over 0.6, 2026-12-22: at 0.6 it's lost
 * on a phone in dark mode), and how much darker a crease is at 1. */
const STRENGTH = 1.2;
const CREASE_SHADE = 0.22;

/** Bone names lose their dots in three.js ("foot.L" is "footL"); look them up either way. */
class BoneMap extends Map<string, Bone> {
  override get(k: string) {
    return super.get(k.replace(/\./g, ""));
  }
  bone(k: string): Bone {
    const b = this.get(k);
    if (!b) throw new Error(`The mannequin has no bone ${k}`);
    return b;
  }
}

interface Rig {
  root: Group;
  mesh: SkinnedMesh;
  hullMat: MeshBasicMaterial;
  bodyMat: MeshStandardMaterial;
  bones: BoneMap;
  rest: Map<string, Quaternion>;
  /** Each bone's world rotation in the rest pose (feet flat, palms in). */
  restWorld: Map<string, Quaternion>;
  height: number;
  floorY: number;
  /** Where the hips are at rest (the root of the spine). */
  hipRest: Vector3;
  /** The armpits' half-way bones (addHalfway). */
  halfway: Bone[];
  /** For a demo placed in its poses' own frame (Demo.frame): the start's left ankle there. */
  startAnkle?: V;
  /** How far apart both hands stay on the one thing they hold (fitTo), in model units. */
  grip?: number;
  /** Which end of each lever's two handles its arm is fixed to (fitTo; handleEnds' order). */
  leverEnds: Map<Gear, [number, number]>;
  ankleRest: Vector3;
  /** Where the left foot bends at rest, at the base of its toes. */
  toeRest: Vector3;
  /** The figure's left and forward in the model's space (up is +Y in both). */
  left: Vector3;
  fwd: Vector3;
}

let glb: Promise<ArrayBuffer> | undefined;
function loadGlb(): Promise<ArrayBuffer> {
  glb ??= fetch(glbUrl).then((r) => {
    if (!r.ok) throw new Error(`mannequin: ${r.status}`);
    return r.arrayBuffer();
  });
  glb.catch(() => (glb = undefined)); // try again next time
  return glb;
}

/** Fetch the model ahead of time (lib/demo-warmup.ts): importing this module has already
 * fetched the code, and the service worker keeps both. */
export async function warm(): Promise<void> {
  await loadGlb();
}

/** A direction in the figure's frame (X left, Y up, Z forward) in the model's space. */
const toModel = (rig: Rig, v: V) =>
  rig.left
    .clone()
    .multiplyScalar(v[0])
    .add(new Vector3(0, v[1], 0))
    .add(rig.fwd.clone().multiplyScalar(v[2]));

async function loadRig(colors: Colors, model?: ArrayBuffer): Promise<Rig> {
  const gltf = await new GLTFLoader().parseAsync(model ?? (await loadGlb()), "");
  const root = new Group();
  root.add(gltf.scene);
  let mesh: SkinnedMesh | undefined;
  gltf.scene.traverse((o) => {
    if ((o as SkinnedMesh).isSkinnedMesh) mesh = o as SkinnedMesh;
  });
  if (!mesh) throw new Error("The mannequin has no skinned mesh");
  const halfway = addHalfway(mesh);
  (mesh.material as Material).dispose();
  const bodyMat = new MeshStandardMaterial({ color: colors.body, roughness: 0.9, metalness: 0 });
  mesh.material = bodyMat;
  const bones = new BoneMap();
  const rest = new Map<string, Quaternion>();
  for (const b of mesh.skeleton.bones) {
    bones.set(b.name, b);
    rest.set(b.name, b.quaternion.clone());
  }
  root.updateMatrixWorld(true);
  const box = new Box3().setFromObject(mesh);
  const height = box.max.y - box.min.y;
  // The outline: the same skinned mesh inside out, pushed out along its normals.
  const hullMat = new MeshBasicMaterial({ color: colors.outline, side: BackSide });
  hullMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace(
      "#include <skinning_vertex>",
      `#include <skinning_vertex>\n transformed += normalize(objectNormal) * ${(0.006 * height).toFixed(5)};`,
    );
  };
  const hull = new SkinnedMesh(mesh.geometry, hullMat);
  hull.bind(mesh.skeleton, mesh.bindMatrix);
  mesh.parent!.add(hull);
  // Which way the model faces, from its bones: toes point forward, the left shoulder is on its left.
  const at = (n: string) => bones.bone(n).getWorldPosition(new Vector3());
  const footL = at("foot.L");
  const fwd = at("toe.L").sub(footL).setY(0).normalize();
  const left = at("upper_arm.L").sub(at("upper_arm.R")).setY(0).normalize();
  const restWorld = new Map<string, Quaternion>();
  for (const b of mesh.skeleton.bones) restWorld.set(b.name, b.getWorldQuaternion(new Quaternion()));
  return { root, mesh, hullMat, bodyMat, bones, rest, restWorld, height, floorY: box.min.y, hipRest: bones.bone("spine").getWorldPosition(new Vector3()), halfway, leverEnds: new Map(), ankleRest: footL, toeRest: at("toe.L"), left, fwd };
}

const restWorld = (rig: Rig, name: string) => rig.restWorld.get(name.replace(/\./g, ""))!;
const restLocal = (rig: Rig, name: string) => rig.rest.get(name.replace(/\./g, ""))!;

/** The armpit's skin is shared between the arm and the chest. With the arm overhead the two are
 * turned half a circle apart, and skin averaged between them collapses into a crumple. So each
 * shoulder gets one more bone, turned half-way (turnHalfway), and the shared skin follows that
 * and whichever of the two is nearer. Nothing moves in the rest pose. */
function addHalfway(mesh: SkinnedMesh): Bone[] {
  const { bones, boneInverses } = mesh.skeleton;
  const g = mesh.geometry;
  const [idx, wt] = [g.attributes.skinIndex!, g.attributes.skinWeight!];
  const extra = ["L", "R"].map((k) => {
    const at = bones.findIndex((b) => b.name === `upper_arm${k}`);
    const arm = bones[at]!;
    const half = arm.clone(false);
    half.name = `upper_armHalf${k}`;
    arm.parent!.add(half);
    const to = bones.length + (k === "L" ? 0 : 1);
    for (let i = 0; i < idx.count; i++) {
      const of = [0, 1, 2, 3].map((j) => ({ j, name: bones[idx.getComponent(i, j)]?.name ?? "", w: wt.getComponent(i, j) }));
      const own = of.find((x) => x.name === arm.name && x.w > 0);
      const chest = of.filter((x) => x.w > 0 && /^(spine|shoulder)/.test(x.name));
      if (!own || !chest.length) continue;
      const a = own.w;
      if (a <= 0.5) {
        for (const x of chest) wt.setComponent(i, x.j, (x.w * (1 - 2 * a)) / (1 - a));
        idx.setComponent(i, own.j, to);
        wt.setComponent(i, own.j, 2 * a);
      } else {
        chest.forEach((x) => wt.setComponent(i, x.j, 0));
        wt.setComponent(i, own.j, 2 * a - 1);
        idx.setComponent(i, chest[0]!.j, to);
        wt.setComponent(i, chest[0]!.j, 2 * (1 - a));
      }
    }
    return { half, inverse: boneInverses[at]!.clone() };
  });
  mesh.bind(new BoneSet([...bones, ...extra.map((x) => x.half)], [...boneInverses, ...extra.map((x) => x.inverse)]), mesh.bindMatrix);
  return extra.map((x) => x.half);
}
/** Turn the half-way bones half as far from the chest as the arms are. */
function turnHalfway(rig: Rig) {
  const turned = (name: string) => rig.bones.bone(name).getWorldQuaternion(new Quaternion()).multiply(restWorld(rig, name).clone().invert());
  const chest = turned("spine.003");
  // An arm goes up by the front, never round by the back: counted from an arm held out in front, so
  // the half-way turn doesn't jump sides as the arm passes straight overhead.
  const front = new Quaternion().setFromUnitVectors(Y.clone().negate(), rig.fwd);
  for (const half of rig.halfway) {
    const arm = chest.clone().invert().multiply(turned(`upper_arm.${half.name.slice(-1)}`));
    if (arm.dot(front) < 0) arm.set(-arm.x, -arm.y, -arm.z, -arm.w);
    const w = Math.min(1, Math.max(-1, arm.w));
    const angle = Math.acos(w); // half the turn, past 90 degrees when it's more than half a circle
    const axis = new Vector3(arm.x, arm.y, arm.z);
    const mid = axis.lengthSq() < 1e-12 ? new Quaternion() : new Quaternion().setFromAxisAngle(axis.normalize(), angle);
    setWorld(half, chest.clone().multiply(mid).multiply(restWorld(rig, half.name)));
  }
}

/** Give a bone this world rotation, as a local one under its parent's current rotation. */
function setWorld(b: Bone, world: Quaternion) {
  b.updateWorldMatrix(true, false);
  const pq = b.parent!.getWorldQuaternion(new Quaternion());
  b.quaternion.copy(pq.invert().multiply(world));
  b.updateWorldMatrix(false, true);
}
function frameOf(dir: Vector3, side: Vector3) {
  const x = dir.clone().normalize();
  const z = new Vector3().crossVectors(x, side).normalize();
  const y = new Vector3().crossVectors(z, x);
  return new Matrix4().makeBasis(x, y, z);
}
/** Turn a bone from its rest rotation so its length points along `dir` and the side that faced
 * `restSide` at rest faces `side` (twist included). */
function orient(rig: Rig, name: string, dir: Vector3, side: Vector3, restSide: Vector3) {
  setWorld(rig.bones.bone(name), oriented(rig, name, dir, side, restSide));
}
/** The world rotation orient() gives. */
function oriented(rig: Rig, name: string, dir: Vector3, side: Vector3, restSide: Vector3): Quaternion {
  const r = restWorld(rig, name);
  const restDir = Y.clone().applyQuaternion(r);
  const m = frameOf(dir, side).multiply(frameOf(restDir, restSide).transpose());
  return new Quaternion().setFromRotationMatrix(m).multiply(r);
}

/** Bones aimed straight along a skeleton direction, parents first. */
const AIM = [
  ["spine", "spine"],
  ["spine.001", "spine"],
  ["spine.002", "spine"],
  ["spine.003", "spine"],
  ["spine.004", "head"],
  ["spine.005", "head"],
  ...["L", "R"].flatMap((k) => [
    [`upper_arm.${k}`, `upper_arm.${k}`],
    [`forearm.${k}`, `forearm.${k}`],
    [`thigh.${k}`, `thigh.${k}`],
    [`shin.${k}`, `shin.${k}`],
  ]),
] as const;
const FINGERS = ["f_index", "f_middle", "f_ring", "f_pinky"];
const FINGER_CURL = [70, 95, 70]; // degrees at each knuckle: a fist around a bar
const FINGER_FLAT = [-8, -14, -8]; // from the model's relaxed fingers to straight, on the floor
const THUMB_FLAT = [-25, -15, -10]; // up beside the hand, not down into the floor
const THUMB_CURL = [15, 35, 45];

function poseRig(rig: Rig, { s, palm, palmR, t }: ReturnType<typeof at>, demo: Demo) {
  for (const [name, q] of rig.rest) rig.bones.get(name)!.quaternion.copy(q);
  rig.root.position.set(0, 0, 0);
  rig.root.updateMatrixWorld(true);
  const wq = new Quaternion();
  for (const [i, [bone, key]] of AIM.entries()) {
    const b = rig.bones.get(bone);
    const d = key === "spine" && s.spine ? s.spine[i]!.y : s.dirs[key];
    if (!b || !d) continue;
    b.updateWorldMatrix(true, false);
    b.getWorldQuaternion(wq);
    if (bone.startsWith("upper_arm") && s.shrug) {
      // A shrug: the collarbone turns so the shoulder joint rises along the spine.
      const sh = rig.bones.bone(`shoulder.${bone.slice(-1)}`);
      sh.updateWorldMatrix(true, false);
      const from = sh.getWorldPosition(new Vector3());
      const joint = b.getWorldPosition(new Vector3());
      const lift = toModel(rig, s.axes.y).normalize().multiplyScalar(s.shrug * (rig.height / HEIGHT_CM));
      const turn = new Quaternion().setFromUnitVectors(joint.clone().sub(from).normalize(), joint.clone().add(lift).sub(from).normalize());
      setWorld(sh, turn.multiply(sh.getWorldQuaternion(new Quaternion())));
      b.updateWorldMatrix(true, false);
      b.getWorldQuaternion(wq);
    }
    const cur = Y.clone().applyQuaternion(wq);
    const along = toModel(rig, d).normalize();
    // An upper arm also turns about its length so the elbow folds toward the biceps (which
    // faces forward at rest), as a real elbow does: the shortest turn from rest can twist it
    // the wrong way round (arms raised overhead), and then the glow lands on the wrong side.
    const fore = bone.startsWith("upper_arm") ? s.dirs[`forearm.${bone.slice(-1)}`] : undefined;
    const bend = fore ? toModel(rig, fore).normalize().addScaledVector(along, -toModel(rig, fore).normalize().dot(along)) : undefined;
    if (bend && bend.length() > 0.05) orient(rig, bone, along, bend.normalize(), rig.fwd);
    else if (bone.startsWith("spine")) {
      // The spine and head keep the chest's facing, so a twist or roll of the torso shows.
      const fwd = toModel(rig, key === "spine" && s.spine ? s.spine[i]!.z : s.axes.z).normalize();
      orient(rig, bone, along, fwd.addScaledVector(along, -fwd.dot(along)).normalize(), rig.fwd);
    } else if (/^(thigh|shin)/.test(bone) && s.legs[bone.endsWith("L") ? 0 : 1]!.planted) {
      // A planted leg faces the way its toes point, knee and all (up, on a level thigh). The shortest
      // turn from rest rolls a leg set wide, and the ankle takes the twist.
      const leg = s.legs[bone.endsWith("L") ? 0 : 1]!;
      const toes = toModel(rig, leg.ahead!);
      const front = new Vector3().crossVectors(along, new Vector3().crossVectors(Y, toes)).normalize();
      orient(rig, bone, along, front, rig.fwd);
    } else setWorld(b, new Quaternion().setFromUnitVectors(cur, along).multiply(wq));
  }
  // Hands: the palm faces where the demo says, the forearm shares the twist, the fingers close.
  const curl = (name: string, deg: number) =>
    rig.bones
      .bone(name)
      .quaternion.copy(restLocal(rig, name))
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), (deg * Math.PI) / 180));
  const lift = demo.lift ? momentAt(demo.lift, t) : 0;
  const hand = (k: "L" | "R", F: Vector3) => {
    const m = k === "L" ? 1 : -1;
    const pv = k === "R" && palmR ? palmR : palm;
    const p = toModel(rig, [m * pv[0], pv[1], pv[2]]).normalize();
    const restPalm = rig.left.clone().multiplyScalar(-m); // at rest the palms face the thighs
    if (demo.hands === "flat" && !(demo.oneHand && k === "R")) {
      // Palm down, fingers forward and open. The wrist only bends back: the forearm's palm side is
      // where the palm would face with the wrist straight (toward the feet, when the forearm is upright).
      const fwd = rig.fwd.clone().setY(0).normalize();
      const down = Y.clone().negate();
      orient(rig, `forearm.${k}`, F, down.clone().applyQuaternion(new Quaternion().setFromUnitVectors(fwd, F)), restPalm);
      orient(rig, `hand.${k}`, fwd, down, restPalm);
      for (const f of FINGERS) FINGER_FLAT.forEach((deg, i) => curl(`${f}.0${i + 1}.${k}`, deg));
      THUMB_FLAT.forEach((deg, i) => curl(`thumb.0${i + 1}.${k}`, deg));
    } else {
      const open = demo.hands === "open";
      orient(rig, `forearm.${k}`, F, p, restPalm);
      // An open palm faces just where the demo says, the wrist bending to let it.
      const across = p.clone().addScaledVector(F, -F.dot(p)).normalize();
      const values = (k === "R" && demo.wristR) || demo.wrist;
      const w = values ? MathUtils.degToRad(momentAt(values, t)) : 0;
      if (open) orient(rig, `hand.${k}`, F.clone().addScaledVector(p, -F.dot(p)).normalize(), p, restPalm);
      else if (w) orient(rig, `hand.${k}`, F.clone().multiplyScalar(Math.cos(w)).addScaledVector(across, Math.sin(w)), across.clone().multiplyScalar(Math.cos(w)).addScaledVector(F, -Math.sin(w)), restPalm);
      else orient(rig, `hand.${k}`, F, p, restPalm);
      for (const f of FINGERS) (open ? FINGER_FLAT : FINGER_CURL).forEach((deg, i) => curl(`${f}.0${i + 1}.${k}`, deg));
      (open ? THUMB_FLAT : THUMB_CURL).forEach((deg, i) => curl(`thumb.0${i + 1}.${k}`, deg));
    }
    rig.bones.bone(`hand.${k}`).updateWorldMatrix(false, true);
  };
  for (const k of ["L", "R"] as const) hand(k, toModel(rig, s.dirs[`forearm.${k}`]!).normalize());
  // Feet: turned about the vertical to where the leg points the toes, then tipped from flat to
  // where the foot points (a planted foot stays flat unless it's up on its toes or on a bench; a
  // foot set by angles, as on a machine's footplate, follows its leg).
  for (const k of ["L", "R"] as const) {
    const flat = (v: Vector3) => v.setY(0).normalize();
    const r = restWorld(rig, `foot.${k}`);
    const dir = toModel(rig, s.dirs[`foot.${k}`]!).normalize();
    // Tipped past vertical, toes up (a leg press's platform) or down (laces on a bench behind), the
    // foot still faces forward: turned round instead, it would twist the ankle and put the sole down.
    const leg = s.legs[k === "L" ? 0 : 1]!;
    const want = leg.ahead ? toModel(rig, leg.ahead).normalize() : flat(dir.clone());
    const yaw = new Quaternion().setFromUnitVectors(flat(Y.clone().applyQuaternion(r)), want);
    const foot = new Quaternion().setFromUnitVectors(want, dir).multiply(yaw).multiply(r);
    if (!leg.planted) {
      // A leg swung up or a shin folded back can point the toes straight up or down, where turning
      // about the vertical has no answer and the foot would spin. There the top of the foot follows
      // the shin instead.
      const shin = toModel(rig, s.dirs[`shin.${k}`]!).normalize();
      // (Up on the toes or hanging it does all through, or the foot would turn on the way.)
      const swung = demo.toes || demo.hold ? 1 : MathUtils.smoothstep(shin.y, -Math.cos((50 * Math.PI) / 180), -Math.cos((75 * Math.PI) / 180)); // degrees from hanging
      if (swung > 0) foot.slerp(oriented(rig, `foot.${k}`, dir, shin.negate(), Y), swung);
    }
    setWorld(rig.bones.bone(`foot.${k}`), foot);
    // Up on the toes, they bend at the ball and lie flat.
    if (leg.pitch && leg.pitch > 0 && leg.pitch < 90) setWorld(rig.bones.bone(`toe.${k}`), yaw.clone().multiply(restWorld(rig, `toe.${k}`)));
    else if (demo.toes) {
      // On the toes with the body out level (a push-up), the foot points nearly straight down: the
      // toes point away from the shin.
      const ahead = flat(toModel(rig, s.dirs[`shin.${k}`]!)).negate();
      const turn = new Quaternion().setFromUnitVectors(flat(Y.clone().applyQuaternion(r)), ahead);
      setWorld(rig.bones.bone(`toe.${k}`), turn.multiply(restWorld(rig, `toe.${k}`)));
    }
  }
  // Keep the left ankle where it stands at rest, so the feet stay put.
  const ankle = rig.bones.bone("foot.L").getWorldPosition(new Vector3());
  rig.root.position.sub(ankle.sub(rig.ankleRest));
  const u = rig.height / HEIGHT_CM;
  rig.root.position.y += (demo.raise ?? 0) * u; // on a machine
  rig.root.updateMatrixWorld(true);
  if (demo.ground) {
    // On the floor (lying, kneeling, walking): the lowest point of the body rests on it.
    if (demo.ground === "chest") {
      // The hips rolling up: the shoulders keep their place, a torso's length behind it.
      const chest = rig.bones.bone("spine.004").getWorldPosition(new Vector3());
      const at = rig.hipRest.clone().add(toModel(rig, [0, 0, -BODY.torso]).multiplyScalar(u));
      rig.root.position.x -= chest.x - at.x;
      rig.root.position.z -= chest.z - at.z;
    } else if (demo.cycle || demo.ground === "hips") {
      // Walking in place, or the feet up: the hips keep their place over the floor, not a foot.
      const hip = rig.bones.bone("spine").getWorldPosition(new Vector3());
      rig.root.position.x -= hip.x - rig.hipRest.x;
      rig.root.position.z -= hip.z - rig.hipRest.z;
    }
    rig.root.updateMatrixWorld(true);
    rig.root.position.y += rig.floorY + (demo.raise ?? 0) * u - lowest(rig);
    rig.root.updateMatrixWorld(true);
  }
  if (demo.frame && rig.startAnkle) {
    // On a machine: the body goes where the pose's own frame puts it, not on the left foot.
    const a = s.legs[0]!.end;
    const o = rig.startAnkle;
    rig.root.position.add(toModel(rig, [a[0] - o[0], a[1] - BODY.ankle, a[2] - o[2]]).multiplyScalar(u));
    rig.root.updateMatrixWorld(true);
  }
  if (demo.standsRight && rig.startAnkle) {
    // The same frame, standing on the right foot: hung from the left, it would slide as that leg works.
    const a = s.legs[1]!.end;
    const o = rig.startAnkle;
    const to = rig.ankleRest.clone().add(toModel(rig, [a[0] - o[0], a[1] - BODY.ankle, a[2] - o[2]]).multiplyScalar(u));
    rig.root.position.add(to.sub(rig.bones.bone("foot.R").getWorldPosition(new Vector3())));
    rig.root.updateMatrixWorld(true);
  }
  if (demo.frame === "hips" && rig.startAnkle) {
    // The same frame, held by the hips: legs in the air would carry the body about with them.
    const root = s.legs[0]!.root;
    const joint = (k: string) => rig.bones.bone(`thigh.${k}`).getWorldPosition(new Vector3());
    rig.root.position.add(floorAt(rig, [s.hip[0] - rig.startAnkle[0], root[1], root[2] - rig.startAnkle[2]]).sub(joint("L").add(joint("R")).multiplyScalar(0.5)));
    rig.root.updateMatrixWorld(true);
  }
  // Both feet stay where they're planted: the model's legs aren't quite the skeleton's, so with only
  // the left one held the right would slide or lift as the hips drop. The body goes midway.
  const [left, right] = s.legs;
  if (left!.planted && right!.planted && !demo.ground && !demo.frame && !demo.hold) {
    const at = rig.bones.bone("foot.L").getWorldPosition(new Vector3());
    const to = at.clone().add(toModel(rig, [0, 1, 2].map((i) => right!.end[i]! - left!.end[i]!) as V).multiplyScalar(u));
    rig.root.position.add(to.clone().sub(rig.bones.bone("foot.R").getWorldPosition(new Vector3())).multiplyScalar(0.5));
    rig.root.updateMatrixWorld(true);
    standAt(rig, "L", at);
    standAt(rig, "R", to);
  }
  // Both hands stay where they grip: the model's arms aren't quite the skeleton's, so left alone
  // they'd slide along the bar as the arms bend.
  const grips = () => [gripPoint(rig, "L"), gripPoint(rig, "R")] as const;
  const [l0, r0] = grips();
  if (demo.hold) {
    // Held up by the hands: the grips stay put instead of the left foot, and the body moves.
    const [x, , z] = demo.hold;
    const y = demo.hold[1] + lift;
    const to = [floorAt(rig, [x, y, z]), floorAt(rig, [-x, y, z])] as const;
    // On the toes too (a push-up), the body pivots there and the arms bend to the hands.
    const move = to[0].clone().add(to[1]).sub(l0).sub(r0).multiplyScalar(0.5);
    if (demo.toes) {
      const back = rig.toeRest.clone().sub(rig.bones.bone("toe.L").getWorldPosition(new Vector3()));
      back.y += (demo.raise ?? 0) * u; // the toes up on a box
      // Side to side, the feet stay either side of the middle, wherever the hands take the body.
      const feet = rig.bones.bone("toe.L").getWorldPosition(new Vector3()).add(rig.bones.bone("toe.R").getWorldPosition(new Vector3())).multiplyScalar(0.5);
      move.copy(floorAt(rig, [0, 0, 0])).sub(feet).projectOnVector(rig.left).add(back.projectOnPlane(rig.left));
    }
    rig.root.position.add(move);
    rig.root.updateMatrixWorld(true);
    reachFor(rig, "L", to[0], hand, demo.hands === "flat");
    if (!demo.oneHand) reachFor(rig, "R", to[1], hand, demo.hands === "flat");
  } else if (rig.grip !== undefined) {
    const mid = l0.clone().add(r0).multiplyScalar(0.5);
    // Along the shoulders, unless the arms do different things: hands that nearly meet don't say.
    const across = demo.start.armsR ? l0.clone().sub(r0) : toModel(rig, s.axes.x);
    const half = across.setLength(rig.grip / 2);
    reachFor(rig, "L", mid.clone().add(half), hand);
    reachFor(rig, "R", mid.clone().sub(half), hand);
  }
  turnHalfway(rig);
}

/** Bend a leg so its ankle is at `target`, the knee staying on the side it's on and the foot
 * turned as it was. */
function standAt(rig: Rig, k: "L" | "R", target: Vector3) {
  const [thigh, shin, foot] = ["thigh", "shin", "foot"].map((n) => rig.bones.bone(`${n}.${k}`)) as [Bone, Bone, Bone];
  const [hip, knee, ankle] = [thigh, shin, foot].map((b) => b.getWorldPosition(new Vector3())) as [Vector3, Vector3, Vector3];
  const lies = foot.getWorldQuaternion(new Quaternion());
  const bent = kneeFor(hip, knee, target, knee.distanceTo(hip), ankle.distanceTo(knee), rig.height);
  const aim = (b: Bone, from: Vector3, to: Vector3) => setWorld(b, new Quaternion().setFromUnitVectors(from.normalize(), to.normalize()).multiply(b.getWorldQuaternion(new Quaternion())));
  const shinWas = ankle.clone().sub(knee);
  const thighTurn = new Quaternion().setFromUnitVectors(knee.clone().sub(hip).normalize(), bent.clone().sub(hip).normalize());
  aim(thigh, knee.clone().sub(hip), bent.clone().sub(hip));
  aim(shin, shinWas.applyQuaternion(thighTurn), target.clone().sub(bent));
  setWorld(foot, lies);
}
/** Where a limb's middle joint goes for its end to reach `target` (or as near as it can), staying on
 * the side `mid` is on. */
function kneeFor(root: Vector3, mid: Vector3, target: Vector3, l1: number, l2: number, height: number): Vector3 {
  const to = target.clone().sub(root);
  const d = Math.min(l1 + l2 - 1e-4 * height, to.length());
  to.normalize();
  const out = mid.clone().sub(root);
  out.addScaledVector(to, -out.dot(to)).normalize();
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  return root.clone().addScaledVector(to, along).addScaledVector(out, Math.sqrt(Math.max(0, l1 * l1 - along * along)));
}

/** Bend an arm so its grip lands on `target` (or as near as it reaches), the elbow staying on the
 * side it's on. `hand` turns the forearm and hand along a direction. A `flat` hand lies the same way
 * whatever the arm does, so its wrist is what the arm reaches with. */
function reachFor(rig: Rig, k: "L" | "R", target: Vector3, hand: (k: "L" | "R", F: Vector3) => void, flat = false) {
  const pos = (n: string) => rig.bones.bone(`${n}.${k}`).getWorldPosition(new Vector3());
  if (flat) target = target.clone().sub(gripPoint(rig, k)).add(pos("hand"));
  // The grip sits off the forearm's line, on a side that turns with the hand: a few rounds settle it.
  for (let i = 0; i < 5; i++) {
    const [root, elbow, wrist, grip] = [pos("upper_arm"), pos("forearm"), pos("hand"), flat ? pos("hand") : gripPoint(rig, k)];
    if (grip.distanceTo(target) < 1e-4 * rig.height) return;
    const l1 = elbow.distanceTo(root);
    const l2 = grip.distanceTo(elbow);
    const bent = kneeFor(root, elbow, target, l1, l2, rig.height);
    // Turn both bones by just as much as they need, keeping their roll.
    const swing = new Quaternion().setFromUnitVectors(elbow.clone().sub(root).normalize(), bent.clone().sub(root).normalize());
    const upper = rig.bones.bone(`upper_arm.${k}`);
    setWorld(upper, swing.multiply(upper.getWorldQuaternion(new Quaternion())));
    const turn = new Quaternion().setFromUnitVectors(grip.sub(elbow).normalize(), target.clone().sub(bent).normalize());
    hand(k, wrist.sub(elbow).applyQuaternion(turn).normalize());
  }
}

/** From the arm's bones to the middle of a bar in the crook of the elbow: the arm's thickness and the bar's. */
const CROOK = 5.5;
/** An Olympic barbell and its two sleeves, in cm. */
const BARBELL = 220;
const SLEEVE = 41;
/** How far a T-bar machine's grips stand up from its crossbar. */
const T_RISE = 14;
/** The radius of a strap round the ankle, over the skin. */
const STRAP = 5.5;
/** Props two hands hold as one, which can't change how far apart the hands are. */
const ONE_PIECE = new Set<Demo["prop"]>(["barbell", "barbell-back", "ez-bar", "trap-bar", "goblet-dumbbell", "kettlebell", "kettlebell-up", "kettlebell-swing", "plate", "wrist-roller"]);
/** Whether both hands are on one solid thing that moves with them: a bar, a bell, a cable's bar, or
 * a T-bar. Not a rope, whose ends part, nor a machine with a lever for each hand. */
export const oneGrip = (demo: Demo): boolean =>
  ONE_PIECE.has(demo.prop) ||
  (demo.gear ?? []).some(
    (g) => (g.kind === "cable" && (g.grip === "bar" || g.grip === "v")) || (g.kind === "landmine" && (g.grip === "v" || g.grip === "t")),
  );

/** Ready the model for a demo: what stays the same all through its rep. */
function fitTo(rig: Rig, demo: Demo) {
  rig.startAnkle = demo.frame ? skeleton(poseAt(demo, 0)).legs[0]!.end : undefined;
  rig.grip = undefined;
  // A machine's arm is welded to one end of its handle: the nearer one at the start, all rep long.
  rig.leverEnds = new Map();
  poseRig(rig, at(demo, 0), demo);
  for (const g of demo.gear ?? [])
    if (g.kind === "lever")
      rig.leverEnds.set(
        g,
        (["L", "R"] as const).map((k, i) => {
          const [little, thumb] = handleEnds(rig, k).map((e) => e.distanceTo(floorAt(rig, g.pivots[i]!))) as [number, number];
          return little < thumb ? 0 : 1;
        }) as [number, number],
      );
  if (!oneGrip(demo)) return;
  // The middle of what the poses give, so neither end of the rep moves far.
  const widths = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const f = at(demo, t);
    poseRig(rig, f, demo);
    return gripPoint(rig, "L").distanceTo(gripPoint(rig, "R"));
  });
  rig.grip = (Math.min(...widths) + Math.max(...widths)) / 2;
}

/** The lowest point of the posed body: what rests on the floor. */
function lowest(rig: Rig): number {
  const g = rig.mesh.geometry;
  const p = new Vector3();
  let y = Infinity;
  for (let i = 0; i < g.attributes.position!.count; i++) y = Math.min(y, rig.mesh.getVertexPosition(i, p).applyMatrix4(rig.mesh.matrixWorld).y);
  return y;
}

/** A demo's equipment, each piece named for the overlap checks. */
function solidsOf(props: Group, gear: Group, demo: Demo): Mesh[] {
  const solids: Mesh[] = [];
  props.traverse((o) => o instanceof Mesh && solids.push(Object.assign(o, { userData: { what: demo.prop } })));
  gear.traverse((o) => o instanceof Mesh && solids.push(Object.assign(o, { userData: { what: "gear" } })));
  return solids;
}

/** Bones whose skin is left out of overlap checks: hands close around what they hold. */
const HELD_BY = /^(hand|f_|thumb|palm)/;
/** How much of the view all round a point some surface fills: about 1 inside a closed one, 0
 * outside (its winding number). The side of the nearest triangle alone gets it wrong beside a sharp
 * fold, such as an armpit. */
function winding(q: Vector3, tris: Triangle[]): number {
  const [a, b, c] = WINDING;
  let sum = 0;
  for (const t of tris) {
    a.subVectors(t.a, q);
    b.subVectors(t.b, q);
    c.subVectors(t.c, q);
    const [la, lb, lc] = [a.length(), b.length(), c.length()];
    const over = a.dot(b) * lc + b.dot(c) * la + c.dot(a) * lb + la * lb * lc;
    sum += 2 * Math.atan2(a.dot(b.cross(c)), over);
  }
  return Math.abs(sum) / (4 * Math.PI);
}
const WINDING = [new Vector3(), new Vector3(), new Vector3()] as const;

const EDGE_GIVE = 2;
/** The deepest a posed body vertex sits inside a cylinder, box or sphere among `solids`. */
function deepest(rig: Rig, solids: Mesh[], give = EDGE_GIVE): Overlap | undefined {
  const u = rig.height / HEIGHT_CM;
  const g = rig.mesh.geometry;
  const idx = g.attributes.skinIndex!;
  const wt = g.attributes.skinWeight!;
  const bones = rig.mesh.skeleton.bones;
  const inv = solids.map((m) => m.matrixWorld.clone().invert());
  const scales = solids.map((m) => new Vector3().setFromMatrixScale(m.matrixWorld));
  let best: Overlap | undefined;
  const p = new Vector3();
  const q = new Vector3();
  for (let i = 0; i < g.attributes.position!.count; i++) {
    let top = 0;
    for (let k = 1; k < 4; k++) if (wt.getComponent(i, k) > wt.getComponent(i, top)) top = k;
    const bone = bones[idx.getComponent(i, top)]!.name;
    if (HELD_BY.test(bone)) continue;
    rig.mesh.getVertexPosition(i, p).applyMatrix4(rig.mesh.matrixWorld);
    solids.forEach((m, j) => {
      q.copy(p).applyMatrix4(inv[j]!);
      const sc = scales[j]!;
      const geo = m.geometry;
      let depth = 0;
      if (geo instanceof CylinderGeometry) {
        const r = geo.parameters.radiusTop;
        const h = geo.parameters.height / 2;
        const radial = Math.hypot(q.x, q.z);
        if (radial < r && Math.abs(q.y) < h) depth = Math.min((r - radial) * sc.x, (h - Math.abs(q.y)) * sc.y);
      } else if (geo instanceof BoxGeometry) {
        const d = [0.5 - Math.abs(q.x), 0.5 - Math.abs(q.y), 0.5 - Math.abs(q.z)];
        if (d.every((x) => x > 0)) depth = Math.min(d[0]! * sc.x, d[1]! * sc.y, d[2]! * sc.z);
      } else if (geo instanceof SphereGeometry) {
        const r = geo.parameters.radius;
        if (q.length() < r) depth = (r - q.length()) * sc.x;
      }
      depth /= u;
      if (depth > (best?.depth ?? 0)) best = { depth, what: m.userData.what as string, into: bone };
    });
  }
  // A thin bar or handle can pass between the body's vertices, so also walk along each one's
  // axis and test those points against the posed surface (the nearest triangle, and which side
  // of it the point is on).
  const tri = g.index!;
  const n = tri.count / 3;
  const pos = Array.from({ length: g.attributes.position!.count }, (_, i) => rig.mesh.getVertexPosition(i, new Vector3()).applyMatrix4(rig.mesh.matrixWorld));
  const boneOf = (i: number) => {
    let top = 0;
    for (let k = 1; k < 4; k++) if (wt.getComponent(i, k) > wt.getComponent(i, top)) top = k;
    return bones[idx.getComponent(i, top)]!.name;
  };
  const tris = Array.from({ length: n }, (_, f) => {
    const [a, b, c] = [tri.getX(3 * f), tri.getX(3 * f + 1), tri.getX(3 * f + 2)];
    const t = new Triangle(pos[a], pos[b], pos[c]);
    return { t, normal: t.getNormal(new Vector3()), bone: boneOf(a), held: [a, b, c].some((v) => HELD_BY.test(boneOf(v))) };
  });
  const whole = tris.map((x) => x.t);
  const within = (q: Vector3) => winding(q, whole) > 0.5;
  const near = new Vector3();
  const close = new Vector3();
  /** The skin nearest a point: how far, and which triangle (`near` is the spot on it). */
  const nearest = (q: Vector3): [number, (typeof tris)[number] | undefined] => {
    let d = Infinity;
    let hit: (typeof tris)[number] | undefined;
    for (const f of tris) {
      f.t.closestPointToPoint(q, close);
      const dd = close.distanceToSquared(q);
      if (dd < d) [d, hit] = [dd, f], near.copy(close);
    }
    return [Math.sqrt(d), hit];
  };
  const body = new Box3().setFromPoints(pos);
  /** A pad's or bench's edges can sink between vertices too: walk all twelve. Flesh gives a little
   * where it rests on one, so only over `give` cm counts. */
  const edges = (m: Mesh, sc: Vector3) => {
    for (const i of [0, 1, 2]) {
      const [a, b] = [(i + 1) % 3, (i + 2) % 3];
      const steps = Math.ceil(sc.getComponent(i) / u / 2);
      for (const [sa, sb] of [[-0.5, -0.5], [-0.5, 0.5], [0.5, -0.5], [0.5, 0.5]] as const)
        for (let k = 0; k <= steps; k++) {
          p.setComponent(i, k / steps - 0.5).setComponent(a, sa).setComponent(b, sb).applyMatrix4(m.matrixWorld);
          if (!body.containsPoint(p)) continue;
          const [d, hit] = nearest(p);
          if (!hit || hit.held || d / u <= Math.max(give, best?.depth ?? 0) || p.clone().sub(near).dot(hit.normal) >= 0 || !within(p)) continue;
          best = { depth: d / u, what: m.userData.what as string, into: hit.bone };
        }
    }
  };
  solids.forEach((m, j) => {
    const geo = m.geometry;
    const sc = scales[j]!;
    let [r, h] = [0, 0];
    const axis = new Vector3(0, 1, 0);
    if (geo instanceof CylinderGeometry) [r, h] = [geo.parameters.radiusTop * sc.x, geo.parameters.height * sc.y];
    else if (geo instanceof BoxGeometry) {
      // A square bar or post is as thin (Grant, 2026-12-23: one ran through the chest unseen).
      const long = [0, 1, 2].reduce((a, b) => (sc.getComponent(b) > sc.getComponent(a) ? b : a));
      h = sc.getComponent(long);
      r = Math.max(...[0, 1, 2].filter((i) => i !== long).map((i) => sc.getComponent(i))) / 2;
      axis.set(0, 0, 0).setComponent(long, 1);
    } else return;
    if (r / u > 4) {
      if (geo instanceof BoxGeometry) edges(m, sc);
      return; // plates and bells: the vertex test above covers them
    }
    axis.applyQuaternion(m.getWorldQuaternion(new Quaternion()));
    const centre = m.getWorldPosition(new Vector3());
    const steps = Math.ceil(h / u);
    for (let k = 0; k <= steps; k++) {
      p.copy(centre).addScaledVector(axis, h * (k / steps - 0.5));
      const [d, hit] = nearest(p);
      if (!hit || hit.held) continue;
      if (p.clone().sub(near).dot(hit.normal) >= 0) {
        // Its middle is outside the skin, but its side may still be in (beside it, not past its end).
        const graze = (r - d) / u;
        const beside = Math.abs(near.clone().sub(centre).dot(axis)) < h / 2;
        if (beside && graze > (best?.depth ?? 0)) best = { depth: graze, what: m.userData.what as string, into: hit.bone };
        continue;
      }
      const depth = (d + r) / u;
      if (depth < 15 && depth > (best?.depth ?? 0) && within(p)) best = { depth, what: m.userData.what as string, into: hit.bone };
    }
  });
  return best;
}

/** A floor-frame point (left ankle at x 0, z 0, y 0 the floor) in the model's space. */
function floorAt(rig: Rig, p: V): Vector3 {
  return new Vector3(rig.ankleRest.x, rig.floorY, rig.ankleRest.z).add(toModel(rig, p).multiplyScalar(rig.height / HEIGHT_CM));
}

/** Inside the closed fist: where a bar or handle runs. */
function gripPoint(rig: Rig, k: string): Vector3 {
  const at = (n: string) => rig.bones.bone(n).getWorldPosition(new Vector3());
  const knuckles = at(`f_middle.01.${k}`).add(at(`f_ring.01.${k}`)).multiplyScalar(0.5);
  const tips = at(`f_middle.03.${k}`).add(at(`f_ring.03.${k}`)).multiplyScalar(0.5);
  return knuckles.lerp(tips, 0.5);
}

/** The two ends of a machine's handle across a fist: the little finger's, then the thumb's. */
function handleEnds(rig: Rig, k: "L" | "R"): [Vector3, Vector3] {
  const at = (n: string) => rig.bones.bone(n).getWorldPosition(new Vector3());
  const along = at(`f_index.01.${k}`).sub(at(`f_pinky.01.${k}`)).normalize().multiplyScalar((7 * rig.height) / HEIGHT_CM);
  const g = gripPoint(rig, k);
  return [g.clone().sub(along), g.add(along)];
}

/** The demo's equipment, built once and moved to the hands each frame. */
interface Props {
  group: Group;
  plates: Mesh[];
  /** Move the props to the hands; `palm` is where the left palm faces (Demo.palm). */
  place(rig: Rig, s: Skeleton, palm: V, t?: number): void;
}
function makeProps(rig: Rig, demo: Demo, plateMat: Material, barMat: Material): Props {
  const group = new Group();
  const u = rig.height / HEIGHT_CM;
  const cyl = (r: number, h: number, m: Material) => {
    const c = new Mesh(new CylinderGeometry(r, r, h, 32), m);
    group.add(c);
    return c;
  };
  const put = (c: Mesh, at: Vector3, axis: Vector3) => {
    c.position.copy(at);
    c.quaternion.setFromUnitVectors(Y, axis);
  };
  if (demo.prop === "none") return { group, plates: [], place() {} };
  /** A cylinder between two points. */
  const rod = (r: number, m: Material) => {
    const c = new Mesh(new CylinderGeometry(r, r, 1, 16), m);
    group.add(c);
    return (a: Vector3, b: Vector3) => {
      const d = b.clone().sub(a);
      c.position.copy(a).addScaledVector(d, 0.5);
      c.quaternion.setFromUnitVectors(Y, d.clone().normalize());
      c.scale.set(1, d.length(), 1);
    };
  };
  const mid = () => gripPoint(rig, "L").add(gripPoint(rig, "R")).multiplyScalar(0.5);
  if (demo.prop === "trap-bar") {
    // Handles at the grips, running front to back; a frame around them; sleeves out to the sides.
    const handles = [rod(1.4 * u, barMat), rod(1.4 * u, barMat)];
    const frame = Array.from({ length: 8 }, () => rod(1.6 * u, barMat));
    const sleeves = [rod(2.5 * u, barMat), rod(2.5 * u, barMat)];
    const plates = [0, 1, 2, 3].map(() => cyl(22 * u, 5 * u, plateMat));
    return {
      group,
      plates,
      place() {
        const gl = gripPoint(rig, "L");
        const gr = gripPoint(rig, "R");
        const c = gl.clone().add(gr).multiplyScalar(0.5);
        const across = gl.clone().sub(gr).setY(0).normalize();
        const fwd = rig.fwd.clone();
        const w = gl.clone().sub(c).dot(across); // half the grip width
        const p = (x: number, z: number) => c.clone().addScaledVector(across, x * u).addScaledVector(fwd, z * u);
        const pw = (x: number, z: number) => c.clone().addScaledVector(across, x).addScaledVector(fwd, z * u);
        handles[0]!(pw(w, -9), pw(w, 9));
        handles[1]!(pw(-w, -9), pw(-w, 9));
        const side = w / u + 9;
        const ring = [p(side, -16), p(side, 16), p(16, 34), p(-16, 34), p(-side, 16), p(-side, -16), p(-16, -34), p(16, -34)];
        frame.forEach((f, i) => f(ring[i]!, ring[(i + 1) % ring.length]!));
        sleeves[0]!(p(side, 0), p(side + 40, 0));
        sleeves[1]!(p(-side, 0), p(-side - 40, 0));
        [side + 24, side + 30, -side - 24, -side - 30].forEach((x, i) => put(plates[i]!, p(x, 0), across));
      },
    };
  }
  if (demo.prop === "kettlebell-rack" || demo.prop === "kettlebell-racks") {
    // In the left hand (or each), the bell resting on the back of the forearm, just below the wrist.
    const bells = (demo.prop === "kettlebell-rack" ? (["L"] as const) : (["L", "R"] as const)).map((k) => {
      const bell = new Mesh(new SphereGeometry(10 * u, 32, 24), plateMat);
      const horn = new Mesh(new TorusGeometry(6 * u, 1.2 * u, 12, 32), barMat);
      group.add(bell, horn);
      return { k, bell, horn };
    });
    return {
      group,
      plates: bells.flatMap((b) => [b.bell, b.horn]),
      place(rig, s, palm, t = 0) {
        for (const { k, bell, horn } of bells) {
          const c = gripPoint(rig, k);
          const F = toModel(rig, s.dirs[`forearm.${k}`]!).normalize();
          // The back of the hand, square to the forearm.
          const faces = k === "R" && demo.palmR ? palmAt(demo.palmR, t) : palm;
          const back = toModel(rig, [k === "R" ? -faces[0] : faces[0], faces[1], faces[2]]).negate();
          back.addScaledVector(F, -back.dot(F)).normalize();
          const at = (n: string) => rig.bones.bone(n).getWorldPosition(new Vector3());
          const across = at(`f_index.01.${k}`).sub(at(`f_pinky.01.${k}`)).normalize();
          bell.position.copy(c).addScaledVector(F, -9 * u).addScaledVector(back, 12 * u);
          const toBell = bell.position.clone().sub(c);
          horn.position.copy(c).addScaledVector(toBell, 0.45);
          horn.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), new Vector3().crossVectors(across, toBell).normalize());
        }
      },
    };
  }
  if (demo.prop === "plates") {
    // Face to face between the palms.
    const plates = [cyl(10 * u, 2.2 * u, plateMat), cyl(10 * u, 2.2 * u, plateMat)];
    return {
      group,
      plates,
      place(rig, s) {
        const across = toModel(rig, s.axes.x).normalize();
        plates.forEach((p, i) => put(p, mid().addScaledVector(across, (i ? -1.2 : 1.2) * u), across));
      },
    };
  }
  if (demo.prop === "kettlebell-swing" || demo.prop === "kettlebell-swing-left") {
    const both = demo.prop === "kettlebell-swing";
    // Held by the handle, the bell carried on along the line of the arms.
    const bell = new Mesh(new SphereGeometry(10 * u, 32, 24), plateMat);
    const horn = new Mesh(new TorusGeometry(7 * u, 1.2 * u, 12, 32), barMat);
    group.add(bell, horn);
    return {
      group,
      plates: [bell, horn],
      place(rig, s) {
        const c = both ? gripPoint(rig, "L").add(gripPoint(rig, "R")).multiplyScalar(0.5) : gripPoint(rig, "L");
        const along = toModel(rig, s.dirs["forearm.L"]!);
        if (both) along.add(toModel(rig, s.dirs["forearm.R"]!));
        along.normalize();
        const across = toModel(rig, s.axes.x).normalize();
        horn.position.copy(c).addScaledVector(along, 4 * u);
        horn.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), new Vector3().crossVectors(across, along).normalize());
        bell.position.copy(c).addScaledVector(along, 17 * u);
      },
    };
  }
  if (demo.prop === "goblet-dumbbell") {
    // Upright, the top plate resting on the cupped hands.
    const handle = cyl(1.6 * u, 18 * u, barMat);
    const ends = [cyl(9 * u, 5 * u, plateMat), cyl(9 * u, 5 * u, plateMat)];
    return {
      group,
      plates: [handle, ...ends],
      place() {
        const top = mid().addScaledVector(Y, 3.5 * u);
        put(ends[0]!, top, Y);
        put(handle, top.clone().addScaledVector(Y, -10 * u), Y);
        put(ends[1]!, top.clone().addScaledVector(Y, -20 * u), Y);
      },
    };
  }
  if (demo.prop === "medicine-ball") {
    // A ball between the palms, in front of them.
    const ball = new Mesh(new SphereGeometry(12 * u, 32, 24), plateMat);
    group.add(ball);
    return {
      group,
      plates: [ball],
      place(rig, s, _palm, t = 0) {
        ball.position.copy(mid()).addScaledVector(toModel(rig, s.axes.z).normalize(), 6 * u);
        const fl = demo.flight;
        if (fl && t > fl.from && t < fl.to) {
          // Thrown: out to the target and back into the hands, fastest leaving and arriving.
          const k = Math.sin((Math.PI * (t - fl.from)) / (fl.to - fl.from));
          ball.position.lerp(floorAt(rig, fl.at), k);
        }
      },
    };
  }
  if (demo.prop === "kettlebell-carry" || demo.prop === "kettlebell-carry-right" || demo.prop === "kettlebells") {
    // Hanging at arm's length: the handle across the left fist (or each), the bell under it.
    const bells = (demo.prop === "kettlebells" ? (["L", "R"] as const) : demo.prop === "kettlebell-carry-right" ? (["R"] as const) : (["L"] as const)).map((k) => {
      const bell = new Mesh(new SphereGeometry(10 * u, 32, 24), plateMat);
      group.add(bell);
      return { k, bell, handle: cyl(1.3 * u, 14 * u, barMat) };
    });
    return {
      group,
      plates: bells.flatMap((b) => [b.bell, b.handle]),
      place(rig) {
        const at = (n: string) => rig.bones.bone(n).getWorldPosition(new Vector3());
        for (const { k, bell, handle } of bells) {
          const g = gripPoint(rig, k);
          handle.position.copy(g);
          handle.quaternion.setFromUnitVectors(Y, at(`f_index.01.${k}`).sub(at(`f_pinky.01.${k}`)).normalize());
          bell.position.copy(g).addScaledVector(Y, -15 * u);
        }
      },
    };
  }
  if (demo.prop === "plate") {
    const plate = cyl(16 * u, 3 * u, plateMat);
    const hole = cyl(2.5 * u, 3.4 * u, barMat);
    return {
      group,
      plates: [plate, hole],
      place(rig, s) {
        const facing = new Vector3().crossVectors(toModel(rig, s.axes.x).normalize(), Y).normalize();
        for (const p of [plate, hole]) put(p, mid(), facing);
      },
    };
  }
  if (demo.prop === "wrist-roller") {
    const roller = cyl(1.8 * u, 46 * u, barMat);
    const plate = cyl(11 * u, 4 * u, plateMat);
    const rope = rod(0.7 * u, barMat);
    return {
      group,
      plates: [plate],
      place(rig, s, _palm, t = 0) {
        const axis = toModel(rig, s.axes.x).normalize();
        put(roller, mid(), axis);
        const end = mid().addScaledVector(Y, -(78 - 46 * t) * u);
        rope(mid(), end);
        put(plate, end.addScaledVector(Y, -11 * u), axis);
      },
    };
  }
  if (demo.prop === "kettlebell" || demo.prop === "kettlebell-up") {
    // Held by the horns, the bell hanging below the hands (or standing over them).
    const down = demo.prop === "kettlebell" ? -14 : 14;
    const bell = new Mesh(new SphereGeometry(10 * u, 32, 24), plateMat);
    const horn = new Mesh(new TorusGeometry(7 * u, 1.2 * u, 12, 32), barMat);
    group.add(bell, horn);
    return {
      group,
      plates: [bell, horn],
      place(rig, s) {
        const c = mid();
        const across = toModel(rig, s.axes.x).normalize();
        horn.position.copy(c);
        horn.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), new Vector3().crossVectors(across, Y).normalize());
        bell.position.copy(c).addScaledVector(Y, down * u);
      },
    };
  }
  if (demo.prop === "dumbbells" || demo.prop === "dumbbell") {
    const parts = (demo.prop === "dumbbell" ? ["L"] : ["L", "R"]).map((k) => ({ k, handle: cyl(1.3 * u, 16 * u, barMat), ends: [cyl(6.5 * u, 3.5 * u, plateMat), cyl(6.5 * u, 3.5 * u, plateMat)] }));
    return {
      group,
      plates: parts.flatMap((p) => [p.handle, ...p.ends]),
      place(rig) {
        for (const p of parts) {
          // The handle runs across the fist, along the knuckles.
          const at = (n: string) => rig.bones.bone(n).getWorldPosition(new Vector3());
          const axis = at(`f_index.01.${p.k}`).sub(at(`f_pinky.01.${p.k}`)).normalize();
          const c = gripPoint(rig, p.k);
          put(p.handle, c, axis);
          p.ends.forEach((e, i) => put(e, c.clone().addScaledVector(axis, (i ? -7 : 7) * u), axis));
        }
      },
    };
  }
  if (demo.prop === "ez-bar") {
    // A 120 cm bar, bent into a shallow W between the hands: each grip sits on an angled section.
    const zig = Array.from({ length: 7 }, () => rod(1.4 * u, barMat));
    const sleeves = [rod(2.5 * u, barMat), rod(2.5 * u, barMat)];
    const plates = [44, 50, -44, -50].map((off) => ({ off, m: cyl(18 * u, 4 * u, plateMat) }));
    return {
      group,
      plates: plates.map((p) => p.m),
      place(rig, _s, palm) {
        const gl = gripPoint(rig, "L");
        const gr = gripPoint(rig, "R");
        const c = gl.clone().add(gr).multiplyScalar(0.5);
        const axis = gl.clone().sub(gr).normalize();
        const w = gl.distanceTo(gr) / 2;
        // Bends rise and fall across the palm's facing, squared to the bar.
        const off = toModel(rig, palm).normalize();
        off.addScaledVector(axis, -off.dot(axis)).normalize();
        const at = (x: number, z: number) => c.clone().addScaledVector(axis, x).addScaledVector(off, z * u);
        const pts = [at(-w - 6 * u, -1.5), at(-w + 6 * u, 1.5), at(-w + 12 * u, -1.5), at(w - 12 * u, -1.5), at(w - 6 * u, 1.5), at(w + 6 * u, -1.5)];
        const run = [at(-w - 14 * u, -1.5), ...pts, at(w + 14 * u, -1.5)];
        zig.forEach((z, i) => z(run[i]!, run[i + 1]!));
        sleeves[0]!(run[run.length - 1]!, c.clone().addScaledVector(axis, 60 * u).addScaledVector(off, -1.5 * u));
        sleeves[1]!(run[0]!, c.clone().addScaledVector(axis, -60 * u).addScaledVector(off, -1.5 * u));
        for (const p of plates) put(p.m, c.clone().addScaledVector(axis, p.off * u).addScaledVector(off, -1.5 * u), axis);
      },
    };
  }
  /** The bar's middle: between the fists, or in the crooks of the elbows. */
  const barMiddle = (rig: Rig) => {
    if (demo.prop !== "barbell-elbows") return gripPoint(rig, "L").add(gripPoint(rig, "R")).multiplyScalar(0.5);
    const crook = (k: "L" | "R") => {
      const [shoulder, elbow, wrist] = ["upper_arm", "forearm", "hand"].map((b) => rig.bones.bone(`${b}.${k}`).getWorldPosition(new Vector3())) as [Vector3, Vector3, Vector3];
      const [up, out] = [shoulder.sub(elbow).normalize(), wrist.sub(elbow).normalize()];
      return elbow.addScaledVector(up.clone().add(out).normalize(), (CROOK * u) / Math.sin(up.angleTo(out) / 2));
    };
    return crook("L").add(crook("R")).multiplyScalar(0.5);
  };
  const bar = cyl(1.4 * u, 216 * u, barMat);
  const plates = [70, 76, -70, -76].map((off) => ({ off, m: cyl(22 * u, 5 * u, plateMat) }));
  return {
    group,
    plates: plates.map((p) => p.m),
    place(rig, s) {
      const c = barMiddle(rig);
      const axis = toModel(rig, s.axes.x).normalize();
      put(bar, c, axis);
      for (const p of plates) put(p.m, c.clone().addScaledVector(axis, p.off * u), axis);
    },
  };
}

/** Whether a wall the figure faces, down to the floor, covers it from in front (one for a high target
 * doesn't). */
export function hidesFromFront(demo: Pick<Demo, "gear">): boolean {
  return !!demo.gear?.some((g) => g.kind === "wall" && g.z > 0 && (g.from ?? 0) < 170);
}

/** Whether some of the demo's equipment is broad enough to hide the body from behind: a backrest, a
 * bench, a wall, a weight stack. Bars, rails, posts and rollers alone aren't, so a pull-up bar
 * stays solid. */
export function hidesFromBehind(demo: Pick<Demo, "gear">): boolean {
  return (demo.gear ?? []).some((g) => {
    if (g.kind === "block") {
      // How tall it stands once tipped: a backrest's size is given lying flat.
      const tilt = ((g.tilt ?? 0) * Math.PI) / 180;
      const tall = Math.abs(g.size[1] * Math.cos(tilt)) + Math.abs(g.size[2] * Math.sin(tilt));
      return g.size[0] > 8 && tall > 8;
    }
    if (g.kind === "pad") return g.on === "back";
    return g.kind === "bench" || g.kind === "wall" || g.kind === "cable";
  });
}

/** A band's way from behind the figure to a hand: straight, or along the outside of the shoulder,
 * elbow and wrist when they're in its way (seen from above). Its height changes evenly along the way. */
function roundArm(rig: Rig, k: "L" | "R", from: Vector3, to: Vector3): Vector3[] {
  const u = rig.height / HEIGHT_CM;
  const at = (n: string) => rig.bones.bone(`${n}.${k}`).getWorldPosition(new Vector3());
  const out = rig.left.clone().multiplyScalar(k === "L" ? 1 : -1);
  const flat = (v: Vector3) => [v.dot(out), v.dot(rig.fwd)] as const;
  const path = [from];
  // Square to the forearm: behind it when it points sideways, outside it when it points ahead.
  const fore = flat(at("hand").sub(at("forearm")));
  const beside = (v: Vector3, cm: number) =>
    v.addScaledVector(out, (cm * u * fore[1]) / Math.hypot(...fore)).addScaledVector(rig.fwd, (-cm * u * fore[0]) / Math.hypot(...fore));
  for (const v of [at("upper_arm").addScaledVector(out, 8.5 * u), beside(at("forearm"), 7), beside(at("hand"), 5), beside(to.clone(), 4)]) {
    // Keep only the outermost line: drop a corner the next stretch passes outside of.
    while (path.length > 1) {
      const [a, b, c] = [flat(path.at(-2)!), flat(path.at(-1)!), flat(v)];
      const outside = a[0] + ((c[0] - a[0]) * (b[1] - a[1])) / (c[1] - a[1]);
      if (outside < b[0] && c[1] > b[1]) break;
      path.pop();
    }
    path.push(v);
  }
  const runs = path.slice(1).map((p, i) => Math.hypot(flat(p)[0] - flat(path[i]!)[0], flat(p)[1] - flat(path[i]!)[1]));
  const whole = runs.reduce((a, b) => a + b, 0);
  let gone = 0;
  return path.map((p, i) => {
    if (i) gone += runs[i - 1]!;
    return p.clone().setY(from.y + ((to.y - from.y) * gone) / whole);
  });
}

/** The demo's fixed equipment. Bench and wall are placed once; a Smith machine's rails follow
 * the bar across, staying upright. */
function makeGear(rig: Rig, demo: Demo, mat: Material, cableMat: Material, barMat: Material, plateMat: Material): { group: Group; fixed: Mesh[]; place(rig: Rig): void } {
  const group = new Group();
  const fixed: Mesh[] = [];
  const u = rig.height / HEIGHT_CM;
  const box = (w: number, h: number, d: number, at: V) => {
    const m = new Mesh(new BoxGeometry(1, 1, 1), mat);
    m.scale.copy(toModel(rig, [w, h, d]).multiplyScalar(u)).set(Math.abs(m.scale.x), Math.abs(m.scale.y), Math.abs(m.scale.z));
    m.position.copy(floorAt(rig, at));
    group.add(m);
    return m;
  };
  const rails: Mesh[] = [];
  const rod = (r: number, m: Material = mat) => {
    const c = new Mesh(new CylinderGeometry(r * u, r * u, 1, r > 5 ? 32 : 12), m);
    group.add(c);
    return (a: Vector3, b: Vector3) => {
      const d = b.clone().sub(a);
      c.position.copy(a).addScaledVector(d, 0.5);
      c.quaternion.setFromUnitVectors(Y, d.clone().normalize());
      c.scale.set(1, d.length(), 1);
    };
  };
  const cables: { pulley: Vector3; grip: "rope" | "bar" | "v" | "left" | "right" | "ankle"; rope: number; rods: ((a: Vector3, b: Vector3) => void)[] }[] = [];
  const pads: { on: PadOn; meshes: Mesh[] }[] = [];
  const levers: { gear: Gear; pivots: Vector3[]; handles: Mesh[]; arms: ((a: Vector3, b: Vector3) => void)[] }[] = [];
  const bands: { from: Vector3; k: "L" | "R"; around: boolean; runs: ReturnType<typeof rod>[]; handle: ReturnType<typeof rod> }[] = [];
  const kneeBands: { from: Vector3; runs: ReturnType<typeof rod>[] }[] = [];
  const belts: { drop: number; ropes: ((a: Vector3, b: Vector3) => void)[]; plate: Mesh }[] = [];
  const handBands: ((a: Vector3, b: Vector3) => void)[] = [];
  const wheels: { handle: (a: Vector3, b: Vector3) => void; tyre: (a: Vector3, b: Vector3) => void }[] = [];
  const landmines: { from: Vector3; grip: "v" | "left" | "end" | "t"; bar: ReturnType<typeof rod>; ends: ReturnType<typeof rod>[]; plate: ReturnType<typeof rod>; handle: ReturnType<typeof rod>[] }[] = [];
  const unit = new BoxGeometry(1, 1, 1);
  for (const g of demo.gear ?? []) {
    if (g.kind === "landmine") {
      box(16, 6, 16, [g.at[0], 3, g.at[2]]);
      landmines.push({ from: floorAt(rig, g.at), grip: g.grip, bar: rod(1.6, barMat), ends: g.grip === "end" ? [] : [2.5, 3.6, 2.5, 3.6].map((r) => rod(r, barMat)), plate: rod(14, plateMat), handle: (g.grip === "v" ? [1.3, 0.8, 0.8, 1.3, 0.8, 0.8] : g.grip === "t" ? [1.4, 1.4, 1.4, 1.4, 1.4] : []).map((r) => rod(r, barMat)) });
    }
    if (g.kind === "handBand") handBands.push(rod(0.9, cableMat));
    if (g.kind === "wheel") wheels.push({ handle: rod(1.4, barMat), tyre: rod(9, plateMat) });
    if (g.kind === "band") bands.push({ from: floorAt(rig, g.at), k: g.hand === "left" ? "L" : "R", around: !!g.around, runs: [0, 1, 2, 3].map(() => rod(0.8, cableMat)), handle: rod(1.4, barMat) });
    if (g.kind === "belt") {
      const plate = new Mesh(new CylinderGeometry(12 * u, 12 * u, 5 * u, 32), plateMat);
      plate.rotation.z = Math.PI / 2;
      group.add(plate);
      belts.push({ drop: g.drop * u, ropes: [rod(0.7, cableMat), rod(0.7, cableMat), rod(0.7, cableMat)], plate });
    }
    if (g.kind === "kneeBand") kneeBands.push({ from: floorAt(rig, g.at), runs: [0, 1, 2].map(() => rod(0.9, cableMat)) });
    if (g.kind === "pad") {
      const n = g.on === "kneesOut" || g.on === "kneesIn" || g.on === "shoulders" ? 2 : 1;
      const round = /^(shin|heel|thigh)/.test(g.on);
      const meshes = Array.from({ length: n }, () => new Mesh(round ? new CylinderGeometry(5 * u, 5 * u, 1, 24) : unit, mat));
      group.add(...meshes);
      fixed.push(...meshes);
      pads.push({ on: g.on, meshes });
    }
    if (g.kind === "lever") {
      const handles = [0, 1].map(() => new Mesh(new CylinderGeometry(1.4 * u, 1.4 * u, 14 * u, 16), barMat));
      group.add(...handles);
      levers.push({ gear: g, pivots: g.pivots.map((p) => floorAt(rig, p)), handles, arms: g.bare ? [] : [rod(1.6, barMat), rod(1.6, barMat)] });
    }
    if (g.kind === "roller") {
      // On a post, with a foot to stand on.
      const [x, y, z] = g.at;
      rod(g.radius)(floorAt(rig, [x - g.width / 2, y, z]), floorAt(rig, [x + g.width / 2, y, z]));
      fixed.push(group.children.at(-1) as Mesh, box(4, y - 2, 4, [x, (y - 2) / 2 + 2, z]), box(g.width, 2, 30, [x, 1, z]));
    }
    if (g.kind === "bench") {
      const [w, d] = g.size ?? [28, 40];
      fixed.push(box(w, g.top[1], d, [g.top[0], g.top[1] / 2, g.top[2]]));
    }
    if (g.kind === "block") {
      const m = box(g.size[0], g.size[1], g.size[2], g.at);
      if (g.tilt) m.quaternion.setFromAxisAngle(rig.left.clone().normalize(), (g.tilt * Math.PI) / 180);
      fixed.push(m);
    }
    if (g.kind === "cable") {
      const back = g.stack ?? [0, 0, -1];
      if (g.hung) {
        // It hangs from a bar.
      } else if (typeof g.post === "number") {
        // A column out along `stack`, and a boom over to the pulley.
        const d = g.post;
        box(8, g.pulley[1] + 10, 8, [g.pulley[0] + d * back[0], (g.pulley[1] + 10) / 2, g.pulley[2] + d * back[2]]);
        box(Math.abs(back[0]) > 0.5 ? d : 6, 6, Math.abs(back[0]) > 0.5 ? 6 : d, [g.pulley[0] + (d / 2) * back[0], g.pulley[1] + 6, g.pulley[2] + (d / 2) * back[2]]);
        box(9, 12, 9, [g.pulley[0], g.pulley[1], g.pulley[2]]);
      } else if (g.post) {
        box(6, 200, 6, [g.pulley[0] + 6 * back[0], 100, g.pulley[2] + 6 * back[2]]);
        box(9, 12, 9, [g.pulley[0] + 3 * back[0], g.pulley[1], g.pulley[2] + 3 * back[2]]);
      } else box(Math.abs(back[0]) > 0.5 ? 24 : 34, 200, Math.abs(back[0]) > 0.5 ? 34 : 24, [g.pulley[0] + 14 * back[0], 100, g.pulley[2] + 14 * back[2]]);
      const grip = g.grip ?? "rope";
      // The cable, then: the rope's two tails, the bar, or the handle across the fist.
      cables.push({
        pulley: floorAt(rig, g.pulley),
        grip,
        rope: g.rope ?? 14,
        rods: grip === "rope" ? [rod(0.4, cableMat), rod(1.2, cableMat), rod(1.2, cableMat)] : grip === "v" ? [rod(0.4, cableMat), ...[1.3, 0.8, 0.8, 1.3, 0.8, 0.8].map((r) => rod(r, barMat))] : [rod(0.4, cableMat), rod(grip === "ankle" ? STRAP : 1.3, barMat)],
      });
    }
    if (g.kind === "wall") {
      const [lo, hi] = [g.from ?? 0, g.height ?? 190];
      box(110, hi - lo, 4, [-BODY.hipSpan, (lo + hi) / 2, g.z - 2]);
    }
    if (g.kind === "smith")
      for (let i = 0; i < 2; i++) {
        const r = new Mesh(new CylinderGeometry(2 * u, 2 * u, 200 * u, 16), mat);
        group.add(r);
        rails.push(r);
      }
  }
  return {
    group,
    fixed,
    place(rig) {
      const at = (n: string) => rig.bones.bone(n).getWorldPosition(new Vector3());
      const hipsAcross = at("thigh.L").sub(at("thigh.R")).normalize();
      /** Turn a mesh so its local y runs along `y` (and its z toward `z`, when given). */
      const aim = (m: Mesh, y: Vector3, z?: Vector3) => {
        if (!z) return void m.quaternion.setFromUnitVectors(Y, y.clone().normalize());
        const yy = y.clone().normalize();
        const zz = z.clone().addScaledVector(yy, -z.dot(yy)).normalize();
        m.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(new Vector3().crossVectors(yy, zz), yy, zz));
      };
      for (const { on, meshes } of pads) {
        const leg = (k: "L" | "R") => {
          const knee = at(`shin.${k}`);
          const ankle = at(`foot.${k}`);
          const d = ankle.clone().sub(knee).normalize();
          const t = at(`toe.${k}`).sub(ankle);
          const front = t.addScaledVector(d, -t.dot(d)).normalize();
          return { hip: at(`thigh.${k}`), knee, ankle, d, front, toe: at(`toe.${k}`) };
        };
        const [L, R] = [leg("L"), leg("R")];
        const mid = (f: (l: ReturnType<typeof leg>) => Vector3) => f(L).add(f(R)).multiplyScalar(0.5);
        const roller = (c: Vector3, width = 44) => {
          const m = meshes[0]!;
          m.position.copy(c);
          aim(m, hipsAcross);
          m.scale.set(1, width * u, 1);
        };
        if (on === "shins") roller(mid((l) => l.ankle.clone().addScaledVector(l.d, -9 * u).addScaledVector(l.front, 10.5 * u)));
        // The same against the left leg alone.
        if (on === "shinL") roller(L.ankle.clone().addScaledVector(L.d, -9 * u).addScaledVector(L.front, 10.5 * u), 22);
        if (on === "heelL") roller(L.ankle.clone().addScaledVector(L.d, -3 * u).addScaledVector(L.front, -10 * u), 22);
        if (on === "heels") roller(mid((l) => l.ankle.clone().addScaledVector(l.d, -3 * u).addScaledVector(l.front, -10 * u)));
        if (on === "thighs")
          roller(
            mid((l) => {
              const d = l.knee.clone().sub(l.hip).normalize();
              const up = Y.clone().addScaledVector(d, -d.y).normalize();
              return l.knee.clone().addScaledVector(d, -12 * u).addScaledVector(up, 13.5 * u);
            }),
          );
        if (on === "kneesOut" || on === "kneesIn")
          [L, R].forEach((l, i) => {
            const out = hipsAcross.clone().multiplyScalar(i ? -1 : 1);
            const m = meshes[i]!;
            m.position.copy(l.knee).addScaledVector(out, (on === "kneesOut" ? 11 : -9.5) * u);
            aim(m, l.knee.clone().sub(l.hip), out);
            m.scale.set(16 * u, 22 * u, 4 * u);
          });
        if (on === "shoulders") {
          const up = at("spine.004").sub(at("spine")).normalize();
          (["L", "R"] as const).forEach((k, i) => {
            const m = meshes[i]!;
            m.position.copy(at(`upper_arm.${k}`)).addScaledVector(up, 9 * u).addScaledVector(hipsAcross, (i ? 3 : -3) * u);
            aim(m, up, toModel(rig, [0, 0, 1]));
            m.scale.set(12 * u, 5 * u, 18 * u);
          });
        }
        if (on === "knees") {
          // Kneeling on it: under the shins, from the knees back.
          const m = meshes[0]!;
          const along = mid((l) => l.ankle.clone().sub(l.knee)).setY(0).normalize();
          m.position.copy(mid((l) => l.knee.clone().lerp(l.ankle, 0.4))).addScaledVector(Y, -7.5 * u);
          aim(m, Y, along);
          m.scale.set(44 * u, 5 * u, 30 * u);
        }
        if (on === "kneeL") {
          // Behind the thigh just above the knee (the side the shin folds to): the kickback
          // machine's arm, which the leg pushes.
          const d = L.knee.clone().sub(L.hip).normalize();
          const fold = L.ankle.clone().sub(L.knee);
          const under = fold.addScaledVector(d, -fold.dot(d)).normalize();
          const m = meshes[0]!;
          m.position.copy(L.knee).addScaledVector(d, -14 * u).addScaledVector(under, 9 * u);
          aim(m, under, d);
          m.scale.set(16 * u, 4 * u, 14 * u);
        }
        if (on === "back") {
          // A sled's back pad, along the spine behind it, moving with the body.
          const hip = at("spine");
          const top = at("spine.004");
          const up = top.clone().sub(hip).normalize();
          const fwd = new Vector3().crossVectors(hipsAcross, up).normalize();
          const m = meshes[0]!;
          m.position.copy(hip).lerp(top, 0.5).addScaledVector(fwd, -15.5 * u);
          aim(m, fwd, up);
          m.scale.set(34 * u, 6 * u, 60 * u);
        }
        if (on === "balls") {
          // A leg press's platform square to the legs, the balls of the feet on its lower edge.
          const out = mid((l) => l.ankle.clone().sub(l.hip)).normalize();
          const up = new Vector3().crossVectors(out, hipsAcross).normalize();
          if (up.y < 0) up.negate();
          const m = meshes[0]!;
          m.position.copy(mid((l) => l.toe)).addScaledVector(out, 5 * u).addScaledVector(up, 14 * u);
          aim(m, out, up);
          m.scale.set(60 * u, 3 * u, 34 * u);
        }
        if (on === "soles") {
          // Flat under both soles: the foot's underside, from heel to toes.
          // Along the sole: the rest pose's forward, turned as the foot is (the bone itself
          // runs down from the ankle to the ball, steeper than the sole).
          const sole = (k: "L" | "R") =>
            rig.fwd.clone().applyQuaternion(rig.bones.bone(`foot.${k}`).getWorldQuaternion(new Quaternion()).multiply(restWorld(rig, `foot.${k}`).clone().invert()));
          const fd = sole("L").add(sole("R")).normalize();
          let nrm = new Vector3().crossVectors(hipsAcross, fd).normalize();
          if (nrm.dot(mid((l) => l.knee.clone().sub(l.ankle))) < 0) nrm.negate();
          const m = meshes[0]!;
          m.position.copy(mid((l) => l.ankle)).addScaledVector(fd, 6 * u).addScaledVector(nrm, -9 * u);
          aim(m, nrm, fd);
          m.scale.set(60 * u, 3 * u, 42 * u);
        }
      }
      for (const { gear, pivots, handles, arms } of levers)
        (["L", "R"] as const).forEach((k, i) => {
          const ends = handleEnds(rig, k);
          handles[i]!.position.copy(ends[0]).lerp(ends[1], 0.5);
          aim(handles[i]!, ends[1].clone().sub(ends[0]));
          arms[i]?.(ends[rig.leverEnds.get(gear)![i]!]!, pivots[i]!);
        });
      /** A handle across the fist, along the knuckles. */
      const across = (k: "L" | "R", g: Vector3) => {
        const along = at(`f_index.01.${k}`).sub(at(`f_pinky.01.${k}`)).normalize();
        return [g.clone().addScaledVector(along, -7 * u), g.clone().addScaledVector(along, 7 * u)] as const;
      };
      for (const { pulley, grip, rope, rods } of cables) {
        const gl = gripPoint(rig, "L");
        const gr = gripPoint(rig, "R");
        if (grip === "rope") {
          // The cable to a knot just past the hands, then the rope's two tails to the grips.
          const c = gl.clone().add(gr).multiplyScalar(0.5);
          const knot = c.clone().addScaledVector(pulley.clone().sub(c).normalize(), rope * u);
          rods[0]!(pulley, knot);
          rods[1]!(knot, gl);
          rods[2]!(knot, gr);
        } else if (grip === "bar") {
          // A short bar through both fists, the cable clipped to its middle.
          const c = gl.clone().add(gr).multiplyScalar(0.5);
          const across = gl.clone().sub(gr).normalize();
          const half = gl.distanceTo(gr) / 2 + 8 * u;
          rods[0]!(pulley, c);
          rods[1]!(c.clone().addScaledVector(across, -half), c.clone().addScaledVector(across, half));
        } else if (grip === "v") {
          // A handle along each palm, its two ends joined to the clip a little nearer the pulley.
          const c = gl.clone().add(gr).multiplyScalar(0.5);
          const clip = c.clone().addScaledVector(pulley.clone().sub(c).normalize(), 13 * u);
          rods[0]!(pulley, clip);
          (["L", "R"] as const).forEach((k, i) => {
            const [a, b] = across(k, k === "L" ? gl : gr);
            rods[1 + 3 * i]!(a, b);
            rods[2 + 3 * i]!(clip, a);
            rods[3 + 3 * i]!(clip, b);
          });
        } else if (grip === "ankle") {
          // A strap round the ankle, the cable clipped to the side nearest the pulley.
          const foot = rig.bones.bone("foot.L").getWorldPosition(new Vector3());
          const d = rig.bones.bone("shin.L").getWorldPosition(new Vector3()).sub(foot).normalize();
          const c = foot.addScaledVector(d, 6 * u);
          const to = pulley.clone().sub(c);
          to.addScaledVector(d, -to.dot(d)).normalize();
          rods[1]!(c.clone().addScaledVector(d, -2 * u), c.clone().addScaledVector(d, 2 * u));
          rods[0]!(pulley, c.addScaledVector(to, STRAP * u));
        } else {
          // One handle across the fist, along the knuckles.
          const k = grip === "left" ? "L" : "R";
          const g = k === "L" ? gl : gr;
          const at = (n: string) => rig.bones.bone(n).getWorldPosition(new Vector3());
          const along = at(`f_index.01.${k}`).sub(at(`f_pinky.01.${k}`)).normalize();
          rods[0]!(pulley, g);
          rods[1]!(g.clone().addScaledVector(along, -7 * u), g.clone().addScaledVector(along, 7 * u));
        }
      }
      for (const { from, grip, bar, ends, plate, handle } of landmines) {
        const gl = gripPoint(rig, "L");
        // In one fist, or lying in the crook of a V-handle, a little below the two hands.
        const middle = gl.clone().add(gripPoint(rig, "R")).multiplyScalar(0.5);
        if (grip === "t") {
          // Square to the bar, away from the body: where the crossbar lies under the grips.
          const lie = middle.clone().sub(from).normalize();
          middle.addScaledVector(lie.multiplyScalar(lie.y).sub(Y).normalize(), T_RISE * u);
        }
        const hold = grip === "left" ? gl : grip === "end" || grip === "t" ? middle : middle.addScaledVector(Y, -7 * u);
        const along = hold.clone().sub(from).normalize();
        if (grip === "end") {
          // Both hands round its end, the plate below them.
          bar(from, hold.clone().addScaledVector(along, 5 * u));
          plate(hold.clone().addScaledVector(along, -20 * u), hold.clone().addScaledVector(along, -15 * u));
          continue;
        }
        // A whole barbell, the same length all rep long: a sleeve and its collar at each end.
        const part = (draw: ReturnType<typeof rod>, a: number, b: number) => draw(from.clone().addScaledVector(along, a * u), from.clone().addScaledVector(along, b * u));
        part(bar, 0, BARBELL);
        part(ends[0]!, 0, SLEEVE);
        part(ends[1]!, SLEEVE, SLEEVE + 2.5);
        part(ends[2]!, BARBELL - SLEEVE, BARBELL);
        part(ends[3]!, BARBELL - SLEEVE - 2.5, BARBELL - SLEEVE);
        const plateAt = BARBELL - (grip === "t" ? 16 : SLEEVE - 4);
        part(plate, plateAt, plateAt + 5);
        if (grip === "t") {
          const gr = gripPoint(rig, "R");
          const side = gl.clone().sub(gr).normalize();
          const drop = hold.clone().sub(gl.clone().add(gr).multiplyScalar(0.5));
          const [l, r] = [gl.clone().addScaledVector(side, 6 * u), gr.clone().addScaledVector(side, -6 * u)];
          handle[0]!(l.clone().add(drop), r.clone().add(drop));
          handle[1]!(l, gl.clone().addScaledVector(side, -6 * u));
          handle[2]!(r, gr.clone().addScaledVector(side, 6 * u));
          handle[3]!(l, l.clone().add(drop));
          handle[4]!(r, r.clone().add(drop));
        }
        if (grip === "v")
          (["L", "R"] as const).forEach((k, i) => {
            const [a, b] = across(k, gripPoint(rig, k));
            handle[3 * i]!(a, b);
            handle[1 + 3 * i]!(hold, a);
            handle[2 + 3 * i]!(hold, b);
          });
      }
      for (const run of handBands) run(gripPoint(rig, "L"), gripPoint(rig, "R"));
      for (const { handle, tyre } of wheels) {
        const [l, r] = [gripPoint(rig, "L"), gripPoint(rig, "R")];
        const out = l.clone().sub(r).normalize();
        handle(l.clone().addScaledVector(out, 6 * u), r.clone().addScaledVector(out, -6 * u));
        const middle = l.add(r).multiplyScalar(0.5);
        tyre(middle.clone().addScaledVector(out, 2 * u), middle.clone().addScaledVector(out, -2 * u));
      }
      for (const { from, runs } of kneeBands) {
        // Down the outside of each knee, and across under both shins just behind them.
        const [a, b] = (["L", "R"] as const).map((k) => {
          const [knee, ankle, hip] = [at(`shin.${k}`), at(`foot.${k}`), at(`thigh.${k}`)];
          const down = ankle.sub(knee).normalize();
          const front = knee.clone().sub(hip);
          front.addScaledVector(down, -front.dot(down)).normalize();
          return knee.addScaledVector(down, 4 * u).addScaledVector(front, 5.3 * u).addScaledVector(hipsAcross, (k === "L" ? 9.4 : -9.4) * u);
        }) as [Vector3, Vector3];
        runs[0]!(from, a);
        runs[1]!(from, b);
        runs[2]!(a, b);
      }
      for (const b of belts) {
        // From the front of the hips, meeting between the thighs, then straight down.
        const [l, r] = (["L", "R"] as const).map((k) => rig.bones.bone(`thigh.${k}`).getWorldPosition(new Vector3()).addScaledVector(rig.fwd, 13 * u).addScaledVector(Y, 6 * u)) as [Vector3, Vector3];
        const middle = l.clone().add(r).multiplyScalar(0.5);
        const joint = middle.clone().addScaledVector(Y, -14 * u);
        const end = middle.clone().addScaledVector(Y, -b.drop);
        b.ropes[0]!(l, joint);
        b.ropes[1]!(r, joint);
        b.ropes[2]!(joint, end);
        b.plate.position.copy(end).addScaledVector(Y, -11 * u);
      }
      for (const b of bands) {
        const g = gripPoint(rig, b.k);
        b.handle(...across(b.k, g));
        const path = b.around ? roundArm(rig, b.k, b.from, g) : [b.from, g];
        // Unused runs lie along the last one.
        b.runs.forEach((run, i) => run(path[Math.min(i, path.length - 2)]!, path[Math.min(i + 1, path.length - 1)]!));
      }
      if (!rails.length) return;
      const c = gripPoint(rig, "L").add(gripPoint(rig, "R")).multiplyScalar(0.5);
      const bar = gripPoint(rig, "L").sub(gripPoint(rig, "R")).setY(0).normalize();
      rails.forEach((r, i) => r.position.copy(c).addScaledVector(bar, (i ? -62 : 62) * u).setY(rig.floorY + 100 * u));
    },
  };
}

/** Where each vertex sits in the rest pose, for lib/muscle-detail.ts's maps: centimetres out from
 * the midline (positive: the figure's left) and up from the floor, and how far its skin faces
 * forward (1) or back (-1). */
function addRestSpots(rig: Rig) {
  const g = rig.mesh.geometry;
  const u = rig.height / HEIGHT_CM;
  const n = g.attributes.position!.count;
  const spot = new Float32Array(n * 3);
  const p = new Vector3();
  const facing = new Vector3();
  for (let i = 0; i < n; i++) {
    rig.mesh.getVertexPosition(i, p).applyMatrix4(rig.mesh.matrixWorld);
    // The bones hold the rest pose in the geometry's own axes, so its normals need no turning
    // (the mesh's matrixWorld would turn them a quarter round).
    facing.fromBufferAttribute(g.attributes.normal as BufferAttribute, i).normalize();
    spot.set([p.clone().sub(rig.hipRest).dot(rig.left) / u, (p.y - rig.floorY) / u, facing.dot(rig.fwd)], i * 3);
  }
  g.setAttribute("restSpot", new BufferAttribute(spot, 3));
}

/** Bones whose skin is the arm's, for lib/body-build.ts. */
const ARM_BONES = /^(upper_arm|forearm|hand|f_|thumb|palm)/;
/** Reshape the skin to another build (lib/body-build.ts), leaving the bones where they are. Call it
 * after addRestSpots, so the muscles stay on the parts of the body they're drawn for. */
function applyBuild(rig: Rig, build: Build) {
  const g = rig.mesh.geometry;
  const u = rig.height / HEIGHT_CM;
  const pos = g.attributes.position as BufferAttribute;
  const nrm = g.attributes.normal as BufferAttribute;
  const idx = g.attributes.skinIndex!;
  const wt = g.attributes.skinWeight!;
  const bones = rig.mesh.skeleton.bones;
  const p = new Vector3();
  const n = new Vector3();
  const vec = (v: Vector3): V => [v.dot(rig.left), v.y, v.dot(rig.fwd)];
  for (let i = 0; i < pos.count; i++) {
    let arm = 0;
    for (let k = 0; k < 4; k++) {
      const name = bones[idx.getComponent(i, k)]!.name;
      if (ARM_BONES.test(name)) arm += wt.getComponent(i, k) * (name.includes("Half") ? 0.5 : 1);
    }
    // The rest pose is the geometry's own (addRestSpots), so the change is added to it directly.
    rig.mesh.getVertexPosition(i, p).applyMatrix4(rig.mesh.matrixWorld);
    const spot = vec(p.sub(new Vector3(rig.hipRest.x, rig.floorY, rig.hipRest.z)).divideScalar(u));
    const to = reshape(build, spot, arm);
    // The normal turns with the skin: take two directions along the surface, move them, cross them.
    n.fromBufferAttribute(nrm, i).normalize();
    const a = new Vector3().crossVectors(n, Math.abs(n.y) < 0.9 ? Y : rig.fwd).normalize();
    const b = new Vector3().crossVectors(n, a);
    const moved = (d: Vector3) => {
      const v = vec(d);
      const step = 0.1;
      const end = reshape(build, [spot[0] + v[0] * step, spot[1] + v[1] * step, spot[2] + v[2] * step], arm);
      return toModel(rig, [end[0] - to[0], end[1] - to[1], end[2] - to[2]]);
    };
    n.crossVectors(moved(a), moved(b)).normalize();
    nrm.setXYZ(i, n.x, n.y, n.z);
    const by = toModel(rig, [to[0] - spot[0], to[1] - spot[1], to[2] - spot[2]]).multiplyScalar(u);
    pos.setXYZ(i, pos.getX(i) + by.x, pos.getY(i) + by.y, pos.getZ(i) + by.z);
  }
  pos.needsUpdate = nrm.needsUpdate = true;
}

const halves: Partial<Record<BodyShape, Uint16Array<ArrayBuffer>>> = {};
/** The height map as the half floats a texture can smooth on every phone, kept between demos. */
function heights(shape: BodyShape): Uint16Array<ArrayBuffer> {
  const done = halves[shape];
  if (done) return done;
  const { data } = detailMap(shape);
  const out = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) if (data[i]) out[i] = DataUtils.toHalfFloat(data[i]!); // most of it is empty
  return (halves[shape] = out);
}

/** Muscles on the body (lib/muscle-detail.ts), in the body's shader. Shape: it's lit as if they
 * stood out from it (bump mapping: the surface normal tilts with the height map's slope across
 * the screen), with the creases a little darker, which is what still reads at phone size; the
 * silhouette doesn't change. Glow: the exercise's muscles (lib/muscle-map.ts) blend toward the
 * accent colour, times the effort uniform. */
function showMuscles(rig: Rig, muscles: Muscles | undefined, color: string, shape: BodyShape, oneSide = false) {
  const shade = { color: { value: new Color(color) }, effort: { value: 1 } };
  addRestSpots(rig);
  const map = detailMap(shape);
  const detail = new DataTexture(heights(shape), map.width, map.height, RGFormat, HalfFloatType);
  const glow = new DataTexture(glowMap(muscles ? muscleLevels(muscles.primary, muscles.secondary) : {}, shape), map.width, map.height, RedFormat);
  for (const t of [detail, glow]) {
    t.minFilter = t.magFilter = LinearFilter;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
  }
  rig.bodyMat.onBeforeCompile = (sh) => {
    sh.uniforms.muscleColor = shade.color;
    sh.uniforms.effort = shade.effort;
    sh.uniforms.detailMap = { value: detail };
    sh.uniforms.glowMap = { value: glow };
    sh.uniforms.detailRise = { value: (rig.height / HEIGHT_CM) * STRENGTH };
    sh.vertexShader =
      "attribute vec3 restSpot;\nvarying vec3 vRestSpot;\n" +
      sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vRestSpot = restSpot;");
    sh.fragmentShader =
      `uniform vec3 muscleColor;
uniform float effort;
uniform sampler2D detailMap;
uniform sampler2D glowMap;
uniform float detailRise;
varying vec3 vRestSpot;
// The front and back drawings sit side by side in a map, and meet on the flanks, where the skin
// faces sideways.
vec4 onBody(sampler2D map, vec3 s) {
  vec2 at = vec2(min(abs(s.x) / ${MAP.out.toFixed(1)}, 0.998) * 0.5, s.y / ${MAP.up.toFixed(1)});
  return mix(texture2D(map, at + vec2(0.5, 0.0)), texture2D(map, at), smoothstep(-0.25, 0.25, s.z));
}
` +
      sh.fragmentShader
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
 vec4 detail = onBody(detailMap, vRestSpot);
 float glow = onBody(glowMap, vRestSpot).r;
 ${oneSide ? "glow *= smoothstep(-0.5, 0.5, vRestSpot.x); // a one-arm exercise lights only the working (left) side" : ""}
 diffuseColor.rgb = mix(diffuseColor.rgb, muscleColor, clamp(glow * effort, 0.0, 1.0));
 diffuseColor.rgb *= 1.0 - ${(CREASE_SHADE * STRENGTH).toFixed(3)} * detail.g;`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
 {
  vec3 px = dFdx(-vViewPosition);
  vec3 py = dFdy(-vViewPosition);
  float hx = (onBody(detailMap, vRestSpot + dFdx(vRestSpot)).r - detail.r) * detailRise;
  float hy = (onBody(detailMap, vRestSpot + dFdy(vRestSpot)).r - detail.r) * detailRise;
  vec3 r1 = cross(py, normal);
  vec3 r2 = cross(normal, px);
  float det = dot(px, r1) * faceDirection;
  normal = normalize(abs(det) * normal - sign(det) * (hx * r1 + hy * r2));
 }`,
        );
  };
  rig.bodyMat.needsUpdate = true;
  return { ...shade, textures: [detail, glow] };
}

/** Where the demo is between start (0) and end (1), and which way each palm faces. */
function at(demo: Demo, t: number): { s: Skeleton; palm: V; palmR?: V; t: number } {
  return { t, s: skeleton(poseAt(demo, t)), palm: palmAt(demo.palm, t), palmR: demo.palmR && palmAt(demo.palmR, t) };
}

/** One moment of a demo on the model, for the motion checks (demo-motion.test.ts). */
export interface Moment {
  /** Each limb bone's rotation relative to the one it hangs from, by bone name. */
  joints: Record<string, Quaternion>;
  /** Left then right, in the floor frame, in centimetres. */
  grips: [V, V];
  /** Midway between the hip joints, in the floor frame. */
  hips: V;
  ankles: [V, V];
  /** Where the feet bend, at the base of the toes. */
  toes: [V, V];
  /** How far each palm's direction is from its forearm's line, in degrees. */
  palms: [number, number];
  /** How far each foot is turned round on its shin from rest, in degrees. */
  ankleTwists: [number, number];
  /** How far each hand is turned round on its forearm from rest, in degrees. */
  wristTwists: [number, number];
  /** How much further each machine arm runs to its end of the handle than to the other end, in
   * centimetres: over 0, it crosses the fist. */
  leverCrossings: number[];
}

/** The posed model without drawing it (no canvas or WebGL, so tests can run it): `model` is the
 * .glb's bytes, and the answer gives the demo's joints and hands at any t. */
export async function poser(model: ArrayBuffer): Promise<(demo: Demo, t: number) => Moment> {
  const rig = await loadRig({ body: "#000", outline: "#000", prop: "#000", bar: "#000", muscle: "#000", cable: "#000" }, model);
  const u = rig.height / HEIGHT_CM;
  /** A point of the model in the floor frame, in centimetres. */
  const cm = (p: Vector3): V => {
    const d = p.clone().sub(floorAt(rig, [0, 0, 0]));
    return [d.dot(rig.left) / u, d.y / u, d.dot(rig.fwd) / u];
  };
  let fitted: Demo | undefined;
  return (demo, t) => {
    if (demo !== fitted) fitTo(rig, (fitted = demo));
    const f = at(demo, t);
    poseRig(rig, f, demo);
    const joints: Record<string, Quaternion> = {};
    for (const b of ["upper_arm", "forearm", "hand", "thigh", "shin", "foot"])
      for (const k of ["L", "R"]) joints[`${b}.${k}`] = rig.bones.bone(`${b}.${k}`).quaternion.clone();
    for (const b of rig.halfway) joints[b.name] = b.quaternion.clone();
    const joint = (n: string) => cm(rig.bones.bone(n).getWorldPosition(new Vector3()));
    /** How far one bone is turned round on the one it hangs from, about that one's length. */
    const twist = (on: string, bone: string) => {
      const turned = (n: string) => rig.bones.bone(n).getWorldQuaternion(new Quaternion()).multiply(restWorld(rig, n).clone().invert());
      const q = turned(on).invert().multiply(turned(bone));
      const along = Y.clone().applyQuaternion(restWorld(rig, on)).dot(new Vector3(q.x, q.y, q.z));
      return MathUtils.radToDeg(2 * Math.atan2(Math.abs(along), Math.abs(q.w)));
    };
    return {
      joints,
      grips: [cm(gripPoint(rig, "L")), cm(gripPoint(rig, "R"))],
      hips: [0, 1, 2].map((i) => (joint("thigh.L")[i]! + joint("thigh.R")[i]!) / 2) as V,
      ankles: [joint("foot.L"), joint("foot.R")],
      toes: [joint("toe.L"), joint("toe.R")],
      palms: (["L", "R"] as const).map((k) => {
        const pv = k === "R" && f.palmR ? f.palmR : f.palm;
        const off = (toModel(rig, [k === "L" ? pv[0] : -pv[0], pv[1], pv[2]]).angleTo(toModel(rig, f.s.dirs[`forearm.${k}`]!)) * 180) / Math.PI;
        return Math.min(off, 180 - off);
      }) as [number, number],
      ankleTwists: [twist("shin.L", "foot.L"), twist("shin.R", "foot.R")],
      wristTwists: [twist("forearm.L", "hand.L"), twist("forearm.R", "hand.R")],
      leverCrossings: (demo.gear ?? []).flatMap((g) =>
        g.kind !== "lever" || g.bare
          ? []
          : (["L", "R"] as const).map((k, i) => {
              const pivot = floorAt(rig, g.pivots[i]!);
              const ends = handleEnds(rig, k);
              const mine = rig.leverEnds.get(g)![i]!;
              return (ends[mine]!.distanceTo(pivot) - ends[1 - mine]!.distanceTo(pivot)) / u;
            }),
      ),
    };
  };
}

/** Which part of the body a bone's skin is: the parts that shouldn't pass through each other. */
function partOf(bone: string): string {
  if (bone === "spine005") return "head";
  const side = /[LR]$/.exec(bone)?.[0] ?? "";
  if (HELD_BY.test(bone)) return `hand${side}`;
  if (/^(foot|toe|heel)/.test(bone)) return `foot${side}`;
  const limb = /^(upper_arm|forearm|thigh|shin)/.exec(bone)?.[0];
  return limb ? limb + side : "torso";
}
/** Parts that meet at a joint, whose skin folds together there, and hands, which may share a grip. */
const NEIGHBOURS = new Set(
  ["L", "R"].flatMap((k) => [`torso upper_arm${k}`, `upper_arm${k} forearm${k}`, `forearm${k} hand${k}`, `torso thigh${k}`, `thigh${k} shin${k}`, `shin${k} foot${k}`]).concat("torso head", "handL handR"),
);
const neighbours = (a: string, b: string) => a === b || NEIGHBOURS.has(`${a} ${b}`) || NEIGHBOURS.has(`${b} ${a}`);

/** Where one part of the posed body goes deepest into another: `depth` cm of `what` into `into`. */
function selfClash(rig: Rig): Overlap | undefined {
  const u = rig.height / HEIGHT_CM;
  const g = rig.mesh.geometry;
  const [idx, wt, index] = [g.attributes.skinIndex!, g.attributes.skinWeight!, g.index!];
  const pos = Array.from({ length: g.attributes.position!.count }, (_, i) => rig.mesh.getVertexPosition(i, new Vector3()).applyMatrix4(rig.mesh.matrixWorld));
  const part = pos.map((_, i) => {
    let top = 0;
    for (let k = 1; k < 4; k++) if (wt.getComponent(i, k) > wt.getComponent(i, top)) top = k;
    return partOf(rig.mesh.skeleton.bones[idx.getComponent(i, top)]!.name);
  });
  const boxes = new Map<string, Box3>();
  const tris = new Map<string, Triangle[]>();
  const all: Triangle[] = [];
  for (let f = 0; f < index.count; f += 3) {
    const [a, b, c] = [index.getX(f), index.getX(f + 1), index.getX(f + 2)];
    const t = new Triangle(pos[a], pos[b], pos[c]);
    all.push(t);
    const name = part[a]!;
    if (!tris.has(name)) tris.set(name, []);
    tris.get(name)!.push(t);
    if (!boxes.has(name)) boxes.set(name, new Box3());
    for (const v of [a, b, c]) boxes.get(name)!.expandByPoint(pos[v]!);
  }
  const near = new Vector3();
  let best: Overlap | undefined;
  pos.forEach((p, i) => {
    const others = [...boxes].filter(([name, box]) => !neighbours(part[i]!, name) && box.containsPoint(p));
    // Its own surface fills half the view round a point, so past one whole turn it's inside another part.
    if (!others.length || winding(p, all) < 1.25) return;
    for (const [into] of others) {
      const depth = Math.min(...tris.get(into)!.map((t) => t.closestPointToPoint(p, near).distanceTo(p))) / u;
      if (winding(p, tris.get(into)!) > 0.5 && depth > (best?.depth ?? 0)) best = { depth, what: part[i]!, into };
    }
  });
  return best;
}

/** How far apart the skin of two parts of the posed body is at its closest, in cm (`partOf` names). */
function gapBetween(rig: Rig, a: string, b: string): number {
  const g = rig.mesh.geometry;
  const [idx, wt, index] = [g.attributes.skinIndex!, g.attributes.skinWeight!, g.index!];
  const pos = Array.from({ length: g.attributes.position!.count }, (_, i) => rig.mesh.getVertexPosition(i, new Vector3()).applyMatrix4(rig.mesh.matrixWorld));
  const part = pos.map((_, i) => {
    let top = 0;
    for (let k = 1; k < 4; k++) if (wt.getComponent(i, k) > wt.getComponent(i, top)) top = k;
    return partOf(rig.mesh.skeleton.bones[idx.getComponent(i, top)]!.name);
  });
  const near = new Vector3();
  const mine = pos.filter((_, i) => part[i] === a);
  let best = Infinity;
  for (let f = 0; f < index.count; f += 3) {
    const [i, j, k] = [index.getX(f), index.getX(f + 1), index.getX(f + 2)];
    if (part[i] !== b) continue;
    const t = new Triangle(pos[i], pos[j], pos[k]);
    for (const p of mine) best = Math.min(best, t.closestPointToPoint(p, near).distanceTo(p));
  }
  return (best * HEIGHT_CM) / rig.height;
}

/** How high the lowest skin of one part of the posed body is over the floor, in cm (`partOf` names). */
function lowOf(rig: Rig, name: string): number {
  const g = rig.mesh.geometry;
  const [idx, wt] = [g.attributes.skinIndex!, g.attributes.skinWeight!];
  const p = new Vector3();
  let low = Infinity;
  for (let i = 0; i < idx.count; i++) {
    let top = 0;
    for (let k = 1; k < 4; k++) if (wt.getComponent(i, k) > wt.getComponent(i, top)) top = k;
    if (partOf(rig.mesh.skeleton.bones[idx.getComponent(i, top)]!.name) === name) low = Math.min(low, rig.mesh.getVertexPosition(i, p).applyMatrix4(rig.mesh.matrixWorld).y);
  }
  return ((low - rig.floorY) * HEIGHT_CM) / rig.height;
}

/** The part of the posed body furthest under the floor. */
function underFloor(rig: Rig): Overlap | undefined {
  const g = rig.mesh.geometry;
  const [idx, wt] = [g.attributes.skinIndex!, g.attributes.skinWeight!];
  const p = new Vector3();
  let best: Overlap | undefined;
  for (let i = 0; i < idx.count; i++) {
    const depth = ((rig.floorY - rig.mesh.getVertexPosition(i, p).applyMatrix4(rig.mesh.matrixWorld).y) * HEIGHT_CM) / rig.height;
    if (depth <= (best?.depth ?? 0)) continue;
    let top = 0;
    for (let k = 1; k < 4; k++) if (wt.getComponent(i, k) > wt.getComponent(i, top)) top = k;
    best = { depth, what: partOf(rig.mesh.skeleton.bones[idx.getComponent(i, top)]!.name), into: "the floor" };
  }
  return best;
}

/** What goes through what in a demo, without drawing it (demo-motion.test.ts). */
export interface Clashes {
  /** Equipment into the body, hands aside; `give` is how far a broad pad's edge may sink in. */
  gear(t: number, give?: number): Overlap | undefined;
  /** One part of the body into another. */
  body(t: number): Overlap | undefined;
  /** How far apart two parts' skin is ("upper_armR", "thighR"), in cm. */
  gap(t: number, a: string, b: string): number;
  /** How high a part's lowest skin is over the floor, in cm. */
  low(t: number, part: string): number;
  /** The body under the floor: `depth` cm of `what`. */
  floor(t: number): Overlap | undefined;
}

/** Sets up those checks for a build of the model; `model` is the .glb's bytes. */
export async function clashes(model: ArrayBuffer, shape: BodyShape): Promise<(demo: Demo) => Clashes> {
  const rig = await loadRig({ body: "#000", outline: "#000", prop: "#000", bar: "#000", muscle: "#000", cable: "#000" }, model);
  addRestSpots(rig);
  const build = BUILDS[shape];
  if (build) applyBuild(rig, build);
  return (demo) => {
    fitTo(rig, demo);
    const mat = new MeshBasicMaterial();
    const props = makeProps(rig, demo, mat, mat);
    const gear = makeGear(rig, demo, mat, mat, mat, mat);
    const solids = solidsOf(props.group, gear.group, demo);
    const pose = (t: number) => {
      const f = at(demo, t);
      poseRig(rig, f, demo);
      props.place(rig, f.s, f.palm, t);
      gear.place(rig);
      for (const o of [rig.root, props.group, gear.group]) o.updateMatrixWorld(true);
    };
    return {
      gear: (t, give) => (pose(t), deepest(rig, solids, give)),
      body: (t) => (pose(t), selfClash(rig)),
      gap: (t, a, b) => (pose(t), gapBetween(rig, a, b)),
      low: (t, part) => (pose(t), lowOf(rig, part)),
      floor: (t) => (pose(t), underFloor(rig)),
    };
  };
}

/** The model's skin in a pose, for the flat body map (scripts/body-art.ts). */
export interface Skin {
  /** Each vertex in centimetres: to the figure's left, up from the floor, and forward. */
  at: V[];
  /** Where it was at rest: out, up, and how far it faced forward (addRestSpots). */
  rest: V[];
  triangles: [number, number, number][];
}

/** A build's skin at a demo's start, with no canvas or WebGL. `model` is the .glb's bytes. */
export async function skin(model: ArrayBuffer, demo: Demo, shape: BodyShape): Promise<Skin> {
  const rig = await loadRig({ body: "#000", outline: "#000", prop: "#000", bar: "#000", muscle: "#000", cable: "#000" }, model);
  addRestSpots(rig);
  const build = BUILDS[shape];
  if (build) applyBuild(rig, build);
  poseRig(rig, at(demo, 0), demo);
  rig.root.updateMatrixWorld(true);
  const u = rig.height / HEIGHT_CM;
  const g = rig.mesh.geometry;
  const spots = g.attributes.restSpot!;
  const middle = rig.bones.bone("spine").getWorldPosition(new Vector3());
  const verts = Array.from({ length: spots.count }, (_, i): V => {
    const p = rig.mesh.getVertexPosition(i, new Vector3()).applyMatrix4(rig.mesh.matrixWorld).sub(middle);
    return [p.dot(rig.left) / u, p.y / u, p.dot(rig.fwd) / u];
  });
  const floor = Math.min(...verts.map((v) => v[1]));
  const index = g.index!;
  return {
    at: verts.map((v) => [v[0], v[1] - floor, v[2]]),
    rest: verts.map((_, i) => [spots.getX(i), spots.getY(i), spots.getZ(i)]),
    triangles: Array.from({ length: index.count / 3 }, (_, i) => [index.getX(3 * i), index.getX(3 * i + 1), index.getX(3 * i + 2)]),
  };
}

/** Set up a demo on a canvas, on the build picked in Settings > Body map figure. Throws when the
 * device has no WebGL. */
export async function createStage(canvas: HTMLCanvasElement, demo: Demo, colors: Colors, muscles?: Muscles, shape: BodyShape = "shoulders"): Promise<Stage> {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  try {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const rig = await loadRig(colors);
    const shade = showMuscles(rig, muscles, colors.muscle, shape, demo.oneSide);
    const build = BUILDS[shape];
    if (build) applyBuild(rig, build);
    fitTo(rig, demo); // after those two: they read the rest pose, and this moves the body
    const scene = new Scene();
    scene.add(new HemisphereLight(0xffffff, 0x888888, 1.6));
    scene.add(new AmbientLight(0xffffff, 0.15));
    const sun = new DirectionalLight(0xffffff, 1.4);
    sun.position.copy(toModel(rig, [-0.6, 1.4, 1]));
    scene.add(sun, rig.root);

    const plateMat = new MeshStandardMaterial({ color: colors.prop, roughness: 0.8 });
    const barMat = new MeshStandardMaterial({ color: colors.bar, roughness: 0.6 });
    const props = makeProps(rig, demo, plateMat, barMat);
    const cableMat = new MeshStandardMaterial({ color: colors.cable, roughness: 0.7 });
    // Its own material, so it can fade while the weights stay solid (setView).
    const gearMat = plateMat.clone();
    const gear = makeGear(rig, demo, gearMat, cableMat, barMat, plateMat);
    scene.add(props.group, gear.group);
    // A soft spot of floor under the feet.
    const floorMat = new MeshBasicMaterial({ color: colors.prop, transparent: true, opacity: 0.6 });
    const floor = new Mesh(new CircleGeometry(rig.height * 0.22, 48), floorMat);
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    // Frame the whole rep: the posed mesh and the plates (not the bar's long ends), sampled
    // once. Every view shares one scale, so switching views doesn't zoom.
    const points: Vector3[] = [];
    const count = rig.mesh.geometry.attributes.position!.count;
    for (const t of [0, 0.25, 0.5, 0.75, 1, ...(demo.alsoFit ?? [])]) {
      const f = at(demo, t);
      poseRig(rig, f, demo);
      props.place(rig, f.s, f.palm, t);
      gear.place(rig);
      props.group.updateMatrixWorld(true);
      gear.group.updateMatrixWorld(true);
      if (t === 0) {
        // The feet stay put, so the floor spot goes under the middle of the stance once.
        const feet = ["L", "R"].map((k) => rig.bones.bone(`foot.${k}`).getWorldPosition(new Vector3()));
        floor.position.copy(feet[0]!.add(feet[1]!).multiplyScalar(0.5)).setY(rig.floorY - 0.002 * rig.height);
        // Lying, sitting or kneeling, it spreads under whatever is near the floor: under the feet
        // alone, the rest of the body looks as if it's floating. With nothing near the floor (legs
        // held off a bench), it goes under the hips.
        const under = new Box3();
        const p = new Vector3();
        for (let i = 0; i < count; i++) if (rig.mesh.getVertexPosition(i, p).applyMatrix4(rig.mesh.matrixWorld).y < rig.floorY + 0.08 * rig.height) under.expandByPoint(p);
        if (under.isEmpty()) {
          const hips = rig.bones.bone("spine").getWorldPosition(new Vector3());
          floor.position.setX(hips.x).setZ(hips.z);
        } else if (demo.ground) {
          const [mid, across] = [under.getCenter(new Vector3()), under.getSize(new Vector3())];
          const reach = (d: number) => Math.max(1, (d / 2 + 0.08 * rig.height) / (0.22 * rig.height));
          floor.position.setX(mid.x).setZ(mid.z);
          floor.scale.set(reach(across.x), reach(across.z), 1);
        }
      }
      for (const m of [...props.plates, ...gear.fixed]) {
        const b = new Box3().setFromObject(m);
        for (const cx of [b.min.x, b.max.x])
          for (const cy of [b.min.y, b.max.y])
            for (const cz of [b.min.z, b.max.z]) points.push(new Vector3(cx, cy, cz));
      }
      for (let i = 0; i < count; i += 3)
        points.push(rig.mesh.getVertexPosition(i, new Vector3()).applyMatrix4(rig.mesh.matrixWorld));
    }
    const fits = Object.fromEntries(
      (Object.keys(VIEWS) as View[]).map((v) => {
        // A one-arm demo worked on the left is seen from the left, so the working arm is in front.
        const cam = camera(VIEWS[v].yaw * (demo.viewFrom === "left" ? -1 : 1), VIEWS[v].elev);
        const right = toModel(rig, cam.right);
        const up = toModel(rig, cam.up);
        let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
        for (const p of points) {
          const x = p.dot(right);
          const y = p.dot(up);
          [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
        }
        const centre = right.multiplyScalar((x0 + x1) / 2).add(up.multiplyScalar((y0 + y1) / 2));
        return [v, { centre, toward: toModel(rig, cam.c), size: Math.max(x1 - x0, y1 - y0) }];
      }),
    ) as Record<View, { centre: Vector3; toward: Vector3; size: number }>;
    const size = Math.max(...Object.values(fits).map((f) => f.size)) + 2 * 14 * (rig.height / HEIGHT_CM);
    const view = new OrthographicCamera(-size / 2, size / 2, size / 2, -size / 2, 0.01, rig.height * 20);
    const look = (v: View) => {
      const f = fits[v];
      view.position.copy(f.centre).addScaledVector(f.toward, rig.height * 5);
      view.lookAt(f.centre);
    };
    look(DEFAULT_VIEW);
    let from: View = DEFAULT_VIEW;

    const solids = solidsOf(props.group, gear.group, demo);
    const stage: Stage = {
      overlap(t) {
        const f = at(demo, t);
        poseRig(rig, f, demo);
        props.place(rig, f.s, f.palm, t);
        gear.place(rig);
        rig.root.updateMatrixWorld(true);
        props.group.updateMatrixWorld(true);
        gear.group.updateMatrixWorld(true);
        return deepest(rig, solids);
      },
      render(t, effort = 1) {
        shade.effort.value = effort;
        const f = at(demo, t);
        poseRig(rig, f, demo);
        props.place(rig, f.s, f.palm, t);
        gear.place(rig);
        renderer.render(scene, view);
      },
      snapshot(t, effort) {
        stage.render(t, effort);
        return canvas.toDataURL("image/png"); // read before the frame is cleared
      },
      closeUp(t, on) {
        stage.render(t);
        const [l, r] = ["L", "R"].map((k) => rig.bones.bone(`${on}.${k}`).getWorldPosition(new Vector3())) as [Vector3, Vector3];
        // From the front both; otherwise the nearer one.
        const near = view.position.distanceTo(l) < view.position.distanceTo(r) ? l : r;
        const c = from === "front" ? l.lerp(r, 0.5) : near;
        const wide = (from === "front" ? 90 : 50) * (rig.height / HEIGHT_CM);
        view.zoom = size / wide;
        view.updateProjectionMatrix();
        view.position.copy(c).addScaledVector(view.getWorldDirection(new Vector3()), -rig.height * 5);
        renderer.render(scene, view);
        const image = canvas.toDataURL("image/png");
        view.zoom = 1;
        view.updateProjectionMatrix();
        look(from);
        return image;
      },
      setView(v) {
        look((from = v));
        // From the side, the near plates sit between the camera and the body, hiding the bar,
        // hands and head: show them see-through there. From behind it's the backrests, walls and
        // weight stacks, which would hide the whole back; the weights are out to the sides.
        const fade = (m: Material, through: boolean) => {
          if (m.transparent === through) return;
          m.transparent = through;
          m.opacity = through ? 0.3 : 1;
          m.depthWrite = !through;
          m.needsUpdate = true;
        };
        fade(plateMat, v === "side");
        fade(gearMat, v === "side" || (v === "back" && hidesFromBehind(demo)) || (v === "front" && hidesFromFront(demo)));
      },
      setColors(c) {
        rig.bodyMat.color = new Color(c.body);
        rig.hullMat.color = new Color(c.outline);
        plateMat.color = new Color(c.prop);
        gearMat.color = new Color(c.prop);
        floorMat.color = new Color(c.prop);
        barMat.color = new Color(c.bar);
        cableMat.color = new Color(c.cable);
        shade.color.value = new Color(c.muscle);
      },
      resize() {
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        if (w && h) renderer.setSize(w, h, false);
      },
      dispose() {
        scene.traverse((o) => {
          if (o instanceof Mesh) o.geometry.dispose();
        });
        for (const t of shade.textures) t.dispose();
        for (const m of [rig.bodyMat, rig.hullMat, plateMat, gearMat, barMat, cableMat, floorMat]) m.dispose();
        renderer.dispose();
      },
    };
    stage.resize();
    return stage;
  } catch (e) {
    renderer.dispose();
    throw e;
  }
}

import { describe, expect, it } from "vitest";
import { BODY, LOOP_MS, add, camera, dot, len, mix, progress, skeleton, standing, sub, type ArmPlace, type Pose, type V } from "./pose3d";

const STAND: Pose = {
  torso: 0,
  head: 0,
  arms: { abd: 0, flex: 0, turn: 0, elbow: 0 },
  legs: { flex: 0, abd: 0, knee: 0, ankle: 0 },
};
const close = (a: number[], b: number[], digits = 1) => a.forEach((x, i) => expect(x).toBeCloseTo(b[i]!, digits));

describe("skeleton", () => {
  it("stands tall: head on top, arms hanging, feet under the hips, toes forward", () => {
    const s = standing(skeleton(STAND));
    expect(s.head[1]).toBeGreaterThan(s.chest[1]);
    const [left, right] = s.legs;
    expect(left!.end[1]).toBeCloseTo(BODY.ankle);
    expect(right!.end[1]).toBeCloseTo(BODY.ankle);
    expect(left!.end[0]).toBeGreaterThan(right!.end[0]); // X is the figure's left
    expect(left!.tip[2]).toBeGreaterThan(left!.end[2]); // toes point the way it faces
    for (const a of s.arms) expect(a.tip[1]).toBeLessThan(a.root[1] - 50);
    // Its height is about the table's 172.
    expect(s.head[1] + BODY.head).toBeGreaterThan(165);
    expect(s.head[1] + BODY.head).toBeLessThan(180);
  });

  it("turns each joint the documented way", () => {
    const at = (p: Partial<Pose>) => skeleton({ ...STAND, ...p });
    expect(at({ torso: 90 }).chest[2]).toBeCloseTo(BODY.torso); // leaning forward, face down
    expect(at({ arms: { abd: 90, flex: 0, turn: 0, elbow: 0 } }).arms[0]!.tip[0]).toBeGreaterThan(60); // out to the side
    expect(at({ arms: { abd: 0, flex: 90, turn: 0, elbow: 0 } }).arms[0]!.tip[2]).toBeGreaterThan(50); // forward
    const curl = at({ arms: { abd: 0, flex: 0, turn: 0, elbow: 90 } }).arms[0]!;
    expect(curl.tip[2] - curl.end[2]).toBeGreaterThan(3); // the forearm folds forward
    const sit = at({ legs: { flex: 90, abd: 0, knee: 90, ankle: 0 } }).legs[0]!;
    expect(sit.mid[2]).toBeCloseTo(BODY.thigh); // thigh forward, knee bent: shin straight down
    expect(sit.end[1]).toBeLessThan(sit.mid[1] - 40);
  });

  it("bends the spine above a still pelvis, the arms going with the chest", () => {
    const at = (p: Partial<Pose>) => skeleton({ ...STAND, ...p });
    const straight = at({});
    expect(straight.spine).toBeUndefined();
    const curled = at({ curl: 40 });
    expect(curled.legs[0]!.root).toEqual(straight.legs[0]!.root); // the pelvis stays
    expect(curled.chest[2]).toBeGreaterThan(8); // forward...
    expect(curled.chest[1]).toBeLessThan(straight.chest[1]); // ...and down
    expect(curled.spine!.map((b) => Math.round((Math.atan2(b.y[2], b.y[1]) * 180) / Math.PI))).toEqual([0, 13, 27, 40]);
    expect(at({ bend: 30 }).chest[0]).toBeGreaterThan(8); // to its left
    const turned = at({ wring: 40 });
    expect(turned.axes.z[0]).toBeGreaterThan(0.5); // the chest faces its left
    expect(len(sub(turned.chest, straight.chest))).toBeLessThan(0.01);
    expect(turned.arms[0]!.root[2]).toBeLessThan(straight.arms[0]!.root[2]); // the left shoulder goes back
    // Hands placed in the torso's frame keep their place on the chest.
    const placed = { hand: [10, 40, 25] as V, pole: [1, -1, 0] as V };
    const s = at({ curl: 30, wring: 20, arms: placed });
    const d = sub(s.arms[0]!.tip, s.chest);
    expect(dot(d, s.axes.x)).toBeCloseTo(10);
    expect(dot(d, s.axes.y)).toBeCloseTo(40 - BODY.torso);
    expect(dot(d, s.axes.z)).toBeCloseTo(25);
  });

  it("mirrors the right side", () => {
    const s = skeleton({ ...STAND, arms: { abd: 40, flex: 20, turn: 10, elbow: 30 } });
    const [l, r] = s.arms;
    close([l!.tip[0], l!.tip[1], l!.tip[2]], [-r!.tip[0], r!.tip[1], r!.tip[2]]);
  });

  it("puts a placed hand where it's placed, the elbow bending toward the pole", () => {
    const s = skeleton({ ...STAND, arms: { hand: [30, 30, 30], pole: [0, -1, 0] } });
    const a = s.arms[0]!;
    close(a.tip, [30, 30, 30]);
    expect(len(sub(a.mid, a.root))).toBeCloseTo(BODY.upperArm);
    expect(a.mid[1]).toBeLessThan((a.root[1] + a.tip[1]) / 2); // elbow down
    // Out of reach: the arm points at it, straight.
    const far = skeleton({ ...STAND, arms: { hand: [200, 44, 0], pole: [0, -1, 0] } }).arms[0]!;
    expect(far.tip[1]).toBeCloseTo(far.root[1], 0);
  });

  it("plants a foot where it's placed, flat, the knee toward the pole", () => {
    const s = skeleton({ ...STAND, hip: [0, 60, -10], legs: { ankle: [15, BODY.ankle, 0], pole: [0, 0, 1] } });
    const l = s.legs[0]!;
    close(l.end, [15, BODY.ankle, 0]);
    expect(l.tip[1]).toBeCloseTo(BODY.ankle); // flat: toes level with the ankle
    expect(l.mid[2]).toBeGreaterThan(l.end[2]); // knee forward
  });

  it("gives the right leg its own placement when told (a lunge), else mirrors the left", () => {
    const legs = { ankle: [12, BODY.ankle, 35] as V, pole: [0, 0, 1] as V };
    const legsR = { ankle: [12, BODY.ankle + 10, -45] as V, pole: [0, 0, 1] as V, pitch: 40 };
    const s = skeleton({ ...STAND, hip: [0, 70, -5], legs, legsR });
    close(s.legs[0]!.end, [12, BODY.ankle, 35]);
    close(s.legs[1]!.end, [-12, BODY.ankle + 10, -45]);
    const m = skeleton({ ...STAND, hip: [0, 70, -5], legs });
    close(m.legs[1]!.end, [-12, BODY.ankle, 35]);
  });

  it("tips a planted foot onto its toes, or back past them", () => {
    const leg = (pitch: number) =>
      skeleton({ ...STAND, hip: [0, 80, 0], legs: { ankle: [12, 20, 0], pole: [0, 0, 1], pitch } }).legs[0]!;
    const toes = leg(45);
    expect(toes.tip[1]).toBeCloseTo(20 - BODY.ball * Math.SQRT1_2); // the ball down, toes flat from it
    expect(toes.heel![1]).toBeGreaterThan(toes.end[1]); // heel up
    const back = leg(180);
    expect(back.tip[2]).toBeLessThan(back.end[2]); // pointing back
    expect(back.tip[1]).toBeCloseTo(back.end[1]);
  });
});

describe("the loop", () => {
  it("mixes poses, placements included", () => {
    const a: Pose = { ...STAND, hip: [0, 90, 0], arms: { hand: [0, 0, 0], pole: [0, -1, 0] } };
    const b: Pose = { ...STAND, torso: 40, hip: [0, 50, -20], arms: { hand: [10, 20, 30], pole: [0, -1, 0] } };
    const m = mix(a, b, 0.5);
    expect(m.torso).toBe(20);
    expect(m.hip).toEqual([0, 70, -10]);
    expect(m.arms).toMatchObject({ pole: [0, -1, 0] });
  });

  it("swings a placed hand around the shoulder, so a straight arm stays straight", () => {
    const shoulder: V = [BODY.shoulderSpan, BODY.torso - BODY.shoulderDrop, 0];
    const reach = 60;
    const a: Pose = { ...STAND, arms: { hand: add(shoulder, [0, -reach, 0]), pole: [0, 0, -1] } };
    const b: Pose = { ...STAND, arms: { hand: add(shoulder, [0, 0, reach]), pole: [0, 0, -1] } };
    for (const t of [0.25, 0.5, 0.75]) {
      const hand = (mix(a, b, t).arms as ArmPlace).hand;
      expect(len(sub(hand, shoulder))).toBeCloseTo(reach);
    }
    const half = (mix(a, b, 0.5).arms as ArmPlace).hand;
    close(sub(half, shoulder), [0, -reach * Math.SQRT1_2, reach * Math.SQRT1_2]);
  });

  it("holds at each end, eases between, and comes back", () => {
    expect(LOOP_MS).toBeGreaterThan(2000);
    expect(progress(0)).toBe(0);
    expect(progress(0.1)).toBe(0);
    expect(progress(0.25)).toBeGreaterThan(0);
    expect(progress(0.25)).toBeLessThan(1);
    expect(progress(0.55)).toBe(1);
    expect(progress(0.8)).toBeLessThan(1);
    expect(progress(1)).toBe(0);
    expect(progress(1.25)).toBeCloseTo(progress(0.25));
  });
});

describe("camera", () => {
  it("is a three-quarter view with the figure facing screen right", () => {
    const { c, right, up } = camera();
    expect(dot(c, right)).toBeCloseTo(0);
    expect(dot(c, up)).toBeCloseTo(0);
    expect(dot([0, 0, 1], right)).toBeGreaterThan(0.5); // forward reads as screen right
    expect(dot([1, 0, 0], c)).toBeLessThan(0); // the camera is on the figure's right
    expect(up[1]).toBeGreaterThan(0.9);
  });
});

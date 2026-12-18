import { describe, expect, it } from 'vitest';
import { LM, shotNotes, measureStance, measureSwing, measureTiming, playerRegion, sessionTips, type P3, type PoseSample, type ShotTechnique } from '../src/core/technique';
import type { BallEvent, TrackPoint } from '../src/core/types';

/** Build a simple metric skeleton. kneeBend 0 = straight; lean in degrees forward (towards +z). */
function skeleton(kneeBendDeg: number, leanDeg: number, feet = 0.5): P3[] {
  const w: P3[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, v: 0 }));
  const set = (i: number, x: number, y: number, z: number) => { w[i] = { x, y, z, v: 1 }; };
  const lean = (leanDeg * Math.PI) / 180;
  const bend = (kneeBendDeg * Math.PI) / 180;
  for (const [sx, sh, hip, knee, ank] of [[-1, LM.lShoulder, LM.lHip, LM.lKnee, LM.lAnkle], [1, LM.rShoulder, LM.rHip, LM.rKnee, LM.rAnkle]] as const) {
    set(sh, sx * 0.2, -0.5 * Math.cos(lean), 0.5 * Math.sin(lean));
    set(hip, sx * 0.12, 0, 0);
    // thigh goes forward by bend/2, shin comes back by bend/2 -> knee angle = 180 - bend
    set(knee, sx * 0.12, 0.45 * Math.cos(bend / 2), 0.45 * Math.sin(bend / 2));
    set(ank, sx * (feet / 2), 0.45 * Math.cos(bend / 2) + 0.45 * Math.cos(bend / 2), 0);
  }
  set(LM.lWrist, -0.3, -0.1, 0.2);
  set(LM.rWrist, 0.3, -0.1, 0.2);
  return w;
}

describe('stance', () => {
  it('measures knee angle and lean', () => {
    const s = measureStance(skeleton(50, 25, 0.7))!;
    expect(s.kneeDeg).toBeGreaterThan(120);
    expect(s.kneeDeg).toBeLessThan(140);
    expect(s.leanDeg).toBeCloseTo(25, 0);
    expect(s.widthRatio).toBeCloseTo(0.7 / 0.4, 1);
    expect(s.score).toBeGreaterThan(85);
  });
  it('scores a straight, upright, narrow stance low', () => {
    const s = measureStance(skeleton(2, 0, 0.2))!;
    expect(s.kneeDeg).toBeGreaterThan(170);
    expect(s.score).toBeLessThan(30);
  });
  it('returns undefined when the legs are hidden', () => {
    const w = skeleton(30, 20);
    for (const i of [LM.lKnee, LM.rKnee, LM.lAnkle, LM.rAnkle]) w[i].v = 0.1;
    expect(measureStance(w)).toBeUndefined();
  });
});

describe('swing', () => {
  it('finds the peak hand speed and when it happens', () => {
    const samples: PoseSample[] = [];
    // right wrist moves along x with a speed peak of 8 m/s at t = 1.0 (gaussian), sampled at 30 Hz
    let x = 0;
    for (let i = 0; i <= 30; i++) {
      const t = 0.6 + i / 30;
      const v = 8 * Math.exp(-(((t - 1.0) / 0.08) ** 2));
      x += v / 30;
      const w = skeleton(30, 20);
      w[LM.rWrist] = { x, y: -0.1, z: 0.2, v: 1 };
      samples.push({ t, world: w, image: [] });
    }
    const s = measureSwing(samples, 1.0)!;
    expect(s.hand).toBe('right');
    expect(s.peakHandSpeed).toBeGreaterThan(6);
    expect(s.peakHandSpeed).toBeLessThan(8.5);
    expect(Math.abs(s.peakOffset)).toBeLessThan(0.05);
  });
});

describe('timing', () => {
  const ev: BallEvent[] = [
    { t: 0.5, type: 'hit', hitter: 'B' },
    { t: 1.0, type: 'bounce', side: 'A' },
  ];
  /** parabola in image y after a bounce at t=1 with apex at t=1.2 */
  const track = (until: number): TrackPoint[] => {
    const out: TrackPoint[] = [];
    for (let t = 1.0; t <= until + 1e-9; t += 1 / 60) out.push({ t, x: 100, y: 300 - 200 * (1 - ((t - 1.2) / 0.2) ** 2), conf: 1 });
    return out;
  };
  it('rising when hit before the top', () => {
    expect(measureTiming(track(1.12), ev, 1.12, 'A')!.phase).toBe('rising');
  });
  it('top when hit just after the apex', () => {
    expect(measureTiming(track(1.27), ev, 1.27, 'A')!.phase).toBe('top');
  });
  it('falling when hit late', () => {
    expect(measureTiming(track(1.45), ev, 1.45, 'A')!.phase).toBe('falling');
  });
  it('undefined without a bounce on the hitter side (e.g. a serve)', () => {
    expect(measureTiming(track(1.3), [{ t: 0.5, type: 'hit', hitter: 'B' }], 1.3, 'A')).toBeUndefined();
  });
});

describe('tips and regions', () => {
  it('reports only recurring problems', () => {
    const mk = (knee: number, i: number): ShotTechnique => ({ rallyId: 1, shotIndex: i, t: i, side: 'A', notes: [], stance: { kneeDeg: knee, leanDeg: 20, widthRatio: 1.5, score: 50 } });
    expect(sessionTips([mk(172, 0), mk(168, 1), mk(130, 2)])).toHaveLength(1);
    expect(sessionTips([mk(172, 0), mk(130, 1), mk(130, 2)])).toHaveLength(0);
  });
  it('does not judge acceleration when there was no real swing', () => {
    const base = { rallyId: 1, shotIndex: 0, t: 1, side: 'A' as const, notes: [] };
    expect(shotNotes({ ...base, swing: { peakHandSpeed: 1.1, peakOffset: -0.2, hand: 'right' } })).toHaveLength(0);
    expect(shotNotes({ ...base, swing: { peakHandSpeed: 7, peakOffset: -0.2, hand: 'right' } })).toHaveLength(1);
  });
  it('splits a side-on picture at the net', () => {
    const cal = { fromT: 0, fovDeg: 63, imageW: 1000, imageH: 600, corners: [{ x: 200, y: 420 }, { x: 260, y: 360 }, { x: 760, y: 360 }, { x: 820, y: 420 }] as never };
    const a = playerRegion(cal, 'A');
    const b = playerRegion(cal, 'B');
    expect(a.region.x).toBe(0);
    expect(a.region.w).toBeLessThan(620);
    expect(b.region.x).toBeGreaterThan(400);
    expect(a.anchor.x).toBeLessThan(230);
    expect(b.anchor.x).toBeGreaterThan(790);
  });
});

import { classifyStroke, measureWing, strokeBreakdown } from '../src/core/technique';

describe('stroke classification', () => {
  const sw = (speed: number, up = 0) => ({ peakHandSpeed: speed, peakOffset: 0, hand: 'right' as const, upFraction: up });
  it('first shot is the serve', () => {
    expect(classifyStroke(0, 30, null)!.type).toBe('serve');
  });
  it('uses the swing when there is a pose', () => {
    expect(classifyStroke(1, 20, 20, sw(1.5))!.type).toBe('push');
    expect(classifyStroke(1, 30, 60, sw(1.5))!.type).toBe('block');
    expect(classifyStroke(1, 50, 30, sw(8, 0.7))!.type).toBe('loop');
    expect(classifyStroke(1, 50, 30, sw(8, 0.1))!.type).toBe('drive');
    expect(classifyStroke(1, 90, 30, sw(12, 0.1))).toMatchObject({ type: 'smash', basis: 'pose' });
  });
  it('falls back to ball speed, and gives up without any data', () => {
    expect(classifyStroke(2, 18, 20)).toMatchObject({ type: 'push', basis: 'ball' });
    expect(classifyStroke(2, 45, 20)!.type).toBe('drive');
    expect(classifyStroke(2, null, 20)).toBeUndefined();
  });
  it('tells forehand from backhand by where the playing hand is', () => {
    const w = skeleton(30, 20);
    w[LM.rWrist] = { x: 0.45, y: -0.2, z: 0.2, v: 1 }; // out to the right of a right-hander
    expect(measureWing(w, 'right')).toBe('forehand');
    w[LM.rWrist] = { x: -0.05, y: -0.2, z: 0.3, v: 1 }; // in front of the body
    expect(measureWing(w, 'right')).toBe('backhand');
    w[LM.lWrist] = { x: -0.45, y: -0.2, z: 0.2, v: 1 };
    expect(measureWing(w, 'left')).toBe('forehand');
  });
  it('counts strokes per side', () => {
    const mk = (side: 'A' | 'B', type: 'drive' | 'push', i: number): ShotTechnique => ({ rallyId: 1, shotIndex: i, t: i, side, notes: [], stroke: { type, basis: 'ball' } });
    const bd = strokeBreakdown([mk('A', 'drive', 0), mk('A', 'drive', 1), mk('A', 'push', 2), mk('B', 'push', 3)], (s) => 10 * (s.shotIndex + 1));
    expect(bd.A[0]).toMatchObject({ type: 'drive', count: 2, avgKmh: 15 });
    expect(bd.B).toHaveLength(1);
  });
});

import { describe, expect, it } from 'vitest';
import { analyzeTrack } from '../src/core/analyze';
import { simulateMatch, type CameraPreset } from '../src/core/sim';

export function evaluate(
  preset: CameraPreset,
  seed: number,
  opts: { noise?: number; jitter?: number; fps?: number } = {},
) {
  const sim = simulateMatch({
    seed,
    camera: preset,
    rallies: 4,
    noisePx: opts.noise ?? 0.8,
    cornerJitterPx: opts.jitter ?? 0,
    fps: opts.fps ?? 60,
  });
  const res = analyzeTrack(sim.track, [sim.calibration], sim.players);
  const truthShots = sim.truth.flatMap((r) => r.shots);
  const detShots = res.rallies.flatMap((r) => r.shots);
  let matched = 0;
  const speedErr: number[] = [];
  const landErr: number[] = [];
  for (const ts of truthShots) {
    const d = detShots.find((s) => Math.abs(s.t - ts.t) < 0.1 && s.hitter === ts.hitter);
    if (!d) continue;
    matched++;
    if (d.speedKmh !== null) speedErr.push(Math.abs(d.speedKmh - ts.speedKmh) / ts.speedKmh);
    if (d.landing) landErr.push(Math.hypot(d.landing.x - ts.landing.x, d.landing.y - ts.landing.y));
  }
  const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? NaN;
  return {
    recall: matched / truthShots.length,
    precision: matched / Math.max(detShots.length, 1),
    speedCoverage: speedErr.length / Math.max(matched, 1),
    medSpeedErr: med(speedErr),
    medLandErr: med(landErr),
    rallies: res.rallies.length,
    truthRallies: sim.truth.length,
    shots: truthShots.length,
  };
}

function aggregate(preset: CameraPreset, seeds: number[], o: Parameters<typeof evaluate>[2] = {}) {
  const rs = seeds.map((s) => evaluate(preset, s, o));
  const avg = (f: (r: (typeof rs)[number]) => number) => rs.reduce((s, r) => s + f(r), 0) / rs.length;
  return {
    recall: avg((r) => r.recall),
    precision: avg((r) => r.precision),
    speedCoverage: avg((r) => r.speedCoverage),
    medSpeedErr: avg((r) => r.medSpeedErr),
    medLandErr: avg((r) => r.medLandErr),
    rallyRatio: avg((r) => r.rallies / r.truthRallies),
  };
}

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const fmt = (a: ReturnType<typeof aggregate>) =>
  `shot recall=${a.recall.toFixed(2)} precision=${a.precision.toFixed(2)} speedCov=${a.speedCoverage.toFixed(2)} ` +
  `medSpeedErr=${(a.medSpeedErr * 100).toFixed(1)}% medLandErr=${(a.medLandErr * 100).toFixed(1)}cm rallies/truth=${a.rallyRatio.toFixed(2)}`;

describe('pipeline on simulated rallies', () => {
  it('side camera, 60 fps, 0.8 px noise', () => {
    const a = aggregate('side', SEEDS);
    console.log('[side 60fps]', fmt(a));
    expect(a.recall).toBeGreaterThan(0.85);
    expect(a.precision).toBeGreaterThan(0.85);
    expect(a.medSpeedErr).toBeLessThan(0.05);
    expect(a.medLandErr).toBeLessThan(0.06);
  });

  it('side camera with 2 px corner-tap error', () => {
    const a = aggregate('side', SEEDS, { jitter: 2 });
    console.log('[side 60fps, corner jitter 2px]', fmt(a));
    expect(a.recall).toBeGreaterThan(0.8);
    expect(a.medSpeedErr).toBeLessThan(0.1);
  });

  it('end-on camera (documented as less reliable)', () => {
    const a = aggregate('endOn', SEEDS);
    console.log('[end-on 60fps]', fmt(a));
    expect(a.recall).toBeGreaterThan(0.25); // known limitation: end-on views alias vertical motion into table-length motion
  });
});

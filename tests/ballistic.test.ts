import { describe, expect, it } from 'vitest';
import { fitBallistic } from '../src/core/ballistic';
import { buildTableGeometry } from '../src/core/geometry';
import { G } from '../src/core/constants';
import { makeCamera } from '../src/core/sim';
import { TABLE_CORNERS } from '../src/core/constants';
import { mulberry32 } from '../src/core/sim';

function gauss(r: () => number) {
  return Math.sqrt(-2 * Math.log(Math.max(r(), 1e-9))) * Math.cos(2 * Math.PI * r());
}

describe('ballistic speed fit', () => {
  const cam = makeCamera('side', 1920, 1080, 63);
  const geo = buildTableGeometry({
    fromT: 0,
    fovDeg: 63,
    imageW: 1920,
    imageH: 1080,
    corners: TABLE_CORNERS.map((c) => cam.project([c.x, c.y, 0])) as never,
  });

  it('recovers speed within 5% for a range of shots with 1 px noise', () => {
    const rnd = mulberry32(7);
    const errs: number[] = [];
    for (let k = 0; k < 40; k++) {
      const P0: [number, number, number] = [0.3 + rnd() * 0.9, -0.3, 0.15 + rnd() * 0.25];
      const speedH = 5 + rnd() * 8;
      const dh = 1.2 + rnd() * 1.2;
      const T = dh / speedH;
      const V0: [number, number, number] = [(rnd() - 0.5) * 2, speedH, -P0[2] / T + 0.5 * G * T];
      const obs = [];
      for (let t = 1 / 60; t < T - 1e-3; t += 1 / 60) {
        const P: [number, number, number] = [P0[0] + V0[0] * t, P0[1] + V0[1] * t, P0[2] + V0[2] * t - 0.5 * G * t * t];
        const p = cam.project(P);
        obs.push({ t, x: p.x + gauss(rnd), y: p.y + gauss(rnd) });
      }
      const fit = fitBallistic(geo.camera, obs, T);
      if (!fit) continue;
      errs.push(Math.abs(fit.speedMs - Math.hypot(...V0)) / Math.hypot(...V0));
    }
    errs.sort((a, b) => a - b);
    expect(errs.length).toBeGreaterThan(30);
    expect(errs[Math.floor(errs.length / 2)]).toBeLessThan(0.05);
  });

  it('rejects fits with too few observations', () => {
    expect(fitBallistic(geo.camera, [{ t: 0, x: 1, y: 1 }], 0.1)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { applyH, buildTableGeometry, CameraModel, homographyFrom, inv3 } from '../src/core/geometry';
import { TABLE_CORNERS } from '../src/core/constants';
import { makeCamera, simulateMatch } from '../src/core/sim';

describe('homography', () => {
  it('round-trips the 4 corners below 0.5 px', () => {
    const cam = makeCamera('side', 1920, 1080, 63);
    const img = TABLE_CORNERS.map((c) => cam.project([c.x, c.y, 0]));
    const H = homographyFrom(TABLE_CORNERS, img);
    const Hi = inv3(H);
    for (let i = 0; i < 4; i++) {
      const p = applyH(H, TABLE_CORNERS[i]);
      expect(Math.hypot(p.x - img[i].x, p.y - img[i].y)).toBeLessThan(0.5);
      const q = applyH(Hi, img[i]);
      expect(Math.hypot(q.x - TABLE_CORNERS[i].x, q.y - TABLE_CORNERS[i].y)).toBeLessThan(1e-6);
    }
  });

  it('maps interior points consistently (net line centre)', () => {
    const cam = makeCamera('side', 1920, 1080, 63);
    const img = TABLE_CORNERS.map((c) => cam.project([c.x, c.y, 0]));
    const H = homographyFrom(TABLE_CORNERS, img);
    const expected = cam.project([0.76, 1.37, 0]);
    const got = applyH(H, { x: 0.76, y: 1.37 });
    expect(Math.hypot(got.x - expected.x, got.y - expected.y)).toBeLessThan(0.01);
  });
});

describe('pose recovery', () => {
  for (const preset of ['side', 'endOn'] as const) {
    it(`recovers the camera centre (${preset})`, () => {
      const sim = simulateMatch({ camera: preset, rallies: 1 });
      const geo = buildTableGeometry(sim.calibration);
      const err = Math.hypot(
        geo.camera.C[0] - sim.camera.C[0],
        geo.camera.C[1] - sim.camera.C[1],
        geo.camera.C[2] - sim.camera.C[2],
      );
      expect(err).toBeLessThan(0.02);
    });
  }

  it('unprojects a point at known height', () => {
    const sim = simulateMatch({ rallies: 1 });
    const geo = buildTableGeometry(sim.calibration);
    const P: [number, number, number] = [0.7, 1.9, 0.3];
    const px = sim.camera.project(P);
    const back = geo.camera.rayAtHeight(px, 0.3)!;
    expect(Math.hypot(back[0] - P[0], back[1] - P[1], back[2] - P[2])).toBeLessThan(0.02);
  });

  it('CameraModel.fromHomography handles pixels outside the table', () => {
    const cam = makeCamera('side', 1920, 1080, 63);
    const img = TABLE_CORNERS.map((c) => cam.project([c.x, c.y, 0]));
    const H = homographyFrom(TABLE_CORNERS, img);
    const rec = CameraModel.fromHomography(H, 1920, 1080, 63);
    const a = cam.project([2, -1, 0.5]);
    const b = rec.project([2, -1, 0.5]);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.5);
  });
});

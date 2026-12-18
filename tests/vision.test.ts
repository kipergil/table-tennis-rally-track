import { describe, expect, it } from 'vitest';
import { ClassicalBallDetector } from '../src/vision/classical';
import { BallTracker } from '../src/vision/tracker';

function frame(w: number, h: number, ball?: { x: number; y: number }, r = 3) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    d[i * 4] = 30;
    d[i * 4 + 1] = 60;
    d[i * 4 + 2] = 150; // blue table
    d[i * 4 + 3] = 255;
  }
  if (ball)
    for (let y = -r; y <= r; y++)
      for (let x = -r; x <= r; x++)
        if (x * x + y * y <= r * r) {
          const p = ((Math.round(ball.y) + y) * w + Math.round(ball.x) + x) * 4;
          d[p] = d[p + 1] = d[p + 2] = 250; // white ball
        }
  return d;
}

describe('classical detector + tracker', () => {
  it('finds a moving white ball and tracks it across frames', () => {
    const W = 320;
    const H = 180;
    const det = new ClassicalBallDetector(W, H);
    const tracker = new BallTracker();
    const roi = { x0: 0, y0: 0, x1: W - 1, y1: H - 1 };
    const pts: { t: number; x: number; y: number }[] = [];
    for (let k = 0; k < 20; k++) {
      const b = { x: 40 + k * 9, y: 90 + Math.sin(k / 3) * 25 };
      const cands = det.detect(frame(W, H, b), roi);
      for (const p of tracker.update(k / 60, cands)) pts.push(p);
      if (k > 3) {
        const best = cands.sort((a, b2) => b2.score - a.score)[0];
        expect(best).toBeDefined();
        expect(Math.hypot(best.x - b.x, best.y - b.y)).toBeLessThan(2);
      }
    }
    expect(pts.length).toBeGreaterThanOrEqual(15);
  });

  it('ignores a static bright object', () => {
    const W = 200;
    const H = 120;
    const det = new ClassicalBallDetector(W, H);
    const roi = { x0: 0, y0: 0, x1: W - 1, y1: H - 1 };
    det.detect(frame(W, H, { x: 100, y: 60 }), roi);
    expect(det.detect(frame(W, H, { x: 100, y: 60 }), roi)).toHaveLength(0);
  });

  it('tracker survives a short detection gap', () => {
    const tr = new BallTracker();
    const mk = (x: number, y: number) => [{ x, y, score: 0.9, area: 20 }];
    tr.update(0, mk(10, 10));
    tr.update(1 / 60, mk(20, 10));
    tr.update(2 / 60, []);
    tr.update(3 / 60, []);
    const out = tr.update(4 / 60, mk(50, 10));
    expect(out).toHaveLength(1);
  });
});

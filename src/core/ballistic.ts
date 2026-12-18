import { G, MAX_VALID_SPEED_KMH } from './constants';
import { CameraModel, solveLinear, type Vec3 } from './geometry';
import type { Pt } from './types';

export interface Obs {
  t: number;
  x: number;
  y: number;
}

export interface BallisticFit {
  p0: Vec3;
  v0: Vec3;
  speedMs: number;
  speedKmh: number;
  /** RMS reprojection error in pixels */
  rmsPx: number;
}

type Params = [number, number, number, number, number, number];

function position(p: Params, dt: number): Vec3 {
  return [p[0] + p[3] * dt, p[1] + p[4] * dt, p[2] + p[5] * dt - 0.5 * G * dt * dt];
}

/**
 * Fit a 3D ballistic arc (gravity only) to image observations between a hit and the
 * following bounce, using Levenberg-Marquardt on reprojection error.
 * If `bounceT` is given the ball is constrained to be on the table surface (Z = 0) at that time.
 * Returns null when the fit is not trustworthy.
 */
export function fitBallistic(
  cam: CameraModel,
  obs: Obs[],
  bounceT: number | null,
  opts: { maxRmsPx?: number; bounceWeight?: number; acceptAny?: boolean } = {},
): BallisticFit | null {
  if (obs.length < 4) return null;
  const maxRms = opts.maxRmsPx ?? 4;
  const wz = opts.bounceWeight ?? 100;
  const t0 = obs[0].t;

  // --- initial guess from the first / last rays ---
  const first = cam.rayAtHeight(obs[0], 0.25);
  const lastObs = obs[obs.length - 1];
  const last = cam.rayAtHeight(lastObs, 0.03);
  if (!first || !last) return null;
  const T = Math.max(lastObs.t - t0, 1e-3);
  const v0: Vec3 = [
    (last[0] - first[0]) / T,
    (last[1] - first[1]) / T,
    (last[2] - first[2] + 0.5 * G * T * T) / T,
  ];
  let p: Params = [first[0], first[1], first[2], v0[0], v0[1], v0[2]];

  const residuals = (q: Params): number[] => {
    const r: number[] = [];
    for (const o of obs) {
      const P = position(q, o.t - t0);
      if (!isFinite(P[0])) return new Array(obs.length * 2 + 1).fill(1e6);
      const pr: Pt = cam.project(P);
      r.push(pr.x - o.x, pr.y - o.y);
    }
    if (bounceT !== null) r.push(wz * position(q, bounceT - t0)[2]);
    else r.push(0);
    return r;
  };

  const cost = (r: number[]) => r.reduce((s, v) => s + v * v, 0);
  let r = residuals(p);
  let c = cost(r);
  let lambda = 1e-2;
  for (let iter = 0; iter < 60; iter++) {
    // numerical Jacobian
    const J: number[][] = [];
    for (let k = 0; k < 6; k++) {
      const h = k < 3 ? 1e-4 : 1e-3;
      const q = [...p] as Params;
      q[k] += h;
      const rq = residuals(q);
      J.push(rq.map((v, i) => (v - r[i]) / h));
    }
    const JtJ = Array.from({ length: 6 }, (_, i) =>
      Array.from({ length: 6 }, (_, j) => J[i].reduce((s, v, m) => s + v * J[j][m], 0)),
    );
    const Jtr = J.map((row) => row.reduce((s, v, m) => s + v * r[m], 0));
    let improved = false;
    for (let tries = 0; tries < 8; tries++) {
      const A = JtJ.map((row, i) => row.map((v, j) => (i === j ? v * (1 + lambda) + 1e-9 : v)));
      let d: number[];
      try {
        d = solveLinear(A, Jtr.map((v) => -v));
      } catch {
        lambda *= 10;
        continue;
      }
      const q = p.map((v, i) => v + d[i]) as Params;
      const rq = residuals(q);
      const cq = cost(rq);
      if (cq < c) {
        const rel = (c - cq) / (c + 1e-12);
        p = q;
        r = rq;
        c = cq;
        lambda = Math.max(lambda / 5, 1e-9);
        improved = true;
        if (rel < 1e-9) iter = 1000;
        break;
      }
      lambda *= 5;
    }
    if (!improved) break;
  }

  const n = obs.length;
  let se = 0;
  for (let i = 0; i < n; i++) se += r[2 * i] ** 2 + r[2 * i + 1] ** 2;
  const rmsPx = Math.sqrt(se / n);
  const speedMs = Math.hypot(p[3], p[4], p[5]);
  const speedKmh = speedMs * 3.6;
  if (!isFinite(speedKmh)) return null;
  if (!opts.acceptAny && (rmsPx > maxRms || speedKmh > MAX_VALID_SPEED_KMH)) return null;
  return {
    p0: [p[0], p[1], p[2]],
    v0: [p[3], p[4], p[5]],
    speedMs,
    speedKmh,
    rmsPx,
  };
}

/** Vertical velocity of a fitted arc dt seconds after its first observation. */
export function vzAfter(fit: BallisticFit, dt: number): number {
  return fit.v0[2] - G * dt;
}

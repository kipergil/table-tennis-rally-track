import { TABLE_CORNERS } from './constants';
import type { Calibration, Pt } from './types';

export type Mat3 = number[]; // row-major 3x3
export type Vec3 = [number, number, number];

export function mul3(a: Mat3, b: Mat3): Mat3 {
  const r = new Array<number>(9).fill(0);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      for (let k = 0; k < 3; k++) r[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
  return r;
}

export function inv3(m: Mat3): Mat3 {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-18) throw new Error('Singular matrix');
  const s = 1 / det;
  return [
    A * s,
    -(b * i - c * h) * s,
    (b * f - c * e) * s,
    B * s,
    (a * i - c * g) * s,
    -(a * f - c * d) * s,
    C * s,
    -(a * h - b * g) * s,
    (a * e - b * d) * s,
  ];
}

export function applyH(H: Mat3, p: Pt): Pt {
  const w = H[6] * p.x + H[7] * p.y + H[8];
  return { x: (H[0] * p.x + H[1] * p.y + H[2]) / w, y: (H[3] * p.x + H[4] * p.y + H[5]) / w };
}

/** Solve A x = b (n x n) by Gaussian elimination with partial pivoting. */
export function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (Math.abs(M[piv][col]) < 1e-14) throw new Error('Singular system');
    [M[col], M[piv]] = [M[piv], M[col]];
    for (let r = col + 1; r < n; r++) {
      const f = M[r][col] / M[col][col];
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let c = r + 1; c < n; c++) s -= M[r][c] * x[c];
    x[r] = s / M[r][r];
  }
  return x;
}

function normaliseTransform(pts: Pt[]): Mat3 {
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const md = pts.reduce((s, p) => s + Math.hypot(p.x - cx, p.y - cy), 0) / pts.length;
  const s = md > 0 ? Math.SQRT2 / md : 1;
  return [s, 0, -s * cx, 0, s, -s * cy, 0, 0, 1];
}

/**
 * Homography mapping src -> dst from >= 4 correspondences (normalised DLT with h33 = 1,
 * least squares via normal equations when over-determined).
 */
export function homographyFrom(src: Pt[], dst: Pt[]): Mat3 {
  if (src.length < 4 || src.length !== dst.length) throw new Error('Need >= 4 matching points');
  const Ts = normaliseTransform(src);
  const Td = normaliseTransform(dst);
  const s = src.map((p) => applyH(Ts, p));
  const d = dst.map((p) => applyH(Td, p));
  const rows: number[][] = [];
  const rhs: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const { x, y } = s[i];
    const { x: u, y: v } = d[i];
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    rhs.push(u);
    rows.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    rhs.push(v);
  }
  let h: number[];
  if (rows.length === 8) {
    h = solveLinear(rows, rhs);
  } else {
    const AtA = Array.from({ length: 8 }, () => new Array<number>(8).fill(0));
    const Atb = new Array<number>(8).fill(0);
    for (let r = 0; r < rows.length; r++)
      for (let i = 0; i < 8; i++) {
        Atb[i] += rows[r][i] * rhs[r];
        for (let j = 0; j < 8; j++) AtA[i][j] += rows[r][i] * rows[r][j];
      }
    h = solveLinear(AtA, Atb);
  }
  const Hn: Mat3 = [...h, 1];
  return mul3(inv3(Td), mul3(Hn, Ts));
}

export function focalFromFov(fovDeg: number, imageW: number): number {
  return imageW / 2 / Math.tan((fovDeg * Math.PI) / 360);
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];

/** Camera model: world (table) coords -> image pixels. World: X across, Y along, Z up, Z=0 is the table surface. */
export class CameraModel {
  /** Rotation world->camera, row-major */
  readonly R: Mat3;
  readonly t: Vec3;
  readonly f: number;
  readonly cx: number;
  readonly cy: number;
  /** camera centre in world coordinates */
  readonly C: Vec3;

  constructor(R: Mat3, t: Vec3, f: number, cx: number, cy: number) {
    this.R = R;
    this.t = t;
    this.f = f;
    this.cx = cx;
    this.cy = cy;
    // C = -R^T t
    this.C = [
      -(R[0] * t[0] + R[3] * t[1] + R[6] * t[2]),
      -(R[1] * t[0] + R[4] * t[1] + R[7] * t[2]),
      -(R[2] * t[0] + R[5] * t[1] + R[8] * t[2]),
    ];
  }

  project(P: Vec3): Pt {
    const R = this.R;
    const x = R[0] * P[0] + R[1] * P[1] + R[2] * P[2] + this.t[0];
    const y = R[3] * P[0] + R[4] * P[1] + R[5] * P[2] + this.t[1];
    const z = R[6] * P[0] + R[7] * P[1] + R[8] * P[2] + this.t[2];
    return { x: this.cx + (this.f * x) / z, y: this.cy + (this.f * y) / z };
  }

  /** World-space unit direction of the ray through an image pixel. */
  rayDir(p: Pt): Vec3 {
    const xc = (p.x - this.cx) / this.f;
    const yc = (p.y - this.cy) / this.f;
    const R = this.R;
    // R^T [xc, yc, 1]
    const d: Vec3 = [
      R[0] * xc + R[3] * yc + R[6],
      R[1] * xc + R[4] * yc + R[7],
      R[2] * xc + R[5] * yc + R[8],
    ];
    return scale(d, 1 / norm(d));
  }

  /** Intersect the pixel ray with the horizontal plane Z = z. */
  rayAtHeight(p: Pt, z: number): Vec3 | null {
    const d = this.rayDir(p);
    if (Math.abs(d[2]) < 1e-9) return null;
    const s = (z - this.C[2]) / d[2];
    if (s <= 0) return null;
    return [this.C[0] + s * d[0], this.C[1] + s * d[1], this.C[2] + s * d[2]];
  }

  /** Build a look-at camera (used by the simulator). */
  static lookAt(eye: Vec3, target: Vec3, f: number, cx: number, cy: number): CameraModel {
    const fwd = scale(sub(target, eye), 1 / norm(sub(target, eye)));
    const right0 = cross(fwd, [0, 0, 1]);
    const right = scale(right0, 1 / norm(right0));
    const down = cross(fwd, right);
    const R: Mat3 = [...right, ...down, ...fwd];
    const t: Vec3 = [-dot(right, eye), -dot(down, eye), -dot(fwd, eye)];
    return new CameraModel(R, t, f, cx, cy);
  }

  /**
   * Recover the camera pose from the table->image homography (planar target, Z=0),
   * given an assumed field of view and principal point at the image centre.
   */
  static fromHomography(Ht2i: Mat3, imageW: number, imageH: number, fovDeg: number): CameraModel {
    const f = focalFromFov(fovDeg, imageW);
    const cx = imageW / 2;
    const cy = imageH / 2;
    const Kinv: Mat3 = [1 / f, 0, -cx / f, 0, 1 / f, -cy / f, 0, 0, 1];
    const M = mul3(Kinv, Ht2i);
    let m1: Vec3 = [M[0], M[3], M[6]];
    let m2: Vec3 = [M[1], M[4], M[7]];
    let m3: Vec3 = [M[2], M[5], M[8]];
    const lam = 2 / (norm(m1) + norm(m2));
    m1 = scale(m1, lam);
    m2 = scale(m2, lam);
    m3 = scale(m3, lam);
    // camera must be in front of the plane: plane origin has positive depth
    if (m3[2] < 0) {
      m1 = scale(m1, -1);
      m2 = scale(m2, -1);
      m3 = scale(m3, -1);
    }
    // orthonormalise
    const r1 = scale(m1, 1 / norm(m1));
    const m2o = sub(m2, scale(r1, dot(r1, m2)));
    const r2 = scale(m2o, 1 / norm(m2o));
    const r3 = cross(r1, r2);
    const R: Mat3 = [r1[0], r2[0], r3[0], r1[1], r2[1], r3[1], r1[2], r2[2], r3[2]];
    return new CameraModel(R, m3, f, cx, cy);
  }
}

export interface TableGeometry {
  /** table (m) -> image (px) */
  Ht2i: Mat3;
  /** image (px) -> table (m) */
  Hi2t: Mat3;
  camera: CameraModel;
  /** approximate pixels per metre at the table centre */
  pxPerM: number;
}

export function buildTableGeometry(cal: Calibration): TableGeometry {
  const Ht2i = homographyFrom(TABLE_CORNERS, cal.corners);
  const Hi2t = inv3(Ht2i);
  const camera = CameraModel.fromHomography(Ht2i, cal.imageW, cal.imageH, cal.fovDeg);
  const c = applyH(Ht2i, { x: 0.76, y: 1.37 });
  const cx = applyH(Ht2i, { x: 0.76 + 0.5, y: 1.37 });
  const cy = applyH(Ht2i, { x: 0.76, y: 1.37 + 0.5 });
  // each probe is 0.5 m long, so the sum of the two lengths is the average px per metre
  const pxPerM = Math.hypot(cx.x - c.x, cx.y - c.y) + Math.hypot(cy.x - c.x, cy.y - c.y);
  return { Ht2i, Hi2t, camera, pxPerM };
}

/** Pick the calibration that applies at time t. */
export function calibrationAt(cals: Calibration[], t: number): Calibration {
  let best = cals[0];
  for (const c of cals) if (c.fromT <= t && c.fromT >= best.fromT) best = c;
  return best;
}

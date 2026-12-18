import { G, NET_H, NET_Y, TABLE_CORNERS, TABLE_L, TABLE_W } from './constants';
import { CameraModel, focalFromFov, type Vec3 } from './geometry';
import type { Calibration, Player, Side, TrackPoint } from './types';

/** Seeded RNG so tests and the demo are reproducible. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type CameraPreset = 'side' | 'endOn';

export interface SimOptions {
  seed?: number;
  fps?: number;
  rallies?: number;
  shotsPerRally?: [number, number];
  noisePx?: number;
  dropout?: number;
  cornerJitterPx?: number;
  camera?: CameraPreset;
  fovDeg?: number;
  imageW?: number;
  imageH?: number;
}

export interface TruthShot {
  t: number;
  hitter: Side;
  speedKmh: number;
  landing: { x: number; y: number; side: Side; t: number };
}

export interface TruthRally {
  start: number;
  end: number;
  shots: TruthShot[];
}

export interface SimResult {
  track: TrackPoint[];
  camera: CameraModel;
  calibration: Calibration;
  players: Player[];
  truth: TruthRally[];
  /** continuous 3D ball position at time t (undefined when no rally is active) */
  positionAt: (t: number) => Vec3 | undefined;
  duration: number;
  fps: number;
}

interface Piece {
  t0: number;
  t1: number;
  P0: Vec3;
  V0: Vec3;
}

const REST_Z = 0.88; // vertical restitution on the table
const REST_H = 0.9; // horizontal speed retained at bounce
const other = (s: Side): Side => (s === 'A' ? 'B' : 'A');

function pos(p: Piece, t: number): Vec3 {
  const dt = t - p.t0;
  return [p.P0[0] + p.V0[0] * dt, p.P0[1] + p.V0[1] * dt, p.P0[2] + p.V0[2] * dt - 0.5 * G * dt * dt];
}

/** time (>0) until z returns to 0 */
function timeToGround(P0: Vec3, V0: Vec3): number {
  // z0 + vz t - 0.5 G t^2 = 0
  const a = -0.5 * G;
  const disc = V0[2] * V0[2] - 4 * a * P0[2];
  return (-V0[2] - Math.sqrt(disc)) / (2 * a);
}

function clearsNet(P0: Vec3, V0: Vec3): boolean {
  // evaluate height when crossing Y = NET_Y (if it does)
  if (V0[1] === 0) return false;
  const t = (NET_Y - P0[1]) / V0[1];
  if (t <= 0) return true;
  const z = P0[2] + V0[2] * t - 0.5 * G * t * t;
  return z > NET_H + 0.03;
}

function bounceVel(V: Vec3): Vec3 {
  return [V[0] * REST_H, V[1] * REST_H, -V[2] * REST_Z];
}

/** Build a camera and the matching calibration (table corners as the user would tap them). */
export function makeCamera(preset: CameraPreset, W: number, H: number, fovDeg: number) {
  const f = focalFromFov(fovDeg, W);
  const eye: Vec3 = preset === 'side' ? [-3.0, 0.5, 1.8] : [0.76, -3.4, 2.1];
  const target: Vec3 = [0.76, NET_Y, 0.0];
  return CameraModel.lookAt(eye, target, f, W / 2, H / 2);
}

export function simulateMatch(opts: SimOptions = {}): SimResult {
  const rnd = mulberry32(opts.seed ?? 1);
  const fps = opts.fps ?? 60;
  const W = opts.imageW ?? 1920;
  const H = opts.imageH ?? 1080;
  const fov = opts.fovDeg ?? 63;
  const noise = opts.noisePx ?? 0.8;
  const dropout = opts.dropout ?? 0.03;
  const camera = makeCamera(opts.camera ?? 'side', W, H, fov);
  const U = (a: number, b: number) => a + (b - a) * rnd();
  const gauss = () => {
    const u = Math.max(rnd(), 1e-9);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
  };

  const pieces: Piece[] = [];
  const truth: TruthRally[] = [];
  let clock = 1.0;
  const nRallies = opts.rallies ?? 3;

  for (let r = 0; r < nRallies; r++) {
    const [minS, maxS] = opts.shotsPerRally ?? [3, 7];
    const nShots = Math.round(U(minS, maxS));
    const shots: TruthShot[] = [];
    let hitter: Side = rnd() < 0.5 ? 'A' : 'B';
    const TOSS = 0.5; // seconds of visible toss before the serve is struck
    let t = clock + TOSS;
    const rallyStart = t;
    let P0: Vec3 | null = null;

    for (let s = 0; s < nShots; s++) {
      const dir = hitter === 'A' ? 1 : -1; // +Y toward B
      let ok = false;
      let guard = 0;
      while (!ok && guard++ < 200) {
        let start: Vec3;
        let V0: Vec3;
        let landing: { x: number; y: number; t: number };
        const local: Piece[] = [];
        const farY = hitter === 'A' ? U(1.37 + 0.45, 2.55) : U(0.19, 1.37 - 0.45);
        const lx = U(0.2, TABLE_W - 0.2);
        if (s === 0) {
          // serve: own-half bounce first, then the opponent's half
          const T1 = U(0.15, 0.22);
          const T2 = U(0.28, 0.4);
          const ownY = hitter === 'A' ? U(0.35, 0.9) : U(TABLE_L - 0.9, TABLE_L - 0.35);
          const ownX = U(0.3, TABLE_W - 0.3);
          const v2: Vec3 = [(lx - ownX) / T2, (farY - ownY) / T2, 0.5 * G * T2];
          const preB: Vec3 = [v2[0] / REST_H, v2[1] / REST_H, -v2[2] / REST_Z];
          const vz0 = preB[2] + G * T1;
          const z0 = -(vz0 * T1 - 0.5 * G * T1 * T1);
          if (z0 < 0.08 || z0 > 0.45) continue;
          start = [ownX - preB[0] * T1, ownY - preB[1] * T1, z0];
          V0 = [preB[0], preB[1], vz0];
          if (Math.sign(V0[1]) !== dir) continue;
          // visible toss: ball released at hand height, rises, then is struck on the way down
          const zr = 0.3;
          const vzr = (start[2] - zr + 0.5 * G * TOSS * TOSS) / TOSS;
          local.push({ t0: t - TOSS, t1: t, P0: [start[0], start[1], zr], V0: [0, 0, vzr] });
          const bounce1: Piece = { t0: t, t1: t + T1, P0: start, V0 };
          const afterB1: Piece = { t0: t + T1, t1: t + T1 + T2, P0: [ownX, ownY, 0], V0: v2 };
          if (!clearsNet(afterB1.P0, afterB1.V0)) continue;
          local.push(bounce1, afterB1);
          landing = { x: lx, y: farY, t: t + T1 + T2 };
          const vAt: Vec3 = bounceVel([
            v2[0],
            v2[1],
            v2[2] - G * T2,
          ]);
          const tail: Piece = { t0: landing.t, t1: landing.t, P0: [lx, farY, 0], V0: vAt };
          local.push(tail);
        } else {
          start = P0!;
          const target: Vec3 = [lx, farY, 0];
          const speed = U(5, 12); // horizontal m/s
          const dh = Math.hypot(target[0] - start[0], target[1] - start[1]);
          const T1 = dh / speed;
          V0 = [
            (target[0] - start[0]) / T1,
            (target[1] - start[1]) / T1,
            -start[2] / T1 + 0.5 * G * T1,
          ];
          if (!clearsNet(start, V0)) continue;
          local.push({ t0: t, t1: t + T1, P0: start, V0 });
          landing = { x: lx, y: farY, t: t + T1 };
          const vB: Vec3 = [V0[0], V0[1], V0[2] - G * T1];
          local.push({ t0: landing.t, t1: landing.t, P0: [lx, farY, 0], V0: bounceVel(vB) });
        }

        // post-landing flight until the opponent's hit line
        const tail = local[local.length - 1];
        const hitY = hitter === 'A' ? TABLE_L + U(0.2, 0.5) : -U(0.2, 0.5);
        const tTail = (hitY - tail.P0[1]) / tail.V0[1];
        if (!(tTail > 0.08)) continue;
        const zHit = tail.P0[2] + tail.V0[2] * tTail - 0.5 * G * tTail * tTail;
        if (zHit < 0.1 || zHit > 0.6) continue;
        // ensure the ball would not hit the ground first
        if (timeToGround(tail.P0, tail.V0) < tTail) continue;
        tail.t1 = tail.t0 + tTail;

        for (const p of local) if (p.t1 > p.t0) pieces.push(p);
        shots.push({
          t,
          hitter,
          speedKmh: Math.hypot(V0[0], V0[1], V0[2]) * 3.6,
          landing: { x: landing.x, y: landing.y, side: other(hitter), t: landing.t },
        });
        P0 = pos(tail, tail.t1);
        t = tail.t1;
        ok = true;
      }
      if (!ok) break;
      hitter = other(hitter);
      // last shot: drop the trailing hit leg so the ball is lost after landing
      if (s === nShots - 1) {
        // remove the final tail so there is no hit after the last landing
        const last = pieces[pieces.length - 1];
        last.t1 = Math.min(last.t1, last.t0 + 0.25);
        t = last.t1;
      }
    }
    if (shots.length) {
      const last = shots[shots.length - 1];
      truth.push({ start: rallyStart, end: last.landing.t, shots });
    }
    clock = t + 3.0;
  }

  const duration = clock;
  const find = (tt: number) => pieces.find((p) => tt >= p.t0 && tt < p.t1);
  const positionAt = (tt: number): Vec3 | undefined => {
    const p = find(tt);
    return p ? pos(p, tt) : undefined;
  };

  const track: TrackPoint[] = [];
  const n = Math.floor(duration * fps);
  for (let k = 0; k < n; k++) {
    const tt = k / fps;
    const P = positionAt(tt);
    if (!P) continue;
    if (rnd() < dropout) continue;
    const pr = camera.project(P);
    if (pr.x < 0 || pr.x > W || pr.y < 0 || pr.y > H) continue;
    track.push({ t: tt, x: pr.x + gauss() * noise, y: pr.y + gauss() * noise, conf: 0.9 });
  }

  const jit = opts.cornerJitterPx ?? 0;
  const corners = TABLE_CORNERS.map((c) => {
    const p = camera.project([c.x, c.y, 0]);
    return { x: p.x + gauss() * jit, y: p.y + gauss() * jit };
  }) as Calibration['corners'];
  const calibration: Calibration = { fromT: 0, corners, fovDeg: fov, imageW: W, imageH: H };
  const players: Player[] = [
    { id: 'p1', name: 'Blue', color: '#8FD0F2', side: 'A' },
    { id: 'p2', name: 'Black', color: '#E8A97E', side: 'B' },
  ];
  return { track, camera, calibration, players, truth, positionAt, duration, fps };
}

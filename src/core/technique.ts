/**
 * Technique analysis: turns body pose (33 MediaPipe landmarks) and the ball track into per-shot measurements
 * (ready stance, contact timing, hand speed) and session-level coaching tips. Pure functions, no DOM.
 */
import type { BallEvent, Calibration, Pt, Rally, Session, Side, TrackPoint } from './types';

export interface P3 { x: number; y: number; z: number; v: number }

/** One analysed video frame for one player. */
export interface PoseSample {
  t: number;
  /** metric landmarks, origin at the hip centre, y pointing down (MediaPipe "world" landmarks) */
  world: P3[];
  /** landmarks in full-image pixels (calibration image space) */
  image: Pt[];
}

export const LM = {
  lShoulder: 11, rShoulder: 12, lElbow: 13, rElbow: 14, lWrist: 15, rWrist: 16,
  lHip: 23, rHip: 24, lKnee: 25, rKnee: 26, lAnkle: 27, rAnkle: 28,
} as const;

export type TimingPhase = 'rising' | 'top' | 'falling';

export interface TimingResult {
  phase: TimingPhase;
  /** seconds between the bounce and the hit */
  sinceBounce: number;
}

export interface StanceResult {
  /** average knee angle, 180 = straight leg */
  kneeDeg: number;
  /** trunk lean from vertical, degrees */
  leanDeg: number;
  /** feet distance divided by shoulder width */
  widthRatio: number;
  score: number;
}

export interface SwingResult {
  /** peak hand speed relative to the hips, m/s (estimated from 3D pose) */
  peakHandSpeed: number;
  /** time of the peak relative to contact, seconds (negative = before contact) */
  peakOffset: number;
  hand: 'left' | 'right';
}

export interface ShotTechnique {
  rallyId: number;
  shotIndex: number;
  t: number;
  side: Side;
  timing?: TimingResult;
  stance?: StanceResult;
  swing?: SwingResult;
  /** small JPEG data URLs with the skeleton drawn on */
  keyframes?: { label: 'Ready' | 'Contact' | 'Follow-through'; t: number; url: string }[];
  notes: string[];
}

export interface TechniqueOptions { stance: boolean; timing: boolean; swing: boolean }

export interface TechniqueReport {
  createdAt: number;
  options: TechniqueOptions;
  shots: ShotTechnique[];
  tips: { side: Side; text: string; count: number; of: number }[];
  /** shots where no player pose could be found */
  poseMissing: number;
}

const sub = (a: P3, b: P3) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const len = (a: { x: number; y: number; z: number }) => Math.hypot(a.x, a.y, a.z);
const mid = (a: P3, b: P3): P3 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2, v: Math.min(a.v, b.v) });
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };

export function angleDeg(a: P3, b: P3, c: P3): number {
  const u = sub(a, b);
  const w = sub(c, b);
  const d = (u.x * w.x + u.y * w.y + u.z * w.z) / (len(u) * len(w) || 1);
  return (Math.acos(Math.max(-1, Math.min(1, d))) * 180) / Math.PI;
}

const MIN_VIS = 0.5;
/** below this hand speed (m/s) there was no real swing to judge */
const MIN_SWING = 3;
const slowingAtContact = (w?: SwingResult) => !!w && w.peakHandSpeed >= MIN_SWING && w.peakOffset < -0.09;

/** Ready-stance measurements from one pose. Returns undefined when the legs or trunk are not visible. */
export function measureStance(w: P3[]): StanceResult | undefined {
  const need = [LM.lShoulder, LM.rShoulder, LM.lHip, LM.rHip];
  if (need.some((i) => !w[i] || w[i].v < MIN_VIS)) return undefined;
  const knees: number[] = [];
  if (w[LM.lKnee].v >= MIN_VIS && w[LM.lAnkle].v >= MIN_VIS) knees.push(angleDeg(w[LM.lHip], w[LM.lKnee], w[LM.lAnkle]));
  if (w[LM.rKnee].v >= MIN_VIS && w[LM.rAnkle].v >= MIN_VIS) knees.push(angleDeg(w[LM.rHip], w[LM.rKnee], w[LM.rAnkle]));
  if (!knees.length) return undefined;
  const kneeDeg = knees.reduce((a, b) => a + b, 0) / knees.length;
  const trunk = sub(mid(w[LM.lShoulder], w[LM.rShoulder]), mid(w[LM.lHip], w[LM.rHip]));
  // y points down, so an upright trunk is (0, -1, 0)
  const leanDeg = (Math.acos(Math.max(-1, Math.min(1, -trunk.y / (len(trunk) || 1)))) * 180) / Math.PI;
  const shoulderW = len(sub(w[LM.lShoulder], w[LM.rShoulder])) || 1;
  const widthRatio = len(sub(w[LM.lAnkle], w[LM.rAnkle])) / shoulderW;
  return { kneeDeg, leanDeg, widthRatio, score: stanceScore(kneeDeg, leanDeg, widthRatio) };
}

/** 100 when inside [lo, hi], falling linearly to 0 at `span` outside it. */
function band(x: number, lo: number, hi: number, span: number) {
  const d = x < lo ? lo - x : x > hi ? x - hi : 0;
  return Math.max(0, 100 * (1 - d / span));
}

/** Rule-of-thumb score: bent knees (100-150 deg), forward lean (10-40 deg), feet wider than shoulders (>=1.2x). */
export function stanceScore(kneeDeg: number, leanDeg: number, widthRatio: number): number {
  const s = 0.45 * band(kneeDeg, 100, 150, 30) + 0.3 * band(leanDeg, 10, 40, 20) + 0.25 * band(widthRatio, 1.2, 2.4, 0.7);
  return Math.round(s);
}

/** Peak hand speed around the contact time. Needs at least 4 samples around the hit. */
export function measureSwing(samples: PoseSample[], tHit: number): SwingResult | undefined {
  const win = samples.filter((s) => s.t >= tHit - 0.35 && s.t <= tHit + 0.2).sort((a, b) => a.t - b.t);
  if (win.length < 4) return undefined;
  let best: SwingResult | undefined;
  for (const [idx, hand] of [[LM.lWrist, 'left'], [LM.rWrist, 'right']] as const) {
    for (let i = 1; i < win.length - 1; i++) {
      const a = win[i - 1], b = win[i + 1];
      const dt = b.t - a.t;
      if (dt <= 0 || dt > 0.2) continue;
      if (a.world[idx].v < MIN_VIS || b.world[idx].v < MIN_VIS) continue;
      const sp = len(sub(b.world[idx], a.world[idx])) / dt;
      if (!best || sp > best.peakHandSpeed) best = { peakHandSpeed: sp, peakOffset: win[i].t - tHit, hand };
    }
  }
  return best;
}

/**
 * Where in the bounce the ball was hit, from the image track between the bounce and the hit.
 * Image y grows downward, so the ball is at the top of its bounce where y is smallest.
 */
export function measureTiming(track: TrackPoint[], events: BallEvent[], tHit: number, side: Side): TimingResult | undefined {
  let bounce: BallEvent | undefined;
  for (const e of events) {
    if (e.t >= tHit) break;
    if (e.type === 'hit') bounce = undefined;
    else if (e.type === 'bounce' && e.side === side) bounce = e;
  }
  if (!bounce || tHit - bounce.t > 1.2 || tHit - bounce.t < 0.04) return undefined;
  const pts = track.filter((p) => p.t >= bounce!.t && p.t <= tHit);
  if (pts.length < 3) return undefined;
  let apex = 0;
  for (let i = 1; i < pts.length; i++) if (pts[i].y < pts[apex].y) apex = i;
  const rise = pts[apex].t - bounce.t;
  const after = tHit - pts[apex].t;
  const sinceBounce = tHit - bounce.t;
  let phase: TimingPhase;
  if (apex >= pts.length - 2 || after < 0.12 * sinceBounce) phase = 'rising';
  else if (after <= 0.6 * Math.max(rise, 0.02)) phase = 'top';
  else phase = 'falling';
  return { phase, sinceBounce };
}

/** The time the hitter should be in the ready position: when the opponent struck the previous shot. */
export function readyTime(rally: Rally, shotIndex: number): number | undefined {
  return shotIndex > 0 ? rally.shots[shotIndex - 1].t : undefined;
}

export function shotNotes(s: ShotTechnique): string[] {
  const n: string[] = [];
  if (s.stance) {
    if (s.stance.kneeDeg > 160) n.push(`Legs almost straight in the ready position (${Math.round(s.stance.kneeDeg)}°). Bend the knees more.`);
    if (s.stance.leanDeg < 8) n.push('Standing upright while waiting. Lean forward from the hips.');
    if (s.stance.widthRatio < 1.05) n.push('Feet close together. A wider base makes the first step faster.');
  }
  if (s.timing?.phase === 'falling') n.push('Hit late, as the ball was dropping. Fine for a loop against backspin; for drives, take it earlier.');
  if (slowingAtContact(s.swing)) n.push('The hand was already slowing down at contact. Accelerate through the ball.');
  return n;
}

/** Group recurring problems per player and keep the most frequent ones. */
export function sessionTips(shots: ShotTechnique[], maxPerSide = 3): TechniqueReport['tips'] {
  const out: TechniqueReport['tips'] = [];
  for (const side of ['A', 'B'] as Side[]) {
    const mine = shots.filter((s) => s.side === side);
    const tips: TechniqueReport['tips'] = [];
    const add = (pool: ShotTechnique[], bad: (s: ShotTechnique) => boolean, text: (bad: ShotTechnique[]) => string) => {
      const hits = pool.filter(bad);
      if (pool.length >= 2 && hits.length >= 2 && hits.length / pool.length >= 0.5) tips.push({ side, text: text(hits), count: hits.length, of: pool.length });
    };
    const st = mine.filter((s) => s.stance);
    add(st, (s) => s.stance!.kneeDeg > 160, (b) => `Legs almost straight in the ready position (median ${Math.round(median(b.map((s) => s.stance!.kneeDeg)))}°). Bend the knees so you can push off faster.`);
    add(st, (s) => s.stance!.leanDeg < 8, () => 'Upright while waiting for the ball. Lean forward from the hips with your weight on the balls of your feet.');
    add(st, (s) => s.stance!.widthRatio < 1.05, () => 'Feet close together in the ready position. Stand wider than your shoulders.');
    const tm = mine.filter((s) => s.timing);
    add(tm, (s) => s.timing!.phase === 'falling', () => 'Contact is often late, with the ball already dropping. For drives and blocks, meet it at the top of the bounce.');
    const sw = mine.filter((s) => s.swing);
    add(sw, (s) => slowingAtContact(s.swing), () => 'The hand reaches top speed before contact and slows into the ball. Start the swing a little later and accelerate through contact.');
    tips.sort((a, b) => b.count / b.of - a.count / a.of);
    out.push(...tips.slice(0, maxPerSide));
  }
  return out;
}

/** Timing-only analysis (needs no video): used for the demo and when the video is not available. */
export function timingOnlyShots(session: Session): ShotTechnique[] {
  const shots: ShotTechnique[] = [];
  for (const r of session.rallies) {
    r.shots.forEach((s, i) => {
      const st: ShotTechnique = { rallyId: r.id, shotIndex: i, t: s.t, side: s.hitter, notes: [] };
      st.timing = measureTiming(session.ballTrack, session.events, s.t, s.hitter);
      st.notes = shotNotes(st);
      shots.push(st);
    });
  }
  return shots;
}

export interface Region { x: number; y: number; w: number; h: number }

/**
 * Where to look for a player: the half of the picture on their side of the net, plus the point their hips are
 * expected to be near (just beyond their end of the table). Coordinates are in calibration image pixels.
 */
export function playerRegion(cal: Calibration, side: Side): { region: Region; anchor: Pt } {
  const c = cal.corners;
  const m = (a: Pt, b: Pt) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const mA = m(c[0], c[1]);
  const mB = m(c[2], c[3]);
  const centre = m(mA, mB);
  const end = side === 'A' ? mA : mB;
  const d = { x: end.x - centre.x, y: end.y - centre.y };
  const anchor = { x: end.x + 0.5 * d.x, y: end.y + 0.5 * d.y };
  const W = cal.imageW, H = cal.imageH;
  let region: Region;
  if (Math.abs(d.x) >= Math.abs(d.y)) {
    // table runs across the picture: split left/right at the net with a small overlap
    const pad = 0.15 * Math.abs(d.x);
    region = d.x > 0 ? { x: Math.max(0, centre.x - pad), y: 0, w: W - Math.max(0, centre.x - pad), h: H } : { x: 0, y: 0, w: Math.min(W, centre.x + pad), h: H };
  } else if (d.y > 0) {
    region = { x: 0, y: 0, w: W, h: H }; // near player fills the picture
  } else {
    region = { x: 0, y: 0, w: W, h: Math.min(H, centre.y + 0.2 * Math.abs(d.y)) }; // far player: upper part
  }
  return { region, anchor };
}

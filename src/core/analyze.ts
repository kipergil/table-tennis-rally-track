import { fitBallistic } from './ballistic';
import { detectEvents } from './events';
import { applyH, buildTableGeometry, calibrationAt, type TableGeometry } from './geometry';
import { buildRallies } from './rally';
import type { BallEvent, Calibration, Player, Rally, TrackPoint } from './types';
import { MAX_VALID_SPEED_KMH } from './constants';

export interface AnalysisResult {
  events: BallEvent[];
  rallies: Rally[];
}

/** Compute per-shot speed from the ball track between the hit and the next bounce. */
export function attachSpeeds(
  rallies: Rally[],
  events: BallEvent[],
  track: TrackPoint[],
  geo: TableGeometry,
): void {
  const bounces = events.filter((e) => e.type === 'bounce');
  for (const rally of rallies) {
    for (const shot of rally.shots) {
      const nextBounce = bounces.find((b) => b.t > shot.t + 0.02);
      if (!nextBounce) continue;
      const dtFrame = 1 / 60;
      const obs = track
        .filter((p) => p.t > shot.t + dtFrame * 0.5 && p.t < nextBounce.t - dtFrame * 0.5)
        .map((p) => ({ t: p.t, x: p.x, y: p.y }));
      const fit = fitBallistic(geo.camera, obs, nextBounce.t);
      if (fit) {
        shot.speedKmh = round1(fit.speedKmh);
        shot.speedMethod = 'ballistic';
        continue;
      }
      // fallback: average speed of the table-plane projection (approximate)
      if (obs.length >= 2 && nextBounce.tableXY) {
        const p0 = applyH(geo.Hi2t, obs[0]);
        const dt = nextBounce.t - obs[0].t;
        if (dt > 0.03) {
          const v = (Math.hypot(nextBounce.tableXY.x - p0.x, nextBounce.tableXY.y - p0.y) / dt) * 3.6;
          if (v > 1 && v < MAX_VALID_SPEED_KMH) {
            shot.speedKmh = round1(v);
            shot.speedMethod = 'planar';
          }
        }
      }
    }
  }
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/** Full pipeline: ball track + calibration -> events, rallies and speeds. */
export function analyzeTrack(
  track: TrackPoint[],
  calibrations: Calibration[],
  players: Player[],
): AnalysisResult {
  if (!calibrations.length || track.length < 8) return { events: [], rallies: [] };
  // MVP: one calibration per analysis window; segments split by calibration keyframes
  const sorted = [...calibrations].sort((a, b) => a.fromT - b.fromT);
  const events: BallEvent[] = [];
  const rallies: Rally[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const from = sorted[i].fromT;
    const to = i + 1 < sorted.length ? sorted[i + 1].fromT : Infinity;
    const part = track.filter((p) => p.t >= from && p.t < to);
    if (part.length < 8) continue;
    const geo = buildTableGeometry(calibrationAt(sorted, from));
    const ev = detectEvents(part, geo.Hi2t, { pxPerM: geo.pxPerM });
    const ra = buildRallies(ev, players);
    attachSpeeds(ra, ev, part, geo);
    events.push(...ev);
    for (const r of ra) rallies.push({ ...r, id: rallies.length + 1 });
  }
  return { events, rallies };
}

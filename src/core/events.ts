import { NET_Y, TABLE_L, TABLE_W } from './constants';
import { applyH, type Mat3 } from './geometry';
import type { BallEvent, Pt, Side, TrackPoint } from './types';

export interface EventOptions {
  /** pixels per metre at the table centre (for velocity thresholds) */
  pxPerM: number;
  /** max time gap (s) that is bridged / still considered the same flight */
  maxGap?: number;
  /** minimum velocity change (m/s, table-plane equivalent) to count as an event */
  minKinkMs?: number;
  /** margin (m) around the table where a bounce is still accepted */
  tableMargin?: number;
}

interface Dense {
  t: number;
  x: number;
  y: number;
}

/** Split a track into continuous segments, bridging short gaps by linear interpolation. */
export function segmentTrack(track: TrackPoint[], maxGap: number): Dense[][] {
  const segs: Dense[][] = [];
  let cur: Dense[] = [];
  for (let i = 0; i < track.length; i++) {
    const p = track[i];
    if (cur.length) {
      const prev = cur[cur.length - 1];
      const gap = p.t - prev.t;
      if (gap > maxGap) {
        segs.push(cur);
        cur = [];
      }
    }
    cur.push({ t: p.t, x: p.x, y: p.y });
  }
  if (cur.length) segs.push(cur);
  return segs.filter((s) => s.length >= 6);
}

/**
 * Detect hit and bounce events from a ball track in image space.
 *
 * Idea: between events the ball follows a smooth arc, so velocity changes slowly.
 * Events are sharp velocity changes ("kinks"). A kink whose table-plane Y velocity changes
 * sign is a racket hit (hitter = side the ball travels away from); any other kink with the
 * ball inside the table footprint is a bounce. Recommended camera placement: elevated, from
 * the side, so that vertical ball motion does not alias into table-length motion.
 */
export function detectEvents(track: TrackPoint[], Hi2t: Mat3, opts: EventOptions): BallEvent[] {
  const maxGap = opts.maxGap ?? 0.12;
  const minKink = opts.minKinkMs ?? 1.5;
  const margin = opts.tableMargin ?? 0.2;
  const events: BallEvent[] = [];
  const K = 2; // samples either side for velocity estimates

  for (const seg of segmentTrack(track, maxGap)) {
    const plane: Pt[] = seg.map((p) => applyH(Hi2t, p));
    const cand: { i: number; mag: number }[] = [];
    for (let i = K; i < seg.length - K; i++) {
      const vb = velocity(seg, i - K, i);
      const va = velocity(seg, i, i + K);
      // velocity change in image px/s -> m/s using px/m at table centre
      const dvx = (va.x - vb.x) / opts.pxPerM;
      const dvy = (va.y - vb.y) / opts.pxPerM;
      const mag = Math.hypot(dvx, dvy);
      cand.push({ i, mag });
    }
    // local maxima above threshold
    const picked: { i: number; mag: number }[] = [];
    for (let c = 0; c < cand.length; c++) {
      const m = cand[c];
      if (m.mag < minKink) continue;
      let isMax = true;
      for (let o = Math.max(0, c - 3); o <= Math.min(cand.length - 1, c + 3); o++)
        if (cand[o].mag > m.mag || (cand[o].mag === m.mag && o < c)) isMax = false;
      if (isMax) picked.push(m);
    }
    for (const { i } of picked) {
      const pb = velocity(plane, i - K, i, seg);
      const pa = velocity(plane, i, i + K, seg);
      const sb = Math.sign(pb.y);
      const sa = Math.sign(pa.y);
      const t = seg[i].t;
      const pos = plane[i];
      if (sb !== sa && Math.abs(pb.y) > 0.6 && Math.abs(pa.y) > 0.6) {
        events.push({ t, type: 'hit', hitter: pa.y > 0 ? 'A' : 'B' });
      } else if (
        pos.x > -margin &&
        pos.x < TABLE_W + margin &&
        pos.y > -margin &&
        pos.y < TABLE_L + margin
      ) {
        const side: Side = pos.y < NET_Y ? 'A' : 'B';
        events.push({ t, type: 'bounce', side, tableXY: pos });
      }
    }
  }
  events.sort((a, b) => a.t - b.t);
  return dedupe(events);
}

function velocity(
  pts: { t: number; x: number; y: number }[],
  i0: number,
  i1: number,
  timeSrc?: { t: number }[],
): Pt {
  const ts = timeSrc ?? pts;
  const dt = ts[i1].t - ts[i0].t || 1e-6;
  return { x: (pts[i1].x - pts[i0].x) / dt, y: (pts[i1].y - pts[i0].y) / dt };
}

/** Merge events of any type that are closer than 80 ms (keep the first). */
function dedupe(events: BallEvent[]): BallEvent[] {
  const out: BallEvent[] = [];
  for (const e of events) {
    const prev = out[out.length - 1];
    if (prev && e.t - prev.t < 0.08) continue;
    out.push(e);
  }
  return out;
}

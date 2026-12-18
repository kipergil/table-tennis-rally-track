import { fitBallistic, vzAfter, type Obs } from './ballistic';
import { NET_Y, TABLE_L, TABLE_W } from './constants';
import { applyH, type TableGeometry } from './geometry';
import type { BallEvent, Pt, Side, TrackPoint } from './types';

export interface EventOptions {
  /** max time gap (s) that still counts as one continuous flight */
  maxGap?: number;
  /** minimum velocity change (m/s, table-plane equivalent) to count as an event candidate */
  minKinkMs?: number;
  /** margin (m) around the table where a bounce is still accepted */
  tableMargin?: number;
  /** max RMS reprojection error (px) for the "ball is on the table" hypothesis */
  bounceRmsPx?: number;
  /** diagnostics hook */
  debug?: (info: Record<string, unknown>) => void;
}

const MIN_ARC = 5;
/** minimum change of horizontal velocity (m/s) between two arcs to call the kink a racket hit */
const MIN_HIT_DV = 2.0;
const MIN_HIT_DV_STRONG = 4.5;
/** kink magnitude (m/s, table-plane equivalent) above which an unexplained kink is a hit */
const MIN_STRONG_KINK = 3.5;

interface Dense {
  t: number;
  x: number;
  y: number;
}

/** Split a track into continuous segments (gaps longer than maxGap split the flight). */
export function segmentTrack(track: TrackPoint[], maxGap: number): Dense[][] {
  const segs: Dense[][] = [];
  let cur: Dense[] = [];
  for (const p of track) {
    if (cur.length && p.t - cur[cur.length - 1].t > maxGap) {
      segs.push(cur);
      cur = [];
    }
    cur.push({ t: p.t, x: p.x, y: p.y });
  }
  if (cur.length) segs.push(cur);
  return segs.filter((s) => s.length >= 6);
}

/**
 * Detect hit and bounce events from a ball track in image space.
 *
 * 1. Candidates: sharp velocity changes ("kinks") - between events the ball follows a smooth arc.
 * 2. Classification: the arcs on both sides of a kink are fitted as 3D ballistic trajectories.
 *    If both arcs can be explained with the ball at table height (Z = 0) at the kink time, and the
 *    vertical velocity flips from down to up, it is a bounce; otherwise a racket hit. The hitter is
 *    the side the ball travels away from (sign of the fitted Y velocity after the kink).
 * 3. Fallback for windows too short to fit: table-plane velocity heuristics.
 */
export function detectEvents(
  track: TrackPoint[],
  geo: TableGeometry,
  opts: EventOptions = {},
): BallEvent[] {
  const maxGap = opts.maxGap ?? 0.12;
  const minKink = opts.minKinkMs ?? 1.5;
  const margin = opts.tableMargin ?? 0.2;
  const bounceRms = opts.bounceRmsPx ?? 3;
  const events: BallEvent[] = [];
  const K = 2;

  for (const seg of segmentTrack(track, maxGap)) {
    const plane: Pt[] = seg.map((p) => applyH(geo.Hi2t, p));
    const cand: { i: number; mag: number }[] = [];
    for (let i = K; i < seg.length - K; i++) {
      const vb = velocity(seg, i - K, i, seg);
      const va = velocity(seg, i, i + K, seg);
      const mag = Math.hypot(va.x - vb.x, va.y - vb.y) / geo.pxPerM;
      cand.push({ i, mag });
    }
    const picked: { i: number; mag: number }[] = [];
    for (let c = 0; c < cand.length; c++) {
      const m = cand[c];
      if (m.mag < minKink) continue;
      let isMax = true;
      for (let o = Math.max(0, c - 3); o <= Math.min(cand.length - 1, c + 3); o++)
        if (cand[o].mag > m.mag || (cand[o].mag === m.mag && o < c)) isMax = false;
      if (isMax) picked.push(m);
    }

    for (let n = 0; n < picked.length; n++) {
      const i = picked[n].i;
      const t = seg[i].t;
      const prevI = n > 0 ? picked[n - 1].i : 0;
      const nextI = n + 1 < picked.length ? picked[n + 1].i : seg.length - 1;
      // samples within +-1 of the kink may straddle the event, so arcs are fitted without them
      const iStart = Math.max(n > 0 ? prevI + 2 : 0, i - 12);
      const iEnd = Math.min(n + 1 < picked.length ? nextI - 2 : seg.length - 1, i + 12);
      const pre: Obs[] = i - 2 >= iStart ? seg.slice(iStart, i - 1) : [];
      const post: Obs[] = iEnd >= i + 2 ? seg.slice(i + 2, iEnd + 1) : [];
      const pos = plane[i];

      let kind: 'hit' | 'bounce' | null = null;
      let hitter: Side | undefined;

      // table-plane heuristics (robust for rally hits, which reverse the Y direction)
      const pb = velocity(plane, Math.max(0, i - K), i, seg);
      const pa = velocity(plane, i, Math.min(seg.length - 1, i + K), seg);
      const flipped = Math.sign(pb.y) !== Math.sign(pa.y) && Math.abs(pb.y) > 0.6 && Math.abs(pa.y) > 0.6;
      const struck = Math.abs(pb.y) <= 0.6 && Math.abs(pa.y) > 1.5;
      const heuristicHit = flipped || struck;

      const cam = geo.camera;
      const havePre = pre.length >= MIN_ARC;
      const havePost = post.length >= MIN_ARC;
      const preC = havePre ? fitBallistic(cam, pre, t, { acceptAny: true }) : null;
      const postC = havePost ? fitBallistic(cam, post, t, { acceptAny: true }) : null;
      const preOn = !!preC && preC.rmsPx < bounceRms && vzAfter(preC, t - pre[0].t) < 0;
      const postOn = !!postC && postC.rmsPx < bounceRms && vzAfter(postC, t - post[0].t) > 0;
      opts.debug?.({ t, nPre: pre.length, nPost: post.length, preOn, postOn, heuristicHit });

      if (havePre && havePost) {
        // horizontal velocity barely changes at a table bounce but changes a lot at a racket hit
        const preF = fitBallistic(cam, pre, null, { acceptAny: true });
        const postF = fitBallistic(cam, post, null, { acceptAny: true });
        const dh =
          preF && postF ? Math.hypot(postF.v0[0] - preF.v0[0], postF.v0[1] - preF.v0[1]) : NaN;
        opts.debug?.({ t, dh });
        if (preF && postF && (dh > MIN_HIT_DV_STRONG || (dh > MIN_HIT_DV && heuristicHit))) {
          kind = 'hit';
          hitter = postF.v0[1] > 0 ? 'A' : 'B';
        } else if (preOn && postOn) kind = 'bounce';
        else if (heuristicHit) kind = 'hit';
      } else if (havePre || havePost) {
        if (heuristicHit) kind = 'hit';
        else if ((havePre && preOn) || (havePost && postOn)) kind = 'bounce';
        else if (picked[n].mag >= MIN_STRONG_KINK) {
          // a strong kink that is not explained by a table bounce is a racket hit
          kind = 'hit';
          hitter = pa.y > 0 ? 'A' : 'B';
          const postF = havePost ? fitBallistic(cam, post, null, { acceptAny: true }) : null;
          if (postF) hitter = postF.v0[1] > 0 ? 'A' : 'B';
        }
      } else if (heuristicHit) kind = 'hit';

      if (kind === 'hit') {
        if (!hitter) {
          const pa = velocity(plane, i, Math.min(seg.length - 1, i + K), seg);
          hitter = pa.y > 0 ? 'A' : 'B';
        }
        // well behind an end line, the player at that end is the hitter, whatever the (noisy)
        // fitted direction says
        if (pos.y < -0.15) hitter = 'A';
        else if (pos.y > TABLE_L + 0.15) hitter = 'B';
        events.push({ t, type: 'hit', hitter });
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
  pts: { x: number; y: number }[],
  i0: number,
  i1: number,
  timeSrc: { t: number }[],
): Pt {
  const dt = timeSrc[i1].t - timeSrc[i0].t || 1e-6;
  return { x: (pts[i1].x - pts[i0].x) / dt, y: (pts[i1].y - pts[i0].y) / dt };
}

/** Merge events that are closer than 80 ms (keep the first). */
function dedupe(events: BallEvent[]): BallEvent[] {
  const out: BallEvent[] = [];
  for (const e of events) {
    const prev = out[out.length - 1];
    if (prev && e.t - prev.t < 0.08) continue;
    out.push(e);
  }
  return out;
}

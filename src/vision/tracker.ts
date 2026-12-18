import type { Candidate } from './classical';

export interface TrackedPoint {
  t: number;
  x: number;
  y: number;
  conf: number;
}

export interface TrackerOptions {
  /** gate radius floor in pixels (analysis resolution) */
  minGate?: number;
  /** max plausible speed in px/s (analysis resolution), used to confirm new tracks */
  maxSpeedPxS?: number;
  maxMisses?: number;
  /**
   * A ball in play is never slow for long. Tracks slower than this (px/s, analysis resolution)
   * for `slowFrames` frames are dropped: they are heads, hands or shirts, not the ball.
   */
  minSpeedPxS?: number;
  slowFrames?: number;
}

/**
 * Gated alpha-beta tracker for a single small fast object. A track is started by two
 * consistent detections in consecutive frames and survives short gaps.
 * (Simple by design; a Kalman/RTS smoother would be the next step.)
 */
export class BallTracker {
  private active = false;
  private last: TrackedPoint | null = null;
  private vx = 0;
  private vy = 0;
  private misses = 0;
  private pending: TrackedPoint | null = null;
  private readonly minGate: number;
  private readonly maxSpeed: number;
  private readonly maxMisses: number;
  private readonly minSpeed: number;
  private readonly slowFrames: number;
  private slow = 0;

  constructor(opts: TrackerOptions = {}) {
    this.minGate = opts.minGate ?? 28;
    this.maxSpeed = opts.maxSpeedPxS ?? 6000;
    this.maxMisses = opts.maxMisses ?? 10;
    this.minSpeed = opts.minSpeedPxS ?? 0;
    this.slowFrames = opts.slowFrames ?? 5;
  }

  reset() {
    this.active = false;
    this.last = null;
    this.pending = null;
    this.misses = 0;
    this.vx = this.vy = 0;
  }

  /** Feed one frame's candidates; returns the track points emitted for this frame. */
  update(t: number, candidates: Candidate[]): TrackedPoint[] {
    if (this.active && this.last) {
      const dt = Math.max(t - this.last.t, 1e-3);
      const px = this.last.x + this.vx * dt;
      const py = this.last.y + this.vy * dt;
      const reach = Math.hypot(this.vx, this.vy) * dt;
      // prediction gate (smooth flight) and a wider gate around the last position (racket hits
      // reverse the ball, so the prediction is wrong exactly when it matters)
      const gatePred = Math.max(this.minGate, 0.6 * reach + 14);
      const gateLast = Math.max(this.minGate, 1.5 * reach + 14);
      let best: Candidate | null = null;
      let bestCost = Infinity;
      for (const c of candidates) {
        const dPred = Math.hypot(c.x - px, c.y - py);
        const dLast = Math.hypot(c.x - this.last.x, c.y - this.last.y);
        if (dPred > gatePred && dLast > gateLast) continue;
        const cost = Math.min(dPred / gatePred, dLast / gateLast) + (1 - c.score) * 0.5;
        if (cost < bestCost) {
          bestCost = cost;
          best = c;
        }
      }
      if (best) {
        const nvx = (best.x - this.last.x) / dt;
        const nvy = (best.y - this.last.y) / dt;
        const reversed = nvx * this.vx + nvy * this.vy < 0;
        this.vx = reversed ? nvx : 0.4 * this.vx + 0.6 * nvx;
        this.vy = reversed ? nvy : 0.4 * this.vy + 0.6 * nvy;
        const pt = { t, x: best.x, y: best.y, conf: best.score };
        this.last = pt;
        this.misses = 0;
        if (Math.hypot(this.vx, this.vy) < this.minSpeed) {
          if (++this.slow >= this.slowFrames) {
            this.active = false;
            this.pending = null;
            this.slow = 0;
            return [];
          }
        } else this.slow = 0;
        return [pt];
      }
      this.misses++;
      if (this.misses > this.maxMisses) {
        this.active = false;
        this.pending = null;
      }
      return [];
    }

    // not tracking: confirm a pending detection with one in the next frame
    if (this.pending) {
      const dt = Math.max(t - this.pending.t, 1e-3);
      let best: Candidate | null = null;
      let bestD = Infinity;
      for (const c of candidates) {
        const d = Math.hypot(c.x - this.pending.x, c.y - this.pending.y);
        if (d / dt <= this.maxSpeed && d / dt >= this.minSpeed && d >= 1 && d < bestD) {
          bestD = d;
          best = c;
        }
      }
      if (best) {
        const first = this.pending;
        const second = { t, x: best.x, y: best.y, conf: best.score };
        this.vx = (second.x - first.x) / dt;
        this.vy = (second.y - first.y) / dt;
        this.last = second;
        this.active = true;
        this.misses = 0;
        this.slow = 0;
        this.pending = null;
        return [first, second];
      }
    }
    const top = [...candidates].sort((a, b) => b.score - a.score)[0];
    this.pending = top ? { t, x: top.x, y: top.y, conf: top.score } : null;
    return [];
  }
}

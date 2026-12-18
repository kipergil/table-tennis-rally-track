import type { Calibration, TrackPoint } from '../core/types';
import type { Roi } from './classical';
import { BallTracker } from './tracker';
import type { WorkerIn, WorkerOut } from './detector.worker';

/** Region of interest (in analysis pixels) where the ball can be: table + generous headroom. */
export function roiFromCalibration(cal: Calibration, scale: number): Roi {
  const xs = cal.corners.map((c) => c.x);
  const ys = cal.corners.map((c) => c.y);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  const w = x1 - x0;
  const h = y1 - y0;
  return {
    x0: (x0 - 0.18 * w) * scale,
    x1: (x1 + 0.18 * w) * scale,
    y0: (y0 - 0.9 * h - 60) * scale,
    y1: (y1 + 0.25 * h + 20) * scale,
  };
}

export interface FrameAnalyzerOptions {
  analysisWidth?: number;
  /** drop frames while the worker is busy (live) instead of waiting (upload) */
  dropWhenBusy?: boolean;
}

/**
 * Owns the detector worker + tracker. Feed it video frames with timestamps; read `track`.
 * All coordinates in `track` are in the calibration image space (native video pixels).
 */
export class FrameAnalyzer {
  readonly track: TrackPoint[] = [];
  readonly aw: number;
  readonly ah: number;
  private readonly worker: Worker;
  private readonly tracker: BallTracker;
  private readonly roi: Roi;
  private readonly toNative: number;
  private seq = 0;
  private pending = 0;
  private waiters: (() => void)[] = [];
  framesSent = 0;
  framesDropped = 0;
  lastInferMs = 0;
  /** timestamp of the most recent result */
  lastT = 0;

  constructor(
    readonly cal: Calibration,
    opts: FrameAnalyzerOptions = {},
  ) {
    const targetW = Math.min(opts.analysisWidth ?? 960, cal.imageW);
    this.aw = Math.round(targetW);
    this.ah = Math.round((targetW * cal.imageH) / cal.imageW);
    this.toNative = cal.imageW / this.aw;
    // a ball in play moves faster than ~350 px/s at 960 px wide; heads and hands mostly don't
    this.tracker = new BallTracker({ minSpeedPxS: (350 * this.aw) / 960 });
    this.roi = roiFromCalibration(cal, 1 / this.toNative);
    this.worker = new Worker(new URL('./detector.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (ev: MessageEvent<WorkerOut>) => this.onResult(ev.data);
    const init: WorkerIn = { type: 'init', w: this.aw, h: this.ah };
    this.worker.postMessage(init);
    this.dropWhenBusy = opts.dropWhenBusy ?? false;
  }

  private dropWhenBusy: boolean;

  get backlog() {
    return this.pending;
  }

  private onResult(m: WorkerOut) {
    this.pending--;
    this.lastInferMs = m.ms;
    this.lastT = m.t;
    const pts = this.tracker.update(m.t, m.candidates);
    for (const p of pts)
      this.track.push({ t: p.t, x: p.x * this.toNative, y: p.y * this.toNative, conf: p.conf });
    const ws = this.waiters;
    this.waiters = [];
    ws.forEach((w) => w());
  }

  /** Resolves when the worker backlog is at most `n`. */
  waitBacklog(n: number): Promise<void> {
    if (this.pending <= n) return Promise.resolve();
    return new Promise((res) => this.waiters.push(() => (this.pending <= n ? res() : this.waitBacklog(n).then(res))));
  }

  /** Send a frame. Returns false when it was dropped (live mode, worker busy). */
  async push(source: ImageBitmapSource, t: number): Promise<boolean> {
    if (this.dropWhenBusy && this.pending >= 2) {
      this.framesDropped++;
      return false;
    }
    const bitmap = await createImageBitmap(source, {
      resizeWidth: this.aw,
      resizeHeight: this.ah,
      resizeQuality: 'low',
    });
    this.pending++;
    this.framesSent++;
    const msg: WorkerIn = { type: 'frame', seq: this.seq++, t, bitmap, roi: this.roi };
    this.worker.postMessage(msg, [bitmap]);
    return true;
  }

  async flush() {
    await this.waitBacklog(0);
  }

  dispose() {
    this.worker.terminate();
  }
}

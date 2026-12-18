/// <reference lib="webworker" />
import { ClassicalBallDetector, type Candidate, type Roi } from './classical';

export type WorkerIn =
  | { type: 'init'; w: number; h: number }
  | { type: 'frame'; seq: number; t: number; bitmap: ImageBitmap; roi: Roi };
export type WorkerOut = { type: 'result'; seq: number; t: number; candidates: Candidate[]; ms: number };

let det: ClassicalBallDetector | null = null;
let canvas: OffscreenCanvas | null = null;
let ctx: OffscreenCanvasRenderingContext2D | null = null;

self.onmessage = (ev: MessageEvent<WorkerIn>) => {
  const m = ev.data;
  if (m.type === 'init') {
    det = new ClassicalBallDetector(m.w, m.h);
    canvas = new OffscreenCanvas(m.w, m.h);
    ctx = canvas.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;
    return;
  }
  if (!det || !ctx || !canvas) return;
  const t0 = performance.now();
  ctx.drawImage(m.bitmap, 0, 0, canvas.width, canvas.height);
  m.bitmap.close();
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const candidates = det.detect(img.data, m.roi);
  const out: WorkerOut = { type: 'result', seq: m.seq, t: m.t, candidates, ms: performance.now() - t0 };
  (self as DedicatedWorkerGlobalScope).postMessage(out);
};

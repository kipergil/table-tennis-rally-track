import type { Calibration, TrackPoint } from '../core/types';
import { FrameAnalyzer } from './frameAnalyzer';
import { analyzeWithWebCodecs, UnsupportedForWebCodecs, webCodecsAvailable } from './webcodecs';

export interface VideoProbe {
  duration: number;
  width: number;
  height: number;
}

export function loadVideo(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.crossOrigin = 'anonymous';
    v.onloadedmetadata = () => resolve(v);
    v.onerror = () =>
      reject(
        new Error(
          'This video could not be decoded by your browser. If it is HEVC/H.265, re-export it as H.264 (MP4) or VP9 (WebM) and try again.',
        ),
      );
    v.src = url;
  });
}

export async function probeVideo(url: string): Promise<VideoProbe> {
  const v = await loadVideo(url);
  const out = { duration: v.duration, width: v.videoWidth, height: v.videoHeight };
  v.removeAttribute('src');
  v.load();
  return out;
}

export function seekTo(v: HTMLVideoElement, t: number, timeoutMs = 4000): Promise<void> {
  return new Promise((resolve) => {
    if (Math.abs(v.currentTime - t) < 1e-3 && v.readyState >= 2) return resolve();
    const done = () => {
      clearTimeout(timer);
      v.removeEventListener('seeked', done);
      resolve();
    };
    // Some browsers never fire `seeked` when the target equals the current time or the media is not loaded yet.
    const timer = setTimeout(done, timeoutMs);
    v.addEventListener('seeked', done);
    v.currentTime = t;
  });
}

/** Resolve once the element has decoded data for the current position (readyState >= 2). */
function whenHasData(v: HTMLVideoElement, timeoutMs = 4000): Promise<void> {
  return new Promise((resolve) => {
    if (v.readyState >= 2) return resolve();
    const done = () => {
      clearTimeout(timer);
      v.removeEventListener('loadeddata', done);
      v.removeEventListener('canplay', done);
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    v.addEventListener('loadeddata', done);
    v.addEventListener('canplay', done);
    // Mobile browsers ignore preload on detached elements; a muted play/pause nudges them to decode a frame.
    void v.play().then(() => v.pause()).catch(() => undefined);
  });
}

/** True when a canvas is (almost) entirely black, i.e. no real picture was decoded. */
export function isBlackCanvas(c: HTMLCanvasElement): boolean {
  const w = 48;
  const h = Math.max(1, Math.round((48 * c.height) / c.width));
  const t = document.createElement('canvas');
  t.width = w;
  t.height = h;
  const ctx = t.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(c, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  let max = 0;
  for (let i = 0; i < d.length; i += 4) max = Math.max(max, d[i], d[i + 1], d[i + 2]);
  return max < 12;
}

/**
 * Grab a picture at time `t`. Waits for decoded data and a presented frame, and if the result is black (typical for
 * the very first frame of phone recordings, or a seek that landed before the first frame) retries a little later.
 */
export async function grabFrame(v: HTMLVideoElement, t: number, maxWidth = 1280): Promise<HTMLCanvasElement> {
  await whenHasData(v);
  const dur = isFinite(v.duration) ? v.duration : 0;
  const cw = Math.min(v.videoWidth, maxWidth);
  const ch = Math.round((cw * v.videoHeight) / v.videoWidth);
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d')!;
  const clamp = (x: number) => Math.min(Math.max(x, 0), Math.max(dur - 0.05, 0));
  const candidates = [t, t + 0.1, t + 0.3, t + 0.7, t + 1.5, dur * 0.25, dur * 0.5].map(clamp);
  for (const at of candidates) {
    // nudge off the exact start: seeking to 0 on an already-at-0 element does nothing and shows no frame
    await seekTo(v, at === 0 ? 0.04 : at);
    await new Promise<void>((res) => {
      const rvfc = (v as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }).requestVideoFrameCallback;
      const timer = setTimeout(res, 300);
      if (rvfc) rvfc.call(v, () => { clearTimeout(timer); res(); });
      else requestAnimationFrame(() => { clearTimeout(timer); res(); });
    });
    ctx.drawImage(v, 0, 0, cw, ch);
    if (!isBlackCanvas(c)) return c;
  }
  return c; // genuinely black clip: return it, the UI explains
}

export interface AnalyzeProgress {
  t: number;
  duration: number;
  framesPerSec: number;
  etaSec: number;
  skippedFrames: number;
}

export interface AnalyzeOptions {
  url: string;
  calibration: Calibration;
  startAt?: number;
  endAt?: number;
  /** points already tracked (when resuming) */
  seedTrack?: TrackPoint[];
  analysisWidth?: number;
  playbackRate?: number;
  /** 'exact' steps frame by frame (no skipped frames); 'fast' plays the video and may drop frames */
  mode?: 'auto' | 'exact' | 'fast';
  /** the file itself, enables the WebCodecs path (MP4/MOV) in 'auto' mode */
  blob?: Blob;
  signal?: AbortSignal;
  onProgress?: (p: AnalyzeProgress) => void;
  /** called about once per second with the track so far */
  onPartial?: (track: TrackPoint[], processedUntil: number) => void;
}

export interface AnalyzeResult {
  track: TrackPoint[];
  processedUntil: number;
  completed: boolean;
  skippedFrames: number;
  frames: number;
}

/**
 * Analyse a video file: decode through a hidden <video> (requestVideoFrameCallback), send
 * downscaled frames to the detector worker, and apply back-pressure (pause playback while the
 * worker is behind) so no frame is skipped by our own processing. Browser decode drops at high
 * playback rates are counted in `skippedFrames`.
 * Note: WebCodecs-based decoding would be faster and frame-exact; this is the portable path.
 */
export async function analyzeVideo(opts: AnalyzeOptions): Promise<AnalyzeResult> {
  const mode = opts.mode ?? 'auto';
  if (mode === 'auto' && opts.blob && webCodecsAvailable()) {
    try {
      return await analyzeWithWebCodecs(opts, opts.blob);
    } catch (e) {
      if (!(e instanceof UnsupportedForWebCodecs)) throw e;
      console.info(`[analysis] WebCodecs path unavailable (${e.message}); falling back to playback`);
    }
  }
  return mode === 'exact' ? analyzeExact(opts) : analyzeFast(opts);
}

/** Estimate the frame interval by playing ~15 frames at 1x. */
async function estimateFrameInterval(video: HTMLVideoElement, from: number): Promise<number> {
  await seekTo(video, from);
  video.playbackRate = 1;
  const dts: number[] = [];
  let last = -1;
  await new Promise<void>((resolve) => {
    const cb = (_n: number, meta: VideoFrameCallbackMetadata) => {
      if (last >= 0 && meta.mediaTime > last) dts.push(meta.mediaTime - last);
      last = meta.mediaTime;
      if (dts.length >= 15 || video.ended) return resolve();
      video.requestVideoFrameCallback(cb);
    };
    video.requestVideoFrameCallback(cb);
    void video.play().catch(() => resolve());
    setTimeout(resolve, 3000);
  });
  video.pause();
  dts.sort((a, b) => a - b);
  const dt = dts.length ? dts[dts.length >> 1] : 1 / 30;
  return Math.min(Math.max(dt, 1 / 480), 1 / 10);
}

/** Nominal frame rates videos usually have; the estimate is snapped to the closest one. */
const NOMINAL_FPS = [23.976, 24, 25, 29.97, 30, 47.952, 48, 50, 59.94, 60, 90, 100, 119.88, 120, 144, 239.76, 240];

function snapFps(dt: number): number {
  const fps = 1 / dt;
  let best = fps;
  let err = Infinity;
  for (const n of NOMINAL_FPS) {
    const e = Math.abs(n - fps) / n;
    if (e < err) {
      err = e;
      best = n;
    }
  }
  return err < 0.04 ? best : fps;
}

/** Seek to `target`; resolves once the browser has the frame ready to draw. */
function stepTo(video: HTMLVideoElement, target: number): Promise<void> {
  return new Promise((resolve) => {
    video.onseeked = () => {
      video.onseeked = null;
      resolve();
    };
    video.currentTime = target;
  });
}

/**
 * Exact mode: step through the video frame by frame with seeks. Slower than real time on some
 * devices but never skips a frame, so ball tracking is as complete as the footage allows.
 */
async function analyzeExact(opts: AnalyzeOptions): Promise<AnalyzeResult> {
  const video = await loadVideo(opts.url);
  const duration = video.duration;
  const endAt = Math.min(opts.endAt ?? duration, duration);
  const startAt = opts.startAt ?? 0;
  const analyzer = new FrameAnalyzer(opts.calibration, { analysisWidth: opts.analysisWidth ?? 960, dropWhenBusy: false });
  if (opts.seedTrack) analyzer.track.push(...opts.seedTrack);
  const fps = snapFps(await estimateFrameInterval(video, startAt));
  const dt = 1 / fps;
  const wallStart = performance.now();
  let frames = 0;
  let processedUntil = startAt;
  let lastPartial = 0;
  for (let k = 0; ; k++) {
    const t = startAt + k * dt; // nominal presentation time of frame k
    if (t >= endAt || opts.signal?.aborted) break;
    await stepTo(video, t + dt * 0.5); // aim mid-frame so rounding never lands on a neighbour
    processedUntil = t;
    frames++;
    await analyzer.push(video, t);
    await analyzer.waitBacklog(2);
    const now = performance.now();
    if (now - lastPartial > 1000) {
      lastPartial = now;
      const elapsed = (now - wallStart) / 1000;
      const rate = (t - startAt) / Math.max(elapsed, 1e-3);
      opts.onProgress?.({ t, duration: endAt, framesPerSec: frames / Math.max(elapsed, 1e-3), etaSec: rate > 0 ? (endAt - t) / rate : 0, skippedFrames: 0 });
      opts.onPartial?.([...analyzer.track], t);
    }
  }
  await analyzer.flush();
  const track = [...analyzer.track];
  const completed = !opts.signal?.aborted;
  analyzer.dispose();
  video.removeAttribute('src');
  video.load();
  opts.onProgress?.({ t: processedUntil, duration: endAt, framesPerSec: 0, etaSec: 0, skippedFrames: 0 });
  opts.onPartial?.(track, processedUntil);
  console.info(`[analysis] mode=exact frames=${frames} fps=${fps.toFixed(3)} points=${track.length}`);
  return { track, processedUntil: completed ? endAt : processedUntil, completed, skippedFrames: 0, frames };
}

/** Fast mode: real-time playback with back-pressure. Browsers may drop frames at rates above 1x. */
async function analyzeFast(opts: AnalyzeOptions): Promise<AnalyzeResult> {
  const video = await loadVideo(opts.url);
  const duration = video.duration;
  const endAt = Math.min(opts.endAt ?? duration, duration);
  const analyzer = new FrameAnalyzer(opts.calibration, {
    analysisWidth: opts.analysisWidth ?? 960,
    dropWhenBusy: false,
  });
  if (opts.seedTrack) analyzer.track.push(...opts.seedTrack);
  const startAt = opts.startAt ?? 0;
  await seekTo(video, startAt);
  video.playbackRate = opts.playbackRate ?? 1;

  const wallStart = performance.now();
  let frames = 0;
  let skipped = 0;
  let lastMedia = -1;
  const dts: number[] = [];
  let lastPartial = 0;
  let processedUntil = startAt;
  let done = false;

  const finish = new Promise<void>((resolve) => {
    const stop = () => {
      if (done) return;
      done = true;
      resolve();
    };
    video.onended = stop;
    opts.signal?.addEventListener('abort', stop);

    const onFrame = async (_now: number, meta: VideoFrameCallbackMetadata) => {
      if (done) return;
      const t = meta.mediaTime;
      if (t >= endAt) return stop();
      if (lastMedia >= 0) {
        const dt = t - lastMedia;
        if (dt > 0) {
          dts.push(dt);
          if (dts.length > 50) dts.shift();
          const med = [...dts].sort((a, b) => a - b)[dts.length >> 1];
          if (dts.length > 10 && dt > 1.6 * med) skipped += Math.round(dt / med) - 1;
        }
      }
      lastMedia = t;
      processedUntil = t;
      frames++;
      await analyzer.push(video, t);
      // back-pressure: keep at most 2 frames in flight, pause decode while behind
      if (analyzer.backlog > 2) {
        video.pause();
        await analyzer.waitBacklog(1);
        if (!done) void video.play();
      }
      const now = performance.now();
      if (now - lastPartial > 1000) {
        lastPartial = now;
        const elapsed = (now - wallStart) / 1000;
        const fps = frames / Math.max(elapsed, 1e-3);
        const rate = (t - startAt) / Math.max(elapsed, 1e-3);
        opts.onProgress?.({
          t,
          duration: endAt,
          framesPerSec: fps,
          etaSec: rate > 0 ? (endAt - t) / rate : 0,
          skippedFrames: skipped,
        });
        opts.onPartial?.([...analyzer.track], t);
      }
      if (!done) video.requestVideoFrameCallback(onFrame);
    };
    video.requestVideoFrameCallback(onFrame);
    void video.play().catch(() => stop());
  });

  await finish;
  video.pause();
  await analyzer.flush();
  const track = [...analyzer.track];
  const completed = !opts.signal?.aborted;
  analyzer.dispose();
  video.removeAttribute('src');
  video.load();
  opts.onProgress?.({ t: processedUntil, duration: endAt, framesPerSec: 0, etaSec: 0, skippedFrames: skipped });
  opts.onPartial?.(track, processedUntil);
  console.info(`[analysis] mode=fast frames=${frames} skipped=${skipped} points=${track.length} rate=${opts.playbackRate ?? 1}`);
  return { track, processedUntil: completed ? endAt : processedUntil, completed, skippedFrames: skipped, frames };
}

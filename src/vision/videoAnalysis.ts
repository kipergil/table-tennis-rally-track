import type { Calibration, TrackPoint } from '../core/types';
import { FrameAnalyzer } from './frameAnalyzer';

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

export function seekTo(v: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    if (Math.abs(v.currentTime - t) < 1e-3 && v.readyState >= 2) return resolve();
    v.onseeked = () => resolve();
    v.currentTime = t;
  });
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
  video.playbackRate = opts.playbackRate ?? 2;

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
  return { track, processedUntil: completed ? endAt : processedUntil, completed, skippedFrames: skipped, frames };
}

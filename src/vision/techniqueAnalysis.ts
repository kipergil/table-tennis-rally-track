import {
  applyStrokes,
  measureStance,
  measureWing,
  measureSwing,
  playerRegion,
  readyTime,
  sessionTips,
  shotNotes,
  timingOnlyShots,
  type PoseSample,
  type ShotTechnique,
  type StanceResult,
  type TechniqueOptions,
  type TechniqueReport,
  type Wing,
} from '../core/technique';
import { calibrationAt } from '../core/geometry';
import type { Pt, Session } from '../core/types';
import { detectPlayer, SKELETON } from './pose';
import { loadVideo, seekTo } from './videoAnalysis';

export interface TechniqueProgress { done: number; total: number; stage: string }

function thumbnail(frame: HTMLCanvasElement, image: Pt[], k: number, color: string): string {
  // `image` is in calibration pixels; the frame canvas is in video pixels (= calibration pixels / k)
  const pts = image.map((p) => ({ x: p.x / k, y: p.y / k }));
  const body = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28].map((i) => pts[i]);
  const xs = body.map((p) => p.x), ys = body.map((p) => p.y);
  const h0 = Math.max(...ys) - Math.min(...ys);
  const pad = 0.35 * Math.max(h0, 40);
  const x0 = Math.max(0, Math.min(...xs) - pad), y0 = Math.max(0, Math.min(...ys) - pad * 1.4);
  const x1 = Math.min(frame.width, Math.max(...xs) + pad), y1 = Math.min(frame.height, Math.max(...ys) + pad * 0.6);
  const w = Math.max(8, x1 - x0), h = Math.max(8, y1 - y0);
  const H = 220;
  const s = H / h;
  const c = document.createElement('canvas');
  c.width = Math.round(w * s);
  c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(frame, x0, y0, w, h, 0, 0, c.width, c.height);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  for (const [a, b] of SKELETON) {
    ctx.beginPath();
    ctx.moveTo((pts[a].x - x0) * s, (pts[a].y - y0) * s);
    ctx.lineTo((pts[b].x - x0) * s, (pts[b].y - y0) * s);
    ctx.stroke();
  }
  ctx.fillStyle = '#fff';
  for (const i of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
    ctx.beginPath();
    ctx.arc((pts[i].x - x0) * s, (pts[i].y - y0) * s, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  return c.toDataURL('image/jpeg', 0.72);
}

/**
 * Analyse player technique for every shot of a session. Timing comes from the ball track; stance and swing need
 * the video, which is sampled only around each hit. Runs fully on the device.
 */
export async function analyzeTechnique(
  session: Session,
  video: Blob | undefined,
  options: TechniqueOptions,
  onProgress?: (p: TechniqueProgress) => void,
  signal?: AbortSignal,
): Promise<TechniqueReport> {
  const shots: ShotTechnique[] = timingOnlyShots(session);
  if (!options.timing) for (const s of shots) s.timing = undefined;
  let poseMissing = 0;
  const needPose = (options.stance || options.swing || options.stroke) && !!video;
  const wings = new Map<ShotTechnique, Wing | undefined>();

  if (needPose) {
    onProgress?.({ done: 0, total: shots.length, stage: 'Loading the pose model' });
    const url = URL.createObjectURL(video!);
    try {
      const v = await loadVideo(url);
      const frame = document.createElement('canvas');
      frame.width = v.videoWidth;
      frame.height = v.videoHeight;
      const fctx = frame.getContext('2d', { willReadFrequently: false })!;
      const crop = document.createElement('canvas');
      const cctx = crop.getContext('2d')!;
      const dur = isFinite(v.duration) ? v.duration : Infinity;

      for (let n = 0; n < shots.length; n++) {
        if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
        const st = shots[n];
        const rally = session.rallies.find((r) => r.id === st.rallyId)!;
        const cal = calibrationAt(session.calibrations, st.t);
        const k = cal.imageW / v.videoWidth;
        const { region, anchor } = playerRegion(cal, st.side);
        const color = session.players.find((p) => p.side === st.side)?.color ?? '#8FD0F2';
        const tReady = readyTime(rally, st.shotIndex);
        const tFollow = st.t + 0.2;

        const times = new Set<number>();
        const q = (t: number) => Math.round(Math.min(Math.max(t, 0), dur - 0.03) * 1000) / 1000;
        if (options.stance && tReady !== undefined) for (const d of [-0.066, 0, 0.066]) times.add(q(tReady + d));
        if (options.swing || options.stroke) for (let d = -0.333; d <= 0.2001; d += 1 / 30) times.add(q(st.t + d));
        times.add(q(st.t));
        times.add(q(tFollow));
        const keyAt = new Map<number, 'Ready' | 'Contact' | 'Follow-through'>();
        if (options.stance && tReady !== undefined) keyAt.set(q(tReady), 'Ready');
        keyAt.set(q(st.t), 'Contact');
        keyAt.set(q(tFollow), 'Follow-through');

        const samples: PoseSample[] = [];
        const keyframes: NonNullable<ShotTechnique['keyframes']> = [];
        for (const t of [...times].sort((a, b) => a - b)) {
          if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
          await seekTo(v, t, 2500);
          fctx.drawImage(v, 0, 0, frame.width, frame.height);
          // crop the player's half in video pixels, downscaled so the long side is at most 720 px
          const rx = region.x / k, ry = region.y / k, rw = region.w / k, rh = region.h / k;
          const s = Math.min(1, 720 / Math.max(rw, rh));
          crop.width = Math.max(2, Math.round(rw * s));
          crop.height = Math.max(2, Math.round(rh * s));
          cctx.drawImage(frame, rx, ry, rw, rh, 0, 0, crop.width, crop.height);
          const pose = await detectPlayer(crop, region, anchor);
          if (!pose) continue;
          samples.push({ t, world: pose.world, image: pose.image });
          const label = keyAt.get(t);
          if (label) keyframes.push({ label, t, url: thumbnail(frame, pose.image, k, color) });
        }

        if (!samples.length) poseMissing++;
        if (options.stance && tReady !== undefined) {
          const cands = samples.filter((p) => Math.abs(p.t - tReady) <= 0.08).map((p) => measureStance(p.world)).filter((x): x is StanceResult => !!x);
          cands.sort((a, b) => a.kneeDeg - b.kneeDeg);
          st.stance = cands[Math.floor(cands.length / 2)];
        }
        const swing = options.swing || options.stroke ? measureSwing(samples, st.t) : undefined;
        if (options.stroke && swing) {
          const at = samples.reduce<PoseSample | undefined>((b, p) => (!b || Math.abs(p.t - st.t) < Math.abs(b.t - st.t) ? p : b), undefined);
          if (at && Math.abs(at.t - st.t) < 0.06) wings.set(st, measureWing(at.world, swing.hand));
        }
        st.swing = swing;
        if (keyframes.length) st.keyframes = keyframes;
        st.notes = shotNotes(st);
        onProgress?.({ done: n + 1, total: shots.length, stage: 'Analysing shots' });
      }
      v.removeAttribute('src');
      v.load();
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  if (options.stroke) applyStrokes(session, shots, wings);
  if (!options.swing) for (const s of shots) s.swing = undefined;
  return { createdAt: Date.now(), options, shots, tips: sessionTips(shots), poseMissing };
}


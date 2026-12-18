import type { PoseLandmarker } from '@mediapipe/tasks-vision';
import type { P3, Region } from '../core/technique';
import { LM } from '../core/technique';
import type { Pt } from '../core/types';

let landmarker: Promise<PoseLandmarker> | null = null;

/** Lazily load the pose model (about 6 MB plus the WASM runtime). Everything is served from this site. */
export function getPoseLandmarker(): Promise<PoseLandmarker> {
  if (!landmarker) {
    landmarker = (async () => {
      const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
      const base = import.meta.env.BASE_URL;
      const fileset = await FilesetResolver.forVisionTasks(`${base}mediapipe`);
      const make = (delegate: 'GPU' | 'CPU') =>
        PoseLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: `${base}models/pose_landmarker_lite.task`, delegate },
          runningMode: 'IMAGE',
          numPoses: 3,
          minPoseDetectionConfidence: 0.4,
          minPosePresenceConfidence: 0.4,
        });
      try {
        return await make('GPU');
      } catch {
        return await make('CPU');
      }
    })();
    landmarker.catch(() => { landmarker = null; });
  }
  return landmarker;
}

export interface DetectedPose {
  world: P3[];
  /** pixels in the coordinate space of `region` (i.e. the full picture the region was cut from) */
  image: Pt[];
}

/**
 * Find the player in a cropped picture. `crop` shows `region` of the full picture; when several people are
 * found the one whose hips are nearest to `anchor` wins.
 */
export async function detectPlayer(crop: HTMLCanvasElement, region: Region, anchor: Pt): Promise<DetectedPose | undefined> {
  const lm = await getPoseLandmarker();
  const res = lm.detect(crop);
  let best: DetectedPose | undefined;
  let bd = Infinity;
  for (let i = 0; i < res.landmarks.length; i++) {
    const image = res.landmarks[i].map((p) => ({ x: region.x + p.x * region.w, y: region.y + p.y * region.h }));
    const hx = (image[LM.lHip].x + image[LM.rHip].x) / 2;
    const hy = (image[LM.lHip].y + image[LM.rHip].y) / 2;
    const d = Math.hypot(hx - anchor.x, hy - anchor.y);
    if (d < bd) {
      bd = d;
      best = { image, world: res.worldLandmarks[i].map((p, j) => ({ x: p.x, y: p.y, z: p.z, v: res.landmarks[i][j].visibility ?? p.visibility ?? 0 })) };
    }
  }
  return best;
}

export const SKELETON: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28],
];

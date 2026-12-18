/**
 * Builds the "Real match demo" from the OpenTTGames test_2 clip.
 *
 *   ffmpeg -i test_2.mp4 -vf scale=1280:720 -c:v libx264 -preset slow -crf 23 \
 *     -pix_fmt yuv420p -movflags +faststart -an public/demo/real-match.mp4
 *   npx vite-node scripts/make-real-demo.ts public/demo/real-match.mp4 public/demo/real-match.json
 *
 * The ball track is produced by the app's own detector and tracker (same code as the browser
 * worker); only the frame decoding differs (ffmpeg here, WebCodecs in the browser). Events,
 * rallies and speeds are computed in the browser when the demo opens.
 * Needs ffmpeg on PATH. Source: https://lab.osai.ai/ (CC BY-NC-SA 4.0).
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { ClassicalBallDetector } from '../src/vision/classical';
import { BallTracker } from '../src/vision/tracker';
import { roiFromCalibration } from '../src/vision/frameAnalyzer';
import type { Calibration, TrackPoint } from '../src/core/types';

const [file, out] = process.argv.slice(2);
if (!file || !out) throw new Error('usage: make-real-demo.ts <video.mp4> <out.json>');
const IW = 1280;
const IH = 720;
const FPS = 120;
const AW = 960;
const AH = Math.round((AW * IH) / IW);
// table corners measured on the 1920x1080 original, in the app's order:
// A-left, A-right, B-right, B-left (player A is at the left end of the picture)
const k = IW / 1920;
const calibration: Calibration = {
  fromT: 0,
  fovDeg: 63,
  imageW: IW,
  imageH: IH,
  corners: [
    [555, 518],
    [354, 634],
    [1485, 658],
    [1340, 535],
  ].map(([x, y]) => ({ x: x * k, y: y * k })) as Calibration['corners'],
};
const scale = AW / IW;
const roi = roiFromCalibration(calibration, scale);
const det = new ClassicalBallDetector(AW, AH);
const tracker = new BallTracker({ minSpeedPxS: (350 * AW) / 960 });
const track: TrackPoint[] = [];
const ff = spawn('ffmpeg', ['-loglevel', 'error', '-i', file, '-vf', `scale=${AW}:${AH}`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-']);
const FS = AW * AH * 4;
let buf = Buffer.alloc(0);
let n = 0;
ff.stdout.on('data', (d: Buffer) => {
  buf = Buffer.concat([buf, d]);
  while (buf.length >= FS) {
    const frame = new Uint8ClampedArray(buf.subarray(0, FS));
    buf = buf.subarray(FS);
    for (const p of tracker.update(n / FPS, det.detect(frame, roi)))
      track.push({
        t: Math.round((p.t * 1e4)) / 1e4,
        x: Math.round((p.x / scale) * 10) / 10,
        y: Math.round((p.y / scale) * 10) / 10,
        conf: Math.round(p.conf * 100) / 100,
      });
    n++;
  }
});
ff.on('close', (code) => {
  if (code !== 0) throw new Error(`ffmpeg exited with ${code}`);
  const demo = {
    title: 'Real match demo',
    durationSec: n / FPS,
    fps: FPS,
    framesAnalysed: n,
    calibration,
    ballTrack: track,
    credit: {
      text: 'Video: OpenTTGames dataset (test_2) by OSAI, downscaled to 720p and re-encoded.',
      url: 'https://lab.osai.ai/',
      license: 'CC BY-NC-SA 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
    },
  };
  writeFileSync(out, JSON.stringify(demo));
  console.log(`frames ${n}, track points ${track.length} -> ${out}`);
});

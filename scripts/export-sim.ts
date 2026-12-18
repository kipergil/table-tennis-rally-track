// Usage: npx vite-node scripts/export-sim.ts <seed> <out.json>
// Exports a simulated match (noise-free ball positions + truth) so a video can be rendered from it.
import { writeFileSync } from 'node:fs';
import { simulateMatch } from '../src/core/sim';

const seed = parseInt(process.argv[2] ?? '3');
const out = process.argv[3] ?? 'sim.json';
const W = 1280;
const H = 720;
const sim = simulateMatch({ seed, rallies: 3, shotsPerRally: [3, 5], noisePx: 0, dropout: 0, imageW: W, imageH: H, fps: 60 });
const frames: ({ x: number; y: number } | null)[] = [];
for (let k = 0; k < Math.floor(sim.duration * 60); k++) {
  const P = sim.positionAt(k / 60);
  if (!P) { frames.push(null); continue; }
  const p = sim.camera.project(P);
  frames.push({ x: p.x, y: p.y });
}
writeFileSync(
  out,
  JSON.stringify({
    w: W,
    h: H,
    fps: 60,
    duration: sim.duration,
    corners: sim.calibration.corners,
    frames,
    truth: sim.truth.map((r) => ({ start: r.start, end: r.end, shots: r.shots.map((s) => ({ t: s.t, hitter: s.hitter, speedKmh: s.speedKmh })) })),
  }),
);
console.log(`wrote ${out}: ${frames.length} frames, ${sim.truth.length} rallies, ${sim.truth.flatMap((r) => r.shots).length} shots`);

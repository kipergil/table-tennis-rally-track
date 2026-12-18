# RallyTrack

Table-tennis analysis from **one phone camera**, in the browser. Analyse a **live camera** feed or an **uploaded video**
and get rallies, rally time, shots per player, estimated shot speeds and landing spots on a dashboard.
Everything runs on-device: no video is uploaded anywhere.

> **Status: working prototype.** The full pipeline (calibration → ball tracking → bounce/hit/rally logic →
> 3D ballistic speed estimate → dashboard) runs end to end and is tested on simulated and synthetic video.
> It has **not been validated on real match footage** - see [Limitations](#limitations-read-this).

## Quick start

```bash
npm install
npm run dev          # http://localhost:5173  (camera needs HTTPS or localhost)
npm test             # unit tests (geometry, ballistic fit, events, rallies, tracker, stats)
npm run build        # type-check + production build
npm run e2e          # Playwright end-to-end tests (needs a Chromium; see below)
```

Open `/?demo=1` to explore the dashboard with simulated rallies, no camera or video needed, or `/?demo=real` for the
**real match demo**: a 30 s clip of a real match (see below), analysed by RallyTrack.

To run Playwright with a pre-installed Chromium: `CHROMIUM_PATH=/path/to/chrome npm run e2e`
(otherwise `npx playwright install chromium` first).

Phone testing: `npm run dev -- --host`, then expose it over HTTPS (e.g. a tunnel) - mobile browsers only
allow camera access on secure origins.

## How it works

1. **Calibration**: you tap the 4 table corners (order: Player A's left, A's right, B's right, B's left, as seen by A
   looking at the net). A normalised-DLT homography maps image ↔ table plane; assuming a field of view (default 63°)
   the camera pose is recovered, so any pixel becomes a 3D ray.
2. **Ball detection** (`src/vision/classical.ts`, in a Web Worker): frame differencing restricted to white/orange
   pixels inside a table-region ROI, connected components filtered by size/shape.
3. **Tracking** (`src/vision/tracker.ts`): gated alpha-beta tracker, tolerant of racket-hit reversals and short gaps.
4. **Events** (`src/core/events.ts`): sharp velocity changes ("kinks") are candidates. Arcs on both sides are fitted as
   3D ballistic trajectories; if the ball can be at table height with a vertical flip it is a **bounce**, otherwise a
   **racket hit** (hitter = direction of travel). Landing = homography of the bounce pixel (exact on the table plane).
5. **Rallies** (`src/core/rally.ts`): state machine (serve → shots → double bounce / timeout / own-half bounce).
6. **Speed** (`src/core/ballistic.ts`): per shot, a Levenberg-Marquardt fit of a gravity-only 3D arc from hit to first
   bounce, minimising reprojection error with the bounce pinned to the table surface. Gravity gives metric scale.
   Falls back to a plane-projected average speed (marked `planar`) if the fit is poor.
7. **Video input**: MP4/MOV are decoded with **WebCodecs** + mp4box.js (every frame, true timestamps, faster than
   real time). Other containers (e.g. WebM) fall back to real-time playback; an "Exact" mode steps frame by frame.

Dashboard: rally n/N, rally time, shots, top speed, per-player cards, top-down landings map (dots coloured by who hit
the ball), timeline with rally markers, prev/next rally, JSON/CSV export, local comments.
Header SPEED = the fastest shot of the selected rally; the on-video chip shows each shot's speed after the hit.

## Camera placement (matters a lot)

Tripod/stand, landscape, **slightly elevated and to the side** of the table so both ends and both players are in view.
60 fps or higher (iPhone slow-mo clips work well). Avoid end-on views: vertical ball motion then aliases into
table-length motion and event detection degrades sharply (see numbers below).

## Measured results (honest)

| Test | Result |
|---|---|
| Simulator, side camera, 60 fps, 0.8 px noise (12 seeds × 4 rallies) | shot recall 0.92, precision 1.00, median speed error 0.9 %, median landing error 3.1 cm |
| Same with 2 px corner-tap error | recall 0.92, median speed error 1.2 % |
| Simulator, **end-on** camera | recall 0.37, precision 0.66, median speed error 11 % → not supported |
| Synthetic video (VP9 MP4 rendered from the simulator, with sensor noise and a moving white distractor) → WebCodecs → classical detector → pipeline | ball recall 0.93, **3/3 rallies, 9/10 shots**, rally top speeds 23 / 26 / 22 km/h vs truth 22.0 / 26.0 / 22.1; 8.6 s to analyse an 18 s clip (headless Chromium) |
| Same clip through the real-time playback fallback | 8–17 % of frames dropped by the browser, ball recall 0.48–0.81 depending on the run |

These come from `npm test` (simulator) and `npm run e2e` (synthetic video, fixtures in `e2e/fixtures`, regenerated with
`scripts/export-sim.ts` + `scripts/render-fixture.py`). The simulator and the video renderer share assumptions with the
analysis code, so they show the algorithms are self-consistent - not that they work on real footage. For that, see the
real clip below.

### Real footage: OpenTTGames test_2

One labelled real clip: [OpenTTGames](https://lab.osai.ai/) `test_2` (CC BY-NC-SA 4.0), a fixed side camera at
1920×1080, 120 fps, 30 s, with hand-labelled ball positions (773 frames) and bounces (28). The detector and tracker
were tuned on this clip, so these numbers are optimistic for other venues.

| Measure (720p copy, analysed at 960 px) | Before tuning | After tuning |
|---|---|---|
| Detector finds the ball among its candidates (labelled frames) | 25 % | 91–97 % |
| Track is on the ball, same frame, within 12 px | 19 % | **67–70 %** |
| Labelled bounces found (±50 ms) | 18 % | **43–54 %** |
| Bounces not in the labels | 3 | 10–13, but the labels stop at 26.9 s and the ones checked after that are real bounces |
| Rallies | 1 | 4–6, roughly following the 3 labelled rallies plus later play; some rallies are split or merged |

Shot speeds on this clip have no ground truth. The tracker still jumps to players' heads and hands between shots,
which adds false hits; a trained ball detector remains the main missing piece.

**Real match demo.** `public/demo/real-match.mp4` is that clip downscaled to 720p H.264 (4.7 MB);
`public/demo/real-match.json` holds its calibration and the ball track made by the app's own detector and tracker
(`scripts/make-real-demo.ts`, frames decoded with ffmpeg instead of WebCodecs). When the demo opens, events, rallies,
speeds and the score are computed in the browser by the same code as any upload. The results screen credits the
source and licence. The clip is licensed for **non-commercial use only** (CC BY-NC-SA 4.0); remove it before any
commercial use of this app.

## Technique analysis (beta)

The dashboard has a **Technique analysis** panel. The user picks what to analyse:

- **Ready stance**: knee bend, forward lean and foot width at the moment the opponent hits.
- **Contact timing**: whether the ball was hit rising, at the top of the bounce or falling (from the ball track; no video needed).
- **Swing speed**: peak hand speed relative to the hips, and whether the hand is still accelerating at contact.
- **Stroke type**: serve (first shot of a rally), push, block, drive, loop or smash. With a visible player it uses the
  hand speed and swing direction and adds forehand/backhand (is the playing hand out on its own side or in front of
  the body at contact). Without a pose it falls back to ball speed only and says so. Spin is not visible from one
  camera, so these are best guesses.

For stance and swing the video is sampled only around each hit (about 0.35 s before to 0.2 s after, at 30 Hz) and
MediaPipe Pose Landmarker (lite) runs in the browser on a crop of each player's half of the picture. Each shot gets
Ready / Contact / Follow-through keyframes with the skeleton drawn on, and recurring problems (at least half of a
player's shots) become "What to work on" tips. The model (`public/models/pose_landmarker_lite.task`) and the WASM
runtime (copied to `public/mediapipe` by `scripts/copy-mediapipe.mjs`) are served from the app, so nothing is uploaded.

Status: the maths is unit-tested with synthetic skeletons, and the browser pipeline was run once on a synthetic clip
with a photo of a person pasted in (pose found, keyframes and metrics produced). It has **not** been tried on real
table tennis footage, the thresholds are rules of thumb, and 3D pose from one camera is an estimate.

## Auto-scoring

Each rally's point is decided from its last shot: if it landed on the opponent's half and was not returned, the
hitter wins; if it never landed there, the opponent wins. Points build games to 11 (win by 2); the serve indicator
follows the rules (every 2 points, every point from 10-10, alternating first server per game) and players are assumed
to change ends after each game (toggle on the score card). Every rally can be corrected or left out with the buttons
on the score card; corrections are saved with the session and exported in the CSV (`rally_point_to`).

Known weak spots: a missed hit splits one rally into two (two points instead of one), lets and edge balls are not
recognised, and after a change of ends only the score follows the players: per-player shot stats and name tags stay
with the table end. Unit-tested and checked on the simulator only.

## Limitations (read this)

- **Validated on one real clip only** (above), recorded with a fixed camera at 120 fps in good light. Phone footage at
  30–60 fps, other venues, white clothing and motion blur will do worse. A trained detector is the main missing piece;
  `training/` has an *untested* scaffold and nothing is wired to the app. No model is shipped.
- **Speeds and landings are estimates** from a single camera: they depend on the 4 corner taps, the assumed field of
  view (Settings) and 1-2 frame timing errors. The fallback `planar` speed is only approximate.
- The serve toss near its apex barely moves, so the classical detector can miss it (then the serve hit can be missed).
- Missed hits can split one rally into two (rally count ran ~15 % high in simulation).
- No player pose tracking: name tags sit at the table ends, not on the players; the hitter is inferred from the ball.
- WebCodecs path: MP4/MOV only, rotation metadata is not applied, decoding starts at the beginning of the file
  (large `startAt` offsets are skipped, not seeked). Files over ~300 MB are not copied into IndexedDB; re-attach them
  to replay with the overlay.
- Video analysis runs in the background inside the app (other screens can be opened; a toast offers the results
  when it finishes), but it stops if the browser tab is closed or reloaded, and browsers slow it down in hidden tabs.
- Live mode: video/analysis timestamps are aligned approximately (tens of ms) and it was only tested with Chromium's
  fake camera, not on real iOS/Android devices.

## Not implemented (from the original spec)

ONNX/learned ball detector and its runtime integration; pose-based hitter assignment; RTS smoother (only the alpha-beta tracker);
installable offline PWA service worker (manifest only); multiple calibration keyframes in the UI (the core supports
them); batch queue; annotated-video export; serve analysis, heatmaps beyond the
landings map, coach voice cues, i18n, cloud sync/comments (Supabase), doubles, two-phone 3D.

## Deploy

Static site. `vercel.json` and `public/_headers` set COOP/COEP (needed later for multithreaded WASM). Build with
`npm run build` and deploy `dist/`. Serve over HTTPS.

## Layout

```
src/core     geometry, ballistic fit, events, rally logic, simulator (pure TypeScript, unit-tested)
src/vision   classical detector, tracker, worker, frame analyzer, WebCodecs + playback video analysis
src/state    zustand store, stats/CSV helpers
src/ui       dashboard, stage overlay, landings, calibrator, upload + live flows, settings
tests/       vitest unit tests      e2e/  Playwright tests + synthetic fixtures
scripts/     fixture generation     training/  untested detector-training scaffold
```

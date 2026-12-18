import type { TechniqueReport } from './technique';

export type Side = 'A' | 'B';

export interface Pt {
  x: number;
  y: number;
}

export interface TrackPoint {
  /** seconds (video media time or capture time) */
  t: number;
  /** image pixels in the calibration image space */
  x: number;
  y: number;
  conf: number;
}

export interface Calibration {
  /** calibration applies from this time onward */
  fromT: number;
  /** image-space corners: A-left, A-right, B-right, B-left (see TABLE_CORNERS) */
  corners: [Pt, Pt, Pt, Pt];
  fovDeg: number;
  imageW: number;
  imageH: number;
}

export interface Player {
  id: string;
  name: string;
  color: string;
  side: Side;
}

export type SpeedMethod = 'ballistic' | 'planar';

export interface Landing {
  x: number;
  y: number;
  side: Side;
  t: number;
}

export interface Shot {
  t: number;
  hitter: Side;
  playerId: string;
  speedKmh: number | null;
  speedMethod: SpeedMethod | null;
  landing?: Landing;
}

export interface BallEvent {
  t: number;
  type: 'hit' | 'bounce';
  /** hit: the side of the player who hit it */
  hitter?: Side;
  /** bounce: table-plane position and side */
  tableXY?: Pt;
  side?: Side;
}

export interface Rally {
  id: number;
  start: number;
  end: number;
  shots: Shot[];
}

export interface Session {
  id: string;
  schemaVersion: 1;
  source: 'live' | 'upload' | 'demo';
  title: string;
  createdAt: number;
  fileHash?: string;
  durationSec?: number;
  calibrations: Calibration[];
  players: Player[];
  videoBlobKey?: string;
  ballTrack: TrackPoint[];
  events: BallEvent[];
  rallies: Rally[];
  status: 'complete' | 'partial';
  processedUntil?: number;
  /** auto-scoring settings and manual corrections by rally id */
  scoring?: { overrides: Record<number, Side | 'none'>; changeEnds: boolean };
  /** optional player technique analysis (stance, timing, swing) */
  technique?: TechniqueReport;
  analysis: { detector: string; fpsAnalysed?: number; skippedFrames?: number };
  /** where third-party footage comes from (shown on the results screen) */
  credit?: { text: string; url: string; license: string; licenseUrl: string };
}

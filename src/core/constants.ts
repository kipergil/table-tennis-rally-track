import type { Pt } from './types';

/** ITTF table: 2.74 m long, 1.525 m wide, surface 0.76 m, net 0.1525 m. */
export const TABLE_W = 1.525;
export const TABLE_L = 2.74;
export const NET_Y = TABLE_L / 2;
export const NET_H = 0.1525;
export const TABLE_H = 0.76;
export const BALL_D = 0.04;
export const G = 9.81;

/** Table coords (X across, Y along length, metres) of the 4 calibration corners, in tap order. */
export const TABLE_CORNERS: Pt[] = [
  { x: 0, y: 0 }, // A-left  (as seen by player A looking toward the net)
  { x: TABLE_W, y: 0 }, // A-right
  { x: TABLE_W, y: TABLE_L }, // B-right
  { x: 0, y: TABLE_L }, // B-left
];

export const CORNER_LABELS = [
  "Player A's left corner",
  "Player A's right corner",
  "Player B's right corner (far right)",
  "Player B's left corner (far left)",
];

export const MAX_VALID_SPEED_KMH = 150;

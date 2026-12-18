/**
 * Auto-scoring: decides who won each rally from the ball events and keeps a table tennis score
 * (games to 11, win by 2, serve changes every 2 points and every point from 10-10).
 */
import type { Rally, Side } from './types';

export type PointCall = Side | 'none';
export type PointReason = 'unreturned' | 'error' | 'manual' | 'not-counted';

const other = (s: Side): Side => (s === 'A' ? 'B' : 'A');

/**
 * Winner of a rally by table end. The last shot decides it: if it landed on the opponent's half and was not
 * returned, its hitter wins; if it never landed there (net, long, wide or missed), the opponent wins.
 */
export function rallyWinner(r: Rally): { winner: Side; reason: 'unreturned' | 'error' } | undefined {
  const last = r.shots[r.shots.length - 1];
  if (!last) return undefined;
  return last.landing && last.landing.side !== last.hitter
    ? { winner: last.hitter, reason: 'unreturned' }
    : { winner: other(last.hitter), reason: 'error' };
}

export interface ScoreOptions {
  pointsToWin?: number;
  /** players swap table ends after every game, as the rules require */
  changeEnds?: boolean;
  /** manual corrections by rally id: a table end, or 'none' to leave the rally out */
  overrides?: Record<number, PointCall>;
}

export interface PointRecord {
  rallyId: number;
  game: number;
  /** winner as a player index (0 = the player who started at end A), or null when not counted */
  winner: 0 | 1 | null;
  /** table end that won the rally */
  winnerSide: Side | null;
  reason: PointReason;
  auto: Side | null;
  /** player index standing at table end A during this game */
  atA: 0 | 1;
  /** player index who served this point according to the rules */
  server: 0 | 1;
  /** points in the current game after this rally */
  points: [number, number];
  /** games won after this rally */
  games: [number, number];
  gameWon: boolean;
}

export interface MatchScore {
  points: PointRecord[];
  /** finished games as [player0, player1] points */
  gameScores: [number, number][];
  current: { game: number; points: [number, number]; games: [number, number]; server: 0 | 1 };
}

/** Who serves when the game score is a-b, given who served first in that game. */
export function serverAt(a: number, b: number, first: 0 | 1, pointsToWin = 11): 0 | 1 {
  const total = a + b;
  const deuce = a >= pointsToWin - 1 && b >= pointsToWin - 1;
  const turns = deuce ? pointsToWin - 1 + (total - 2 * (pointsToWin - 1)) : Math.floor(total / 2);
  return (turns % 2 === 0 ? first : 1 - first) as 0 | 1;
}

export function scoreMatch(rallies: Rally[], opts: ScoreOptions = {}): MatchScore {
  const target = opts.pointsToWin ?? 11;
  const changeEnds = opts.changeEnds ?? true;
  const points: PointRecord[] = [];
  const gameScores: [number, number][] = [];
  let game = 1;
  let pts: [number, number] = [0, 0];
  const games: [number, number] = [0, 0];
  // player index standing at end A in the current game
  let atA: 0 | 1 = 0;
  const playerOf = (side: Side): 0 | 1 => ((side === 'A' ? atA : 1 - atA) as 0 | 1);
  const firstRally = rallies.find((r) => r.shots.length);
  const matchFirstServer: 0 | 1 = firstRally ? playerOf(firstRally.shots[0].hitter) : 0;
  let gameFirstServer = matchFirstServer;

  for (const r of rallies) {
    const auto = rallyWinner(r);
    const ov = opts.overrides?.[r.id];
    const server = serverAt(pts[0], pts[1], gameFirstServer, target);
    let side: Side | null = auto?.winner ?? null;
    let reason: PointReason = auto?.reason ?? 'not-counted';
    if (ov === 'none') { side = null; reason = 'not-counted'; }
    else if (ov) { side = ov; reason = ov === auto?.winner ? auto.reason : 'manual'; }
    let winner: 0 | 1 | null = null;
    let gameWon = false;
    const recGame = game;
    if (side) {
      winner = playerOf(side);
      pts[winner]++;
      if (pts[winner] >= target && pts[winner] - pts[1 - winner] >= 2) {
        gameWon = true;
        games[winner]++;
        gameScores.push([pts[0], pts[1]]);
      }
    }
    points.push({ rallyId: r.id, game: recGame, winner, winnerSide: side, reason, auto: auto?.winner ?? null, atA, server, points: [pts[0], pts[1]], games: [games[0], games[1]], gameWon });
    if (gameWon) {
      game++;
      pts = [0, 0];
      gameFirstServer = (1 - gameFirstServer) as 0 | 1;
      if (changeEnds) atA = (1 - atA) as 0 | 1;
    }
  }
  return { points, gameScores, current: { game, points: pts, games, server: serverAt(pts[0], pts[1], gameFirstServer, target) } };
}

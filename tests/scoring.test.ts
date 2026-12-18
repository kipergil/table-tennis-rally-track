import { describe, expect, it } from 'vitest';
import { rallyWinner, scoreMatch, serverAt } from '../src/core/scoring';
import type { Rally, Side } from '../src/core/types';

let id = 0;
/** A rally whose last shot is by `last`; `landed` says whether it bounced on the opponent's half. */
function rally(last: Side, landed: boolean, server: Side = 'A'): Rally {
  const opp: Side = last === 'A' ? 'B' : 'A';
  const shot = (h: Side, land: boolean) => ({ t: 0, hitter: h, playerId: h, speedKmh: null, speedMethod: null, landing: land ? { x: 0, y: 0, side: (h === 'A' ? 'B' : 'A') as Side, t: 0 } : undefined });
  const shots = server === last ? [shot(last, landed)] : [shot(opp, true), shot(last, landed)];
  return { id: ++id, start: 0, end: 1, shots };
}
/** rally won by `w` */
const won = (w: Side, server: Side = 'A') => rally(w, true, server);

describe('rally winner', () => {
  it('unreturned shot wins, missed shot loses', () => {
    expect(rallyWinner(rally('A', true))).toEqual({ winner: 'A', reason: 'unreturned' });
    expect(rallyWinner(rally('A', false))).toEqual({ winner: 'B', reason: 'error' });
    expect(rallyWinner(rally('B', false, 'A'))).toEqual({ winner: 'A', reason: 'error' });
  });
});

describe('serve rotation', () => {
  it('changes every 2 points, then every point from 10-10', () => {
    expect([0, 1, 2, 3, 4].map((n) => serverAt(n, 0, 0))).toEqual([0, 0, 1, 1, 0]);
    expect(serverAt(10, 10, 0)).toBe(0);
    expect(serverAt(11, 10, 0)).toBe(1);
    expect(serverAt(11, 11, 0)).toBe(0);
    expect(serverAt(10, 9, 0)).toBe(1);
  });
});

describe('match score', () => {
  it('plays a game to 11 and starts the next one', () => {
    id = 0;
    const rs = [...Array(11)].map(() => won('A'));
    rs.push(won('B'));
    const m = scoreMatch(rs, { changeEnds: false });
    expect(m.gameScores).toEqual([[11, 0]]);
    expect(m.points[10].gameWon).toBe(true);
    expect(m.current).toMatchObject({ game: 2, points: [0, 1], games: [1, 0] });
  });
  it('needs a 2 point lead', () => {
    id = 0;
    const rs: Rally[] = [];
    for (let i = 0; i < 10; i++) rs.push(won('A'), won('B'));
    rs.push(won('A'));
    expect(scoreMatch(rs).gameScores).toHaveLength(0);
    rs.push(won('A'));
    expect(scoreMatch(rs).gameScores).toEqual([[12, 10]]);
  });
  it('follows the players when they change ends', () => {
    id = 0;
    const rs = [...Array(11)].map(() => won('A'));
    rs.push(won('A')); // game 2: end A is now player 1
    expect(scoreMatch(rs, { changeEnds: true }).current.points).toEqual([0, 1]);
    expect(scoreMatch(rs, { changeEnds: false }).current.points).toEqual([1, 0]);
  });
  it('applies manual corrections and skipped rallies', () => {
    id = 0;
    const rs = [won('A'), won('A'), won('B')];
    const m = scoreMatch(rs, { overrides: { 1: 'B', 2: 'none' } });
    expect(m.current.points).toEqual([0, 2]);
    expect(m.points[0].reason).toBe('manual');
    expect(m.points[1].winner).toBeNull();
  });
});

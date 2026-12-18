import { describe, expect, it } from 'vitest';
import { fmtRallyTime, fmtSpeed, rallyIndexAt, rallyStats, sessionToCsv, shotAt } from '../src/state/stats';
import type { Player, Rally, Session } from '../src/core/types';

const players: Player[] = [
  { id: 'p1', name: 'Blue', color: '#00f', side: 'A' },
  { id: 'p2', name: 'Black, Jr', color: '#000', side: 'B' },
];
const rally: Rally = {
  id: 1,
  start: 10,
  end: 12.6,
  shots: [
    { t: 10, hitter: 'A', playerId: 'p1', speedKmh: 19, speedMethod: 'ballistic', landing: { x: 1, y: 2, side: 'B', t: 10.4 } },
    { t: 11, hitter: 'B', playerId: 'p2', speedKmh: 14, speedMethod: 'ballistic' },
    { t: 12, hitter: 'A', playerId: 'p1', speedKmh: null, speedMethod: null },
  ],
};

describe('stats', () => {
  it('computes per-player shots and top speeds', () => {
    const s = rallyStats(rally, players);
    expect(s.shots).toBe(3);
    expect(s.rallyTime).toBeCloseTo(2.6);
    expect(s.topSpeed).toBe(19);
    expect(s.perPlayer[0]).toMatchObject({ shots: 2, topSpeed: 19 });
    expect(s.perPlayer[1]).toMatchObject({ shots: 1, topSpeed: 14 });
  });
  it('shows a dash instead of inventing a speed', () => {
    expect(fmtSpeed(null)).toBe('–');
    expect(fmtSpeed(19.4)).toBe('19');
    expect(fmtSpeed(100, true)).toBe('62');
    expect(fmtRallyTime(2.64)).toBe('02.6');
  });
  it('finds the rally and shot at a playback time', () => {
    const r2: Rally = { ...rally, id: 2, start: 30, end: 33 };
    expect(rallyIndexAt([rally, r2], 5)).toBe(0);
    expect(rallyIndexAt([rally, r2], 31)).toBe(1);
    expect(shotAt(rally, 11.2)?.t).toBe(11);
    expect(shotAt(rally, 20)).toBeUndefined();
  });
  it('exports one CSV row per shot and quotes names', () => {
    const s = { id: 'x', rallies: [rally], players } as unknown as Session;
    const rows = sessionToCsv(s).split('\n');
    expect(rows).toHaveLength(4);
    expect(rows[2]).toContain('"Black, Jr"');
    expect(rows[1]).toContain('1.000,2.000,B');
  });
});

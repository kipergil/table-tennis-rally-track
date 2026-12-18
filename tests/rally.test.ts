import { describe, expect, it } from 'vitest';
import { buildRallies } from '../src/core/rally';
import type { BallEvent, Player } from '../src/core/types';

const players: Player[] = [
  { id: 'p1', name: 'Blue', color: '#00f', side: 'A' },
  { id: 'p2', name: 'Black', color: '#000', side: 'B' },
];
const hit = (t: number, hitter: 'A' | 'B'): BallEvent => ({ t, type: 'hit', hitter });
const bounce = (t: number, side: 'A' | 'B', x = 0.7, y = side === 'A' ? 0.6 : 2.1): BallEvent => ({
  t,
  type: 'bounce',
  side,
  tableXY: { x, y },
});

describe('rally state machine', () => {
  it('builds a 3-shot rally with landings and ends on a second bounce', () => {
    const r = buildRallies(
      [hit(1, 'A'), bounce(1.1, 'A'), bounce(1.4, 'B'), hit(1.7, 'B'), bounce(2.0, 'A'), hit(2.3, 'A'), bounce(2.6, 'B'), bounce(3.0, 'B')],
      players,
    );
    expect(r).toHaveLength(1);
    expect(r[0].shots.map((s) => s.hitter)).toEqual(['A', 'B', 'A']);
    expect(r[0].shots.every((s) => s.landing)).toBe(true);
    expect(r[0].end - r[0].start).toBeCloseTo(2.0, 5);
  });

  it('ends a rally on timeout and starts a new one', () => {
    const r = buildRallies(
      [hit(1, 'A'), bounce(1.4, 'B'), hit(6, 'B'), bounce(6.4, 'A')],
      players,
    );
    expect(r).toHaveLength(2);
  });

  it('ends the rally when the ball bounces on the hitter\'s own half after a return', () => {
    const r = buildRallies(
      [hit(1, 'A'), bounce(1.4, 'B'), hit(1.8, 'B'), bounce(2.0, 'B')],
      players,
    );
    expect(r).toHaveLength(1);
    expect(r[0].shots).toHaveLength(2);
  });

  it('discards rallies without any landing (noise)', () => {
    expect(buildRallies([hit(1, 'A'), hit(5, 'B')], players)).toHaveLength(0);
  });

  it('ignores a duplicate hit inside the minimum gap', () => {
    const r = buildRallies([hit(1, 'A'), hit(1.1, 'B'), bounce(1.4, 'B')], players);
    expect(r[0].shots).toHaveLength(1);
  });
});

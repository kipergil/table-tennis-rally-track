import type { BallEvent, Player, Rally, Shot, Side } from './types';

export interface RallyOptions {
  /** no ball activity for this long ends a rally (s) */
  timeout?: number;
  /** two hits closer than this are treated as one (s) */
  minHitGap?: number;
}

const other = (s: Side): Side => (s === 'A' ? 'B' : 'A');

/**
 * Rally state machine: IDLE -> IN_PLAY -> ENDED.
 *  - a hit starts a rally (serve) or adds a shot
 *  - the first bounce on the opponent's half after a hit is that shot's landing
 *  - a second bounce on the receiving half without a hit, a bounce on the hitter's own half
 *    after the serve, or a timeout ends the rally
 * Rallies with no landing at all are discarded as noise.
 */
export function buildRallies(
  events: BallEvent[],
  players: Player[],
  opts: RallyOptions = {},
): Rally[] {
  const timeout = opts.timeout ?? 1.2;
  const minHitGap = opts.minHitGap ?? 0.25;
  const idOf = (s: Side) => players.find((p) => p.side === s)?.id ?? s;
  const rallies: Rally[] = [];
  let shots: Shot[] = [];
  let start = 0;
  let lastActivity = 0;
  let active = false;
  let landedCount = 0;
  let sawOwnSideBounce = false;

  const end = (t: number) => {
    if (active && landedCount > 0 && shots.length > 0) {
      rallies.push({ id: rallies.length + 1, start, end: Math.max(t, start), shots });
    }
    shots = [];
    active = false;
    landedCount = 0;
    sawOwnSideBounce = false;
  };

  const beginWithHit = (e: BallEvent) => {
    active = true;
    start = e.t;
    lastActivity = e.t;
    shots = [newShot(e)];
  };

  const newShot = (e: BallEvent): Shot => ({
    t: e.t,
    hitter: e.hitter!,
    playerId: idOf(e.hitter!),
    speedKmh: null,
    speedMethod: null,
  });

  for (const e of events) {
    if (active && e.t - lastActivity > timeout) end(lastActivity);

    if (e.type === 'hit') {
      if (!active) {
        beginWithHit(e);
        continue;
      }
      const last = shots[shots.length - 1];
      if (e.t - last.t < minHitGap) continue;
      if (e.hitter === last.hitter && !last.landing && !sawOwnSideBounce) {
        // same player again with no bounce in between: one stroke seen as several kinks (the
        // ball meeting hand and racket, or tracking jitter). Keep the later one: the contact.
        last.t = e.t;
        lastActivity = e.t;
        continue;
      }
      if (e.hitter === last.hitter) {
        // same side hits twice: previous rally is over, this is a new serve
        end(lastActivity);
        beginWithHit(e);
        continue;
      }
      shots.push(newShot(e));
      sawOwnSideBounce = false;
      lastActivity = e.t;
    } else if (active) {
      const last = shots[shots.length - 1];
      const side = e.side!;
      if (side === other(last.hitter)) {
        if (!last.landing) {
          last.landing = { x: e.tableXY!.x, y: e.tableXY!.y, side, t: e.t };
          landedCount++;
          lastActivity = e.t;
        } else {
          // second bounce on the receiver's half: receiver failed to return
          lastActivity = e.t;
          end(e.t);
        }
      } else if (side === last.hitter) {
        if (shots.length === 1 && !last.landing && !sawOwnSideBounce) {
          sawOwnSideBounce = true; // serve bounces on the server's own half first
          lastActivity = e.t;
        } else if (shots.length > 1 || last.landing || sawOwnSideBounce) {
          lastActivity = e.t;
          end(e.t);
        }
      }
    }
  }
  if (active) end(lastActivity);
  return rallies;
}

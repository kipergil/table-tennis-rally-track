import { scoreMatch } from '../core/scoring';
import type { Player, Rally, Session, Shot } from '../core/types';

export interface PlayerStats {
  player: Player;
  shots: number;
  topSpeed: number | null;
}

export interface RallyStats {
  shots: number;
  rallyTime: number;
  topSpeed: number | null;
  perPlayer: PlayerStats[];
}

export function rallyStats(r: Rally | undefined, players: Player[]): RallyStats {
  const shots = r?.shots ?? [];
  const speeds = shots.map((s) => s.speedKmh).filter((v): v is number => v !== null);
  return {
    shots: shots.length,
    rallyTime: r ? r.end - r.start : 0,
    topSpeed: speeds.length ? Math.max(...speeds) : null,
    perPlayer: players.map((p) => {
      const mine = shots.filter((s) => s.playerId === p.id);
      const sp = mine.map((s) => s.speedKmh).filter((v): v is number => v !== null);
      return { player: p, shots: mine.length, topSpeed: sp.length ? Math.max(...sp) : null };
    }),
  };
}

/** Rally index that contains (or most recently started before) time t. */
export function rallyIndexAt(rallies: Rally[], t: number): number {
  let idx = 0;
  for (let i = 0; i < rallies.length; i++) if (rallies[i].start - 0.5 <= t) idx = i;
  return idx;
}

export function shotAt(r: Rally | undefined, t: number, window = 1.5): Shot | undefined {
  if (!r) return undefined;
  let found: Shot | undefined;
  for (const s of r.shots) if (s.t <= t && t - s.t <= window) found = s;
  return found;
}

export const fmtSpeed = (v: number | null, mph = false) =>
  v === null ? '–' : String(Math.round(mph ? v * 0.621371 : v));

export const fmtRallyTime = (s: number) => s.toFixed(1).padStart(4, '0');

function strokeOf(s: Session, rallyId: number, i: number): string {
  const st = s.technique?.shots.find((x) => x.rallyId === rallyId && x.shotIndex === i)?.stroke;
  return st ? (st.wing ? `${st.wing} ${st.type}` : st.type) : '';
}
const pointTo = (w: 0 | 1 | null, names: string[]) => (w === null ? '' : JSON.stringify(names[w]));

export function sessionToCsv(s: Session): string {
  const rows = ['rally,shot,time_s,player,hitter_side,speed_kmh,speed_method,landing_x_m,landing_y_m,landing_side,stroke,rally_point_to'];
  const score = scoreMatch(s.rallies, { overrides: s.scoring?.overrides, changeEnds: s.scoring?.changeEnds });
  const byIndex = [s.players.find((p) => p.side === 'A')?.name ?? 'A', s.players.find((p) => p.side === 'B')?.name ?? 'B'];
  for (const r of s.rallies) {
    r.shots.forEach((sh, i) => {
      const name = s.players.find((p) => p.id === sh.playerId)?.name ?? sh.playerId;
      rows.push(
        [
          r.id,
          i + 1,
          sh.t.toFixed(3),
          JSON.stringify(name),
          sh.hitter,
          sh.speedKmh ?? '',
          sh.speedMethod ?? '',
          sh.landing ? sh.landing.x.toFixed(3) : '',
          sh.landing ? sh.landing.y.toFixed(3) : '',
          sh.landing?.side ?? '',
          strokeOf(s, r.id, i),
          pointTo(score.points.find((p) => p.rallyId === r.id)?.winner ?? null, byIndex),
        ].join(','),
      );
    });
  }
  return rows.join('\n');
}

export function sessionSummary(s: Session) {
  const shots = s.rallies.flatMap((r) => r.shots);
  const sp = shots.map((x) => x.speedKmh).filter((v): v is number => v !== null);
  return {
    rallies: s.rallies.length,
    shots: shots.length,
    topSpeed: sp.length ? Math.max(...sp) : null,
    longest: s.rallies.reduce((m, r) => Math.max(m, r.shots.length), 0),
  };
}

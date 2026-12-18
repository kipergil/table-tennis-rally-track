import { TABLE_L, TABLE_W } from '../core/constants';
import type { Player, Rally } from '../core/types';

const X0 = 12;
const X1 = 88;
const Y0 = 24;
const Y1 = Y0 + ((X1 - X0) / TABLE_W) * TABLE_L; // keep true table aspect

export function Landings({
  rallies,
  players,
  newest,
  compact,
}: {
  rallies: Rally[];
  players: Player[];
  newest?: { x: number; y: number };
  /** small thumbnail: no labels */
  compact?: boolean;
}) {
  const sx = (x: number) => X0 + (x / TABLE_W) * (X1 - X0);
  const sy = (y: number) => Y1 - (y / TABLE_L) * (Y1 - Y0);
  const nameA = players.find((p) => p.side === 'A');
  const nameB = players.find((p) => p.side === 'B');
  const dots = rallies.flatMap((r) =>
    r.shots.flatMap((s) => {
      if (!s.landing) return [];
      const p = players.find((pl) => pl.id === s.playerId);
      return [{ x: s.landing.x, y: s.landing.y, color: p?.color ?? '#fff', side: s.hitter, key: `${r.id}-${s.t}` }];
    }),
  );
  return (
    <svg viewBox={compact ? `${X0 - 4} ${Y0 - 4} ${X1 - X0 + 8} ${Y1 - Y0 + 8}` : `0 0 100 ${Y1 + 26}`} role="img" aria-label="Landing positions on a top-down table">
      <rect x={X0} y={Y0} width={X1 - X0} height={Y1 - Y0} rx="1" fill="#16306e" />
      {!compact && <text x={X0 - 2} y={14} className="label" fill="#7d8795" fontSize="6" letterSpacing="1" style={{ textTransform: 'uppercase' }}>
        {nameB?.name ?? 'B'}
      </text>}
      <rect x={X0} y={Y0} width={X1 - X0} height={Y1 - Y0} fill="none" stroke="#dfe6f0" strokeWidth="0.7" opacity="0.8" />
      <line x1={(X0 + X1) / 2} y1={Y0} x2={(X0 + X1) / 2} y2={Y1} stroke="#dfe6f0" strokeWidth="0.4" opacity="0.5" />
      <line x1={compact ? X0 : X0 - 6} y1={(Y0 + Y1) / 2} x2={compact ? X1 : X1 + 6} y2={(Y0 + Y1) / 2} stroke="#f2f5f9" strokeWidth="1" />
      {dots.map((d) =>
        d.side === 'A' ? (
          <circle key={d.key} cx={sx(d.x)} cy={sy(d.y)} r="2.6" fill={d.color} opacity="0.95" stroke="#0b0e13" strokeWidth="0.5" />
        ) : (
          <rect
            key={d.key}
            x={sx(d.x) - 2.3}
            y={sy(d.y) - 2.3}
            width="4.6"
            height="4.6"
            fill={d.color}
            stroke="#0b0e13"
            strokeWidth="0.5"
            opacity="0.95"
            transform={`rotate(45 ${sx(d.x)} ${sy(d.y)})`}
          />
        ),
      )}
      {newest && (
        <circle className="pulse" cx={sx(newest.x)} cy={sy(newest.y)} r="3.4" fill="none" stroke="#fff" strokeWidth="0.6" />
      )}
      {!compact && <text x={X0 - 2} y={Y1 + 14} fill="#7d8795" fontSize="6" letterSpacing="1" style={{ textTransform: 'uppercase' }}>
        {nameA?.name ?? 'A'}
      </text>}
    </svg>
  );
}

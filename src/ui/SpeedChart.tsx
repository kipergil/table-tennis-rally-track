import type { Player, Rally } from '../core/types';

/** Shot-by-shot ball speed for one rally, coloured by hitter. */
export function SpeedChart({ rally, players, mph, t, onSeek }: { rally?: Rally; players: Player[]; mph: boolean; t: number; onSeek: (t: number) => void }) {
  const shots = rally?.shots ?? [];
  if (!shots.length) return <p className="muted">No shots in this rally.</p>;
  const k = mph ? 0.621371 : 1;
  const max = Math.max(30, ...shots.map((s) => (s.speedKmh ?? 0) * k));
  const W = 320;
  const H = 120;
  const pad = 18;
  const bw = Math.min(34, (W - pad * 2) / shots.length - 6);
  const step = (W - pad * 2) / shots.length;
  const color = (id: string) => players.find((p) => p.id === id)?.color ?? '#fff';
  return (
    <svg viewBox={`0 0 ${W} ${H + 24}`} role="img" aria-label="Ball speed of each shot in this rally">
      {[0.5, 1].map((f) => (
        <g key={f}>
          <line x1={pad} x2={W - pad} y1={H - (H - 16) * f} y2={H - (H - 16) * f} stroke="#232a36" strokeDasharray="3 4" />
          <text x={W - pad} y={H - (H - 16) * f - 3} fill="#8691a1" fontSize="9" textAnchor="end">{Math.round(max * f)}</text>
        </g>
      ))}
      <line x1={pad} x2={W - pad} y1={H} y2={H} stroke="#313a4a" />
      {shots.map((s, i) => {
        const v = s.speedKmh === null ? null : s.speedKmh * k;
        const h = v === null ? 4 : Math.max(4, ((H - 16) * v) / max);
        const x = pad + i * step + (step - bw) / 2;
        const past = s.t <= t + 0.01;
        return (
          <g key={i} onClick={() => onSeek(Math.max(0, s.t - 0.4))} style={{ cursor: 'pointer' }}>
            <title>{`Shot ${i + 1}: ${v === null ? 'no speed' : Math.round(v) + (mph ? ' mph' : ' km/h')}`}</title>
            <rect x={x} y={H - h} width={bw} height={h} rx="4" fill={color(s.playerId)} opacity={past ? 1 : 0.35} />
            <text x={x + bw / 2} y={H - h - 4} fill="#f2f5f9" fontSize="10" fontWeight="700" textAnchor="middle" fontFamily="Barlow Condensed, sans-serif">{v === null ? '–' : Math.round(v)}</text>
            <text x={x + bw / 2} y={H + 14} fill="#8691a1" fontSize="9" textAnchor="middle">{i + 1}</text>
          </g>
        );
      })}
    </svg>
  );
}

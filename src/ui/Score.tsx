import { useMemo } from 'react';
import { scoreMatch, type PointCall } from '../core/scoring';
import type { Rally, Session } from '../core/types';
import { useStore } from '../state/store';

const REASON = {
  unreturned: 'last shot was not returned',
  error: 'last shot missed the table',
  manual: 'set by you',
  'not-counted': 'not counted',
} as const;

export function Score({ session, rally }: { session: Session; rally?: Rally }) {
  const persist = useStore((s) => s.persist);
  const overrides = session.scoring?.overrides ?? {};
  const changeEnds = session.scoring?.changeEnds ?? true;
  const match = useMemo(() => scoreMatch(session.rallies, { overrides, changeEnds }), [session.rallies, overrides, changeEnds]);
  const pa = session.players.find((p) => p.side === 'A');
  const pb = session.players.find((p) => p.side === 'B');
  const names = [pa?.name ?? 'A', pb?.name ?? 'B'];
  const colors = [pa?.color, pb?.color];
  const rec = match.points.find((p) => p.rallyId === rally?.id);
  if (!rec || !rally) return null;

  const save = (scoring: NonNullable<Session['scoring']>) => {
    const updated = { ...session, scoring };
    useStore.setState({ current: updated });
    if (session.source !== 'demo') void persist(updated);
  };
  const call = (c: PointCall) => {
    const next = { ...overrides };
    if (c !== 'none' && c === rec.auto) delete next[rally.id];
    else next[rally.id] = c;
    save({ overrides: next, changeEnds });
  };
  const gamesDone = match.gameScores.slice(0, rec.gameWon ? rec.game : rec.game - 1);
  const final = match.current;

  return (
    <div className="card score" data-testid="score">
      <div className="label">Score · game {rec.game} · after rally {rally.id}</div>
      <div className="score-line">
        <div className="score-side" style={{ color: colors[0] }}>
          <span className="score-name">{rec.server === 0 && <i className="serve-dot" title="Serving" />}{names[0]}</span>
          <span className="display score-pts tnum" data-testid="score-0">{rec.points[0]}</span>
        </div>
        <div className="score-games tnum" data-testid="score-games">{rec.games[0]} – {rec.games[1]}<small>games</small></div>
        <div className="score-side right" style={{ color: colors[1] }}>
          <span className="display score-pts tnum" data-testid="score-1">{rec.points[1]}</span>
          <span className="score-name">{names[1]}{rec.server === 1 && <i className="serve-dot" title="Serving" />}</span>
        </div>
      </div>
      {rec.gameWon && <div className="notice" style={{ margin: '8px 0' }}>Game to {names[rec.winner!]}, {gamesDone[gamesDone.length - 1]?.join('–')}.</div>}
      <div className="score-call">
        <span data-testid="point-call" className="muted" style={{ fontSize: 14, color: 'var(--text2)' }}>
          Rally {rally.id}: {rec.winner === null ? 'no point counted' : <>point to <b style={{ color: colors[rec.winner] }}>{names[rec.winner]}</b> ({REASON[rec.reason]})</>}
        </span>
        <div className="label">Who won this rally?</div>
        <div className="seg" role="group" aria-label="Who won this rally">
          <button aria-pressed={rec.winnerSide === 'A'} onClick={() => call('A')}>{names[rec.atA]}</button>
          <button aria-pressed={rec.winnerSide === 'B'} onClick={() => call('B')}>{names[1 - rec.atA]}</button>
          <button aria-pressed={rec.winnerSide === null} onClick={() => call('none')}>No point</button>
        </div>
      </div>
      <div className="score-foot">
        {gamesDone.length > 0 && <div className="games-row">{gamesDone.map((g, i) => <span key={i} className="tnum">G{i + 1} {g.join('–')}</span>)}</div>}
        <div style={{ marginTop: 8 }}>Match so far: game {final.game}, {final.points[0]}–{final.points[1]} · games {final.games[0]}–{final.games[1]}</div>
        <label className="score-ends">
          <input type="checkbox" checked={changeEnds} onChange={(e) => save({ overrides, changeEnds: e.target.checked })} /> Players change ends after each game
        </label>
      </div>
      <p className="muted">The point is decided from the last shot of each rally. Tracking mistakes happen, so correct any rally with the buttons above.</p>
    </div>
  );
}

import { useRef, useState } from 'react';
import { strokeBreakdown, type ShotTechnique, type StrokeResult, type TechniqueOptions } from '../core/technique';
import { fmtSpeed } from '../state/stats';
import type { Rally, Session } from '../core/types';
import { useStore } from '../state/store';
import { Icon } from './Icon';
import type { TechniqueProgress } from '../vision/techniqueAnalysis';

interface Props {
  session: Session;
  video?: Blob;
  rally?: Rally;
  onSeek: (t: number) => void;
}

const CHOICES: { key: keyof TechniqueOptions; title: string; text: string; needsVideo: boolean }[] = [
  { key: 'stance', title: 'Ready stance', text: 'Knee bend, forward lean and foot width while the opponent hits.', needsVideo: true },
  { key: 'timing', title: 'Contact timing', text: 'Whether the ball was hit rising, at the top of the bounce or falling.', needsVideo: false },
  { key: 'stroke', title: 'Stroke type', text: 'Serve, push, block, drive, loop or smash, and forehand or backhand when the player is visible.', needsVideo: false },
  { key: 'swing', title: 'Swing speed', text: 'Peak hand speed and whether the hand is still accelerating at contact.', needsVideo: true },
];

const cap = (x: string) => x[0].toUpperCase() + x.slice(1);
export const strokeLabel = (k: Pick<StrokeResult, 'type' | 'wing'>) => cap(k.wing ? `${k.wing} ${k.type}` : k.type);

const PHASE_LABEL = { rising: 'Rising', top: 'Top of bounce', falling: 'Falling' } as const;

function ShotRow({ s, n, name, color, onSeek }: { s: ShotTechnique; n: number; name: string; color: string; onSeek: (t: number) => void }) {
  return (
    <div className="tshot" data-testid="technique-shot">
      <div className="tshot-head">
        <button className="link" onClick={() => onSeek(Math.max(0, s.t - 0.4))}>Shot {n}</button>
        <span style={{ color }}>{name}</span>
        <span className="muted">{s.t.toFixed(2)} s</span>
      </div>
      {s.keyframes && (
        <div className="tframes">
          {s.keyframes.map((k) => (
            <button key={k.label} className="tframe" onClick={() => onSeek(k.t)} title={`Jump to ${k.label.toLowerCase()}`}>
              <img src={k.url} alt={`${k.label} position, shot ${n}`} />
              <span>{k.label}</span>
            </button>
          ))}
        </div>
      )}
      <div className="tchips">
        {s.stroke && <span className="tchip" data-testid="stroke-chip"><b>{strokeLabel(s.stroke)}</b>{s.stroke.basis === 'ball' ? ' (from ball speed)' : ''}</span>}
        {s.timing && <span className="tchip">Timing <b>{PHASE_LABEL[s.timing.phase]}</b></span>}
        {s.stance && (
          <>
            <span className="tchip">Stance <b>{s.stance.score}</b>/100</span>
            <span className="tchip">Knees <b>{Math.round(s.stance.kneeDeg)}°</b></span>
            <span className="tchip">Lean <b>{Math.round(s.stance.leanDeg)}°</b></span>
          </>
        )}
        {s.swing && <span className="tchip">Hand speed <b>{s.swing.peakHandSpeed.toFixed(1)}</b> m/s</span>}
        {!s.timing && !s.stance && !s.swing && !s.stroke && <span className="muted">Nothing could be measured for this shot.</span>}
      </div>
      {s.notes.map((t) => <div className="tnote" key={t}><Icon name="sparkle" size={14} /><span>{t}</span></div>)}
    </div>
  );
}

export function Technique({ session, video, rally, onSeek }: Props) {
  const persist = useStore((s) => s.persist);
  const mph = useStore((s) => s.settings.mph);
  const [opts, setOpts] = useState<TechniqueOptions>({ stance: true, timing: true, swing: true, stroke: true, ...session.technique?.options });
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState<TechniqueProgress | null>(null);
  const [error, setError] = useState('');
  const abort = useRef<AbortController | null>(null);
  const report = session.technique;
  const hasShots = session.rallies.some((r) => r.shots.length);
  const anySelected = opts.timing || opts.stroke || ((opts.stance || opts.swing) && !!video);

  const run = async () => {
    setBusy(true);
    setError('');
    setProg(null);
    abort.current = new AbortController();
    try {
      const { analyzeTechnique } = await import('../vision/techniqueAnalysis');
      const rep = await analyzeTechnique(session, video, opts, setProg, abort.current.signal);
      const updated = { ...session, technique: rep };
      useStore.setState({ current: updated });
      if (session.source !== 'demo') await persist(updated);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError(`Technique analysis failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const mine = report?.shots.filter((s) => s.rallyId === rally?.id) ?? [];
  const player = (side: string) => session.players.find((p) => p.side === side);

  return (
    <div className="card technique" data-testid="technique">
      <div className="label">Technique analysis · beta</div>
      <p className="muted" style={{ margin: '6px 0 10px' }}>
        Looks at each player around every hit and suggests what to work on. Choose what to analyse:
      </p>
      <div className="tchoices">
        {CHOICES.map((c) => {
          const off = c.needsVideo && !video;
          return (
            <label key={c.key} className={`tchoice ${off ? 'off' : ''}`}>
              <input type="checkbox" checked={!!opts[c.key] && !off} disabled={off || busy} onChange={(e) => setOpts({ ...opts, [c.key]: e.target.checked })} />
              <span><b>{c.title}</b><br /><small>{off ? 'Needs the video (not available for this session).' : c.text}</small></span>
            </label>
          );
        })}
      </div>
      <div className="btn-row">
        {!busy && <button className="btn accent" disabled={!hasShots || !anySelected} onClick={run} data-testid="technique-run"><Icon name="sparkle" size={18} />{report ? 'Analyse again' : 'Analyse technique'}</button>}
        {busy && <button className="btn secondary" onClick={() => abort.current?.abort()}>Cancel</button>}
      </div>
      {busy && (
        <div className="notice" data-testid="technique-progress">
          {prog ? `${prog.stage}: ${prog.done}/${prog.total} shots` : 'Starting…'}
          {prog && <progress value={prog.done} max={prog.total || 1} style={{ width: '100%', display: 'block', marginTop: 6 }} />}
        </div>
      )}
      {error && <div className="notice error">{error}</div>}

      {report && !busy && (
        <div data-testid="technique-report">
          <div className="label" style={{ margin: '14px 0 6px' }}>What to work on</div>
          {report.tips.length === 0 && <p className="muted">No recurring problem stood out in this session.</p>}
          {report.tips.map((t) => {
            const p = player(t.side);
            return (
              <div className="ttip" key={t.side + t.text}>
                <b style={{ color: p?.color }}>{p?.name}</b> <span className="badge">{t.count} of {t.of} shots</span>
                <div>{t.text}</div>
              </div>
            );
          })}
          {report.options.stroke && (() => {
            const speedOf = (s: ShotTechnique) => session.rallies.find((r) => r.id === s.rallyId)?.shots[s.shotIndex]?.speedKmh ?? null;
            const bd = strokeBreakdown(report.shots, speedOf);
            return (
              <div data-testid="stroke-breakdown">
                <div className="label" style={{ margin: '14px 0 6px' }}>Strokes played</div>
                {session.players.map((p) => (
                  <div className="tstrokes" key={p.id}>
                    <b style={{ color: p.color }}>{p.name}</b>
                    {bd[p.side].length === 0 && <span className="muted"> none classified</span>}
                    {bd[p.side].map((g) => {
                      const most = Math.max(...bd[p.side].map((x) => x.count));
                      return (
                        <div className="sbar" key={`${g.wing}-${g.type}`}>
                          <span>{strokeLabel(g)}{g.avgKmh !== null ? <span className="muted"> · {fmtSpeed(g.avgKmh, mph)} {mph ? 'mph' : 'km/h'}</span> : ''}</span>
                          <div className="track"><div style={{ width: `${(g.count / most) * 100}%`, background: p.color }} /></div>
                          <span className="n tnum">×{g.count}</span>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            );
          })()}
          {report.poseMissing > 0 && (
            <div className="notice warn">
              No player could be found around {report.poseMissing} of {report.shots.length} shots, so stance and swing are missing there.
              The players need to be fully in the picture and large enough to see.
            </div>
          )}
          <div className="label" style={{ margin: '14px 0 6px' }}>Shots in this rally</div>
          {mine.length === 0 && <p className="muted">No shots in this rally.</p>}
          {mine.map((s) => {
            const p = player(s.side);
            return <ShotRow key={`${s.rallyId}-${s.shotIndex}`} s={s} n={s.shotIndex + 1} name={p?.name ?? s.side} color={p?.color ?? '#fff'} onSeek={onSeek} />;
          })}
          <p className="muted" style={{ marginTop: 10 }}>
            Measured from one camera with an estimated 3D pose. Ranges are rules of thumb and good technique varies by style: use this as guidance. Stroke types are best guesses, because spin cannot be seen from one camera.
          </p>
        </div>
      )}
    </div>
  );
}

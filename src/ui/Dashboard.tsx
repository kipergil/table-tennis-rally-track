import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../state/store';
import {
  fmtRallyTime,
  fmtSpeed,
  rallyIndexAt,
  rallyStats,
  sessionSummary,
  sessionToCsv,
} from '../state/stats';
import { scoreMatch } from '../core/scoring';
import type { Session } from '../core/types';
import { Icon } from './Icon';
import { Landings } from './Landings';
import { SpeedChart } from './SpeedChart';
import { Score } from './Score';
import { Stage } from './Stage';
import { Technique } from './Technique';

function download(name: string, text: string, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function Dashboard() {
  const session = useStore((s) => s.current)!;
  const video = useStore((s) => s.currentVideo);
  const mph = useStore((s) => s.settings.mph);
  const [attached, setAttached] = useState<Blob | undefined>(undefined);
  const videoBlob = attached ?? video;
  const videoUrl = useMemo(() => (videoBlob ? URL.createObjectURL(videoBlob) : undefined), [videoBlob]);
  useEffect(() => () => { if (videoUrl) URL.revokeObjectURL(videoUrl); }, [videoUrl]);

  const videoRef = useRef<HTMLVideoElement>(null);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(session.durationSec ?? 0);
  const [rallyIdx, setRallyIdx] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [outline, setOutline] = useState(false);
  const [comments, setComments] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(`rt-comments-${session.id}`) ?? '[]'); } catch { return []; }
  });
  const [draft, setDraft] = useState('');
  const raf = useRef(0);
  const last = useRef(0);

  // playback clock: the <video> element when present, otherwise a simulated clock (demo)
  useEffect(() => {
    const tick = (now: number) => {
      const v = videoRef.current;
      if (videoUrl && v) {
        if (Math.abs(v.currentTime - t) > 0.004) setT(v.currentTime);
        if (v.duration && v.duration !== duration && isFinite(v.duration)) setDuration(v.duration);
        if (v.ended) setPlaying(false);
      } else if (playing) {
        const dt = (now - last.current) / 1000;
        setT((p) => {
          const n = p + dt;
          if (n >= duration) { setPlaying(false); return duration; }
          return n;
        });
      }
      last.current = now;
      raf.current = requestAnimationFrame(tick);
    };
    last.current = performance.now();
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [videoUrl, playing, duration, t]);

  const toggle = useCallback(() => {
    const v = videoRef.current;
    if (videoUrl && v) {
      if (v.paused) { void v.play(); setPlaying(true); } else { v.pause(); setPlaying(false); }
    } else setPlaying((p) => !p);
  }, [videoUrl]);

  const seek = useCallback((time: number) => {
    const v = videoRef.current;
    if (videoUrl && v) v.currentTime = time;
    setT(time);
  }, [videoUrl]);

  // follow playback -> selected rally
  useEffect(() => {
    if (playing && session.rallies.length) setRallyIdx(rallyIndexAt(session.rallies, t));
  }, [t, playing, session.rallies]);

  const rally = session.rallies[Math.min(rallyIdx, Math.max(session.rallies.length - 1, 0))];
  const st = rallyStats(rally, session.players);
  const [pa, pb] = [session.players.find((p) => p.side === 'A'), session.players.find((p) => p.side === 'B')];
  const unit = mph ? 'mph' : 'km/h';
  const goRally = (i: number) => {
    const n = Math.max(0, Math.min(session.rallies.length - 1, i));
    setRallyIdx(n);
    seek(Math.max(0, session.rallies[n].start - 0.5));
  };
  const summary = sessionSummary(session);
  const match = useMemo(() => scoreMatch(session.rallies, { overrides: session.scoring?.overrides, changeEnds: session.scoring?.changeEnds }), [session.rallies, session.scoring]);
  const winnerColor = (rallyId: number) => {
    const w = match.points.find((p) => p.rallyId === rallyId)?.winnerSide;
    return w ? session.players.find((p) => p.side === w)?.color : undefined;
  };
  const totalShots = Math.max(1, st.shots);
  const addComment = () => {
    if (!draft.trim()) return;
    const next = [...comments, `${fmtRallyTime(t)}s — ${draft.trim()}`];
    setComments(next);
    localStorage.setItem(`rt-comments-${session.id}`, JSON.stringify(next));
    setDraft('');
  };
  const newest = rally?.shots.filter((s) => s.landing && s.t <= t).slice(-1)[0]?.landing;
  const landingRallies = showAll ? session.rallies : rally ? [rally] : [];
  const needsVideo = session.source === 'upload' && !videoUrl;

  return (
    <>
      <div className="versus">
        <div className="name" style={{ color: pa?.color }}>{pa?.name}</div>
        <div className="vs" data-testid="versus-score">{session.rallies.length > 0 ? <><b className="tnum">{match.current.games[0]}–{match.current.games[1]}</b>games</> : 'VS'}</div>
        <div className="name right" style={{ color: pb?.color }}>{pb?.name}</div>
      </div>
      <div className="strip" data-testid="stats-strip">
        <div>
          <div className="label">Rally</div>
          <div className="value tnum" data-testid="rally-index">{session.rallies.length ? Math.min(rallyIdx, session.rallies.length - 1) + 1 : 0}<span className="of">/{session.rallies.length}</span></div>
        </div>
        <div>
          <div className="label">Rally time</div>
          <div className="value tnum" data-testid="rally-time">{fmtRallyTime(st.rallyTime)}</div>
        </div>
        <div>
          <div className="label">Shots</div>
          <div className="value tnum" data-testid="shots">{st.shots}</div>
        </div>
        <div>
          <div className="label">Speed</div>
          <div className="value tnum" data-testid="speed">{fmtSpeed(st.topSpeed, mph)}<small>{unit}</small></div>
        </div>
      </div>

      <Stage
        session={session}
        videoUrl={videoUrl}
        videoRef={videoRef}
        t={t}
        playing={playing}
        rally={rally}
        mph={mph}
        onToggle={toggle}
        showOutline={outline}
      />
      {session.credit && <Credit c={session.credit} />}

      <div className="timeline">
        <div className="track">
          {session.rallies.map((r, i) => (
            <div
              key={r.id}
              className={`seg-mark ${i === rallyIdx ? 'active' : ''}`}
              title={`Rally ${r.id}`}
              style={{ background: winnerColor(r.id), left: `${(r.start / (duration || 1)) * 100}%`, width: `${Math.max(((r.end - r.start) / (duration || 1)) * 100, 0.6)}%` }}
            />
          ))}
          <input
            type="range"
            aria-label="Timeline"
            min={0}
            max={duration || 1}
            step={0.01}
            value={Math.min(t, duration || 1)}
            onChange={(e) => seek(parseFloat(e.target.value))}
          />
        </div>
      </div>
      <div className="rally-nav">
        <button className="chip-btn" disabled={rallyIdx <= 0} onClick={() => goRally(rallyIdx - 1)}><Icon name="chevronL" size={16} />Prev</button>
        <button className="chip-btn" aria-pressed={outline} onClick={() => setOutline((o) => !o)}>Table outline</button>
        <button className="chip-btn" disabled={rallyIdx >= session.rallies.length - 1} onClick={() => goRally(rallyIdx + 1)}>Next<Icon name="chevronR" size={16} /></button>
      </div>

      {needsVideo && (
        <div className="notice warn" style={{ margin: '8px 12px' }}>
          This video was too large to store in the browser. Re-attach the same file to watch it with the overlay:{' '}
          <input type="file" accept="video/*" onChange={(e) => setAttached(e.target.files?.[0])} />
        </div>
      )}
      {session.rallies.length === 0 && (
        <div className="notice" style={{ margin: '8px 12px' }}>
          No rallies were detected. Check that the whole table is visible, the 4 corners were tapped correctly and the clip is from a fixed camera.
        </div>
      )}

      <nav className="jump" aria-label="Sections">
        <a href="#sec-rally"><Icon name="chart" size={16} />Rally</a>
        <a href="#sec-score"><Icon name="trophy" size={16} />Score</a>
        <a href="#sec-technique"><Icon name="person" size={16} />Technique</a>
        <a href="#sec-notes"><Icon name="message" size={16} />Notes</a>
      </nav>

      <section className="dash-section" id="sec-rally">
        <div className="panels">
          <div>
            {st.perPlayer.map((pp) => (
              <div className="card player-card" key={pp.player.id} data-testid={`player-${pp.player.side}`} style={{ ['--pc' as string]: pp.player.color }}>
                <div className="pname" style={{ color: pp.player.color }}>{pp.player.name}</div>
                <div className="row">
                  <div><div className="label">Shots</div><div className="num tnum">{pp.shots}</div></div>
                  <div><div className="label">Top speed</div><div className="num tnum">{fmtSpeed(pp.topSpeed, mph)}<small>{unit}</small></div></div>
                </div>
                <div className="bar" aria-hidden="true"><div style={{ width: `${(pp.shots / totalShots) * 100}%`, background: pp.player.color }} /></div>
              </div>
            ))}
            <div className="card speeds" style={{ marginTop: 12 }}>
              <div className="label" style={{ marginBottom: 6 }}>Shot speeds · {unit}</div>
              <SpeedChart rally={rally} players={session.players} mph={mph} t={t} onSeek={seek} />
            </div>
          </div>
          <div className="card landings" data-testid="landings">
            <div className="label">Landings</div>
            <Landings rallies={landingRallies} players={session.players} newest={newest} />
            <div className="legend">
              {session.players.map((p) => <span key={p.id}><i className={p.side === 'B' ? 'diamond' : ''} style={{ background: p.color }} />{p.name}</span>)}
            </div>
            <div className="seg" role="group" aria-label="Landing scope">
              <button aria-pressed={!showAll} onClick={() => setShowAll(false)}>This rally</button>
              <button aria-pressed={showAll} onClick={() => setShowAll(true)}>All rallies</button>
            </div>
          </div>
        </div>
      </section>

      <section className="dash-section" id="sec-score">
        <Score session={session} rally={rally} />
      </section>

      <section className="dash-section" id="sec-technique">
        <Technique session={session} video={videoBlob} rally={rally} onSeek={seek} />
      </section>

      <section className="dash-section" id="sec-notes">
        <div className="card">
          <div className="label" style={{ marginBottom: 6 }}>Notes</div>
          {comments.length > 0 && (
            <ul className="comments">{comments.map((c, i) => <li key={i}><Icon name="message" size={16} /><span>{c}</span></li>)}</ul>
          )}
          <div className="comment-box">
            <input
              className="comment"
              placeholder="Add comment…"
              value={draft}
              aria-label="Add comment"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') addComment(); }}
            />
            <button className="icon-btn" aria-label="Save comment" onClick={addComment} disabled={!draft.trim()}><Icon name="check" /></button>
          </div>
          <div className="btn-row" style={{ marginBottom: 0 }}>
            <button className="btn secondary" onClick={() => download(`${session.id}.json`, JSON.stringify(session), 'application/json')}><Icon name="download" size={18} />Export JSON</button>
            <button className="btn secondary" onClick={() => download(`${session.id}.csv`, sessionToCsv(session), 'text/csv')}><Icon name="download" size={18} />Export CSV</button>
          </div>
        </div>
      </section>

      <div className="disclaimer"><Icon name="info" size={14} />Tracked from a single phone video. Speeds and landing spots are estimates.</div>
      {session.id === 'demo-real' && (
        <div className="disclaimer" data-testid="real-demo-note">
          On this clip RallyTrack follows the ball in about 7 of 10 labelled frames and finds about half of the labelled
          bounces, so some shots are missed or split. Shown as analysed, with no hand corrections.
        </div>
      )}
      <div className="disclaimer">
        Session: {summary.rallies} rallies · {summary.shots} shots · top {fmtSpeed(summary.topSpeed, mph)} {unit} · longest rally {summary.longest} shots · detector: {session.analysis.detector}
      </div>
    </>
  );
}

function Credit({ c }: { c: NonNullable<Session['credit']> }) {
  return (
    <div className="credit" data-testid="credit">
      <span>{c.text}</span>
      <a href={c.url} target="_blank" rel="noreferrer">Source</a>
      <a href={c.licenseUrl} target="_blank" rel="noreferrer">{c.license}</a>
    </div>
  );
}

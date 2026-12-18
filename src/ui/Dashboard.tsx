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
import { Landings } from './Landings';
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
  const newest = rally?.shots.filter((s) => s.landing && s.t <= t).slice(-1)[0]?.landing;
  const landingRallies = showAll ? session.rallies : rally ? [rally] : [];
  const needsVideo = session.source === 'upload' && !videoUrl;

  return (
    <>
      <div className="versus">
        <div className="name" style={{ color: pa?.color }}>{pa?.name}</div>
        <div className="vs">VS</div>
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

      <div className="timeline">
        <div className="track">
          {session.rallies.map((r, i) => (
            <div
              key={r.id}
              className={`seg-mark ${i === rallyIdx ? 'active' : ''}`}
              style={{ left: `${(r.start / (duration || 1)) * 100}%`, width: `${Math.max(((r.end - r.start) / (duration || 1)) * 100, 0.6)}%` }}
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
        <button className="chip-btn" disabled={rallyIdx <= 0} onClick={() => goRally(rallyIdx - 1)}>‹ Prev</button>
        <button className="chip-btn" aria-pressed={outline} onClick={() => setOutline((o) => !o)}>Table outline</button>
        <button className="chip-btn" disabled={rallyIdx >= session.rallies.length - 1} onClick={() => goRally(rallyIdx + 1)}>Next ›</button>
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

      <div style={{ padding: '0 12px 12px' }}>
        <Score session={session} rally={rally} />
      </div>

      <div className="panels">
        <div>
          {st.perPlayer.map((pp) => (
            <div className="card player-card" key={pp.player.id} data-testid={`player-${pp.player.side}`}>
              <div className="pname" style={{ color: pp.player.color }}>{pp.player.name}</div>
              <div className="row">
                <div><div className="label">Shots</div><div className="num tnum">{pp.shots}</div></div>
                <div><div className="label">Top speed</div><div className="num tnum">{fmtSpeed(pp.topSpeed, mph)}<small>{unit}</small></div></div>
              </div>
            </div>
          ))}
        </div>
        <div className="card landings" data-testid="landings">
          <div className="label">Landings</div>
          <Landings rallies={landingRallies} players={session.players} newest={newest} />
          <div className="seg" role="group" aria-label="Landing scope">
            <button aria-pressed={!showAll} onClick={() => setShowAll(false)}>This rally</button>
            <button aria-pressed={showAll} onClick={() => setShowAll(true)}>All rallies</button>
          </div>
        </div>
      </div>

      <div style={{ padding: '0 12px 12px' }}>
        <Technique session={session} video={videoBlob} rally={rally} onSeek={seek} />
      </div>

      <div className="disclaimer">Tracked from a single phone video. Speeds and landing spots are estimates.</div>
      <div className="disclaimer">
        Session: {summary.rallies} rallies · {summary.shots} shots · top {fmtSpeed(summary.topSpeed, mph)} {unit} · longest rally {summary.longest} shots · detector: {session.analysis.detector}
      </div>
      <div className="btn-row" style={{ padding: '0 12px' }}>
        <button className="btn secondary" onClick={() => download(`${session.id}.json`, JSON.stringify(session), 'application/json')}>Export JSON</button>
        <button className="btn secondary" onClick={() => download(`${session.id}.csv`, sessionToCsv(session), 'text/csv')}>Export CSV</button>
      </div>

      {comments.length > 0 && (
        <ul className="comments">{comments.map((c, i) => <li key={i}>{c}</li>)}</ul>
      )}
      <input
        className="comment"
        placeholder="Add comment…"
        value={draft}
        aria-label="Add comment"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && draft.trim()) {
            const next = [...comments, `${fmtRallyTime(t)}s — ${draft.trim()}`];
            setComments(next);
            localStorage.setItem(`rt-comments-${session.id}`, JSON.stringify(next));
            setDraft('');
          }
        }}
      />
    </>
  );
}

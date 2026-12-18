import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { analyzeTrack } from '../core/analyze';
import type { Calibration, Player, Session, TrackPoint } from '../core/types';
import { makePlayers, useStore } from '../state/store';
import { fileFingerprint, findByHash, getVideoBlob } from '../storage';
import { analyzeVideo, grabFrame, isBlackCanvas, loadVideo, probeVideo, type AnalyzeProgress, type VideoProbe } from '../vision/videoAnalysis';
import { Calibrator } from './Calibrator';
import { Icon, Stepper, Tile } from './Icon';

type Stage = 'pick' | 'calibrate' | 'analyzing' | 'paused' | 'error';

export default function UploadFlow() {
  const settings = useStore((s) => s.settings);
  const persist = useStore((s) => s.persist);
  const open = useStore((s) => s.open);
  const [stage, setStage] = useState<Stage>('pick');
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState<string>('');
  const [probe, setProbe] = useState<VideoProbe | null>(null);
  const [hash, setHash] = useState('');
  const [existing, setExisting] = useState<Session | undefined>();
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const [scrub, setScrub] = useState(0);
  const [trim, setTrim] = useState<[number, number]>([0, 0]);
  const [frame, setFrame] = useState<HTMLCanvasElement | null>(null);
  const [cal, setCal] = useState<Calibration | null>(null);
  const [progress, setProgress] = useState<AnalyzeProgress | null>(null);
  const [partial, setPartial] = useState<TrackPoint[]>([]);
  const [processedUntil, setProcessedUntil] = useState(0);
  const [names, setNames] = useState<[string, string]>(settings.names);
  const players: Player[] = useMemo(() => makePlayers(names), [names]);
  const videoEl = useRef<HTMLVideoElement | null>(null);
  const abort = useRef<AbortController | null>(null);
  const [blackFrame, setBlackFrame] = useState(false);

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const pickFile = useCallback(async (f: File) => {
    setError('');
    try {
      const u = URL.createObjectURL(f);
      const pr = await probeVideo(u);
      if (!isFinite(pr.duration) || !pr.width) throw new Error('Could not read the video duration or size.');
      setFile(f);
      setUrl(u);
      setProbe(pr);
      setTrim([0, pr.duration]);
      const h = await fileFingerprint(f);
      setHash(h);
      setExisting(await findByHash(h));
      const v = await loadVideo(u);
      videoEl.current = v;
      await drawFrame(v, 0);
      setStage('calibrate');
    } catch (e) {
      setError((e as Error).message);
      setStage('error');
    }
  }, []);

  async function drawFrame(v: HTMLVideoElement, t: number) {
    const c = await grabFrame(v, t);
    setBlackFrame(isBlackCanvas(c));
    setFrame(c);
  }

  const onScrub = async (t: number) => {
    setScrub(t);
    if (videoEl.current) await drawFrame(videoEl.current, t);
  };

  const buildSession = useCallback(
    (track: TrackPoint[], c: Calibration, until: number, complete: boolean, prog: AnalyzeProgress | null): Session => {
      const { events, rallies } = analyzeTrack(track, [c], players);
      return {
        id: crypto.randomUUID(),
        schemaVersion: 1,
        source: 'upload',
        title: file?.name ?? 'Uploaded video',
        createdAt: Date.now(),
        fileHash: hash,
        durationSec: probe?.duration,
        calibrations: [c],
        players,
        ballTrack: track,
        events,
        rallies,
        status: complete ? 'complete' : 'partial',
        processedUntil: until,
        analysis: { detector: 'classical', fpsAnalysed: prog?.framesPerSec, skippedFrames: prog?.skippedFrames },
      };
    },
    [players, file, hash, probe],
  );

  const run = useCallback(
    async (c: Calibration, startAt: number, seed: TrackPoint[]) => {
      if (!file || !probe) return;
      setStage('analyzing');
      abort.current = new AbortController();
      let lastProg: AnalyzeProgress | null = null;
      try {
        const res = await analyzeVideo({
          url,
          calibration: c,
          startAt,
          endAt: trim[1],
          seedTrack: seed,
          analysisWidth: settings.analysisWidth,
          playbackRate: settings.playbackRate,
          mode: settings.exact ? 'exact' : 'auto',
          blob: file,
          signal: abort.current.signal,
          onProgress: (p) => { lastProg = p; setProgress(p); },
          onPartial: (t, until) => { setPartial(t); setProcessedUntil(until); },
        });
        setPartial(res.track);
        setProcessedUntil(res.processedUntil);
        if (res.completed) {
          const s = buildSession(res.track, c, res.processedUntil, true, lastProg);
          const saved = await persist(s, file);
          open(saved, file);
        } else setStage('paused');
      } catch (e) {
        setError((e as Error).message);
        setStage('error');
      }
    },
    [file, probe, url, trim, settings, buildSession, persist, open],
  );

  const partialAnalysis = useMemo(
    () => (cal && partial.length > 8 ? analyzeTrack(partial, [cal], players) : { events: [], rallies: [] }),
    [partial, cal, players],
  );

  const confirmCalibration = (corners: Calibration['corners']) => {
    if (!probe || !frame) return;
    const k = probe.width / frame.width;
    const c: Calibration = {
      fromT: 0,
      corners: corners.map((p) => ({ x: p.x * k, y: p.y * k })) as Calibration['corners'],
      fovDeg: settings.fovDeg,
      imageW: probe.width,
      imageH: probe.height,
    };
    setCal(c);
    setPartial([]);
    void run(c, trim[0], []);
  };

  return (
    <div className="page">
      <h2 className="display">Analyse a video</h2>
      <Stepper steps={['Video', 'Corners', 'Analyse', 'Results']} current={stage === 'pick' || stage === 'error' ? 0 : stage === 'calibrate' ? 1 : 2} />

      {stage === 'pick' && (
        <>
          <label
            className={`drop ${over ? 'over' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) void pickFile(f); }}
            style={{ cursor: 'pointer' }}
          >
            <span className="drop-icon"><Icon name="upload" size={30} /></span>
            <div className="drop-title">Choose a video or drop it here</div>
            <div style={{ fontSize: 13 }}>MP4 / MOV (H.264) / WebM · analysed on this device</div>
            <input data-testid="file-input" type="file" accept="video/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) void pickFile(f); }} />
          </label>
          <ul className="checklist">
            <li><Icon name="check" size={18} />Fixed camera (tripod) that sees the whole table</li>
            <li><Icon name="check" size={18} />60 fps or slow-motion gives the best speeds</li>
            <li><Icon name="check" size={18} />Good light, and players fully in the picture for technique tips</li>
          </ul>
        </>
      )}

      {stage === 'error' && (
        <>
          <div className="notice error">{error}</div>
          <button className="btn secondary" onClick={() => { setStage('pick'); setError(''); }}>Try another file</button>
        </>
      )}

      {stage === 'calibrate' && probe && frame && (
        <>
          {existing && (
            <div className="notice">
              This video was analysed before ({existing.rallies.length} rallies).{' '}
              <button className="chip-btn" onClick={async () => open(existing, await getVideoBlob(existing.videoBlobKey) ?? file ?? undefined)}>Open previous results</button>
            </div>
          )}
          <div className="info-chips">
            <span><Icon name="film" size={14} />{file?.name}</span>
            <span>{probe.width}×{probe.height}</span>
            <span><Icon name="clock" size={14} />{probe.duration.toFixed(1)} s</span>
          </div>
          <div className="notice"><Icon name="corners" size={18} /><span>Move the slider to a frame where the whole table is visible, then tap its 4 corners.</span></div>
          <div className="field">
            <label className="label">Frame: {scrub.toFixed(1)} s</label>
            <input type="range" min={0} max={probe.duration} step={0.1} value={scrub} onChange={(e) => void onScrub(parseFloat(e.target.value))} />
          </div>
          {blackFrame && <div className="notice warn">This frame looks black. Move the Frame slider to a moment where the table is visible. If every frame is black, the browser could not decode this video: re-export it as H.264 MP4 and try again.</div>}
          <Calibrator frame={frame} fovDeg={settings.fovDeg} onConfirm={confirmCalibration} />
          <div className="field">
            <label className="label">Trim (seconds): analyse from / to</label>
            <div className="pair">
              <input type="number" min={0} max={probe.duration} step={0.1} value={trim[0]} onChange={(e) => setTrim([parseFloat(e.target.value) || 0, trim[1]])} aria-label="Trim start" />
              <input type="number" min={0} max={probe.duration} step={0.1} value={trim[1]} onChange={(e) => setTrim([trim[0], parseFloat(e.target.value) || probe.duration])} aria-label="Trim end" />
            </div>
          </div>
          <div className="field">
            <label className="label">Players (A = end you tap first)</label>
            <div className="pair">
              <input type="text" value={names[0]} onChange={(e) => setNames([e.target.value, names[1]])} aria-label="Player A" style={{ borderColor: '#8fd0f2' }} />
              <input type="text" value={names[1]} onChange={(e) => setNames([names[0], e.target.value])} aria-label="Player B" style={{ borderColor: '#e8a97e' }} />
            </div>
          </div>
        </>
      )}

      {(stage === 'analyzing' || stage === 'paused') && probe && (
        <>
          {(() => {
            const done = progress?.t ?? processedUntil;
            const total = progress?.duration || trim[1] || 1;
            const pct = Math.min(100, (done / total) * 100);
            const R = 72;
            const C = 2 * Math.PI * R;
            const shots = partialAnalysis.rallies.reduce((n, r) => n + r.shots.length, 0);
            const sp = partialAnalysis.rallies.flatMap((r) => r.shots.map((x) => x.speedKmh)).filter((v): v is number => v !== null);
            return (
              <>
                <div className="ring-wrap">
                  <div className="ring-prog" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label="Analysis progress">
                    <svg viewBox="0 0 168 168" aria-hidden="true">
                      <circle cx="84" cy="84" r={R} fill="none" stroke="#1b2230" strokeWidth="12" />
                      <circle cx="84" cy="84" r={R} fill="none" stroke={stage === 'paused' ? '#8691a1' : '#E8A97E'} strokeWidth="12" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - pct / 100)} style={{ transition: 'stroke-dashoffset .3s' }} />
                    </svg>
                    <div className="ring-txt"><b className="tnum">{Math.round(pct)}%</b><span>{stage === 'analyzing' ? 'Analysing…' : 'Paused'}</span></div>
                  </div>
                </div>
                <div className="progress" aria-hidden="true"><div style={{ width: `${pct}%` }} data-testid="progress-bar" /></div>
                <div style={{ fontSize: 13, color: 'var(--muted)', textAlign: 'center' }} data-testid="progress-text">
                  {done.toFixed(1)} / {total.toFixed(1)} s · {progress?.framesPerSec.toFixed(0) ?? 0} frames/s
                  {progress && progress.etaSec > 0 ? ` · ~${Math.ceil(progress.etaSec)} s left` : ''}
                  {progress?.skippedFrames ? ` · ${progress.skippedFrames} frames skipped by the browser decoder (try a lower playback rate)` : ''}
                </div>
                <div className="tiles" data-testid="partial-summary">
                  <Tile icon="chart" label="Rallies" value={partialAnalysis.rallies.length} />
                  <Tile icon="target" label="Shots" value={shots} />
                  <Tile icon="bolt" label="Top" value={sp.length ? Math.round(Math.max(...sp) * (settings.mph ? 0.621371 : 1)) : '–'} unit={settings.mph ? 'mph' : 'km/h'} />
                </div>
                <div className="muted" style={{ textAlign: 'center' }}>So far: {partialAnalysis.rallies.length} rallies · {shots} shots · {partial.length} ball points tracked</div>
              </>
            );
          })()}
          {stage === 'analyzing' && <div className="notice warn"><Icon name="info" size={18} /><span>Keep this tab in the foreground: browsers slow down hidden tabs.</span></div>}
          {partialAnalysis.rallies.length > 0 && (
            <ul className="rally-list">
              {partialAnalysis.rallies.slice(-5).map((r) => (
                <li key={r.id}><b>Rally {r.id}</b><span>{r.shots.length} shots · {(r.end - r.start).toFixed(1)} s</span></li>
              ))}
            </ul>
          )}
          <div className="btn-row">
            {stage === 'analyzing' && <button className="btn secondary" data-testid="pause" onClick={() => abort.current?.abort()}><Icon name="pause" size={18} />Pause</button>}
            {stage === 'paused' && cal && (
              <>
                <button className="btn accent" data-testid="resume" onClick={() => void run(cal, processedUntil, partial)}><Icon name="play" size={18} />Resume</button>
                <button
                  className="btn secondary"
                  onClick={async () => {
                    if (!file) return;
                    const s = buildSession(partial, cal, processedUntil, false, progress);
                    const saved = await persist(s, file);
                    open(saved, file);
                  }}
                >Save partial &amp; view</button>
              </>
            )}
            <button className="btn danger" onClick={() => { abort.current?.abort(); setStage('pick'); setProgress(null); setPartial([]); }}>Cancel</button>
          </div>
        </>
      )}
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { analyzeTrack } from '../core/analyze';
import type { Calibration, Player, Session, TrackPoint } from '../core/types';
import { makePlayers, useStore } from '../state/store';
import { fileFingerprint, findByHash, getVideoBlob } from '../storage';
import { analyzeVideo, grabFrame, isBlackCanvas, loadVideo, probeVideo, type AnalyzeProgress, type VideoProbe } from '../vision/videoAnalysis';
import { Calibrator } from './Calibrator';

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

      {stage === 'pick' && (
        <>
          <label
            className={`drop ${over ? 'over' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) void pickFile(f); }}
            style={{ display: 'block', cursor: 'pointer' }}
          >
            <div style={{ fontSize: 16, color: 'var(--text)', marginBottom: 6 }}>Choose a video or drop it here</div>
            <div style={{ fontSize: 13 }}>MP4 / MOV (H.264) / WebM · fixed camera, whole table visible · 60 fps+ is best, slow-motion clips work great</div>
            <input data-testid="file-input" type="file" accept="video/*" style={{ marginTop: 12 }} onChange={(e) => { const f = e.target.files?.[0]; if (f) void pickFile(f); }} />
          </label>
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
          <div className="notice">
            {file?.name} · {probe.width}×{probe.height} · {probe.duration.toFixed(1)} s. Scrub to a frame where the whole table is visible, then tap its 4 corners.
          </div>
          <div className="field">
            <label className="label">Frame: {scrub.toFixed(1)} s</label>
            <input type="range" min={0} max={probe.duration} step={0.1} value={scrub} onChange={(e) => void onScrub(parseFloat(e.target.value))} />
          </div>
          {blackFrame && <div className="notice warn">This frame looks black. Move the Frame slider to a moment where the table is visible. If every frame is black, the browser could not decode this video: re-export it as H.264 MP4 and try again.</div>}
          <Calibrator frame={frame} fovDeg={settings.fovDeg} onConfirm={confirmCalibration} />
          <div className="field">
            <label className="label">Trim (seconds): analyse from / to</label>
            <div className="btn-row" style={{ margin: 0 }}>
              <input type="number" min={0} max={probe.duration} step={0.1} value={trim[0]} onChange={(e) => setTrim([parseFloat(e.target.value) || 0, trim[1]])} aria-label="Trim start" />
              <input type="number" min={0} max={probe.duration} step={0.1} value={trim[1]} onChange={(e) => setTrim([trim[0], parseFloat(e.target.value) || probe.duration])} aria-label="Trim end" />
            </div>
          </div>
          <div className="field">
            <label className="label">Players (A = end you tap first)</label>
            <input type="text" value={names[0]} onChange={(e) => setNames([e.target.value, names[1]])} aria-label="Player A" />
            <input type="text" value={names[1]} onChange={(e) => setNames([names[0], e.target.value])} aria-label="Player B" />
          </div>
        </>
      )}

      {(stage === 'analyzing' || stage === 'paused') && probe && (
        <>
          <div className="label">{stage === 'analyzing' ? 'Analysing…' : 'Paused'}</div>
          <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(((progress?.t ?? 0) / (progress?.duration || 1)) * 100)}>
            <div style={{ width: `${Math.min(100, ((progress?.t ?? processedUntil) / (progress?.duration || trim[1] || 1)) * 100)}%` }} data-testid="progress-bar" />
          </div>
          <div style={{ fontSize: 13, color: 'var(--muted)' }} data-testid="progress-text">
            {(progress?.t ?? processedUntil).toFixed(1)} / {(progress?.duration ?? trim[1]).toFixed(1)} s · {progress?.framesPerSec.toFixed(0) ?? 0} frames/s
            {progress && progress.etaSec > 0 ? ` · ~${Math.ceil(progress.etaSec)} s left` : ''}
            {progress?.skippedFrames ? ` · ${progress.skippedFrames} frames skipped by the browser decoder (try a lower playback rate)` : ''}
          </div>
          <div className="notice warn">Keep this tab in the foreground: browsers slow down hidden tabs.</div>
          <div className="notice" data-testid="partial-summary">
            So far: {partialAnalysis.rallies.length} rallies · {partialAnalysis.rallies.reduce((n, r) => n + r.shots.length, 0)} shots · {partial.length} ball points tracked
          </div>
          {partialAnalysis.rallies.length > 0 && (
            <ul className="rally-list">
              {partialAnalysis.rallies.slice(-5).map((r) => (
                <li key={r.id}>Rally {r.id}: {r.shots.length} shots, {(r.end - r.start).toFixed(1)} s</li>
              ))}
            </ul>
          )}
          <div className="btn-row">
            {stage === 'analyzing' && <button className="btn secondary" data-testid="pause" onClick={() => abort.current?.abort()}>Pause</button>}
            {stage === 'paused' && cal && (
              <>
                <button className="btn" data-testid="resume" onClick={() => void run(cal, processedUntil, partial)}>Resume</button>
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

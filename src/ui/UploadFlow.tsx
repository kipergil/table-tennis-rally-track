import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { analyzeTrack } from '../core/analyze';
import type { Calibration, Player, Session } from '../core/types';
import { makePlayers, useStore } from '../state/store';
import { fileFingerprint, findByHash, getVideoBlob } from '../storage';
import { grabFrame, isBlackCanvas, loadVideo, probeVideo, type VideoProbe } from '../vision/videoAnalysis';
import { jobPercent, useJob } from '../state/job';
import { Calibrator } from './Calibrator';
import { Icon, Stepper, Tile } from './Icon';

type Stage = 'pick' | 'calibrate' | 'error';

export default function UploadFlow() {
  const settings = useStore((s) => s.settings);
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
  const [names, setNames] = useState<[string, string]>(settings.names);
  const players: Player[] = useMemo(() => makePlayers(names), [names]);
  const videoEl = useRef<HTMLVideoElement | null>(null);
  const [blackFrame, setBlackFrame] = useState(false);
  const job = useJob((x) => x.job);
  const { start, pause, resume, cancel, savePartial } = useJob.getState();
  const owned = useRef(false);

  useEffect(() => () => { if (url && !owned.current) URL.revokeObjectURL(url); }, [url]);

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

  const partial = job?.partial ?? [];
  const partialAnalysis = useMemo(
    () => (job && job.partial.length > 8 ? analyzeTrack(job.partial, [job.cal], job.players) : { events: [], rallies: [] }),
    [job?.partial, job?.cal, job?.players],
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
    if (!file) return;
    owned.current = true;
    start({ file, url, hash, probe, cal: c, players, trim });
    setStage('pick');
  };

  return (
    <div className="page">
      <h2 className="display">Analyse a video</h2>
      <Stepper steps={['Video', 'Corners', 'Analyse', 'Results']} current={job ? 2 : stage === 'calibrate' ? 1 : 0} />

      {!job && stage === 'pick' && (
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

      {!job && stage === 'error' && (
        <>
          <div className="notice error">{error}</div>
          <button className="btn secondary" onClick={() => { setStage('pick'); setError(''); }}>Try another file</button>
        </>
      )}

      {!job && stage === 'calibrate' && probe && frame && (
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

      {job && (
        <>
          {(() => {
            const progress = job.progress;
            const done = progress?.t ?? job.processedUntil;
            const total = progress?.duration || job.trim[1] || 1;
            const pct = jobPercent(job);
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
                      <circle cx="84" cy="84" r={R} fill="none" stroke={job.stage === 'analyzing' ? '#E8A97E' : '#8691a1'} strokeWidth="12" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - pct / 100)} style={{ transition: 'stroke-dashoffset .3s' }} />
                    </svg>
                    <div className="ring-txt"><b className="tnum">{Math.round(pct)}%</b><span>{job.stage === 'analyzing' ? 'Analysing…' : job.stage === 'paused' ? 'Paused' : 'Stopped'}</span></div>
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
          <div className="info-chips"><span><Icon name="film" size={14} />{job.file.name}</span></div>
          {job.stage === 'error' && <div className="notice error">{job.error}</div>}
          {job.stage === 'analyzing' && (
            <div className="notice ok" data-testid="background-note">
              <Icon name="info" size={18} />
              <span>Analysis runs in the background: you can open other screens, and you will get a message when it is done. Keep this browser tab open and visible, because browsers slow down hidden tabs.</span>
            </div>
          )}
          {partialAnalysis.rallies.length > 0 && (
            <ul className="rally-list">
              {partialAnalysis.rallies.slice(-5).map((r) => (
                <li key={r.id}><b>Rally {r.id}</b><span>{r.shots.length} shots · {(r.end - r.start).toFixed(1)} s</span></li>
              ))}
            </ul>
          )}
          <div className="btn-row">
            {job.stage === 'analyzing' && <button className="btn secondary" data-testid="pause" onClick={pause}><Icon name="pause" size={18} />Pause</button>}
            {job.stage !== 'analyzing' && (
              <>
                <button className="btn accent" data-testid="resume" onClick={resume}><Icon name="play" size={18} />Resume</button>
                <button className="btn secondary" onClick={() => void savePartial()}>Save partial &amp; view</button>
              </>
            )}
            <button className="btn danger" onClick={() => { cancel(); owned.current = false; setStage('pick'); setFile(null); }}>Cancel</button>
          </div>
        </>
      )}
    </div>
  );
}

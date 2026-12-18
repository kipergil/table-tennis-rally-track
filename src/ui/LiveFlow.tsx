import { useEffect, useMemo, useRef, useState } from 'react';
import { analyzeTrack } from '../core/analyze';
import type { Calibration, Session, TrackPoint } from '../core/types';
import { makePlayers, useStore } from '../state/store';
import { fmtSpeed } from '../state/stats';
import { FrameAnalyzer } from '../vision/frameAnalyzer';
import { Calibrator } from './Calibrator';
import { Icon, Stepper, Tile } from './Icon';

type Stage = 'start' | 'preview' | 'calibrate' | 'ready' | 'running' | 'saving' | 'error';

export default function LiveFlow() {
  const settings = useStore((s) => s.settings);
  const persist = useStore((s) => s.persist);
  const open = useStore((s) => s.open);
  const [stage, setStage] = useState<Stage>('start');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [frame, setFrame] = useState<HTMLCanvasElement | null>(null);
  const [cal, setCal] = useState<Calibration | null>(null);
  const [stats, setStats] = useState({ rallies: 0, shots: 0, top: null as number | null, last: null as number | null });
  const [dbg, setDbg] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const analyzer = useRef<FrameAnalyzer | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const wake = useRef<{ release: () => Promise<void> } | null>(null);
  const stopFlag = useRef(false);
  const timer = useRef<number>(0);
  const players = useMemo(() => makePlayers(settings.names), [settings.names]);

  useEffect(() => () => {
    stopFlag.current = true;
    window.clearInterval(timer.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    analyzer.current?.dispose();
    void wake.current?.release();
  }, []);

  async function startCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60 } },
        audio: false,
      });
      streamRef.current = stream;
      const v = videoRef.current!;
      v.srcObject = stream;
      await v.play();
      const s = stream.getVideoTracks()[0].getSettings();
      setInfo(`${s.width}×${s.height} @ ${s.frameRate ?? '?'} fps`);
      setStage('preview');
    } catch (e) {
      const err = e as DOMException;
      setError(
        err.name === 'NotAllowedError'
          ? 'Camera permission was denied. Allow camera access in your browser settings and try again.'
          : err.name === 'NotFoundError'
            ? 'No camera was found on this device.'
            : `Could not start the camera: ${err.message}`,
      );
      setStage('error');
    }
  }

  function grabFrame() {
    const v = videoRef.current!;
    const c = document.createElement('canvas');
    c.width = Math.min(v.videoWidth, 1280);
    c.height = Math.round((c.width * v.videoHeight) / v.videoWidth);
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
    setFrame(c);
    setStage('calibrate');
  }

  function confirmCal(corners: Calibration['corners']) {
    const v = videoRef.current!;
    const k = v.videoWidth / frame!.width;
    setCal({
      fromT: 0,
      corners: corners.map((p) => ({ x: p.x * k, y: p.y * k })) as Calibration['corners'],
      fovDeg: settings.fovDeg,
      imageW: v.videoWidth,
      imageH: v.videoHeight,
    });
    setStage('ready');
  }

  async function startRun() {
    if (!cal || !streamRef.current) return;
    const v = videoRef.current!;
    stopFlag.current = false;
    const a = new FrameAnalyzer(cal, { analysisWidth: settings.analysisWidth, dropWhenBusy: true });
    analyzer.current = a;
    try {
      const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
      wake.current = (await nav.wakeLock?.request('screen')) ?? null;
    } catch { /* optional */ }

    chunks.current = [];
    const mime = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
    if (mime) {
      const r = new MediaRecorder(streamRef.current, { mimeType: mime });
      r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      r.start(1000);
      recorder.current = r;
    }

    let t0: number | null = null;
    let frames = 0;
    const wall0 = performance.now();
    const onFrame = (now: number, meta: VideoFrameCallbackMetadata) => {
      if (stopFlag.current) return;
      const ts = (meta.captureTime ?? now) / 1000;
      if (t0 === null) t0 = ts;
      frames++;
      void a.push(v, ts - t0);
      v.requestVideoFrameCallback(onFrame);
    };
    v.requestVideoFrameCallback(onFrame);
    setStage('running');

    timer.current = window.setInterval(() => {
      const tail = a.track.filter((p) => p.t > (a.track.at(-1)?.t ?? 0) - 90);
      const res = analyzeTrack(tail, [cal], players);
      const shots = res.rallies.flatMap((r) => r.shots);
      const sp = shots.map((s) => s.speedKmh).filter((x): x is number => x !== null);
      setStats({ rallies: res.rallies.length, shots: shots.length, top: sp.length ? Math.max(...sp) : null, last: sp.at(-1) ?? null });
      const el = (performance.now() - wall0) / 1000;
      setDbg(`${(frames / el).toFixed(0)} fps in · ${a.lastInferMs.toFixed(0)} ms/frame · dropped ${a.framesDropped} · pts ${a.track.length}`);
    }, 700);
  }

  async function stopRun() {
    stopFlag.current = true;
    window.clearInterval(timer.current);
    setStage('saving');
    const a = analyzer.current!;
    await a.flush();
    const track: TrackPoint[] = [...a.track];
    const blob = await new Promise<Blob | null>((resolve) => {
      const r = recorder.current;
      if (!r || r.state === 'inactive') return resolve(null);
      r.onstop = () => resolve(new Blob(chunks.current, { type: r.mimeType }));
      r.stop();
    });
    a.dispose();
    void wake.current?.release();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    const { events, rallies } = analyzeTrack(track, [cal!], players);
    const s: Session = {
      id: crypto.randomUUID(),
      schemaVersion: 1,
      source: 'live',
      title: `Live ${new Date().toLocaleString()}`,
      createdAt: Date.now(),
      durationSec: track.at(-1)?.t,
      calibrations: [cal!],
      players,
      ballTrack: track,
      events,
      rallies,
      status: 'complete',
      analysis: { detector: 'classical', skippedFrames: a.framesDropped },
    };
    const saved = await persist(s, blob);
    open(saved, blob ?? undefined);
  }

  const mph = settings.mph;
  return (
    <div className="page">
      <h2 className="display">Live camera</h2>
      <Stepper steps={['Camera', 'Corners', 'Record', 'Results']} current={stage === 'start' || stage === 'error' || stage === 'preview' ? 0 : stage === 'calibrate' ? 1 : 2} />
      {stage === 'start' && (
        <>
          <div className="card">
            <div className="label" style={{ marginBottom: 8 }}>Before you start</div>
            <ul className="checklist" style={{ margin: 0 }}>
              <li><Icon name="check" size={18} />Phone on a tripod, in landscape, slightly above the table</li>
              <li><Icon name="check" size={18} />Both players and the whole table in view</li>
              <li><Icon name="check" size={18} />60 fps if your phone offers it; good, even light</li>
              <li><Icon name="check" size={18} />The video never leaves your device</li>
            </ul>
          </div>
          <div className="btn-row"><button className="btn accent big block" data-testid="start-camera" onClick={() => void startCamera()}><Icon name="camera" />Start camera</button></div>
        </>
      )}
      {stage === 'error' && (
        <>
          <div className="notice error">{error}</div>
          <button className="btn secondary" onClick={() => setStage('start')}>Back</button>
        </>
      )}
      <div className="live-wrap" style={{ display: ['preview', 'ready', 'running'].includes(stage) ? 'block' : 'none' }}>
        <video ref={videoRef} className="live-video" playsInline muted />
        {stage === 'running' && <span className="rec"><i />REC</span>}
      </div>
      {stage === 'preview' && (
        <>
          <div className="info-chips"><span><Icon name="camera" size={14} />{info}</span></div>
          <div className="btn-row"><button className="btn accent big block" data-testid="calibrate" onClick={grabFrame}><Icon name="corners" />Calibrate table</button></div>
        </>
      )}
      {stage === 'calibrate' && frame && <Calibrator frame={frame} fovDeg={settings.fovDeg} onConfirm={confirmCal} />}
      {stage === 'ready' && (
        <div className="btn-row">
          <button className="btn accent big" data-testid="start-run" onClick={() => void startRun()}><Icon name="play" />Start analysing &amp; recording</button>
          <button className="btn secondary big" onClick={() => setStage('preview')}><Icon name="refresh" />Recalibrate</button>
        </div>
      )}
      {stage === 'running' && (
        <>
          <div className="tiles">
            <Tile icon="chart" label="Rallies" value={stats.rallies} />
            <Tile icon="target" label="Shots" value={stats.shots} />
            <Tile icon="bolt" label="Last" value={fmtSpeed(stats.last, mph)} unit={mph ? 'mph' : 'km/h'} accent="var(--a)" />
            <Tile icon="trophy" label="Top" value={fmtSpeed(stats.top, mph)} unit={mph ? 'mph' : 'km/h'} accent="var(--b)" />
          </div>
          <div className="muted" style={{ fontSize: 12 }}>{dbg}</div>
          <div className="btn-row"><button className="btn danger big block" data-testid="stop-run" onClick={() => void stopRun()}><Icon name="stop" />Stop &amp; save</button></div>
        </>
      )}
      {stage === 'saving' && <div className="notice ok"><Icon name="check" size={18} /><span>Finishing analysis and saving…</span></div>}
    </div>
  );
}

/**
 * The video analysis job lives here, outside any screen, so it keeps running while the user moves around the app.
 * When it finishes the session is saved and a toast offers to open the results.
 */
import { create } from 'zustand';
import { analyzeTrack } from '../core/analyze';
import type { Calibration, Player, Session, TrackPoint } from '../core/types';
import { analyzeVideo, type AnalyzeProgress, type VideoProbe } from '../vision/videoAnalysis';
import { useStore } from './store';
import { useToasts } from './toast';

export interface AnalysisJob {
  file: File;
  url: string;
  hash: string;
  probe: VideoProbe;
  cal: Calibration;
  players: Player[];
  trim: [number, number];
  stage: 'analyzing' | 'paused' | 'error';
  progress: AnalyzeProgress | null;
  partial: TrackPoint[];
  processedUntil: number;
  error?: string;
}

interface JobState {
  job?: AnalysisJob;
  start: (j: Omit<AnalysisJob, 'stage' | 'progress' | 'partial' | 'processedUntil'>) => void;
  pause: () => void;
  resume: () => void;
  cancel: () => void;
  savePartial: () => Promise<void>;
}

let controller: AbortController | null = null;

function buildSession(j: AnalysisJob, track: TrackPoint[], until: number, complete: boolean): Session {
  const { events, rallies } = analyzeTrack(track, [j.cal], j.players);
  return {
    id: crypto.randomUUID(),
    schemaVersion: 1,
    source: 'upload',
    title: j.file.name,
    createdAt: Date.now(),
    fileHash: j.hash,
    durationSec: j.probe.duration,
    calibrations: [j.cal],
    players: j.players,
    ballTrack: track,
    events,
    rallies,
    status: complete ? 'complete' : 'partial',
    processedUntil: until,
    analysis: { detector: 'classical', fpsAnalysed: j.progress?.framesPerSec, skippedFrames: j.progress?.skippedFrames },
  };
}

/** Save, then open the results if the user is waiting on the upload screen, otherwise offer them in a toast. */
async function finish(j: AnalysisJob, track: TrackPoint[], until: number, complete: boolean) {
  const app = useStore.getState();
  const saved = await app.persist(buildSession(j, track, until, complete), j.file);
  useJob.setState({ job: undefined });
  URL.revokeObjectURL(j.url);
  const openIt = () => useStore.getState().open(saved, j.file);
  const n = saved.rallies.length;
  const waiting = useStore.getState().view === 'upload';
  useToasts.getState().push({
    kind: 'ok',
    title: complete ? 'Analysis complete' : 'Partial analysis saved',
    text: `${n} ${n === 1 ? 'rally' : 'rallies'} and ${saved.rallies.reduce((a, r) => a + r.shots.length, 0)} shots found.`,
    action: waiting ? undefined : { label: 'View results', run: openIt },
    ttl: waiting ? 5000 : 0,
  });
  if (waiting) openIt();
}

async function run(startAt: number, seed: TrackPoint[]) {
  const j0 = useJob.getState().job;
  if (!j0) return;
  controller = new AbortController();
  const signal = controller.signal;
  useJob.setState({ job: { ...j0, stage: 'analyzing', error: undefined } });
  const patch = (p: Partial<AnalysisJob>) => {
    const cur = useJob.getState().job;
    if (cur && !signal.aborted) useJob.setState({ job: { ...cur, ...p } });
  };
  const s = useStore.getState().settings;
  try {
    const res = await analyzeVideo({
      url: j0.url,
      calibration: j0.cal,
      startAt,
      endAt: j0.trim[1],
      seedTrack: seed,
      analysisWidth: s.analysisWidth,
      playbackRate: s.playbackRate,
      mode: s.exact ? 'exact' : 'auto',
      blob: j0.file,
      signal,
      onProgress: (p) => patch({ progress: p }),
      onPartial: (t, until) => patch({ partial: t, processedUntil: until }),
    });
    const cur = useJob.getState().job;
    if (!cur || cur.url !== j0.url) return; // cancelled meanwhile
    if (res.completed) await finish(cur, res.track, res.processedUntil, true);
    else useJob.setState({ job: { ...cur, stage: 'paused', partial: res.track, processedUntil: res.processedUntil } });
  } catch (e) {
    const cur = useJob.getState().job;
    if (!cur || cur.url !== j0.url) return;
    useJob.setState({ job: { ...cur, stage: 'error', error: (e as Error).message } });
    useToasts.getState().push({
      kind: 'error',
      title: 'Analysis stopped',
      text: (e as Error).message,
      action: { label: 'Open', run: () => useStore.getState().setView('upload') },
    });
  }
}

export const useJob = create<JobState>((set, get) => ({
  job: undefined,
  start: (j) => {
    controller?.abort();
    set({ job: { ...j, stage: 'analyzing', progress: null, partial: [], processedUntil: j.trim[0] } });
    void run(j.trim[0], []);
  },
  pause: () => controller?.abort(),
  resume: () => {
    const j = get().job;
    if (j) void run(j.processedUntil, j.partial);
  },
  cancel: () => {
    controller?.abort();
    const j = get().job;
    if (j) URL.revokeObjectURL(j.url);
    set({ job: undefined });
  },
  savePartial: async () => {
    const j = get().job;
    if (j) await finish(j, j.partial, j.processedUntil, false);
  },
}));

/** 0-100 progress of the running job. */
export function jobPercent(j: AnalysisJob): number {
  const done = j.progress?.t ?? j.processedUntil;
  const total = j.progress?.duration || j.trim[1] || 1;
  return Math.min(100, (done / total) * 100);
}

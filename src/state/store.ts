import { create } from 'zustand';
import { analyzeTrack } from '../core/analyze';
import { simulateMatch } from '../core/sim';
import type { Calibration, Player, Session, TrackPoint } from '../core/types';
import { useToasts } from './toast';
import { deleteSession, listSessions, saveSession } from '../storage';

export type View = 'home' | 'live' | 'upload' | 'replay' | 'settings' | 'guide' | 'about';

export interface Settings {
  fovDeg: number;
  mph: boolean;
  analysisWidth: number;
  playbackRate: number;
  /** exact = frame-by-frame seek stepping (slow, never skips); fast = real-time playback at 1x */
  exact: boolean;
  debug: boolean;
  names: [string, string];
}

const DEFAULT_SETTINGS: Settings = {
  fovDeg: 63,
  mph: false,
  analysisWidth: 960,
  playbackRate: 1,
  exact: false,
  debug: false,
  names: ['Blue', 'Black'],
};

function loadSettings(): Settings {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('rt-settings') ?? '{}') };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export const PLAYER_COLORS = ['#8FD0F2', '#E8A97E'];

export function makePlayers(names: [string, string]): Player[] {
  return [
    { id: 'p1', name: names[0], color: PLAYER_COLORS[0], side: 'A' },
    { id: 'p2', name: names[1], color: PLAYER_COLORS[1], side: 'B' },
  ];
}

interface State {
  view: View;
  sessions: Session[];
  current?: Session;
  /** video blob/file backing the current session (if any) */
  currentVideo?: Blob;
  settings: Settings;
  setView: (v: View) => void;
  refresh: () => Promise<void>;
  open: (s: Session, video?: Blob) => void;
  remove: (id: string) => Promise<void>;
  updateSettings: (p: Partial<Settings>) => void;
  persist: (s: Session, video?: Blob | null) => Promise<Session>;
  openDemo: () => void;
  /** null while idle; 'loading' while the real match demo downloads */
  realDemo: null | 'loading';
  openRealDemo: () => Promise<void>;
}

export const useStore = create<State>((set, get) => ({
  // ?demo opens the simulated demo at once; ?demo=real waits on Home until the clip has loaded
  view: (() => { const d = new URLSearchParams(location.search).get('demo'); return d !== null && d !== 'real' ? 'replay' : 'home'; })(),
  sessions: [],
  settings: loadSettings(),
  setView: (view) => set({ view }),
  refresh: async () => set({ sessions: await listSessions() }),
  open: (s, video) => set({ current: s, currentVideo: video, view: 'replay' }),
  remove: async (id) => {
    await deleteSession(id);
    await get().refresh();
  },
  updateSettings: (p) => {
    const settings = { ...get().settings, ...p };
    localStorage.setItem('rt-settings', JSON.stringify(settings));
    set({ settings });
  },
  persist: async (s, video) => {
    const saved = await saveSession(s, video);
    await get().refresh();
    return saved;
  },
  openDemo: () => {
    const sim = simulateMatch({ seed: 5, rallies: 3, shotsPerRally: [3, 6] });
    const players = makePlayers(get().settings.names);
    const { events, rallies } = analyzeTrack(sim.track, [sim.calibration], players);
    const s: Session = {
      id: 'demo',
      schemaVersion: 1,
      source: 'demo',
      title: 'Demo (simulated rallies)',
      createdAt: Date.now(),
      durationSec: sim.duration,
      calibrations: [sim.calibration],
      players,
      ballTrack: sim.track,
      events,
      rallies,
      status: 'complete',
      analysis: { detector: 'simulator' },
    };
    set({ current: s, currentVideo: undefined, view: 'replay' });
  },
  realDemo: null,
  openRealDemo: async () => {
    if (get().realDemo) return;
    set({ realDemo: 'loading' });
    try {
      const [meta, video] = await Promise.all([
        fetch('/demo/real-match.json').then((r) => {
          if (!r.ok) throw new Error(`demo data: HTTP ${r.status}`);
          return r.json() as Promise<RealDemo>;
        }),
        fetch('/demo/real-match.mp4').then((r) => {
          if (!r.ok) throw new Error(`demo video: HTTP ${r.status}`);
          return r.blob();
        }),
      ]);
      // the clip's players are not the user's; name them by where they stand in the picture
      const players = makePlayers(['Left', 'Right']);
      // events, rallies and speeds are computed here, by the same code as any upload
      const { events, rallies } = analyzeTrack(meta.ballTrack, [meta.calibration], players);
      const s: Session = {
        id: 'demo-real',
        schemaVersion: 1,
        source: 'demo',
        title: meta.title,
        createdAt: Date.now(),
        durationSec: meta.durationSec,
        calibrations: [meta.calibration],
        players,
        ballTrack: meta.ballTrack,
        events,
        rallies,
        status: 'complete',
        analysis: { detector: 'classical', fpsAnalysed: meta.fps },
        credit: meta.credit,
      };
      set({ current: s, currentVideo: video, view: 'replay', realDemo: null });
    } catch (e) {
      set({ realDemo: null });
      useToasts.getState().push({
        kind: 'error',
        title: 'Could not load the real match demo',
        text: `${e instanceof Error ? e.message : String(e)}. Check your connection and try again.`,
      });
    }
  },
}));

interface RealDemo {
  title: string;
  durationSec: number;
  fps: number;
  calibration: Calibration;
  ballTrack: TrackPoint[];
  credit: NonNullable<Session['credit']>;
}

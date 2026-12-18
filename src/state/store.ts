import { create } from 'zustand';
import { analyzeTrack } from '../core/analyze';
import { simulateMatch } from '../core/sim';
import type { Player, Session } from '../core/types';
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
}

export const useStore = create<State>((set, get) => ({
  view: new URLSearchParams(location.search).has('demo') ? 'replay' : 'home',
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
}));

import { lazy, Suspense, useEffect } from 'react';
import { useStore, type View } from '../state/store';
import { About } from './About';
import { Dashboard } from './Dashboard';
import { Guide } from './Guide';
import { Home } from './Home';
import { Icon, type IconName } from './Icon';
import { Settings } from './Settings';
import { Toaster } from './Toaster';
import { jobPercent, useJob } from '../state/job';

const UploadFlow = lazy(() => import('./UploadFlow'));
const LiveFlow = lazy(() => import('./LiveFlow'));

const NAV: { view: View; label: string; icon: IconName }[] = [
  { view: 'home', label: 'Home', icon: 'home' },
  { view: 'guide', label: 'Guide', icon: 'guide' },
  { view: 'about', label: 'About', icon: 'info' },
  { view: 'settings', label: 'Settings', icon: 'settings' },
];

export function App() {
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const refresh = useStore((s) => s.refresh);
  const current = useStore((s) => s.current);
  const openDemo = useStore((s) => s.openDemo);
  const openRealDemo = useStore((s) => s.openRealDemo);
  const debug = useStore((s) => s.settings.debug);

  useEffect(() => {
    void refresh();
    const demo = new URLSearchParams(location.search).get('demo');
    if (demo === 'real') void openRealDemo();
    else if (demo !== null) openDemo();
  }, [refresh, openDemo, openRealDemo]);
  useEffect(() => { window.scrollTo(0, 0); }, [view]);
  // capture flows get the whole screen: no tab bar over the calibration canvas
  const job = useJob((s) => s.job);
  const focus = view === 'live' || (view === 'upload' && !job);
  const running = job?.stage === 'analyzing';
  useEffect(() => {
    if (!running) return;
    // reloading or closing the tab would lose the analysis in progress
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [running]);

  return (
    <div className={`app ${focus ? 'focus' : ''}`}>
      <header className="topbar">
        <button className="brand" onClick={() => setView('home')} aria-label="RallyTrack start page">
          <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true"><circle cx="16" cy="16" r="15" fill="#E8A97E" /><circle cx="11" cy="11" r="3.2" fill="#0B0E13" opacity=".25" /></svg>
          <span>Rally<b>Track</b></span>
        </button>
        {job && view !== 'upload' && (
          <button className="job-pill" data-testid="job-pill" onClick={() => setView('upload')} aria-label={`Video analysis ${Math.round(jobPercent(job))}%, open`}>
            <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
              <circle cx="10" cy="10" r="8" fill="none" stroke="#1b2230" strokeWidth="3" />
              <circle cx="10" cy="10" r="8" fill="none" stroke={job.stage === 'analyzing' ? '#E8A97E' : '#8691a1'} strokeWidth="3" strokeDasharray={50.3} strokeDashoffset={50.3 * (1 - jobPercent(job) / 100)} transform="rotate(-90 10 10)" />
            </svg>
            <span className="tnum">{job.stage === 'analyzing' ? `Analysing ${Math.round(jobPercent(job))}%` : job.stage === 'paused' ? 'Analysis paused' : 'Analysis stopped'}</span>
          </button>
        )}
        {focus && (
          <button className="chip-btn" onClick={() => setView('home')}><Icon name="chevronL" size={16} />Back</button>
        )}
      </header>
      <main>
        {view === 'replay' && current ? <Dashboard key={current.id} /> : null}
        {view === 'home' && <Home />}
        {view === 'settings' && <Settings />}
        {view === 'guide' && <Guide />}
        {view === 'about' && <About />}
        <Suspense fallback={<div className="page"><div className="skeleton" /></div>}>
          {view === 'upload' && <UploadFlow />}
          {view === 'live' && <LiveFlow />}
        </Suspense>
      </main>
      {!focus && <nav className="tabbar" aria-label="Main">
        {NAV.map((n) => (
          <button key={n.view} aria-current={view === n.view} onClick={() => setView(n.view)}>
            <Icon name={n.icon} size={22} />
            <span>{n.label}</span>
          </button>
        ))}
      </nav>}
      <Toaster />
      {debug && <div className="debug">debug on · {navigator.hardwareConcurrency} cores · crossOriginIsolated={String(self.crossOriginIsolated)}</div>}
    </div>
  );
}

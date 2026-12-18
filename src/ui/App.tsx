import { lazy, Suspense, useEffect } from 'react';
import { useStore, type View } from '../state/store';
import { About } from './About';
import { Dashboard } from './Dashboard';
import { Guide } from './Guide';
import { Home } from './Home';
import { Icon, type IconName } from './Icon';
import { Settings } from './Settings';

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
  const debug = useStore((s) => s.settings.debug);

  useEffect(() => {
    void refresh();
    if (new URLSearchParams(location.search).has('demo')) openDemo();
  }, [refresh, openDemo]);
  useEffect(() => { window.scrollTo(0, 0); }, [view]);
  // capture flows get the whole screen: no tab bar over the calibration canvas
  const focus = view === 'upload' || view === 'live';

  return (
    <div className={`app ${focus ? 'focus' : ''}`}>
      <header className="topbar">
        <button className="brand" onClick={() => setView('home')} aria-label="RallyTrack start page">
          <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true"><circle cx="16" cy="16" r="15" fill="#E8A97E" /><circle cx="11" cy="11" r="3.2" fill="#0B0E13" opacity=".25" /></svg>
          <span>Rally<b>Track</b></span>
        </button>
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
      {debug && <div className="debug">debug on · {navigator.hardwareConcurrency} cores · crossOriginIsolated={String(self.crossOriginIsolated)}</div>}
    </div>
  );
}

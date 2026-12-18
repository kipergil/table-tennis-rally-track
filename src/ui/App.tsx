import { lazy, Suspense, useEffect } from 'react';
import { useStore } from '../state/store';
import { About } from './About';
import { Dashboard } from './Dashboard';
import { Guide } from './Guide';
import { Home } from './Home';
import { Settings } from './Settings';

const UploadFlow = lazy(() => import('./UploadFlow'));
const LiveFlow = lazy(() => import('./LiveFlow'));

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

  return (
    <div className="app">
      <div className="topbar">
        <div className="brand">Rally<b>Track</b></div>
        <div className="nav">
          <button className="chip-btn" aria-current={view === 'home'} onClick={() => setView('home')}>Home</button>
          <button className="chip-btn" aria-current={view === 'guide'} onClick={() => setView('guide')}>Guide</button>
          <button className="chip-btn" aria-current={view === 'about'} onClick={() => setView('about')}>About</button>
          <button className="chip-btn" aria-current={view === 'settings'} onClick={() => setView('settings')}>Settings</button>
        </div>
      </div>
      {view === 'replay' && current ? <Dashboard key={current.id} /> : null}
      {view === 'home' && <Home />}
      {view === 'settings' && <Settings />}
      {view === 'guide' && <Guide />}
      {view === 'about' && <About />}
      <Suspense fallback={<div className="page">Loading…</div>}>
        {view === 'upload' && <UploadFlow />}
        {view === 'live' && <LiveFlow />}
      </Suspense>
      {debug && <div className="debug">debug on · {navigator.hardwareConcurrency} cores · crossOriginIsolated={String(self.crossOriginIsolated)}</div>}
    </div>
  );
}

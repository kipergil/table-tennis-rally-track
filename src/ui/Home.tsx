import { sessionSummary, fmtSpeed } from '../state/stats';
import { getVideoBlob } from '../storage';
import { useStore } from '../state/store';

export function Home() {
  const sessions = useStore((s) => s.sessions);
  const setView = useStore((s) => s.setView);
  const open = useStore((s) => s.open);
  const remove = useStore((s) => s.remove);
  const openDemo = useStore((s) => s.openDemo);
  const mph = useStore((s) => s.settings.mph);

  return (
    <div className="page">
      <div className="label" style={{ marginBottom: 6 }}>Table tennis analysis from one phone camera</div>
      <h2 className="display">Track every rally</h2>
      <div className="hero-grid">
        <button className="hero" onClick={() => setView('live')} data-testid="go-live">
          <strong>Live camera</strong>
          <span>Record and analyse a match with your phone on a tripod.</span>
        </button>
        <button className="hero" onClick={() => setView('upload')} data-testid="go-upload">
          <strong>Analyse a video</strong>
          <span>Upload a recording (MP4/WebM, 30–240 fps) and get rally stats.</span>
        </button>
        <button className="hero" onClick={openDemo} data-testid="go-demo">
          <strong>Demo</strong>
          <span>Explore the dashboard with simulated rallies. No camera needed.</span>
        </button>
      </div>
      <p className="home-links">
        <button className="link" onClick={() => setView('guide')} data-testid="go-guide">How to use it</button>
        <span> · </span>
        <button className="link" onClick={() => setView('about')} data-testid="go-about">Who is it for and what problems it solves</button>
      </p>
      <div className="label">Sessions</div>
      {sessions.length === 0 && <p style={{ color: 'var(--muted)', fontSize: 14 }}>No sessions yet. Everything is stored on this device only.</p>}
      {sessions.map((s) => {
        const sum = sessionSummary(s);
        return (
          <div className="session" key={s.id}>
            <button
              className="open"
              onClick={async () => open(s, await getVideoBlob(s.videoBlobKey))}
            >
              <div className="display" style={{ fontSize: 22 }}>{s.title}</div>
              <div className="meta">
                {new Date(s.createdAt).toLocaleString()} · {sum.rallies} rallies · {sum.shots} shots · top {fmtSpeed(sum.topSpeed, mph)} {mph ? 'mph' : 'km/h'}
                {s.status === 'partial' ? ' · partial' : ''}
              </div>
            </button>
            <button
              className="btn danger"
              onClick={() => { if (confirm('Delete this session from this device?')) void remove(s.id); }}
            >Delete</button>
          </div>
        );
      })}
    </div>
  );
}

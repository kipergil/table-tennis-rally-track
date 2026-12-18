import { scoreMatch } from '../core/scoring';
import type { Session } from '../core/types';
import { fmtSpeed, sessionSummary } from '../state/stats';
import { useStore } from '../state/store';
import { getVideoBlob } from '../storage';
import { Icon, type IconName } from './Icon';
import { Landings } from './Landings';

/** Decorative hero: a table seen at an angle with a ball arc and bounce rings. */
function HeroArt() {
  return (
    <svg className="hero-art" viewBox="0 0 320 150" aria-hidden="true">
      <defs>
        <linearGradient id="tbl" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#1f3d8a" /><stop offset="1" stopColor="#16306e" /></linearGradient>
        <linearGradient id="arc" x1="0" x2="1"><stop offset="0" stopColor="#8FD0F2" stopOpacity="0" /><stop offset="1" stopColor="#ffffff" /></linearGradient>
      </defs>
      <polygon points="40,120 280,120 238,62 82,62" fill="url(#tbl)" stroke="#e9eef6" strokeWidth="1.4" />
      <line x1="160" y1="62" x2="160" y2="120" stroke="#e9eef6" strokeWidth=".8" opacity=".7" />
      <line x1="61" y1="91" x2="259" y2="91" stroke="#e9eef6" strokeWidth="2.2" />
      <rect x="58" y="80" width="204" height="11" fill="#e9eef6" opacity=".12" />
      <path d="M60 70 Q115 8 150 104 Q190 30 246 76" fill="none" stroke="url(#arc)" strokeWidth="2.2" strokeDasharray="1 5" strokeLinecap="round" />
      <ellipse cx="150" cy="104" rx="11" ry="3.4" fill="none" stroke="#E8A97E" strokeWidth="1.4" className="ring" />
      <circle cx="246" cy="76" r="5" fill="#fff" />
      <g className="chip-art" transform="translate(196 18)">
        <rect width="74" height="24" rx="12" fill="#0B0E13" stroke="#8FD0F2" />
        <text x="37" y="16.5" textAnchor="middle" fill="#f2f5f9" fontSize="12" fontWeight="700" fontFamily="Barlow Condensed, sans-serif">48 KM/H</text>
      </g>
    </svg>
  );
}

const ACTIONS: { id: string; icon: IconName; title: string; text: string; tone: string; act: 'upload' | 'live' | 'demo' | 'real' }[] = [
  { id: 'go-upload', icon: 'upload', title: 'Analyse a video', text: 'Upload MP4, MOV or WebM. Best results at 60 fps or slow-motion.', tone: 'a', act: 'upload' },
  { id: 'go-live', icon: 'camera', title: 'Live camera', text: 'Record and analyse at the table with the phone on a tripod.', tone: 'b', act: 'live' },
  { id: 'go-real-demo', icon: 'play', title: 'Real match demo', text: 'A 30 s clip of a real match, analysed by RallyTrack. Downloads 4.7 MB.', tone: 'n', act: 'real' },
  { id: 'go-demo', icon: 'play', title: 'Simulated demo', text: 'Explore the dashboard with simulated rallies. No camera needed.', tone: 'n', act: 'demo' },
];

function SessionCard({ s, mph }: { s: Session; mph: boolean }) {
  const open = useStore((x) => x.open);
  const remove = useStore((x) => x.remove);
  const sum = sessionSummary(s);
  const score = scoreMatch(s.rallies, { overrides: s.scoring?.overrides, changeEnds: s.scoring?.changeEnds });
  const cur = score.current;
  const [pa, pb] = [s.players.find((p) => p.side === 'A'), s.players.find((p) => p.side === 'B')];
  return (
    <div className="session">
      <button className="open" onClick={async () => open(s, await getVideoBlob(s.videoBlobKey))}>
        <div className="session-thumb" aria-hidden="true">
          <Landings rallies={s.rallies} players={s.players} compact />
        </div>
        <div className="session-body">
          <div className="display session-title">{s.title}</div>
          <div className="meta">
            {new Date(s.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
            {s.status === 'partial' && <span className="badge warn">partial</span>}
            <span className="badge">{s.source}</span>
          </div>
          <div className="session-stats">
            <span><Icon name="chart" size={14} />{sum.rallies} rallies</span>
            <span><Icon name="target" size={14} />{sum.shots} shots</span>
            <span><Icon name="bolt" size={14} />{fmtSpeed(sum.topSpeed, mph)} {mph ? 'mph' : 'km/h'}</span>
          </div>
          {sum.rallies > 0 && (
            <div className="session-score tnum">
              <span style={{ color: pa?.color }}>{pa?.name}</span>
              <b>{cur.games[0]}–{cur.games[1]}</b>
              <span style={{ color: pb?.color }}>{pb?.name}</span>
              <small>games · now {cur.points[0]}–{cur.points[1]}</small>
            </div>
          )}
        </div>
      </button>
      <button
        className="icon-btn danger"
        aria-label={`Delete ${s.title}`}
        title="Delete"
        onClick={() => { if (confirm('Delete this session from this device?')) void remove(s.id); }}
      ><Icon name="trash" size={18} /></button>
    </div>
  );
}

export function Home() {
  const sessions = useStore((s) => s.sessions);
  const setView = useStore((s) => s.setView);
  const openDemo = useStore((s) => s.openDemo);
  const openRealDemo = useStore((s) => s.openRealDemo);
  const realDemo = useStore((s) => s.realDemo);
  const mph = useStore((s) => s.settings.mph);
  const totals = sessions.reduce(
    (a, s) => {
      const x = sessionSummary(s);
      return { rallies: a.rallies + x.rallies, shots: a.shots + x.shots, top: Math.max(a.top, x.topSpeed ?? 0) };
    },
    { rallies: 0, shots: 0, top: 0 },
  );

  return (
    <div className="page home">
      <section className="hero-card">
        <div>
          <div className="label">Table tennis analysis from one phone camera</div>
          <h1 className="display">Track every rally</h1>
          <p>Shots, speeds, landing spots, the score and technique tips, worked out on your phone. Nothing is uploaded.</p>
        </div>
        <HeroArt />
      </section>

      <div className="action-grid">
        {ACTIONS.map((a) => (
          <button
            key={a.id}
            className={`action tone-${a.tone}`}
            data-testid={a.id}
            disabled={a.act === 'real' && realDemo === 'loading'}
            onClick={() => (a.act === 'demo' ? openDemo() : a.act === 'real' ? void openRealDemo() : setView(a.act))}
          >
            <span className="action-icon"><Icon name={a.icon} size={24} /></span>
            <span className="action-txt">
              <strong>{a.title}</strong>
              <span>{a.act === 'real' && realDemo === 'loading' ? 'Downloading the clip…' : a.text}</span>
            </span>
            <Icon name="chevronR" className="action-go" />
          </button>
        ))}
      </div>

      <div className="home-links">
        <button className="pill" onClick={() => setView('guide')} data-testid="go-guide"><Icon name="guide" size={16} />How to use it</button>
        <button className="pill" onClick={() => setView('about')} data-testid="go-about"><Icon name="info" size={16} />Who is it for and what problems it solves</button>
      </div>

      <div className="section-head">
        <h2 className="label">Your sessions</h2>
        {sessions.length > 0 && <span className="muted">{sessions.length} saved on this device</span>}
      </div>
      {sessions.length > 0 && (
        <div className="totals">
          <div><b className="display tnum">{totals.rallies}</b><span>rallies</span></div>
          <div><b className="display tnum">{totals.shots}</b><span>shots</span></div>
          <div><b className="display tnum">{fmtSpeed(totals.top || null, mph)}</b><span>top {mph ? 'mph' : 'km/h'}</span></div>
        </div>
      )}
      {sessions.length === 0 && (
        <div className="empty">
          <Icon name="film" size={32} />
          <div>
            <b>No sessions yet</b>
            <p>Analyse a video or start the live camera. Sessions are stored on this device only.</p>
          </div>
        </div>
      )}
      {sessions.map((s) => <SessionCard key={s.id} s={s} mph={mph} />)}
    </div>
  );
}

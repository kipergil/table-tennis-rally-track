import { useStore } from '../state/store';
import { Icon, type IconName } from './Icon';

const AUD_ICONS: IconName[] = ['person', 'guide', 'trophy', 'chart', 'sparkle'];
const PROB_ICONS: IconName[] = ['target', 'bolt', 'clock', 'corners', 'info'];

const AUDIENCE = [
  { who: 'Club and recreational players', need: 'See how fast you really hit, how many balls land long, and how long your rallies last, without buying hardware.' },
  { who: 'Coaches and training partners', need: 'Replay a session with shot speeds and landing spots on screen, and talk about a player’s game with numbers instead of impressions.' },
  { who: 'Parents and juniors', need: 'Give young players clear, motivating feedback and keep a history of sessions to look back on, using only a phone.' },
  { who: 'Club organisers and league players', need: 'Turn a recorded match into rally counts, longest rally and top speeds for reports, highlights or social posts.' },
  { who: 'Tinkerers and researchers', need: 'An open, hackable baseline for sports computer vision: the pipeline, tests and simulator are in the repository.' },
];

const PROBLEMS = [
  ['Feedback is subjective', 'After a session, "that felt fast" is all you have. RallyTrack gives measured speed, rally length and shot count for each player.'],
  ['Pro tools are expensive', 'Sensors, multi-camera rigs and dedicated systems cost a lot and need setup. This needs one phone and a free web page.'],
  ['Video review is slow', 'Scrubbing through an hour of footage to find the good rallies takes ages. Rallies are detected and listed, so you can jump straight to them.'],
  ['Where the ball lands is hard to judge', 'Players can sense long or short balls but rarely see a pattern. A top-down landings map makes weak zones obvious.'],
  ['Privacy worries', 'Analysis runs in your browser. Your video is not uploaded anywhere and sessions are kept on your own device.'],
];

const HOW = [
  ['1. Find the ball', 'Each frame is compared with the previous one to spot a small, fast, white or orange blob moving over the table area.'],
  ['2. Follow it', 'A tracker links detections into a path and bridges short gaps when the ball is hidden or blurred.'],
  ['3. Calibrate the table', 'The four corners you tap define a known 2.74 m × 1.525 m plane, so pixel positions convert to real positions on the table.'],
  ['4. Detect bounces and hits', 'Sudden changes of direction are tested against a physical model of a flying ball: a bounce happens at table height, a hit changes the horizontal speed.'],
  ['5. Group into rallies', 'Alternating shots between the two sides form a rally, and the clock stops when the ball dies.'],
  ['6. Estimate speed and landing', 'Speed comes from fitting the ball’s flight arc between the hit and its first bounce; the landing spot comes from the table calibration.'],
];

const NOT = [
  'It is not an officiating or line-judging tool. Estimates carry error.',
  'Technique analysis (stance, timing, swing speed) is a beta: its ranges are rules of thumb and stroke types are best guesses.',
  'The automatic score depends on the tracking, so check it and correct rallies it got wrong.',
  'It has been measured on one real match clip (fixed camera, 120 fps): the ball was followed in about 70% of frames and about half the bounces were found. Everyday phone footage will do worse until a trained ball detector replaces the current one.',
  'It needs a fixed camera that sees the whole table.',
];

export function About() {
  const setView = useStore((s) => s.setView);
  return (
    <div className="page prose" data-testid="about-page">
      <div className="label" style={{ marginBottom: 6 }}>Who it is for</div>
      <h2 className="display">Match analytics for everyone with a phone</h2>
      <p className="lead">
        RallyTrack watches a table tennis rally through a single phone camera and reports what happened: how many shots,
        how fast, where the ball landed and how long the rally lasted.
      </p>

      <div className="label" style={{ margin: '20px 0 8px' }}>Target audience</div>
      <div className="grid-cards">
        {AUDIENCE.map((a, i) => (
          <div className="card" key={a.who}>
            <h3 className="display"><Icon name={AUD_ICONS[i]} size={20} />{a.who}</h3>
            <p>{a.need}</p>
          </div>
        ))}
      </div>

      <div className="label" style={{ margin: '20px 0 8px' }}>Problems it solves</div>
      <div className="grid-cards">
        {PROBLEMS.map(([t, d], i) => (
          <div className="card" key={t}>
            <h3 className="display"><Icon name={PROB_ICONS[i]} size={20} />{t}</h3>
            <p>{d}</p>
          </div>
        ))}
      </div>

      <div className="label" style={{ margin: '20px 0 8px' }}>How it works</div>
      <ol className="card how" style={{ listStyle: 'none' }}>
        {HOW.map(([t, d]) => (
          <li key={t}>
            <span className="num">{t.split('. ')[0]}</span>
            <span><b>{t.split('. ').slice(1).join('. ')}</b><br />{d}</span>
          </li>
        ))}
      </ol>
      <p className="muted">Everything runs on your device: your videos and results are never uploaded, and there is no account. The site only counts anonymous page views, without cookies.</p>

      <div className="label" style={{ margin: '20px 0 8px' }}>What it is not (yet)</div>
      <ul className="card tips">
        {NOT.map((t) => <li key={t}>{t}</li>)}
      </ul>

      <div className="btn-row">
        <button className="btn accent" onClick={() => setView('guide')}><Icon name="guide" size={18} />How to use it</button>
        <button className="btn secondary" onClick={() => setView('home')}><Icon name="chevronL" size={18} />Start page</button>
      </div>
    </div>
  );
}

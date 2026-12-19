import { useStore } from '../state/store';
import { Icon, type IconName } from './Icon';

const STEP_ICONS: IconName[] = ['camera', 'upload', 'corners', 'chart', 'trophy'];

const STEPS: { title: string; body: React.ReactNode }[] = [
  {
    title: 'Set up the phone',
    body: (
      <ul>
        <li>Mount the phone on a tripod or lean it on something steady. <b>It must not move</b> during the clip.</li>
        <li>Landscape orientation, behind one end of the table or a little to the side, slightly above table height.</li>
        <li>The <b>whole table</b> and both players should be in frame. Keep the lens clean.</li>
        <li>Record at <b>60 fps or higher</b> (slow-motion mode is ideal). Good, even lighting helps more than anything else.</li>
        <li>A plain background and a white or orange ball against a dark table work best.</li>
      </ul>
    ),
  },
  {
    title: 'Choose how to start',
    body: (
      <ul>
        <li><b>Analyse a video</b>: pick an MP4, MOV or WebM from your phone or computer. MP4/MOV is analysed fastest.</li>
        <li><b>Live camera</b>: records and analyses at the same time. Allow camera access when asked (it needs HTTPS).</li>
        <li><b>Real match demo</b>: a 30-second clip of a real match, analysed by RallyTrack, with its mistakes left in.</li>
        <li><b>Simulated demo</b>: opens the dashboard with simulated rallies so you can look around first.</li>
      </ul>
    ),
  },
  {
    title: 'Tap the four table corners',
    body: (
      <ul>
        <li>Tap in this order, as if you stand at Player A&rsquo;s end looking at the net: <b>A-left, A-right, B-right, B-left</b>.</li>
        <li>Pinch the picture (or use <b>+</b>) to zoom in up to 8×, and drag with one finger to move around. <b>Fit</b> shows the whole frame again.</li>
        <li>Drag a point to fine-tune it: it moves with your finger rather than sitting under it, and a magnifier shows the exact spot. For the last pixel, pick the point&rsquo;s number and use the arrow buttons, or tap <b>Zoom to</b> to jump to it.</li>
        <li>Check that the blue outline, orange net and centre line sit on the real table, then confirm.</li>
        <li>This step is what turns pixels into metres. A sloppy calibration gives sloppy speeds and landing spots.</li>
      </ul>
    ),
  },
  {
    title: 'Let it analyse',
    body: (
      <ul>
        <li>Results stream in while it works, so the first rallies appear before the end of the clip.</li>
        <li>You can pause and resume. Analysis runs on your device and nothing is uploaded.</li>
        <li>If the ball is hard to find, raise the analysis width in Settings (slower, but more reliable).</li>
      </ul>
    ),
  },
  {
    title: 'Read the dashboard',
    body: (
      <ul>
        <li><b>Rally n/N, rally time, shots, speed</b> for the rally you are viewing; use the timeline to jump between rallies.</li>
        <li><b>Per-player cards</b>: shots and top speed for each side. Rename the players in Settings.</li>
        <li><b>Landings map</b>: a top-down table showing where each ball bounced.</li>
        <li><b>Video overlay</b>: ball trail, bounce rings and a chip with the speed of each shot.</li>
        <li><b>Score</b>: the point for each rally is worked out automatically, with games to 11. If it got a rally wrong, tap the right player or No point.</li>
        <li><b>Technique analysis</b>: tick ready stance, contact timing, stroke type and swing speed, then press Analyse technique for per-shot keyframes and tips. Players must be fully in the picture.</li>
        <li>Switch between km/h and mph in Settings, and use <b>Export CSV</b> on the dashboard to keep the numbers.</li>
      </ul>
    ),
  },
];

const TIPS = [
  'No rallies found? Check the whole table is visible, the phone did not move, and re-do the corners.',
  'Speeds look off? Set the camera field of view in Settings (the main phone camera is about 63–70°) and re-tap the corners carefully.',
  'Missing shots? The ball is hardest to see against white clothing or a bright window. Change the angle or lighting.',
  'Landscape clips from the main camera work best. Rotated portrait files are not corrected automatically.',
  'Sessions are stored only on this device. Clear site data and they are gone, so export what you want to keep.',
];

export function Guide() {
  const setView = useStore((s) => s.setView);
  const openRealDemo = useStore((s) => s.openRealDemo);
  return (
    <div className="page prose" data-testid="guide-page">
      <div className="label" style={{ marginBottom: 6 }}>How to use</div>
      <h2 className="display">From phone to rally stats in five steps</h2>
      <p className="lead">You need a phone, a steady place to put it, and a table tennis table. No account, no install.</p>
      <ol className="steps">
        {STEPS.map((s, i) => (
          <li className="card step" key={s.title}>
            <div className="step-n"><Icon name={STEP_ICONS[i]} size={22} /><b>{i + 1}</b></div>
            <div>
              <h3 className="display">{s.title}</h3>
              {s.body}
            </div>
          </li>
        ))}
      </ol>
      <div className="label" style={{ margin: '20px 0 8px' }}>Troubleshooting and tips</div>
      <ul className="card tips">
        {TIPS.map((t) => <li key={t}>{t}</li>)}
      </ul>
      <div className="notice warn"><Icon name="info" size={18} /><span>
        Speeds and landing spots are <b>estimates</b> from a single camera, good to a few percent on clean simulated footage.
        On one real match clip the ball was followed in about 70% of frames and about half the bounces were found,
        so expect missed or split shots and treat the numbers as guidance, not officiating.
      </span></div>
      <div className="btn-row">
        <button className="btn accent" onClick={() => setView('upload')}><Icon name="upload" size={18} />Analyse a video</button>
        <button className="btn secondary" onClick={() => setView('live')}><Icon name="camera" size={18} />Live camera</button>
        <button className="btn secondary" onClick={() => void openRealDemo()}><Icon name="play" size={18} />Real match demo</button>
        <button className="btn secondary" onClick={() => setView('about')}><Icon name="info" size={18} />Who is it for?</button>
      </div>
    </div>
  );
}

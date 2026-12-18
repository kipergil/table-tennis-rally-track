import { useStore } from '../state/store';
import { Icon, type IconName } from './Icon';

function Group({ icon, title, children }: { icon: IconName; title: string; children: React.ReactNode }) {
  return (
    <section className="set-group">
      <h3 className="label"><Icon name={icon} size={14} />{title}</h3>
      <div className="card">{children}</div>
    </section>
  );
}

function Row({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="set-row">
      <div className="t">{title}</div>
      {desc && <div className="d">{desc}</div>}
      {children}
    </div>
  );
}

export function Settings() {
  const s = useStore((x) => x.settings);
  const update = useStore((x) => x.updateSettings);
  return (
    <div className="page">
      <h2 className="display">Settings</h2>

      <Group icon="person" title="Players">
        <Row title="Names" desc="Player A is the end you tap first when calibrating.">
          <div className="names">
            <input type="text" value={s.names[0]} onChange={(e) => update({ names: [e.target.value, s.names[1]] })} aria-label="Player A name" style={{ borderColor: '#8fd0f2' }} />
            <input type="text" value={s.names[1]} onChange={(e) => update({ names: [s.names[0], e.target.value] })} aria-label="Player B name" style={{ borderColor: '#e8a97e' }} />
          </div>
        </Row>
        <Row title="Speed unit">
          <div className="seg">
            <button aria-pressed={!s.mph} onClick={() => update({ mph: false })}>km/h</button>
            <button aria-pressed={s.mph} onClick={() => update({ mph: true })}>mph</button>
          </div>
        </Row>
      </Group>

      <Group icon="camera" title="Camera">
        <Row title={`Field of view: ${s.fovDeg}°`} desc="Main phone camera is about 63–70°. Affects speed estimates.">
          <input type="range" min={40} max={100} value={s.fovDeg} onChange={(e) => update({ fovDeg: parseInt(e.target.value) })} aria-label="Camera field of view" style={{ width: '100%', accentColor: 'var(--b)', marginTop: 10 }} />
        </Row>
      </Group>

      <Group icon="chart" title="Analysis">
        <Row title="Analysis width" desc="Higher finds the ball more reliably but is slower.">
          <div className="seg">
            {[640, 960, 1280].map((w) => (
              <button key={w} aria-pressed={s.analysisWidth === w} onClick={() => update({ analysisWidth: w })}>{w} px</button>
            ))}
          </div>
        </Row>
        <Row title="Video analysis mode" desc="Auto decodes MP4/MOV with WebCodecs (fast, every frame) and falls back to real-time playback, where the browser may drop frames. Exact seeks to every frame: nothing is skipped but it is much slower.">
          <div className="seg">
            <button aria-pressed={!s.exact} onClick={() => update({ exact: false })}>Auto (default)</button>
            <button aria-pressed={s.exact} onClick={() => update({ exact: true })}>Exact (slow)</button>
          </div>
        </Row>
        <Row title="Fast mode playback rate" desc="Only used by the real-time fallback. 1× recommended.">
          <div className="seg">
            {[1, 2, 4].map((r) => (
              <button key={r} aria-pressed={s.playbackRate === r} onClick={() => update({ playbackRate: r })}>{r}×</button>
            ))}
          </div>
        </Row>
      </Group>

      <Group icon="settings" title="Advanced">
        <Row title="Debug overlay" desc="Shows decoder and timing information.">
          <div className="seg">
            <button aria-pressed={!s.debug} onClick={() => update({ debug: false })}>Off</button>
            <button aria-pressed={s.debug} onClick={() => update({ debug: true })}>On</button>
          </div>
        </Row>
      </Group>
      <p className="muted" style={{ textAlign: 'center' }}>Settings and sessions are stored on this device only.</p>
    </div>
  );
}

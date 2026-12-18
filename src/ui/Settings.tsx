import { useStore } from '../state/store';

export function Settings() {
  const s = useStore((x) => x.settings);
  const update = useStore((x) => x.updateSettings);
  return (
    <div className="page">
      <h2 className="display">Settings</h2>
      <div className="field">
        <label className="label">Player A name / Player B name</label>
        <input type="text" value={s.names[0]} onChange={(e) => update({ names: [e.target.value, s.names[1]] })} aria-label="Player A name" />
        <input type="text" value={s.names[1]} onChange={(e) => update({ names: [s.names[0], e.target.value] })} aria-label="Player B name" />
      </div>
      <div className="field">
        <label className="label">Camera field of view: {s.fovDeg}° (main phone camera ≈ 63–70°)</label>
        <input type="range" min={40} max={100} value={s.fovDeg} onChange={(e) => update({ fovDeg: parseInt(e.target.value) })} />
      </div>
      <div className="field">
        <label className="label">Speed unit</label>
        <div className="seg">
          <button aria-pressed={!s.mph} onClick={() => update({ mph: false })}>km/h</button>
          <button aria-pressed={s.mph} onClick={() => update({ mph: true })}>mph</button>
        </div>
      </div>
      <div className="field">
        <label className="label">Analysis width (px) — higher finds the ball more reliably but is slower</label>
        <div className="seg">
          {[640, 960, 1280].map((w) => (
            <button key={w} aria-pressed={s.analysisWidth === w} onClick={() => update({ analysisWidth: w })}>{w}</button>
          ))}
        </div>
      </div>
      <div className="field">
        <label className="label">Video analysis mode</label>
        <div className="seg">
          <button aria-pressed={!s.exact} onClick={() => update({ exact: false })}>Auto (default)</button>
          <button aria-pressed={s.exact} onClick={() => update({ exact: true })}>Exact (slow, every frame)</button>
        </div>
        <span style={{ fontSize: 12, color: 'var(--muted)' }}>Auto decodes MP4/MOV with WebCodecs (fast, every frame) and falls back to real-time playback (the browser may drop frames). Exact seeks to every frame: nothing is skipped but it is much slower.</span>
      </div>
      <div className="field">
        <label className="label">Fast mode playback rate (1× recommended)</label>
        <div className="seg">
          {[1, 2, 4].map((r) => (
            <button key={r} aria-pressed={s.playbackRate === r} onClick={() => update({ playbackRate: r })}>{r}×</button>
          ))}
        </div>
      </div>
      <div className="field">
        <label className="label">Debug overlay</label>
        <div className="seg">
          <button aria-pressed={!s.debug} onClick={() => update({ debug: false })}>Off</button>
          <button aria-pressed={s.debug} onClick={() => update({ debug: true })}>On</button>
        </div>
      </div>
    </div>
  );
}

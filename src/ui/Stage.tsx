import { useEffect, useMemo, useRef, useState } from 'react';
import { buildTableGeometry } from '../core/geometry';
import { TABLE_CORNERS, NET_Y, TABLE_W, TABLE_L } from '../core/constants';
import { applyH } from '../core/geometry';
import type { Rally, Session } from '../core/types';
import { shotAt } from '../state/stats';

interface Props {
  session: Session;
  videoUrl?: string;
  videoRef: React.RefObject<HTMLVideoElement>;
  t: number;
  playing: boolean;
  rally?: Rally;
  mph: boolean;
  onToggle: () => void;
  showOutline: boolean;
}

export function Stage({ session, videoUrl, videoRef, t, playing, rally, mph, onToggle, showOutline }: Props) {
  const cal = session.calibrations[0];
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const geo = useMemo(() => buildTableGeometry(cal), [cal]);
  const hasAudio = !!videoUrl;
  // the video starts muted (so it can autoplay on phones); the button shows the current state
  const [muted, setMuted] = useState(true);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    const W = cal.imageW;
    const H = cal.imageH;
    const k = W / 900; // overlay sizes are tuned for a phone-width display
    ctx.clearRect(0, 0, W, H);
    const poly = TABLE_CORNERS.map((p) => geo.Ht2i && applyH(geo.Ht2i, p));

    if (!videoUrl) {
      // synthetic scene: floor + table, used for demo / when the video is not stored
      ctx.fillStyle = '#7a3a31';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#1b2f6b';
      ctx.beginPath();
      poly.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.7)';
      ctx.lineWidth = 3 * k;
      ctx.stroke();
      line(ctx, applyH(geo.Ht2i, { x: TABLE_W / 2, y: 0 }), applyH(geo.Ht2i, { x: TABLE_W / 2, y: TABLE_L }), 'rgba(255,255,255,.35)', 2 * k);
    }
    if (showOutline || !videoUrl) {
      // net line
      const n0 = applyH(geo.Ht2i, { x: -0.15, y: NET_Y });
      const n1 = applyH(geo.Ht2i, { x: TABLE_W + 0.15, y: NET_Y });
      line(ctx, n0, n1, 'rgba(255,255,255,.9)', 3 * k);
      if (videoUrl) {
        ctx.strokeStyle = 'rgba(143,208,242,.8)';
        ctx.lineWidth = 2 * k;
        ctx.beginPath();
        poly.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
        ctx.stroke();
      }
    }

    // bounce rings
    for (const e of session.events) {
      if (e.type !== 'bounce' || !e.tableXY) continue;
      const age = t - e.t;
      if (age < 0 || age > 0.7) continue;
      const p = applyH(geo.Ht2i, e.tableXY);
      ctx.strokeStyle = `rgba(255,255,255,${1 - age / 0.7})`;
      ctx.lineWidth = 3 * k;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, (10 + age * 60) * k, (5 + age * 30) * k, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // ball trail
    const pts = session.ballTrack.filter((p) => p.t <= t && p.t >= t - 0.22);
    pts.forEach((p, i) => {
      const a = (i + 1) / pts.length;
      ctx.fillStyle = `rgba(255,255,255,${0.15 + 0.8 * a})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, (3 + 4 * a) * k, 0, Math.PI * 2);
      ctx.fill();
    });

    // name tags (approximate end-of-table positions: pose tracking is not implemented)
    session.players.forEach((pl) => {
      const P: [number, number, number] = pl.side === 'A' ? [TABLE_W / 2, -0.25, 1.05] : [TABLE_W / 2, TABLE_L + 0.25, 1.05];
      const q = geo.camera.project(P);
      tag(ctx, pl.name.toUpperCase(), q.x, q.y, pl.color, k);
    });

    // shot speed chip
    const s = shotAt(rally, t);
    if (s) {
      const anchor = session.ballTrack.find((p) => p.t >= s.t) ?? session.ballTrack[0];
      if (anchor) {
        const label = s.speedKmh === null ? 'SHOT SPEED –' : `SHOT SPEED ${Math.round(mph ? s.speedKmh * 0.621371 : s.speedKmh)} ${mph ? 'mph' : 'km/h'}`;
        chip(ctx, label, anchor.x, anchor.y - 45 * k, k);
      }
    }
  }, [session, t, rally, showOutline, geo, cal, videoUrl, mph]);

  return (
    <div className="stage" ref={wrapRef} style={{ aspectRatio: `${cal.imageW} / ${cal.imageH}` }}>
      {videoUrl && <video ref={videoRef} src={videoUrl} playsInline muted preload="auto" />}
      <canvas ref={canvasRef} className="overlay" width={cal.imageW} height={cal.imageH} />
      {!playing && (
        <button className="stage-ctl play" aria-label="Play" onClick={onToggle}>
          <svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
        </button>
      )}
      {playing && (
        <button
          className="stage-ctl play"
          aria-label="Pause"
          onClick={onToggle}
          style={{ opacity: 0, width: '100%', height: '100%', left: 0, top: 0, transform: 'none', borderRadius: 0 }}
        />
      )}
      {hasAudio && (
        <button
          className="stage-ctl mute"
          aria-label={muted ? 'Turn sound on' : 'Turn sound off'}
          aria-pressed={!muted}
          onClick={() => {
            const v = videoRef.current;
            if (v) { v.muted = !v.muted; setMuted(v.muted); }
          }}
        >
          {muted ? (
            <svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.6 3 2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4z" /></svg>
          ) : (
            <svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z" /></svg>
          )}
        </button>
      )}
      <button
        className="stage-ctl full"
        aria-label="Fullscreen"
        onClick={() => {
          const el = wrapRef.current;
          if (!el) return;
          if (document.fullscreenElement) void document.exitFullscreen();
          else void el.requestFullscreen?.();
        }}
      >
        <svg viewBox="0 0 24 24"><path d="M5 5h5v2H7v3H5V5zm9 0h5v5h-2V7h-3V5zM5 14h2v3h3v2H5v-5zm12 0h2v5h-5v-2h3v-3z" /></svg>
      </button>
    </div>
  );
}

function line(ctx: CanvasRenderingContext2D, a: { x: number; y: number }, b: { x: number; y: number }, color: string, w: number) {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

function tag(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, k: number) {
  ctx.font = `700 ${22 * k}px 'Barlow Condensed', sans-serif`;
  const w = ctx.measureText(text).width + 24 * k;
  const h = 34 * k;
  ctx.fillStyle = 'rgba(12,14,18,.9)';
  roundRect(ctx, x - w / 2, y - h, w, h, 4 * k);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y - h / 2 - 1 * k);
  ctx.fillStyle = color;
  ctx.fillRect(x - w / 2 + 4 * k, y - 4 * k, w - 8 * k, 3 * k);
}

function chip(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, k: number) {
  ctx.font = `700 ${20 * k}px 'Barlow Condensed', sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width + 24 * k;
  const h = 32 * k;
  ctx.fillStyle = 'rgba(12,14,18,.88)';
  roundRect(ctx, x - w / 2, y - h / 2, w, h, 6 * k);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillText(text, x - w / 2 + 12 * k, y + 1 * k);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

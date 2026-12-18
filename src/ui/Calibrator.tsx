import { useCallback, useEffect, useRef, useState } from 'react';
import { CORNER_LABELS, TABLE_CORNERS, NET_Y, TABLE_L, TABLE_W } from '../core/constants';
import { applyH, homographyFrom } from '../core/geometry';
import type { Calibration, Pt } from '../core/types';
import { Icon } from './Icon';

interface Props {
  /** canvas holding the frame at native resolution */
  frame: HTMLCanvasElement;
  fovDeg: number;
  initial?: Pt[];
  onConfirm: (corners: Calibration['corners']) => void;
}

/** True when the 4 points form a convex quadrilateral of reasonable size. */
export function validCorners(p: Pt[], w: number, h: number): boolean {
  if (p.length !== 4) return false;
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = p[i];
    const b = p[(i + 1) % 4];
    const c = p[(i + 2) % 4];
    const cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cr) < 1) return false;
    const s = Math.sign(cr);
    if (sign && s !== sign) return false;
    sign = s;
  }
  let area = 0;
  for (let i = 0; i < 4; i++) area += p[i].x * p[(i + 1) % 4].y - p[(i + 1) % 4].x * p[i].y;
  return Math.abs(area / 2) > 0.01 * w * h;
}

export function Calibrator({ frame, initial, onConfirm }: Props) {
  const viewRef = useRef<HTMLCanvasElement>(null);
  const loupeRef = useRef<HTMLCanvasElement>(null);
  const [pts, setPts] = useState<Pt[]>(initial ?? []);
  const [drag, setDrag] = useState<number | null>(null);
  const [loupe, setLoupe] = useState<{ x: number; y: number; at: Pt } | null>(null);
  const W = frame.width;
  const H = frame.height;

  const toImage = useCallback((e: React.PointerEvent) => {
    const r = viewRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  }, [W, H]);

  const draw = useCallback(() => {
    const c = viewRef.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(frame, 0, 0, W, H);
    const k = W / 1280;
    if (pts.length === 4) {
      try {
        const Hm = homographyFrom(TABLE_CORNERS, pts);
        const seg = (a: Pt, b: Pt, col: string, w: number) => {
          const p = applyH(Hm, a), q = applyH(Hm, b);
          ctx.strokeStyle = col; ctx.lineWidth = w * k; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
        };
        for (let i = 0; i < 4; i++) seg(TABLE_CORNERS[i], TABLE_CORNERS[(i + 1) % 4], '#8FD0F2', 2);
        seg({ x: -0.15, y: NET_Y }, { x: TABLE_W + 0.15, y: NET_Y }, '#E8A97E', 2);
        seg({ x: TABLE_W / 2, y: 0 }, { x: TABLE_W / 2, y: TABLE_L }, 'rgba(255,255,255,.5)', 1);
      } catch { /* degenerate */ }
    } else if (pts.length > 1) {
      ctx.strokeStyle = '#8FD0F2'; ctx.lineWidth = 2 * k; ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
    }
    pts.forEach((p, i) => {
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#0B0E13'; ctx.lineWidth = 2 * k;
      ctx.beginPath(); ctx.arc(p.x, p.y, 9 * k, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#0B0E13'; ctx.font = `700 ${12 * k}px Inter, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), p.x, p.y + 0.5 * k);
    });
  }, [frame, pts, W, H]);

  useEffect(draw, [draw]);

  useEffect(() => {
    const l = loupeRef.current;
    if (!l || !loupe) return;
    const ctx = l.getContext('2d')!;
    const half = W / 64; // source window: ~3% of the image width, shown at 120 px
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 120, 120);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(frame, loupe.at.x - half, loupe.at.y - half, 2 * half, 2 * half, 0, 0, 120, 120);
    ctx.strokeStyle = '#ff4d4d'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(60, 0); ctx.lineTo(60, 120); ctx.moveTo(0, 60); ctx.lineTo(120, 60); ctx.stroke();
  }, [loupe, frame, W]);

  const nearest = (p: Pt) => {
    const r = viewRef.current!.getBoundingClientRect();
    const px = r.width / W;
    let best = -1;
    let bd = 28 / px;
    pts.forEach((q, i) => { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; best = i; } });
    return best;
  };

  const onDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    const p = toImage(e);
    const n = nearest(p);
    if (n >= 0) setDrag(n);
    else if (pts.length < 4) { setPts([...pts, p]); setDrag(pts.length); }
    const r = viewRef.current!.getBoundingClientRect();
    setLoupe({ x: e.clientX - r.left, y: e.clientY - r.top, at: p });
  };
  const onMove = (e: React.PointerEvent) => {
    if (drag === null) return;
    const p = toImage(e);
    setPts((arr) => arr.map((q, i) => (i === drag ? p : q)));
    const r = viewRef.current!.getBoundingClientRect();
    setLoupe({ x: e.clientX - r.left, y: e.clientY - r.top, at: p });
  };
  const onUp = () => { setDrag(null); setLoupe(null); };

  const undo = () => { setDrag(null); setLoupe(null); setPts((arr) => arr.slice(0, -1)); };
  const reset = () => { setDrag(null); setLoupe(null); setPts([]); };

  const ok = validCorners(pts, W, H);
  const next = Math.min(pts.length, 3);
  const mini = [
    [8, 56], [56, 56], [56, 4], [8, 4],
  ];

  return (
    <div>
      <div className="corner-guide">
        <svg viewBox="0 0 64 64" aria-label="Corner order">
          <rect x="8" y="4" width="48" height="52" fill="none" stroke="#3a4454" />
          <line x1="8" y1="30" x2="56" y2="30" stroke="#E8A97E" />
          {mini.map(([x, y], i) => (
            <g key={i}>
              <circle cx={x} cy={y} r="6" fill={i === next && pts.length < 4 ? '#fff' : i < pts.length ? '#8FD0F2' : '#232a35'} />
              <text x={x} y={y + 3} textAnchor="middle" fontSize="8" fontWeight="700" fill="#0b0e13">{i + 1}</text>
            </g>
          ))}
          <text x="32" y="63" textAnchor="middle" fontSize="6" fill="#7d8795">PLAYER A END</text>
        </svg>
        <div>
          <div className="label">Calibrate the table</div>
          <div style={{ fontSize: 14 }}>
            {pts.length < 4 ? <>Tap corner {pts.length + 1} of 4: <b>{CORNER_LABELS[pts.length]}</b>. Imagine standing at Player A's end looking toward the net.</> : 'Drag any point to fine-tune. The blue outline, orange net and centre line should sit on the real table.'}
          </div>
        </div>
      </div>
      <div className="calib-tools">
        <span className="muted tnum">{pts.length}/4 corners</span>
        <span style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="chip-btn" onClick={undo} disabled={!pts.length}><Icon name="undo" size={16} />Undo</button>
          <button type="button" className="chip-btn" onClick={reset} disabled={!pts.length}><Icon name="refresh" size={16} />Reset</button>
        </span>
      </div>
      <div className="calib" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <canvas className="view" ref={viewRef} width={W} height={H} data-testid="calib-canvas" />
        {loupe && (
          <canvas
            ref={loupeRef}
            className="loupe"
            width={120}
            height={120}
            style={{ left: Math.max(loupe.x - 60, 0), top: Math.max(loupe.y - 150, 0) }}
          />
        )}
      </div>
      <div className="btn-row">
        <button className="btn accent big block" disabled={!ok} onClick={() => onConfirm(pts as Calibration['corners'])} data-testid="calib-confirm"><Icon name="check" size={18} />Confirm calibration</button>
      </div>
      {pts.length === 4 && ok && <div className="notice ok"><Icon name="check" size={18} /><span>Table shape looks right. Check the outline, then confirm.</span></div>}
      {pts.length === 4 && !ok && <div className="notice error">The corners don't form a sensible table shape. Check the order (A-left, A-right, B-right, B-left) and drag points to fix.</div>}
    </div>
  );
}

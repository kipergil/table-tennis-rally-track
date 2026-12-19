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

interface View {
  /** zoom factor: 1 = whole frame fits the box */
  s: number;
  /** image-space coordinates of the top-left visible pixel */
  ox: number;
  oy: number;
}

const MAX_ZOOM = 8;
const LOUPE = 168; // css px
const TAP_SLOP = 8; // css px a finger may wander and still count as a tap

export function Calibrator({ frame, initial, onConfirm }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLCanvasElement>(null);
  const loupeRef = useRef<HTMLCanvasElement>(null);
  const [pts, setPts] = useState<Pt[]>(initial ?? []);
  const [sel, setSel] = useState<number | null>(initial?.length ? initial.length - 1 : null);
  const [view, setView] = useState<View>({ s: 1, ox: 0, oy: 0 });
  /** finger position (css px in the box) while a point is being dragged, for the magnifier */
  const [loupe, setLoupe] = useState<{ x: number; y: number } | null>(null);
  const W = frame.width;
  const H = frame.height;
  const boxW = boxRef.current?.clientWidth ?? 0;
  const boxH = boxRef.current?.clientHeight ?? 0;
  // as big as fits in the frame box, so it never hides more than it shows
  const loupeSize = Math.round(Math.max(96, Math.min(LOUPE, boxH - 16)));

  // gesture state lives in refs: pointer events arrive faster than React renders
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<
    | { kind: 'tap'; id: number; sx: number; sy: number; moved: boolean; view: View }
    | { kind: 'drag'; id: number; idx: number; lastX: number; lastY: number }
    | { kind: 'pinch'; d0: number; mid0: Pt; view: View }
    | null
  >(null);

  const clampView = useCallback((v: View): View => {
    const s = Math.min(MAX_ZOOM, Math.max(1, v.s));
    return { s, ox: Math.min(Math.max(0, v.ox), W - W / s), oy: Math.min(Math.max(0, v.oy), H - H / s) };
  }, [W, H]);

  /** css px inside the box -> image px, for a given view */
  const cssToImage = useCallback((x: number, y: number, v: View = view) => {
    const r = viewRef.current!.getBoundingClientRect();
    return { x: v.ox + ((x / r.width) * W) / v.s, y: v.oy + ((y / r.height) * H) / v.s };
  }, [view, W, H]);
  const local = (e: { clientX: number; clientY: number }) => {
    const r = viewRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  /** css px per image px at the current zoom */
  const cssPerPx = () => (viewRef.current!.getBoundingClientRect().width / W) * view.s;

  const draw = useCallback(() => {
    const c = viewRef.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    ctx.setTransform(view.s, 0, 0, view.s, -view.ox * view.s, -view.oy * view.s);
    ctx.imageSmoothingEnabled = view.s < 3;
    ctx.drawImage(frame, 0, 0, W, H);
    // overlay sizes are in screen pixels, whatever the video resolution, screen width or zoom
    const shown = c.getBoundingClientRect().width || W;
    const k = W / shown / view.s;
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
      // a ring with a hole, so the exact corner under the point stays visible
      const r = 13 * k;
      ctx.lineWidth = 3 * k;
      ctx.strokeStyle = '#0B0E13';
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 2 * k;
      ctx.strokeStyle = i === sel ? '#E8A97E' : '#fff';
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p.x - r * 0.45, p.y); ctx.lineTo(p.x + r * 0.45, p.y); ctx.moveTo(p.x, p.y - r * 0.45); ctx.lineTo(p.x, p.y + r * 0.45); ctx.stroke();
      ctx.fillStyle = i === sel ? '#E8A97E' : '#fff';
      ctx.font = `700 ${13 * k}px Inter, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), p.x + r * 1.45, p.y - r * 1.45);
    });
  }, [frame, pts, W, H, view, sel]);

  useEffect(draw, [draw]);
  // the canvas is drawn in its own pixels; redraw when its on-screen size changes
  useEffect(() => {
    const c = viewRef.current;
    if (!c || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(c);
    return () => ro.disconnect();
  }, [draw]);

  // magnifier: 4x the current zoom around the dragged point
  useEffect(() => {
    const l = loupeRef.current;
    if (!l || !loupe || sel === null || !pts[sel]) return;
    const ctx = l.getContext('2d')!;
    const dpr = l.width / loupeSize;
    const at = pts[sel];
    // css px per image px inside the loupe: 4x the view, and never less than 3 (real detail even at Fit)
    const css = Math.max(cssPerPx() * 4, 3);
    const half = loupeSize / 2 / css;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, l.width, l.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(frame, at.x - half, at.y - half, 2 * half, 2 * half, 0, 0, l.width, l.height);
    const c = l.width / 2;
    ctx.strokeStyle = '#ff4d4d';
    ctx.lineWidth = dpr;
    ctx.beginPath();
    ctx.moveTo(c, 0); ctx.lineTo(c, c - 8 * dpr); ctx.moveTo(c, c + 8 * dpr); ctx.lineTo(c, l.height);
    ctx.moveTo(0, c); ctx.lineTo(c - 8 * dpr, c); ctx.moveTo(c + 8 * dpr, c); ctx.lineTo(l.width, c);
    ctx.stroke();
  }, [loupe, pts, sel, frame, view, loupeSize]);

  // iOS: stop the page from pinch-zooming or showing its text magnifier over the frame;
  // zooming happens inside the frame instead
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    // (buttons inside the frame still need their tap, so they are left alone)
    const stop = (e: TouchEvent) => { if (!(e.target as Element).closest('button')) e.preventDefault(); };
    el.addEventListener('touchstart', stop, { passive: false });
    el.addEventListener('touchmove', stop, { passive: false });
    el.addEventListener('gesturestart', stop as EventListener);
    return () => {
      el.removeEventListener('touchstart', stop);
      el.removeEventListener('touchmove', stop);
      el.removeEventListener('gesturestart', stop as EventListener);
    };
  }, []);

  const nearest = (p: Pt) => {
    let best = -1;
    let bd = 30 / cssPerPx();
    pts.forEach((q, i) => { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; best = i; } });
    return best;
  };

  const startPinch = () => {
    const [a, b] = [...pointers.current.values()];
    gesture.current = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, mid0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, view };
    setLoupe(null);
  };

  const onDown = (e: React.PointerEvent) => {
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    if (pointers.current.size === 2) return startPinch();
    if (pointers.current.size > 2) return;
    const n = nearest(cssToImage(p.x, p.y));
    if (n >= 0) {
      // the point moves by the finger's movement, not to the finger, so it is never hidden under it
      gesture.current = { kind: 'drag', id: e.pointerId, idx: n, lastX: p.x, lastY: p.y };
      setSel(n);
      setLoupe(p);
    } else gesture.current = { kind: 'tap', id: e.pointerId, sx: p.x, sy: p.y, moved: false, view };
  };

  const onMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    const g = gesture.current;
    if (!g) return;
    const r = viewRef.current!.getBoundingClientRect();
    if (g.kind === 'pinch' && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const s = Math.min(MAX_ZOOM, Math.max(1, g.view.s * (d / g.d0)));
      // keep the image point under the starting midpoint under the current midpoint
      const ix = g.view.ox + ((g.mid0.x / r.width) * W) / g.view.s;
      const iy = g.view.oy + ((g.mid0.y / r.height) * H) / g.view.s;
      setView(clampView({ s, ox: ix - ((mid.x / r.width) * W) / s, oy: iy - ((mid.y / r.height) * H) / s }));
    } else if (g.kind === 'drag' && g.id === e.pointerId) {
      const k = 1 / cssPerPx();
      const dx = (p.x - g.lastX) * k;
      const dy = (p.y - g.lastY) * k;
      g.lastX = p.x;
      g.lastY = p.y;
      setPts((arr) => arr.map((q, i) => (i === g.idx ? { x: Math.min(W, Math.max(0, q.x + dx)), y: Math.min(H, Math.max(0, q.y + dy)) } : q)));
      setLoupe(p);
    } else if (g.kind === 'tap' && g.id === e.pointerId) {
      if (Math.hypot(p.x - g.sx, p.y - g.sy) > TAP_SLOP) g.moved = true;
      // one finger on empty frame pans when zoomed in
      if (g.moved && g.view.s > 1) {
        setView(clampView({ ...g.view, ox: g.view.ox - (((p.x - g.sx) / r.width) * W) / g.view.s, oy: g.view.oy - (((p.y - g.sy) / r.height) * H) / g.view.s }));
      }
    }
  };

  const onUp = (e: React.PointerEvent) => {
    const g = gesture.current;
    pointers.current.delete(e.pointerId);
    if (g?.kind === 'tap' && g.id === e.pointerId && !g.moved && pts.length < 4) {
      const p = cssToImage(g.sx, g.sy);
      setPts([...pts, p]);
      setSel(pts.length);
    }
    if (g?.kind === 'pinch') {
      // lifting one finger of a pinch ends it; the other finger does nothing until lifted
      gesture.current = pointers.current.size ? { kind: 'tap', id: -1, sx: 0, sy: 0, moved: true, view } : null;
      return;
    }
    if (!pointers.current.size) gesture.current = null;
    setLoupe(null);
  };

  const zoomBy = (f: number, at?: Pt) => {
    const r = viewRef.current!.getBoundingClientRect();
    const c = at ?? cssToImage(r.width / 2, r.height / 2);
    const s = Math.min(MAX_ZOOM, Math.max(1, view.s * f));
    setView(clampView({ s, ox: c.x - W / s / 2, oy: c.y - H / s / 2 }));
  };
  const nudge = (dx: number, dy: number) => {
    if (sel === null) return;
    // one step = one screen pixel at the current zoom, never less than a tenth of an image pixel
    const step = Math.max(0.1, 1 / cssPerPx());
    setPts((arr) => arr.map((q, i) => (i === sel ? { x: q.x + dx * step, y: q.y + dy * step } : q)));
  };

  const undo = () => { gesture.current = null; setLoupe(null); setPts((arr) => arr.slice(0, -1)); setSel((s) => (s !== null && s >= pts.length - 1 ? (pts.length >= 2 ? pts.length - 2 : null) : s)); };
  const reset = () => { gesture.current = null; setLoupe(null); setPts([]); setSel(null); setView({ s: 1, ox: 0, oy: 0 }); };

  const ok = validCorners(pts, W, H);
  const next = Math.min(pts.length, 3);
  const mini = [
    [8, 56], [56, 56], [56, 4], [8, 4],
  ];
  const loupeLeft = loupe && loupe.x < boxW / 2 ? boxW - loupeSize - 8 : 8;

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
          <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>Pinch or use + to zoom in, drag with one finger to move around. A dragged point moves with your finger, not under it.</div>
        </div>
      </div>
      <div className="calib-tools">
        <span className="muted tnum">{pts.length}/4 corners</span>
        <span style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="chip-btn" onClick={undo} disabled={!pts.length}><Icon name="undo" size={16} />Undo</button>
          <button type="button" className="chip-btn" onClick={reset} disabled={!pts.length}><Icon name="refresh" size={16} />Reset</button>
        </span>
      </div>
      <div
        className="calib"
        ref={boxRef}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas className="view" ref={viewRef} width={W} height={H} data-testid="calib-canvas" />
        {loupe && (
          <canvas
            ref={loupeRef}
            className="loupe"
            width={loupeSize * 2}
            height={loupeSize * 2}
            style={{ left: loupeLeft, top: 8, width: loupeSize, height: loupeSize }}
            data-testid="calib-loupe"
          />
        )}
        <div className={`zoom-ctl ${loupe ? 'hidden' : ''}`} onPointerDown={(e) => e.stopPropagation()}>
          <button type="button" aria-label="Zoom in" onClick={() => zoomBy(2, sel !== null ? pts[sel] : undefined)} disabled={view.s >= MAX_ZOOM}>+</button>
          <button type="button" aria-label="Zoom out" onClick={() => zoomBy(0.5)} disabled={view.s <= 1}>−</button>
          <button type="button" aria-label="Fit whole frame" onClick={() => setView({ s: 1, ox: 0, oy: 0 })} disabled={view.s <= 1} className="fit">Fit</button>
        </div>
        {view.s > 1 && <div className="zoom-badge tnum">{view.s.toFixed(1)}×</div>}
      </div>
      {sel !== null && pts[sel] && (
        <div className="nudge" data-testid="calib-nudge">
          <span className="seg" role="group" aria-label="Point to adjust">
            {pts.map((_, i) => (
              <button key={i} type="button" className={i === sel ? 'on' : ''} onClick={() => setSel(i)} aria-pressed={i === sel}>{i + 1}</button>
            ))}
          </span>
          <span className="pad">
            <button type="button" aria-label="Move left" onClick={() => nudge(-1, 0)}><Icon name="chevronL" size={18} /></button>
            <button type="button" aria-label="Move up" onClick={() => nudge(0, -1)}><Icon name="chevronR" size={18} className="rot-up" /></button>
            <button type="button" aria-label="Move down" onClick={() => nudge(0, 1)}><Icon name="chevronR" size={18} className="rot-down" /></button>
            <button type="button" aria-label="Move right" onClick={() => nudge(1, 0)}><Icon name="chevronR" size={18} /></button>
          </span>
          <button type="button" className="chip-btn" onClick={() => zoomBy(view.s >= 4 ? 1 : 4 / view.s, pts[sel])}>Zoom to {sel + 1}</button>
        </div>
      )}
      <div className="btn-row">
        <button className="btn accent big block" disabled={!ok} onClick={() => onConfirm(pts as Calibration['corners'])} data-testid="calib-confirm"><Icon name="check" size={18} />Confirm calibration</button>
      </div>
      {pts.length === 4 && ok && <div className="notice ok"><Icon name="check" size={18} /><span>Table shape looks right. Check the outline, then confirm.</span></div>}
      {pts.length === 4 && !ok && <div className="notice error">The corners don't form a sensible table shape. Check the order (A-left, A-right, B-right, B-left) and drag points to fix.</div>}
    </div>
  );
}

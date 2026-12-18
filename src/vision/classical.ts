export interface Candidate {
  x: number;
  y: number;
  score: number;
  area: number;
}

export interface Roi {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface ClassicalOptions {
  /** per-channel luminance change that counts as motion */
  motionThreshold?: number;
  minArea?: number;
  maxArea?: number;
  /** minimum of R,G,B for a pixel to count as a (white) ball pixel */
  whiteMin?: number;
  /** maximum spread max(R,G,B)-min(R,G,B) for a white ball pixel (camera tints included) */
  whiteSpread?: number;
  /** minimum luminance gain over the previous frame (where the ball arrives, not where it left) */
  brighten?: number;
  /** reject blobs inside a moving region larger than this (players' bodies, rackets) */
  maxMotionArea?: number;
}

/**
 * Classical fallback ball detector: frame differencing restricted to ball-coloured
 * (white / orange) pixels inside a region of interest, then connected components filtered by
 * size and compactness. Low accuracy compared with a trained model; sensitive to white shoes,
 * rackets and bright clothing. Runs in a worker on downscaled frames.
 */
export class ClassicalBallDetector {
  private prev: Uint8Array | null = null;
  private readonly motion: number;
  private readonly minArea: number;
  private readonly maxArea: number;
  private readonly whiteMin: number;
  private readonly whiteSpread: number;
  private readonly brighten: number;
  private readonly maxMotionArea: number;

  constructor(
    readonly width: number,
    readonly height: number,
    opts: ClassicalOptions = {},
  ) {
    // tuned on real 120 fps match footage (OpenTTGames) with labelled ball positions
    const k = width / 960;
    this.motion = opts.motionThreshold ?? 12;
    this.minArea = opts.minArea ?? 3;
    this.maxArea = opts.maxArea ?? 260;
    this.whiteMin = opts.whiteMin ?? 80;
    this.whiteSpread = opts.whiteSpread ?? 120;
    this.brighten = opts.brighten ?? 8;
    // the 3 px dilation adds a fixed margin, so small analysis sizes keep the 960 px limit
    this.maxMotionArea = opts.maxMotionArea ?? 800 * Math.max(1, k * k);
  }

  reset() {
    this.prev = null;
  }

  /** @param rgba RGBA pixels of a width x height frame */
  detect(rgba: Uint8ClampedArray, roi: Roi): Candidate[] {
    const { width: W, height: H } = this;
    const gray = new Uint8Array(W * H);
    for (let i = 0, p = 0; i < gray.length; i++, p += 4)
      gray[i] = (rgba[p] * 77 + rgba[p + 1] * 151 + rgba[p + 2] * 28) >> 8;
    const prev = this.prev;
    this.prev = gray;
    if (!prev) return [];

    const x0 = Math.max(1, Math.floor(roi.x0));
    const y0 = Math.max(1, Math.floor(roi.y0));
    const x1 = Math.min(W - 2, Math.ceil(roi.x1));
    const y1 = Math.min(H - 2, Math.ceil(roi.y1));
    const rw = x1 - x0 + 1;
    const rh = y1 - y0 + 1;
    if (rw <= 0 || rh <= 0) return [];
    const mask = new Uint8Array(rw * rh);
    const moving = new Uint8Array(rw * rh);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * W + x;
        const dg = gray[i] - prev[i];
        if (Math.abs(dg) <= this.motion) continue;
        moving[(y - y0) * rw + (x - x0)] = 1;
        if (dg < this.brighten) continue;
        const p = i * 4;
        const r = rgba[p];
        const g = rgba[p + 1];
        const b = rgba[p + 2];
        const mn = Math.min(r, g, b);
        const mx = Math.max(r, g, b);
        const white = mn > this.whiteMin && mx - mn < this.whiteSpread;
        const orange = r > 170 && g > 70 && g < 200 && b < 120 && r - b > 80;
        if (white || orange) mask[(y - y0) * rw + (x - x0)] = 1;
      }
    }

    const stack: number[] = [];
    // size of the moving region each pixel belongs to (only computed when the filter is on)
    let regionArea: Int32Array | null = null;
    if (Number.isFinite(this.maxMotionArea)) {
      // dilate so a body's fragmented edge motion merges into one large region
      const R = 3;
      const tmp = new Uint8Array(rw * rh);
      for (let y = 0; y < rh; y++) {
        let run = -1;
        for (let x = 0; x < rw; x++) if (moving[y * rw + x] === 1) run = x;
          else if (run >= 0 && x - run <= R) tmp[y * rw + x] = 1;
        for (let x = 0; x < rw; x++) if (moving[y * rw + x] === 1) tmp[y * rw + x] = 1;
        run = -1;
        for (let x = rw - 1; x >= 0; x--) if (moving[y * rw + x] === 1) run = x;
          else if (run >= 0 && run - x <= R) tmp[y * rw + x] = 1;
      }
      moving.fill(0);
      for (let x = 0; x < rw; x++) {
        let run = -1;
        for (let y = 0; y < rh; y++) if (tmp[y * rw + x] === 1) { run = y; moving[y * rw + x] = 1; }
          else if (run >= 0 && y - run <= R) moving[y * rw + x] = 1;
        run = -1;
        for (let y = rh - 1; y >= 0; y--) if (tmp[y * rw + x] === 1) run = y;
          else if (run >= 0 && run - y <= R) moving[y * rw + x] = 1;
      }
      const label = new Int32Array(rw * rh);
      const sizes: number[] = [0];
      for (let i = 0; i < moving.length; i++) {
        if (moving[i] !== 1 || label[i]) continue;
        const id = sizes.length;
        let n = 0;
        label[i] = id;
        stack.push(i);
        while (stack.length) {
          const c = stack.pop()!;
          n++;
          const cx = c % rw;
          const cy = (c / rw) | 0;
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const nx = cx + dx;
              const ny = cy + dy;
              if (nx < 0 || ny < 0 || nx >= rw || ny >= rh) continue;
              const ni = ny * rw + nx;
              if (moving[ni] === 1 && !label[ni]) {
                label[ni] = id;
                stack.push(ni);
              }
            }
        }
        sizes.push(n);
      }
      regionArea = new Int32Array(rw * rh);
      for (let i = 0; i < label.length; i++) if (label[i]) regionArea[i] = sizes[label[i]];
    }
    const out: Candidate[] = [];
    for (let i = 0; i < mask.length; i++) {
      if (mask[i] !== 1) continue;
      let area = 0;
      let sx = 0;
      let sy = 0;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      stack.push(i);
      mask[i] = 2;
      while (stack.length) {
        const c = stack.pop()!;
        const cx = c % rw;
        const cy = (c / rw) | 0;
        area++;
        sx += cx;
        sy += cy;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= rw || ny >= rh) continue;
            const ni = ny * rw + nx;
            if (mask[ni] === 1) {
              mask[ni] = 2;
              stack.push(ni);
            }
          }
      }
      if (area < this.minArea || area > this.maxArea) continue;
      if (regionArea && regionArea[i] > this.maxMotionArea) continue;
      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      const aspect = Math.min(bw, bh) / Math.max(bw, bh);
      const fill = area / (bw * bh);
      // motion blur stretches the ball along its path, so be lenient with aspect
      if (aspect < 0.25) continue;
      out.push({
        x: x0 + sx / area + 0.5,
        y: y0 + sy / area + 0.5,
        score: Math.min(1, 0.4 * fill + 0.4 * aspect + 0.2 * Math.min(1, area / 20)),
        area,
      });
    }
    return out;
  }
}

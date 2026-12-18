#!/usr/bin/env python3
"""Render a synthetic table-tennis clip from scripts/export-sim.ts output.
Usage: render-fixture.py sim.json out.webm [vp8|vp9|h264]
Draws a perspective table, floor, a distractor (moving white 'shirt' blob), sensor noise and a
white ball; pipes raw frames into ffmpeg."""
import json, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw

sim = json.load(open(sys.argv[1]))
out = sys.argv[2]
codec = sys.argv[3] if len(sys.argv) > 3 else 'vp8'
W, H, FPS = sim['w'], sim['h'], sim['fps']
S = 3  # supersampling for the ball
corners = [(c['x'], c['y']) for c in sim['corners']]  # A-left, A-right, B-right, B-left

base = Image.new('RGB', (W, H), (122, 58, 49))
d = ImageDraw.Draw(base)
d.rectangle([0, 0, W, int(H * 0.28)], fill=(38, 55, 110))  # back wall
d.polygon(corners, fill=(28, 52, 140))
d.line(corners + [corners[0]], fill=(235, 235, 235), width=2)
mid_a = ((corners[0][0] + corners[1][0]) / 2, (corners[0][1] + corners[1][1]) / 2)
mid_b = ((corners[2][0] + corners[3][0]) / 2, (corners[2][1] + corners[3][1]) / 2)
d.line([mid_a, mid_b], fill=(235, 235, 235), width=1)
# net: line across the middle of the table
na = ((corners[0][0] + corners[3][0]) / 2, (corners[0][1] + corners[3][1]) / 2)
nb = ((corners[1][0] + corners[2][0]) / 2, (corners[1][1] + corners[2][1]) / 2)
d.line([na, nb], fill=(240, 240, 240), width=3)
base_np = np.asarray(base).astype(np.int16)

enc = {'vp8': ['-c:v', 'libvpx', '-b:v', '4M', '-crf', '8'],
       'vp9': ['-c:v', 'libvpx-vp9', '-b:v', '3M', '-crf', '18'],
       'h264': ['-c:v', 'libx264', '-preset', 'fast', '-crf', '14', '-pix_fmt', 'yuv420p']}[codec]
ff = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}',
                       '-r', str(FPS), '-i', '-'] + enc + [out], stdin=subprocess.PIPE)
rng = np.random.default_rng(1)
for k, f in enumerate(sim['frames']):
    img = base_np.copy()
    t = k / FPS
    # distractor: slowly drifting white blob (a 'shirt'), larger than any ball
    sx = int(W * 0.12 + 40 * np.sin(t * 0.8)); sy = int(H * 0.45)
    img[sy - 40:sy + 40, sx - 24:sx + 24] = (225, 225, 225)
    img += rng.integers(-3, 4, size=img.shape, dtype=np.int16)
    frame = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
    if f is not None:
        big = Image.new('RGBA', (24 * S, 24 * S), (0, 0, 0, 0))
        bd = ImageDraw.Draw(big)
        r = 3.6 * S
        bd.ellipse([12 * S - r, 12 * S - r, 12 * S + r, 12 * S + r], fill=(252, 252, 252, 255))
        small = big.resize((24, 24), Image.LANCZOS)
        frame.paste(small, (int(round(f['x'])) - 12, int(round(f['y'])) - 12), small)
    ff.stdin.write(frame.tobytes())
ff.stdin.close()
ff.wait()
print('rendered', out, len(sim['frames']), 'frames')

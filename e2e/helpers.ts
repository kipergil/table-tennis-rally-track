import { expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const fx = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
export const FIXTURE_MP4 = fx('rally-sim-vp9.mp4');
export const FIXTURE_MP4_FASTSTART = fx('rally-sim-vp9-faststart.mp4');
export const FIXTURE_H264 = fx('rally-sim-h264.mp4');
export const FIXTURE_WEBM = fx('rally-sim.webm');
export const truth = JSON.parse(readFileSync(fx('rally-sim.truth.json'), 'utf8')) as {
  w: number;
  h: number;
  duration: number;
  corners: { x: number; y: number }[];
  truth: { start: number; end: number; shots: { t: number; hitter: string; speedKmh: number }[] }[];
};

/** Upload a fixture and tap its 4 table corners in the calibrator. */
export async function uploadAndCalibrate(page: Page, file = FIXTURE_MP4) {
  await page.goto('/');
  await page.getByTestId('go-upload').click();
  await page.getByTestId('file-input').setInputFiles(file);
  const canvas = page.getByTestId('calib-canvas');
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  for (const c of truth.corners) {
    await page.mouse.click(box.x + (c.x / truth.w) * box.width, box.y + (c.y / truth.h) * box.height);
  }
  await expect(page.getByTestId('calib-confirm')).toBeEnabled();
}

/** Read per-rally {shots, top speed} from the replay dashboard by paging through the rallies. */
export async function readRallies(page: Page) {
  const index = await page.getByTestId('rally-index').innerText();
  const n = parseInt(index.split('/')[1]);
  const out: { shots: number; top: number | null }[] = [];
  for (let i = 0; i < n; i++) {
    const shots = parseInt(await page.getByTestId('shots').innerText());
    const sp = parseInt((await page.getByTestId('speed').innerText()).replace(/\D/g, ''));
    out.push({ shots, top: Number.isNaN(sp) ? null : sp });
    if (i < n - 1) await page.getByRole('button', { name: /Next/ }).click();
  }
  return out;
}

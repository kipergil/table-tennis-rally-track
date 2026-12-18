import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const BLACK_START = fileURLToPath(new URL('./fixtures/blackstart-vp9.mp4', import.meta.url));

test('calibration frame is not black even when the clip starts with black frames', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('go-upload').click();
  await page.getByTestId('file-input').setInputFiles(BLACK_START);
  const canvas = page.getByTestId('calib-canvas');
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  const maxLuma = await canvas.evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let m = 0;
    for (let i = 0; i < d.length; i += 4 * 37) m = Math.max(m, d[i], d[i + 1], d[i + 2]);
    return m;
  });
  expect(maxLuma).toBeGreaterThan(40);
});

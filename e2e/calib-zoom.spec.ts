import { expect, test } from '@playwright/test';
import { FIXTURE_MP4, truth } from './helpers';

test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

test('calibrator: pinch and buttons zoom inside the frame, points can be nudged, the page never zooms', async ({ page, context }) => {
  await page.goto('/');
  await page.getByTestId('go-upload').click();
  await page.getByTestId('file-input').setInputFiles(FIXTURE_MP4);
  const canvas = page.getByTestId('calib-canvas');
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  for (const c of truth.corners)
    await page.touchscreen.tap(box.x + (c.x / truth.w) * box.width, box.y + (c.y / truth.h) * box.height);
  await expect(page.getByTestId('calib-confirm')).toBeEnabled();

  // two-finger pinch zooms the frame, not the page
  const cdp = await context.newCDPSession(page);
  const touch = (type: string, pts: [number, number][]) =>
    cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await touch('touchStart', [[cx - 20, cy], [cx + 20, cy]]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [[cx - 20 - i * 8, cy], [cx + 20 + i * 8, cy]]);
  await touch('touchEnd', []);
  await expect(page.locator('.zoom-badge')).toContainText('×');
  expect(await page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(1);

  await page.getByRole('button', { name: 'Fit whole frame' }).click();
  await expect(page.locator('.zoom-badge')).toHaveCount(0);

  // select a point, zoom to it, nudge it
  await page.getByTestId('calib-nudge').getByRole('button', { name: '2', exact: true }).click();
  await page.getByRole('button', { name: 'Zoom to 2' }).click();
  await expect(page.locator('.zoom-badge')).toHaveText('4.0×');
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Move right' }).click();
  await expect(page.getByTestId('calib-confirm')).toBeEnabled();
});

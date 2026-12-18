import { expect, test } from '@playwright/test';

test.use({
  permissions: ['camera'],
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  },
});

test('live mode: camera -> calibrate -> analyse+record -> stop -> saved session opens', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('go-live').click();
  await page.getByTestId('start-camera').click();
  await expect(page.getByTestId('calibrate')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('calibrate').click();
  const canvas = page.getByTestId('calib-canvas');
  await expect(canvas).toBeVisible();
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  // a plausible quadrilateral (A-left, A-right, B-right, B-left)
  for (const [fx, fy] of [[0.15, 0.85], [0.85, 0.85], [0.7, 0.45], [0.3, 0.45]])
    await page.mouse.click(box.x + fx * box.width, box.y + fy * box.height);
  await page.getByTestId('calib-confirm').click();
  await page.getByTestId('start-run').click();
  await expect(page.getByTestId('stop-run')).toBeVisible();
  await page.waitForTimeout(3000);
  await page.getByTestId('stop-run').click();
  // the session is saved and the replay dashboard opens (no rallies expected from the fake camera)
  await expect(page.getByTestId('stats-strip')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Home' }).click();
  await expect(page.locator('.session .display', { hasText: /^Live / })).toBeVisible();
});

test('live mode: camera permission denied shows a clear message', async ({ browser }) => {
  const ctx = await browser.newContext({ permissions: [] });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
  });
  await page.goto('/');
  await page.getByTestId('go-live').click();
  await page.getByTestId('start-camera').click();
  await expect(page.getByText(/permission was denied/i)).toBeVisible();
  await ctx.close();
});

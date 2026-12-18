import { expect, test } from '@playwright/test';
import { uploadAndCalibrate } from './helpers';

test('technique: demo session offers timing only and reports per-shot timing', async ({ page }) => {
  await page.goto('/?demo=1');
  const panel = page.getByTestId('technique');
  await expect(panel).toContainText('Needs the video');
  await page.getByTestId('technique-run').click();
  await expect(page.getByTestId('technique-report')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('technique-shot').first()).toBeVisible();
  await expect(panel).toContainText(/Timing (Rising|Top of bounce|Falling)/);
});

test('technique: pose model runs on an uploaded video and says so when no player is visible', async ({ page }) => {
  test.setTimeout(240_000);
  await uploadAndCalibrate(page);
  await page.getByTestId('calib-confirm').click();
  await expect(page.getByTestId('stats-strip')).toBeVisible({ timeout: 120_000 });
  await page.getByTestId('technique-run').click();
  const report = page.getByTestId('technique-report');
  await expect(report).toBeVisible({ timeout: 180_000 });
  // the synthetic fixture has no people in it
  await expect(report).toContainText('No player could be found');
  await expect(page.getByTestId('technique')).not.toContainText('failed');
});

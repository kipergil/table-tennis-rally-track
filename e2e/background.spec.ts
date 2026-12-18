import { expect, test } from '@playwright/test';
import { uploadAndCalibrate } from './helpers';

test('upload analysis keeps running in the background and a toast opens the results', async ({ page }) => {
  await uploadAndCalibrate(page);
  await page.getByTestId('calib-confirm').click();
  await expect(page.getByTestId('progress-text')).toBeVisible();
  await expect(page.getByTestId('background-note')).toBeVisible();

  // leave the upload screen while it runs
  await page.getByRole('button', { name: 'Guide', exact: true }).click();
  await expect(page.getByTestId('guide-page')).toBeVisible();
  await expect(page.getByTestId('job-pill')).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();

  // the pill leads back to the live progress, then away again
  await page.getByTestId('job-pill').click();
  await expect(page.getByTestId('progress-text')).toBeVisible();
  await page.getByRole('button', { name: 'Home', exact: true }).click();

  const toast = page.getByTestId('toast');
  await expect(toast).toContainText('Analysis complete', { timeout: 150_000 });
  await expect(page.getByTestId('job-pill')).toHaveCount(0);
  await toast.getByRole('button', { name: 'View results' }).click();
  await expect(page.getByTestId('stats-strip')).toBeVisible();
  await expect(page.getByTestId('rally-index')).toContainText('/3');
});

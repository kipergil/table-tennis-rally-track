import { expect, test } from '@playwright/test';
import { FIXTURE_MP4, truth } from './helpers';

test('undo and reset in the calibrator', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('go-upload').click();
  await page.getByTestId('file-input').setInputFiles(FIXTURE_MP4);
  const canvas = page.getByTestId('calib-canvas');
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  const tap = async (i: number) => {
    const c = truth.corners[i];
    await page.mouse.click(box.x + (c.x / truth.w) * box.width, box.y + (c.y / truth.h) * box.height);
  };
  for (let i = 0; i < 4; i++) await tap(i);
  await expect(page.getByTestId('calib-confirm')).toBeEnabled();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByTestId('calib-confirm')).toBeDisabled();
  await expect(page.getByText('Tap corner 4 of 4')).toBeVisible();
  await tap(3);
  await expect(page.getByTestId('calib-confirm')).toBeEnabled();
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.getByText('Tap corner 1 of 4')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

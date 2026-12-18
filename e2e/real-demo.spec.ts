import { expect, test } from '@playwright/test';

// The shipped clip is H.264, which Playwright's Chromium cannot decode; the results are computed
// from the bundled ball track, so the dashboard must still render in full.
test('real match demo loads the clip, analyses the bundled track and credits the source', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('go-real-demo').click();
  await expect(page.getByTestId('credit')).toContainText('OpenTTGames', { timeout: 60_000 });
  await expect(page.getByTestId('credit').getByRole('link', { name: 'CC BY-NC-SA 4.0' })).toHaveAttribute('href', /creativecommons/);
  const strip = page.getByTestId('stats-strip');
  await expect(strip).toContainText(/Rally\s*1\s*\/\s*[2-9]/);
  await expect(page.getByTestId('real-demo-note')).toBeVisible();
  await expect(page.getByText('Left', { exact: true }).first()).toBeVisible();
});

test('?demo=real opens the real match demo directly', async ({ page }) => {
  await page.goto('/?demo=real');
  await expect(page.getByTestId('credit')).toBeVisible({ timeout: 60_000 });
});

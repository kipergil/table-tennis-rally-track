import { expect, test } from '@playwright/test';

test('guide and about pages are reachable from home and nav', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('go-guide').click();
  await expect(page.getByTestId('guide-page')).toContainText('five steps');
  await expect(page.getByTestId('guide-page').locator('li.step')).toHaveCount(5);
  await page.getByRole('button', { name: 'About', exact: true }).click();
  await expect(page.getByTestId('about-page')).toContainText('Target audience');
  await expect(page.getByTestId('about-page')).toContainText('Problems it solves');
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page.getByTestId('go-live')).toBeVisible();
});

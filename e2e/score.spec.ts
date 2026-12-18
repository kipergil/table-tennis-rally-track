import { expect, test } from '@playwright/test';

test('auto score: demo shows a running score that can be corrected', async ({ page }) => {
  await page.goto('/?demo=1');
  const score = page.getByTestId('score');
  await expect(score).toBeVisible();
  const pts = async () => [parseInt(await page.getByTestId('score-0').innerText()), parseInt(await page.getByTestId('score-1').innerText())];
  const first = await pts();
  expect(first[0] + first[1]).toBe(1); // after rally 1 exactly one point has been played
  await expect(page.getByTestId('point-call')).toContainText(/point to/);

  // give the point to the other player, then leave the rally out
  const group = score.getByRole('group', { name: 'Who won this rally' });
  const loser = group.getByRole('button', { pressed: false }).first();
  await loser.click();
  const swapped = await pts();
  expect(swapped).toEqual([first[1], first[0]]);
  await expect(page.getByTestId('point-call')).toContainText('set by you');
  await group.getByRole('button', { name: 'No point' }).click();
  expect(await pts()).toEqual([0, 0]);

  // later rallies add up
  await page.getByRole('button', { name: /Next/ }).click();
  const second = await pts();
  expect(second[0] + second[1]).toBe(1);
});

test('stroke types: demo classifies every shot from ball speed, first shot is the serve', async ({ page }) => {
  await page.goto('/?demo=1');
  await page.getByTestId('technique-run').click();
  await expect(page.getByTestId('technique-report')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('stroke-chip').first()).toContainText('Serve');
  await expect(page.getByTestId('stroke-breakdown')).toContainText('×');
});

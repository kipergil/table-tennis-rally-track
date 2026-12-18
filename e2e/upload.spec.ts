import { expect, test } from '@playwright/test';
import { FIXTURE_H264, FIXTURE_MP4, FIXTURE_MP4_FASTSTART, FIXTURE_WEBM, readRallies, truth, uploadAndCalibrate } from './helpers';

const truthShots = truth.truth.flatMap((r) => r.shots);
const truthTop = truth.truth.map((r) => Math.max(...r.shots.map((s) => s.speedKmh)));

test('demo dashboard renders every section and navigates rallies', async ({ page }) => {
  await page.goto('/?demo=1');
  await expect(page.getByTestId('stats-strip')).toBeVisible();
  await expect(page.getByTestId('rally-index')).toContainText('1/3');
  await expect(page.getByTestId('landings')).toBeVisible();
  await expect(page.getByTestId('player-A')).toBeVisible();
  await expect(page.getByTestId('player-B')).toBeVisible();
  await expect(page.getByText('Speeds and landing spots are estimates')).toBeVisible();
  await page.getByRole('button', { name: /Next/ }).click();
  await expect(page.getByTestId('rally-index')).toContainText('2/3');
  await page.getByRole('button', { name: /Prev/ }).click();
  await expect(page.getByTestId('rally-index')).toContainText('1/3');
  await page.getByPlaceholder('Add comment…').fill('nice serve');
  await page.getByPlaceholder('Add comment…').press('Enter');
  await expect(page.getByText('nice serve')).toBeVisible();
});

for (const [name, file] of [
  ['MP4 (moov at end)', FIXTURE_MP4],
  ['MP4 (fast-start)', FIXTURE_MP4_FASTSTART],
] as const) {
  test(`upload ${name}: WebCodecs analysis matches ground truth`, async ({ page }) => {
    const logs: string[] = [];
    page.on('console', (m) => logs.push(m.text()));
    await uploadAndCalibrate(page, file);
    await page.getByTestId('calib-confirm').click();
    await expect(page.getByTestId('stats-strip')).toBeVisible({ timeout: 150_000 });
    expect(logs.some((l) => l.includes('mode=webcodecs'))).toBe(true);

    const rallies = await readRallies(page);
    const shots = rallies.reduce((n, r) => n + r.shots, 0);
    console.log(`${name}: rallies ${rallies.length}/${truth.truth.length}, shots ${shots}/${truthShots.length}, top speeds ${rallies.map((r) => r.top)} vs truth ${truthTop.map((v) => v.toFixed(1))}`);
    expect(rallies.length).toBe(truth.truth.length);
    expect(shots).toBeGreaterThanOrEqual(Math.round(truthShots.length * 0.8));
    expect(shots).toBeLessThanOrEqual(truthShots.length);
    rallies.forEach((r, i) => {
      expect(r.top).not.toBeNull();
      expect(Math.abs((r.top ?? 0) - truthTop[i])).toBeLessThanOrEqual(3);
    });
  });
}

test('upload WebM falls back to playback analysis and still finds rallies', async ({ page }) => {
  const logs: string[] = [];
  page.on('console', (m) => logs.push(m.text()));
  await uploadAndCalibrate(page, FIXTURE_WEBM);
  await page.getByTestId('calib-confirm').click();
  await expect(page.getByTestId('stats-strip')).toBeVisible({ timeout: 150_000 });
  expect(logs.some((l) => l.includes('mode=fast'))).toBe(true);
  const rallies = await readRallies(page);
  console.log(`WebM fallback: rallies ${rallies.length}/${truth.truth.length}`);
  expect(rallies.length).toBeGreaterThanOrEqual(2);
});

test('H.264 MP4 either decodes via WebCodecs or reports/falls back cleanly', async ({ page }) => {
  await uploadAndCalibrate(page, FIXTURE_H264).catch(() => undefined);
  const calibrated = await page.getByTestId('calib-confirm').isEnabled().catch(() => false);
  if (!calibrated) {
    // this Chromium build cannot decode H.264 at all: the app must show a clear error, not hang
    await expect(page.getByText(/could not be decoded|re-export/i)).toBeVisible();
    return;
  }
  await page.getByTestId('calib-confirm').click();
  await expect(page.getByTestId('stats-strip')).toBeVisible({ timeout: 150_000 });
});

test('analysis can be paused and resumed, then the session is persisted', async ({ page }) => {
  await uploadAndCalibrate(page);
  await page.getByTestId('calib-confirm').click();
  await expect(page.getByTestId('progress-text')).toBeVisible();
  await page.waitForTimeout(1500);
  await page.getByTestId('pause').click();
  // very fast machines may finish before the pause lands; both outcomes are valid
  const resume = page.getByTestId('resume');
  const strip = page.getByTestId('stats-strip');
  await expect(resume.or(strip)).toBeVisible({ timeout: 30_000 });
  if (await resume.isVisible()) await resume.click();
  await expect(strip).toBeVisible({ timeout: 150_000 });
  await page.getByRole('button', { name: 'Home' }).click();
  await expect(page.getByText('rally-sim-vp9.mp4')).toBeVisible();
});

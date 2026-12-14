import { test, expect } from '@playwright/test';
import { deleteTestConfig, removePreviewOverlay, waitForAppReady } from '../fixtures/helpers';

// Screenshot baselines: Config launch panel + session replay row, Insights
// Consent types table. Element screenshots with animations disabled so
// layout/typography regressions (e.g. slider tick misalignment) fail here.
// Baselines are committed PNGs named per project + OS (see
// snapshotPathTemplate in playwright.config.ts); regenerate after intentional
// UI changes with: npx playwright test e2e/visual.spec.ts --update-snapshots

test.beforeEach(async ({ page }) => {
  await deleteTestConfig(page);
});

test.afterEach(async ({ page }) => {
  await deleteTestConfig(page);
});

test('visual: Config launch panel with Mixpanel focused', async ({ page }) => {
  await page.goto('/');
  await waitForAppReady(page);
  await removePreviewOverlay(page);
  await expect(page.getByTestId('config-platform-option-mixpanel')).toBeVisible();

  const search = page.getByTestId('config-platform-search-input');
  await search.fill('mixpanel');
  await page.getByTestId('config-platform-checkbox-mixpanel').check();
  await search.fill('');

  const panel = page.getByTestId('config-launch-panel');
  await panel.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await expect(panel).toHaveScreenshot('config-launch-panel.png', {
    animations: 'disabled',
    caret: 'hide',
    maxDiffPixelRatio: 0.01,
  });

  const replay = page.getByTestId('config-replay-row-mixpanel');
  await page.getByTestId('config-replay-sample-slider-mixpanel').fill('50');
  await replay.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await expect(replay).toHaveScreenshot('config-replay-row.png', {
    animations: 'disabled',
    caret: 'hide',
    maxDiffPixelRatio: 0.01,
  });
});

test('visual: Insights Consent types table', async ({ page }) => {
  await page.goto('/insights');
  await waitForAppReady(page);
  await removePreviewOverlay(page);
  await expect(page.getByTestId('insights-page')).toBeVisible({ timeout: 15_000 });

  const table = page.getByTestId('consent-types').locator('table');
  await table.scrollIntoViewIfNeeded();
  await page.waitForFunction(
    (selector) =>
      Array.from(document.querySelectorAll(`${selector} img`)).every(
        (img) => (img as HTMLImageElement).complete,
      ),
    '[data-testid="consent-types"]',
  );
  await page.waitForTimeout(300);
  await expect(table).toHaveScreenshot('insights-consent-types.png', {
    animations: 'disabled',
    caret: 'hide',
    maxDiffPixelRatio: 0.01,
  });
});

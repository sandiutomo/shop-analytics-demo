import { test, expect } from '@playwright/test';
import { collectPageErrors, removePreviewOverlay, waitForAppReady } from '../fixtures/helpers';

// Config page: platform picker search, logo rendering (guards the logo-asset
// set incl. downscaled Adobe/AB Tasty logos and the fbpixel rename), and the
// per-platform configure fields (group extra + autocapture dropdown).

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await waitForAppReady(page);
  await removePreviewOverlay(page);
  await expect(page.getByTestId('config-platform-option-mixpanel')).toBeVisible();
});

test('platform search filters the picker and shows the empty state', async ({ page }) => {
  const search = page.getByTestId('config-platform-search-input');
  await search.fill('mixpanel');
  await expect(page.getByTestId('config-platform-option-mixpanel')).toBeVisible();
  await expect(page.getByTestId('config-platform-option-posthog')).toHaveCount(0);
  // "N on" count only renders once at least one platform is enabled.
  await expect(page.getByTestId('config-platform-enabled-count')).toHaveCount(0);

  await search.fill('zzz-no-such-platform');
  await expect(page.getByTestId('config-platform-no-results')).toBeVisible();

  await search.fill('');
  await expect(page.getByTestId('config-platform-option-posthog')).toBeVisible();
});

test('platform logos render for updated/new assets (content loads, not monogram fallback)', async ({ page }) => {
  const errors = collectPageErrors(page);
  const platforms = [
    'abtasty',
    'adobecja',
    'adobejourneyoptimizer',
    'adobelaunch',
    'adobetarget',
    'fbpixel',
    'launchdarkly',
    'optimizely',
    'segment',
    'snowplow',
    'treasuredata',
    'xpixel',
    'ga4',
  ];
  for (const p of platforms) {
    const img = page.getByTestId(`config-platform-option-${p}`).locator('img').first();
    await expect(img, `${p} logo <img>`).toBeVisible();
    await expect
      .poll(async () => img.evaluate((el: HTMLImageElement) => ({ complete: el.complete, w: el.naturalWidth })), {
        message: `${p} logo should finish loading`,
        timeout: 10_000,
      })
      .toMatchObject({ complete: true });
    const state = await img.evaluate((el: HTMLImageElement) => ({ c: el.complete, w: el.naturalWidth }));
    expect(state.w, `${p} logo naturalWidth`).toBeGreaterThan(0);
  }
  expect(errors).toEqual([]);
});

test('enabling Mixpanel reveals group extra field and autocapture dropdown', async ({ page }) => {
  await page.getByTestId('config-platform-search-input').fill('mixpanel');
  await page.getByTestId('config-platform-checkbox-mixpanel').check();

  await expect(page.getByTestId('config-configure-section')).toBeVisible();
  await expect(page.getByTestId('config-extra-input-mixpanel')).toBeVisible();
  await expect(page.getByTestId('config-autocapture-switch-mixpanel')).toBeVisible();

  const trigger = page.getByTestId('config-autocapture-mixpanel-dropdown');
  await expect(trigger).toBeVisible();
  await trigger.click();
  // At least one autocapture option item renders with closeOnClick=false behaviour.
  const firstOption = page.getByTestId('config-autocapture-option-mixpanel-pageview');
  await expect(firstOption).toBeVisible();
  await expect(page.getByTestId('config-autocapture-mixpanel-toggle-all')).toBeVisible();
  await page.keyboard.press('Escape');

  // Turn the platform back off so the shared dev config stays clean (nothing is saved in this spec).
  await page.getByTestId('config-platform-checkbox-mixpanel').uncheck();
});

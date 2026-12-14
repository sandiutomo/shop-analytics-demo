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

test('pricing legend and per-platform pricing tiers are shown and searchable', async ({ page }) => {
  await expect(page.getByTestId('config-pricing-legend')).toBeVisible();
  await expect(page.getByTestId('config-pricing-legend-free')).toContainText('Free');
  await expect(page.getByTestId('config-pricing-legend-free_limited')).toContainText('Free tier / trial');
  await expect(page.getByTestId('config-pricing-legend-paid')).toContainText('Paid license');

  const search = page.getByTestId('config-platform-search-input');

  await search.fill('mixpanel');
  await expect(page.getByTestId('config-pricing-mixpanel')).toHaveAttribute('data-tier', 'free_limited');
  await expect(page.getByTestId('config-pricing-mixpanel')).toContainText('Free tier');

  await search.fill('fathom');
  await expect(page.getByTestId('config-pricing-fathom')).toHaveAttribute('data-tier', 'paid');
  await expect(page.getByTestId('config-pricing-fathom')).toContainText('Paid');

  await search.fill('clarity');
  await expect(page.getByTestId('config-pricing-clarity')).toHaveAttribute('data-tier', 'free');
  await expect(page.getByTestId('config-pricing-clarity')).toContainText('Free');

  // Pricing labels are searchable: "paid" keeps paid-license platforms only.
  await search.fill('paid');
  await expect(page.getByTestId('config-platform-option-adobe')).toBeVisible();
  await expect(page.getByTestId('config-platform-option-ga4')).toHaveCount(0);
  await search.fill('');
});

test('consent toggle description swaps and removed Config labels stay gone', async ({ page }) => {
  const desc = page.getByTestId('config-require-consent-description');
  const toggle = page.getByTestId('config-require-consent-switch');
  await toggle.scrollIntoViewIfNeeded();
  await expect(desc).toBeVisible();

  const waitText = 'Tags wait for the visitor’s consent before firing; Google tags load right away but stay quiet until consent is given.';
  const noBannerText = 'No banner. Tags fire immediately.';

  if ((await toggle.getAttribute('aria-checked')) === 'true') {
    await expect(desc).toHaveText(waitText);
    await toggle.click();
    await expect(desc).toHaveText(noBannerText);
    await toggle.click();
    await expect(desc).toHaveText(waitText);
  } else {
    await expect(desc).toHaveText(noBannerText);
    await toggle.click();
    await expect(desc).toHaveText(waitText);
    await toggle.click();
    await expect(desc).toHaveText(noBannerText);
  }

  // Removed clutter stays removed: summary pill, identify note, pricing
  // footnote, and the consent Status line.
  await expect(page.getByTestId('config-event-user-data-summary')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('identify(user_id) on load');
  await expect(page.locator('body')).not.toContainText('Simplified guide: check vendor pricing.');
  await expect(page.locator('body')).not.toContainText('Status:');
});

test('enabling Mixpanel reveals group extra field and autocapture dropdown', async ({ page }) => {
  await page.getByTestId('config-platform-search-input').fill('mixpanel');
  await page.getByTestId('config-platform-checkbox-mixpanel').check();

  await expect(page.getByTestId('config-configure-section')).toBeVisible();
  // Configure selected merged into the Launch panel, with no pricing pill.
  await expect(page.getByTestId('config-launch-panel').getByTestId('config-configure-section')).toBeVisible();
  await expect(page.getByTestId('config-pricing-badge-mixpanel')).toHaveCount(0);
  // Icon declutter: no Launch platform icon stack, text-only Configure tabs.
  await expect(page.getByTestId('config-launch-stacks')).toHaveCount(0);
  await expect(page.getByTestId('config-configure-tab-mixpanel').locator('img')).toHaveCount(0);
  // Platform name sits below the "Configure selected" heading, not beside it.
  const titleBox = await page.getByTestId('config-configure-title').boundingBox();
  const labelBox = await page.getByTestId('config-configure-platform-label').boundingBox();
  expect(titleBox).not.toBeNull();
  expect(labelBox).not.toBeNull();
  expect(labelBox!.y).toBeGreaterThanOrEqual(titleBox!.y + titleBox!.height - 1);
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

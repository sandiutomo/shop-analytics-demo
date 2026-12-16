import { test, expect } from '@playwright/test';
import {
  abortVendorScripts,
  collectPageErrors,
  deleteTestConfig,
  putTestConfig,
  removePreviewOverlay,
} from '../fixtures/helpers';

// Simulated A/B test mode (per-platform Config toggle):
// - turning the toggle on fills a fake preset ID and swaps the setup disclaimer
// - at runtime the hero_cta_v1 assignment is simulated locally (sticky per visitor),
//   no vendor script is requested, experiment_exposure is logged, the shop
//   "Swap variant" button flips badge + CTA to the opposite variant, and the
//   Insights A/B-test section counts the assignments.
// Config is deleted after every test.

test.afterEach(async ({ page }) => {
  await deleteTestConfig(page);
});

// FNV-1a bucket mirror (lib/analytics.ts experimentBucket) so tests can pick a
// visitor ID that lands in a known free_express_threshold_v1 variant at 50%.
function experimentBucketFor(key: string, visitorId: string): number {
  const text = `${key}:${visitorId}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % 100;
}

function visitorIdForVariant(key: string, treatment: boolean): string {
  for (let n = 1; n <= 1000; n++) {
    const id = `e2e-visitor-${n}`;
    if ((experimentBucketFor(key, id) < 50) === treatment) return id;
  }
  throw new Error(`no candidate visitor ID for ${key} treatment=${treatment}`);
}

async function gotoCartWithVisitor(page: import('@playwright/test').Page, visitorId: string) {
  await page.goto('/shop');
  await removePreviewOverlay(page);
  await page.evaluate((id) => localStorage.setItem('sdc.visitor.id', id), visitorId);
  await page.goto('/product/1');
  await removePreviewOverlay(page);
  await page.getByTestId('product-add-to-cart-button').click();
  await page.waitForURL('**/cart');
  await expect(page.getByTestId('cart-line-1')).toBeVisible({ timeout: 20_000 });
  // Collapse the EventDock so its panel cannot intercept checkout clicks.
  const collapse = page.getByTestId('event-dock-collapse-button');
  // EventDock is lazy-loaded; 5s wasn't enough under full-suite load and the
  // late-mounted expanded panel then intercepted checkout clicks.
  await collapse.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {});
  if (await collapse.isVisible()) {
    await collapse.click();
    await expect(page.getByTestId('event-dock-toggle-button')).toBeVisible();
  }
}

test('Config: Simulated A/B test toggle fills the fake preset and swaps the disclaimer', async ({ page }) => {
  const errors = collectPageErrors(page);
  await page.goto('/');
  await removePreviewOverlay(page);

  await page.getByTestId('config-platform-search-input').fill('LaunchDarkly');
  await page.getByTestId('config-platform-checkbox-launchdarkly').check();
  await expect(page.getByTestId('config-configure-section')).toBeVisible();

  const toggle = page.getByTestId('config-simulated-switch-launchdarkly');
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');

  await expect(page.getByTestId('config-analytics-id-input-launchdarkly')).toHaveValue('demo-simulated-client-id');
  await expect(page.getByTestId('config-launchdarkly-disclaimer')).toContainText('Simulated A/B test is on');

  // Treatment allocation slider appears with simulated on (default 50/50).
  const allocationSlider = page.getByTestId('config-simulated-allocation-slider-launchdarkly');
  await expect(allocationSlider).toBeVisible();
  await expect(page.getByTestId('config-simulated-allocation-input-launchdarkly')).toHaveValue('50');
  await page.getByTestId('config-simulated-allocation-input-launchdarkly').fill('70');
  await expect(allocationSlider).toHaveValue('70');
  await expect(page.getByTestId('config-simulated-allocation-row-launchdarkly')).toContainText(
    '30% of simulated visitors → control · 70% → treatment',
  );

  // Nothing saved in this spec: draft-only.
  expect(errors).toEqual([]);
});

const SIMULATED_CASES = [
  {
    platform: 'launchdarkly',
    analytics_id: 'demo-simulated-client-id',
    provider: 'LaunchDarkly',
    forbidden: ['launchdarkly'],
  },
  {
    platform: 'optimizely',
    analytics_id: '1234567890',
    provider: 'Optimizely',
    forbidden: ['cdn.optimizely.com'],
  },
  {
    platform: 'adobetarget',
    analytics_id: 'https://assets.adobedtm.com/demo-simulated/launch/at.js',
    provider: 'Adobe Target',
    forbidden: ['assets.adobedtm.com'],
  },
  {
    platform: 'statsig',
    analytics_id: 'client-DemoSimulatedKey0000000000',
    provider: 'Statsig',
    forbidden: ['statsig'],
  },
  {
    platform: 'abtasty',
    analytics_id: '1234567',
    extra: '246802',
    provider: 'AB Tasty',
    forbidden: ['try.abtasty.com'],
  },
] as const;

for (const c of SIMULATED_CASES) {
  test(`simulated ${c.provider}: local variant badge + exposure, no vendor script`, async ({ page }) => {
    test.setTimeout(90_000);
    const vendorRequests: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      // External vendor hosts only: localhost serves the app's own assets (logos, Vite deps).
      let host = '';
      try { host = new URL(url).hostname; } catch { return; }
      if (host === 'localhost' || host === '127.0.0.1') return;
      if (c.forbidden.some((needle) => url.includes(needle))) vendorRequests.push(url);
    });

    await putTestConfig(
      page,
      [{ platform: c.platform, analytics_id: c.analytics_id, extra: c.extra ?? null, simulated_mode: true }],
      { requireConsent: false },
    );

    await page.goto('/shop');
    await removePreviewOverlay(page);

    const badge = page.getByTestId('experiment-variant-badge');
    await expect(badge).toContainText(new RegExp(`A/B test · ${c.provider} · (control|treatment)`), { timeout: 20_000 });
    const badgeText = (await badge.innerText()).trim();
    const variant = badgeText.endsWith('treatment') ? 'treatment' : 'control';

    // CTA copy follows the simulated assignment.
    await expect(page.getByTestId('promo-banner-shop-button')).toContainText(
      variant === 'control' ? 'Buy now' : 'Discover the product',
    );

    // Sticky: reloading the shop keeps the same variant.
    await page.reload();
    await expect(page.getByTestId('experiment-variant-badge')).toContainText(variant, { timeout: 20_000 });

    // Swap variant button (simulated only): flips badge + CTA to the opposite variant.
    const flipped = variant === 'control' ? 'treatment' : 'control';
    const swapButton = page.getByTestId('experiment-swap-variant-button');
    await expect(swapButton).toBeVisible({ timeout: 20_000 });
    await swapButton.click();
    await expect(page.getByTestId('experiment-variant-badge')).toContainText(
      new RegExp(`A/B test · ${c.provider} · ${flipped}`),
      { timeout: 20_000 },
    );
    await expect(page.getByTestId('promo-banner-shop-button')).toContainText(
      flipped === 'control' ? 'Buy now' : 'Discover the product',
    );

    // Badge provenance popover: mode, bucket vs allocation consistency, short visitor ID.
    await page.getByTestId('experiment-variant-badge').click();
    const popover = page.getByTestId('experiment-provenance-popover');
    await expect(popover).toBeVisible({ timeout: 10_000 });
    await expect(popover).toContainText('Assignment provenance');
    await expect(popover).toContainText('Simulated locally');
    await expect(popover).toContainText('50% control · 50% treatment');
    await expect(popover).toContainText('Assigned');
    const popText = ((await popover.innerText()) ?? '').replace(/\s+/g, ' ');
    const bucketMatch = /(\d+) \/ 100 → (control|treatment)/.exec(popText);
    expect(bucketMatch, popText).not.toBeNull();
    const bucketNum = Number(bucketMatch![1]);
    expect(bucketMatch![2]).toBe(bucketNum < 50 ? 'treatment' : 'control');
    expect(bucketMatch![2]).toBe(flipped);
    await page.keyboard.press('Escape');
    await expect(popover).toBeHidden({ timeout: 10_000 });

    // No vendor script was ever requested for the simulated platform.
    expect(vendorRequests, `vendor requests for ${c.provider}`).toEqual([]);

    // experiment_exposure landed in this tab's event log with the same variant.
    await expect
      .poll(
        async () =>
          page.evaluate(() => sessionStorage.getItem('aura.events.v3') ?? ''),
        { message: 'experiment_exposure should be recorded', timeout: 10_000 },
      )
      .toContain('experiment_exposure');
    const eventsRaw = await page.evaluate(() => sessionStorage.getItem('aura.events.v3') ?? '');
    expect(eventsRaw).toContain('hero_cta_v1');
    expect(eventsRaw).toContain(`"experiment_variant":"${variant}"`);
    expect(eventsRaw).toContain(`"experiment_variant":"${flipped}"`);

    // Insights A/B-test section is showing and has counted at least one assignment.
    await page.goto('/insights');
    await removePreviewOverlay(page);
    await expect(page.getByTestId('experiment-results')).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(
        async () => {
          const texts = await Promise.all([
            page.getByTestId('experiment-variant-control').innerText(),
            page.getByTestId('experiment-variant-treatment').innerText(),
          ]);
          const nums = texts.map((t) => Number(/(\d+) assignment observed/.exec(t.replace(/\s+/g, ' '))?.[1] ?? 0));
          return nums[0] + nums[1];
        },
        { message: 'Insights should count the simulated assignment', timeout: 10_000 },
      )
      .toBeGreaterThanOrEqual(1);
  });
}

test('simulated allocation 90: popover bucket consistent with 90% treatment', async ({ page }) => {
  test.setTimeout(90_000);
  await putTestConfig(
    page,
    [{ platform: 'launchdarkly', analytics_id: 'demo-simulated-client-id', extra: null, simulated_mode: true, simulated_allocation: 90 }],
    { requireConsent: false },
  );

  await page.goto('/shop');
  await removePreviewOverlay(page);

  const badge = page.getByTestId('experiment-variant-badge');
  await expect(badge).toContainText(/A\/B test · LaunchDarkly · (control|treatment)/, { timeout: 20_000 });
  const variant0 = (await badge.innerText()).trim().endsWith('treatment') ? 'treatment' : 'control';

  await badge.click();
  const popover = page.getByTestId('experiment-provenance-popover');
  await expect(popover).toBeVisible({ timeout: 10_000 });
  await expect(popover).toContainText('10% control · 90% treatment');
  const popText = ((await popover.innerText()) ?? '').replace(/\s+/g, ' ');
  const bucketMatch = /(\d+) \/ 100 → (control|treatment)/.exec(popText);
  expect(bucketMatch, popText).not.toBeNull();
  expect(bucketMatch![2]).toBe(Number(bucketMatch![1]) < 90 ? 'treatment' : 'control');
  expect(bucketMatch![2]).toBe(variant0);
  await page.keyboard.press('Escape');

  // Swap still flips under the skewed allocation.
  const flipped = variant0 === 'control' ? 'treatment' : 'control';
  await page.getByTestId('experiment-swap-variant-button').click();
  await expect(page.getByTestId('experiment-variant-badge')).toContainText(
    new RegExp(`A/B test · LaunchDarkly · ${flipped}`),
    { timeout: 20_000 },
  );
});

test('simulated free Express threshold: progress at qty 6, fee waived at qty 7', async ({ page }) => {
  test.setTimeout(120_000);
  await putTestConfig(
    page,
    [{ platform: 'launchdarkly', analytics_id: 'demo-simulated-client-id', extra: null, simulated_mode: true }],
    { requireConsent: false },
  );

  const treatmentVisitor = visitorIdForVariant('free_express_threshold_v1', true);
  await gotoCartWithVisitor(page, treatmentVisitor);

  // Qty 1: Rp159.840 of Rp1.000.000 → Rp840.160 remaining.
  await expect(page.getByTestId('free-express-progress')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('free-express-remaining')).toContainText('840.160');

  // Qty 6: Rp959.040 → Rp40.960 remaining, Express still Rp150.000.
  for (let i = 0; i < 5; i++) await page.getByTestId('cart-qty-increase').click();
  await expect(page.getByTestId('cart-qty-value')).toHaveText('6');
  await expect(page.getByTestId('free-express-remaining')).toContainText('40.960');
  await expect(page.getByTestId('checkout-shipping-tier-express')).toContainText('150.000');

  // Qty 7: Rp1.118.880 discounted subtotal → unlocked, Express shows Free.
  await page.getByTestId('cart-qty-increase').click();
  await expect(page.getByTestId('cart-qty-value')).toHaveText('7');
  await expect(page.getByTestId('free-express-unlocked')).toBeVisible();
  await expect(page.getByTestId('checkout-express-free-badge')).toBeVisible();

  await page.getByTestId('checkout-shipping-tier-express').click();
  await expect(page.getByTestId('checkout-shipping-cost')).toHaveText('Free');

  await page.getByTestId('checkout-shipping-continue-button').click();
  await page.getByTestId('checkout-payment-continue-button').click();
  await page.getByTestId('checkout-place-order-button').click();
  await page.waitForURL(/\/thank-you\//);
  await expect(page.getByTestId('thank-you-total')).toContainText('1.241.957');

  const eventsRaw = await page.evaluate(() => sessionStorage.getItem('aura.events.v3') ?? '');
  expect(eventsRaw).toContain('free_express_threshold_v1');
  expect(eventsRaw).toContain('"free_express_threshold_v1_variant":"treatment"');
  expect(eventsRaw).toContain('"free_express_applied":true');

  await page.goto('/insights');
  await removePreviewOverlay(page);
  await expect(page.getByTestId('free-express-variant-treatment')).toContainText('1 assignment observed');
  await expect(page.getByTestId('free-express-variant-treatment')).toContainText('1.241.957');
});

test('simulated free Express control: no progress, Express fee applies', async ({ page }) => {
  test.setTimeout(120_000);
  await putTestConfig(
    page,
    [{ platform: 'launchdarkly', analytics_id: 'demo-simulated-client-id', extra: null, simulated_mode: true }],
    { requireConsent: false },
  );

  const controlVisitor = visitorIdForVariant('free_express_threshold_v1', false);
  await gotoCartWithVisitor(page, controlVisitor);

  await expect(page.getByTestId('cart-line-1')).toBeVisible();
  // Assignment resolves async; wait for the free-express exposure to land, then assert control UI.
  await expect
    .poll(
      async () => page.evaluate(() => sessionStorage.getItem('aura.events.v3') ?? ''),
      { message: 'free-express exposure should be recorded', timeout: 20_000 },
    )
    .toContain('free_express_threshold_v1');
  await expect(page.getByTestId('free-express-progress')).toHaveCount(0);
  await page.getByTestId('checkout-shipping-tier-express').click();
  await expect(page.getByTestId('checkout-shipping-cost')).toContainText('150.000');
});

test('real (non-simulated) LaunchDarkly: no Swap variant button or border badge', async ({ page }) => {
  test.setTimeout(90_000);
  await abortVendorScripts(page, ['cdn.jsdelivr.net']);
  await putTestConfig(
    page,
    [{ platform: 'launchdarkly', analytics_id: 'demo-simulated-client-id', extra: null, simulated_mode: false }],
    { requireConsent: false },
  );

  await page.goto('/shop');
  await removePreviewOverlay(page);

  await expect(page.getByTestId('experiment-variant-badge')).toHaveCount(0);
  await expect(page.getByTestId('experiment-banner-border')).toHaveCount(0);
  await expect(page.getByTestId('experiment-swap-variant-button')).toHaveCount(0);
});

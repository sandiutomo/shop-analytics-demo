import { test, expect } from '@playwright/test';
import {
  abortVendorScripts,
  deleteTestConfig,
  putTestConfig,
  removePreviewOverlay,
} from '../fixtures/helpers';

// Group Analytics runtime wiring for Mixpanel / PostHog / Segment / Amplitude.
// Config extra = "company:aura_demo_company" (the demo group identity).
// Mixpanel/PostHog/Segment vendor CDNs are aborted so their stub queues stay
// inspectable (the group call sits in the queue exactly as the loaders made it).
// Amplitude has no stub queue (real SDK), so its test observes the group in
// the outbound event payload instead. require_consent is off so loaders run
// immediately on /shop. Config is deleted after every test.

const GROUP_EXTRA = 'company:aura_demo_company';

test.afterEach(async ({ page }) => {
  await deleteTestConfig(page);
});

async function shopWithOnly(page: import('@playwright/test').Page, setting: Parameters<typeof putTestConfig>[1][number]) {
  await putTestConfig(page, [setting], { requireConsent: false });
  await page.goto('/shop');
  await removePreviewOverlay(page);
}

test('Mixpanel: set_group is queued after init with the configured group', async ({ page }) => {
  await abortVendorScripts(page, ['cdn.mxpnl.com']);
  await shopWithOnly(page, { platform: 'mixpanel', analytics_id: 'e2e-group-token', extra: GROUP_EXTRA });

  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const mp = (window as unknown as { mixpanel?: unknown }).mixpanel;
          return mp ? JSON.stringify(mp) : '';
        }),
      { message: 'mixpanel stub queue should contain set_group for the demo group', timeout: 15_000 },
    )
    .toContain('set_group');
  const queue = await page.evaluate(() => JSON.stringify((window as unknown as { mixpanel?: unknown }).mixpanel));
  expect(queue).toContain('aura_demo_company');
});

test('PostHog: group() is queued at init with group key, id and demo properties', async ({ page }) => {
  await abortVendorScripts(page, ['posthog.com']);
  await shopWithOnly(page, { platform: 'posthog', analytics_id: 'phc_e2egroup123456', extra: GROUP_EXTRA });

  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const ph = (window as unknown as { posthog?: unknown }).posthog;
          return ph ? JSON.stringify(ph) : '';
        }),
      { message: 'posthog stub queue should contain the group call', timeout: 15_000 },
    )
    .toContain('"group"');
  const queue = await page.evaluate(() => JSON.stringify((window as unknown as { posthog?: unknown }).posthog));
  expect(queue).toContain('aura_demo_company');
  expect(queue).toContain('Aura Demo Company');
});

test('Segment: identify queues analytics.group with the configured group id', async ({ page }) => {
  await abortVendorScripts(page, ['cdn.segment.com']);
  await shopWithOnly(page, { platform: 'segment', analytics_id: 'e2e-write-key', extra: GROUP_EXTRA });

  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const a = (window as unknown as { analytics?: unknown }).analytics;
          return a ? JSON.stringify(a) : '';
        }),
      { message: 'segment stub queue should contain the group call', timeout: 15_000 },
    )
    .toContain('"group","aura_demo_company"');
});

test('Amplitude: events carry the assigned group in the outbound payload', async ({ page }) => {
  test.setTimeout(90_000);
  const payloads: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('amplitude.com') && !req.url().includes('cdn.amplitude.com')) {
      payloads.push(req.postData() ?? '');
    }
  });
  await shopWithOnly(page, { platform: 'amplitude', analytics_id: 'e2e-amplitude-key', extra: GROUP_EXTRA });

  await expect
    .poll(() => payloads.some((p) => p.includes('aura_demo_company')), {
      message: 'an Amplitude event payload should carry the demo group',
      timeout: 30_000,
    })
    .toBe(true);
});

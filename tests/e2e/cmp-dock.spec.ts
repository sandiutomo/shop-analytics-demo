import { test, expect } from '@playwright/test';
import {
  abortVendorScripts,
  deleteTestConfig,
  putTestConfig,
  removePreviewOverlay,
} from '../fixtures/helpers';

// Event Dock mock CMP (TCF v2.2): toggling purposes updates the published
// signal + TC string live, and Apply maps purposes to consent settings
// (analytics = P9, advertising = P1+P2+P7, personalization = P3+P4).
// Mixpanel CDN is aborted for hermetic runs; config is cleaned up after.

test.beforeEach(async ({ page }) => {
  await abortVendorScripts(page, ['cdn.mxpnl.com']);
  await deleteTestConfig(page);
  await putTestConfig(page, [{ platform: 'mixpanel', analytics_id: 'e2e-cmp-token' }], {
    requireConsent: true,
  });
});

test.afterEach(async ({ page }) => {
  await deleteTestConfig(page);
});

test('mock CMP: set purposes, watch signal update, apply maps to consent', async ({ page }) => {
  await page.goto('/shop');
  await removePreviewOverlay(page);

  // The consent banner (bottom-left) overlaps the dock bar; reject it first so
  // dock clicks are not intercepted. The mock CMP purposes start all-off either way.
  const reject = page.getByTestId('consent-reject-button');
  await reject.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {});
  if (await reject.isVisible().catch(() => false)) {
    await reject.click();
    await expect(page.getByTestId('consent-banner')).toHaveCount(0);
  }

  // Event Dock is open on non-home pages; if collapsed, reopen it.
  const consentTab = page.getByTestId('event-dock-consent-button');
  if (!(await consentTab.isVisible().catch(() => false))) {
    await page.getByTestId('event-dock-toggle-button').click();
  }
  await consentTab.click();

  // CMP interoperability sits directly below the Consent scenario panel,
  // above the Necessary/purpose rows.
  const scenarioBox = await page.getByTestId('consent-scenarios-panel').boundingBox();
  const cmpBox = await page.getByTestId('cmp-interoperability-demo').boundingBox();
  const necessaryBox = await page.getByTestId('consent-purpose-necessary').boundingBox();
  expect(scenarioBox).not.toBeNull();
  expect(cmpBox).not.toBeNull();
  expect(necessaryBox).not.toBeNull();
  expect(cmpBox!.y).toBeGreaterThanOrEqual(scenarioBox!.y + scenarioBox!.height - 1);
  expect(necessaryBox!.y).toBeGreaterThanOrEqual(cmpBox!.y + cmpBox!.height - 1);

  // Google signal names carry plain-meaning glosses (denied/granted meaning).
  const googlePanel = page.getByTestId('google-consent-mode-panel');
  await googlePanel.locator('> summary').click();
  await expect(page.getByTestId('google-consent-signal-analytics_storage').locator('dt')).toHaveAttribute(
    'title',
    'Analytics storage, such as visit duration. Denied means Google may not use this yet; granted means it may.',
  );
  await expect(page.getByTestId('google-consent-signal-ad_storage').locator('dt')).toHaveAttribute(
    'title',
    'Storage for advertising, such as cookies or device IDs. Denied means Google may not use this yet; granted means it may.',
  );

  const cmpDetails = page.getByTestId('cmp-interoperability-demo');
  await cmpDetails.locator('summary').click();
  await expect(page.getByTestId('cmp-tcf-purpose-9')).toBeVisible();

  const tcBefore = (await page.getByTestId('cmp-tc-string-preview').innerText()).trim();

  // Analytics (P9) + Advertising (P1, P2, P7); leave Personalization (P3, P4) off.
  for (const id of [9, 1, 2, 7]) {
    const toggle = page.getByTestId(`cmp-tcf-purpose-${id}`);
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
  }

  const signal = await page.getByTestId('cmp-tcf-signal-preview').innerText();
  expect(signal).toContain('"9": true');
  expect(signal).toContain('"1": true');

  const tcAfter = (await page.getByTestId('cmp-tc-string-preview').innerText()).trim();
  expect(tcAfter.length).toBeGreaterThan(10);
  expect(tcAfter).not.toBe(tcBefore);

  await page.getByTestId('cmp-tcf-apply-button').click();

  await expect(page.locator('[data-sonner-toast]')).toContainText(
    'Analytics granted · Advertising granted · Personalization denied',
    { timeout: 10_000 },
  );

  const stored = await page.evaluate(() => localStorage.getItem('aura.consent.v1'));
  expect(stored).toBeTruthy();
  const consent = JSON.parse(stored!);
  expect(consent).toMatchObject({ analytics: true, advertising: true, personalization: false });
});

import { test, expect } from '@playwright/test';
import {
  abortVendorScripts,
  collectPageErrors,
  deleteTestConfig,
  putTestConfig,
  removePreviewOverlay,
} from '../fixtures/helpers';

// Consent banner flows with a saved platform + require_consent on.
// Mixpanel's CDN is aborted so the banner behaviour is tested hermetically
// (no live vendor traffic); the banner only needs a configured platform.
// Config is deleted after every test so the shared backend stays clean.

test.beforeEach(async ({ page }) => {
  await abortVendorScripts(page, ['cdn.mxpnl.com']);
  await deleteTestConfig(page);
  await putTestConfig(page, [{ platform: 'mixpanel', analytics_id: 'e2e-consent-token' }], {
    requireConsent: true,
  });
});

test.afterEach(async ({ page }) => {
  await deleteTestConfig(page);
});

async function gotoShopWithBanner(page: import('@playwright/test').Page) {
  await page.goto('/shop');
  await removePreviewOverlay(page);
  await expect(page.getByTestId('consent-banner')).toBeVisible({ timeout: 15_000 });
}

test('accept all dismisses the banner and persists granted consent', async ({ page }) => {
  const errors = collectPageErrors(page);
  await gotoShopWithBanner(page);

  await page.getByTestId('consent-accept-button').click();
  await expect(page.getByTestId('consent-banner')).toHaveCount(0);

  const stored = await page.evaluate(() => localStorage.getItem('aura.consent.v1'));
  expect(stored).toBeTruthy();
  const consent = JSON.parse(stored!);
  expect(consent).toMatchObject({ analytics: true, advertising: true, personalization: true });
  expect(errors).toEqual([]);
});

test('reject all dismisses the banner and persists denied consent', async ({ page }) => {
  await gotoShopWithBanner(page);

  await page.getByTestId('consent-reject-button').click();
  await expect(page.getByTestId('consent-banner')).toHaveCount(0);

  const stored = await page.evaluate(() => localStorage.getItem('aura.consent.v1'));
  expect(stored).toBeTruthy();
  const consent = JSON.parse(stored!);
  expect(consent).toMatchObject({ analytics: false, advertising: false, personalization: false });
});

test('customize: saving one purpose persists exactly that choice', async ({ page }) => {
  await gotoShopWithBanner(page);

  await page.getByTestId('consent-customize-button').click();
  await expect(page.getByTestId('consent-customize-panel')).toBeVisible();
  await expect(page.getByTestId('consent-purpose-necessary')).toContainText('Always on');

  // Default (EU/gdpr scenario) starts denied; turn only advertising on.
  const advertising = page.getByTestId('consent-toggle-advertising');
  await expect(advertising).toHaveAttribute('aria-checked', 'false');
  await advertising.click();
  await expect(advertising).toHaveAttribute('aria-checked', 'true');

  await page.getByTestId('consent-save-button').click();
  await expect(page.getByTestId('consent-banner')).toHaveCount(0);

  const stored = await page.evaluate(() => localStorage.getItem('aura.consent.v1'));
  const consent = JSON.parse(stored!);
  expect(consent).toMatchObject({ analytics: false, advertising: true, personalization: false });
});

test('denied Google consent: GA4 dispatch is flagged cookieless for the orange status', async ({ page }) => {
  // GA4 debug off so the demo does not pretend Analytics consent was granted;
  // GTM aborted to stay hermetic (the cookieless flag is set at dispatch
  // creation, before any network hit).
  await abortVendorScripts(page, ['googletagmanager.com']);
  await putTestConfig(page, [{ platform: 'ga4', analytics_id: 'G-E2E12345', debug_mode: false }], {
    requireConsent: true,
  });
  await gotoShopWithBanner(page);
  await page.getByTestId('consent-reject-button').click();
  await expect(page.getByTestId('consent-banner')).toHaveCount(0);

  // A GA4 light exists whose dispatch is cookieless; the dock renders that
  // state as an orange circle ("Sent as cookieless ping") once the ping
  // leaves the browser.
  const cookielessLight = page.locator('[data-testid$="-light-ga4"][data-cookieless="true"]').first();
  await expect(cookielessLight).toBeVisible();
  const index = (await cookielessLight.getAttribute('data-testid'))!.match(/event-log-item-(\d+)-light-ga4/)![1];

  await page.getByTestId(`event-log-item-toggle-${index}`).click();
  const net = page.getByTestId(`event-log-item-${index}-net-ga4`);
  await expect(net).toHaveAttribute('data-cookieless', 'true');
  await expect(net).toContainText('may only send cookieless pings');
});

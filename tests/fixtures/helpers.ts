import { Page, expect } from '@playwright/test';

// Pre-scaffolded shared helpers. Add app-specific helpers (login, create-item,
// mutation fixture) below: do not re-create this file.

export async function waitForAppReady(page: Page) {
  await page.waitForLoadState('domcontentloaded');
}

export async function dismissToasts(page: Page) {
  await page.addLocatorHandler(
    page.locator('[data-sonner-toast], .Toastify__toast, [role="status"].toast, .MuiSnackbar-root'),
    async () => {
      const close = page.locator('[data-sonner-toast] [data-close], [data-sonner-toast] button[aria-label="Close"], .Toastify__close-button, .MuiSnackbar-root button');
      await close.first().click({ timeout: 2000 }).catch(() => {});
    },
    { times: 10, noWaitAfter: true }
  );
}

// --- Shop analytics demo app helpers ---------------------------------------

/** Remove the dev-only Emergent preview overlay hosts (they can intercept clicks). */
export async function removePreviewOverlay(page: Page) {
  await page
    .evaluate(() => document.querySelectorAll('[data-emergent-overlay-host]').forEach((e) => e.remove()))
    .catch(() => {});
}

/** Collect uncaught page errors; assert this stays [] in specs that care. */
export function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  return errors;
}

export interface TestPlatformSetting {
  platform: string;
  analytics_id: string;
  extra?: string | null;
  [key: string]: unknown;
}

const API_BASE = 'http://localhost:3000/api';

/** Save a config through the same API the app uses (Vite proxies /api → backend).
 *  Uses the request context so it works before the first navigation (about:blank). */
export async function putTestConfig(
  page: Page,
  platforms: TestPlatformSetting[],
  opts: { requireConsent?: boolean; customerMatchData?: { key: string; value: string }[] } = {},
) {
  const res = await page.request.put(`${API_BASE}/config`, {
    data: {
      platforms,
      custom_params: [],
      user_properties: [{ key: 'user_id', value: 'aura_demo_user' }],
      customer_match_data: opts.customerMatchData ?? [],
      require_consent: opts.requireConsent ?? true,
      google_tag_gateway_enabled: false,
      google_tag_gateway_url: null,
    },
  });
  expect(res.status(), `PUT /api/config failed: ${await res.text()}`).toBeLessThan(300);
}

/** Clear the saved config (DELETE /config) so specs never leak state into each other or the dev servers. */
export async function deleteTestConfig(page: Page) {
  await page.request.delete(`${API_BASE}/config`).catch(() => {});
}

/** Abort vendor CDN scripts so SDK stubs/queues stay inspectable and tests stay hermetic (no live vendor calls). */
export async function abortVendorScripts(page: Page, hosts: string[]) {
  for (const host of hosts) {
    await page.route(`**${host}**`, (route) => route.abort().catch(() => {}));
  }
}

export async function checkForErrors(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const errorElements = Array.from(
      document.querySelectorAll('.error, [class*="error"], [id*="error"]')
    );
    return errorElements.map(el => el.textContent || '').filter(Boolean);
  });
}

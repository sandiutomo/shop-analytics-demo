import { test, expect } from '@playwright/test';
import { putTestConfig, deleteTestConfig, waitForAppReady } from '../fixtures/helpers';

// Server-side measurement: Meta/TikTok/GA4/Mixpanel in Server mode load no browser
// tag; the demo server sends to the vendor API. A dummy token still makes the real
// call and the vendor rejects it: EventDock must show that honestly (failed),
// never a faked "sent". Requires frontend :3000 + backend :8001 (new code).

test.afterEach(async ({ page }) => {
  await deleteTestConfig(page);
});

test('Config: Meta Server switch shows the write-only token field', async ({ page }) => {
  await deleteTestConfig(page);
  await page.goto('/');
  await waitForAppReady(page);

  await page.getByTestId('config-platform-option-fbpixel').click();
  await page.getByTestId('config-analytics-id-input-fbpixel').fill('123456789012345');

  const serverButton = page.getByTestId('config-channel-server-fbpixel');
  await expect(serverButton).toBeVisible();
  await serverButton.click();
  await expect(serverButton).toHaveAttribute('aria-pressed', 'true');

  const token = page.getByTestId('config-server-token-input-fbpixel');
  await expect(token).toBeVisible();
  await expect(token).toHaveAttribute('placeholder', 'Meta access token');
  await token.fill('dummy-test-token');

  // Browser-only settings are disabled in Server mode.
  const debugSwitch = page.getByTestId('config-debug-switch-fbpixel');
  if (await debugSwitch.count()) await expect(debugSwitch).toBeDisabled();
  await expect(page.getByTestId('config-server-row-fbpixel')).toContainText('sent via the server to the vendor API');
});

test('Config: Google Tag Gateway unavailable when GA4 is in Server mode', async ({ page }) => {
  await deleteTestConfig(page);
  await page.goto('/');
  await waitForAppReady(page);

  await page.getByTestId('config-platform-option-ga4').click();
  await page.getByTestId('config-analytics-id-input-ga4').fill('G-DEMO123456');

  const gatewaySwitch = page.getByTestId('config-google-tag-gateway-switch');
  await expect(gatewaySwitch).toBeEnabled();

  // GA4 Server mode sends via Measurement Protocol: nothing for the gateway to proxy.
  await page.getByTestId('config-channel-server-ga4').click();
  await expect(gatewaySwitch).toBeDisabled();
  await expect(page.getByTestId('config-google-tag-gateway-hint')).toContainText('Unavailable while GA4 is in Server mode');
  await expect(page.getByTestId('config-server-row-ga4')).toContainText('Google Tag Gateway does not apply for server-delivered measurement');
  await expect(page.getByTestId('config-server-row-ga4')).toContainText('Consent is checked again on the server');
  await expect(page.getByTestId('config-server-token-input-ga4')).toHaveAttribute('placeholder', 'Measurement Protocol API secret');
  // GA4 Debug stays usable in Server mode: it routes Measurement Protocol to the debug endpoint.
  await expect(page.getByTestId('config-debug-switch-ga4')).toBeEnabled();

  // Back in Browser mode the gateway becomes available again.
  await page.getByTestId('config-channel-browser-ga4').click();
  await expect(gatewaySwitch).toBeEnabled();
});

test('purchase in Server mode: no fbq, dummy token rejected by Meta, GA4 without token skipped', async ({ page }) => {
  await putTestConfig(
    page,
    [
      { platform: 'fbpixel', analytics_id: '123456789012345', server_mode: true, server_token: 'dummy-test-token', user_data_enabled: true },
      { platform: 'ga4', analytics_id: 'G-DEMO123456', server_mode: true },
    ],
    {
      requireConsent: false,
      customerMatchData: [
        { key: 'em', value: 'budi@example.com' },
        { key: 'ph', value: '+6281234567890' },
      ],
    },
  );
  // Even with the Ad Blocker Simulator blocking Meta in the browser, the server send happens.
  await page.addInitScript(() => localStorage.setItem('aura.adblock.sim', JSON.stringify(['fbpixel'])));

  await page.goto('/shop');
  await waitForAppReady(page);

  // Collapse the EventDock so its panel cannot intercept page clicks.
  // Best-effort with retries: a fresh event can reopen the panel mid-click.
  for (let attempt = 0; attempt < 3; attempt++) {
    const collapseBtn = page.getByTestId('event-dock-collapse-button');
    const toggleBtn = page.getByTestId('event-dock-toggle-button');
    if (await toggleBtn.isVisible().catch(() => false)) break;
    if (!(await collapseBtn.isVisible().catch(() => false))) break;
    await collapseBtn.click().catch(() => {});
    await toggleBtn.waitFor({ state: 'visible', timeout: 3_000 }).catch(() => {});
  }

  await expect(page.getByTestId('product-card-1')).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => typeof (window as unknown as Record<string, unknown>).fbq)).toBe('undefined');

  await page.getByTestId('product-card-1').click();
  await page.waitForURL('**/product/1');
  await page.getByTestId('product-add-to-cart-button').click();
  await page.waitForURL('**/cart');
  await page.getByTestId('checkout-shipping-continue-button').click();
  await page.getByTestId('checkout-payment-continue-button').click();
  await page.getByTestId('checkout-place-order-button').click();
  await page.waitForURL(/\/thank-you\//);
  await expect(page.getByTestId('thank-you-title')).toBeVisible();

  // Re-open the EventDock collapsed earlier so its rows can be asserted.
  await page.waitForLoadState('domcontentloaded');
  const toggle = page.getByTestId('event-dock-toggle-button');
  await toggle.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {});
  if (await toggle.isVisible()) await toggle.click({ force: true }).catch(() => {});

  // Purchase is the newest EventDock row (index 0).
  const metaLight = page.getByTestId('event-log-item-0-light-fbpixel');
  await metaLight.scrollIntoViewIfNeeded().catch(() => {});
  await expect(metaLight).toHaveAttribute('data-channel', 'server');
  await expect(metaLight).toHaveAttribute('data-server-status', 'failed', { timeout: 30_000 });

  const gaLight = page.getByTestId('event-log-item-0-light-ga4');
  await expect(gaLight).toHaveAttribute('data-channel', 'server');
  await expect(gaLight).toHaveAttribute('data-server-status', 'skipped', { timeout: 15_000 });

  // Expand the purchase row so the server detail (endpoint + payload) renders.
  const rowToggle = page.getByTestId('event-log-item-toggle-0');
  await rowToggle.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
  if (await rowToggle.isVisible()) await rowToggle.click().catch(() => {});

  const serverBlock = page.getByTestId('event-log-item-0-server-fbpixel');
  await expect(serverBlock).toContainText('graph.facebook.com/v21.0/123456789012345/events?access_token=***');
  await expect(serverBlock).toContainText('Purchase');

  // Payload carries SHA-256 hashes only, and the order's real total (server-enriched).
  const payloadText = await serverBlock.locator('pre').textContent();
  expect(payloadText).not.toContain('budi@example.com');
  const payload = JSON.parse(payloadText ?? '{}') as { data: { user_data: { em: string[] }; custom_data: { value: number } }[] };
  expect(payload.data[0].user_data.em[0]).toMatch(/^[0-9a-f]{64}$/);
  const receiptTotal = Number((await page.getByTestId('thank-you-total').textContent())?.replace(/[^0-9]/g, ''));
  expect(payload.data[0].custom_data.value).toBe(receiptTotal);

  // The dummy token never appears in the page (write-only, server-side only).
  expect(await page.content()).not.toContain('dummy-test-token');
});

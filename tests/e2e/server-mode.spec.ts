import { test, expect, type Page } from '@playwright/test';
import { putTestConfig, deleteTestConfig, waitForAppReady } from '../fixtures/helpers';

async function collapseEventDock(page: Page) {
  const collapseBtn = page.getByTestId('event-dock-collapse-button');
  const toggleBtn = page.getByTestId('event-dock-toggle-button');
  // EventDock is lazy-loaded: wait for it to mount first, otherwise the
  // panel arrives expanded after this returns and covers the checkout column.
  await expect
    .poll(
      async () =>
        (await collapseBtn.isVisible().catch(() => false)) ||
        (await toggleBtn.isVisible().catch(() => false)),
      { timeout: 15_000 },
    )
    .toBe(true)
    .catch(() => {});
  for (let attempt = 0; attempt < 3; attempt++) {
    if (await toggleBtn.isVisible().catch(() => false)) break;
    if (!(await collapseBtn.isVisible().catch(() => false))) break;
    await collapseBtn.click().catch(() => {});
    await toggleBtn.waitFor({ state: 'visible', timeout: 3_000 }).catch(() => {});
  }
}

async function firstEventIndex(page: Page, wanted: string[]): Promise<number> {
  const names = page.locator('[data-testid^="event-log-item-name-"]');
  await expect.poll(async () => names.count(), { timeout: 15_000 }).toBeGreaterThan(0);
  for (let i = 0; i < (await names.count()); i++) {
    const text = (await names.nth(i).textContent())?.trim();
    if (text && wanted.includes(text)) return i;
  }
  return -1;
}

// Server-side measurement: server-mode platforms load no browser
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

  // Meta Test Events code is available in Browser mode too, not only Server.
  const testCode = page.getByTestId('config-meta-test-event-code-input-fbpixel');
  await expect(testCode).toBeVisible();
  await expect(testCode).toHaveAttribute('placeholder', 'TEST12345');

  const serverButton = page.getByTestId('config-channel-server-fbpixel');
  await expect(serverButton).toBeVisible();
  await serverButton.click();
  await expect(serverButton).toHaveAttribute('aria-pressed', 'true');

  const token = page.getByTestId('config-server-token-input-fbpixel');
  await expect(token).toBeVisible();
  await expect(token).toHaveAttribute('placeholder', 'Meta access token');
  await token.fill('dummy-test-token');

  // The test code stays beside the token in Server mode too.
  await expect(testCode).toBeVisible();
  await testCode.fill('TEST12345');
  await expect(page.getByTestId('config-server-row-fbpixel')).toContainText('Events Manager Test Events');

  // Browser-only settings are disabled in Server mode.
  const debugSwitch = page.getByTestId('config-debug-switch-fbpixel');
  if (await debugSwitch.count()) await expect(debugSwitch).toBeDisabled();
  await expect(page.getByTestId('config-server-row-fbpixel')).toContainText('sent via the server to the vendor API');
  // Meta takes a saved token: the no-token sentence stays out of its panel.
  await expect(page.getByTestId('config-server-row-fbpixel')).not.toContainText('ID entered above is used as the token');
});

test('Config: ID-as-token platforms state it in the delivery sentence, no extra line', async ({ page }) => {
  await deleteTestConfig(page);
  await page.goto('/');
  await waitForAppReady(page);

  await page.getByTestId('config-platform-option-mixpanel').click();
  await page.getByTestId('config-channel-server-mixpanel').click();
  const row = page.getByTestId('config-server-row-mixpanel');
  await expect(row).toContainText('Consent is checked again on the server. The ID entered above is used as the token.');
  await expect(page.getByTestId('config-server-token-input-mixpanel')).toHaveCount(0);
});

test('Config: Google Tag Gateway unavailable when GA4 is in Server mode', async ({ page }) => {
  await deleteTestConfig(page);
  await page.goto('/');
  await waitForAppReady(page);

  // No Google tag enabled by default: the "enable one to turn this on" note
  // lives in the ? popover, not inline in the section.
  await expect(page.getByTestId('config-google-tag-gateway-section')).not.toContainText('to turn this on');
  await page.getByTestId('config-google-tag-gateway-caveats-button').click();
  await expect(page.getByTestId('config-google-tag-gateway-caveats')).toContainText('Enable GA4, GTM, or Google Ads to turn this on.');
  await page.keyboard.press('Escape');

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
  // GA4 Debug stays usable in Server mode: debug_mode params ride on Measurement Protocol.
  await expect(page.getByTestId('config-debug-switch-ga4')).toBeEnabled();

  // Back in Browser mode the gateway becomes available again.
  await page.getByTestId('config-channel-browser-ga4').click();
  await expect(gatewaySwitch).toBeEnabled();

  // Caveats live behind the ? tooltip, not inline in the section hint.
  const caveatsButton = page.getByTestId('config-google-tag-gateway-caveats-button');
  await expect(caveatsButton).toBeVisible();
  await expect(page.getByTestId('config-google-tag-gateway-section')).not.toContainText('single point of failure');
  await caveatsButton.click();
  const caveats = page.getByTestId('config-google-tag-gateway-caveats');
  await expect(caveats).toContainText('single point of failure');
  await expect(caveats).toContainText("proxy's headers only");
  await expect(caveats).toContainText('regional endpoints');
  await page.keyboard.press('Escape');
});

test('purchase in Server mode: no fbq, dummy token rejected by Meta, GA4 without token skipped', async ({ page }) => {
  await putTestConfig(
    page,
    [
      { platform: 'fbpixel', analytics_id: '123456789012345', server_mode: true, server_token: 'dummy-test-token', user_data_enabled: true, test_event_code: 'TEST12345' },
      { platform: 'ga4', analytics_id: 'G-DEMO123456', server_mode: true, user_data_enabled: true },
    ],
    {
      requireConsent: false,
      customerMatchData: [
        { key: 'em', value: 'budi@example.com' },
        { key: 'ph', value: '+6281234567890' },
        { key: 'external_id', value: 'cust_demo_1042' },
      ],
    },
  );
  // Even with the Ad Blocker Simulator blocking Meta in the browser, the server send happens.
  await page.addInitScript(() => localStorage.setItem('aura.adblock.sim', JSON.stringify(['fbpixel'])));

  // Landing click ID: SPA navigation drops the query, Server mode persists it
  // (like the _fbc cookie Browser mode would set) so purchase keeps fbc.
  await page.goto('/shop?fbclid=probe12345');
  await waitForAppReady(page);

  // Collapse the EventDock so its panel cannot intercept page clicks.
  await collapseEventDock(page);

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

  // Server badge sits beside the event name in the row header (like GTG),
  // aggregating this event's server dispatches: Meta failed, GA4 skipped.
  const serverBadge = page.getByTestId('event-log-item-0-server-badge');
  await expect(serverBadge).toBeVisible();
  await expect(serverBadge).toContainText('Server failed');
  // AM badge stays bare on a failed send (shown only once a hit is sent),
  // even though the recorded payload carried em + external_id.
  await expect(page.getByTestId('event-log-item-0-am-badge')).toHaveCount(0);
  const nameBox = await page.getByTestId('event-log-item-name-0').boundingBox();
  const badgeBox = await serverBadge.boundingBox();
  expect(nameBox).not.toBeNull();
  expect(badgeBox).not.toBeNull();
  expect(badgeBox!.x).toBeGreaterThan(nameBox!.x + nameBox!.width - 1);
  expect(Math.abs(badgeBox!.y - nameBox!.y)).toBeLessThan(nameBox!.height);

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
  const payload = JSON.parse(payloadText ?? '{}') as { test_event_code?: string; data: { user_data: { em: string[]; external_id?: string[]; fbc?: string }; custom_data: { value: number } }[] };
  expect(payload.test_event_code).toBe('TEST12345');
  // Checkout contact data hashes into user_data on the purchase event, and
  // external_id (known at load) rides alongside it.
  expect(payload.data[0].user_data.em[0]).toMatch(/^[0-9a-f]{64}$/);
  expect(payload.data[0].user_data.external_id?.[0]).toMatch(/^[0-9a-f]{64}$/);
  expect(payload.data[0].user_data.fbc).toMatch(/^fb\.1\.\d+\.probe12345$/);
  const receiptTotal = Number((await page.getByTestId('thank-you-total').textContent())?.replace(/[^0-9]/g, ''));
  expect(payload.data[0].custom_data.value).toBe(receiptTotal);

  // GA4 (skipped: no token) still builds the MP payload: checkout user_data is
  // hashed server-side into top-level user_data, never plain in params.
  await page.getByTestId('event-log-item-0-tab-ga4').click();
  const gaServerBlock = page.getByTestId('event-log-item-0-server-ga4');
  await expect(gaServerBlock).toContainText('mp/collect');
  const gaPayloadText = await gaServerBlock.locator('pre').textContent();
  expect(gaPayloadText).not.toContain('budi@example.com');
  expect(gaPayloadText).not.toContain('+6281234567890');
  const gaPayload = JSON.parse(gaPayloadText ?? '{}') as {
    user_data: { sha256_email_address: string; sha256_phone_number: string };
    events: { params: Record<string, unknown> }[];
  };
  expect(gaPayload.user_data.sha256_email_address).toMatch(/^[0-9a-f]{64}$/);
  expect(gaPayload.user_data.sha256_phone_number).toMatch(/^[0-9a-f]{64}$/);
  expect(gaPayload.events[0].params).not.toHaveProperty('user_data');
  expect(gaPayload.events[0].params.s2s_event).toBe(true);

  // The dummy token never appears in the page (write-only, server-side only).
  expect(await page.content()).not.toContain('dummy-test-token');
});

test('GA4 Server mode: enhanced conversions start at checkout', async ({ page }) => {
  await putTestConfig(
    page,
    [{ platform: 'ga4', analytics_id: 'G-DEMO123456', server_mode: true, server_token: 'dummy-secret-123', user_data_enabled: true }],
    {
      requireConsent: false,
      customerMatchData: [
        { key: 'em', value: 'budi@example.com' },
        { key: 'ph', value: '+6281234567890' },
      ],
    },
  );

  await page.goto('/shop');
  await waitForAppReady(page);
  await collapseEventDock(page);
  await expect(page.getByTestId('product-card-1')).toBeVisible({ timeout: 20_000 });

  await page.getByTestId('product-card-1').click();
  await page.waitForURL('**/product/1');
  await page.getByTestId('product-add-to-cart-button').click();
  await page.waitForURL('**/cart');

  // begin_checkout is the newest row: Cart stashes checkout user_data before it
  // fires, and Server mode relays it for the backend to hash.
  await page.waitForLoadState('domcontentloaded');
  const toggle = page.getByTestId('event-dock-toggle-button');
  await toggle.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {});
  if (await toggle.isVisible()) await toggle.click({ force: true }).catch(() => {});

  await expect(page.getByTestId('event-log-item-name-0')).toContainText('begin_checkout', { timeout: 15_000 });
  const gaLight = page.getByTestId('event-log-item-0-light-ga4');
  await expect(gaLight).toHaveAttribute('data-channel', 'server');
  await expect.poll(async () => gaLight.getAttribute('data-server-status'), { timeout: 30_000 }).toMatch(/^(sent|failed)$/);

  const serverBadge = page.getByTestId('event-log-item-0-server-badge');
  await expect(serverBadge).toBeVisible();
  const status = await gaLight.getAttribute('data-server-status');
  if (status === 'sent') {
    // MP answers 204 even for a dummy secret: the recorded payload proves EC.
    await expect(serverBadge).toContainText('Via server');
    await expect(page.getByTestId('event-log-item-0-ec-badge')).toContainText('Enhanced Conversion', { timeout: 15_000 });
  } else {
    await expect(serverBadge).toContainText('Server failed');
  }

  const rowToggle = page.getByTestId('event-log-item-toggle-0');
  await rowToggle.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
  if (await rowToggle.isVisible()) await rowToggle.click().catch(() => {});
  const gaServerBlock = page.getByTestId('event-log-item-0-server-ga4');
  await expect(gaServerBlock).toContainText('mp/collect');
  const gaPayloadText = await gaServerBlock.locator('pre').textContent();
  expect(gaPayloadText).not.toContain('budi@example.com');
  const gaPayload = JSON.parse(gaPayloadText ?? '{}') as {
    user_data: { sha256_email_address: string };
    events: { params: Record<string, unknown> }[];
  };
  expect(gaPayload.user_data.sha256_email_address).toMatch(/^[0-9a-f]{64}$/);
  expect(gaPayload.events[0].params.s2s_event).toBe(true);
  expect(await page.content()).not.toContain('dummy-secret-123');
});

test('Mixpanel Server mode: events relay to the Track API, no SDK', async ({ page }) => {
  await putTestConfig(page, [{ platform: 'mixpanel', analytics_id: 'demo-project-token', server_mode: true }], { requireConsent: false });

  await page.goto('/shop');
  await waitForAppReady(page);
  await expect(page.getByTestId('product-card-1')).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => typeof (window as unknown as Record<string, unknown>).mixpanel)).toBe('undefined');

  // The newest shop event (view_item_list, or its page_view) carries the relay.
  const names = page.locator('[data-testid^="event-log-item-name-"]');
  await expect.poll(async () => names.count(), { timeout: 15_000 }).toBeGreaterThan(0);
  let idx = -1;
  for (let i = 0; i < (await names.count()); i++) {
    const text = (await names.nth(i).textContent())?.trim();
    if (text === 'view_item_list' || text === 'page_view') {
      idx = i;
      break;
    }
  }
  expect(idx).toBeGreaterThanOrEqual(0);

  const light = page.getByTestId(`event-log-item-${idx}-light-mixpanel`);
  await expect(light).toHaveAttribute('data-channel', 'server');
  await expect.poll(async () => light.getAttribute('data-server-status'), { timeout: 30_000 }).toMatch(/^(sent|failed)$/);

  const rowToggle = page.getByTestId(`event-log-item-toggle-${idx}`);
  await rowToggle.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
  if (await rowToggle.isVisible()) await rowToggle.click().catch(() => {});
  const serverBlock = page.getByTestId(`event-log-item-${idx}-server-mixpanel`);
  await expect(serverBlock).toContainText('api.mixpanel.com/track');
  const payloadText = await serverBlock.locator('pre').textContent();
  const payload = JSON.parse(payloadText ?? '{}') as {
    event: string;
    properties: { token: string; distinct_id: string; $insert_id: string; s2s_event: boolean };
  };
  expect(payload.properties.token).toBe('demo-project-token');
  expect(payload.properties.$insert_id.length).toBeGreaterThan(0);
  expect(payload.properties.s2s_event).toBe(true);
});

test('Amplitude/PostHog/Braze/Umami/Adobe Server mode: events relay, no SDKs load', async ({ page }) => {
  await putTestConfig(
    page,
    [
      { platform: 'amplitude', analytics_id: 'dummy-amp-key', server_mode: true },
      { platform: 'posthog', analytics_id: 'phc_dummy_demo', server_mode: true },
      { platform: 'braze', analytics_id: 'dummy-app-key', server_mode: true, server_token: 'dummy-rest-key-123', extra: 'sdk.iad-01.braze.com' },
      { platform: 'umami', analytics_id: '00000000-0000-0000-0000-000000000000', server_mode: true },
      { platform: 'adobe', analytics_id: '00000000-0000-0000-0000-000000000000', server_mode: true },
    ],
    { requireConsent: false },
  );

  await page.goto('/shop');
  await waitForAppReady(page);
  await expect(page.getByTestId('product-card-1')).toBeVisible({ timeout: 20_000 });
  const globals = await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    return ['amplitude', 'posthog', 'braze', 'umami', 'alloy'].map((k) => typeof w[k]);
  });
  expect(globals).toEqual(['undefined', 'undefined', 'undefined', 'undefined', 'undefined']);

  const idx = await firstEventIndex(page, ['view_item_list', 'page_view']);
  expect(idx).toBeGreaterThanOrEqual(0);
  for (const p of ['amplitude', 'posthog', 'braze', 'umami', 'adobe']) {
    const light = page.getByTestId(`event-log-item-${idx}-light-${p}`);
    await expect(light).toHaveAttribute('data-channel', 'server');
    await expect.poll(async () => light.getAttribute('data-server-status'), { timeout: 30_000 }).toMatch(/^(sent|failed)$/);
  }

  const rowToggle = page.getByTestId(`event-log-item-toggle-${idx}`);
  await rowToggle.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
  if (await rowToggle.isVisible()) await rowToggle.click().catch(() => {});

  // The expanded pane shows one platform tab at a time: activate each before reading its block.
  const openServerBlock = async (p: string) => {
    const tab = page.getByTestId(`event-log-item-${idx}-tab-${p}`);
    await tab.click().catch(() => {});
    return page.getByTestId(`event-log-item-${idx}-server-${p}`);
  };

  const amplitudeBlock = await openServerBlock('amplitude');
  await expect(amplitudeBlock).toContainText('api2.amplitude.com/2/httpapi');
  const ampPayload = JSON.parse((await amplitudeBlock.locator('pre').textContent()) ?? '{}') as {
    api_key: string;
    events: { event_type: string; user_id: string; insert_id: string }[];
  };
  expect(ampPayload.api_key).toBe('dummy-amp-key');
  expect(ampPayload.events[0].user_id).toBe('aura_demo_user');
  expect(ampPayload.events[0].insert_id.length).toBeGreaterThan(0);

  const posthogBlock = await openServerBlock('posthog');
  await expect(posthogBlock).toContainText('us.i.posthog.com/capture/');
  const phPayload = JSON.parse((await posthogBlock.locator('pre').textContent()) ?? '{}') as {
    api_key: string;
    distinct_id: string;
    properties: { s2s_event: boolean };
  };
  expect(phPayload.api_key).toBe('phc_dummy_demo');
  expect(phPayload.properties.s2s_event).toBe(true);

  const brazeBlock = await openServerBlock('braze');
  await expect(brazeBlock).toContainText('rest.iad-01.braze.com/users/track');
  const brazePayload = JSON.parse((await brazeBlock.locator('pre').textContent()) ?? '{}') as {
    events?: { name: string; user_alias: { external_id: string } }[];
    purchases?: { user_alias: { external_id: string } }[];
  };
  const brazeObject = brazePayload.events?.[0] ?? brazePayload.purchases?.[0];
  expect(brazeObject?.user_alias.external_id).toBe('aura_demo_user');
  expect(brazePayload).not.toHaveProperty('user_alias');

  await expect(await openServerBlock('umami')).toContainText('cloud.umami.is/api/send');

  const adobeBlock = await openServerBlock('adobe');
  await expect(adobeBlock).toContainText('edge.adobedc.net/v2/interact');
  const adobePayload = JSON.parse((await adobeBlock.locator('pre').textContent()) ?? '{}') as {
    events: { eventType: string }[];
  };
  expect(adobePayload.events[0].eventType.length).toBeGreaterThan(0);

  // The Braze REST key is write-only server-side: it never reaches the page.
  expect(await page.content()).not.toContain('dummy-rest-key-123');
});

test('Meta Browser mode: saved test_event_code rides on browser events', async ({ page }) => {
  await putTestConfig(
    page,
    [{ platform: 'fbpixel', analytics_id: '123456789012345', test_event_code: 'TEST12345', user_data_enabled: true }],
    { requireConsent: false },
  );

  await page.goto('/shop');
  await waitForAppReady(page);
  await expect(page.getByTestId('product-card-1')).toBeVisible({ timeout: 20_000 });

  const idx = await firstEventIndex(page, ['view_item_list', 'page_view']);
  expect(idx).toBeGreaterThanOrEqual(0);
  await expect(page.getByTestId(`event-log-item-${idx}-light-fbpixel`)).toHaveAttribute('data-channel', 'browser');

  // Advanced matching pre-checkout: init is plain (no user data), because the
  // pixel only accepts a later init update while its stored userData is still
  // empty (live fbevents.js: duplicate init replaces userData only when the
  // existing profile is an empty object). Contact data does not exist yet and
  // external_id rides only with the checkout init update, so this page_view
  // carries no AM identifiers and shows no AM badge.
  await expect
    .poll(async () => page.getByTestId(`event-log-item-${idx}-light-fbpixel`).getAttribute('data-status'), { timeout: 15_000 })
    .toMatch(/^(sent|blocked|not_seen)$/);
  await expect(page.getByTestId(`event-log-item-${idx}-am-badge`)).toHaveCount(0);

  const rowToggle = page.getByTestId(`event-log-item-toggle-${idx}`);
  await rowToggle.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
  if (await rowToggle.isVisible()) await rowToggle.click().catch(() => {});
  await expect(page.getByTestId(`event-log-item-code-${idx}`)).toContainText('"test_event_code": "TEST12345"');

  // autoConfig opt-out rides on the init (user_properties) row, before init,
  // so the pixel sends no automatic events (SubscribedButtonClick etc.).
  const initIdx = await firstEventIndex(page, ['user_properties']);
  expect(initIdx).toBeGreaterThanOrEqual(0);
  const initToggle = page.getByTestId(`event-log-item-toggle-${initIdx}`);
  await initToggle.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
  if (await initToggle.isVisible()) await initToggle.click().catch(() => {});
  const initCode = page.getByTestId(`event-log-item-code-${initIdx}`);
  await expect(initCode).toContainText("fbq('set', 'autoConfig', false, '123456789012345')");
  // Init is plain: any user data at init would lock the pixel profile and
  // block the checkout init update, so no identifiers appear here at all.
  await expect(initCode).toContainText("fbq('init', '123456789012345');");
  await expect(initCode).not.toContainText('aura_demo_user');
  const initText = await initCode.textContent();
  expect((initText ?? '').indexOf("'autoConfig'")).toBeLessThan((initText ?? '').indexOf("fbq('init'"));
});

test('Meta Browser mode: purchase init update lands Advanced Matching on the hit', async ({ page }) => {
  // Consent-required is the manual-demo path: the pixel inits plain after the
  // grant, and the checkout init update must still land identifiers on the hit.
  await putTestConfig(
    page,
    [{ platform: 'fbpixel', analytics_id: '123456789012345', user_data_enabled: true }],
    { requireConsent: true },
  );

  await page.goto('/shop');
  await waitForAppReady(page);
  const accept = page.getByTestId('consent-accept-button');
  await accept.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {});
  if (await accept.isVisible().catch(() => false)) await accept.click();
  await collapseEventDock(page);
  await expect(page.getByTestId('product-card-1')).toBeVisible({ timeout: 20_000 });

  await page.getByTestId('product-card-1').click();
  await page.waitForURL('**/product/1');
  await page.getByTestId('product-add-to-cart-button').click();
  await page.waitForURL('**/cart');
  await page.getByTestId('checkout-shipping-continue-button').click();
  await page.getByTestId('checkout-payment-continue-button').click();
  await page.getByTestId('checkout-place-order-button').click();
  await page.waitForURL(/\/thank-you\//);
  await expect(page.getByTestId('thank-you-title')).toBeVisible();

  await page.waitForLoadState('domcontentloaded');
  const toggle = page.getByTestId('event-dock-toggle-button');
  await toggle.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {});
  if (await toggle.isVisible()) await toggle.click({ force: true }).catch(() => {});

  const idx = await firstEventIndex(page, ['purchase']);
  expect(idx).toBeGreaterThanOrEqual(0);

  // The purchase dispatch runs one init update (external_id + checkout
  // contact data) before Purchase, because plain init left the pixel
  // profile empty and therefore replaceable.
  const rowToggle = page.getByTestId(`event-log-item-toggle-${idx}`);
  await rowToggle.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
  if (await rowToggle.isVisible()) await rowToggle.click().catch(() => {});
  const code = page.getByTestId(`event-log-item-code-${idx}`);
  await expect(code).toContainText(`fbq('init', '123456789012345', {`);
  await expect(code).toContainText('"external_id": "aura_demo_user"');
  await expect(code).toContainText('"em": "budi@example.com"');
  await expect(code).toContainText(`fbq('track', 'Purchase'`);
  const codeText = (await code.textContent()) ?? '';
  expect(codeText.indexOf(`fbq('init', '123456789012345', {`)).toBeLessThan(codeText.indexOf(`fbq('track', 'Purchase'`));

  // Green full-name badge once the hit landed carrying ud[em].
  // (Conditional like the other Meta browser tests: offline runs never send.)
  await expect
    .poll(async () => page.getByTestId(`event-log-item-${idx}-light-fbpixel`).getAttribute('data-status'), { timeout: 15_000 })
    .toMatch(/^(sent|blocked|not_seen)$/);
  const metaStatus = await page.getByTestId(`event-log-item-${idx}-light-fbpixel`).getAttribute('data-status');
  if (metaStatus === 'sent') {
    await expect(page.getByTestId(`event-log-item-${idx}-am-badge`)).toHaveText('Advanced Matching', { timeout: 15_000 });
  }
});

test('Meta Browser mode: landing ?test_event_code= rides on browser events', async ({ page }) => {
  await putTestConfig(
    page,
    [{ platform: 'fbpixel', analytics_id: '123456789012345' }],
    { requireConsent: false },
  );

  // The Events Manager Test Events "open website" flow lands with the code in
  // the URL: the demo picks it up like a click ID, no Config value needed.
  await page.goto('/shop?test_event_code=URLCODE789');
  await waitForAppReady(page);
  await expect(page.getByTestId('product-card-1')).toBeVisible({ timeout: 20_000 });

  const idx = await firstEventIndex(page, ['view_item_list', 'page_view']);
  expect(idx).toBeGreaterThanOrEqual(0);

  const rowToggle = page.getByTestId(`event-log-item-toggle-${idx}`);
  await rowToggle.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
  if (await rowToggle.isVisible()) await rowToggle.click().catch(() => {});
  await expect(page.getByTestId(`event-log-item-code-${idx}`)).toContainText('"test_event_code": "URLCODE789"');
});

test('Config: TikTok test event code input shows in both channels', async ({ page }) => {
  await deleteTestConfig(page);
  await page.goto('/');
  await waitForAppReady(page);

  await page.getByTestId('config-platform-option-tiktok').click();
  await page.getByTestId('config-analytics-id-input-tiktok').fill('C4DEMO1234567890');

  const testCode = page.getByTestId('config-tiktok-test-event-code-input-tiktok');
  await expect(testCode).toBeVisible();
  await expect(testCode).toHaveAttribute('placeholder', 'TEST12345');

  await expect(page.getByTestId('config-tiktok-server-disclaimer')).toHaveCount(0);

  await page.getByTestId('config-channel-server-tiktok').click();
  await expect(page.getByTestId('config-channel-server-tiktok')).toHaveAttribute('aria-pressed', 'true');
  await expect(testCode).toBeVisible();
  await expect(page.getByTestId('config-server-row-tiktok')).toContainText('Events Manager Test Events');
  await expect(page.getByTestId('config-tiktok-server-disclaimer')).toContainText('may fail depending on hosting');
});

test('TikTok Browser mode: saved test_event_code rides on browser events', async ({ page }) => {
  await putTestConfig(
    page,
    [{ platform: 'tiktok', analytics_id: 'C4DEMO1234567890', test_event_code: 'TEST12345' }],
    { requireConsent: false },
  );

  await page.goto('/shop');
  await waitForAppReady(page);
  await expect(page.getByTestId('product-card-1')).toBeVisible({ timeout: 20_000 });

  const idx = await firstEventIndex(page, ['view_item_list', 'page_view']);
  expect(idx).toBeGreaterThanOrEqual(0);
  await expect(page.getByTestId(`event-log-item-${idx}-light-tiktok`)).toHaveAttribute('data-channel', 'browser');

  const rowToggle = page.getByTestId(`event-log-item-toggle-${idx}`);
  await rowToggle.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
  if (await rowToggle.isVisible()) await rowToggle.click().catch(() => {});
  await expect(page.getByTestId(`event-log-item-code-${idx}`)).toContainText('"test_event_code": "TEST12345"');
});

test('TikTok Server mode: test_event_code rides top-level on the Events API payload', async ({ page }) => {
  await putTestConfig(
    page,
    [{ platform: 'tiktok', analytics_id: 'C4DEMO1234567890', server_mode: true, server_token: 'dummy-test-token', test_event_code: 'TEST12345' }],
    { requireConsent: false },
  );

  await page.goto('/shop');
  await waitForAppReady(page);
  await expect(page.getByTestId('product-card-1')).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => typeof (window as unknown as Record<string, unknown>).ttq)).toBe('undefined');

  const idx = await firstEventIndex(page, ['view_item_list', 'page_view']);
  expect(idx).toBeGreaterThanOrEqual(0);
  const light = page.getByTestId(`event-log-item-${idx}-light-tiktok`);
  await expect(light).toHaveAttribute('data-channel', 'server');
  await expect.poll(async () => light.getAttribute('data-server-status'), { timeout: 30_000 }).toMatch(/^(sent|failed)$/);

  const rowToggle = page.getByTestId(`event-log-item-toggle-${idx}`);
  await rowToggle.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
  if (await rowToggle.isVisible()) await rowToggle.click().catch(() => {});
  const serverBlock = page.getByTestId(`event-log-item-${idx}-server-tiktok`);
  await expect(serverBlock).toContainText('business-api.tiktok.com/openapi/v1.3/event/track/');
  const payloadText = await serverBlock.locator('pre').textContent();
  const payload = JSON.parse(payloadText ?? '{}') as {
    test_event_code?: string;
    data: { event: string; properties: Record<string, unknown> }[];
  };
  expect(payload.test_event_code).toBe('TEST12345');
  expect(payload.data[0]).not.toHaveProperty('test_event_code');
  expect(payload.data[0].properties).not.toHaveProperty('test_event_code');
  // On rejection the vendor's own error body shows in the server block (here
  // TikTok's edge 403 page from this egress), never a guessed cause.
  if ((await light.getAttribute('data-server-status')) === 'failed') {
    await expect(serverBlock).toContainText('Vendor response:');
  }
  expect(await page.content()).not.toContain('dummy-test-token');
});

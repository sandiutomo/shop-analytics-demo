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

  const waitText = 'Tags wait for the visitor’s consent before firing.';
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
  // Launch + Configure merged into one header: the platform name IS the
  // heading (no separate "Launch" / "Configure selected" headings, no
  // duplicate platform-name label, no consent/gateway state in the summary).
  await expect(page.getByTestId('config-configure-title')).toHaveText('Mixpanel');
  await expect(page.getByTestId('config-configure-platform-label')).toHaveCount(0);
  await expect(page.getByTestId('config-launch-panel').getByRole('heading', { name: 'Configure selected' })).toHaveCount(0);
  await expect(page.getByTestId('config-launch-panel').getByRole('heading', { name: 'Launch' })).toHaveCount(0);
  await expect(page.getByTestId('config-launch-status')).toBeVisible();
  await expect(page.getByTestId('config-launch-count')).toHaveText('1 platform');
  await expect(page.getByTestId('config-launch-count')).not.toContainText('consent');
  await expect(page.getByTestId('config-launch-count')).not.toContainText('gateway');
  await expect(page.getByTestId('config-platform-website-mixpanel')).toHaveText('Visit platform');
  // Status pill + count sit above the platform title.
  const pillBox = await page.getByTestId('config-launch-status').boundingBox();
  const titleBox = await page.getByTestId('config-configure-title').boundingBox();
  expect(pillBox).not.toBeNull();
  expect(titleBox).not.toBeNull();
  expect(pillBox!.y + pillBox!.height).toBeLessThanOrEqual(titleBox!.y + 1);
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

test('configure tabs wrap compactly without hiding platforms when many are enabled', async ({ page }) => {
  const search = page.getByTestId('config-platform-search-input');
  for (const p of ['ga4', 'mixpanel', 'amplitude', 'posthog', 'segment']) {
    await search.fill(p);
    await page.getByTestId(`config-platform-checkbox-${p}`).check();
  }
  await search.fill('');

  const tabs = page.getByTestId('config-configure-tabs');
  await expect(tabs).toBeVisible();
  const tabEls = tabs.getByRole('tab');
  expect(await tabEls.count()).toBeGreaterThanOrEqual(5);

  // No horizontal scroll/hiding: the strip fits its container width and
  // every tab stays visible (wrapping into short compact rows instead).
  const overflow = await tabs.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
  for (let i = 0; i < (await tabEls.count()); i++) {
    await expect(tabEls.nth(i)).toBeVisible();
  }
  // Compact rows: 5 tabs wrap to at most about two short rows.
  const tabsBox = await tabs.boundingBox();
  expect(tabsBox).not.toBeNull();
  expect(tabsBox!.height).toBeLessThan(80);
});

test('expected format hint floats over the ID field without shifting layout', async ({ page }) => {
  await page.getByTestId('config-platform-search-input').fill('gtm');
  await page.getByTestId('config-platform-checkbox-gtm').check();

  const disclaimer = page.getByTestId('config-gtm-disclaimer');
  await expect(disclaimer).toBeVisible();
  // offsetTop is layout position: unaffected by panel scroll / entry animation.
  const beforeTop = await disclaimer.evaluate((el) => el.offsetTop);

  const idInput = page.getByTestId('config-analytics-id-input-gtm');
  await idInput.fill('bad');

  const hint = page.getByTestId('config-id-format-hint-gtm');
  await expect(hint).toBeVisible();
  await expect(hint).toContainText('Expected format:');
  await expect(hint).toContainText('GTM-XXXXXXX');
  // Popup overlays the field instead of taking layout space: absolutely
  // positioned, and the content below the input does not move.
  const position = await hint.evaluate((el) => getComputedStyle(el).position);
  expect(position).toBe('absolute');
  const duringTop = await disclaimer.evaluate((el) => el.offsetTop);
  expect(Math.abs(duringTop - beforeTop)).toBeLessThan(1);

  await idInput.fill('GTM-ABC123');
  await expect(hint).toHaveCount(0);
});

test('id field validates live while typing', async ({ page }) => {
  await page.getByTestId('config-platform-search-input').fill('ga4');
  await page.getByTestId('config-platform-checkbox-ga4').check();
  const input = page.getByTestId('config-analytics-id-input-ga4');
  const status = page.getByTestId('config-id-status-ga4');
  const statusText = page.getByTestId('config-id-status-text-ga4');
  await expect(status).toHaveCount(0);

  await input.fill('G-ABC123');
  await expect(status).toHaveAttribute('data-valid', 'true');
  await expect(page.getByTestId('config-id-format-hint-ga4')).toHaveCount(0);
  expect(await statusText.textContent()).toBe('ID format looks valid.');

  await input.fill('bad');
  await expect(status).toHaveAttribute('data-valid', 'false');
  await expect(page.getByTestId('config-id-format-hint-ga4')).toContainText('Expected format:');
  expect(await statusText.textContent()).toBe('ID format needs checking.');

  await input.fill('G-');
  await expect(status).toHaveAttribute('data-valid', 'false');
  await expect(page.getByTestId('config-id-format-hint-ga4')).toContainText('Use at least 3 characters.');
});

test('config toggle rows are slim single-line rows with compact switches', async ({ page }) => {
  const search = page.getByTestId('config-platform-search-input');

  // Mixpanel carries Debug + Session replay + Autocapture rows (assert while focused).
  await search.fill('mixpanel');
  await page.getByTestId('config-platform-checkbox-mixpanel').check();
  for (const row of ['config-debug-row-mixpanel', 'config-autocapture-row-mixpanel']) {
    const box = await page.getByTestId(row).boundingBox();
    expect(box, row).not.toBeNull();
    expect(box!.height, `${row} height`).toBeLessThanOrEqual(40);
  }
  // Session replay is slider-only (no switch/sample row): one compact row
  // with the stop labels, still shorter than the old toggle+sample pair.
  await expect(page.getByTestId('config-replay-switch-mixpanel')).toHaveCount(0);
  await expect(page.getByTestId('config-replay-sample-row-mixpanel')).toHaveCount(0);
  const replayBox = await page.getByTestId('config-replay-row-mixpanel').boundingBox();
  expect(replayBox).not.toBeNull();
  expect(replayBox!.height).toBeLessThanOrEqual(56);
  for (const sw of ['config-debug-switch-mixpanel', 'config-autocapture-switch-mixpanel']) {
    const box = await page.getByTestId(sw).boundingBox();
    expect(box, sw).not.toBeNull();
    expect(box!.height, `${sw} height`).toBeLessThanOrEqual(21);
  }

  // Enabling GA4 focuses it: Enhanced conversions row (label + tight hint) stays short.
  await search.fill('ga4');
  await page.getByTestId('config-platform-checkbox-ga4').check();
  const userDataBox = await page.getByTestId('config-userdata-row-ga4').boundingBox();
  expect(userDataBox).not.toBeNull();
  expect(userDataBox!.height).toBeLessThanOrEqual(60);
  const userDataSwitch = await page.getByTestId('config-userdata-switch-ga4').boundingBox();
  expect(userDataSwitch).not.toBeNull();
  expect(userDataSwitch!.height).toBeLessThanOrEqual(21);
});

test('session replay slider: 0 is off and values snap to 25/50/100 stops', async ({ page }) => {
  await page.getByTestId('config-platform-search-input').fill('mixpanel');
  await page.getByTestId('config-platform-checkbox-mixpanel').check();

  const slider = page.getByTestId('config-replay-sample-slider-mixpanel');
  const number = page.getByTestId('config-replay-sample-input-mixpanel');
  await expect(slider).toBeVisible();
  await expect(page.getByTestId('config-replay-row-mixpanel')).toContainText('0 · Off');

  // Mixpanel replay defaults off: slider sits at 0.
  await expect(slider).toHaveValue('0');
  await expect(number).toHaveValue('0');

  // Moving the slider turns replay on at the nearest predefined stop.
  await slider.fill('25');
  await expect(number).toHaveValue('25');
  await slider.fill('100');
  await expect(number).toHaveValue('100');

  // Typed values snap to the nearest stop (37 is nearer 25 than 50).
  await number.fill('37');
  await expect(slider).toHaveValue('25');
  await expect(number).toHaveValue('25');

  // Back to 0 = off.
  await slider.fill('0');
  await expect(number).toHaveValue('0');
});

test('session replay tick labels sit at their slider stops', async ({ page }) => {
  await page.getByTestId('config-platform-search-input').fill('mixpanel');
  await page.getByTestId('config-platform-checkbox-mixpanel').check();

  const sliderBox = await page.getByTestId('config-replay-sample-slider-mixpanel').boundingBox();
  expect(sliderBox).not.toBeNull();
  const row = page.getByTestId('config-replay-row-mixpanel');
  // Thumb centre travels inset by half the thumb width (~6px) at each end.
  const inset = 6;
  for (const stop of [25, 50, 100]) {
    const tickBox = await row.getByText(String(stop), { exact: true }).boundingBox();
    expect(tickBox, `${stop} tick`).not.toBeNull();
    const tickCenter = tickBox!.x + tickBox!.width / 2;
    const stopCenter = sliderBox!.x + inset + (stop / 100) * (sliderBox!.width - inset * 2);
    expect(Math.abs(tickCenter - stopCenter), `${stop} tick offset`).toBeLessThanOrEqual(3);
  }
});

test('user id input is distinguished, row layout unchanged', async ({ page }) => {
  // Old plain row design kept: no badge, no tinted card wrapper.
  await expect(page.getByTestId('config-user-id-badge')).toHaveCount(0);
  const input = page.getByTestId('config-user-id-input');
  await expect(input).toBeVisible();
  await input.scrollIntoViewIfNeeded();
  // Only the input stands out: taller than the 36px KV/ID inputs, semibold, blue-bordered.
  const box = await input.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(43);
  const style = await input.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { weight: cs.fontWeight, borderTopColor: cs.borderTopColor.toLowerCase() };
  });
  expect(Number(style.weight)).toBeGreaterThanOrEqual(600);
  expect(style.borderTopColor).not.toBe('rgb(229, 229, 234)');
});

test('customer match data sits inside Event & user data below user properties', async ({ page }) => {
  const panel = page.getByTestId('config-event-user-data-section');
  const match = panel.getByTestId('config-match-data-section');
  await expect(match).toBeVisible();
  await match.scrollIntoViewIfNeeded();
  const userPropsBox = await panel.getByTestId('config-user-prop-section').boundingBox();
  const matchBox = await match.boundingBox();
  expect(userPropsBox).not.toBeNull();
  expect(matchBox).not.toBeNull();
  expect(matchBox!.y).toBeGreaterThanOrEqual(userPropsBox!.y + userPropsBox!.height - 1);
  // Advanced-matching tint restored inside the merged block (#F4F8FB / #D6E2EE).
  const tint = await match.locator('> div').first().evaluate((el) => {
    const cs = getComputedStyle(el);
    return { bg: cs.backgroundColor, border: cs.borderTopColor.toLowerCase() };
  });
  expect(tint.bg).toBe('rgb(244, 248, 251)');
  expect(tint.border).toBe('rgb(214, 226, 238)');
});

test('event & user data block breaks are uniform', async ({ page }) => {
  const panel = page.getByTestId('config-event-user-data-section');
  await panel.scrollIntoViewIfNeeded();
  const blocks = [
    panel.getByTestId('config-custom-param-section'),
    panel.getByTestId('config-user-id-section'),
    panel.getByTestId('config-user-prop-section'),
    panel.getByTestId('config-match-data-section'),
  ];
  const boxes = [];
  for (const block of blocks) {
    const box = await block.boundingBox();
    expect(box).not.toBeNull();
    boxes.push(box!);
  }
  const gaps = boxes.slice(1).map((box, i) => box.y - (boxes[i].y + boxes[i].height));
  for (const gap of gaps) {
    expect(gap).toBeGreaterThan(0);
    expect(Math.abs(gap - gaps[0])).toBeLessThanOrEqual(2);
  }
});

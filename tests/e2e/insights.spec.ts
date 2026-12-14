import { test, expect } from '@playwright/test';
import { collectPageErrors, removePreviewOverlay, waitForAppReady } from '../fixtures/helpers';

// Insights page structure + copy regressions.
// Covers: section order (Regional regimes first, then Consent library, CMP, Cookies),
// sticky nav numbering + scrollspy, section titles, regional intro wording,
// and the plain-tone CMP try-in-demo card (no casual verbs / format jargon).

const SECTION_IDS = [
  'insights-regional-regimes',
  'insights-consent-library',
  'insights-cmp-interoperability',
  'insights-cookie-library',
] as const;

test.beforeEach(async ({ page }) => {
  await page.goto('/insights');
  await waitForAppReady(page);
  await removePreviewOverlay(page);
  // Insights is a lazy route chunk; wait until it has actually rendered.
  await expect(page.getByTestId('insights-page')).toBeVisible({ timeout: 15_000 });
});

test('sections render in order: regional, consent library, CMP, cookies', async ({ page }) => {
  const errors = collectPageErrors(page);
  for (const id of SECTION_IDS) {
    await expect(page.locator(`#${id}`)).toBeVisible();
  }
  const following = await page.evaluate((ids) => {
    const els = ids.map((id) => document.getElementById(id));
    return els.map((el, i) =>
      i === 0 ? true : !!(els[i - 1] && el && (els[i - 1].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)),
    );
  }, [...SECTION_IDS]);
  expect(following).toEqual([true, true, true, true]);
  expect(errors).toEqual([]);
});

test('sticky nav is numbered 1-4 in the new order and scrollspy follows clicks', async ({ page }) => {
  const pills = [
    ['insights-section-nav-regional-regimes', '1Regionalregimes'],
    ['insights-section-nav-consent-library', '2Consentlibrary'],
    ['insights-section-nav-cmp-interoperability', '3CMPinteroperability'],
    ['insights-section-nav-cookie-library', '4Cookies&storage'],
  ] as const;
  for (const [testid, label] of pills) {
    const text = (await page.getByTestId(testid).innerText()).replace(/\s+/g, '');
    expect(text).toBe(label);
  }

  await page.getByTestId('insights-section-nav-consent-library').click();
  await expect(page.getByTestId('insights-section-nav-consent-library')).toHaveAttribute('aria-current', 'true');
  await expect(page.getByTestId('insights-section-nav-regional-regimes')).not.toHaveAttribute('aria-current', 'true');

  await page.getByTestId('insights-section-nav-regional-regimes').click();
  await expect(page.getByTestId('insights-section-nav-regional-regimes')).toHaveAttribute('aria-current', 'true');
  await expect(page.getByTestId('insights-section-nav-consent-library')).not.toHaveAttribute('aria-current', 'true');
});

test('section titles: regional first, consent library title is not Google-specific', async ({ page }) => {
  const headings = await page.evaluate((ids) =>
    ids.map((id) => document.getElementById(id)?.querySelector('h2')?.textContent?.trim() ?? null),
    [...SECTION_IDS],
  );
  expect(headings[0]).toBe('Regional consent regimes: same visitor, different rules');
  expect(headings[1]).toBe(
    'Consent library: follow consent from the visitor’s choice to the codes on every hit',
  );
  expect(headings[1]).not.toContain('Google');
  expect(headings[2]).toContain('CMP interoperability');
  expect(headings[3]).toBe('Cookies & browser storage');
});

test('regional intro explains concrete differences without dashes or "same store" wording', async ({ page }) => {
  const intro = page.getByTestId('regional-regimes-intro');
  await expect(intro).toBeVisible();
  const text = (await intro.innerText()).replace(/\s+/g, ' ');
  expect(text).toContain('Across digital touchpoints');
  expect(text).toContain('Three things change by region');
  expect(text).not.toContain('same store');
  expect(text).not.toContain('\u2014');
});

test('CMP try-in-demo copy is plain: no casual verbs, no TC-string certification jargon', async ({ page }) => {
  const card = page.getByTestId('cmp-try-in-demo');
  await card.scrollIntoViewIfNeeded();
  const text = (await card.innerText()).replace(/\s+/g, ' ');

  expect(text).toContain('publish a CMP answer yourself');
  expect(text).toContain('simplified mock CMP instead');
  expect(text).toContain('simplified demo format, not a real CMP signal');
  expect(text).toContain('just as if the visitor had answered the banner');
  expect(text).toContain('How this maps to a real installation');

  for (const banned of [
    'Pretend',
    'Flip purposes',
    'broadcasts',
    'teaching-grade',
    'demo CMP 999',
    'core segment',
    'not certified',
    'stand-in',
    'TC string',
  ]) {
    expect(text, `CMP card should not contain "${banned}"`).not.toContain(banned);
  }
});

test('consent types table keeps separate rows but merges identical platform cells', async ({ page }) => {
  const table = page.getByTestId('consent-types');
  await table.scrollIntoViewIfNeeded();
  for (const signal of [
    'ad_storage',
    'ad_user_data',
    'ad_personalization',
    'personalization_storage',
    'analytics_storage',
    'functionality_storage',
    'security_storage',
  ]) {
    await expect(page.getByTestId(`consent-type-${signal}`)).toBeVisible();
  }
  // One platforms cell per purpose group, rowspan covering its rows:
  // advertising 2, personalization 2, analytics 3.
  await expect(page.locator('[data-testid^="consent-type-platforms-"]')).toHaveCount(3);
  await expect(page.getByTestId('consent-type-platforms-advertising').locator('..')).toHaveAttribute('rowspan', '2');
  await expect(page.getByTestId('consent-type-platforms-personalization').locator('..')).toHaveAttribute('rowspan', '2');
  await expect(page.getByTestId('consent-type-platforms-analytics').locator('..')).toHaveAttribute('rowspan', '3');
  // A11y: column headers carry scope, and the Consent Type column stays
  // frozen (sticky) while the table scrolls horizontally on small screens.
  const heads = table.locator('th');
  await expect(heads).toHaveCount(3);
  await expect(heads.first()).toHaveAttribute('scope', 'col');
  expect(await heads.first().evaluate((el) => getComputedStyle(el).position)).toBe('sticky');
  const firstCell = page.getByTestId('consent-type-ad_storage').locator('td').first();
  expect(await firstCell.evaluate((el) => getComputedStyle(el).position)).toBe('sticky');
});

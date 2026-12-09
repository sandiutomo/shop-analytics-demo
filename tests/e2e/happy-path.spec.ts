import { test, expect } from '@playwright/test';
import { waitForAppReady } from '../fixtures/helpers';

// Tier-1 happy path: shop -> featured product -> cart -> coupon -> checkout -> receipt.
// Requires: frontend on :3000 (Vite /api proxy), backend on :8001, MongoDB up,
// and network access to dummyjson.com (product catalogue source).

test('purchase journey completes and shows an order receipt', async ({ page }) => {
  await page.goto('/shop');
  await waitForAppReady(page);

  // Fresh profile: consent banner appears (require_consent) once config loads.
  // Wait for it properly — an early isVisible() check races the render and the
  // fixed banner then intercepts clicks on the checkout column below.
  const accept = page.getByTestId('consent-accept-button');
  await accept.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {});
  if (await accept.isVisible()) {
    await accept.click();
    await expect(page.getByTestId('consent-banner')).toHaveCount(0);
  }

  // Collapse the EventDock so its panel cannot intercept page clicks.
  const collapse = page.getByTestId('event-dock-collapse-button');
  await collapse.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {});
  if (await collapse.isVisible()) {
    await collapse.click();
    await expect(page.getByTestId('event-dock-toggle-button')).toBeVisible();
  }

  // Product grid loads from dummyjson; only product 1 is the purchasable demo item.
  const card = page.getByTestId('product-card-1');
  await expect(card).toBeVisible();
  await expect(page.getByTestId('product-card-title-1')).toContainText('Essence Mascara');
  await card.click();

  await page.waitForURL('**/product/1');
  await expect(page.getByTestId('product-title')).toContainText('Essence Mascara');
  await page.getByTestId('product-add-to-cart-button').click();

  await page.waitForURL('**/cart');
  await expect(page.getByTestId('cart-line-1')).toBeVisible();

  // Demo coupon: SANDBOX10 = 10% off (frontend preview + backend validation).
  await page.getByTestId('checkout-coupon-input').fill('SANDBOX10');
  await page.getByTestId('checkout-coupon-apply').click();
  await expect(page.getByTestId('checkout-discount')).toBeVisible();

  // Shipping and payment forms are prefilled; walk the three checkout steps.
  await page.getByTestId('checkout-shipping-continue-button').click();
  await page.getByTestId('checkout-payment-continue-button').click();
  await page.getByTestId('checkout-place-order-button').click();

  await page.waitForURL(/\/thank-you\//);
  await expect(page.getByTestId('thank-you-title')).toBeVisible();
  await expect(page.getByTestId('thank-you-order-id')).toContainText(/^ORD-\d{8}-/);
  await expect(page.getByTestId('thank-you-receipt')).toBeVisible();
  await expect(page.getByTestId('thank-you-total')).not.toBeEmpty();
});

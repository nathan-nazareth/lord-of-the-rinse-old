import { expect, test } from '@playwright/test';

const REFERENCE = 'LOR-20260101-0001';

// The storefront journey: build a soap, put it in the cart and place the
// order. The catalog is not needed for the form to work (it falls back to
// the built-in pricing), so only the checkout call is intercepted.
test('Storefront - Purchase Flow - builds a soap, adds it to the cart and checks out', async ({
  page,
}) => {
  const checkoutBodies: Array<Record<string, unknown>> = [];

  await page.route('**/api/checkout', async (route) => {
    checkoutBodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({ reference: REFERENCE, status: 'new' }),
    });
  });

  await page.goto('/');

  // Step 1 - shape.
  await page.getByRole('button', { name: /begin creating/i }).click();
  await page.getByRole('button', { name: 'Square', exact: true }).click();
  await page.getByRole('button', { name: 'Choose Scent', exact: true }).click();

  // Step 2 - scent and size.
  await page.getByRole('button', { name: /^Lavender/ }).click();
  await page.getByRole('button', { name: /^Size M/ }).click();
  await page.getByRole('button', { name: 'Choose Color', exact: true }).click();

  // Step 3 - colour.
  await page.getByRole('button', { name: 'Select Ivory color' }).click();
  await page.getByRole('button', { name: 'Set Quantity', exact: true }).click();

  // Step 4 - quantity, then add to the cart.
  await page.getByRole('button', { name: '2', exact: true }).click();
  await page.getByRole('button', { name: 'Add to Cart', exact: true }).click();
  await expect(page.getByText('Added to cart!')).toBeVisible();

  // The cart keeps the soap and shows the quantity.
  await page.goto('/cart');
  await expect(page.getByText('2 soaps in your order')).toBeVisible();
  await expect(page.getByText('Lavender').first()).toBeVisible();

  // Checkout posts exactly one order with the cart contents.
  await page.goto('/checkout');
  await page.locator('#checkout-name').fill('Ada Lovelace');
  await page.locator('#checkout-email').fill('ada@example.com');
  await page.locator('#checkout-phone').fill('+44 20 7946 0000');
  await page.getByRole('button', { name: /Submit Order/ }).click();

  await expect(page.getByText('Order confirmed')).toBeVisible();
  await expect(page.getByText(`Ref: ${REFERENCE}`)).toBeVisible();

  expect(checkoutBodies).toHaveLength(1);
  const body = checkoutBodies[0];
  expect(body.customerName).toBe('Ada Lovelace');
  expect(body.customerEmail).toBe('ada@example.com');
  expect(Array.isArray(body.items)).toBe(true);
  const items = body.items as Array<{ quantity: number }>;
  expect(items).toHaveLength(1);
  expect(items[0].quantity).toBe(2);

  // The cart is emptied once the order is placed.
  await page.goto('/cart');
  await expect(page.getByText('0 soaps in your order')).toBeVisible();
  await expect(page.getByText('Nothing here yet')).toBeVisible();
});

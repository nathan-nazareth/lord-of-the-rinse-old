import { expect, test } from '@playwright/test';

const REFERENCE = 'LOR-20260101-0001';

// The storefront journey: build a soap, put it in the cart and place the
// order. The catalog is the source of truth for the price, so it is
// intercepted here: the form only enables "Add to Cart" when the catalog
// holds the selected combination.
const CATALOG = {
  attributes: {
    shape: [
      { id: 'shape-square', name: 'Square', slug: 'shape-square', type: 'shape', displayOrder: 1 },
    ],
    scent: [
      {
        id: 'scent-lavender',
        name: 'Lavender',
        slug: 'scent-lavender',
        type: 'scent',
        displayOrder: 1,
      },
    ],
    size: [{ id: 'size-75g', name: '75g', slug: 'size-75g', type: 'size', displayOrder: 1 }],
    color: [
      { id: 'color-white', name: 'White', slug: 'color-white', type: 'color', displayOrder: 1 },
    ],
  },
  variants: [
    {
      id: 'variant-square-lavender-75g',
      name: 'Square Lavender 75g',
      slug: 'square-lavender-75g',
      unitPrice: '14.50',
      enabled: true,
      attributes: [
        { attributeId: 'shape-square', value: 'Square' },
        { attributeId: 'scent-lavender', value: 'Lavender' },
        { attributeId: 'size-75g', value: '75g' },
        { attributeId: 'color-white', value: 'White' },
      ],
    },
  ],
  settings: { currency: 'USD', discount_tiers: [{ minItems: 2, percent: 10 }] },
};
test('Storefront - Purchase Flow - builds a soap, adds it to the cart and checks out', async ({
  page,
}) => {
  const checkoutBodies: Array<Record<string, unknown>> = [];

  await page.route('**/api/catalog', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(CATALOG),
    });
  });

  await page.route('**/api/checkout', async (route) => {
    checkoutBodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        reference: REFERENCE,
        status: 'new',
        order: { total: '26.10' },
      }),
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
  // The page shows what the server charged.
  await expect(page.getByText('Total paid: $26.10')).toBeVisible();

  expect(checkoutBodies).toHaveLength(1);
  const body = checkoutBodies[0];
  expect(body.customerName).toBe('Ada Lovelace');
  expect(body.customerEmail).toBe('ada@example.com');
  expect(Array.isArray(body.items)).toBe(true);
  const items = body.items as Array<{ quantity: number }>;
  expect(items).toHaveLength(1);
  expect(items[0].quantity).toBe(2);
  // The total the customer confirmed is sent along, so the server can
  // refuse the order when the price moved underneath them.
  expect(body.quotedTotal).toBe('26.10');

  // The cart is emptied once the order is placed.
  await page.goto('/cart');
  await expect(page.getByText('0 soaps in your order')).toBeVisible();
  await expect(page.getByText('Nothing here yet')).toBeVisible();
});

test('Storefront - Purchase Flow - keeps the cart and explains the new price on a 409', async ({
  page,
}) => {
  await page.route('**/api/catalog', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(CATALOG),
    });
  });

  // The server refuses the order because the price moved between the
  // catalog load and checkout (stale quote guard).
  await page.route('**/api/checkout', async (route) => {
    await route.fulfill({
      status: 409,
      contentType: 'application/json',
      body: JSON.stringify({
        error: 'The price has changed. Please review the new total and try again.',
        total: '32.35',
      }),
    });
  });

  await page.goto('/');
  await page.getByRole('button', { name: /begin creating/i }).click();
  await page.getByRole('button', { name: 'Square', exact: true }).click();
  await page.getByRole('button', { name: 'Choose Scent', exact: true }).click();
  await page.getByRole('button', { name: /^Lavender/ }).click();
  await page.getByRole('button', { name: /^Size M/ }).click();
  await page.getByRole('button', { name: 'Choose Color', exact: true }).click();
  await page.getByRole('button', { name: 'Select Ivory color' }).click();
  await page.getByRole('button', { name: 'Set Quantity', exact: true }).click();
  await page.getByRole('button', { name: '2', exact: true }).click();
  await page.getByRole('button', { name: 'Add to Cart', exact: true }).click();
  await expect(page.getByText('Added to cart!')).toBeVisible();

  await page.goto('/checkout');
  await page.locator('#checkout-name').fill('Ada Lovelace');
  await page.locator('#checkout-email').fill('ada@example.com');
  await page.locator('#checkout-phone').fill('+44 20 7946 0000');
  await page.getByRole('button', { name: /Submit Order/ }).click();

  // The refusal surfaces as an alert with the recomputed total, and the
  // order is not placed.
  const alert = page.getByRole('alert');
  await expect(alert).toBeVisible();
  await expect(alert).toContainText('The price has changed');
  await expect(alert).toContainText('$32.35');
  await expect(page).not.toHaveURL(/confirmation/);

  // The cart survives so the customer can review and retry.
  await page.goto('/cart');
  await expect(page.getByText('2 soaps in your order')).toBeVisible();
});

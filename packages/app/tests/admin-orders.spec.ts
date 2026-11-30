import { expect, test } from '@playwright/test';

const TOKEN = 'an-admin-token';

const ORDER = {
  id: '7f0f6a1e-6f4b-4f6a-9a2a-1d0f2b3c4d5e',
  reference: 'LOR-20261130-0002',
  status: 'new',
  customerName: 'Ada Lovelace',
  customerEmail: 'ada@example.com',
  customerPhone: '+91 98765 43210',
  total: '39.15',
  createdAt: '2026-11-30T06:32:11.865Z',
  updatedAt: '2026-11-30T06:32:11.865Z',
};

const LINES = [
  {
    id: 'line-1',
    orderId: ORDER.id,
    variantId: 'variant-1',
    displayName: 'Square Lavender 75g',
    quantity: 3,
    unitPrice: '14.50',
    allocatedFromStock: 3,
    quantityToProduce: 0,
    createdAt: ORDER.createdAt,
  },
];

const NOTIFICATIONS = [
  {
    id: 'notification-1',
    orderId: ORDER.id,
    provider: 'web3forms',
    status: 'skipped',
    attempts: 0,
    lastError: 'missing_WEB3FORMS_ACCESS_KEY',
    createdAt: ORDER.createdAt,
    updatedAt: ORDER.updatedAt,
  },
];

async function signIn(page: import('@playwright/test').Page) {
  await page.route('**/api/admin/auth/login', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ token: TOKEN, expiresIn: 3600 }),
    });
  });
  await page.goto('/admin');
  await page.getByLabel(/password/i).fill('a-long-admin-password');
  await page.getByRole('button', { name: 'Login' }).click();
  await page.waitForURL('**/admin/**');
}

test.describe('Admin - orders', () => {
  test('lists orders and opens one', async ({ page }) => {
    await page.route('**/api/catalog', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          attributes: {},
          variants: [],
          settings: { currency: 'USD', discount_tiers: [] },
        }),
      });
    });

    const orderRequests: string[] = [];
    await page.route('**/api/orders', async (route) => {
      orderRequests.push(route.request().headers().authorization ?? '');
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ orders: [ORDER] }),
      });
    });
    await page.route('**/api/orders/*', async (route) => {
      orderRequests.push(route.request().headers().authorization ?? '');
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          order: ORDER,
          lines: LINES,
          notifications: NOTIFICATIONS,
          allowedTransitions: ['processing', 'cancelled'],
        }),
      });
    });

    await signIn(page);
    await page.goto('/admin/orders');

    await expect(page.getByRole('heading', { name: 'Orders' })).toBeVisible();
    await expect(page.getByText(ORDER.reference)).toBeVisible();
    await expect(page.getByText(ORDER.customerName)).toBeVisible();
    await expect(page.getByText('$39.15')).toBeVisible();

    await page.getByRole('link', { name: ORDER.reference }).click();

    await expect(page.getByRole('heading', { name: ORDER.reference })).toBeVisible();
    await expect(page.getByText('Square Lavender 75g')).toBeVisible();
    await expect(page.getByText('missing_WEB3FORMS_ACCESS_KEY')).toBeVisible();
    // The status actions come from the server, so a status the server did
    // not allow is not offered.
    await expect(page.getByRole('button', { name: 'Start processing' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cancel order' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Mark fulfilled' })).toHaveCount(0);

    // Every admin request carries the bearer token.
    expect(orderRequests.length).toBeGreaterThan(0);
    for (const header of orderRequests) {
      expect(header).toBe(`Bearer ${TOKEN}`);
    }
  });
});

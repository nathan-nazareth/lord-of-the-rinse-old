import { expect, test } from '@playwright/test';

const PRODUCTS = [
  {
    id: '1',
    name: 'Lavender Bar',
    shape: 'Square',
    scent: 'Lavender',
    color: 'Ivory',
    weight: 100,
    price: 1500,
  },
];

test.describe('Admin - sign in and manage the catalog', () => {
  test('sends an unauthenticated visitor to the login form', async ({ page }) => {
    await page.goto('/admin/products');

    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole('button', { name: 'Login' })).toBeVisible();
  });

  test('signs in and lists the products', async ({ page }) => {
    await page.route('**/api/admin/auth/login', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ token: 'an-admin-token', expiresIn: 3600 }),
      });
    });

    const productRequests: Array<string | null> = [];
    await page.route('**/api/admin/products', async (route) => {
      productRequests.push(route.request().headers()['authorization'] ?? null);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(PRODUCTS),
      });
    });

    await page.goto('/admin');
    await page.getByLabel(/password/i).fill('a-long-admin-password');
    await page.getByRole('button', { name: 'Login' }).click();

    await expect(page).toHaveURL(/\/admin\/products/);
    await expect(page.getByText('Lavender Bar')).toBeVisible();

    // The product list is fetched with the token the login handed out.
    expect(productRequests).toHaveLength(1);
    expect(productRequests[0]).toBe('Bearer an-admin-token');
  });

  test('reports a wrong password', async ({ page }) => {
    await page.route('**/api/admin/auth/login', async (route) => {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Invalid password' }),
      });
    });

    await page.goto('/admin');
    await page.getByLabel(/password/i).fill('wrong');
    await page.getByRole('button', { name: 'Login' }).click();

    await expect(page.getByText('Invalid password')).toBeVisible();
    await expect(page).toHaveURL(/\/admin$/);
  });
});

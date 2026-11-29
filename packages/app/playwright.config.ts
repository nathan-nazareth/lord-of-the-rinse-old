import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // One worker: the Vite dev server has to transform the whole app on the
  // first request, so parallel browsers starve each other and the page
  // loads time out (the confirmation test saw the untouched index.html).
  workers: 1,
  reporter: 'list',
  // The first request has to compile the whole app through Vite, which is
  // slow enough to blow the 30s default on a cold cache.
  timeout: 120_000,
  expect: { timeout: 20_000 },
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'on-first-retry',
    // Set CHROME_PATH to a local Chromium binary to skip `playwright install`
    // (e.g. a chrome-headless-shell build already on the machine).
    ...(process.env.CHROME_PATH
      ? { launchOptions: { executablePath: process.env.CHROME_PATH } }
      : {}),
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'bunx vite --port 5173 --strictPort',
    port: 5173,
    reuseExistingServer: !process.env.CI,
    // A cold Vite start on a slow machine takes over a minute (route tree
    // generation plus dependency optimization). The old 30s budget failed
    // with "Timed out waiting for webServer" and only passed because a
    // stale dev server happened to be running.
    timeout: 180_000,
  },
});

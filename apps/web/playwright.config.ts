import { defineConfig, devices } from '@playwright/test';

const SERVER_PORT = Number(process.env.E2E_SERVER_PORT || 4001);
const WEB_PORT = Number(process.env.E2E_WEB_PORT || 3101);
const SERVER_URL = `http://localhost:${SERVER_PORT}`;
const WEB_URL = `http://localhost:${WEB_PORT}`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [['list']],
  use: {
    baseURL: WEB_URL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      command: 'pnpm --dir ../server build && pnpm --dir ../server start',
      url: `${SERVER_URL}/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        ...process.env,
        PORT: String(SERVER_PORT),
        CORS_ORIGIN: WEB_URL,
        CARD_REVEAL_DELAY_MS: '200',
        BOT_AI_ENABLED: 'false',
        // Production bot delays (up to 15s per phase) would outlast the specs' round timeouts.
        BOT_DELAY_MIN_MS: '500',
        BOT_DELAY_MAX_MS: '1500',
        // Every spec opens its own table from the same IP; the production default is 5.
        MAX_ACTIVE_ROOMS_PER_IP: '50',
      },
    },
    {
      // CI builds the app in its own step (next/font fails when the build runs under Playwright there).
      command: process.env.E2E_PREBUILT
        ? `pnpm exec next start -p ${WEB_PORT}`
        : `pnpm exec next build && pnpm exec next start -p ${WEB_PORT}`,
      url: WEB_URL,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        ...process.env,
        NEXT_PUBLIC_SOCKET_URL: SERVER_URL,
      },
    },
  ],
});

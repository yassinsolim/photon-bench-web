import { defineConfig } from '@playwright/test';

// BASE_URL tests a deployed copy.
const remote = process.env.BASE_URL;

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  reporter: 'list',
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: remote ?? 'http://localhost:4781/',
    channel: 'chromium',
    viewport: { width: 1440, height: 900 },
  },
  // Tests the files that ship, so build first.
  webServer: remote ? undefined : { command: 'npx vite preview --port 4781 --strictPort', port: 4781, reuseExistingServer: false },
});

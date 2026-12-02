// Playwright config for Lumina's end-to-end capture tests (npm test).
const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests',
  // A capture scrolls the page and waits for it to settle, so give it time.
  timeout: 90_000,
  // Every test launches its own Chromium with the extension loaded.
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    trace: 'off'
  }
});

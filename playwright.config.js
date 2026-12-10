// Automated tests: npm test
// The first run may need: npx playwright install chromium
const { defineConfig } = require("@playwright/test");

const PORT = 8123;

module.exports = defineConfig({
  testDir: "tests",
  timeout: 60000,
  fullyParallel: true,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:" + PORT,
    acceptDownloads: true,
    viewport: { width: 1280, height: 1000 },
    // Service workers are switched on only in the test that checks them.
    serviceWorkers: "block",
    trace: "off",
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  webServer: {
    command: "node scripts/serve.mjs",
    env: { PORT: String(PORT) },
    url: "http://localhost:" + PORT,
    reuseExistingServer: true,
  },
});

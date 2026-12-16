const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: '.',
  testMatch: '**/*.pw.js',
  outputDir: 'test-results',
  use: { channel: 'chrome', headless: true, viewport: { width: 1280, height: 1000 } }
});

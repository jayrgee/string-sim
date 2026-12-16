const { test, expect } = require('@playwright/test');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

const appUrl = pathToFileURL(join(__dirname, '..', '..', 'app', 'index.html')).href;

async function moveToCenter(page, selector) {
  const session = await page.context().newCDPSession(page);
  // Locator geometry queries can activate the page before the first hover.
  const { result, exceptionDetails } = await session.send('Runtime.evaluate', {
    expression: `new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      if (!element) return resolve(null);
      const rect = element.getBoundingClientRect();
      resolve({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
    })))`,
    awaitPromise: true,
    returnByValue: true,
    userGesture: false
  });
  await session.detach();
  if (exceptionDetails) throw new Error(`Unable to locate ${selector}: ${exceptionDetails.text}`);
  const bounds = result.value;
  if (!bounds) throw new Error(`Element is not visible: ${selector}`);
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
}

test('first hover prompts for activation, then hovering plucks', async ({ page }) => {
  await page.goto(appUrl);
  await moveToCenter(page, '#string-hover-target');

  const session = await page.context().newCDPSession(page);
  const hint = 'Click or press a key once to enable audio; hover will pluck after.';
  try {
    await expect.poll(async () => {
      const { result, exceptionDetails } = await session.send('Runtime.evaluate', {
        expression: 'document.querySelector("#audio-status").textContent',
        returnByValue: true,
        userGesture: false
      });
      if (exceptionDetails) throw new Error(`Unable to read audio status: ${exceptionDetails.text}`);
      return result.value;
    }).toBe(hint);
  } finally {
    await session.detach();
  }
  const status = page.locator('#audio-status');
  await expect(status).toHaveText(hint);
  await expect(status).toHaveClass('audio-hint');
  await expect(page.locator('.signal')).toHaveAttribute('aria-label', 'Not playing');

  await page.locator('#pluck-button').click();
  await expect(status).toHaveText('Playing E1.');
  await moveToCenter(page, '#other-strings [data-tuning="A1"] .string-hover-target');
  await expect(status).toHaveText('Playing A1.');
});

test('guitar fret selection, pluck and mute', async ({ page }) => {
  await page.goto(appUrl);
  await expect(page.locator('#string-name')).toHaveText('E1');

  await page.locator('input[name="instrument"][value="guitar"]').check();
  await page.locator('input[name="tuning"][value="E4"]').check();
  await page.locator('.fret-button[data-fret="5"]').click();
  await expect(page.locator('#string-name')).toHaveText('A4');
  await expect(page.locator('#frequency')).toHaveText('440.00');

  const status = page.locator('#audio-status');
  await expect(status).toHaveText('Playing A4.');
  await page.locator('#damp-button').click();
  await expect(status).toHaveText('String muted.');
  await page.locator('#pluck-button').click();
  await expect(status).toHaveText('Playing A4.');
  await page.locator('#damp-button').click();
  await expect(status).toHaveText('String muted.');
  await expect(page.locator('.signal')).toHaveAttribute('aria-label', 'Not playing');
});

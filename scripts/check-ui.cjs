const path = require('node:path');
process.env.PLAYWRIGHT_BROWSERS_PATH = path.resolve('.dist/playwright');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('console', (event) => {
    if (event.type() === 'error' && !event.text().includes('Failed to load resource'))
      errors.push(event.text());
  });
  try {
    for (const width of [360, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('http://localhost:8081');
      const action = page.getByRole('button', { name: 'Book Now', exact: true }).first();
      await action.waitFor();
      const box = await action.boundingBox();
      assert(
        box && box.x >= 0 && box.x + box.width <= width,
        `Booking action must fit viewport ${width}`,
      );
      assert(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        `No document horizontal overflow at ${width}`,
      );
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('http://localhost:8081/login');
    await page.getByRole('button', { name: 'Get OTP', exact: true }).click();
    await page.getByText('Enter a valid 10-digit Nepal mobile number.', { exact: true }).waitFor();
    await page.getByRole('button', { name: /Turf owner/ }).click();
    await page.getByRole('textbox', { name: 'Mobile number', exact: true }).fill('9800000001');
    await page.getByRole('button', { name: 'Get OTP', exact: true }).click();
    await page.getByRole('textbox', { name: 'Verification code', exact: true }).fill('000000');
    await page.getByRole('button', { name: 'Verify & continue', exact: true }).click();
    await page.getByText('Use the development code 123456', { exact: true }).waitFor();
    await page.getByRole('textbox', { name: 'Verification code', exact: true }).fill('123456');
    await page.getByRole('button', { name: 'Verify & continue', exact: true }).click();
    await page.getByText('Arena overview', { exact: true }).waitFor();
    await page.screenshot({ path: '.dist/screenshots/owner.png' });
    await page.getByRole('button', { name: 'Check-in / POS', exact: true }).click();
    await page.getByRole('textbox', { name: 'Booking code', exact: true }).fill('NOT-A-REAL-PASS');
    await page.getByRole('button', { name: 'Verify code & check in', exact: true }).click();
    await page.getByText('No confirmed booking with this code', { exact: true }).waitFor();
    assert.deepEqual(errors, [], 'No React render errors in responsive or negative-path checks');
    console.log(
      'PASS: four viewport widths, invalid phone, invalid OTP, owner sign-in, invalid check-in code',
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

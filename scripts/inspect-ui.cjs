const path = require('node:path');
const fs = require('node:fs');
process.env.PLAYWRIGHT_BROWSERS_PATH = path.resolve('.dist/playwright');
const { chromium } = require('playwright');
(async () => {
  fs.mkdirSync('.dist/screenshots', { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
  });
  page.on('pageerror', (error) => console.log('PAGE_ERROR', error.message));
  await page.goto('http://localhost:8081', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByText('Quick Book', { exact: true }).waitFor({ timeout: 120000 });
  await page.screenshot({ path: '.dist/screenshots/home.png' });
  console.log('Home rendered. Buttons:', await page.getByRole('button').allTextContents());
  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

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
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    for (const [name, route, text] of [
      ['home', '/', 'Quick Book'],
      ['login', '/login', 'Welcome Back!'],
      ['explore', '/explore', 'All Sports Categories'],
      ['community', '/community', 'Missing players for your next game?'],
      ['profile', '/profile', 'Make the game yours'],
      ['store', '/store', 'Turf Gear Catalog'],
    ]) {
      await page.goto(`http://localhost:8081${route}`, {
        waitUntil: 'domcontentloaded',
        timeout: 120000,
      });
      await page.getByText(text, { exact: true }).waitFor({ timeout: 120000 });
      await page
        .locator('img')
        .evaluateAll((images) => Promise.all(images.map((img) => img.decode().catch(() => {}))));
      await page.screenshot({ path: `.dist/screenshots/${name}.png`, animations: 'disabled' });
      console.log('Rendered', name);
      if (name === 'login') {
        await page.getByRole('button', { name: 'Create account', exact: true }).click();
        await page.getByRole('textbox', { name: 'Full Name', exact: true }).waitFor();
        await page.screenshot({
          path: '.dist/screenshots/create-account.png',
          animations: 'disabled',
        });
        console.log('Rendered create account');
      }
    }
    console.log('Render errors:', errors);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

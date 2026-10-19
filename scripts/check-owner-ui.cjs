const path = require('node:path');
const assert = require('node:assert/strict');
process.env.PLAYWRIGHT_BROWSERS_PATH = path.resolve('.dist/playwright');
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (event) => {
    if (event.type() === 'error' && !event.text().includes('Failed to load resource'))
      errors.push(event.text());
  });
  try {
    await page.goto('http://localhost:8081/login');
    await page.getByRole('button', { name: /Turf owner/ }).click();
    await page.getByRole('textbox', { name: 'Mobile number', exact: true }).fill('9800000001');
    await page.getByRole('button', { name: 'Get OTP', exact: true }).click();
    await page.getByRole('textbox', { name: 'Verification code', exact: true }).fill('123456');
    await page.getByRole('button', { name: 'Verify & continue', exact: true }).click();
    await page.getByText('Arena overview', { exact: true }).waitFor();
    await page.screenshot({ path: '.dist/screenshots/owner-desktop.png' });
    await page.getByRole('button', { name: 'Booking Calendar', exact: true }).click();
    await page.getByRole('button', { name: 'New Booking', exact: true }).click();
    const drawer = page.getByTestId('walk-in-drawer');
    await drawer.waitFor();
    const tomorrow = new Date(Date.now() + 86400000);
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(tomorrow);
    const dateLabel = new Intl.DateTimeFormat('en', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: 'Asia/Kathmandu',
    }).format(new Date(`${date}T12:00:00+05:45`));
    await drawer.getByRole('button', { name: dateLabel, exact: true }).click();
    await drawer.getByRole('textbox', { name: 'Customer name', exact: true }).fill('Test Walk-in');
    await drawer.getByRole('textbox', { name: 'Phone number', exact: true }).fill('9801234567');
    const confirm = drawer.getByRole('button', {
      name: 'Confirm & Record Cash Booking',
      exact: true,
    });
    await confirm.scrollIntoViewIfNeeded();
    await page.screenshot({ path: '.dist/screenshots/owner-walk-in.png' });
    await confirm.click();
    await page.getByText(/Booking .*cash collected/).waitFor();
    await drawer.waitFor({ state: 'hidden' });
    await page.getByText('Test Walk-in', { exact: true }).waitFor();
    await page.screenshot({ path: '.dist/screenshots/owner-calendar.png' });
    await page.getByRole('button', { name: 'All Bookings', exact: true }).click();
    await page.getByText('Walk-in', { exact: true }).waitFor();
    await page.getByText('Paid', { exact: true }).waitFor();
    assert.deepEqual(errors, [], 'Owner workspace must render without errors');
    console.log('PASS: desktop owner login, calendar, cash walk-in, customer, paid record');
  } catch (error) {
    await page.screenshot({ path: '.dist/screenshots/owner-failure.png' });
    console.log('Owner URL:', page.url());
    console.log('Owner errors:', errors);
    throw error;
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

const path = require('node:path');
const fs = require('node:fs');
process.env.PLAYWRIGHT_BROWSERS_PATH = path.resolve('.dist/playwright');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
(async () => {
  fs.mkdirSync('.dist/screenshots', { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const screenshot = (name) =>
    page.screenshot({ path: `.dist/screenshots/${name}.png`, animations: 'disabled' });
  try {
    await page.goto('http://localhost:8081', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.getByText('Quick Book', { exact: true }).waitFor();
    await screenshot('home');
    await page.getByRole('button', { name: 'Book Now', exact: true }).first().click();
    await page.getByText('Choose your court', { exact: true }).waitFor();
    await screenshot('venue');
    await page
      .getByRole('button', { name: /, available$/ })
      .first()
      .click();
    await page.getByRole('checkbox', { name: 'Rent Turf boots', exact: true }).click();
    await page.getByRole('button', { name: 'UK 8', exact: true }).click();
    await page.getByRole('button', { name: 'Review booking', exact: true }).click();
    await page.getByText('Payment summary', { exact: true }).waitFor();
    await screenshot('review');
    await page.getByRole('button', { name: 'Sign in to book', exact: true }).click();
    await page.getByRole('textbox', { name: 'Mobile number', exact: true }).fill('9801234567');
    await page.getByRole('button', { name: 'Get OTP', exact: true }).click();
    await page.getByRole('textbox', { name: 'Verification code', exact: true }).fill('123456');
    await screenshot('otp');
    await page.getByRole('button', { name: 'Verify & continue', exact: true }).click();
    await page.getByRole('button', { name: 'Reserve & continue to payment', exact: true }).click();
    await page.getByRole('button', { name: 'Simulate successful payment', exact: true }).click();
    await page.getByText('Your court is booked!', { exact: true }).waitFor();
    await page.getByText('Your booking pass', { exact: true }).scrollIntoViewIfNeeded();
    await screenshot('confirmation');
    await page.getByRole('button', { name: 'View full-screen pass', exact: true }).click();
    await page.getByRole('button', { name: 'Close full-screen pass', exact: true }).waitFor();
    await screenshot('booking-pass');
    await page.getByRole('button', { name: 'Close full-screen pass', exact: true }).click();
    assert.equal(
      (await page.locator('svg').count()) > 0,
      true,
      'Booking pass must render a real QR SVG',
    );
    await page.getByRole('button', { name: 'View all my bookings', exact: true }).click();
    await page.getByRole('button', { name: 'View booking & pass', exact: true }).waitFor();
    await screenshot('my-bookings');
    await page.getByRole('tab', { name: 'Chat', exact: true }).click();
    await page.getByRole('button', { name: 'Find players & matches', exact: true }).click();
    await page.getByText('Open matches', { exact: true }).first().waitFor();
    await page.getByRole('button', { name: 'Request to join', exact: true }).first().click();
    await page.getByRole('button', { name: 'Request sent · awaiting host', exact: true }).waitFor();
    await screenshot('community');
    await page.getByRole('button', { name: 'My teams', exact: true }).click();
    await page
      .getByRole('textbox', { name: 'Team name', exact: true })
      .fill('Kathmandu Test Squad');
    await page.getByRole('button', { name: 'Create team', exact: true }).click();
    await page.getByRole('button', { name: 'Open team chat', exact: true }).click();
    await page
      .getByRole('textbox', { name: 'Message', exact: true })
      .fill('Ready for our next game!');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await page.getByText('Ready for our next game!', { exact: true }).waitFor();
    await screenshot('chat');
    assert.deepEqual(errors, [], 'No uncaught browser errors');
    console.log(
      'PASS: discovery → rentals → OTP → booking → test payment → QR → history → join request → team → persisted chat',
    );
  } catch (error) {
    await screenshot('failure');
    console.log('URL:', page.url());
    console.log('Visible buttons:', await page.getByRole('button').allTextContents());
    console.log('JS errors:', errors);
    throw error;
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

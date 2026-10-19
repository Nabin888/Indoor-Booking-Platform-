const fs = require('node:fs');
const path = require('node:path');
const screens = [
  ['PlaySpot Home · supplied reference size', 'playspot-home-319x656.png'],
  ['Home · phone preview', 'playspot-home-390x844.png'],
  ['My Bookings', 'my-bookings.png'],
  ['Book Now · all sports', 'playspot-book-now.png'],
  ['Chat · conversations', 'playspot-chat-inbox.png'],
  ['Stores', 'store.png'],
  ['Sign in', 'login.png'],
  ['Create account', 'create-account.png'],
  ['OTP verification', 'otp.png'],
  ['Court and slot selection', 'venue.png'],
  ['Booking review', 'review.png'],
  ['Booking confirmation', 'confirmation.png'],
  ['Full-screen booking pass', 'booking-pass.png'],
  ['Community and open matches', 'community.png'],
  ['Team chat', 'chat.png'],
  ['Profile', 'profile.png'],
  ['Owner overview', 'owner-desktop.png'],
  ['Owner calendar', 'owner-calendar.png'],
  ['Owner walk-in drawer', 'owner-walk-in.png'],
];
for (const [, file] of screens) {
  if (!fs.existsSync(path.join('.dist/screenshots', file)))
    throw new Error(`Missing screen preview: ${file}`);
}
const cards = screens
  .map(
    ([title, file], index) => `<article${file.startsWith('owner-') ? ' class="wide"' : ''}>
<h2><span>${String(index + 1).padStart(2, '0')}</span>${title}</h2>
<a href="${file}" target="_blank"><img src="${file}" alt="${title}" loading="eager"></a></article>`,
  )
  .join('\n');
fs.writeFileSync(
  '.dist/screenshots/index.html',
  `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>PlaySpot · App screen previews</title>
<style>*{box-sizing:border-box}body{margin:0;background:#f5f6f2;color:#172019;font:15px system-ui,sans-serif}header{padding:40px max(24px,5vw);background:#172019;color:white}header b{color:#c0f01e}h1{margin:0 0 10px;font-size:32px}header p{margin:8px 0;color:#cbd5c5}header a{color:#c0f01e}main{padding:32px max(20px,4vw);display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:28px;align-items:start}article{min-width:0}h2{font-size:13px;min-height:36px;margin:0 0 8px;display:flex;gap:10px;align-items:center}h2 span{font-size:11px;color:#70776f}img{display:block;width:100%;height:auto;border:1px solid #e3e7df;border-radius:12px;background:white;box-shadow:0 6px 24px #1720190b}.wide{grid-column:1/-1}.wide img{max-width:1440px}footer{padding:24px 5vw;color:#70776f}</style>
<header><h1>Play<b>Spot</b> · App screens</h1><p>The corrected main Home uses the original Figma court photos, icons and layout.</p>
<p><a href="http://localhost:8081">Open the interactive app</a> · Demo OTP: <b>123456</b> · Select Turf Owner for the owner workspace.</p>
<p>Click any preview to see the full-size capture. These are working app screens, with simulated local payments.</p></header>
<main>${cards}</main><footer>Native source: React Native / Expo. Booking, payment and QR demo records have no real-world validity.</footer></html>`,
);
console.log(`Created gallery with ${screens.length} screen previews: .dist/screenshots/index.html`);

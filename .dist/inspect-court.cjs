const path = require('node:path');
process.env.PLAYWRIGHT_BROWSERS_PATH = path.resolve('.dist/playwright');
const { chromium } = require('playwright');
(async () => {
 const browser = await chromium.launch({ headless: true });
 try {
  const page = await browser.newPage({viewport:{width:320,height:568}});
  await page.goto('http://localhost:8081/venue/royal-futsal');
  await page.getByText('Royal Futsal Arena',{exact:true}).waitFor();
  await page.locator('img').evaluateAll(imgs=>Promise.all(imgs.map(img=>img.decode().catch(()=>{}))));
  for(const label of ['Choose court','Court 2']) console.log(label, await page.getByText(label,{exact:true}).evaluate(el=>({text:el.textContent,rect:JSON.stringify(el.getBoundingClientRect()),color:getComputedStyle(el).color,visibility:getComputedStyle(el).visibility,opacity:getComputedStyle(el).opacity})));
  await page.screenshot({path:'.dist/screenshots/court-small-fresh.png',animations:'disabled'});
 } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
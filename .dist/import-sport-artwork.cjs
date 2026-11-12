const fs = require('node:fs');
const path = require('node:path');
process.env.PLAYWRIGHT_BROWSERS_PATH = path.resolve('.dist/playwright');
const { chromium } = require('playwright');
const downloads = 'C:/Users/Naveen/Downloads';
const assets = [
  ['futsal', 'image/jpeg', path.join(downloads, 'pngtree-football-black-and-white-training-competition-png-image_3127235.jpg')],
  ['badminton', 'image/webp', path.join(downloads, 'badminton-racket-and-shuttlecock-icon-3d-rendering-illustration-png.webp')],
  ['basketball', 'image/png', path.join(downloads, 'pngtree-flat-basketball-icon-png-image_16275703.png')],
  ['table-tennis', 'image/avif', path.join(downloads, 'image-UcSgZS5oyahKJH55gWWtSHONqmkJvl.avif')],
  ['cricket', 'image/webp', path.join(downloads, '3d-cricket-bat-ball-and-stumps-icon-for-sports-equipment-and-match-concept-isolated-on-transparent-background-png.webp')],
  ['snooker', 'image/png', path.resolve('.dist/snooker-source.png')],
];
(async () => {
  const target = path.resolve('apps/mobile/assets/sports');
  fs.mkdirSync(target, {recursive:true});
  const browser = await chromium.launch({headless:true});
  try {
    const page = await browser.newPage();
    for (const [id, mime, file] of assets) {
      const src = `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
      const png = await page.evaluate(async (src) => {
        const image = new Image(); image.src = src; await image.decode();
        const canvas = document.createElement('canvas');
        const ratio = 144 / Math.max(image.naturalWidth,image.naturalHeight);
        canvas.width = Math.round(image.naturalWidth * ratio);
        canvas.height = Math.round(image.naturalHeight * ratio);
        const context = canvas.getContext('2d');
        context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high';
        context.drawImage(image,0,0,canvas.width,canvas.height);
        return canvas.toDataURL('image/png').split(',')[1];
      },src);
      const data = Buffer.from(png,'base64');
      fs.writeFileSync(path.join(target,`${id}.png`),data);
      console.log(`${id}.png: ${data.length} bytes`);
    }
  } finally {await browser.close();}
})().catch(error => {console.error(error.message);process.exitCode=1;});

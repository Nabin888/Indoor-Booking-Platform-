const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
process.env.PLAYWRIGHT_BROWSERS_PATH=path.resolve('.dist/playwright');
const {chromium}=require('playwright');
const sports=[['futsal','Futsal'],['badminton','Badminton'],['basketball','Basketball'],['table-tennis','Table Tennis'],['cricket','Box cricket'],['snooker','Snooker']];
const close=(actual,expected,label)=>assert(Math.abs(actual-expected)<0.04,`${label}: expected ${expected}, got ${actual}`);
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
(async()=>{
  const browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[], measurements=[];
  page.on('pageerror',error=>errors.push(error.message));
  const measure=async locator=>locator.evaluate(async el=>{
    const image=el.tagName==='IMG'?el:el.querySelector('img');await image.decode();
    const r=el.getBoundingClientRect(), p=el.parentElement.getBoundingClientRect();
    return{width:r.width,height:r.height,naturalWidth:image.naturalWidth,naturalHeight:image.naturalHeight,source:image.currentSrc||image.src,parentWidth:p.width,parentHeight:p.height,centerX:Math.abs(r.x+r.width/2-p.x-p.width/2),centerY:Math.abs(r.y+r.height/2-p.y-p.height/2),background:getComputedStyle(el.parentElement).backgroundColor};
  });
  try{
    await page.goto('http://localhost:8081',{timeout:120000});
    await page.getByTestId('home-sports').waitFor({timeout:120000});
    for(const [width,height]of[[390,844],[360,800]]){
      await page.setViewportSize({width,height});
      const unit=width/900;
      for(const[id]of sports.slice(0,5)){
        const data=await measure(page.getByTestId('home-sports').getByTestId('sport-icon-'+id));
        close(data.width,56*unit*1.2,`${id} width`);close(data.height,56*unit*1.2,`${id} height`);
        close(data.parentWidth,88*unit,`${id} circle unchanged`);
        assert(data.centerX<0.04&&data.centerY<0.04,`${id} stays centered`);
        assert(data.width<data.parentWidth&&data.height<data.parentHeight,`${id} fits the existing circle`);
        if(id==='futsal')assert.equal(data.background,'rgb(192, 240, 30)');
        if(id==='futsal'||id==='basketball'){
          assert.equal(data.naturalWidth,id==='futsal'?360:500);
          const response=await page.request.get(data.source);
          assert.equal(sha(await response.body()),sha(fs.readFileSync(`apps/mobile/assets/sports/${id}.png`)),`${id} served asset matches the new file`);
        }
        measurements.push({screen:'Home',viewport:width,id,width:data.width,baseline:56*unit});
      }
      const more=await measure(page.getByTestId('home-sports').getByTestId('playspot-icon-more'));
      close(more.width,56*unit*1.2,'More icon');
      const quick=await measure(page.getByTestId('quick-book').getByTestId('sport-icon-futsal'));
      close(quick.width,26*unit*1.2,'Quick Book icon');
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No page overflow');
      await page.getByTestId('home-sports').screenshot({path:`.dist/screenshots/sports-icons-updated-${width}.png`});
    }
    await page.getByRole('button',{name:'Find Badminton courts',exact:true}).click();
    await page.getByRole('button',{name:'Browse Badminton',exact:true}).waitFor();
    for(const[id,label]of sports){
      const button=page.getByRole('button',{name:'Browse '+label,exact:true});
      const icon=await measure(button.getByTestId('sport-icon-'+id));
      close(icon.width,21*1.2,`${id} category icon`);
      const filter=await measure(page.getByRole('button',{name:label,exact:true}).getByTestId('sport-icon-'+id));
      close(filter.width,17*1.2,`${id} filter icon`);
      await button.click();
      assert.equal(await button.getByTestId('sport-icon-'+id).evaluate(el=>getComputedStyle(el.parentElement).backgroundColor),'rgb(193, 242, 26)');
      measurements.push({screen:'Explore',id,width:icon.width,baseline:21,filterWidth:filter.width,filterBaseline:17});
    }
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:'.dist/screenshots/sport-categories-updated.png'});
    await page.goto('http://localhost:8081/login',{timeout:120000});
    await page.getByRole('button',{name:'Player',exact:true}).waitFor();
    const player=await measure(page.getByRole('button',{name:'Player',exact:true}).getByTestId('sport-icon-futsal'));
    close(player.width,16*1.2,'Legacy shared Icon also increases by 20%');
    assert.deepEqual(errors,[]);
    console.log('PASS: exact new futsal/basketball assets served; all six sport identities grow by 20% in Home, categories and filters; Quick Book, More and shared legacy sport icons scale correctly; circles and lime states preserved; 360/390px layouts have no overflow or browser errors.');
    console.log(JSON.stringify(measurements));
  }catch(error){await page.screenshot({path:'.dist/screenshots/sport-update-failure.png'});console.error(error);console.error('URL: '+page.url());throw error;}
  finally{await browser.close();}
})().catch(()=>{process.exitCode=1});

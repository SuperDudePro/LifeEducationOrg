import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const slug = '/posts/what-does-it-mean-to-pass';
const hosted = '/grade-tracker/AQR_Q2_Interactive_Grade_Tracker.html';
const workbook = '/grade-tracker/AQR_Q2_Grade_Tracker.xlsx';
const expected = {
  half: ['50%', 'F', '2,000'], c8: ['54%', 'F', '2,160'],
  two: ['58%', 'F', '2,320'], three: ['62%', 'D', '2,480'],
  pass: ['60%', 'D', '2,400'], a: ['96.25%', 'A', '3,850'],
  zero: ['0%', 'F', '0'], full: ['100%', 'A', '4,000'],
};
const imageSizes = [[1600,900],...Array.from({length:4},()=>[1200,900])];
async function waitForImages(locator, dimensions) {
  assert.equal(await locator.count(),dimensions.length);
  const actual = await locator.evaluateAll(async imgs => {
    for (const img of imgs) { img.loading = 'eager'; await img.decode(); }
    return imgs.map(img=>[img.naturalWidth,img.naturalHeight]);
  });
  assert.deepEqual(actual,dimensions);
}
export async function testGradeTrackerBrowser({ browser, origin, axeSource }) {
  const checks = [];
  const files = readFileSync(new URL('../public/grade-tracker/AQR_Q2_Grade_Tracker.xlsx',import.meta.url));
  for (const cfg of [
    {name:'desktop',viewport:{width:1365,height:900}},
    {name:'mobile',viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2},
  ]) {
    const {name,...options}=cfg;
    const page=await browser.newPage(options);
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    try {
      const response=await page.goto(origin+slug,{waitUntil:'networkidle',timeout:30000});
      assert.equal(response?.status(),200);
      assert.equal(await page.locator('h1').innerText(),'What Does It Mean to Pass?');
      const tracker=page.locator('.aqr-grade-tracker');
      await tracker.locator('[data-assignment="C8"]').waitFor();
      assert.equal(await tracker.locator('[data-assignment]').count(),18);
      assert.equal(await tracker.locator('[data-output="percent"]').innerText(),'50%');
      await waitForImages(page.locator('.post-hero-media img, .post-article .post-figure img'),imageSizes);
      for (const [key,[pct,grade,pts]] of Object.entries(expected)) {
        await tracker.locator('[data-preset="'+key+'"]').click();
        assert.equal(await tracker.locator('[data-output="percent"]').innerText(),pct,name+' '+key);
        assert.equal(await tracker.locator('[data-output="grade"]').innerText(),grade);
        assert.equal(await tracker.locator('[data-output="points"]').innerText(),pts+' / 4,000 points');
        assert.equal(await tracker.locator('[data-dropped="true"]').count(),3);
        assert.equal(await tracker.locator('[data-preset="'+key+'"]').getAttribute('aria-pressed'),'true');
      }
      await tracker.locator('[data-preset="half"]').click();
      const c8=tracker.locator('[data-assignment="C8"]');
      await c8.fill('320');
      assert.equal(await tracker.locator('[data-output="percent"]').innerText(),'54%');
      assert.equal(await c8.locator('..').locator('.gt-status').innerText(),'Counted');
      await c8.fill('321');
      assert.equal(await c8.getAttribute('aria-invalid'),'true');
      assert.equal(await tracker.locator('[data-output="grade"]').innerText(),'Incomplete');
      await c8.fill('100');
      assert.match(await tracker.locator('[data-output="notice"]').innerText(),/alternative-policy/);
      await tracker.locator('[data-preset="three"]').click();
      assert.equal(await tracker.locator('[data-output="percent"]').innerText(),'62%');
      assert.equal(await tracker.locator('a[href="https://appliedquantitativereasoning.com/grade-tracker"]').count(),1);
      assert.equal(await tracker.locator('a[href="https://youtu.be/amafhrOgCcQ"]').count(),1);
      const downloadPromise=page.waitForEvent('download');
      await tracker.locator('[data-download]').click();
      const download=await downloadPromise;
      assert.equal(download.suggestedFilename(),'AQR_Q3_Grade_Tracker.xlsx');
      assert.deepEqual(readFileSync(await download.path()),files);
      const sizes=await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth,tracker:document.querySelector('.aqr-grade-tracker').clientWidth,trackerScroll:document.querySelector('.aqr-grade-tracker').scrollWidth}));
      assert.ok(sizes.document<=sizes.viewport+2,JSON.stringify(sizes));
      assert.ok(sizes.trackerScroll<=sizes.tracker+2,JSON.stringify(sizes));
      await page.addScriptTag({content:axeSource});
      const axe=await page.evaluate(()=>window.axe.run('.aqr-grade-tracker',{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice']}}));
      assert.deepEqual(axe.violations.filter(v=>['serious','critical'].includes(v.impact)).map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})),[]);
      assert.deepEqual(errors,[]);
      console.log('Grade tracker '+name+': 8 presets, edits, invalid scores, Catcher drops, five article images, workbook byte match, links, no overflow or serious axe defects PASS');
      checks.push({viewport:name,scenarioCount:8,articleImages:5,download:'byte-identical',layout:sizes,axe:axe.violations.map(v=>v.id)});
    } finally {await page.close();}
  }
  const desktop=await browser.newPage({viewport:{width:1365,height:900}});
  try {
    assert.equal((await desktop.goto(origin+'/posts',{waitUntil:'networkidle'}))?.status(),200);
    const card=desktop.locator('a.post-card-media[href="'+slug+'"] img');
    await card.waitFor();
    await waitForImages(card,[[960,720]]);
    assert.equal((await desktop.goto(origin+hosted,{waitUntil:'networkidle'}))?.status(),200);
    const tracker=desktop.locator('.aqr-grade-tracker');
    await tracker.locator('[data-assignment="C8"]').waitFor();
    await tracker.locator('[data-preset="pass"]').click();
    assert.equal(await tracker.locator('[data-output="percent"]').innerText(),'60%');
    const file=await desktop.request.get(origin+workbook);
    assert.equal(file.status(),200);
    assert.deepEqual(await file.body(),files);
    console.log('Grade tracker archive card, standalone hosted calculator and spreadsheet HTTP bytes PASS');
    checks.push({archiveCard:'960x720',hostedStandalone:'60%',workbook:'byte-identical'});
  } finally {await desktop.close();}
  return checks;
}

// Optional integration check for a local archive, after import_store_ack.py.
const {chromium} = require('playwright');
const assert = require('assert/strict');
const base = process.env.REPORT_URL || 'http://127.0.0.1:8000/';
const report = require('../site/data/store-ack-latency.json');
const paired = !!report.provenance.simulator_revision;
const screens = process.env.SCREEN_DIR;

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [320, 390, 1360]) {
      const page = await browser.newPage({viewport:{width,height:960},isMobile:width<600,hasTouch:width<600});
      page.setDefaultTimeout(4000);
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      const capture = async name => {
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
        if (screens) await page.screenshot({path:screens + '/store-ack-' + name + width + '.png'});
      };
      await page.goto(base);
      await page.getByRole('searchbox').fill('Store Ack');
      const row = page.locator('.entry[href]:visible');
      assert.equal(await row.count(),1);
      const text = await row.innerText();
      assert.match(text, paired ? /98\/98/ : /0\/98/);
      assert.doesNotMatch(text, /#451|main/);
      await capture('index');
      await row.click();
      const section = page.locator('#store-ack-latency');
      await section.waitFor();
      assert.equal(await page.locator('.panel').count(),7);
      assert.match(await section.locator('h3').innerText(), /0 B/);
      assert.match(await page.locator('.options').innerText(), paired ? /#540/ : /Pending/);
      await page.waitForSelector('canvas[data-x-domain="0,6"]');
      await capture('formal');
      await page.getByRole('button',{name:'Next group'}).click();
      assert.match(await section.locator('h3').innerText(), /2 KiB/);
      await page.locator('.groups select').selectOption('-1');
      assert.equal(await page.locator('.panel').count(),14);
      await page.locator('.panel .expand-chart').first().click();
      await page.locator('dialog[open] header button').click();
      await page.locator('summary').click();
      assert.match(await page.locator('details').innerText(),/22fab130/);
      await capture('sources');
      await section.locator('a[href*="se-flip.json"]').click();
      await page.locator('#store-ack-se-flip').waitFor();
      assert.equal(await page.locator('.panel').count(),2);
      assert.match(await page.locator('.options').innerText(),/SE 0 \+ 1/);
      assert.match(await page.locator('.options').innerText(),/SE 2 \+ 3/);
      await page.waitForSelector('canvas[data-x-domain="1,64"]');
      assert.match(await page.locator('footer').innerText(), /Only at 2 KiB/);
      await capture('flip');
      await page.locator('.report-section a[href*="se.json"]').click();
      await page.locator('#store-ack-se').waitFor();
      assert.equal(await page.locator('.panel').count(),5);
      assert.match(await page.locator('.options').innerText(),/Batch 32/);
      await page.waitForSelector('canvas[data-x-domain="0,3"]');
      await capture('boundary');
      await page.locator('.report-section a[href*="att.json"]').click();
      await page.locator('#store-ack-att').waitFor();
      assert.equal(await page.locator('.panel').count(),7);
      assert.doesNotMatch(await page.locator('.options').innerText(), /#540|#451|main/);
      assert.match(await page.locator('.options').innerText(), /MI300X ATT/);
      await page.waitForSelector('canvas[data-x-domain="0,6"]');
      await capture('att');
      for (const url of await page.locator('a[href$=".csv"], a[href$=".png"]').evaluateAll(links => links.map(a => a.href))) {
        assert.equal((await page.request.get(url)).status(),200);
      }
      await page.getByText('Return to kernel spans').click();
      await page.locator('#store-ack-latency').waitFor();
      assert.deepEqual(errors,[]);
      console.log(width, paired ? 'paired' : 'unpaired', 'Store Ack charts, ATT and downloads OK');
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1});

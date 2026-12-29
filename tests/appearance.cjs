// Integration check for a local archive after both Tile sweeps are imported.
const assert = require('assert/strict');
const {chromium} = require('playwright');
const base = process.env.REPORT_URL || 'http://127.0.0.1:8000/';

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [320, 390, 1360]) {
      const page = await browser.newPage({
        viewport:{width,height:844}, isMobile:width<600, hasTouch:width<600, colorScheme:'dark',
      });
      page.setDefaultTimeout(6000);
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      const theme = () => page.locator('html').getAttribute('data-theme');
      await page.goto(base);
      await page.getByRole('searchbox').fill('Memory access');
      assert.equal(await theme(),'dark');
      assert.equal(await page.locator('.tile-row:visible').count(),2);
      assert.match(await page.locator('.tile-row').first().innerText(),/Row stride/);
      assert.equal(await page.locator('.wave-link:visible').count(),4);
      const overflow = await page.locator('.metrics .values:visible span').evaluateAll(
        cells => cells.filter(c => c.scrollWidth>c.clientWidth+1).map(c => c.innerText));
      assert.deepEqual(overflow,[]);
      await page.goto(base+'?report=data/tile-stride.json&group=8-dwords#tile-stride-4');
      await page.locator('.wave-toggle a').last().click();
      await page.waitForURL(/group=8-dwords#tile-stride-16$/);
      await page.locator('.panel canvas').first().waitFor();
      assert.equal(await page.locator('.panel').count(),10);
      assert.equal(await page.locator('.selector details[open]').count(),0);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth),width);
      assert((await page.locator('.panel canvas').first().evaluate(c => c.getBoundingClientRect().toJSON())).y < 600);
      await page.locator('.panel .expand-chart').nth(1).click();
      const dialog = page.locator('dialog[open]');
      assert.equal(((await dialog.locator('h2').innerText()).match(/16 waves/g)||[]).length,1);
      const palette = () => dialog.locator('.curve-key').evaluateAll(
        keys => keys.map(k => getComputedStyle(k).color));
      const dark = await palette();
      assert.equal(new Set(dark).size,4);
      await page.emulateMedia({colorScheme:'light'});
      await page.waitForSelector('html[data-theme=light]');
      assert.notDeepEqual(await palette(),dark);
      await dialog.getByRole('button',{name:'Close'}).click();
      await page.locator('.theme').selectOption('dark');
      await page.reload();
      await page.locator('.theme').waitFor();
      assert.equal(await theme(),'dark');
      if (width>=1320) {
        for (const benchmark of ['read','store']) {
          await page.goto(base+'?report=data/report.json#'+benchmark);
          await page.locator('.panel canvas').first().waitFor();
          const columns = await page.locator('.plot-grid').first().evaluate(
            grid => getComputedStyle(grid).gridTemplateColumns.split(' '));
          assert.equal(columns.length,5);
        }
      }
      assert.deepEqual(errors,[]);
      await page.close();
      console.log(width,'themes, summary, Tile links, expanded view and chart layout OK');
    }
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});

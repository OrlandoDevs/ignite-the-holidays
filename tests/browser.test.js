// Runs a built show in headless Chromium and checks the behavior that matters
// on the night: title slides wait, talks auto-advance, the counter is right,
// and nothing on the page fails to load.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { buildShow, resolveShowPath } from '../scripts/show.js';
import { makeRoot } from './helpers.js';

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  // reported as a skip below
}

const SECONDS = 0.8;
const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

let server, browser, page, base;
const problems = [];

function serve(root) {
  return http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(root, rel === '/' ? 'index.html' : rel);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
}

const indexNow = () => page.evaluate(() => Reveal.getIndices().h);
const counterText = () =>
  page.evaluate(() => {
    const el = document.getElementById('talk-counter');
    return el.hidden ? null : el.querySelector('.count').textContent;
  });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

before(async () => {
  if (!chromium) return;
  const root = makeRoot(
    { alpha: 3, beta: 2 },
    {
      year: 2026,
      lineup: [
        { deck: 'alpha', title: 'Alpha talk', speaker: 'Ada' },
        { deck: 'beta', title: 'Beta talk', speaker: 'Bo' },
      ],
    }
  );
  buildShow({ showPath: resolveShowPath('2026', root), root, seconds: SECONDS });
  server = serve(fs.realpathSync(root));
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
  browser = await chromium.launch();
  page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('response', (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));
  await page.goto(`${base}/`);
  await page.waitForFunction(() => window.Reveal?.isReady());
});

after(async () => {
  await browser?.close();
  server?.close();
});

const skip = !chromium && 'playwright is not installed';

test('the show runs end to end in a browser', { skip }, async (t) => {
  await t.test('the first title slide renders and waits for the presenter', async () => {
    assert.equal(await indexNow(), 0);
    assert.equal(await page.locator('section#alpha h1').textContent(), 'Alpha talk');
    assert.match(await page.locator('section#alpha').textContent(), /Ada/);
    assert.equal(await counterText(), null);
    await sleep(SECONDS * 1000 * 2.5);
    assert.equal(await indexNow(), 0, 'still on the title slide');
  });

  await t.test('pressing → starts the talk, and slides then advance on their own', async () => {
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => Reveal.getIndices().h === 1);
    assert.equal(await counterText(), '1 / 3');
    await page.waitForFunction(() => Reveal.getIndices().h === 2, null, { timeout: 3000 });
    assert.equal(await counterText(), '2 / 3');
    await page.waitForFunction(() => Reveal.getIndices().h === 3, null, { timeout: 3000 });
    assert.equal(await counterText(), '3 / 3');
  });

  await t.test(
    'after the last slide it moves to the next title slide and waits there',
    async () => {
      await page.waitForFunction(() => Reveal.getIndices().h === 4, null, { timeout: 3000 });
      assert.equal(await page.locator('section#beta h1').textContent(), 'Beta talk');
      await sleep(SECONDS * 1000 * 2.5);
      assert.equal(await indexNow(), 4, 'held on the next title');
    }
  );

  await t.test('A pauses and resumes the auto-advance', async () => {
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => Reveal.getIndices().h === 5);
    await page.keyboard.press('a');
    assert.match(await page.locator('#talk-counter').getAttribute('class'), /paused/);
    await sleep(SECONDS * 1000 * 2.5);
    assert.equal(await indexNow(), 5, 'paused');
    await page.keyboard.press('a');
    assert.doesNotMatch(await page.locator('#talk-counter').getAttribute('class'), /paused/);
    await page.waitForFunction(() => Reveal.getIndices().h === 6, null, { timeout: 3000 });
  });

  await t.test('other key presses and clicks during a talk do not stop the timer', async () => {
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(() => Reveal.getIndices().h === 5);
    await page.mouse.click(640, 360);
    await page.keyboard.press('Shift');
    await page.waitForFunction(() => Reveal.getIndices().h === 6, null, { timeout: 3000 });
  });

  await t.test('a talk can be opened directly by its name in the URL', async () => {
    await page.goto(`${base}/#/beta`);
    await page.waitForFunction(() => window.Reveal?.isReady());
    assert.equal(await indexNow(), 4);
  });

  await t.test('nothing failed to load and there were no errors', () => {
    assert.deepEqual(problems, []);
  });
});

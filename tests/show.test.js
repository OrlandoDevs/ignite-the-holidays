import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT,
  buildShow,
  formatStatus,
  loadShow,
  planShow,
  resolveShowPath,
} from '../scripts/show.js';
import { makeRoot, writeShow } from './helpers.js';

const sections = (html) => html.match(/<section [^>]*>/g) ?? [];

test('the real 2025 and 2026 shows build', () => {
  for (const year of ['2025', '2026']) {
    const showPath = resolveShowPath(year);
    const out = path.join(fs.mkdtempSync(path.join(ROOT, '.tmp-')), 'index.html');
    try {
      const { plan } = buildShow({ showPath, out });
      const html = fs.readFileSync(out, 'utf8');
      assert.ok(plan.length > 0);
      for (const talk of plan) {
        for (const image of talk.images) {
          assert.ok(fs.existsSync(path.join(ROOT, image)), `${image} exists`);
        }
      }
      assert.ok(!html.includes('<!-- SLIDES -->'), 'slides were inserted');
      assert.ok(!html.includes('{{'), 'no unfilled placeholders');
      assert.match(html, new RegExp(`<title>Ignite the Holidays ${year}</title>`));
    } finally {
      fs.rmSync(path.dirname(out), { recursive: true, force: true });
    }
  }
});

test('each talk gets a held title slide and timed image slides, in lineup order', () => {
  const root = makeRoot(
    { alpha: 20, beta: 3 },
    { year: 2026, lineup: [{ deck: 'alpha', title: 'Alpha', speaker: 'Ada' }, { deck: 'beta' }] }
  );
  buildShow({ showPath: resolveShowPath('2026', root), root });
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const tags = sections(html);

  assert.equal(tags.length, 1 + 20 + 1 + 3);
  assert.match(tags[0], /id="alpha"/);
  assert.match(tags[0], /data-hold data-autoslide="0"/);
  assert.match(tags[1], /resources\/images\/alpha\/1\.png/);
  assert.match(tags[1], /data-slide="1" data-total="20" data-autoslide="15000"/);
  // natural order: 2.png comes before 10.png
  assert.match(tags[2], /alpha\/2\.png/);
  assert.match(tags[21], /id="beta"/);
  assert.match(html, /# Alpha/);
  assert.match(html, /### _\[ Ada \]_/);
});

test('long titles get a smaller heading so the speaker still fits', () => {
  const long = 'An Instructional Designer, an AI Coding Agent and More Than 64,000 Games';
  const root = makeRoot(
    { a: 1, b: 1 },
    {
      year: 2026,
      lineup: [
        { deck: 'a', title: 'Short title' },
        { deck: 'b', title: long },
      ],
    }
  );
  buildShow({ showPath: resolveShowPath('2026', root), root });
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /^# Short title$/m);
  assert.match(html, new RegExp(`^## ${long}$`, 'm'));
});

test('titles and speakers are escaped', () => {
  const root = makeRoot(
    { x: 1 },
    {
      year: 2026,
      lineup: [{ deck: 'x', title: '<script>alert(1)</script> *bold*', speaker: 'A & B' }],
    }
  );
  buildShow({ showPath: resolveShowPath('2026', root), root });
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(!html.includes('<script>alert'));
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt; \\\*bold\\\*/);
  assert.match(html, /A &amp; B/);
});

test('a talk without slides gets a placeholder and a warning instead of breaking the show', () => {
  const root = makeRoot({}, { year: 2026, lineup: [{ deck: 'late', title: 'Late talk' }] });
  const plan = planShow(loadShow(resolveShowPath('2026', root)), { root });
  assert.match(plan[0].warnings[0], /no slides yet/);
  buildShow({ showPath: resolveShowPath('2026', root), root });
  assert.match(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /Slides coming soon/);
  assert.match(formatStatus(plan), /late .*! {2}no slides yet/);
});

test('warns when a talk does not have 20 slides', () => {
  const root = makeRoot({ short: 12 }, { year: 2026, lineup: [{ deck: 'short' }] });
  const [talk] = planShow(loadShow(resolveShowPath('2026', root)), { root });
  assert.deepEqual(talk.warnings, ['12 slides, expected 20']);
});

test('karaoke picks 20 shuffled images from a bigger folder', () => {
  const root = makeRoot(
    { improv: 40 },
    { year: 2026, lineup: [{ deck: 'improv', kind: 'karaoke' }] }
  );
  const show = loadShow(resolveShowPath('2026', root));
  const orders = new Set();
  for (let i = 0; i < 5; i++) {
    const [karaoke] = planShow(show, { root });
    assert.equal(karaoke.images.length, 20);
    assert.equal(new Set(karaoke.images).size, 20);
    orders.add(karaoke.images.join());
  }
  assert.ok(orders.size > 1, 'order changes between builds');
});

test('info decks can be just a title slide, filled from a markdown file', () => {
  const root = makeRoot(
    {},
    {
      year: 2031,
      sponsors: [{ name: 'Acme' }, { name: 'Logo Co', logo: 'resources/images/helmet.png' }],
      lineup: [{ deck: 'welcome-2031', kind: 'info', intro: 'welcome' }],
    }
  );
  fs.writeFileSync(
    path.join(root, 'slides', 'welcome.md'),
    '# {{year}}\n\nSponsored By {{sponsors}}\n'
  );
  const { plan } = buildShow({ showPath: resolveShowPath('2026', root), root });
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.deepEqual(plan[0].warnings, []);
  assert.equal(sections(html).length, 1);
  assert.match(html, /# 2031/);
  assert.match(html, /<span>Acme<\/span><img src="resources\/images\/helmet\.png" alt="Logo Co">/);
});

test('--only builds one deck, and previews decks not in the lineup yet', () => {
  const root = makeRoot({ a: 20, b: 20 }, { year: 2026, lineup: [{ deck: 'a' }] });
  const showPath = resolveShowPath('2026', root);
  assert.deepEqual(
    buildShow({ showPath, root, only: 'b' }).plan.map((t) => t.id),
    ['b']
  );
});

test('--seconds overrides the time per slide', () => {
  const root = makeRoot({ a: 1 }, { year: 2026, lineup: [{ deck: 'a' }] });
  buildShow({ showPath: resolveShowPath('2026', root), root, seconds: 2.5 });
  assert.match(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /data-autoslide="2500"/);
});

test('the same deck twice gets unique ids', () => {
  const root = makeRoot(
    { brk: 1 },
    {
      year: 2026,
      lineup: [
        { deck: 'brk', kind: 'info' },
        { deck: 'brk', kind: 'info' },
      ],
    }
  );
  const plan = planShow(loadShow(resolveShowPath('2026', root)), { root });
  assert.deepEqual(
    plan.map((t) => t.id),
    ['brk', 'brk-2']
  );
});

test('bad show files fail with a clear message', () => {
  const root = makeRoot();
  writeShow(root, { lineup: [{ deck: 'Has Spaces' }] });
  assert.throws(() => loadShow(resolveShowPath('2026', root)), /lowercase letters/);
  writeShow(root, { lineup: [{ deck: 'ok', kind: 'keynote' }] });
  assert.throws(() => loadShow(resolveShowPath('2026', root)), /unknown kind/);
  assert.throws(() => resolveShowPath('1999', root), /not found/);
});

test('picks the newest show by default', () => {
  const root = makeRoot();
  writeShow(root, { lineup: [] }, '2025.json');
  writeShow(root, { lineup: [] }, '2026.json');
  assert.equal(path.basename(resolveShowPath(undefined, root)), '2026.json');
});

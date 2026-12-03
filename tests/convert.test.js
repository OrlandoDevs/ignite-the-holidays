import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { convertDeck, findSoffice, pngSize } from '../scripts/convert.js';
import { loadShow, resolveShowPath } from '../scripts/show.js';
import { makePdf, makePng, makeRoot } from './helpers.js';

const FIXTURES = path.join(import.meta.dirname, 'fixtures');

function tmpFile(name, contents) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ignite-src-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, contents);
  return file;
}

const listDeck = (root, deck) =>
  fs.readdirSync(path.join(root, 'resources', 'images', deck)).sort();

test('converts a PDF into 20 numbered 1920px PNGs and adds the talk before karaoke', () => {
  const root = makeRoot(
    {},
    {
      year: 2026,
      lineup: [
        { deck: 'welcome', kind: 'info' },
        { deck: 'improv', kind: 'karaoke' },
      ],
    }
  );
  const showPath = resolveShowPath('2026', root);
  const result = convertDeck({
    deck: 'rust',
    source: tmpFile('My Talk (final).pdf', makePdf(20)),
    title: 'Learning Rust',
    speaker: 'Anders',
    showPath,
    root,
  });

  assert.equal(result.count, 20);
  assert.deepEqual(result.warnings, []);
  const files = listDeck(root, 'rust');
  assert.equal(files.length, 20);
  assert.equal(files[0], '01.png');
  assert.equal(files[19], '20.png');
  assert.deepEqual(pngSize(path.join(root, 'resources/images/rust/01.png')), {
    width: 1920,
    height: 1080,
  });
  assert.deepEqual(
    loadShow(showPath).lineup.map((e) => e.deck),
    ['welcome', 'rust', 'improv']
  );
  assert.equal(loadShow(showPath).lineup[1].speaker, 'Anders');
});

test('re-converting replaces the old slides and updates the title without duplicating the talk', () => {
  const root = makeRoot({}, { year: 2026, lineup: [] });
  const showPath = resolveShowPath('2026', root);
  convertDeck({ deck: 'nes', source: tmpFile('a.pdf', makePdf(22)), showPath, root });
  const again = convertDeck({
    deck: 'nes',
    source: tmpFile('b.pdf', makePdf(20)),
    title: 'Fixed title',
    showPath,
    root,
  });
  assert.equal(again.replaced, 22);
  assert.equal(listDeck(root, 'nes').length, 20);
  const { lineup } = loadShow(showPath);
  assert.equal(lineup.length, 1);
  assert.equal(lineup[0].title, 'Fixed title');
});

test('copies a folder of images in natural order, whatever the file names', () => {
  const root = makeRoot({}, { year: 2026, lineup: [] });
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'ignite-imgs-'));
  for (const n of [1, 2, 10]) {
    fs.writeFileSync(path.join(src, `Slide ${n}.PNG`), makePng(16, 9, [n * 20, 0, 0]));
  }
  fs.writeFileSync(path.join(src, 'notes.txt'), 'ignored');
  const result = convertDeck({
    deck: 'pics',
    source: src,
    showPath: resolveShowPath('2026', root),
    root,
  });

  assert.deepEqual(listDeck(root, 'pics'), ['01.png', '02.png', '03.png']);
  // "Slide 10" must land last, not second
  const last = fs.readFileSync(path.join(root, 'resources/images/pics/03.png'));
  assert.deepEqual(last, fs.readFileSync(path.join(src, 'Slide 10.PNG')));
  assert.deepEqual(result.warnings, ['3 slides; Ignite talks have 20']);
});

test('warns when slides are not 16:9', () => {
  const root = makeRoot({}, { year: 2026, lineup: [] });
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'ignite-imgs-'));
  for (let n = 1; n <= 20; n++) fs.writeFileSync(path.join(src, `${n}.png`), makePng(40, 30));
  const result = convertDeck({ deck: 'square', source: src, root });
  assert.deepEqual(result.warnings, [
    "slides are 40x30, not 16:9, so they'll show with black bars",
  ]);
});

test('rejects bad deck names and unknown files with helpful errors', () => {
  const root = makeRoot();
  const pdf = tmpFile('x.pdf', makePdf(1));
  assert.throws(() => convertDeck({ deck: 'My Talk', source: pdf, root }), /lowercase letters/);
  assert.throws(() => convertDeck({ deck: 'ok', source: '/nope.pdf', root }), /Can't find/);
  assert.throws(
    () => convertDeck({ deck: 'ok', source: tmpFile('x.docx', 'hi'), root }),
    /Use a PDF, a PowerPoint\/Keynote file, or a folder of images/
  );
});

test('explains how to get LibreOffice when a PowerPoint file arrives without it', () => {
  const root = makeRoot();
  const saved = { PATH: process.env.PATH, SOFFICE: process.env.SOFFICE };
  process.env.PATH = '';
  delete process.env.SOFFICE;
  try {
    if (findSoffice()) return; // LibreOffice installed in a standard location
    assert.throws(
      () => convertDeck({ deck: 'pp', source: path.join(FIXTURES, 'sample.pptx'), root }),
      /needs LibreOffice[\s\S]*ask the speaker for a PDF/
    );
  } finally {
    Object.assign(process.env, saved);
    if (saved.SOFFICE === undefined) delete process.env.SOFFICE;
  }
});

test(
  'converts a PowerPoint file through LibreOffice',
  { skip: !findSoffice() && 'LibreOffice not installed' },
  () => {
    const root = makeRoot();
    const result = convertDeck({ deck: 'pp', source: path.join(FIXTURES, 'sample.pptx'), root });
    assert.equal(result.count, 3);
    assert.deepEqual(listDeck(root, 'pp'), ['01.png', '02.png', '03.png']);
    const { width, height } = pngSize(path.join(root, 'resources/images/pp/01.png'));
    assert.equal(width, 1920);
    assert.ok(Math.abs(width / height - 16 / 9) < 0.01);
  }
);

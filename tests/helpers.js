import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { ROOT } from '../scripts/show.js';

/** A solid-color PNG of the given size. */
export function makePng(width, height, [r, g, b] = [200, 60, 40]) {
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++) row.set([r, g, b], 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** A minimal PDF with `pages` 16:9 pages, each showing its page number. */
export function makePdf(pages) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  const kids = [];
  for (let i = 1; i <= pages; i++) {
    const stream = `BT /F1 200 Tf 300 200 Td (${i}) Tj ET`;
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const contentRef = objects.length;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1600 900] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentRef} 0 R >>`
    );
    kids.push(`${objects.length} 0 R`);
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages} >>`;
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

/**
 * A throwaway project folder with the real template and reveal.js, plus decks
 * of generated images: { deckName: slideCount }.
 */
export function makeRoot(decks = {}, show = null) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ignite-test-'));
  fs.cpSync(path.join(ROOT, 'templates'), path.join(root, 'templates'), { recursive: true });
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(root, 'node_modules'), 'dir');
  for (const dir of ['shows', 'slides', 'resources/images']) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
  }
  for (const bg of [
    'ith-background.png',
    'ith-black-background.png',
    'ith-winter-background.png',
    'helmet.png',
  ]) {
    fs.copyFileSync(
      path.join(ROOT, 'resources', 'images', bg),
      path.join(root, 'resources', 'images', bg)
    );
  }
  for (const [deck, count] of Object.entries(decks)) {
    const dir = path.join(root, 'resources', 'images', deck);
    fs.mkdirSync(dir);
    for (let i = 1; i <= count; i++) {
      fs.writeFileSync(path.join(dir, `${i}.png`), makePng(32, 18, [i * 10, 80, 160]));
    }
  }
  if (show) writeShow(root, show);
  return root;
}

export function writeShow(root, show, name = '2026.json') {
  const file = path.join(root, 'shows', name);
  fs.writeFileSync(file, JSON.stringify(show, null, 2));
  return file;
}

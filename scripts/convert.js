// npm run convert -- <deck> <slides.pdf | slides.pptx | folder-of-images>
//                    [--title "Talk title"] [--speaker "Name"] [--show 2026]
//
// Turns a speaker's slides into numbered images in resources/images/<deck>/
// and adds the talk to the show's lineup (or updates its title and speaker).
//   PDF                 needs pdftoppm (poppler)
//   PowerPoint/Keynote  needs LibreOffice to make a PDF first
//   Folder of images    copied and renumbered in natural order
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import {
  DECK_NAME,
  IMAGE_EXTENSIONS,
  ROOT,
  deckImages,
  loadShow,
  resolveShowPath,
} from './show.js';

const OFFICE_EXTENSIONS = ['.pptx', '.ppt', '.pps', '.ppsx', '.odp', '.key'];
const SLIDE_WIDTH = 1920;
const PLACEHOLDER = { title: 'Talk title', speaker: 'Speaker name' };

const naturalSort = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

function findOnPath(names) {
  const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', ''] : [''];
  for (const dir of dirs) {
    for (const name of names) {
      for (const ext of exts) {
        const candidate = path.join(dir, name + ext);
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  return null;
}

export function findSoffice() {
  if (process.env.SOFFICE) return process.env.SOFFICE;
  const known = [
    '/Applications/LibreOffice.app/Contents/MacOS/soffice',
    'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
  ];
  return findOnPath(['soffice', 'libreoffice']) ?? known.find((p) => fs.existsSync(p)) ?? null;
}

function run(cmd, args, what) {
  try {
    execFileSync(cmd, args, { stdio: 'pipe', timeout: 180_000 });
  } catch (error) {
    const detail = error.stderr?.toString().trim() || error.message;
    throw new Error(`${what} failed: ${detail}`, { cause: error });
  }
}

function pdfToImages(pdf, outDir) {
  const pdftoppm = process.env.PDFTOPPM ?? findOnPath(['pdftoppm']);
  if (!pdftoppm) {
    throw new Error(
      'Converting a PDF needs pdftoppm (part of poppler).\n' +
        '  Linux:   sudo apt install poppler-utils\n' +
        '  macOS:   brew install poppler\n' +
        '  Windows: choco install poppler'
    );
  }
  const prefix = path.join(outDir, 'page');
  run(
    pdftoppm,
    ['-png', '-scale-to-x', String(SLIDE_WIDTH), '-scale-to-y', '-1', pdf, prefix],
    'Converting the PDF'
  );
  return fs
    .readdirSync(outDir)
    .filter((f) => f.startsWith('page') && f.endsWith('.png'))
    .sort(naturalSort)
    .map((f) => path.join(outDir, f));
}

function officeToPdf(file, outDir) {
  const soffice = findSoffice();
  if (!soffice) {
    throw new Error(
      `Converting ${path.extname(file)} files needs LibreOffice, which isn't installed.\n` +
        '  Easiest: ask the speaker for a PDF (File > Export > PDF), or export it yourself.\n' +
        '  Or install LibreOffice:\n' +
        '    Linux:   sudo apt install libreoffice-impress\n' +
        '    macOS:   brew install --cask libreoffice\n' +
        '    Windows: winget install TheDocumentFoundation.LibreOffice'
    );
  }
  // A private profile, so this works even while LibreOffice is open elsewhere.
  const profile = path.join(outDir, 'lo-profile');
  run(
    soffice,
    [
      `-env:UserInstallation=file://${profile.split(path.sep).join('/')}`,
      '--headless',
      '--convert-to',
      'pdf',
      '--outdir',
      outDir,
      file,
    ],
    'LibreOffice'
  );
  const pdf = path.join(outDir, `${path.basename(file, path.extname(file))}.pdf`);
  if (!fs.existsSync(pdf)) throw new Error(`LibreOffice did not produce a PDF for ${file}`);
  return pdf;
}

function folderImages(dir) {
  const files = fs
    .readdirSync(dir)
    .filter((f) => IMAGE_EXTENSIONS.includes(path.extname(f).toLowerCase()))
    .sort(naturalSort)
    .map((f) => path.join(dir, f));
  if (files.length === 0) throw new Error(`No images (${IMAGE_EXTENSIONS.join(' ')}) in ${dir}`);
  return files;
}

/** Width and height of a PNG, read from its header; null for other formats. */
export function pngSize(file) {
  const header = Buffer.alloc(24);
  const fd = fs.openSync(file, 'r');
  try {
    fs.readSync(fd, header, 0, 24, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (header.toString('latin1', 1, 4) !== 'PNG') return null;
  return { width: header.readUInt32BE(16), height: header.readUInt32BE(20) };
}

function addToShow(showPath, deck, { title, speaker }) {
  const show = loadShow(showPath);
  const existing = show.lineup.find((e) => e.deck === deck);
  if (existing) {
    if (title) existing.title = title;
    if (speaker) existing.speaker = speaker;
    if (!title && !speaker) return 'already in the lineup';
  } else {
    const entry = {
      deck,
      title: title ?? PLACEHOLDER.title,
      speaker: speaker ?? PLACEHOLDER.speaker,
    };
    // New talks go before Ignite Karaoke, which closes the night.
    const karaoke = show.lineup.findIndex((e) => e.kind === 'karaoke');
    show.lineup.splice(karaoke === -1 ? show.lineup.length : karaoke, 0, entry);
  }
  fs.writeFileSync(showPath, `${JSON.stringify(show, null, 2)}\n`);
  return existing ? 'updated its title and speaker in the lineup' : 'added to the lineup';
}

/**
 * Converts `source` into resources/images/<deck>/01.png, 02.png, … replacing
 * any slides already there. Returns a summary for the caller to print.
 */
export function convertDeck({ deck, source, title, speaker, showPath, root = ROOT }) {
  if (!DECK_NAME.test(deck ?? '')) {
    throw new Error(
      `Deck name "${deck}" should use lowercase letters, numbers and dashes, e.g. rust`
    );
  }
  if (!source || !fs.existsSync(source)) throw new Error(`Can't find "${source}"`);

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ignite-convert-'));
  try {
    const ext = path.extname(source).toLowerCase();
    let images;
    if (fs.statSync(source).isDirectory()) images = folderImages(source);
    else if (ext === '.pdf') images = pdfToImages(source, work);
    else if (OFFICE_EXTENSIONS.includes(ext)) images = pdfToImages(officeToPdf(source, work), work);
    else {
      throw new Error(
        `Don't know how to convert ${ext || 'that file'}. Use a PDF, a PowerPoint/Keynote file, or a folder of images.`
      );
    }
    if (images.length === 0) throw new Error(`No slides came out of ${source}`);

    const target = path.join(root, 'resources', 'images', deck);
    const replaced = deckImages(deck, root).length;
    fs.mkdirSync(target, { recursive: true });
    for (const old of fs.readdirSync(target)) {
      if (IMAGE_EXTENSIONS.includes(path.extname(old).toLowerCase()) || old === 'deleteme') {
        fs.rmSync(path.join(target, old));
      }
    }
    const width = Math.max(2, String(images.length).length);
    images.forEach((img, i) => {
      const name = `${String(i + 1).padStart(width, '0')}${path.extname(img).toLowerCase()}`;
      fs.copyFileSync(img, path.join(target, name));
    });

    const warnings = [];
    if (images.length !== 20) warnings.push(`${images.length} slides; Ignite talks have 20`);
    const size = pngSize(path.join(target, fs.readdirSync(target).sort(naturalSort)[0]));
    if (size && Math.abs(size.width / size.height - 16 / 9) > 0.05) {
      warnings.push(
        `slides are ${size.width}x${size.height}, not 16:9, so they'll show with black bars`
      );
    }

    const lineup = showPath ? addToShow(showPath, deck, { title, speaker }) : null;
    return { deck, count: images.length, replaced, target, warnings, lineup };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

if (path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  try {
    const { values, positionals } = parseArgs({
      args: process.argv.slice(2),
      allowPositionals: true,
      options: {
        title: { type: 'string' },
        speaker: { type: 'string' },
        show: { type: 'string' },
      },
    });
    if (positionals.length !== 2) {
      throw new Error(
        'Usage: npm run convert -- <deck> <slides.pdf|.pptx|folder> [--title "…"] [--speaker "…"]'
      );
    }
    const [deck, source] = positionals;
    const showPath = resolveShowPath(values.show);
    const result = convertDeck({ deck, source, showPath, ...values });

    const replaced = result.replaced ? ` (replaced ${result.replaced} old ones)` : '';
    const target = path.relative(process.cwd(), result.target);
    console.log(`Converted ${result.count} slides into ${target}/${replaced}`);
    for (const warning of result.warnings) console.log(`  ! ${warning}`);
    console.log(`"${deck}" ${result.lineup} of ${path.relative(process.cwd(), showPath)}`);
    const entry = loadShow(showPath).lineup.find((e) => e.deck === deck);
    if (entry?.title === PLACEHOLDER.title || entry?.speaker === PLACEHOLDER.speaker) {
      console.log('  Set its title and speaker with --title and --speaker, or edit the show file.');
    }
    console.log(`Preview it: npm start -- --only ${deck}`);
  } catch (error) {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  }
}

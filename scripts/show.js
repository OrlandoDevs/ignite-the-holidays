// Builds one reveal.js page that runs a whole Ignite night from a show file
// (shows/<year>.json): every talk in order, each starting on a title slide
// that waits for the presenter before its slides auto-advance.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'];
export const DECK_NAME = /^[a-z0-9][a-z0-9-]*$/;

const KINDS = {
  // A speaker's talk: exactly 20 slides expected.
  talk: { expect: 20, shuffle: false, limit: null },
  // Welcome, break or sponsor decks: any number of slides (or none).
  info: { expect: null, shuffle: false, limit: null },
  // Ignite Karaoke: 20 random images from the folder, reshuffled on every build.
  karaoke: { expect: 20, shuffle: true, limit: 20 },
};

// Title-slide backgrounds. `color` shows while the image loads.
const THEMES = {
  dark: { background: 'resources/images/ith-black-background.png', color: '#000' },
  light: { background: 'resources/images/ith-background.png', color: '#fff' },
  // Plain Orlando Devs navy with the logo from the website.
  odevs: { background: 'resources/images/ith-odevs-background.svg', color: '#0a2c47' },
};

const naturalSort = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

const escapeHtml = (text) =>
  String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// Escapes text placed into the markdown of a generated title slide.
const escapeMarkdown = (text) => escapeHtml(text).replace(/([\\`*_[\]#|])/g, '\\$1');

const urlPath = (relPath) => relPath.split(path.sep).map(encodeURIComponent).join('/');

/** Lists the shows in shows/ and returns the path of the newest one. */
export function latestShow(root = ROOT) {
  const dir = path.join(root, 'shows');
  const files = fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.json'))
        .sort(naturalSort)
    : [];
  if (files.length === 0) throw new Error(`No show files found in ${dir}`);
  return path.join(dir, files[files.length - 1]);
}

/** Accepts a year ("2026"), a file name or a path, and returns the show file path. */
export function resolveShowPath(arg, root = ROOT) {
  if (!arg) return latestShow(root);
  const candidates = [arg, path.join(root, arg), path.join(root, 'shows', arg)];
  candidates.push(...candidates.map((c) => `${c}.json`));
  const found = candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile());
  if (!found) throw new Error(`Show "${arg}" not found. Try a year like 2026 or a path.`);
  return path.resolve(found);
}

export function loadShow(showPath) {
  let show;
  try {
    show = JSON.parse(fs.readFileSync(showPath, 'utf8'));
  } catch (error) {
    throw new Error(`Could not read ${showPath}: ${error.message}`, { cause: error });
  }
  if (!Array.isArray(show.lineup)) throw new Error(`${showPath} needs a "lineup" array`);
  show.lineup.forEach((entry, i) => {
    if (!entry || typeof entry.deck !== 'string' || !DECK_NAME.test(entry.deck)) {
      throw new Error(
        `Lineup entry ${i + 1} in ${showPath} needs a "deck" name (lowercase letters, numbers, dashes)`
      );
    }
    if (entry.kind && !KINDS[entry.kind]) {
      throw new Error(`Lineup entry "${entry.deck}" has unknown kind "${entry.kind}"`);
    }
  });
  return show;
}

/** The image files for a deck, in natural order (2.png before 10.png). */
export function deckImages(deck, root = ROOT) {
  const dir = path.join(root, 'resources', 'images', deck);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => IMAGE_EXTENSIONS.includes(path.extname(f).toLowerCase()))
    .sort(naturalSort)
    .map((f) => path.join('resources', 'images', deck, f));
}

function shuffle(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function sponsorsHtml(sponsors = []) {
  if (sponsors.length === 0) return '';
  const items = sponsors.map((s) =>
    s.logo
      ? `<img src="${urlPath(s.logo)}" alt="${escapeHtml(s.name ?? '')}">`
      : `<span>${escapeHtml(s.name)}</span>`
  );
  return `<span class="sponsors">${items.join('')}</span>`;
}

function fillPlaceholders(markdown, show) {
  return markdown
    .replaceAll('{{year}}', escapeHtml(show.year ?? ''))
    .replaceAll('{{sponsors}}', sponsorsHtml(show.sponsors));
}

const LONG_TITLE = 40;

function generatedTitle(entry, show) {
  const lines = ['#### Orlando Devs Proudly Presents', ''];
  lines.push(`## *Ignite the Holidays - ${escapeMarkdown(show.year ?? '')}*`, '', '<br><br>', '');
  const title = entry.title ?? entry.deck;
  // A long title at full size pushes the speaker's name off the slide.
  const heading = title.length > LONG_TITLE || entry.smallTitle ? '##' : '#';
  lines.push(`${heading} ${escapeMarkdown(title)}`, '');
  if (entry.subtitle) lines.push(`## ${escapeMarkdown(entry.subtitle)}`, '');
  if (entry.speaker) lines.push('<br><br>', '', `### _[ ${escapeMarkdown(entry.speaker)} ]_`);
  return lines.join('\n');
}

/** The title slide's markdown, and where it came from (for the status report). */
function titleMarkdown(entry, show, root) {
  if (entry.title) return { markdown: generatedTitle(entry, show), source: 'show file' };
  const mdName = typeof entry.intro === 'string' ? entry.intro : entry.deck;
  const mdPath = path.join(root, 'slides', `${mdName}.md`);
  if (fs.existsSync(mdPath)) {
    const markdown = fillPlaceholders(fs.readFileSync(mdPath, 'utf8'), show);
    const heading = markdown
      .match(/^# (.+)$/m)?.[1]
      .replace(/[*_]|&nbsp;/g, '')
      .trim();
    return { markdown, source: `slides/${mdName}.md`, label: heading };
  }
  return { markdown: generatedTitle(entry, show), source: 'generated' };
}

/**
 * Works out everything about each lineup entry: its slides, title, timing and
 * any problems. Used by both the page builder and the status report.
 */
export function planShow(show, { root = ROOT, only = null, seconds = null } = {}) {
  const lineup = only ? show.lineup.filter((e) => e.deck === only) : show.lineup;
  if (only && lineup.length === 0) {
    // Preview a deck that is not in the show yet.
    lineup.push({ deck: only });
  }
  const theme = THEMES[show.theme] ?? THEMES.dark;
  const usedIds = new Map();
  // Shuffled images left in each folder, shared by every entry that draws from
  // a pool, so karaoke rounds never repeat a slide.
  const remaining = new Map();
  const draw = (folder, count) => {
    if (!remaining.has(folder)) remaining.set(folder, shuffle(deckImages(folder, root)));
    return remaining.get(folder).splice(0, count);
  };

  return lineup.map((entry) => {
    const kind = entry.kind ?? 'talk';
    const rules = KINDS[kind];
    const pool = entry.pool ? Object.entries(entry.pool) : null;
    const all = pool
      ? pool.flatMap(([folder]) => deckImages(folder, root))
      : deckImages(entry.deck, root);
    const doShuffle = entry.shuffle ?? rules.shuffle;
    const limit = pool
      ? pool.reduce((n, [, count]) => n + count, 0)
      : (entry.slides ?? rules.limit);
    let images;
    if (pool) {
      images = shuffle(pool.flatMap(([folder, count]) => draw(folder, count)));
    } else {
      images = doShuffle ? shuffle(all) : all;
      if (limit) images = images.slice(0, limit);
    }

    const count = usedIds.get(entry.deck) ?? 0;
    usedIds.set(entry.deck, count + 1);
    const id = count === 0 ? entry.deck : `${entry.deck}-${count + 1}`;

    const warnings = [];
    if (all.length === 0 && kind !== 'info') {
      warnings.push(`no slides yet (add them with: npm run convert -- ${entry.deck} <file>)`);
    } else if (pool && images.length < limit) {
      warnings.push(`${images.length} slides, wanted ${limit} (the pool ran out)`);
    } else if (!pool && rules.expect && images.length !== rules.expect && !entry.slides) {
      warnings.push(`${images.length} slides, expected ${rules.expect}`);
    }

    return {
      ...entry,
      id,
      kind,
      images,
      available: all.length,
      titleSlide: entry.intro === false ? null : titleMarkdown(entry, show, root),
      hold: entry.hold ?? true,
      seconds: seconds ?? entry.seconds ?? show.secondsPerSlide ?? 15,
      themeName: entry.theme ?? show.theme ?? 'dark',
      background: (THEMES[entry.theme] ?? theme).background,
      backgroundColor: (THEMES[entry.theme] ?? theme).color,
      warnings,
    };
  });
}

function titleSection(talk) {
  const attrs = [
    `id="${talk.id}"`,
    `class="title-slide theme-${escapeHtml(talk.themeName)}"`,
    'data-markdown',
    `data-background-image="${urlPath(talk.background)}"`,
    `data-background-color="${talk.backgroundColor}"`,
    `data-talk="${talk.id}"`,
    // A title slide waits for the presenter; otherwise it moves on after 5s.
    talk.hold ? 'data-hold data-autoslide="0"' : 'data-autoslide="5000"',
  ];
  const markdown = talk.titleSlide.markdown.replace(/<\/textarea/gi, '&lt;/textarea');
  return `<section ${attrs.join(' ')}><textarea data-template>\n${markdown}\n</textarea></section>`;
}

function imageSection(talk, image, index, total) {
  const attrs = [
    // Without a title slide, the first image carries the id so #/<deck> links work.
    ...(index === 0 && !talk.titleSlide ? [`id="${talk.id}"`] : []),
    `data-background-image="${urlPath(image)}"`,
    'data-background-size="contain"',
    'data-background-color="#000"',
    `data-talk="${talk.id}"`,
    `data-slide="${index + 1}"`,
    `data-total="${total}"`,
    `data-autoslide="${Math.round(talk.seconds * 1000)}"`,
  ];
  return `<section ${attrs.join(' ')}></section>`;
}

function missingSection(talk) {
  return (
    `<section data-talk="${talk.id}" data-hold data-autoslide="0" data-background-color="#000">` +
    `<h2>Slides coming soon</h2><p>No slides for <code>${escapeHtml(talk.deck)}</code> yet.</p></section>`
  );
}

export function renderSections(plan) {
  const sections = [];
  for (const talk of plan) {
    if (talk.titleSlide) sections.push(titleSection(talk));
    if (talk.images.length > 0) {
      talk.images.forEach((image, i) =>
        sections.push(imageSection(talk, image, i, talk.images.length))
      );
    } else if (talk.kind !== 'info' || !talk.titleSlide) {
      sections.push(missingSection(talk));
    }
  }
  return sections.join('\n');
}

export function renderPage(show, plan, { root = ROOT } = {}) {
  const template = fs.readFileSync(path.join(root, 'templates', 'index.html'), 'utf8');
  const config = { showCounter: show.showCounter ?? true };
  const pageTitle = escapeHtml(`Ignite the Holidays ${show.year ?? ''}`.trim());
  return template
    .replace('<!-- TITLE -->', pageTitle)
    .replace('<!-- SLIDES -->', renderSections(plan))
    .replace('/* CONFIG */ {}', JSON.stringify(config));
}

/** Builds index.html and returns the plan so callers can report on it. */
export function buildShow({ showPath, root = ROOT, only = null, seconds = null, out } = {}) {
  const show = loadShow(showPath);
  const plan = planShow(show, { root, only, seconds });
  const html = renderPage(show, plan, { root });
  fs.writeFileSync(out ?? path.join(root, 'index.html'), html, 'utf8');
  return { show, plan };
}

/** A plain-text table of the lineup, for the terminal. */
export function formatStatus(plan) {
  const rows = plan.map((t, i) => {
    const status = t.warnings.length ? `!  ${t.warnings.join('; ')}` : 'ok';
    const slides =
      t.kind === 'karaoke' ? `${t.images.length} of ${t.available}` : `${t.images.length}`;
    return [String(i + 1), t.id, t.kind, describe(t), slides, status];
  });
  const header = ['#', 'Deck', 'Kind', 'Title', 'Slides', 'Status'];
  const widths = header.map((h, c) => Math.max(h.length, ...rows.map((r) => r[c].length)));
  const line = (r) =>
    r
      .map((cell, c) => (c === r.length - 1 ? cell : cell.padEnd(widths[c])))
      .join('  ')
      .trimEnd();
  return [line(header), line(widths.map((w) => '-'.repeat(w))), ...rows.map(line)].join('\n');
}

function describe(talk) {
  if (talk.title) return truncate(talk.speaker ? `${talk.title}, ${talk.speaker}` : talk.title, 48);
  if (!talk.titleSlide) return '(no title slide)';
  return truncate(talk.titleSlide.label ?? talk.titleSlide.source, 48);
}

const truncate = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

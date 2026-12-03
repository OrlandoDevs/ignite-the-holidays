// npm run build [-- 2026] [--only rust] [--seconds 3] [--check] [--dist]
//
// Builds index.html for a show and prints the lineup with any problems.
//   --check    only print the lineup report; don't write anything
//   --only     build a single deck (a preview while converting slides)
//   --seconds  override the time per slide, e.g. for a quick rehearsal
//   --dist     also copy a self-contained site into dist/
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { ROOT, buildShow, formatStatus, loadShow, planShow, resolveShowPath } from './show.js';

export function parseShowArgs(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      only: { type: 'string' },
      seconds: { type: 'string' },
      check: { type: 'boolean' },
      dist: { type: 'boolean' },
    },
  });
  const seconds = values.seconds === undefined ? null : Number(values.seconds);
  if (seconds !== null && !(seconds > 0)) throw new Error('--seconds needs a positive number');
  return { ...values, seconds, showPath: resolveShowPath(positionals[0]) };
}

/** Copies index.html plus only the files the show uses into dist/. */
export function copyDist(plan, root = ROOT) {
  const dist = path.join(root, 'dist');
  fs.rmSync(dist, { recursive: true, force: true });
  fs.mkdirSync(dist);
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  fs.writeFileSync(path.join(dist, 'index.html'), html);

  // Every resources/ file the page mentions: slide images, backgrounds, logos.
  const used = new Set(plan.flatMap((talk) => talk.images));
  for (const [, ref] of html.matchAll(/(resources\/[^"')\s]+)/g)) used.add(decodeURIComponent(ref));
  for (const file of used) {
    const target = path.join(dist, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(root, file), target);
  }
  fs.cpSync(
    path.join(root, 'node_modules', 'reveal.js', 'dist'),
    path.join(dist, 'node_modules', 'reveal.js', 'dist'),
    { recursive: true }
  );
  return dist;
}

export function run(options) {
  const rel = path.relative(process.cwd(), options.showPath);
  if (options.check) {
    const plan = planShow(loadShow(options.showPath), options);
    console.log(`Lineup for ${rel}\n\n${formatStatus(plan)}`);
    return plan;
  }
  const { plan } = buildShow(options);
  const what = options.only ? `deck "${options.only}"` : rel;
  console.log(`Built index.html from ${what}\n\n${formatStatus(plan)}`);
  if (options.dist)
    console.log(`\nCopied the site to ${path.relative(process.cwd(), copyDist(plan))}/`);
  return plan;
}

if (path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  try {
    run(parseShowArgs(process.argv.slice(2)));
  } catch (error) {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  }
}

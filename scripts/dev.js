// npm start [-- 2026] [--only rust] [--seconds 3]
//
// Builds the show, serves it at http://localhost:9000 and rebuilds whenever a
// show file, title slide or slide image changes. Reload the browser to see it.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { parseShowArgs, run } from './build.js';
import { ROOT } from './show.js';

const PORT = process.env.PORT ?? '9000';

let options;
try {
  options = parseShowArgs(process.argv.slice(2));
} catch (error) {
  console.error(`Error: ${error.message}`);
  process.exit(1);
}

function rebuild() {
  try {
    return run(options);
  } catch (error) {
    console.error(`\nBuild failed: ${error.message}\n`);
    return null;
  }
}

const plan = rebuild() ?? [];

const base = `http://localhost:${PORT}`;
console.log(`
Show running at ${base}

Jump straight to a talk:
${plan.map((t) => `  ${base}/#/${t.id}`).join('\n')}

Presenter keys
  →  or  Space    start the talk on its title slide (slides then advance on their own)
  A               pause or resume the auto-advance
  G               jump to a talk: type its deck name (e.g. ${plan[0]?.id ?? 'rust'}) and press Enter
  O  or  Esc      overview of every slide
  F               full screen
  B  or  .        black out the screen
`);

const serveBin = path.join(ROOT, 'node_modules', 'serve', 'build', 'main.js');
const server = spawn(process.execPath, [serveBin, ROOT, '-l', PORT, '--no-clipboard'], {
  stdio: ['ignore', 'ignore', 'inherit'],
});
server.on('exit', (code) => {
  if (code) console.error(`The web server stopped (exit code ${code}). Is port ${PORT} in use?`);
  process.exit(code ?? 0);
});

let timer = null;
for (const dir of ['shows', 'slides', 'templates', path.join('resources', 'images')]) {
  fs.watch(path.join(ROOT, dir), { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      console.log('\nChange detected, rebuilding…');
      rebuild();
    }, 300);
  });
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.kill();
    process.exit(0);
  });
}

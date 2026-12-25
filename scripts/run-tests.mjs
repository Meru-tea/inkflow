import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const SUITES = [
  'scripts/check-a1-a3.mjs',
  'scripts/check-a2.mjs',
  'scripts/check-b1.mjs',
  'scripts/check-c1.mjs',
  'scripts/check-erasure-regression.mjs',
  'scripts/check-infinite.mjs',
  'scripts/check-library-index.mjs',
  'scripts/check-next-version.mjs',
  'scripts/check-pdf-markup.mjs',
  'scripts/check-shortcuts.mjs',
  'scripts/check-standard-annotations.mjs',
  'scripts/check-v070.mjs',
  'scripts/check-view-stability.mjs',
  'scripts/check-v080.mjs',
];

let passed = 0;
let failed = 0;
const startAll = performance.now();

for (const script of SUITES) {
  const full = resolve(script);
  if (!existsSync(full)) {
    console.error(`[FAIL] Missing test suite: ${script}`);
    failed++;
    continue;
  }
  const t0 = performance.now();
  const res = spawnSync(process.execPath, [full], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  const ms = Math.round(performance.now() - t0);
  if (res.status === 0) {
    passed++;
    console.log(`[PASS] ${script} (${ms} ms)`);
  } else {
    failed++;
    console.error(`[FAIL] ${script} (${ms} ms, exit=${res.status})`);
    const errText = (res.stderr || res.stdout || '').trim();
    const lines = errText.split('\n').filter(l => !l.startsWith('data:text/javascript;base64,') && l.length < 400);
    console.error(lines.slice(-20).join('\n'));
  }
}

const totalMs = Math.round(performance.now() - startAll);
console.log(`\nInkFlow test summary: ${passed}/${SUITES.length} passed, ${failed} failed (${totalMs} ms).`);
if (failed > 0) process.exit(1);

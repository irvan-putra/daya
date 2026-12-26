#!/usr/bin/env node
// Live-browser interaction tests for daya's web domain, in Node.
//
// Builds the fixture page through the CLI, appends a click-driving script, runs
// it in headless Chrome with virtual time (timers run fast), and checks the
// results the page reports. Also prints the ranges the run covered. Not part of
// the unittest suite; run directly:
//
//     node tests/browser_test.mjs
//
// Needs Node 22 or newer (the CDP client is the global WebSocket) and a
// Chrome/Chromium binary (CHROME_PATH overrides the search). Exits 0 when every
// check passes.

import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runHarness } from './browser_coverage.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const HERE = join(ROOT, 'tests', 'browser');

const FIXTURE = {
  domain: 'web',
  title: 'browser fixture',
  sections: [
    { type: 'counter', label: 'alpha' },
    { type: 'counter', label: 'beta', start: 42 },
    {
      type: 'quiz',
      question: 'pick second',
      choices: ['wrong', 'right'],
      answer: 1,
    },
    {
      type: 'quiz',
      question: 'pick wrong',
      choices: ['a', 'b', 'correct'],
      answer: 2,
    },
    { type: 'timer', label: 'short', seconds: 5 },
    {
      type: 'todo',
      heading: 'errands',
      storage_key: 'daya-test-a',
      items: ['seed item'],
    },
    { type: 'todo', storage_key: 'daya-test-b' },
    { type: 'todo', storage_key: 'daya-test-c' },
  ],
};

const workdir = mkdtempSync(join(tmpdir(), 'daya-browser-'));
const recipePath = join(workdir, 'recipe.json');
const pagePath = join(workdir, 'page.html');
writeFileSync(recipePath, JSON.stringify(FIXTURE, null, 2));

const built = spawnSync('python3', [join(ROOT, 'daya'), 'build', recipePath, '-o', pagePath], {
  encoding: 'utf8',
});
if (built.status !== 0) {
  process.stderr.write(built.stderr || built.stdout || 'daya build failed\n');
  process.exit(2);
}

for (const name of ['web-seeder.js', 'web-driver.js']) {
  copyFileSync(join(HERE, name), join(workdir, name));
}

const page = readFileSync(pagePath, 'utf8');
const withSeeder = page.replace('<body>', '<body>\n<script src="web-seeder.js"></script>', 1);
const harness = withSeeder.replace('</body>', '<script src="web-driver.js"></script>\n</body>');
if (harness === withSeeder || withSeeder === page) {
  console.error('the generated page has no <body> or </body>, so the harness cannot be built');
  process.exit(2);
}

const harnessPath = join(workdir, 'harness.html');
writeFileSync(harnessPath, harness);

process.exit(await runHarness({ name: 'web', harnessPath, workdir, budgetMs: 9000 }));

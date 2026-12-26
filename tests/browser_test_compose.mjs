#!/usr/bin/env node
// Live-browser parity tests for the compose page (docs/compose.html), in Node.
//
// Replays tests/compose_fixtures.json - produced by the Python side
// (tests/generate_compose_fixtures.py) - against compose-core.js in headless
// Chrome, so the browser port of the deterministic parser and the web validator
// must match the Python implementations exactly. Also checks the compose page
// itself: the deterministic route end to end through the DOM, no model/CDN
// request on load, and an honest availability status for the browser-AI route.
// Prints the ranges the run covered. Not part of the unittest suite:
//
//     node tests/browser_test_compose.mjs
//
// Needs Node 22 or newer and a Chrome/Chromium binary (CHROME_PATH overrides
// the search). Exits 0 when every check passes.

import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runHarness } from './browser_coverage.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const HERE = join(ROOT, 'tests', 'browser');

const workdir = mkdtempSync(join(tmpdir(), 'daya-compose-'));
for (const name of [
  'compose-core.js',
  'compose-engines.js',
  'compose-classifier.js',
  'compose-driver.js',
]) {
  const from = name === 'compose-driver.js' ? join(HERE, name) : join(ROOT, 'docs', name);
  copyFileSync(from, join(workdir, name));
}

const fixtures = readFileSync(join(ROOT, 'tests', 'compose_fixtures.json'), 'utf8');
const page = readFileSync(join(ROOT, 'docs', 'compose.html'), 'utf8');
const harness = page.replace(
  '</body>',
  '<script type="application/json" id="fixtures">' +
    fixtures +
    '</script>\n<script src="compose-driver.js"></script>\n</body>'
);
if (harness === page) {
  console.error('docs/compose.html has no </body>, so the harness cannot be built');
  process.exit(2);
}

const harnessPath = join(workdir, 'harness.html');
writeFileSync(harnessPath, harness);

process.exit(await runHarness({ name: 'compose', harnessPath, workdir, budgetMs: 9000 }));

#!/usr/bin/env node
// Live-browser interaction tests for daya's tindak-view domain, in Node.
//
// Builds a focus-view page through the CLI, injects a MOCK controller (test-only
// double of the owner-authored js/itd-controller.js contract: snapshot/
// subscribe/addTitle/toggleDone), runs it in headless Chrome and checks the
// results the page reports. Prints the ranges the run covered. Not part of the
// unittest suite:
//
//     node tests/browser_test_view.mjs
//
// Needs Node 22 or newer and a Chrome/Chromium binary (CHROME_PATH overrides
// the search). Exits 0 when every check passes.

import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runHarness } from './browser_coverage.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const HERE = join(ROOT, 'tests', 'browser');

const FIXTURE = {
  domain: 'tindak-view',
  title: 'Focus',
  description: 'Unfinished items only.',
};

const workdir = mkdtempSync(join(tmpdir(), 'daya-view-'));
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

for (const name of ['view-mock.js', 'view-driver.js']) {
  copyFileSync(join(HERE, name), join(workdir, name));
}

const page = readFileSync(pagePath, 'utf8');
const withMock = page.replace(
  '<script src="js/itd-controller.js"></script>',
  '<script src="view-mock.js"></script>'
);
const harness = withMock.replace('</body>', '<script src="view-driver.js"></script>\n</body>');
if (withMock === page || harness === withMock) {
  console.error('the generated focus-view page has no controller script tag or </body>');
  process.exit(2);
}

const harnessPath = join(workdir, 'harness.html');
writeFileSync(harnessPath, harness);

process.exit(await runHarness({ name: 'view', harnessPath, workdir, budgetMs: 5000 }));

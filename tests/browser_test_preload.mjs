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

// The classifier route loads @huggingface/transformers from a CDN and then a
// ~27 MB model from huggingface.co. A CI job should not depend on that
// download, so the module URL is served from tests/browser/transformers-stub.js
// at the network boundary: the page's own code runs, transformers' code does
// not. The stub is pinned to the exact specifier the page imports and refuses
// any other task, model or dtype, so a page that changes its call fails here.
// What this pass cannot catch is a change in transformers' own API.
const TRANSFORMERS_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.6';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const HERE = join(ROOT, 'tests', 'browser');

const classifierSource = readFileSync(join(ROOT, 'docs', 'compose-classifier.js'), 'utf8');
if (!classifierSource.includes(`var TRANSFORMERS_URL = "${TRANSFORMERS_URL}";`)) {
  console.error(
    `docs/compose-classifier.js no longer imports ${TRANSFORMERS_URL}; update this pass and the stub`
  );
  process.exit(2);
}
const stubSource = readFileSync(join(HERE, 'transformers-stub.js'), 'utf8');

// The in-page model route imports @wllama/wllama from the CDN and then a
// ~219 MB model. Neither can run here: this machine has no WebAssembly model
// to load and CI should not download one, so both module URLs are served from
// tests/browser/wllama-stub.js. The stub is pinned to the calls the page makes
// and refuses any other model, chat options or load options. What it cannot
// catch is a change in wllama's own API or in the browser's WebAssembly
// behaviour, and on this machine there is no real path to compare with.
const WLLAMA_PREFIX = 'https://cdn.jsdelivr.net/npm/@wllama/wllama@';
const wllamaStub = readFileSync(join(HERE, 'wllama-stub.js'), 'utf8');
const composeSource = readFileSync(join(ROOT, 'docs', 'compose.html'), 'utf8');
for (const marker of ['LanguageModel.create()', '@wllama/wllama@', 'createChatCompletion(', 'loadModelFromUrl(']) {
  if (!composeSource.includes(marker)) {
    console.error(
      `docs/compose.html no longer contains ${marker}; update this pass and its stubs`
    );
    process.exit(2);
  }
}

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
    '</script>\n<script src="preload-driver.js"></script>\n</body>'
);
if (harness === page) {
  console.error('docs/compose.html has no </body>, so the harness cannot be built');
  process.exit(2);
}

writeFileSync(join(workdir, 'preload-driver.js'), readFileSync(join(HERE, 'preload-driver.js')));
const harnessPath = join(workdir, 'harness.html');
writeFileSync(harnessPath, harness);

process.exit(
  await runHarness({
    name: 'preload',
    harnessPath,
    workdir,
    budgetMs: 9000,
    intercept: async ({ cdp, sessionId }) => {
      await cdp.send(
        'Fetch.enable',
        {
          patterns: [
            { urlPattern: TRANSFORMERS_URL, requestStage: 'Request' },
            { urlPattern: WLLAMA_PREFIX + '*', requestStage: 'Request' },
          ],
        },
        sessionId
      );
      cdp.on('Fetch.requestPaused', async (params) => {
        const served = params.request.url === TRANSFORMERS_URL
          ? stubSource
          : params.request.url.startsWith(WLLAMA_PREFIX)
            ? wllamaStub
            : null;
        if (served === null) {
          await cdp.send('Fetch.continueRequest', { requestId: params.requestId }, sessionId);
          return;
        }
        await cdp.send(
          'Fetch.fulfillRequest',
          {
            requestId: params.requestId,
            responseCode: 200,
            // A module import from a file:// page is a cross-origin fetch, so
            // the fulfilled response needs the CORS header the real CDN sends.
            responseHeaders: [
              { name: 'content-type', value: 'text/javascript' },
              { name: 'access-control-allow-origin', value: '*' },
            ],
            body: Buffer.from(served).toString('base64'),
          },
          sessionId
        );
      });
    },
  })
);

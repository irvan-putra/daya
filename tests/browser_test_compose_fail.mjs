#!/usr/bin/env node
// The compose page's failure paths, in a pass of their own.
//
// The other four passes run against stubs that answer, so a run where everything
// works never reaches the messages the page has for things that do not: an
// availability check that fails, a model download that is refused, a build with
// no model loaded, and a model whose replies carry no JSON. The page reads its
// stubs at load, so those states cannot share a browser with the answering ones;
// this pass serves failing stubs and drives them.
//
//     node tests/browser_test_compose_fail.mjs
//
// Needs Node 22 or newer and a Chrome/Chromium binary (CHROME_PATH overrides the
// search). Exits 0 when every check passes.
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runHarness } from './browser_coverage.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const HERE = join(ROOT, 'tests', 'browser');

const WLLAMA_PREFIX = 'https://cdn.jsdelivr.net/npm/@wllama/wllama@';
const wllamaStub = readFileSync(join(HERE, 'wllama-fail-stub.js'), 'utf8');
// The browser-AI state this run loads the page in: missing, available,
// downloadable or reject. Each is one page load, so each is one run.
const MODES = ['reject', 'missing', 'available', 'downloadable'];
const mode = process.argv[2] || 'reject';
if (!MODES.includes(mode)) {
  console.error(`unknown browser-AI mode ${mode}; expected one of ${MODES.join(', ')}`);
  process.exit(2);
}
const languageModelStub = readFileSync(join(HERE, 'languagemodel-mock.js'), 'utf8')
  .split('__MODE__')
  .join(mode);

const composeSource = readFileSync(join(ROOT, 'docs', 'compose.html'), 'utf8');
for (const marker of ['@wllama/wllama@', 'loadModelFromUrl(', 'LanguageModel']) {
  if (!composeSource.includes(marker)) {
    console.error(
      `docs/compose.html no longer names ${marker}; this pass and its stubs are out of date`
    );
    process.exit(2);
  }
}

const workdir = mkdtempSync(join(tmpdir(), 'daya-compose-fail-'));
for (const name of ['compose-core.js', 'compose-engines.js', 'compose-classifier.js']) {
  copyFileSync(join(ROOT, 'docs', name), join(workdir, name));
}
copyFileSync(join(HERE, 'compose-fail-driver.js'), join(workdir, 'compose-fail-driver.js'));

// The page reads window.LanguageModel the moment its own script runs, so the
// stub goes in before it - and the driver last, after everything it drives.
const withStub = composeSource.replace(
  '</head>',
  '<script src="languagemodel-mock.js"></script>\n</head>'
);
if (withStub === composeSource) {
  console.error('docs/compose.html has no </head>, so the browser-AI stub cannot go in before the page');
  process.exit(2);
}
const harness = withStub.replace('</body>', '<script src="compose-fail-driver.js"></script>\n</body>');
if (harness === withStub) {
  console.error('docs/compose.html has no </body>, so the harness cannot be built');
  process.exit(2);
}
writeFileSync(join(workdir, 'languagemodel-mock.js'), languageModelStub);
const harnessPath = join(workdir, 'harness.html');
writeFileSync(harnessPath, harness);

process.exit(
  await runHarness({
    name: 'compose-fail-' + mode,
    // The same page as the compose pass, in a state that pass cannot reach, so its
    // ranges merge with that pass's instead of opening a second page entry.
    pageKey: 'compose',
    harnessPath,
    workdir,
    budgetMs: 15000,
    intercept: async ({ cdp, sessionId }) => {
      await cdp.send(
        'Fetch.enable',
        { patterns: [{ urlPattern: WLLAMA_PREFIX + '*', requestStage: 'Request' }] },
        sessionId
      );
      cdp.on('Fetch.requestPaused', async (params) => {
        if (!params.request.url.startsWith(WLLAMA_PREFIX)) {
          await cdp.send('Fetch.continueRequest', { requestId: params.requestId }, sessionId);
          return;
        }
        await cdp.send(
          'Fetch.fulfillRequest',
          {
            requestId: params.requestId,
            responseCode: 200,
            responseHeaders: [
              { name: 'content-type', value: 'text/javascript' },
              { name: 'access-control-allow-origin', value: '*' },
            ],
            body: Buffer.from(wllamaStub).toString('base64'),
          },
          sessionId
        );
      });
    },
  })
);

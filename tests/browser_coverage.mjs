// One harness page, one headless Chrome run, one coverage figure.
//
// The page is driven under virtual time, so the timers it starts run to their
// end in a second or two of real time and always in the same order. The report
// the page writes into <pre id="daya-test-results"> is printed, then the ranges
// V8 actually executed in the page's own scripts. The files a caller injects to
// drive the page (web-seeder.js, web-driver.js, compose-driver.js, view-mock.js,
// view-driver.js) are left out of
// the figure: they are test scaffolding, not the page under test.
//
// The browser work is tools/v8-coverage.cjs, the same collector the other
// repositories use, so a browser is the only thing this needs installed.

import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename } from 'node:path';

const require = createRequire(import.meta.url);
const { collect } = require('../tools/v8-coverage.cjs');

const SCAFFOLDING = /-(?:seeder|mock|driver)\.js$/;

function pathname(url, workdir) {
  const prefix = 'file://' + workdir;
  if (url.startsWith(prefix)) return url.slice(prefix.length);
  return new URL(url).pathname;
}

function printCoverage(name, scripts, workdir) {
  /* Every range is kept, not only the counts. Three passes measure one page -
     the compose pass, the classifier pass, the browser-AI and in-page passes -
     and a report that holds only counts cannot be unioned with another pass's;
     the most it allows is a maximum, which is not three passes covering three
     sets of lines. */
  const totals = new Map();
  for (const entry of scripts) {
    if (!entry.url || SCAFFOLDING.test(entry.url)) continue;
    /* The pass is part of the key: every pass builds its own harness page in its
       own temporary directory, so all three are called /harness.html and a key of
       the path alone would merge three different files into one. */
    const file = name + ':' + pathname(entry.url, workdir);
    const ranges = totals.get(file) || new Map();
    for (const fn of entry.functions) {
      for (const range of fn.ranges) {
        const key = range.startOffset + '-' + range.endOffset;
        ranges.set(key, Math.max(ranges.get(key) || 0, range.count));
      }
    }
    totals.set(file, ranges);
  }
  const files = [...totals.entries()]
    .map(([file, ranges]) => {
      let covered = 0;
      for (const count of ranges.values()) if (count > 0) covered += 1;
      return {
        file,
        covered,
        total: ranges.size,
        ranges: [...ranges.entries()].map(([key, count]) => {
          const [startOffset, endOffset] = key.split('-').map(Number);
          return { startOffset, endOffset, count };
        }),
      };
    })
    .sort((a, b) => a.file.localeCompare(b.file));
  const covered = files.reduce((n, f) => n + f.covered, 0);
  const total = files.reduce((n, f) => n + f.total, 0);
  console.log(`browser coverage (${name}): ${files.length} scripts, ranges ${covered}/${total}`);
  for (const f of files) console.log(`  ${f.file} ${f.covered}/${f.total}`);
  // Written as well as printed: the gate reads a report, and a run that writes none is a failure
  // there rather than a figure nobody kept.
  writeFileSync(`coverage-browser-${name}.json`, JSON.stringify({ files }, null, 1));
}

// Runs the harness and returns the exit code the caller should exit with:
// 0 when the page reported every check passing, 1 when it reported a failure,
// 2 when the page never reported (a harness or browser problem, not a check).
export async function runHarness({ name, harnessPath, workdir, budgetMs = 9000, intercept = null }) {
  let report = null;
  let result;
  try {
    result = await collect({
      url: 'file://' + harnessPath,
      settleMs: 100,
      // Runs before the page navigates, so a pass can serve one request from
      // its own bytes instead of the network.
      beforeNavigate: intercept || undefined,
      setup: async ({ cdp, sessionId }) => {
        await cdp.send(
          'Emulation.setVirtualTimePolicy',
          { policy: 'advance', budget: budgetMs },
          sessionId
        );
        await cdp.waitFor('Emulation.virtualTimeBudgetExpired', 60000);
        const got = await cdp.send(
          'Runtime.evaluate',
          {
            expression:
              "(function () { var el = document.getElementById('daya-test-results');" +
              ' return el ? el.textContent : null; })()',
            returnByValue: true,
          },
          sessionId
        );
        report = got.result.value;
      },
    });
  } catch (err) {
    console.error(`${basename(harnessPath)}: the browser run failed: ${err.message}`);
    return 2;
  }

  if (typeof report !== 'string' || report.length === 0) {
    console.error(`${basename(harnessPath)}: the driver did not report; page errors follow`);
    for (const error of result.consoleErrors) console.error('  ' + error);
    return 2;
  }

  console.log(report);
  printCoverage(name, result.scripts, workdir);
  return report.includes('DAYA-TEST ALL PASS') ? 0 : 1;
}

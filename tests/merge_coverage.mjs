// Merge the browser passes into one figure.
//
// The compose page is measured by more than one pass: the compose pass itself,
// and the passes that drive the classifier, the browser-AI route and the
// in-page model, each of which exists because its state cannot run in the same
// browser as the others. A report that kept only counts cannot be unioned with
// another pass's - the most it allows is a maximum per file - so the reports
// keep every range and this merges them by path: a range covered by any pass
// counts as covered.
//
//   node tests/merge_coverage.mjs coverage-browser-compose.json coverage-browser-classifier.json
'use strict';

import { readFileSync, writeFileSync } from 'node:fs';

// Union of the ranges of one file across passes. A range keyed by its offsets is
// covered if any pass covered it; a merge that took a maximum per range would
// report the same shape of number and answer a different question.
// The source a range starts in decides whether a zero range is a function that
// never ran or an expression V8 reports at zero even when it ran. Ported from
// denting's merge, where the same trap cost a run: a merge that treats an
// enclosing range as evidence marks every gap covered, and one that treats any
// zero as a gap over-corrects and reports coverage it has not seen.
const sourceCache = new Map();

const defaultReader = (p) => readFileSync(p, "utf8");

function readSource(pathname, readFile) {
  const cacheable = readFile === defaultReader;
  if (cacheable && sourceCache.has(pathname)) return sourceCache.get(pathname);
  const candidates = ["docs" + pathname, pathname.replace(/^\//, "")];
  let text = null;
  for (const candidate of candidates) {
    try {
      text = readFile(candidate);
      break;
    } catch (e) {
      // try the next candidate
    }
  }
  if (cacheable) sourceCache.set(pathname, text);
  return text;
}

// A range that starts a function or an arrow is authoritative: if it reads zero,
// that function did not run and nothing inside it can be credited. A range that
// starts at an expression is not - V8 reports a ternary's own range at zero
// while the branch inside it ran - so the walk continues outwards.
function startsAFunction(source, offset) {
  if (source == null) return true; // unreadable: refuse credit rather than grant it
  const head = source.slice(offset, offset + 80);
  return (
    /^(async\s+)?function\b/.test(head) ||
    /^class\b/.test(head) ||
    /^(async\s*)?\([^)]*\)\s*=>/.test(head) ||
    /^[A-Za-z_$][\w$]*\s*=>/.test(head)
  );
}

export function mergeFile(entries, readFile = defaultReader) {
  const ranges = new Map();
  for (const entry of entries) {
    if (!Array.isArray(entry.ranges)) {
      throw new Error(
        `the report for ${entry.file} keeps counts only; a merge needs the ranges`
      );
    }
    for (const range of entry.ranges) {
      const key = range.startOffset + "-" + range.endOffset;
      ranges.set(key, Math.max(ranges.get(key) || 0, range.count));
    }
  }
  // Two compiles of the same file draw their boundaries differently: one report
  // can end a range earlier and call a wider range uncovered while the narrower
  // one was entered. A zero range therefore counts as covered when another
  // report entered a range that starts at the same offset and ends at or beyond
  // its end. A start alone is not enough - it says execution began there, not
  // that it reached the end - and the file's root range is never evidence,
  // because it is entered by any load and spans every byte.
  const enteredEndByStart = new Map();
  for (const [key, count] of ranges) {
    if (count <= 0) continue;
    const [start, end] = key.split("-").map(Number);
    const seen = enteredEndByStart.get(start);
    if (seen === undefined || end > seen) enteredEndByStart.set(start, end);
  }
  const source = readSource(entries[0].file || entries[0].url, readFile);

  const takenInSomeReport = (start, end) => {
    let why = "no pass entered the code around it";
    // A pass that reports the branch itself at zero tells us nothing about the branch - unless it
    // also entered the function around it, and then it tells us the branch never ran there. That is
    // a gap of a different kind from code no pass reached at all, and the remedy differs: one wants
    // a pass that takes the branch, the other a pass that reaches the function.
    let branchNeverRan = null;
    const enteredFunction = (entry, rootEnd) =>
      entry.ranges.some(
        (range) =>
          range.startOffset <= start &&
          range.endOffset >= end &&
          !(range.startOffset === start && range.endOffset === end) &&
          !(range.startOffset === 0 && range.endOffset === rootEnd) &&
          range.count > 0 &&
          startsAFunction(source, range.startOffset)
      );
    for (const entry of entries) {
      let exact = false;
      let rootEnd = -1;
      for (const range of entry.ranges) {
        if (range.startOffset === start && range.endOffset === end) exact = true;
        if (range.startOffset === 0 && range.endOffset > rootEnd) rootEnd = range.endOffset;
      }
      if (exact) {
        if (enteredFunction(entry, rootEnd)) {
          branchNeverRan = "the branch itself never ran, in a pass that entered the function around it";
        }
        continue;
      }
      const enclosing = entry.ranges
        .filter(
          (range) =>
            range.startOffset <= start &&
            range.endOffset >= end &&
            !(range.startOffset === 0 && range.endOffset === rootEnd)
        )
        .sort((a, b) => a.endOffset - a.startOffset - (b.endOffset - b.startOffset));
      for (const range of enclosing) {
        if (range.count > 0) return { taken: true, why: "a range around it was entered" };
        if (startsAFunction(source, range.startOffset)) {
          why = "the function around it never ran";
          break;
        }
      }
    }
    return { taken: false, why: branchNeverRan || why };
  };

  // A zero range is judged against what the other passes actually entered:
  //
  //   - a positive range that starts where the zero range starts and ends inside
  //     it covers that prefix, and the rest of the zero range stays a gap. This
  //     is the boundary-mismatch case, and splitting it is the only reading that
  //     is right in both directions;
  //   - a positive range that starts inside the zero range and ends at or past
  //     its end covers that suffix, and the part before it stays a gap. A pass
  //     that entered a function partway through and reported the rest is exactly
  //     this shape, and dropping it reports a gap where another pass has the
  //     span covered - the same class of wrong number as a guard that agrees
  //     with anything. With both shapes present, the pieces between them are the
  //     gaps;
  //   - a positive range that encloses the whole zero range is NOT evidence: it
  //     is what a ternary looks like, where the enclosing expression ran and the
  //     untaken branch is the zero range. Crediting that turns a real gap green;
  //   - the file's root range is never evidence, because any load enters it and
  //     it spans every byte.
  const positives = [];
  let rootEnd = -1;
  for (const [key, count] of ranges) {
    const [start, end] = key.split("-").map(Number);
    if (start === 0) rootEnd = Math.max(rootEnd, end);
    if (count > 0) positives.push({ start, end });
  }
  const notRoot = (r) => !(r.start === 0 && r.end === rootEnd);

  let covered = 0;
  const gaps = [];
  for (const [key, count] of ranges) {
    const [start, end] = key.split("-").map(Number);
    const isRootRange = start === 0 && end === rootEnd;
    if (count > 0 || isRootRange) {
      covered += 1;
      continue;
    }
    const enteredEnd = enteredEndByStart.get(start);
    if (enteredEnd !== undefined && enteredEnd >= end) {
      covered += 1;
      continue;
    }
    // What of this zero range another pass entered: a prefix from its own start,
    // and any span a pass reported inside it. Both are evidence about the range
    // and neither is evidence about the whole of it, so the range is credited and
    // the pieces nobody entered are the gaps.
    let coveredTo = start;
    const entered = [];
    for (const positive of positives) {
      if (!notRoot(positive)) continue;
      if (positive.start === start && positive.end > coveredTo && positive.end <= end) {
        coveredTo = positive.end;
      } else if (positive.start > start && positive.start < end && positive.end >= end) {
        entered.push([positive.start, Math.min(positive.end, end)]);
      } else if (positive.start > start && positive.end < end) {
        entered.push([positive.start, positive.end]);
      }
    }
    if (coveredTo > start || entered.length) {
      covered += 1;
      const pieces = (coveredTo > start ? [[start, coveredTo]] : []).concat(entered)
        .sort((a, b) => a[0] - b[0]);
      let cursor = start;
      for (const [from, to] of pieces) {
        if (from > cursor) {
          gaps.push({
            startOffset: cursor,
            endOffset: from,
            why: "no pass entered this part of the range",
          });
        }
        cursor = Math.max(cursor, to);
      }
      if (cursor < end) {
        gaps.push({
          startOffset: cursor,
          endOffset: end,
          why: "no pass entered this part of the range",
        });
      }
      continue;
    }
    const decision = takenInSomeReport(start, end);
    if (decision.taken) {
      covered += 1;
      continue;
    }
    gaps.push({ startOffset: start, endOffset: end, why: decision.why });
  }
  return {
    file: entries[0].file,
    covered,
    total: ranges.size,
    gaps: gaps.sort((a, b) => a.startOffset - b.startOffset),
    ranges: [...ranges.entries()].map(([key, count]) => {
      const [startOffset, endOffset] = key.split("-").map(Number);
      return { startOffset, endOffset, count };
    }),
  };
}

/* The pages a pass may measure, each under the name its own pass gives it. A
   pass that measures a page another pass already measures must name that page
   (runHarness's pageKey), or its ranges open a second entry no pass can cover
   and the merged figure gets worse while the pass looks like progress - the
   fifth compose pass did exactly that, 20 gaps to 41, before pageKey. A name
   that is not here is a pass that forgot, so the merge refuses it rather than
   counting it. */
const DECLARED_PAGES = new Set(['compose', 'web', 'view', 'preload']);

/* Test scaffolding: the mocks and drivers a pass loads to reach a state, and the
   seeders it writes. The harness leaves them out by name, so a report that names
   one means the filter stopped matching - a renamed stub, or a driver copied to a
   path that no longer ends the way the filter expects. That is the same fault as
   a credited range outliving its code, and it fails here rather than inflating
   the figure quietly. */
const SCAFFOLDING = /-(?:seeder|mock|driver)\.js$/;

export function mergeReports(reports, readFile = defaultReader) {
  const byPath = new Map();
  for (const report of reports) {
    for (const entry of report.files || []) {
      if (!entry.file) throw new Error('a report entry names no file');
      if (SCAFFOLDING.test(entry.file)) {
        throw new Error(
          `a report counts scaffolding: ${entry.file}. The harness leaves mocks, drivers and ` +
            'seeders out of the figure by name, so this report says that filter stopped matching - ' +
            'the file was renamed, or a driver was copied to a path the filter does not expect. ' +
            'Rename it back, or change the filter, but do not merge it.'
        );
      }
      const page = /^([^:/]+):\/harness\.html$/.exec(entry.file);
      if (page && !DECLARED_PAGES.has(page[1])) {
        throw new Error(
          `a pass measured a page nobody declared: ${entry.file}. A pass that builds a page ` +
            'another pass already measures has to name that page (runHarness\'s pageKey), or its ' +
            'ranges open a second entry the merge cannot credit. If this is a new page, add its ' +
            'name to DECLARED_PAGES.'
        );
      }
      const list = byPath.get(entry.file) || [];
      list.push(entry);
      byPath.set(entry.file, list);
    }
  }
  return {
    files: [...byPath.entries()]
      .map(([, entries]) => mergeFile(entries, readFile))
      .sort((a, b) => a.file.localeCompare(b.file)),
  };
}

export function totalsOf(files) {
  return files.reduce(
    (acc, f) => ({ covered: acc.covered + f.covered, total: acc.total + f.total }),
    { covered: 0, total: 0 }
  );
}

function main(argv) {
  if (argv.length === 0) {
    console.error('merge_coverage: no reports named, so nothing was merged');
    return 1;
  }
  const reports = argv.map((file) => JSON.parse(readFileSync(file, 'utf8')));
  const merged = mergeReports(reports);
  const own = totalsOf(merged.files);
  writeFileSync('coverage-browser-merged.json', JSON.stringify(merged, null, 1));
  console.log(`merged ${argv.length} reports: ${own.covered}/${own.total} ranges`);
  for (const f of merged.files) console.log(`  ${f.file} ${f.covered}/${f.total}`);
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exit(main(process.argv.slice(2)));
}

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
export function mergeFile(entries) {
  // A pass reports the ranges it compiled, and two passes can compile the same
  // function into different boundaries: one may report 1798-1898 covered while
  // another reports 1798-1979 at zero. Keying the union by exact offsets keeps
  // both, so the wider zero range reads as a gap over code the other pass
  // covered - a gap that no test can close, because the code does run. The
  // merge therefore splits the file at every boundary either pass reported and
  // takes, for each piece, the highest count any pass gave it.
  const bounds = new Set();
  const all = [];
  for (const entry of entries) {
    if (!Array.isArray(entry.ranges)) {
      throw new Error(
        `the report for ${entry.file} keeps counts only; a merge needs the ranges`
      );
    }
    for (const range of entry.ranges) {
      bounds.add(range.startOffset);
      bounds.add(range.endOffset);
      all.push(range);
    }
  }
  const points = [...bounds].sort((a, b) => a - b);
  const rootEnd = all.reduce((max, range) => Math.max(max, range.endOffset), 0);
  const merged = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const startOffset = points[i];
    const endOffset = points[i + 1];
    let count = 0;
    let named = false;
    for (const range of all) {
      if (range.startOffset <= startOffset && range.endOffset >= endOffset) {
        named = true;
        // The file's root range is entered by any load and spans every byte, so
        // it is never evidence that the code inside a piece ran: taken as
        // evidence it marks every gap in the file covered, which is the one
        // direction that turns a real gap green.
        const isRoot = range.startOffset === 0 && range.endOffset === rootEnd;
        if (isRoot && !(startOffset === 0 && endOffset === rootEnd)) continue;
        count = Math.max(count, range.count);
      }
    }
    if (named) merged.push({ startOffset, endOffset, count });
  }
  const covered = merged.filter((range) => range.count > 0).length;
  return { file: entries[0].file, covered, total: merged.length, ranges: merged };
}

export function mergeReports(reports) {
  const byPath = new Map();
  for (const report of reports) {
    for (const entry of report.files || []) {
      if (!entry.file) throw new Error('a report entry names no file');
      const list = byPath.get(entry.file) || [];
      list.push(entry);
      byPath.set(entry.file, list);
    }
  }
  return {
    files: [...byPath.entries()]
      .map(([, entries]) => mergeFile(entries))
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

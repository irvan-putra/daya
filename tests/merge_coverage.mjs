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
  const ranges = new Map();
  for (const entry of entries) {
    if (!Array.isArray(entry.ranges)) {
      throw new Error(
        `the report for ${entry.file} keeps counts only; a merge needs the ranges`
      );
    }
    for (const range of entry.ranges) {
      const key = range.startOffset + '-' + range.endOffset;
      ranges.set(key, Math.max(ranges.get(key) || 0, range.count));
    }
  }
  let covered = 0;
  for (const count of ranges.values()) if (count > 0) covered += 1;
  return {
    file: entries[0].file,
    covered,
    total: ranges.size,
    ranges: [...ranges.entries()].map(([key, count]) => {
      const [startOffset, endOffset] = key.split('-').map(Number);
      return { startOffset, endOffset, count };
    }),
  };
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

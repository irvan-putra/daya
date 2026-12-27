// The merge has one job that is easy to get wrong: several passes cover several
// sets of lines, and the figure has to be their union. A merge that took a
// maximum per range would report the same shape of number and answer a
// different question, so these tests fail if it is ever written that way.
import assert from 'node:assert';
import { mergeReports } from './merge_coverage.mjs';

const report = (entries) => ({ files: entries });
const ranges = (pairs) => pairs.map(([startOffset, endOffset, count]) => ({ startOffset, endOffset, count }));

let checks = 0;
function check(name, fn) {
  fn();
  checks += 1;
  console.log(`PASS ${name}`);
}

check('two passes covering different ranges of one file union to both', () => {
  const a = report([{ file: '/harness.html', covered: 1, total: 1, ranges: ranges([[0, 10, 1]]) }]);
  const b = report([{ file: '/harness.html', covered: 1, total: 1, ranges: ranges([[20, 30, 1]]) }]);
  const merged = mergeReports([a, b]);
  assert.equal(merged.files.length, 1);
  assert.equal(merged.files[0].total, 2, 'both ranges are in the file');
  assert.equal(merged.files[0].covered, 2, 'a union covers both; a maximum per range would report 1');
});

check('an uncovered range in one pass does not hide a covered one in another', () => {
  const a = report([{ file: '/harness.html', covered: 1, total: 2, ranges: ranges([[0, 10, 1], [10, 20, 0]]) }]);
  const b = report([{ file: '/harness.html', covered: 1, total: 2, ranges: ranges([[0, 10, 0], [10, 20, 3]]) }]);
  const merged = mergeReports([a, b]);
  assert.equal(merged.files[0].covered, 2);
  assert.equal(merged.files[0].total, 2);
});

check('a file only one pass loaded is kept whole', () => {
  const a = report([{ file: '/compose-core.js', covered: 2, total: 3, ranges: ranges([[0, 1, 1], [1, 2, 1], [2, 3, 0]]) }]);
  const merged = mergeReports([a]);
  assert.equal(merged.files.length, 1);
  assert.equal(merged.files[0].covered, 2);
  assert.equal(merged.files[0].total, 3);
});

check('a report with counts only is refused, not merged', () => {
  const countsOnly = report([{ file: '/harness.html', covered: 1, total: 1 }]);
  assert.throws(() => mergeReports([countsOnly]), /keeps counts only/);
});

console.log(`merge_coverage: ${checks} checks passed`);

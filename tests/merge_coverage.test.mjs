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

check('the file root range does not cover a real gap inside it', () => {
  // The false green: the root range is entered by any load and spans every byte,
  // so read as evidence it marks every gap covered.
  const a = report([{ file: '/compose-core.js', covered: 1, total: 2, ranges: ranges([[0, 100, 1], [40, 60, 0]]) }]);
  const merged = mergeReports([a]);
  assert.equal(merged.files[0].covered, 1, 'the root counts, the gap does not');
  assert.equal(merged.files[0].total, 2);
  assert.equal(merged.files[0].gaps.length, 1);
  assert.equal(merged.files[0].gaps[0].startOffset, 40);
  assert.equal(merged.files[0].gaps[0].endOffset, 60);
});

check('a wider zero range is credited up to where another pass entered, and split there', () => {
  // The false red: one pass reported 1798-1898 entered, another reported
  // 1798-1979 at zero. Keying by offsets alone kept both and read the whole
  // thing as a gap; crediting the whole thing would be the false green. The
  // honest reading is the split.
  const a = report([{ file: '/compose-classifier.js', covered: 1, total: 1, ranges: ranges([[1798, 1898, 2]]) }]);
  const b = report([{ file: '/compose-classifier.js', covered: 0, total: 1, ranges: ranges([[1798, 1979, 0]]) }]);
  const merged = mergeReports([a, b]);
  assert.equal(merged.files[0].covered, 2, 'both the entered range and the zero range count as covered');
  assert.equal(merged.files[0].total, 2);
  assert.equal(merged.files[0].gaps.length, 1, 'the part no pass entered is still a gap');
  assert.equal(merged.files[0].gaps[0].startOffset, 1898);
  assert.equal(merged.files[0].gaps[0].endOffset, 1979);
});

check('a report with counts only is refused, not merged', () => {
  const countsOnly = report([{ file: '/harness.html', covered: 1, total: 1 }]);
  assert.throws(() => mergeReports([countsOnly]), /keeps counts only/);
});

console.log(`merge_coverage: ${checks} checks passed`);

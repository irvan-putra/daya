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

check('a span another pass entered inside a zero range is credited, not reported as a gap', () => {
  // The false red this rule had: one pass reported 1798-1898 entered, a second
  // reported 1798-1979 at zero, and a third reported exactly 1898-1979 entered.
  // The rule credited only ranges that start where the zero range starts, so the
  // suffix a pass had covered was reported as a gap - a number wrong in the
  // direction that hides work already done.
  const a = report([{ file: '/compose-classifier.js', covered: 1, total: 1, ranges: ranges([[1798, 1898, 2]]) }]);
  const b = report([{ file: '/compose-classifier.js', covered: 0, total: 1, ranges: ranges([[1798, 1979, 0]]) }]);
  const c = report([{ file: '/compose-classifier.js', covered: 1, total: 1, ranges: ranges([[1898, 1979, 4]]) }]);
  const merged = mergeReports([a, b, c]);
  assert.equal(merged.files[0].gaps.length, 0, 'the prefix and the suffix together leave no gap');
  assert.equal(merged.files[0].covered, 3);
});

check('a piece between an entered prefix and an entered suffix is still a gap', () => {
  const a = report([{ file: '/compose-classifier.js', covered: 2, total: 2, ranges: ranges([[1798, 1850, 2], [1950, 1979, 3]]) }]);
  const b = report([{ file: '/compose-classifier.js', covered: 0, total: 1, ranges: ranges([[1798, 1979, 0]]) }]);
  const merged = mergeReports([a, b]);
  assert.equal(merged.files[0].gaps.length, 1, 'the middle nobody entered is the gap');
  assert.equal(merged.files[0].gaps[0].startOffset, 1850);
  assert.equal(merged.files[0].gaps[0].endOffset, 1950);
});

// The source decides whether a zero range is a function that never ran or a branch inside a
// function that did. These two cases are the ones the rule turns on, ported from denting where the
// same trap cost a run: a branch the pass left at zero inside a function it entered is a gap with
// its own reason, and a branch of a module-scope expression is a gap the rule cannot close at all.
function sourceWith({ functionAt = 180, expressionAt = 200 } = {}) {
  const chars = new Array(1000).fill(' ');
  const put = (at, text) => {
    for (let i = 0; i < text.length; i += 1) chars[at + i] = text[i];
  };
  if (functionAt != null) put(functionAt, 'function around() {');
  if (expressionAt != null) put(expressionAt, 'window.FLAG ? ');
  return () => chars.join('');
}

check('a pass that measures an undeclared page is refused, not merged', () => {
  // The fifth compose pass opened its own page entry before it named the page it
  // belongs to, and the figure went from 20 gaps to 41 while every check passed.
  const a = report([{ file: 'compose:/harness.html', covered: 1, total: 1, ranges: ranges([[0, 100, 3]]) }]);
  const b = report([{ file: 'compose-fail:/harness.html', covered: 1, total: 1, ranges: ranges([[0, 100, 3]]) }]);
  assert.throws(() => mergeReports([a, b]), /nobody declared/, 'the undeclared page is refused');
  const named = report([{ file: 'compose:/harness.html', covered: 1, total: 1, ranges: ranges([[200, 300, 2]]) }]);
  const merged = mergeReports([a, named]);
  assert.equal(merged.files.length, 1, 'a pass that names its page merges into one entry');
  assert.equal(merged.files[0].ranges.length, 2);
});

check('a branch at zero in the pass that ran its function says so', () => {
  const a = report([{ file: '/compose-engines.js', covered: 2, total: 3, ranges: ranges([[0, 1000, 1], [180, 300, 1], [200, 260, 0]]) }]);
  const merged = mergeReports([a], sourceWith({ functionAt: 180 }));
  assert.equal(merged.files[0].covered, 2, 'the root and the function; the branch itself never ran');
  assert.deepEqual(merged.files[0].gaps.map((g) => [g.startOffset, g.endOffset]), [[200, 260]]);
  assert.ok(
    merged.files[0].gaps[0].why.includes('the branch itself never ran'),
    merged.files[0].gaps[0].why
  );
});

check('a module-scope branch is a gap the rule cannot close', () => {
  const a = report([{ file: '/compose-engines.js', covered: 1, total: 2, ranges: ranges([[0, 1000, 1], [200, 260, 0]]) }]);
  const b = report([{ file: '/compose-engines.js', covered: 1, total: 2, ranges: ranges([[0, 1000, 1], [200, 260, 0]]) }]);
  const merged = mergeReports([a, b], sourceWith({ functionAt: null }));
  assert.deepEqual(merged.files[0].gaps.map((g) => [g.startOffset, g.endOffset]), [[200, 260]]);
  assert.equal(merged.files[0].covered, 1, 'the root is entered; that says nothing about the branch');
});

check('a report that counts a driver or a mock is refused, not merged', () => {
  for (const file of ['/compose-driver.js', 'compose:/languagemodel-mock.js', '/fixtures-seeder.js']) {
    const a = report([{ file, covered: 1, total: 1, ranges: ranges([[0, 10, 1]]) }]);
    assert.throws(
      () => mergeReports([a]),
      /a report counts scaffolding/,
      `${file} is scaffolding and has to be refused rather than merged`
    );
  }
  const page = report([{ file: 'compose:/harness.html', covered: 1, total: 1, ranges: ranges([[0, 10, 1]]) }]);
  assert.equal(mergeReports([page]).files.length, 1, 'the page itself is still merged');
});

check('a report with counts only is refused, not merged', () => {
  const countsOnly = report([{ file: '/harness.html', covered: 1, total: 1 }]);
  assert.throws(() => mergeReports([countsOnly]), /keeps counts only/);
});

console.log(`merge_coverage: ${checks} checks passed`);

// Runs before the page's own script: one storage key is pre-seeded so the
// load path is tested, the other is left empty so the seed-item path is.
// daya-test-b carries a legacy archived entry (a bare string, the 0.2.0/0.3.0
// format) to check old stored data still loads.
// daya-test-c is a full list (200 items) with one archived entry, for the
// restore-at-capacity data-loss regression.
window.localStorage.clear();
window.localStorage.setItem(
  "daya-test-b",
  JSON.stringify({
    items: [
      { text: "stored one", done: true },
      { text: "stored two", done: false }
    ],
    archived: ["old one"]
  })
);
var bigItems = [];
for (var i = 0; i < 200; i++) {
  bigItems.push({ text: "bulk " + i, done: false });
}
window.localStorage.setItem(
  "daya-test-c",
  JSON.stringify({ items: bigItems, archived: [{ text: "archived one", done: true }] })
);

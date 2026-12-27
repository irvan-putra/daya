// The classifier loaded by a caller rather than by the page's button: load()
// with no status callback at all. The page's own call site always passes one,
// so this is the only way that guard is entered - and it is a public API, so a
// caller reaching it is a real use rather than a contrived one.
(function () {
  var out = [];
  function report(cond, name, detail) {
    out.push((cond ? "PASS " : "FAIL ") + name + (cond ? "" : " :: " + detail));
  }
  function finish() {
    var fails = out.filter(function (r) { return r.indexOf("FAIL") === 0; });
    var pre = document.createElement("pre");
    pre.id = "daya-test-results";
    pre.textContent =
      "DAYA-TEST " + (fails.length ? "FAILURES " + fails.length : "ALL PASS " + out.length) +
      "\n" + out.join("\n");
    document.body.appendChild(pre);
  }

  var classifier = window.dayaClassifier;
  if (!classifier) {
    report(false, "the page exposes window.dayaClassifier", "missing");
    finish();
    return;
  }
  report(classifier.isLoaded() === false, "a fresh page has not loaded the classifier", classifier.isLoaded());

  classifier
    .load()
    .then(function () {
      report(classifier.isLoaded() === true, "load() with no callback still loads it", classifier.isLoaded());
      var stub = window.__transformersStub || {};
      report(stub.pipeline === 1, "the module was served once", JSON.stringify(stub));
      return classifier.load();
    })
    .then(function () {
      var stub = window.__transformersStub || {};
      report(stub.pipeline === 1, "a second load does not fetch again", JSON.stringify(stub));
      finish();
    })
    .catch(function (err) {
      report(false, "load()", err && err.message ? err.message : String(err));
      finish();
    });
})();

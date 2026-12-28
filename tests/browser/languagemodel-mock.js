// Installs the browser-AI API in the state the pass asks for. The page reads
// window.LanguageModel once, when its own script runs, and says one thing per
// state - so each state is a page loaded with this mock in it.
//
// The pass replaces __MODE__ with one of: missing, available, downloadable,
// reject. "missing" defines nothing at all, which is the state a browser without
// the API is in.
var mode = "__MODE__";
var MESSAGES = {
  missing:
    "Not available in this browser. Today Chrome's built-in model exists only on some desktop " +
    "Chrome installs (not on Android or iOS), so this route is expected to be unavailable on phones.",
  available: "Available on this device.",
  downloadable: "Available, but Chrome's model still needs to download (large, once).",
  reject: "Availability check failed; route disabled.",
};
window.__lmMode = mode;
window.__lmExpected = MESSAGES[mode];

if (mode === "missing") {
  // The API is the browser's own in a build that has it, so "missing" means
  // taking it away: a page can only report the state it can actually reach.
  try {
    delete window.LanguageModel;
  } catch (e) {
    // a non-configurable global stays; the flag says so rather than pretending
  }
  window.__lmGone = !("LanguageModel" in window);
}

if (mode !== "missing") {
  window.LanguageModel = {
    availability: function () {
      if (mode === "reject") {
        return Promise.reject(new Error("the availability check did not answer"));
      }
      return Promise.resolve(mode);
    },
    // A state that says the model is there and then cannot open a session: the
    // route is offered, taken, and fails, which is the page's other message.
    create: function () {
      return Promise.reject(new Error("the mock cannot open a session"));
    },
  };
}

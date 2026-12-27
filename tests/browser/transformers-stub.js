// Stands in for @huggingface/transformers at the network boundary, so the
// classifier route can be driven without a ~27 MB model download.
//
// It is served in place of the exact module URL docs/compose-classifier.js
// imports, and it refuses anything other than the call the page makes: a page
// that changes its task, its model or its dtype fails this pass instead of
// passing against a stub that no longer matches. What it cannot catch is a
// change in transformers' own API - the real module is not exercised here.
export const env = {};

/* Counters the driver reads, so "the page used the stub" is asserted rather
   than assumed. */
function count(name) {
  globalThis.__transformersStub = globalThis.__transformersStub || {};
  globalThis.__transformersStub[name] = (globalThis.__transformersStub[name] || 0) + 1;
}

export function pipeline(task, model, options) {
  count("pipeline");
  if (task !== "zero-shot-classification") {
    throw new Error("the stub only serves zero-shot-classification, not '" + task + "'");
  }
  if (model !== "Xenova/mobilebert-uncased-mnli") {
    throw new Error("the stub only serves Xenova/mobilebert-uncased-mnli, not '" + model + "'");
  }
  if (!options || options.dtype !== "q8") {
    throw new Error("the stub expects dtype q8, got " + JSON.stringify(options && options.dtype));
  }
  if (typeof options.progress_callback !== "function") {
    throw new Error("the stub expects a progress_callback");
  }
  options.progress_callback({ status: "progress", loaded: 5, total: 10 });
  options.progress_callback({ status: "ready" });
  return Promise.resolve(function (text, labels) {
    count("classify");
    if (typeof text !== "string" || !Array.isArray(labels)) {
      throw new Error("the stub expects (text, labels), got " + JSON.stringify([text, labels]));
    }
    return Promise.resolve({
      labels: labels.slice(),
      scores: labels.map(function (_label, index) {
        return index === 0 ? 0.9 : 0.05;
      }),
    });
  });
}

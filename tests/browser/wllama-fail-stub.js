// Stands in for @wllama/wllama in the pass that drives the in-page model's
// failures. Two modes, set by the driver on globalThis.__wllamaFailMode:
//
//   "fail" (the default) - the model download rejects, so the page's load catch
//   runs and says "Model load failed".
//   "junk" - the model loads, its progress callback reports a value with no
//   total, and every chat reply is text with no JSON in it, so the page retries
//   to its limit and says it could not produce a valid recipe.
//   "invalid" - the model loads and every reply is JSON the recipe schema
//   refuses, so the page keeps the validator's own errors and retries with them.
//   "reject-chat" - the model loads and its chat call rejects outright, so the
//   page's own catch has to report the failure and its reason.
//
// Like the answering stub, it refuses anything other than the calls the page
// makes, so a page that changes its load options or chat call fails this pass
// instead of passing against a stub that no longer matches.
function count(name) {
  globalThis.__wllamaStub = globalThis.__wllamaStub || { loads: 0, chats: 0 };
  globalThis.__wllamaStub[name] += 1;
}

function mode() {
  return globalThis.__wllamaFailMode || "fail";
}

export class Wllama {
  constructor(fromCdn) {
    if (typeof fromCdn !== "function") {
      throw new Error("the stub expects the CDN loader as its argument");
    }
  }

  loadModelFromUrl(url, options) {
    if (typeof url !== "string" || url.indexOf("SmolLM2-360M-Instruct-Q2_K.gguf") === -1) {
      throw new Error("the stub only serves the SmolLM2 model the page names, not " + url);
    }
    if (!options || typeof options.progressCallback !== "function") {
      throw new Error("the stub expects a progressCallback");
    }
    count("loads");
    if (mode() === "fail") {
      return Promise.reject(new Error("the download was refused"));
    }
    options.progressCallback({ loaded: 109337040 });
    return Promise.resolve();
  }

  createChatCompletion(options) {
    if (!options || !Array.isArray(options.messages) || !options.messages.length) {
      throw new Error("the stub expects messages");
    }
    count("chats");
    if (mode() === "reject-chat") {
      return Promise.reject(new Error("the model went away"));
    }
    if (mode() === "invalid") {
      return Promise.resolve({ choices: [{ message: { content: '{"title": ""}' } }] });
    }
    return Promise.resolve({ choices: [{ message: { content: "no json in this reply" } }] });
  }
}

// The page imports two module URLs from the same CDN prefix: the runtime and the
// loader it hands the runtime's constructor. Both are served from this file, so
// the loader is this default export.
export default function wasmFromCdn() {
  return Promise.resolve({});
}

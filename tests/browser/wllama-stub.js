// Stands in for @wllama/wllama at the network boundary, so the in-page model
// route can be driven without its ~219 MB model and without WebAssembly.
//
// It is served in place of the two module URLs the page imports, and it
// refuses anything other than the calls the page makes: a page that changes
// its chat call or its load options fails this pass instead of passing
// against a stub that no longer matches. What it cannot catch is a change in
// wllama's own API or in the browser's WebAssembly behaviour - neither is
// exercised here, and on this machine there is no real path to compare with.
var state = { loads: 0, chats: 0, messages: null, progress: null };

function count(name) {
  globalThis.__wllamaStub = globalThis.__wllamaStub || { loads: 0, chats: 0 };
  globalThis.__wllamaStub[name] += 1;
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
    options.progressCallback({ loaded: 109337040, total: 218674080 });
    return Promise.resolve();
  }

  createChatCompletion(options) {
    if (!options || !Array.isArray(options.messages) || !options.messages.length) {
      throw new Error("the stub expects messages");
    }
    if (options.max_tokens !== 300 || options.temperature !== 0.1) {
      throw new Error(
        "the stub expects max_tokens 300 and temperature 0.1, got " +
          JSON.stringify([options.max_tokens, options.temperature])
      );
    }
    count("chats");
    var user = options.messages[options.messages.length - 1].content || "";
    var reply = user.indexOf("previous JSON failed validation") === -1
      ? "no json here"
      : JSON.stringify({
          domain: "web",
          title: "From the in-page model",
          sections: [{ type: "counter", label: "pages" }],
        });
    return Promise.resolve({ choices: [{ message: { content: reply } }] });
  }
}

export default function wasmFromCdn() {
  return Promise.resolve({});
}

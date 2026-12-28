// The compose page's failure paths, driven in the pass whose stubs fail.
//
// Every check here names the failure it expects, in the text the page shows for
// it: a stub that throws and a driver that merely completes would be the same
// green as a line nobody looked at.
(function () {
  var out = [];
  function ok(name, cond, detail) {
    out.push((cond ? "PASS " : "FAIL ") + name + (cond ? "" : " :: got " + detail));
  }
  function readText(id) {
    var el = document.getElementById(id);
    return el ? el.textContent : "<missing #" + id + ">";
  }
  function finish() {
    var fails = out.filter(function (r) { return r.indexOf("FAIL") === 0; });
    var pre = document.createElement("pre");
    pre.id = "daya-test-results";
    pre.textContent = "DAYA-TEST " + (fails.length ? "FAILURES " + fails.length : "ALL PASS " + out.length) +
      "\n" + out.join("\n");
    document.body.appendChild(pre);
  }
  function waitFor(test, done) {
    var waited = 0;
    (function step() {
      if (test()) return done();
      waited += 10;
      if (waited > 5000) return done(new Error("timed out"));
      setTimeout(step, 10);
    })();
  }

  // 1. The browser-AI state this pass was loaded in: the API missing, available,
  // downloadable, or an availability check that does not answer.
  var expected = window.__lmExpected;
  waitFor(function () {
    return readText("browser-ai-status") === expected;
  }, function (err) {
    ok(
      "the browser-AI route says what this browser's state is (" + window.__lmMode + ")",
      !err && readText("browser-ai-status") === expected,
      (err ? err.message : readText("browser-ai-status")) +
        " gone=" + window.__lmGone + " expected=" + expected
    );

    // 1b. A browser-AI route that is offered and then fails: the state says the
    // model is there, the session cannot open, and the page says so.
    var aiRadio = document.getElementById("radio-browser-ai");
    if (!aiRadio.disabled) {
      aiRadio.checked = true;
      aiRadio.dispatchEvent(new Event("change"));
      document.getElementById("description").value = "a counter for pages";
      document.getElementById("go").click();
      waitFor(function () {
        return readText("result-heading") === "Browser AI failed";
      }, function (errAi) {
        ok(
          "a browser-AI session that cannot open is reported as a browser-AI failure",
          !errAi && readText("result-heading") === "Browser AI failed",
          errAi ? errAi.message : readText("result-heading") + " / " + readText("notes")
        );
        modelDownload();
      });
      return;
    }
    modelDownload();

    function modelDownload() {
    // 2. A model whose download is refused.
    var radio = document.getElementById("radio-wasm");
    radio.checked = true;
    radio.dispatchEvent(new Event("change"));
    document.getElementById("load-model").click();
    waitFor(function () {
      return readText("wasm-status").indexOf("Model load failed:") === 0;
    }, function (err2) {
      ok(
        "a model whose download is refused says the load failed and why",
        !err2 && readText("wasm-status").indexOf("Model load failed:") === 0 &&
          readText("wasm-status").indexOf("the download was refused") !== -1,
        err2 ? err2.message : readText("wasm-status")
      );

      // 3. Building with that route and no model loaded.
      document.getElementById("description").value = "a counter for pages";
      document.getElementById("go").click();
      waitFor(function () {
        return readText("result-heading") === "Model not loaded";
      }, function (err3) {
        ok(
          "the in-page route with no model loaded says which tap is missing",
          !err3 && readText("result-heading") === "Model not loaded" &&
            readText("notes").indexOf("Tap 'Load model' first") !== -1,
          err3 ? err3.message : readText("result-heading") + " / " + readText("notes")
        );

        // 4. A model that loads and answers with no JSON, every time.
        window.__wllamaFailMode = "junk";
        document.getElementById("load-model").disabled = false;
        document.getElementById("load-model").hidden = false;
        document.getElementById("load-model").click();
        waitFor(function () {
          return readText("wasm-status").indexOf("Model loaded") === 0;
        }, function (err4) {
          ok(
            "a model that loads with a progress value and no total still finishes the bar",
            !err4 && document.getElementById("model-progress").value === 1,
            (err4 ? err4.message : document.getElementById("model-progress").value) + " status=" + readText("wasm-status")
          );
          document.getElementById("go").click();
          waitFor(function () {
            return readText("result-heading") === "The in-page model could not produce a valid recipe";
          }, function (err5) {
            ok(
              "a model whose replies carry no JSON is refused after its retries",
              !err5 && readText("notes").indexOf("Tried 3 times") !== -1,
              err5 ? err5.message : readText("result-heading") + " / " + readText("notes")
            );

            // 5. A model whose replies are JSON the recipe schema refuses: the
            // page keeps the validator's errors, retries with them, and names
            // them in the message it ends on. The junk reply above would satisfy
            // a check that only looked for "could not produce a valid recipe",
            // so this one requires the schema's own words and not the no-JSON
            // reason.
            window.__wllamaFailMode = "invalid";
            document.getElementById("load-model").disabled = false;
            document.getElementById("load-model").hidden = false;
            document.getElementById("load-model").click();
            waitFor(function () {
              return readText("wasm-status").indexOf("Model loaded") === 0;
            }, function (err6) {
              document.getElementById("go").click();
              // The heading this run ends on is the one the junk reply already
              // left there, so the wait is on the notes carrying the schema's
              // own error: that text only appears once the validator's errors
              // have been kept and retried with.
              waitFor(function () {
                return readText("notes").indexOf("title:") !== -1;
              }, function (err7) {
                ok(
                  "a model whose replies the schema refuses reports the validator's own errors",
                  !err7 && readText("notes").indexOf("title:") !== -1 &&
                    readText("notes").indexOf("no JSON object") === -1,
                  err7 ? err7.message : readText("result-heading") + " / " + readText("notes")
                );

                // 6. A model whose chat call rejects outright: the page's own
                // catch reports the in-page model failure with its reason,
                // rather than leaving the status line saying it is generating.
                window.__wllamaFailMode = "reject-chat";
                document.getElementById("load-model").disabled = false;
                document.getElementById("load-model").hidden = false;
                document.getElementById("load-model").click();
                waitFor(function () {
                  return readText("wasm-status").indexOf("Model loaded") === 0;
                }, function (err8) {
                  document.getElementById("go").click();
                  waitFor(function () {
                    return readText("result-heading") === "In-page model failed";
                  }, function (err9) {
                    ok(
                      "a model whose chat call rejects is reported as an in-page model failure",
                      !err9 && readText("result-heading") === "In-page model failed" &&
                        readText("notes").indexOf("the model went away") !== -1,
                      err9 ? err9.message : readText("result-heading") + " / " + readText("notes")
                    );
                    finish();
                  });
                });
              });
            });
          });
        });
      });
    });
    }
  });
})();

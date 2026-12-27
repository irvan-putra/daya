// The focus-view checks. Writes its report into <pre id="daya-test-results">.
(function () {
  var out = [];
  function ok(name, cond, detail) {
    out.push((cond ? "PASS " : "FAIL ") + name + (cond ? "" : " :: got " + detail));
  }
  function txt(el) { return el ? el.textContent : "<missing>"; }
  function titles() {
    return Array.prototype.map.call(
      document.querySelectorAll(".daya-view-title"),
      function (el) { return el.textContent; }
    ).join(",");
  }

  try {
    ok("loading state shown before ready",
       txt(document.getElementById("daya-view-status")) === "Loading...",
       txt(document.getElementById("daya-view-status")));
  } catch (e) {
    out.push("FAIL exception " + e.message);
  }

  setTimeout(function () {
    try {
      ok("status hidden once ready",
         document.getElementById("daya-view-status").hidden === true, "visible");
      ok("unfinished items rendered",
         titles().indexOf("finish report") !== -1 &&
         titles().indexOf("sneaky") !== -1, titles());
      ok("done item hidden in focus view",
         titles().indexOf("already done chore") === -1, titles());
      ok("note shown",
         txt(document.querySelector(".daya-view-note")) === "two pages",
         txt(document.querySelector(".daya-view-note")));
      ok("due shown",
         txt(document.querySelector(".daya-view-due")) === "Due: 2026-11-20",
         txt(document.querySelector(".daya-view-due")));
      ok("recipe-injection title stays text (no img element)",
         document.querySelector(".daya-view-items img") === null, "img found");
      ok("full-view link present",
         document.querySelector('a.daya-view-full[href="index.html"]') !== null,
         "missing");

      document.getElementById("daya-view-title").value = "  buy milk  ";
      document.querySelector('#daya-view-add button[type="submit"]').click();
      ok("add goes through controller and re-renders",
         titles().indexOf("buy milk") !== -1, titles());
      ok("add clears input",
         document.getElementById("daya-view-title").value === "", "not cleared");

      document.getElementById("daya-view-title").value = "   ";
      var before = titles();
      document.querySelector('#daya-view-add button[type="submit"]').click();
      ok("blank add ignored", titles() === before, titles());

      var firstCheck = document.querySelector("button.daya-view-check");
      firstCheck.click();
      ok("toggle goes through controller; item leaves focus view",
         titles().indexOf("finish report") === -1, titles());

      window.__viewMock.setStatus("loading", null);
      ok("loading again shows Loading...",
         txt(document.getElementById("daya-view-status")) === "Loading...",
         txt(document.getElementById("daya-view-status")));

      window.__viewMock.setStatus("ready", null);
      window.__viewMock.setItems([
        { id: "item-a", title: "finish report", note: "two pages", due: "2026-11-20", done: false },
        { id: "item-c", title: "sneaky <img src=x onerror=alert(1)>", note: null, due: null, done: false }
      ]);

      window.__viewMock.setStatus("error", "storage is full");
      ok("error state shows the reason",
         txt(document.getElementById("daya-view-status")) === "List unavailable: storage is full",
         txt(document.getElementById("daya-view-status")));
      window.__viewMock.setStatus("error", null);
      ok("error without a reason still says what happened",
         txt(document.getElementById("daya-view-status")) === "List unavailable",
         txt(document.getElementById("daya-view-status")));

      window.__viewMock.setStatus("error", "storage is full");
      ok("error state clears the list",
         document.querySelectorAll(".daya-view-item").length === 0,
         document.querySelectorAll(".daya-view-item").length + " item(s)");

      window.__viewMock.setItems([
        { id: "item-done", title: "everything else is done", note: null, due: null, done: true }
      ]);
      window.__viewMock.setStatus("ready", null);
      ok("a list with nothing unfinished says so",
         txt(document.getElementById("daya-view-status")) === "Nothing unfinished. Nice.",
         txt(document.getElementById("daya-view-status")));
      ok("nothing unfinished renders no item",
         document.querySelectorAll(".daya-view-item").length === 0,
         document.querySelectorAll(".daya-view-item").length + " item(s)");

    } catch (e) {
      out.push("FAIL exception " + e.message);
    }
    finish();
  }, 50);

  function finish() {
    var fails = out.filter(function (r) { return r.indexOf("FAIL") === 0; });
    var pre = document.createElement("pre");
    pre.id = "daya-test-results";
    pre.textContent = "DAYA-TEST " + (fails.length ? "FAILURES " + fails.length : "ALL PASS " + out.length) +
      "\n" + out.join("\n");
    document.body.appendChild(pre);
  }
})();

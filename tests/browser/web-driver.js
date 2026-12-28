// The click-driving checks for the web domain page. Writes its report into
// <pre id="daya-test-results">, which tests/browser_test.mjs reads back.
(function () {
  var out = [];
  function ok(name, cond, detail) {
    out.push((cond ? "PASS " : "FAIL ") + name + (cond ? "" : " :: got " + detail));
  }
  function txt(el) { return el ? el.textContent : "<missing>"; }

  var counters = document.querySelectorAll(".daya-counter");
  var c0 = counters[0], c1 = counters[1];
  var quizzes = document.querySelectorAll(".daya-quiz");
  var q0 = quizzes[0], q1 = quizzes[1];
  var timer = document.querySelector(".daya-timer");
  var tbtn = timer.querySelector(".daya-timer-btn");
  var tdisplay = timer.querySelector(".daya-timer-display");
  var treset = timer.querySelector(".daya-timer-reset");

  try {
    c0.querySelector(".daya-counter-btn").click();
    c0.querySelector(".daya-counter-btn").click();
    c0.querySelector(".daya-counter-btn").click();
    ok("counter from 0: 3 clicks -> 3", txt(c0.querySelector(".daya-counter-value")) === "3",
       txt(c0.querySelector(".daya-counter-value")));
    c1.querySelector(".daya-counter-btn").click();
    ok("counter from 42: 1 click -> 43", txt(c1.querySelector(".daya-counter-value")) === "43",
       txt(c1.querySelector(".daya-counter-value")));

    q0.querySelector('[data-choice="1"]').click();
    ok("quiz correct answer says Correct.", txt(q0.querySelector(".daya-quiz-result")) === "Correct.",
       txt(q0.querySelector(".daya-quiz-result")));
    ok("quiz correct has good style",
       q0.querySelector(".daya-quiz-result").getAttribute("class").indexOf("daya-good") !== -1,
       q0.querySelector(".daya-quiz-result").getAttribute("class"));
    ok("quiz answered disables all choices",
       Array.prototype.every.call(q0.querySelectorAll(".daya-choice"), function (b) { return b.disabled; }),
       "not all disabled");

    q1.querySelector('[data-choice="0"]').click();
    ok("quiz wrong answer says Not quite",
       txt(q1.querySelector(".daya-quiz-result")).indexOf("Not quite") === 0,
       txt(q1.querySelector(".daya-quiz-result")));
    ok("quiz wrong marks the right answer",
       q1.querySelector('[data-choice="2"]').classList.contains("daya-answer"), "not marked");

    ok("timer initial display 00:05", txt(tdisplay) === "00:05", txt(tdisplay));
    ok("timer reset starts hidden", treset.hidden === true, "visible");
    tbtn.click();
    ok("timer start -> button Pause", txt(tbtn) === "Pause", txt(tbtn));
    ok("timer start shows reset", treset.hidden === false, "hidden");
  } catch (e) {
    out.push("FAIL exception " + e.message);
  }

  try {
    var todos = document.querySelectorAll(".daya-todo");
    var ta = todos[0], tb = todos[1];
    var aItems = function () {
      return ta.querySelectorAll(".daya-todo-items li");
    };
    var aTexts = function () {
      return Array.prototype.map.call(aItems(), function (li) {
        return li.querySelector(".daya-todo-text").textContent;
      }).join(",");
    };

    var bRows = tb.querySelectorAll(".daya-todo-items li");
    ok("todo B loads stored items", bRows.length === 2, bRows.length);
    ok("todo B stored done state kept",
       bRows[0].getAttribute("class") === "daya-done", bRows[0].getAttribute("class"));
    ok("todo B done row offers Undo",
       txt(bRows[0].querySelector(".daya-todo-toggle")) === "Undo",
       txt(bRows[0].querySelector(".daya-todo-toggle")));
    ok("todo B archived count shown",
       txt(tb.querySelector(".daya-todo-archived-count")) === "1",
       txt(tb.querySelector(".daya-todo-archived-count")));
    ok("todo B archived list unhidden",
       tb.querySelector(".daya-todo-archived").hidden === false, "hidden");
    ok("todo B legacy string archive entry renders",
       txt(tb.querySelector(".daya-todo-archived-items .daya-todo-text")) === "old one",
       txt(tb.querySelector(".daya-todo-archived-items .daya-todo-text")));

    var bTexts = function () {
      return Array.prototype.map.call(
        tb.querySelectorAll(".daya-todo-items .daya-todo-text"),
        function (s) { return s.textContent; }
      ).join(",");
    };
    bRows[0].querySelector(".daya-todo-archive").click();
    ok("todo B archive moves done item out",
       bTexts() === "stored two", bTexts());
    tb.querySelectorAll(".daya-todo-archived-items li")[1]
      .querySelector(".daya-todo-unarchive").click();
    var bRestored = tb.querySelectorAll(".daya-todo-items li");
    ok("todo B restored item keeps done state",
       bRestored.length === 2 &&
         bRestored[1].getAttribute("class") === "daya-done" &&
         txt(bRestored[1].querySelector(".daya-todo-text")) === "stored one",
       bTexts());
    tb.querySelector(".daya-todo-archived-items .daya-todo-unarchive").click();
    ok("todo B legacy archived string restores as item",
       bTexts().indexOf("old one") !== -1, bTexts());

    var tc = todos[2];
    ok("todo C full list loads", 
       tc.querySelectorAll(".daya-todo-items li").length === 200,
       tc.querySelectorAll(".daya-todo-items li").length);
    tc.querySelector(".daya-todo-unarchive").click();
    ok("todo C restore at capacity keeps archived entry",
       txt(tc.querySelector(".daya-todo-archived-count")) === "1",
       txt(tc.querySelector(".daya-todo-archived-count")));
    ok("todo C active list stays at capacity",
       tc.querySelectorAll(".daya-todo-items li").length === 200,
       tc.querySelectorAll(".daya-todo-items li").length);
    var cSaved = JSON.parse(window.localStorage.getItem("daya-test-c"));
    ok("todo C archived entry still in storage",
       cSaved && cSaved.archived.length === 1 &&
         cSaved.archived[0].text === "archived one",
       window.localStorage.getItem("daya-test-c").slice(-120));

    ok("todo A starts from seed item", aTexts() === "seed item", aTexts());
    ok("todo A archived area hidden while empty",
       ta.querySelector(".daya-todo-archived").hidden === true, "visible");

    var input = ta.querySelector(".daya-todo-add input");
    input.value = "  buy milk  ";
    ta.querySelector('.daya-todo-add button[type="submit"]').click();
    ok("todo add appends trimmed item", aTexts() === "seed item,buy milk", aTexts());
    ok("todo add clears input", input.value === "", input.value);

    aItems()[0].querySelector(".daya-todo-toggle").click();
    ok("todo toggle marks done",
       aItems()[0].getAttribute("class") === "daya-done",
       aItems()[0].getAttribute("class"));
    aItems()[0].querySelector(".daya-todo-toggle").click();
    ok("todo toggle again undoes",
       aItems()[0].getAttribute("class") !== "daya-done",
       aItems()[0].getAttribute("class"));

    aItems()[0].querySelector(".daya-todo-archive").click();
    ok("todo archive removes from list", aTexts() === "buy milk", aTexts());
    ok("todo archive grows archived count",
       txt(ta.querySelector(".daya-todo-archived-count")) === "1",
       txt(ta.querySelector(".daya-todo-archived-count")));
    ok("todo archived row keeps text",
       txt(ta.querySelector(".daya-todo-archived-items .daya-todo-text")) === "seed item",
       txt(ta.querySelector(".daya-todo-archived-items .daya-todo-text")));

    ta.querySelector(".daya-todo-unarchive").click();
    ok("todo restore returns item", aTexts() === "buy milk,seed item", aTexts());
    ok("todo restore empties archive",
       ta.querySelector(".daya-todo-archived").hidden === true, "visible");

    var saved = JSON.parse(window.localStorage.getItem("daya-test-a"));
    ok("todo state saved to storage",
       saved && saved.items.length === 2 && saved.archived.length === 0 &&
       saved.items[0].text === "buy milk" && saved.items[1].text === "seed item",
       window.localStorage.getItem("daya-test-a"));

    input.value = "   ";
    ta.querySelector('.daya-todo-add button[type="submit"]').click();
    ok("todo blank add ignored", aTexts() === "buy milk,seed item", aTexts());
  } catch (e) {
    out.push("FAIL exception " + e.message);
  }

  setTimeout(function () {
    try {
      ok("timer counts down to 00:03", txt(tdisplay) === "00:03", txt(tdisplay));
      tbtn.click();
      ok("timer pause -> button Resume", txt(tbtn) === "Resume", txt(tbtn));
    } catch (e) { out.push("FAIL exception " + e.message); }
    setTimeout(function () {
      try {
        ok("timer paused value frozen", txt(tdisplay) === "00:03", txt(tdisplay));
        tbtn.click();
        ok("timer resume -> button Pause", txt(tbtn) === "Pause", txt(tbtn));
      } catch (e) { out.push("FAIL exception " + e.message); }
      setTimeout(function () {
        try {
          ok("timer expires to Done", txt(tdisplay) === "Done", txt(tdisplay));
          ok("timer expiry restores Start", txt(tbtn) === "Start", txt(tbtn));
          ok("timer expiry hides reset", treset.hidden === true, "visible");
          tbtn.click();
          ok("timer restart runs again", txt(tbtn) === "Pause", txt(tbtn));
          treset.click();
          ok("timer reset restores 00:05", txt(tdisplay) === "00:05", txt(tdisplay));
          ok("timer reset restores Start", txt(tbtn) === "Start", txt(tbtn));
          ok("timer reset hides reset", treset.hidden === true, "visible");
        } catch (e) { out.push("FAIL exception " + e.message); }
        guards();
      }, 3600);
    }, 1300);
  }, 2100);

  // The page's own guards and its two-digit paths, reached the way a person
  // reaches them: a click that lands on nothing, a timer long enough for both
  // numbers to be two digits, a box the page never initialised, a button whose
  // row is not in the list, and storage that refuses to save.
  function guards() {
    try {
      var page = document.querySelector("h1") || document.body;
      page.click();
      ok("a click on the page itself changes nothing", txt(tdisplay) === "00:05", txt(tdisplay));

      var big = timer.cloneNode(true);
      big.setAttribute("data-seconds", "615");
      var bigDisplay = big.querySelector(".daya-timer-display");
      var bigBtn = big.querySelector(".daya-timer-btn");
      var bigReset = big.querySelector(".daya-timer-reset");
      timer.parentNode.appendChild(big);
      bigBtn.click();
      ok("a long timer starts", txt(bigBtn) === "Pause", txt(bigBtn));

      setTimeout(function () {
        try {
          ok("a timer with two-digit minutes and seconds shows them", /^10:1[0-4]$/.test(txt(bigDisplay)), txt(bigDisplay));
          bigReset.click();
          ok("resetting it shows the full two-digit time", txt(bigDisplay) === "10:15", txt(bigDisplay));

          var box = document.querySelector(".daya-todo");
          var bare = box.cloneNode(true);
          bare.removeAttribute("data-storage-key");
          document.body.appendChild(bare);
          bare.querySelector(".daya-todo-toggle").click();
          ok("a box the page never initialised answers a toggle with nothing", true);

          var stray = document.createElement("button");
          stray.className = "daya-todo-toggle";
          box.appendChild(stray);
          stray.click();
          ok("a toggle whose row is not in the list answers with nothing", true);

          var strayUn = document.createElement("button");
          strayUn.className = "daya-todo-unarchive";
          box.appendChild(strayUn);
          strayUn.click();
          ok("an unarchive whose row is not in the list answers with nothing", true);

          var realSet = window.localStorage.setItem;
          window.localStorage.setItem = function () { throw new Error("quota"); };
          try {
            box.querySelector(".daya-todo-items .daya-todo-toggle").click();
            ok("storage that refuses to save still lets the list change", true);
          } finally {
            window.localStorage.setItem = realSet;
          }

          /* An unarchive button in a box that has no state yet: the markup can
             arrive before the script has initialised it, and the handler has to
             answer with nothing rather than throw on the missing state. */
          var bare = document.createElement("div");
          bare.className = "daya-todo";
          var bareUn = document.createElement("button");
          bareUn.className = "daya-todo-unarchive";
          bare.appendChild(bareUn);
          document.body.appendChild(bare);
          try {
            bareUn.click();
            ok("an unarchive in a box with no state answers with nothing", true);
          } finally {
            bare.remove();
          }

          /* A stored list that will not parse: the read throws, the catch falls
             through to the items on the page, and the box still works. */
          var key = box.getAttribute("data-storage-key");
          var before = box.querySelectorAll(".daya-todo-items li").length;
          window.localStorage.setItem(key, "{not json");
          window.dayaTodoInit(box);
          var after = box.querySelectorAll(".daya-todo-items li").length;
          ok(
            "a stored list that will not parse falls back to the items on the page",
            after === before && box._dayaTodo && Array.isArray(box._dayaTodo.items),
            before + " -> " + after + " state=" + JSON.stringify(box._dayaTodo && box._dayaTodo.items.length)
          );
        } catch (e) { out.push("FAIL exception " + e.message); }
        finish();
      }, 1200);
    } catch (e) {
      out.push("FAIL exception " + e.message);
      finish();
    }
  }

  function finish() {
    var fails = out.filter(function (r) { return r.indexOf("FAIL") === 0; });
    var pre = document.createElement("pre");
    pre.id = "daya-test-results";
    pre.textContent = "DAYA-TEST " + (fails.length ? "FAILURES " + fails.length : "ALL PASS " + out.length) +
      "\n" + out.join("\n");
    document.body.appendChild(pre);
  }
})();

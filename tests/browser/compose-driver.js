// The compose page checks: fixtures parity, the deterministic route, the
// engines, the prompt and paste routes, and the classifier glue. Writes its
// report into <pre id="daya-test-results">.
(function () {
  var out = [];
  /* The glue checks below replace isLoaded/classify with doubles. The
     classifier phase at the end drives the module itself, so it puts the real
     functions back first. */
  var realClassifier = {
    isLoaded: window.dayaClassifier && window.dayaClassifier.isLoaded,
    load: window.dayaClassifier && window.dayaClassifier.load,
    classify: window.dayaClassifier && window.dayaClassifier.classify
  };
  function report(cond, name, detail) {
    out.push((cond ? "PASS " : "FAIL ") + name + (cond ? "" : " :: got " + detail));
  }

  function canon(value) {
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return "[" + value.map(canon).join(",") + "]";
    var keys = Object.keys(value).sort();
    return "{" + keys.map(function (k) { return JSON.stringify(k) + ":" + canon(value[k]); }).join(",") + "}";
  }

  var fixtures = JSON.parse(document.getElementById("fixtures").textContent);

  /* Before any recipe exists, the download button has nothing to write. It is
     the state a person reaches by clicking it first. */
  try {
    document.getElementById("download").click();
    report(true, "the download button with no recipe yet writes nothing", "clicked");
  } catch (e) {
    report(false, "the download button with no recipe yet writes nothing", e.message);
  }

  fixtures.describe_cases.forEach(function (c, i) {
    var name = "describe[" + i + "] " + JSON.stringify(c.input).slice(0, 50);
    try {
      var got = window.dayaCore.describe(c.input);
      if (c.error !== null) {
        report(false, name, "expected error " + JSON.stringify(c.error) + " but parsed");
      } else {
        report(canon(got.recipe) === canon(c.recipe), name,
          canon(got.recipe) + " expected " + canon(c.recipe));
      }
    } catch (err) {
      if (c.error === null) {
        report(false, name, "unexpected error " + err.message);
      } else {
        report(err.message === c.error, name,
          JSON.stringify(err.message) + " expected " + JSON.stringify(c.error));
      }
    }
  });

  fixtures.validate_cases.forEach(function (c, i) {
    var name = "validate[" + i + "]";
    var got = window.dayaCore.validateRecipe(c.recipe);
    report(JSON.stringify(got.errors) === JSON.stringify(c.errors), name,
      JSON.stringify(got.errors) + " expected " + JSON.stringify(c.errors));
  });

  /* A recipe can arrive from a chatbot paste, so its malformed shapes are
     states a person can produce. Each one is a single wrong thing in an
     otherwise valid recipe, and the error it must come back with is asserted
     exactly. */
  var malformed = [
    ["a section that is not an object", 42, ["sections[0]: must be an object"]],
    [
      "a quiz answer outside its choices",
      { type: "quiz", question: "q?", choices: ["a", "b"], answer: 5 },
      ["sections[0].answer: must be between 0 and 1, got 5"],
    ],
    [
      "a quiz with no answer",
      { type: "quiz", question: "q?", choices: ["a", "b"] },
      ["sections[0].answer: is required"],
    ],
    [
      "a todo whose starter items are not a list",
      { type: "todo", storage_key: "k", items: "nope" },
      ["sections[0].items: must be a list of 0..50 starter items"],
    ],
    [
      "a section type nobody implements",
      { type: "nope" },
      ["sections[0].type: must be one of: text, list, counter, quiz, timer, todo"],
    ],
    [
      "a list whose heading is empty",
      { type: "list", heading: "", items: ["a"] },
      ["sections[0].heading: must be 1..80 characters, got 0"],
    ],
    [
      "a list whose heading is too long",
      { type: "list", heading: new Array(82).join("h"), items: ["a"] },
      ["sections[0].heading: must be 1..80 characters, got 81"],
    ],
    [
      "a list with no items",
      { type: "list", items: [] },
      ["sections[0].items: must be a list of 1..50 items"],
    ],
    [
      "a text section with an empty body",
      { type: "text", heading: "h", body: "" },
      ["sections[0].body: must be 1..2000 characters, got 0"],
    ],
    [
      "a counter with no label",
      { type: "counter", label: "" },
      ["sections[0].label: must be 1..80 characters, got 0"],
    ],
    [
      "a counter whose start is not a number",
      { type: "counter", label: "x", start: "z" },
      ["sections[0].start: must be a whole number"],
    ],
    [
      "a todo with an empty heading",
      { type: "todo", storage_key: "k", heading: "", items: ["a"] },
      ["sections[0].heading: must be 1..80 characters, got 0"],
    ],
    [
      "a timer of zero seconds",
      { type: "timer", label: "x", seconds: 0 },
      ["sections[0].seconds: must be between 5 and 3600, got 0"],
    ],
  ];
  /* The same sections, valid: these are what a well-formed paste produces, and
     they check the model that comes back, not just that no error was raised. */
  var accepted = [
    ["a list with no heading", { type: "list", items: ["a", "b"] }, function (section) {
      return section.heading === null && section.items.length === 2;
    }],
    ["a text section", { type: "text", heading: "h", body: "b" }, function (section) {
      return section.heading === "h" && section.body === "b";
    }],
    ["a timer", { type: "timer", label: "x", seconds: 60 }, function (section) {
      return section.label === "x" && section.seconds === 60;
    }],
    ["a list with a heading", { type: "list", heading: "h", items: ["a"] }, function (section) {
      return section.heading === "h";
    }],
    ["a quiz", { type: "quiz", question: "q?", choices: ["a", "b"], answer: 1 }, function (section) {
      return section.answer === 1 && section.choices.length === 2;
    }],
    ["a todo list", { type: "todo", storage_key: "k", items: ["a"] }, function (section) {
      return section.storage_key === "k" && section.items.length === 1;
    }],
  ];
  accepted.forEach(function (entry) {
    var got = window.dayaCore.validateRecipe({
      domain: "web",
      title: "ok",
      sections: [entry[1]],
    });
    var built = got.errors.length === 0 && got.model && got.model.sections[0];
    report(
      built && entry[2](got.model.sections[0]),
      "validate accepts " + entry[0],
      JSON.stringify(got.errors) + " model " + JSON.stringify(got.model)
    );
  });

  malformed.forEach(function (entry) {
    var got = window.dayaCore.validateRecipe({
      domain: "web",
      title: "ok",
      sections: [entry[1]],
    });
    report(
      JSON.stringify(got.errors) === JSON.stringify(entry[2]),
      "validate rejects " + entry[0],
      JSON.stringify(got.errors) + " expected " + JSON.stringify(entry[2])
    );
  });

  /* The shapes a paste can produce that the table above does not cover: a
     choices list of the wrong size, too many starter items, a recipe that is
     not an object at all, a back that is not an object, and a section type the
     core does not know - which throws rather than failing a check, because an
     unknown type is a code defect rather than a person's mistake. */
  (function () {
    var tooFewChoices = window.dayaCore.validateRecipe({
      domain: "web", title: "ok",
      sections: [{ type: "quiz", question: "q?", choices: ["a"], answer: 0 }],
    });
    report(
      JSON.stringify(tooFewChoices.errors) === JSON.stringify(["sections[0].choices: must be a list of 2..6 choices"]),
      "validate rejects a quiz with one choice",
      JSON.stringify(tooFewChoices.errors)
    );
    var many = [];
    for (var i = 0; i < 51; i += 1) many.push("item " + i);
    var tooManyItems = window.dayaCore.validateRecipe({
      domain: "web", title: "ok",
      sections: [{ type: "todo", storage_key: "k", items: many }],
    });
    report(
      JSON.stringify(tooManyItems.errors) === JSON.stringify(["sections[0].items: must be a list of 0..50 starter items"]),
      "validate rejects a todo with more starter items than the limit",
      JSON.stringify(tooManyItems.errors)
    );
    var notARecipe = window.dayaCore.validateRecipe(null);
    report(
      JSON.stringify(notARecipe.errors) === JSON.stringify(["recipe: must be an object"]),
      "validate rejects a recipe that is not an object",
      JSON.stringify(notARecipe.errors)
    );
    var badBack = window.dayaCore.validateRecipe({ domain: "web", title: "ok", back: 7, sections: [] });
    report(
      badBack.errors.indexOf("back: must be an object") !== -1,
      "validate rejects a back that is not an object",
      JSON.stringify(badBack.errors)
    );
    /* An unknown type is refused by the type check before the dispatch reaches
       the core's own "unhandled section type" throw, so that throw cannot be
       reached while every entry in SECTION_TYPES has a branch. What a person
       can produce is the refusal, so that is what this asserts. */
    var unknownType = window.dayaCore.validateRecipe({
      domain: "web", title: "ok",
      sections: [{ type: "sundial", heading: "x" }],
    });
    report(
      JSON.stringify(unknownType.errors) ===
        JSON.stringify(["sections[0].type: must be one of: text, list, counter, quiz, timer, todo"]),
      "validate refuses a section type the core does not know",
      JSON.stringify(unknownType.errors)
    );
  })();

  /* A choice or a starter item that is not a string (so the list has the right
     length and still has a bad entry), a list whose items all strip to nothing,
     a list with an empty part between its separators, a title sentence that is
     only the title, and a prompt built with no description at all. */
  (function () {
    var badChoice = window.dayaCore.validateRecipe({
      domain: "web", title: "ok",
      sections: [{ type: "quiz", question: "q?", choices: ["a", 7], answer: 0 }],
    });
    report(
      JSON.stringify(badChoice.errors) === JSON.stringify(["sections[0].choices[1]: must be a string"]),
      "validate rejects a quiz whose choice is not a string",
      JSON.stringify(badChoice.errors)
    );
    var badItem = window.dayaCore.validateRecipe({
      domain: "web", title: "ok",
      sections: [{ type: "todo", storage_key: "k", items: ["ok", 7] }],
    });
    report(
      JSON.stringify(badItem.errors) === JSON.stringify(["sections[0].items[1]: must be a string"]),
      "validate rejects a todo whose starter item is not a string",
      JSON.stringify(badItem.errors)
    );
    var emptyList = window.dayaCore.describe('called "Errands". text: hello there. a list: ""');
    report(
      emptyList.recipe.sections.length === 1 &&
        emptyList.notes.length > 0 &&
        emptyList.notes[0].indexOf("a list needs at least one item") === 0,
      "a list whose items all strip to nothing is dropped with a note saying why",
      JSON.stringify(emptyList.notes)
    );
    var gapInList = window.dayaCore.describe('called "Errands". text: hello. a list: apples and and pears');
    var listSection = gapInList.recipe.sections.filter(function (s) { return s.type === "list"; })[0];
    report(
      listSection !== undefined &&
        JSON.stringify(listSection.items) === JSON.stringify(["apples", "pears"]),
      "an empty part between a list's separators is skipped rather than becoming an item",
      JSON.stringify(listSection && listSection.items)
    );
    var titleOnly = null;
    try {
      window.dayaCore.describe('called "Errands".');
    } catch (err) {
      titleOnly = err.message;
    }
    report(
      typeof titleOnly === "string" && titleOnly.indexOf("no recognizable sections") === 0,
      "a description that is only a name is refused rather than becoming an empty recipe",
      String(titleOnly)
    );
    var doubledStop = window.dayaCore.describe('called "Errands".. text: hello there');
    report(
      doubledStop.recipe.sections.length === 1 && doubledStop.recipe.sections[0].type === "text",
      "an empty sentence between two full stops is skipped rather than failing the description",
      JSON.stringify(doubledStop.recipe.sections)
    );
    /* The two throws the gate counted and no input reached. Both are reachable
       through a seam rather than through the parser, so they are called
       directly instead of the guard being traded away for a number:
       a type listed with no branch has to throw, and describe's own recipe
       check has to refuse a recipe that grew past what the validator allows. */
    var typeThrew = null;
    window.dayaCore.SECTION_TYPES.push("sundial");
    try {
      window.dayaCore.validateRecipe({ domain: "web", title: "ok", sections: [{ type: "sundial" }] });
    } catch (err) {
      typeThrew = err.message;
    } finally {
      window.dayaCore.SECTION_TYPES.pop();
    }
    report(
      typeThrew === "unhandled section type",
      "a type listed with no branch throws rather than quietly producing nothing",
      String(typeThrew)
    );
    var tooMany = 'called "Errands". ';
    for (var t = 0; t < 30; t += 1) tooMany += "a 5 minute timer for tea " + t + ". ";
    var recipeThrew = null;
    try {
      window.dayaCore.describe(tooMany);
    } catch (err) {
      recipeThrew = err.message;
    }
    report(
      typeof recipeThrew === "string" && recipeThrew.indexOf("internal error: parsed recipe failed validation") === 0,
      "describe refuses its own recipe when a description grows past the validator's limit",
      String(recipeThrew)
    );
    var barePrompt = window.dayaCore.chatbotPrompt();
    report(
      typeof barePrompt === "string" && barePrompt.indexOf("<your app description here>") !== -1,
      "the chatbot prompt built with no description carries the placeholder rather than the word undefined",
      typeof barePrompt === "string" ? barePrompt.slice(0, 60) : String(barePrompt)
    );
  })();

  /* The engines' own edges: a name sentence that is only the name, a
     description sentence that is only the description, a title with nothing
     slug-shaped in it, a list asked for with no items, a transposed letter, a
     filler word inside a template, a timer with no label, a unit the template
     does not know, a todo with no items, the bayes intents, and a description
     that compiles past the validator's section limit. */
  (function () {
    var engines = window.dayaEngines;
    var sections = function (out) {
      return out.recipe.sections.map(function (s) { return s.type; });
    };
    var threw = function (fn) {
      try { fn(); } catch (err) { return String(err.message); }
      return null;
    };

    var titleOnly = engines.run("rules", 'called "Errands". a 5 minute timer');
    report(
      titleOnly.recipe.title === "Errands" && sections(titleOnly).join(",") === "timer",
      "a name sentence that carries nothing else still names the recipe",
      JSON.stringify({ title: titleOnly.recipe.title, sections: sections(titleOnly) })
    );
    var descOnly = engines.run("rules", "a 5 minute timer. described as neat");
    report(
      descOnly.recipe.description === "neat",
      "a description sentence that carries nothing else still sets the description",
      JSON.stringify(descOnly.recipe.description)
    );
    var noSlug = engines.run("rules", 'called "!!!". a 5 minute timer');
    report(
      noSlug.recipe.title === "!!!" && sections(noSlug).join(",") === "timer",
      "a name with nothing slug-shaped in it is kept as the title rather than dropped",
      JSON.stringify(noSlug.recipe.title)
    );
    var listNoItems = threw(function () { engines.run("grammar", "a list:"); });
    report(
      listNoItems === "grammar: a list needs at least one item",
      "the grammar engine refuses a list asked for with no items",
      String(listNoItems)
    );
    var transposed = engines.run("template", "a 5 minute timre for tea");
    report(
      transposed.recipe.sections[0].label === "Tea" && transposed.recipe.sections[0].seconds === 300,
      "the template engine reads a transposed pair of letters as the literal it was meant to be",
      JSON.stringify(transposed.recipe.sections[0])
    );
    var filler = engines.run("template", "a 5 minute the timer for tea");
    report(
      filler.recipe.sections[0].label === "Tea",
      "the template engine skips a filler word sitting where a literal belongs",
      JSON.stringify(filler.recipe.sections[0])
    );
    var noLabel = engines.run("template", "a 5 minute timer");
    report(
      noLabel.recipe.sections[0].label === "Minute timer",
      "a timer asked for with no label takes its label from the words that were there rather than coming out empty",
      JSON.stringify(noLabel.recipe.sections[0].label)
    );
    var badUnit = threw(function () { engines.run("template", "a 5 banana timer"); });
    report(
      typeof badUnit === "string" && badUnit.indexOf("template engine could not match") === 0,
      "a unit the template does not know is refused rather than read as a number of seconds",
      String(badUnit)
    );
    var todoNoItems = engines.run("rules", "a todo list");
    report(
      Array.isArray(todoNoItems.recipe.sections[0].items) && todoNoItems.recipe.sections[0].items.length === 0,
      "a todo asked for with no items is an empty todo rather than a missing one",
      JSON.stringify(todoNoItems.recipe.sections[0].items)
    );
    var bayesTodo = engines.run("bayes", "a todo list with items: milk, bread");
    report(
      sections(bayesTodo).join(",") === "todo",
      "the bayes engine reads a todo with items as a todo",
      JSON.stringify(sections(bayesTodo))
    );
    var bayesBareTodo = engines.run("bayes", "a todo list");
    report(
      bayesBareTodo.recipe.sections[0].type === "todo" && bayesBareTodo.recipe.sections[0].heading === "Todo list",
      "the bayes engine reads a todo with no item phrase as a todo with no items",
      JSON.stringify(bayesBareTodo.recipe.sections[0])
    );
    var bayesCounter = engines.run("bayes", "a counter for pages");
    report(
      bayesCounter.recipe.sections[0].type === "counter" && bayesCounter.recipe.sections[0].label === "pages",
      "the bayes engine reads a counter and keeps its label",
      JSON.stringify(bayesCounter.recipe.sections[0])
    );
    var bayesLongList = engines.run("bayes", "a list: apples, pears, plums, figs, dates, limes");
    report(
      bayesLongList.recipe.sections[0].type === "list" &&
        bayesLongList.recipe.sections[0].items.length === 6,
      "the bayes engine reads a list with enough items to clear its confidence",
      JSON.stringify(bayesLongList.recipe.sections[0].items)
    );
    var bayesNote = engines.run("bayes", "note: hello there friend");
    report(
      bayesNote.recipe.sections[0].type === "text" && bayesNote.recipe.sections[0].heading === "Note",
      "the bayes engine reads a note as a text section headed Note",
      JSON.stringify(bayesNote.recipe.sections[0].heading)
    );
    var bayesText = engines.run("bayes", "a text: hello there");
    report(
      sections(bayesText).join(",") === "text",
      "the bayes engine reads a text with a body as a text",
      JSON.stringify(sections(bayesText))
    );
    var bayesLow = threw(function () { engines.run("bayes", "a list: apples, pears"); });
    report(
      typeof bayesLow === "string" && bayesLow.indexOf("bayes engine could not parse") === 0,
      "the bayes engine refuses a guess below its confidence rather than answering with it",
      String(bayesLow)
    );
    var bayesUnknown = threw(function () { engines.run("bayes", "flurble glorp"); });
    report(
      typeof bayesUnknown === "string" && bayesUnknown.indexOf("bayes engine could not parse") === 0,
      "the bayes engine refuses text it cannot place at all",
      String(bayesUnknown)
    );
    var words = engines.run("grammar", "twenty five minutes timer");
    report(
      words.recipe.sections[0].seconds === 1500,
      "the grammar engine reads a number written as words",
      JSON.stringify(words.recipe.sections[0].seconds)
    );
    var tooMany = [];
    for (var i = 0; i < 30; i += 1) tooMany.push("a 5 minute timer for tea " + i);
    var overLimit = threw(function () { engines.run("grammar", tooMany.join(". ")); });
    report(
      typeof overLimit === "string" && overLimit.indexOf("internal error: parsed recipe failed validation") === 0,
      "an engine refuses its own recipe when a description compiles past the section limit",
      String(overLimit)
    );
  })();

  /* The engine branches that were reported at zero inside functions the page does
     enter: a sentence that is only the name, one that is only the description,
     an accent word that is not the last one alphabetically, a name with nothing
     slug-shaped in it on a todo (the only section that needs a storage key), a
     todo head longer than "todo list", a todo with no items in the grammar
     engine, and a single substituted letter in a template literal. */
  (function () {
    var engines = window.dayaEngines;
    var threw = function (fn) {
      try { fn(); } catch (err) { return String(err.message); }
      return null;
    };

    var nameOnly = threw(function () { engines.run("rules", 'called "Errands"'); });
    report(
      typeof nameOnly === "string" && nameOnly.indexOf("no recognizable sections") === 0,
      "a description that is only a name is refused rather than becoming an empty recipe",
      String(nameOnly)
    );
    var descOnly = threw(function () { engines.run("rules", "described as neat"); });
    report(
      typeof descOnly === "string" && descOnly.indexOf("no recognizable sections") === 0,
      "a description that is only a description is refused the same way",
      String(descOnly)
    );
    var amber = engines.run("rules", "a counter for pages, amber");
    report(
      amber.recipe.theme && amber.recipe.theme.accent === "amber",
      "an accent word that is not the last one the loop reaches still sets the theme",
      JSON.stringify(amber.recipe.theme)
    );
    /* Two accent words in one description: the loop takes the first name it
       reaches in alphabetical order and returns on every name after it, so the
       theme coming out as the first one is what proves the early return ran. */
    var twoAccents = engines.run("rules", "a counter for pages, green, amber");
    report(
      twoAccents.recipe.theme && twoAccents.recipe.theme.accent === "amber",
      "a description naming two accents takes the first the loop reaches and ignores the one after it",
      JSON.stringify(twoAccents.recipe.theme)
    );
    var noSlugTodo = engines.run("rules", 'called "!!!". a todo list');
    report(
      noSlugTodo.recipe.sections[0].storage_key === "app-todo",
      "a todo whose name has nothing slug-shaped in it falls back to a storage key rather than an empty one",
      JSON.stringify(noSlugTodo.recipe.sections[0].storage_key)
    );
    var shopping = engines.run("grammar", "a shopping list with items: milk");
    report(
      shopping.recipe.sections[0].heading === "Shopping list",
      "a todo head longer than 'todo list' names the section",
      JSON.stringify(shopping.recipe.sections[0].heading)
    );
    var grammarTodo = engines.run("grammar", "a todo list");
    report(
      Array.isArray(grammarTodo.recipe.sections[0].items) && grammarTodo.recipe.sections[0].items.length === 0,
      "the grammar engine reads a todo with no items as an empty todo",
      JSON.stringify(grammarTodo.recipe.sections[0].items)
    );
    /* A sentence that is only the name, or only the description: the splitter
       keeps newline- and semicolon-separated sentences apart, so one of them can
       be nothing but the name and the rest of the description follows it. */
    /* A duration written as "an hour" and one written as a bare number with no
       unit: the first is the only way the a/an-means-one branch is taken, and the
       second is the end of the token list the reader has to refuse. */
    /* The template engine's other shapes: a single-word todo head with nothing
       after it, a list with no colon, and a todo head with the item phrase but no
       colon either. */
    /* The rest of the template engine's fixed shapes, and the same phrases
       without the colon: a bare counter, a pomodoro, a todo whose items follow
       the head with no colon, and a text whose body follows the head the same way. */
    var bareCounter = engines.run("template", "counter");
    report(
      bareCounter.recipe.sections[0].type === "counter" && bareCounter.recipe.sections[0].label === "Count",
      "a bare counter is a counter with a default label",
      JSON.stringify(bareCounter.recipe.sections[0])
    );
    var pomodoro = engines.run("template", "pomodoro");
    report(
      pomodoro.recipe.sections[0].seconds === 1500 && pomodoro.recipe.sections[0].label === "Focus",
      "a pomodoro is a twenty-five minute timer labelled Focus",
      JSON.stringify(pomodoro.recipe.sections[0])
    );
    var todoItemsNoColon = engines.run("template", "todo with items milk");
    report(
      JSON.stringify(todoItemsNoColon.recipe.sections[0].items) === JSON.stringify(["milk"]),
      "a todo whose items follow the head with no colon still reads them",
      JSON.stringify(todoItemsNoColon.recipe.sections[0].items)
    );
    var textNoColon = engines.run("template", "text hello there");
    report(
      textNoColon.recipe.sections[0].type === "text" && textNoColon.recipe.sections[0].body === "hello there",
      "a text whose body follows the head with no colon still reads the body",
      JSON.stringify(textNoColon.recipe.sections[0])
    );
    var grammarList = engines.run("grammar", "list a, b");
    report(
      JSON.stringify(grammarList.recipe.sections[0].items) === JSON.stringify(["a", "b"]),
      "the grammar engine reads a list with no colon and no article",
      JSON.stringify(grammarList.recipe.sections[0].items)
    );
    var bareTodo = engines.run("template", "todo");
    report(
      bareTodo.recipe.sections[0].type === "todo" && bareTodo.recipe.sections[0].heading === "Todo",
      "a single-word todo head with nothing after it is a todo",
      JSON.stringify(bareTodo.recipe.sections[0].heading)
    );
    var bareList = engines.run("template", "list a, b");
    report(
      JSON.stringify(bareList.recipe.sections[0].items) === JSON.stringify(["a", "b"]),
      "a list with no colon still reads its items",
      JSON.stringify(bareList.recipe.sections[0].items)
    );
    var noColonTodo = engines.run("template", "todo list with items");
    report(
      noColonTodo.recipe.sections[0].type === "todo" && noColonTodo.recipe.sections[0].heading === "Todo list",
      "a todo head with the item phrase and no colon is still a todo",
      JSON.stringify(noColonTodo.recipe.sections[0].heading)
    );
    var anHour = engines.run("grammar", "a timer for an hour");
    report(
      anHour.recipe.sections[0].seconds === 3600,
      "a duration written as 'an hour' is read as one hour",
      JSON.stringify(anHour.recipe.sections[0].seconds)
    );
    var bareNumber = threw(function () { engines.run("grammar", "a timer for 5"); });
    report(
      bareNumber === "grammar: timer without a duration",
      "a number with no unit is refused rather than read as seconds",
      String(bareNumber)
    );
    var nameSentence = engines.run("rules", 'called "Errands"\na 5 minute timer');
    report(
      nameSentence.recipe.title === "Errands" && nameSentence.recipe.sections[0].type === "timer",
      "a name on its own line names the recipe and the line after it still becomes a section",
      JSON.stringify({ title: nameSentence.recipe.title, sections: nameSentence.recipe.sections.map(function (x) { return x.type; }) })
    );
    var descSentence = engines.run("rules", "described as neat\na 5 minute timer");
    report(
      descSentence.recipe.description === "neat",
      "a description on its own line sets the description and the line after it still becomes a section",
      JSON.stringify(descSentence.recipe.description)
    );
    var semiName = engines.run("rules", 'called "Errands"; a 5 minute timer');
    report(
      semiName.recipe.title === "Errands" && semiName.recipe.sections[0].type === "timer",
      "a semicolon ends the name the same way a full stop does",
      JSON.stringify(semiName.recipe.title)
    );
    var substituted = engines.run("template", "a 5 minute timor for tea");
    report(
      substituted.recipe.sections[0].label === "Tea" && substituted.recipe.sections[0].seconds === 300,
      "the template engine reads one substituted letter as the literal it was meant to be",
      JSON.stringify(substituted.recipe.sections[0])
    );
  })();

  /* Deterministic route through the real compose page DOM. */
  try {
    document.getElementById("description").value =
      'a 5 minute timer for tea, called "Tea"';
    document.getElementById("go").click();
    var text = document.getElementById("recipe-out").textContent;
    var parsed = JSON.parse(text);
    report(parsed.title === "Tea" &&
           parsed.sections[0].type === "timer" &&
           parsed.sections[0].seconds === 300 &&
           !document.getElementById("result-card").hidden,
           "compose page deterministic flow", text.slice(0, 120));
  } catch (e) {
    report(false, "compose page deterministic flow", e.message);
  }

  /* The download button with a recipe to write: the page builds a Blob from the
     recipe it is showing and hands it to the browser as recipe.json. The browser's
     two object-URL calls are stubbed so the blob can be read and put back after,
     because the rest of this pass drives the page as it is. */
  (function () {
    var created = [];
    var revoked = [];
    var realCreate = URL.createObjectURL;
    var realRevoke = URL.revokeObjectURL;
    URL.createObjectURL = function (blob) {
      created.push(blob);
      return "blob:daya-test-" + created.length;
    };
    URL.revokeObjectURL = function (url) {
      revoked.push(url);
    };
    try {
      document.getElementById("download").click();
    } finally {
      URL.createObjectURL = realCreate;
      URL.revokeObjectURL = realRevoke;
    }
    var blob = created[0];
    var expected = new TextEncoder().encode(
      JSON.stringify(JSON.parse(document.getElementById("recipe-out").textContent), null, 2) + "\n"
    ).length;
    report(
      created.length === 1 && blob instanceof Blob && blob.type === "application/json" &&
        blob.size === expected && revoked.length === 1 && revoked[0] === "blob:daya-test-1",
      "the download button writes the recipe it is showing as recipe.json",
      created.length + " blob(s), " + (blob ? blob.type + " " + blob.size : "none") +
        " bytes against " + expected + ", revoked " + JSON.stringify(revoked)
    );
  })();

  /* No route selected: a person gets there by unchecking the last radio, and the
     page has to build with the deterministic route rather than do nothing. */
  (function () {
    var radios = document.querySelectorAll('input[name="route"]');
    var was = [];
    radios.forEach(function (r) {
      if (r.checked) {
        was.push(r);
        r.checked = false;
      }
    });
    try {
      document.getElementById("description").value = "a 5 minute timer for tea";
      document.getElementById("go").click();
      var heading = document.getElementById("result-heading").textContent;
      var built = document.getElementById("recipe-out").textContent;
      report(
        heading.indexOf("Recipe (") === 0 && built.indexOf('"timer"') !== -1 &&
          built.indexOf("300") !== -1,
        "with no route selected the page builds with the deterministic route",
        heading + " / " + built.slice(0, 80)
      );
    } catch (e) {
      report(false, "with no route selected the page builds with the deterministic route", e.message);
    } finally {
      was.forEach(function (r) {
        r.checked = true;
      });
    }
  })();

  /* The deterministic route when the engine refuses the description: the page
     has to say it did not understand it, in the engine's own words, rather than
     leave the card as it was. */
  (function () {
    var engine = document.getElementById("engine");
    var was = engine.value;
    var radio = document.querySelector('input[name="route"][value="deterministic"]');
    if (radio) radio.checked = true;
    try {
      engine.value = "grammar";
      document.getElementById("description").value = "banana";
      document.getElementById("go").click();
      var heading = document.getElementById("result-heading").textContent;
      var notes = document.getElementById("notes").textContent;
      report(
        heading === "Not understood" && notes.indexOf("could not parse") !== -1,
        "an engine that refuses the description is reported as not understood",
        heading + " / " + notes.slice(0, 100)
      );
    } catch (e) {
      report(false, "an engine that refuses the description is reported as not understood", e.message);
    } finally {
      engine.value = was;
      document.getElementById("description").value = "";
    }
  })();

  /* A throw with no message: the page's catch falls back to String(err) when the
     thing thrown has no message, which is a real thing a runner can do. The
     engines module is replaced for the one call and put back after. */
  (function () {
    var engines = window.dayaEngines;
    var realRun = engines.run;
    var radio = document.querySelector('input[name="route"][value="deterministic"]');
    if (radio) radio.checked = true;
    try {
      engines.run = function () {
        throw "the engine gave up";
      };
      document.getElementById("description").value = "a 5 minute timer for tea";
      document.getElementById("go").click();
      var heading = document.getElementById("result-heading").textContent;
      var notes = document.getElementById("notes").textContent;
      report(
        heading === "Not understood" && notes.indexOf("the engine gave up") !== -1,
        "a throw with no message is reported by its own text",
        heading + " / " + notes.slice(0, 80)
      );
    } catch (e) {
      report(false, "a throw with no message is reported by its own text", e.message);
    } finally {
      engines.run = realRun;
      document.getElementById("description").value = "";
    }
  })();

  /* Classical engine behavior (engines live only in the browser port, so
     expectations are written out here (AI-written) rather than fixture-generated). */
  function canon(value) {
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return "[" + value.map(canon).join(",") + "]";
    var keys = Object.keys(value).sort();
    return "{" + keys.map(function (k) { return JSON.stringify(k) + ":" + canon(value[k]); }).join(",") + "}";
  }

  var engineCases = [
    { engine: "grammar", input: "twenty five minute timer for focus", check: function (r) {
      return r.sections[0].type === "timer" && r.sections[0].seconds === 1500 && r.sections[0].label === "Focus"; } },
    { engine: "grammar", input: "timer for tea of 10 minutes", check: function (r) {
      return r.sections[0].type === "timer" && r.sections[0].seconds === 600 && r.sections[0].label === "Tea"; } },
    { engine: "grammar", input: "a counter for push ups", check: function (r) {
      return r.sections[0].type === "counter" && r.sections[0].label === "push ups"; } },
    { engine: "grammar", input: "a todo list with items: rice, eggs", check: function (r) {
      return r.sections[0].type === "todo" && r.sections[0].items.length === 2; } },
    { engine: "template", input: "25 minute timre", check: function (r) {
      return r.sections[0].type === "timer" && r.sections[0].seconds === 1500; } },
    { engine: "template", input: "please make a counter for steps", check: function (r) {
      return r.sections[0].type === "counter" && r.sections[0].label === "steps"; } },
    { engine: "template", input: "shopping list with items rice, eggs and coffee", check: function (r) {
      return r.sections[0].type === "todo" && r.sections[0].items.length === 3; } },
    { engine: "bayes", input: "set a ten minute timer for study", check: function (r) {
      return r.sections[0].type === "timer" && r.sections[0].seconds === 600; } },
    { engine: "bayes", input: "track my pages", check: function (r) {
      return r.sections[0].type === "counter"; } },
    { engine: "auto", input: "a 25 minute timer for focus", check: function (r, out) {
      return out.engine === "rules" && r.sections[0].seconds === 1500; } },
    { engine: "auto", input: "twenty five minute timer", check: function (r, out) {
      return out.engine === "grammar" && r.sections[0].seconds === 1500; } },
    { engine: "auto", input: "25 minute timre", check: function (r, out) {
      return out.engine === "template" && r.sections[0].seconds === 1500; } },
    /* The same families of description through each engine's own path: a todo
       with starter items, a plain list, a text note and a counter. These are
       the shapes the engines build sections from, so they are what drives
       assemble/make and each engine's own section builder. */
    { engine: "grammar", input: "a shopping list with items: rice, eggs and coffee, called Groceries", check: function (r) {
      return r.sections[0].type === "todo" && r.sections[0].items.indexOf("eggs") !== -1; } },
    /* Issue #36: the grammar engine must give the same list the default reader
       gives, with no introducing phrase left inside the first item. */
    { engine: "grammar", input: "a shopping list with items: milk, bread and butter", check: function (r) {
      return JSON.stringify(r.sections[0].items) === JSON.stringify(["milk", "bread", "butter"]); } },
    { engine: "template", input: "a list of: milk, bread", check: function (r) {
      return r.sections[0].type === "list" && r.sections[0].items.length === 2; } },
    { engine: "grammar", input: "a text note called Notes with body: hello there", check: function (r) {
      return r.sections[0].type === "text"; } },
    { engine: "bayes", input: "a list of groceries", check: function (r) {
      return r.sections[0].type === "list" && r.sections[0].items.length === 1; } },
    { engine: "grammar", input: "a counter for pages starting at 5", check: function (r) {
      return r.sections[0].type === "counter"; } },
    { engine: "rules", input: "text: some words", check: function (r) {
      return r.sections[0].type === "text" && r.sections[0].body === "some words"; } },
    { engine: "rules", input: "a counter for pages", check: function (r) {
      return r.sections[0].type === "counter" && r.sections[0].start === 0; } },
    { engine: "rules", input: "a list: milk, bread", check: function (r) {
      return r.sections[0].type === "list" && r.sections[0].items.length === 2; } },
    { engine: "grammar", input: "a list: milk, bread", check: function (r) {
      return r.sections[0].type === "list" && r.sections[0].heading === null; } },
    { engine: "grammar", input: "pomodoro", check: function (r) {
      return r.sections[0].type === "timer" && r.sections[0].seconds === 1500; } },
    { engine: "template", input: "a todo list with items: milk and bread", check: function (r) {
      return r.sections[0].type === "todo" && r.sections[0].items.length === 2; } },
    { engine: "template", input: "a counter for pages", check: function (r) {
      return r.sections[0].type === "counter"; } },
    { engine: "bayes", input: "a text note about the meeting", check: function (r) {
      return r.sections[0].type === "text" && r.sections[0].body.length > 0; } },
    { engine: "bayes", input: "a todo list with items: milk, bread", check: function (r) {
      return r.sections[0].type === "todo" && r.sections[0].items.length === 2; } },
    { engine: "bayes", input: "text: hello world", check: function (r) {
      return r.sections[0].type === "text" && r.sections[0].body === "hello world"; } },
    /* The duration limits and the quoted name, which are the arms behind the
       engines' number handling: a timer over the schema's hour cap is capped
       and says so, a very short one is not, and a quoted name is unwrapped. */
    { engine: "grammar", input: "a 90 minute timer", check: function (r, out) {
      return r.sections[0].seconds === 3600 &&
        out.notes.join(" ").indexOf("over the 3600 second limit") !== -1; } },
    { engine: "grammar", input: "a 5 second timer", check: function (r) {
      return r.sections[0].seconds === 5; } },
    { engine: "template", input: 'a 25 minute timer for focus, called "Focus"', check: function (r) {
      return r.sections[0].seconds === 1500 && r.sections[0].label === "Focus"; } },
    { engine: "grammar", input: "twenty-five minute timer for reading", check: function (r) {
      return r.sections[0].seconds === 1500; } },
    /* The template engine's own shapes: one per template it carries, so each
       of those builders is entered rather than the two or three the phrasings
       above happen to match. */
    { engine: "template", input: "5 minute countdown", check: function (r) {
      return r.sections[0].type === "timer" && r.sections[0].label === "Countdown" &&
        r.sections[0].seconds === 300; } },
    { engine: "template", input: "timer for focus", check: function (r) {
      return r.sections[0].type === "timer" && r.sections[0].seconds === 300; } },
    { engine: "template", input: "counter", check: function (r) {
      return r.sections[0].type === "counter" && r.sections[0].label === "Count"; } },
    { engine: "template", input: "shopping list with milk and bread", check: function (r) {
      return r.sections[0].type === "todo" && r.sections[0].items.length === 2; } },
    { engine: "template", input: "errands", check: function (r) {
      return r.sections[0].type === "todo" && r.sections[0].heading === "Errands"; } },
    { engine: "template", input: "list of milk, bread", check: function (r) {
      return r.sections[0].type === "list" && r.sections[0].items.length === 2; } },
    { engine: "template", input: "list milk and bread", check: function (r) {
      return r.sections[0].type === "list" && r.sections[0].items.length === 2; } },
    /* The two duration notes, word for word: a plural unit the description
       already gave ("2 hours", not "2 hourss") and a singular one below the
       minimum ("1 second"). */
    { engine: "grammar", input: "a timer for 2 hours", check: function (r, out) {
      return r.sections[0].seconds === 3600 &&
        out.notes.join(" ").indexOf("timer of 2 hours is over the 3600 second limit; capped") !== -1; } },
    { engine: "grammar", input: "a 1 second timer", check: function (r, out) {
      return r.sections[0].seconds === 5 &&
        out.notes.join(" ").indexOf("timer of 1 second is under the 5 second minimum; raised to 5") !== -1; } },

    /* Typo tolerance in a literal word, and a duration phrase with nothing
       after it: the template engine reads "timr" as "timer" by one skipped
       character, and the grammar engine is handed an empty word list to read a
       number from and falls back to the default label. */
    { engine: "template", input: "5 minute timr for tea", check: function (r) {
      return r.sections[0].type === "timer" && r.sections[0].label === "Tea" &&
        r.sections[0].seconds === 300; } },
    { engine: "grammar", input: "5 minute timer for", check: function (r) {
      return r.sections[0].type === "timer" && r.sections[0].label === "Timer" &&
        r.sections[0].seconds === 300; } },
    /* The label goes through cap() alone: the template used to carry its own
       "|| Timer" operand, which could never run because cap() already defaults
       and the slot it read is never empty. The heading below is the assertion
       that the deletion is silent. */
    { engine: "template", input: "5 minute timer for tea", check: function (r) {
      return r.sections[0].label === "Tea"; } }
  ];

  engineCases.forEach(function (c, i) {
    var name = "engine[" + i + "] " + c.engine + " " + JSON.stringify(c.input).slice(0, 45);
    try {
      var out = window.dayaEngines.run(c.engine, c.input);
      var v = window.dayaCore.validateRecipe(out.recipe);
      if (v.errors.length) {
        report(false, name, "output failed validation: " + v.errors.join("; "));
      } else {
        report(c.check(out.recipe, out), name, canon(out.recipe).slice(0, 160) + " engine=" + out.engine);
      }
    } catch (err) {
      report(false, name, "threw: " + err.message);
    }
  });

  /* Sentences that must end in a refusal rather than a section. Each one is a
     phrase a person can type, so the engine has to say why it refused instead
     of building something the validator then rejects as an internal error. */
  function refusal(engine, text) {
    try {
      window.dayaEngines.run(engine, text);
      return null;
    } catch (err) {
      return err.message;
    }
  }

  var descOnly = refusal("template", "description: a page about tea");
  report(
    descOnly !== null && descOnly.indexOf("no recognizable sections") !== -1,
    "a description that is the whole sentence leaves no section to build",
    String(descOnly)
  );

  ["note", "a note"].forEach(function (text) {
    var noBody = refusal("bayes", text);
    report(
      noBody !== null && noBody.indexOf("bayes: text intent but no body found") !== -1,
      "a text intent with no body is refused by name: " + JSON.stringify(text),
      String(noBody)
    );
  });

  /* A todo head is not a text head. The text template reads its heading from a
     fixed map, so taking "shopping list" there built a section with no heading
     and failed validation as an internal error; the template now refuses the
     sentence and the cascade still answers it with a list. */
  ["shopping list of", "grocery list of"].forEach(function (text) {
    var refused = refusal("template", text);
    report(
      refused !== null &&
        refused.indexOf("internal error") === -1 &&
        refused.indexOf("template engine could not match") !== -1,
      "a todo head is not taken by the text template: " + JSON.stringify(text),
      String(refused)
    );
    var autoOut = null;
    try {
      autoOut = window.dayaEngines.run("auto", text);
    } catch (err) {
      autoOut = err.message;
    }
    report(
      autoOut && autoOut.recipe && autoOut.recipe.sections[0].type === "list",
      "the same sentence still comes back as a list through the cascade: " + JSON.stringify(text),
      autoOut && autoOut.recipe ? canon(autoOut.recipe).slice(0, 160) : String(autoOut)
    );
  });

  /* The guards the public surface cannot reach, handed their own input through the engine's test
     seam: no words for readNumber to read, an empty string for cap, a template whose free slot is
     followed by a literal, and an intent name outside the five. */
  var seam = window.dayaEnginesTestSeam;
  report(
    seam && seam.readNumber([], 0) === null,
    "readNumber with no words to read returns null",
    String(seam && seam.readNumber([], 0))
  );
  report(
    seam && seam.cap("") === "Timer",
    "cap of an empty string is the default label",
    JSON.stringify(seam && seam.cap(""))
  );
  var seamSpans = [{ t: "focus", start: 0, end: 5 }, { t: "timer", start: 6, end: 11 }];
  var seamMatch = seam ? seam.matchTemplate("{label} timer", seamSpans, "focus timer") : null;
  report(
    seamMatch !== null && seamMatch.label === "focus",
    "a free slot stops at the literal that follows it",
    JSON.stringify(seamMatch)
  );
  var seamNoLiteral = seam
    ? seam.matchTemplate("{label} timer", [{ t: "focus", start: 0, end: 5 }, { t: "minute", start: 6, end: 12 }], "focus minute")
    : "no seam";
  report(
    seamNoLiteral === null,
    "a free slot whose literal never arrives refuses the template",
    JSON.stringify(seamNoLiteral)
  );
  var seamUnknown = null;
  try {
    seam.bayesSlots("reminder", "remind me", { leftovers: [] }, {}, []);
  } catch (err) {
    seamUnknown = err.message;
  }
  report(
    seamUnknown !== null && seamUnknown.indexOf("reminder") !== -1,
    "an intent outside the five is refused by name",
    String(seamUnknown)
  );

  /* A list longer than the cap keeps the first fifty and says so, through
     the engine as well as through the compose box. */
  try {
    var many = [];
    for (var n = 0; n < 60; n++) many.push("i" + n);
    var capped = window.dayaEngines.run("grammar", "a list: " + many.join(", "));
    var cappedItems = capped.recipe.sections[0].items;
    report(
      cappedItems.length === 50 && capped.notes.indexOf("only the first 50 items were kept") !== -1,
      "an over-long list keeps fifty items and says so",
      cappedItems.length + " items, notes " + JSON.stringify(capped.notes)
    );
  } catch (err) {
    report(false, "over-long list", "threw: " + err.message);
  }

  /* The classifier's intent route, model-free: given what it heard, it tries
     each engine and either returns the one that produced that kind of section
     or refuses with every extractor's outcome named. */
  try {
    var runner = function (eng, text) { return window.dayaEngines.run(eng, text); };
    var matched = window.dayaClassifier.extractWithIntent("timer", "a 5 minute timer for tea", runner);
    report(
      matched && matched.engine && matched.recipe.sections[0].type === "timer" && matched.recipe.sections[0].seconds === 300,
      "an intent that an engine can produce returns that engine and its recipe",
      JSON.stringify(matched && { engine: matched.engine, sections: matched.recipe.sections })
    );
    var mismatched = null;
    try {
      window.dayaClassifier.extractWithIntent("timer", "a counter for x", runner);
    } catch (err) {
      mismatched = err.message;
    }
    report(
      mismatched !== null && mismatched.indexOf("no extractor produced it") !== -1 &&
        mismatched.indexOf("rules produced counter") !== -1 &&
        mismatched.indexOf("template produced counter") !== -1,
      "an intent nothing produces is refused with every extractor's outcome named",
      String(mismatched)
    );
    // When every engine refuses the sentence, the classifier's refusal names
    // each engine's own reason rather than only saying nothing matched.
    var allRefused = null;
    try {
      window.dayaClassifier.extractWithIntent("timer", "   ", runner);
    } catch (err) {
      allRefused = err.message;
    }
    report(
      allRefused !== null && allRefused.indexOf("rules: the description is empty") !== -1 &&
        allRefused.indexOf("grammar: no recognizable sections") !== -1,
      "when every extractor refuses, the refusal names each one's reason",
      String(allRefused)
    );
    var unsupported = null;
    try {
      window.dayaClassifier.extractWithIntent("quiz", "a quiz about capitals", runner);
    } catch (err) {
      unsupported = err.message;
    }
    report(
      unsupported !== null && unsupported.indexOf("can only extract") !== -1,
      "an intent this route cannot extract says so and builds no recipe",
      String(unsupported)
    );
    // The extractor's own fallbacks, driven directly: a runner that returns a
    // recipe with no sections, one that returns nothing at all, and one that
    // throws something with no message. Each is a branch the refusal has to
    // survive rather than a case a real engine produces.
    var emptySections = null;
    try {
      window.dayaClassifier.extractWithIntent("timer", "x", function () {
        return { recipe: { sections: null } };
      });
    } catch (err) {
      emptySections = err.message;
    }
    report(
      emptySections !== null && emptySections.indexOf("no sections") !== -1,
      "a recipe with no sections is refused as producing no sections",
      String(emptySections)
    );
    var noRecipe = null;
    try {
      window.dayaClassifier.extractWithIntent("timer", "x", function () {
        return {};
      });
    } catch (err) {
      noRecipe = err.message;
    }
    report(
      noRecipe !== null && noRecipe.indexOf("no sections") !== -1,
      "an extractor that returns no recipe at all is refused the same way",
      String(noRecipe)
    );
    // A runner whose recipe matches but carries no notes: the match is taken and
    // the notes come back as an empty list rather than undefined.
    var matchedNoNotes = null;
    try {
      matchedNoNotes = window.dayaClassifier.extractWithIntent("timer", "x", function () {
        return { recipe: { sections: [{ type: "timer" }] } };
      });
    } catch (err) {
      matchedNoNotes = err.message;
    }
    report(
      matchedNoNotes && matchedNoNotes.engine === "rules" &&
        Array.isArray(matchedNoNotes.notes) && matchedNoNotes.notes.length === 0,
      "a matching recipe with no notes comes back with an empty list",
      JSON.stringify(matchedNoNotes)
    );
    var noMessage = null;
    try {
      window.dayaClassifier.extractWithIntent("timer", "x", function () {
        throw {};
      });
    } catch (err) {
      noMessage = err.message;
    }
    report(
      noMessage !== null && noMessage.indexOf("no extractor produced it") !== -1,
      "an extractor that throws something with no message is still named",
      String(noMessage)
    );
  } catch (err) {
    report(false, "classifier intent", "threw: " + err.message);
  }

  /* The invariant the template engine's own checks used to hold: every head
     word its matcher accepts is a head word its section builders know, so a
     matched template always builds a section with a heading. The checks that
     used to throw for a bad head are gone; this is what holds the invariant
     now. */
  try {
    var textHeads = { text: "Text", note: "Note", intro: "Intro", about: "About" };
    Object.keys(textHeads).forEach(function (head) {
      var out = window.dayaEngines.run("template", head + ": some words");
      var section = out.recipe.sections[0];
      report(
        section.type === "text" && section.heading === textHeads[head],
        "the template engine builds a text section for the head '" + head + "'",
        JSON.stringify(section)
      );
    });
    ["todo", "tasks", "errands", "shopping", "grocery", "groceries", "checklist"].forEach(function (head) {
      var out = window.dayaEngines.run("template", "a " + head + " with items: one, two");
      var section = out.recipe.sections[0];
      report(
        section.type === "todo" && typeof section.heading === "string" && section.heading.length > 0,
        "the template engine builds a todo section for the head '" + head + "'",
        JSON.stringify(section)
      );
    });
    ["a list: one, two", "list of one, two", "list one, two"].forEach(function (sentence) {
      var out = window.dayaEngines.run("template", sentence);
      var section = out.recipe.sections[0];
      report(
        section.type === "list" && section.items.length >= 1,
        "the template engine builds a list for " + JSON.stringify(sentence),
        JSON.stringify(section)
      );
    });
  } catch (err) {
    report(false, "template heads", "threw: " + err.message);
  }

  /* The template engine's own defaults and its accent: a timer with no
     duration takes five minutes and says so, and an accent named in the
     sentence reaches the theme through this engine as it does through the
     others. */
  try {
    var timer = window.dayaEngines.run("template", "a timer for x minutes");
    var section = timer.recipe.sections[0];
    report(
      section.type === "timer" && section.seconds === 300,
      "a template timer with no duration takes five minutes",
      JSON.stringify(section)
    );
    report(
      (timer.notes || []).some(function (n) { return n.indexOf("used 5 minutes") !== -1; }),
      "the template engine records the duration it chose",
      JSON.stringify(timer.notes)
    );
    var teal = window.dayaEngines.run("template", "a counter for x, teal");
    report(
      teal.recipe.theme && teal.recipe.theme.accent === "teal",
      "an accent named in the sentence reaches the theme through the template engine",
      JSON.stringify(teal.recipe.theme)
    );
    var notMatched = null;
    try {
      window.dayaEngines.run("template", "a text");
    } catch (err) {
      notMatched = err.message;
    }
    report(
      notMatched !== null && notMatched.indexOf("template engine could not match") !== -1,
      "a sentence the template engine cannot match is refused by name",
      String(notMatched)
    );
  } catch (err) {
    report(false, "template defaults", "threw: " + err.message);
  }

  /* The same caps through the engines, which is the path the compose box
     actually takes: the item is truncated there too, and only the rules
     engine also records the note. */
  try {
    var engLong = "a list: " + new Array(260).join("x") + ", b";
    ["rules", "template", "grammar"].forEach(function (eng) {
      var out = window.dayaEngines.run(eng, engLong);
      var item = out.recipe.sections[0].items[0];
      report(
        item.length === 200,
        eng + " truncates an over-long list item to the cap",
        String(item.length)
      );
    });
    var rulesOut = window.dayaEngines.run("rules", engLong);
    report(
      (rulesOut.notes || []).some(function (n) { return n.indexOf("is over 200 characters") !== -1; }),
      "the rules engine records the truncation note",
      JSON.stringify(rulesOut.notes)
    );
    var engText = window.dayaEngines.run("rules", "a text: " + new Array(2100).join("y"));
    report(
      (engText.notes || []).some(function (n) { return n.indexOf("text section is over 2000 characters") !== -1; }),
      "the rules engine records the over-long text note",
      JSON.stringify(engText.notes)
    );
  } catch (err) {
    report(false, "engine limits", "threw: " + err.message);
  }

  /* The limits the describe box enforces on what a person types: an item
     longer than the cap, a text section longer than its cap, an empty list,
     and a description longer than the whole limit. Each asserts the note or
     the refusal, not just that something came back. */
  try {
    var longItem = "a list: " + new Array(260).join("x") + ", short one";
    var itemOut = window.dayaCore.describe(longItem);
    report(
      (itemOut.notes || []).some(function (n) { return n.indexOf("is over 200 characters") !== -1; }),
      "an over-long list item is truncated and the note says so",
      JSON.stringify(itemOut.notes)
    );
    report(
      itemOut.recipe.sections[0].items[0].length === 200,
      "the over-long item is cut to the cap",
      String(itemOut.recipe.sections[0].items[0].length)
    );

    var longText = "a text: " + new Array(2100).join("y");
    var textOut = window.dayaCore.describe(longText);
    report(
      (textOut.notes || []).some(function (n) { return n.indexOf("text section is over 2000 characters") !== -1; }),
      "an over-long text section is truncated and the note says so",
      JSON.stringify(textOut.notes)
    );

    // "a list:" with nothing after it is refused as unrecognisable rather than
    // reaching the "a list needs at least one item" note, which the phrasing
    // cannot produce: the pattern wants an item to match at all.
    var emptyList = null;
    try {
      window.dayaCore.describe("a list:");
    } catch (err) {
      emptyList = err.message;
    }
    report(
      emptyList !== null && emptyList.indexOf("no recognizable sections") !== -1,
      "a list with nothing after it is refused as unrecognisable",
      String(emptyList)
    );

    var tooLong = null;
    try {
      window.dayaCore.describe(new Array(8200).join("z"));
    } catch (err) {
      tooLong = err.message;
    }
    report(
      tooLong !== null && tooLong.indexOf("the description is too long") !== -1,
      "a description over the whole limit is refused",
      String(tooLong)
    );
  } catch (err) {
    report(false, "describe limits", "threw: " + err.message);
  }

  /* The description and the accent a description can carry, which fill the
     recipe's own description and theme, and two todo sections in one
     description, which is what makes the storage key unique. */
  try {
    var accented = window.dayaEngines.run("rules", "a counter for pages, indigo");
    report(
      accented.recipe.theme && accented.recipe.theme.accent === "indigo",
      "an accent named in the description colours the recipe",
      JSON.stringify(accented.recipe.theme)
    );
    var described = window.dayaEngines.run("grammar", "a counter for pages, described as a page counter");
    report(
      described.recipe.description === "a page counter",
      "a description named in the sentence fills the recipe description",
      JSON.stringify(described.recipe.description)
    );
    var twoTodos = window.dayaEngines.run(
      "grammar",
      "a todo list with items: milk. a todo list with items: bread"
    );
    var keys = twoTodos.recipe.sections.map(function (s) { return s.storage_key; });
    report(
      keys.length === 2 && keys[0] !== keys[1],
      "two todo sections in one description get different storage keys",
      JSON.stringify(keys)
    );
  } catch (err) {
    report(false, "description and accent", "threw: " + err.message);
  }

  /* The size limits: a list or todo longer than the cap keeps the first
     fifty and says so, and a text body longer than the schema allows is cut. */
  try {
    var manyItems = [];
    for (var mi = 0; mi < 60; mi++) manyItems.push("i" + mi);
    var longList = window.dayaEngines.run("rules", "a list: " + manyItems.join(", "));
    report(
      longList.recipe.sections[0].items.length === 50 &&
        longList.notes.join(" ").indexOf("only the first 50") !== -1,
      "a list over the cap keeps fifty items and says so",
      longList.recipe.sections[0].items.length + " / " + longList.notes.join(" ")
    );
    var longTodo = window.dayaEngines.run("rules", "a todo list with items: " + manyItems.join(", "));
    report(
      longTodo.recipe.sections[0].items.length === 50 &&
        longTodo.notes.join(" ").indexOf("only the first 50") !== -1,
      "a todo over the cap keeps fifty items and says so",
      longTodo.recipe.sections[0].items.length + " / " + longTodo.notes.join(" ")
    );
    var longBody = new Array(2101).join("x");
    var longText = window.dayaEngines.run("grammar", "a text: " + longBody);
    report(
      longText.recipe.sections[0].body.length === 2000,
      "a text body is cut to the schema's length",
      longText.recipe.sections[0].body.length
    );
    var words = window.dayaEngines.run("grammar", "thirty minute timer");
    report(words.recipe.sections[0].seconds === 1800, "number words are read as numbers", words.recipe.sections[0].seconds);
  } catch (err) {
    report(false, "size limits", "threw: " + err.message);
  }

  /* The deterministic parser on its own, through window.dayaCore.describe:
     each shape it recognises, the name it takes from a description, and the
     two ways it refuses - an empty description and one it cannot read. */
  try {
    var descCases = [
      ["a shopping list with items: rice, eggs and coffee", function (r) {
        return r.sections[0].type === "todo" && r.sections[0].items.length === 3; }],
      ["a list: milk, bread", function (r) {
        return r.sections[0].type === "list" && r.sections[0].items.length === 2; }],
      ["text: hello world", function (r) {
        return r.sections[0].type === "text" && r.sections[0].body === "hello world"; }],
      ["a counter for pages", function (r) {
        return r.sections[0].type === "counter"; }],
      ['a todo list with items: milk and bread, called "Groceries"', function (r) {
        return r.title === "Groceries" && r.sections[0].storage_key === "groceries-todo"; }],
      /* Issue #35: the name may come before the items as well as after them,
         and the result must be the list the description meant. */
      ['a todo list called "!!!" with items: milk', function (r) {
        return r.sections[0].storage_key === "app-todo"; }],
      ['a counter for pages, described as a page counter, indigo', function (r) {
        return r.description === "a page counter" && r.theme && r.theme.accent === "indigo"; }],
      ['a shopping list called "Groceries" with items: milk, bread', function (r) {
        return r.title === "Groceries" && r.sections[0].type === "todo" &&
          JSON.stringify(r.sections[0].items) === JSON.stringify(["milk", "bread"]); }],
    ];
    descCases.forEach(function (entry) {
      var name = "describe reads " + JSON.stringify(entry[0]).slice(0, 40);
      try {
        var out = window.dayaCore.describe(entry[0]);
        report(entry[1](out.recipe), name, JSON.stringify(out.recipe).slice(0, 160));
      } catch (err) {
        report(false, name, "threw: " + err.message.slice(0, 80));
      }
    });
    var unreadable = "";
    try {
      window.dayaCore.describe("a quiz");
    } catch (err) {
      unreadable = err.message;
    }
    report(
      unreadable.indexOf("Supported phrasings") !== -1,
      "describe refuses an unreadable description and lists the phrasings",
      unreadable.slice(0, 80)
    );
    var empty = "";
    try {
      window.dayaCore.describe("   ");
    } catch (err) {
      empty = err.message;
    }
    report(empty.indexOf("empty") !== -1, "describe refuses an empty description", empty);
  } catch (err) {
    report(false, "describe", "threw: " + err.message);
  }

  /* The prompt-and-paste path: the messages handed to an in-page model, the
     single-string prompt for an external chatbot, and the reader that pulls a
     recipe out of whatever the chatbot replied. */
  try {
    var messages = window.dayaCore.aiChatMessages("a 25 minute timer", null);
    report(
      messages.length === 6 && messages[5].content.indexOf("a 25 minute timer") !== -1,
      "ai messages carry the description as the last user turn",
      JSON.stringify(messages[messages.length - 1])
    );
    var retry = window.dayaCore.aiChatMessages("a 25 minute timer", ["title: must be a string"]);
    report(
      retry[5].content.indexOf("previous JSON failed validation") !== -1 &&
        retry[5].content.indexOf("title: must be a string") !== -1,
      "ai messages carry the validation errors on a retry",
      JSON.stringify(retry[5].content.slice(0, 120))
    );
    var flat = window.dayaCore.aiPrompt("a 25 minute timer", null);
    report(
      flat.indexOf("system:") === 0 && flat.slice(-10) === "assistant:" && flat.indexOf("a 25 minute timer") !== -1,
      "the single-string prompt flattens the messages and ends on the assistant turn",
      JSON.stringify(flat.slice(-40))
    );
    var prompt = window.dayaCore.chatbotPrompt("a 25 minute timer");
    report(
      prompt.indexOf("App description: a 25 minute timer") !== -1 && prompt.indexOf("Example recipe") !== -1,
      "the chatbot prompt carries the description and an example",
      JSON.stringify(prompt.slice(0, 80))
    );
    report(
      window.dayaCore.chatbotPrompt("   ").indexOf("<your app description here>") !== -1,
      "an empty description leaves a placeholder in the prompt",
      "placeholder missing"
    );
  } catch (err) {
    report(false, "prompt path", "threw: " + err.message);
  }

  try {
    var fenced = window.dayaCore.extractJson('Here you go:\n```json\n{"domain":"web","title":"x"}\n```');
    report(
      fenced !== null && fenced.domain === "web",
      "a recipe inside a fenced reply is read",
      JSON.stringify(fenced)
    );
    report(window.dayaCore.extractJson("no json in here") === null, "a reply with no JSON reads as null", "not null");
    report(window.dayaCore.extractJson('{"a": 1') === null, "an unclosed object reads as null", "not null");
    report(window.dayaCore.extractJson("{bad}") === null, "an unparseable object reads as null", "not null");
  } catch (err) {
    report(false, "paste reader", "threw: " + err.message);
  }

  /* An engine name nobody carries must be refused by name, and the item
     splitter must read a quoted list. */
  try {
    var unknownEngine = "";
    try {
      window.dayaEngines.run("nope", "a 5 minute timer");
    } catch (err) {
      unknownEngine = err.message;
    }
    report(unknownEngine === "unknown engine 'nope'", "an unknown engine is refused by name", unknownEngine);

    var quoted = window.dayaEngines.run("rules", 'a list: "milk", bread');
    report(
      quoted.recipe.sections[0].type === "list" &&
        quoted.recipe.sections[0].items.length === 2 &&
        quoted.recipe.sections[0].items[0] === "milk",
      "a quoted list is split without its quotes",
      JSON.stringify(quoted.recipe.sections[0].items)
    );

    var items = window.dayaEngines.run("rules", "a todo list with items: milk, bread and butter");
    report(
      items.recipe.sections[0].items.length === 3,
      "a todo splits three items with commas and an and",
      JSON.stringify(items.recipe.sections[0].items)
    );
  } catch (err) {
    report(false, "engine refusals", "threw: " + err.message);
  }

  /* The grammar and bayes engines' own refusals and defaults: a timer with
     two durations, a timer with none, a bare counter and a checklist whose
     "of" is dropped, and the sentences bayes cannot read. Each error is
     asserted on its text, because these are the sentences the page shows. */
  try {
    var refusals = [
      ["grammar", "a 5 minute 10 second timer", "grammar: two durations in one timer"],
      ["grammar", "a timer for focus", "grammar: timer without a duration"],
      ["bayes", "text", null],
      ["grammar", "", "no recognizable sections"],
      ["rules", "", "the description is empty"],
      ["template", "a 25 minute timer for", null],
      ["template", "a counter for", null],
      ["template", "timer for 25 minutes please", null],
    ];
    refusals.forEach(function (entry) {
      var got = "";
      try {
        window.dayaEngines.run(entry[0], entry[1]);
      } catch (err) {
        got = err.message;
      }
      report(
        entry[2] === null
          ? got.indexOf("engine could not") !== -1 || got.indexOf("could not match") !== -1
          : got === entry[2],
        entry[0] + " refuses " + JSON.stringify(entry[1]),
        got.slice(0, 90)
      );
    });

    var bareCounter = window.dayaEngines.run("grammar", "a counter");
    report(
      bareCounter.recipe.sections[0].label === "Count",
      "a counter with no label is called Count",
      JSON.stringify(bareCounter.recipe.sections[0])
    );
    var checklist = window.dayaEngines.run("grammar", "a checklist of milk, bread");
    report(
      JSON.stringify(checklist.recipe.sections[0].items) === JSON.stringify(["milk", "bread"]),
      "a checklist drops its of before the items",
      JSON.stringify(checklist.recipe.sections[0].items)
    );
    var filler = window.dayaEngines.run("template", "please a 25 minute timre for focus");
    report(
      filler.recipe.sections[0].seconds === 1500 && filler.recipe.sections[0].label === "Focus",
      "a filler word and a typo still match the template",
      JSON.stringify(filler.recipe.sections[0])
    );
    var typoLit = window.dayaEngines.run("template", "a 25 minute timer fro focus");
    report(
      typoLit.recipe.sections[0].seconds === 1500 && typoLit.recipe.sections[0].label === "Focus",
      "a one-letter typo in a template word still matches",
      JSON.stringify(typoLit.recipe.sections[0])
    );
    var noteText = window.dayaEngines.run("bayes", "a note about the meeting");
    report(
      noteText.recipe.sections[0].type === "text" &&
        noteText.recipe.sections[0].heading === "Note" &&
        noteText.recipe.sections[0].body === "about the meeting",
      "bayes reads a note as a text section with its heading",
      JSON.stringify(noteText.recipe.sections[0])
    );
    var bayesPomodoro = window.dayaEngines.run("bayes", "a pomodoro timer");
    report(
      bayesPomodoro.recipe.sections[0].label === "Focus" && bayesPomodoro.recipe.sections[0].seconds === 1500,
      "bayes reads a pomodoro as the 25 minute focus timer",
      JSON.stringify(bayesPomodoro.recipe.sections[0])
    );
    var bayesTimer = window.dayaEngines.run("bayes", "a 5 minute timer");
    report(
      bayesTimer.recipe.sections[0].label === "Timer" && bayesTimer.recipe.sections[0].seconds === 300,
      "a timer with no name of its own is called Timer",
      JSON.stringify(bayesTimer.recipe.sections[0])
    );
    var templatePomodoro = window.dayaEngines.run("template", "a pomodoro");
    report(
      templatePomodoro.recipe.sections[0].seconds === 1500,
      "the template engine reads a bare pomodoro too",
      JSON.stringify(templatePomodoro.recipe.sections[0])
    );
    var listItems = window.dayaEngines.run("template", "a list items");
    report(
      JSON.stringify(listItems.recipe.sections[0].items) === JSON.stringify(["items"]),
      "the template list form reads a bare word as its item",
      JSON.stringify(listItems.recipe.sections[0].items)
    );
    var grammarListItems = window.dayaEngines.run("grammar", "a list items");
    report(
      JSON.stringify(grammarListItems.recipe.sections[0].items) === JSON.stringify(["items"]),
      "the grammar list form reads it the same way",
      JSON.stringify(grammarListItems.recipe.sections[0].items)
    );
    var andMore = window.dayaEngines.run("grammar", "a 25 minute timer for focus and more");
    report(
      andMore.recipe.sections[0].label === "Focus and more",
      "a timer label keeps the words after and",
      JSON.stringify(andMore.recipe.sections[0])
    );
    var bayesColon = window.dayaEngines.run("bayes", "text: hello there");
    report(
      bayesColon.recipe.sections[0].body === "hello there",
      "bayes reads a text body after a colon",
      JSON.stringify(bayesColon.recipe.sections[0])
    );
    var focusTimer = window.dayaEngines.run("bayes", "a focus timer");
    report(
      focusTimer.recipe.sections[0].seconds === 1500,
      "bayes reads a bare focus timer as 25 minutes",
      JSON.stringify(focusTimer.recipe.sections[0])
    );
    var noDuration = "";
    try {
      window.dayaEngines.run("bayes", "a timer");
    } catch (err) {
      noDuration = err.message;
    }
    report(
      noDuration.indexOf("bayes: timer intent but no duration found") !== -1,
      "bayes refuses a timer with no duration, and says which intent it heard",
      noDuration.slice(0, 90)
    );
    /* Issue #37: the text template could never build a section, because the
       head slot took two words whenever two were there. */
    var textSection = window.dayaEngines.run("template", "note the meeting");
    report(
      textSection.recipe.sections[0].type === "text" &&
        textSection.recipe.sections[0].heading === "Note" &&
        textSection.recipe.sections[0].body === "the meeting",
      "the template engine builds a text section from a note",
      JSON.stringify(textSection.recipe.sections[0])
    );
    var checklist = window.dayaEngines.run("template", "a checklist with items: x");
    report(
      checklist.recipe.sections[0].type === "todo" &&
        JSON.stringify(checklist.recipe.sections[0].items) === JSON.stringify(["x"]),
      "a one-word todo head followed by its items still matches",
      JSON.stringify(checklist.recipe.sections[0])
    );
    var twoWordHead = window.dayaEngines.run("template", "a todo list with items: a, b");
    report(
      twoWordHead.recipe.sections[0].heading === "Todo list" &&
        twoWordHead.recipe.sections[0].items.length === 2,
      "a two-word todo head is still read as one head",
      JSON.stringify(twoWordHead.recipe.sections[0])
    );
    var bayesCounter = window.dayaEngines.run("bayes", "a counter");
    report(
      bayesCounter.recipe.sections[0].label === "Count",
      "bayes names a bare counter Count too",
      JSON.stringify(bayesCounter.recipe.sections[0])
    );
  } catch (err) {
    report(false, "engine refusals and defaults", "threw: " + err.message);
  }

  /* Bayes must admit low confidence instead of guessing. */
  try {
    window.dayaEngines.run("bayes", "quantum blockchain synergy");
    report(false, "bayes low-confidence refusal", "parsed without error");
  } catch (err) {
    report(/confident|could not/.test(err.message), "bayes low-confidence refusal", err.message);
  }

  /* Auto cascade must list every method's failure when nothing matches. */
  try {
    window.dayaEngines.run("auto", "quantum blockchain synergy");
    report(false, "auto failure lists methods", "parsed without error");
  } catch (err) {
    report(err.message.indexOf("rules") !== -1 && err.message.indexOf("bayes") !== -1,
      "auto failure lists methods", err.message.slice(0, 160));
  }

  /* Engine picker through the page DOM. */
  try {
    document.getElementById("engine").value = "grammar";
    document.getElementById("description").value = "twenty five minute timer, called Tea";
    document.getElementById("go").click();
    var heading2 = document.getElementById("result-heading").textContent;
    var parsed2 = JSON.parse(document.getElementById("recipe-out").textContent);
    report(heading2.indexOf("grammar") !== -1 && parsed2.sections[0].seconds === 1500,
      "engine picker via DOM", heading2);
    document.getElementById("engine").value = "auto";
  } catch (e) {
    report(false, "engine picker via DOM", e.message);
  }

  /* Manual chatbot route: prompt builder content. */
  try {
    var pr = window.dayaCore.chatbotPrompt('a counter for steps, called "Steps"');
    report(pr.indexOf('"type":"timer"') !== -1 &&
           pr.indexOf('a counter for steps') !== -1 &&
           pr.indexOf("Example recipe") !== -1 &&
           pr.indexOf("no markdown fences") !== -1,
           "chatbot prompt content", pr.slice(0, 100));
    var prEmpty = window.dayaCore.chatbotPrompt("   ");
    report(prEmpty.indexOf("<your app description here>") !== -1,
      "chatbot prompt empty description", prEmpty.slice(-60));
  } catch (e) {
    report(false, "chatbot prompt content", e.message);
  }

  /* The page's clipboard seam itself, kept before the checks below replace it:
     the real one is what the copy button calls, so it is driven with the
     browser's clipboard stubbed in its place - a headless page has none to
     write to - and has to hand the text through and give back the promise. */
  var realCopyText = window.dayaCopyText;
  try {
    var handed = null;
    var hadClipboard = navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: function (t) {
          handed = t;
          return Promise.resolve();
        },
      },
    });
    var returned = realCopyText("copy me");
    if (hadClipboard === undefined) {
      delete navigator.clipboard;
    } else {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: hadClipboard });
    }
    report(
      handed === "copy me" && returned && typeof returned.then === "function",
      "the page's copy seam hands the text to the browser clipboard and returns its promise",
      String(handed) + " thenable=" + String(returned && typeof returned.then)
    );
  } catch (e) {
    report(false, "the page's copy seam hands the text to the browser clipboard and returns its promise", e.message);
  }

  /* Show-prompt button reveals the prompt as selectable text and also
     puts exactly the built prompt on the clipboard seam. */
  try {
    var copied = null;
    window.dayaCopyText = function (t) { copied = t; return Promise.resolve(); };
    document.getElementById("description").value = "a todo list called Chores";
    var po = document.getElementById("prompt-out");
    po.hidden = true;
    document.getElementById("copy-prompt").click();
    var expected = window.dayaCore.chatbotPrompt("a todo list called Chores");
    report(copied === expected && po.hidden === false && po.value === expected &&
           po.style.height !== "",
      "show prompt button", String(copied).slice(0, 100));
  } catch (e) {
    report(false, "show prompt button", e.message);
  }

  /* Clipboard failure must not hide the prompt: it stays selectable. */
  try {
    window.dayaCopyText = function () { return Promise.reject(new Error("denied")); };
    var po2 = document.getElementById("prompt-out");
    po2.hidden = true; po2.value = "";
    document.getElementById("copy-prompt").click();
    report(po2.hidden === false && po2.value.indexOf("App description") !== -1,
      "prompt visible without clipboard", po2.value.slice(0, 60));
  } catch (e) {
    report(false, "prompt visible without clipboard", e.message);
  }

  /* Paste-back validation through the page DOM. */
  var VALID_JSON = '{"domain":"web","title":"Steps","theme":{"accent":"teal"},' +
    '"sections":[{"type":"counter","label":"steps","start":0}]}';
  function pasteAndValidate(text) {
    document.getElementById("pasted").value = text;
    document.getElementById("validate-pasted").click();
    return {
      heading: document.getElementById("result-heading").textContent,
      notes: document.getElementById("notes").textContent,
      out: document.getElementById("recipe-out").textContent,
    };
  }
  try {
    var r1 = pasteAndValidate(VALID_JSON);
    report(r1.heading === "Recipe (chatbot paste)" &&
           JSON.parse(r1.out).title === "Steps",
      "paste valid recipe", r1.heading);
    var r2 = pasteAndValidate("Sure! Here is the recipe:\n```json\n" + VALID_JSON + "\n```\nHope this helps");
    report(r2.heading === "Recipe (chatbot paste)" && JSON.parse(r2.out).title === "Steps",
      "paste fenced recipe with prose", r2.heading);
    var r3 = pasteAndValidate("I cannot help with that.");
    report(r3.heading === "No JSON found in the pasted answer", "paste garbage", r3.heading);
    var r4 = pasteAndValidate('{"domain":"web","title":42}');
    report(r4.heading === "The pasted answer is not a valid recipe" && r4.notes.indexOf("title") !== -1,
      "paste schema-invalid recipe", r4.heading + " | " + r4.notes.slice(0, 80));
  } catch (e) {
    report(false, "paste validation flow", e.message);
  }

  /* The manual route must not weaken validation: it is shape-only. */
  try {
    var r5 = pasteAndValidate(VALID_JSON);
    report(r5.notes.indexOf("not that the chatbot understood") !== -1,
      "paste result carries shape-not-meaning note", r5.notes.slice(0, 120));
  } catch (e) {
    report(false, "paste result carries shape-not-meaning note", e.message);
  }

  /* The revealed prompt box holds the complete prompt (byte-exact) and
     is grown to fit it: no inner scrolling, nothing truncated. */
  try {
    document.getElementById("description").value = "verify full prompt";
    document.getElementById("copy-prompt").click();
    var po3 = document.getElementById("prompt-out");
    var full = window.dayaCore.chatbotPrompt("verify full prompt");
    report(po3.value === full &&
           po3.value.indexOf("You convert an app description") === 0 &&
           po3.value.slice(-20).indexOf("verify full prompt") !== -1 &&
           po3.scrollHeight <= po3.clientHeight + 6,
      "prompt box full value, no inner scroll",
      "len " + po3.value.length + "/" + full.length +
      " scroll " + po3.scrollHeight + " vs client " + po3.clientHeight);
  } catch (e) {
    report(false, "prompt box full value, no inner scroll", e.message);
  }

  /* Classifier route, model-free parts (the 27 MB download is not part
     of this suite; real-model evidence is gathered separately). */
  try {
    var ex1 = window.dayaClassifier.extractWithIntent(
      "timer", 'a 5 minute timer for tea, called "Tea"',
      function (e, t) { return window.dayaEngines.run(e, t); });
    report(ex1.recipe.sections[0].type === "timer" && ex1.recipe.sections[0].seconds === 300,
      "classifier extract timer via " + ex1.engine, JSON.stringify(ex1.recipe.sections[0]));
    var ex2 = window.dayaClassifier.extractWithIntent(
      "todo list", 'a todo list with items: rice, eggs, called "Groceries"',
      function (e, t) { return window.dayaEngines.run(e, t); });
    report(ex2.recipe.sections[0].type === "todo" && ex2.recipe.sections[0].items.length === 2,
      "classifier extract todo via " + ex2.engine, JSON.stringify(ex2.recipe.sections[0]).slice(0, 120));
  } catch (e) {
    report(false, "classifier extraction", e.message);
  }

  /* Mismatch and unsupported intents fail honestly. */
  try {
    window.dayaClassifier.extractWithIntent("counter", 'a 5 minute timer for tea',
      function (e, t) { return window.dayaEngines.run(e, t); });
    report(false, "classifier mismatch refusal", "accepted a timer as a counter");
  } catch (err) {
    report(err.message.indexOf("counter") !== -1 && err.message.indexOf("no extractor produced") !== -1,
      "classifier mismatch refusal", err.message.slice(0, 120));
  }
  try {
    window.dayaClassifier.extractWithIntent("quiz", "a quiz about plants",
      function (e, t) { return window.dayaEngines.run(e, t); });
    report(false, "classifier unsupported intent", "built a quiz recipe");
  } catch (err) {
    report(err.message.indexOf("can only extract") !== -1,
      "classifier unsupported intent", err.message.slice(0, 120));
  }

  /* Page glue: go without loading the classifier fails visibly. */
  try {
    document.getElementById("radio-classifier").checked = true;
    document.getElementById("radio-classifier").dispatchEvent(new Event("change"));
    var loadBtnVisible = !document.getElementById("load-classifier").hidden;
    document.getElementById("go").click();
    var h0 = document.getElementById("result-heading").textContent;
    report(h0 === "Classifier not loaded" && loadBtnVisible,
      "classifier route requires tap-to-load", h0);
  } catch (e) {
    report(false, "classifier route requires tap-to-load", e.message);
  }

  /* Page glue with a synchronously-stubbed classifier: intent is heard,
     classical engines extract, validator still gates the output. */
  function resolvedSync(v) {
    return {
      then: function (f) {
        try {
          var r = f(v);
          return r && typeof r.then === "function" ? r : resolvedSync(r);
        } catch (e) {
          return { then: function () { return this; }, catch: function (cf) { cf(e); return this; } };
        }
      },
      catch: function () { return this; }
    };
  }
  try {
    window.dayaClassifier.isLoaded = function () { return true; };
    window.dayaClassifier.classify = function () {
      return resolvedSync({ label: "timer", score: 0.97, labels: ["timer"], scores: [0.97] });
    };
    document.getElementById("description").value = 'a 5 minute timer for tea, called "Tea"';
    document.getElementById("go").click();
    var hc = document.getElementById("result-heading").textContent;
    var pc = JSON.parse(document.getElementById("recipe-out").textContent);
    var nc = document.getElementById("notes").textContent;
    report(hc.indexOf("classifier") !== -1 && pc.sections[0].seconds === 300 &&
           nc.indexOf("not a probability") !== -1,
      "classifier route via DOM (stubbed model)", hc + " | " + nc.slice(0, 80));
    document.getElementById("description").value = "";
    document.querySelector('input[name="route"][value="deterministic"]').checked = true;
  } catch (e) {
    report(false, "classifier route via DOM (stubbed model)", e.message);
  }

  /* The AI prompt carries two few-shot pairs (regression pin: the
     single-example prompt made a 360M model imitate the timer shape). */
  try {
    var msgs = window.dayaCore.aiChatMessages("test description");
    report(msgs.length === 6 && msgs[0].role === "system" &&
           msgs[5].content.indexOf("test description") !== -1,
      "ai prompt has two few-shot pairs", JSON.stringify(msgs.length));
  } catch (e) {
    report(false, "ai prompt has two few-shot pairs", e.message);
  }

  /* No model/CDN network request may happen before the user taps load. */
  var resources = performance.getEntriesByType("resource").map(function (r) { return r.name; });
  var leaked = resources.filter(function (n) {
    return n.indexOf("huggingface") !== -1 || n.indexOf("jsdelivr") !== -1;
  });
  report(leaked.length === 0, "no model/CDN fetch on load", leaked.join(","));

  /* The browser-AI route must report a status, never silently assume. */
  var status = document.getElementById("browser-ai-status").textContent;
  report(status.trim().length > 20, "browser AI availability explained", status);

  /* Route: the classifier. Loaded from the stub served in place of the
     transformers module (see transformers-stub.js), then driven as a person
     would: choose the route, tap load, type a description, build. */
  var classifier = window.dayaClassifier;
  if (!classifier) {
    report(false, "the page exposes window.dayaClassifier", "missing");
    finish();
    return;
  }
  classifier.isLoaded = realClassifier.isLoaded;
  classifier.load = realClassifier.load;
  classifier.classify = realClassifier.classify;
  report(classifier.isLoaded() === false, "classifier not loaded until the tap", classifier.isLoaded());
  // The status rules, driven without a download: the sink may be absent, a
  // progress event may carry a total, and a ready event says it is ready.
  var said = [];
  var sink = function (m) { said.push(m); };
  classifier.progressMessage({ status: "progress", loaded: 1, total: 4 }, sink);
  report(said[0] === "Downloading classifier... 25%", "a progress event with a total reports a percentage", String(said[0]));
  classifier.progressMessage({ status: "ready" }, sink);
  report(said[1] === "Classifier ready.", "a ready event says the classifier is ready", String(said[1]));
  var before = said.length;
  classifier.progressMessage({ status: "progress", loaded: 1 }, sink);
  classifier.progressMessage({}, sink);
  classifier.progressMessage({ status: "progress", loaded: 1, total: 4 });
  report(said.length === before, "events with no total, and a call with no sink, say nothing", said.slice(before).join("|"));
  var radio = document.getElementById("radio-classifier");
  radio.checked = true;
  radio.dispatchEvent(new Event("change"));
  report(
    document.getElementById("load-classifier").hidden === false,
    "choosing the classifier route offers the load",
    document.getElementById("load-classifier").hidden
  );

  document.getElementById("load-classifier").click();
  report(
    readText("classifier-status") === "Loading runtime and model (~30 MB, one time)...",
    "the classifier tap says what it is about to do",
    readText("classifier-status")
  );

  var waited = 0;
  (function whenLoaded() {
    if (classifier.isLoaded() && readText("classifier-status").indexOf("Classifier loaded") === 0) {
      afterClassifierLoad();
      return;
    }
    waited += 10;
    if (waited > 3000) {
      report(false, "the classifier reports loaded", readText("classifier-status"));
      finish();
      return;
    }
    setTimeout(whenLoaded, 10);
  })();

  function afterClassifierLoad() {
    report(true, "the classifier reports loaded", "loaded");
    report(
      document.getElementById("load-classifier").hidden === true,
      "the classifier load button goes away once loaded",
      document.getElementById("load-classifier").hidden
    );
    report(
      readText("classifier-status").indexOf("kept by the browser's cache") !== -1,
      "the classifier says the model is kept for next time",
      readText("classifier-status")
    );

    var declined = "";
    try {
      classifier.extractWithIntent("quiz", "a two-question quiz", function () {
        throw new Error("no engine should run for a declined intent");
      });
    } catch (err) {
      declined = err.message || String(err);
    }
    report(
      declined.indexOf("can only extract") !== -1 && declined.indexOf("quiz") !== -1,
      "an intent with no extractor is declined, naming it",
      declined
    );

    document.getElementById("description").value = "a 25 minute timer for focus, called Focus";
    document.getElementById("go").click();
    report(
      readText("classifier-status") === "Classifying...",
      "the classifier build says it is classifying",
      readText("classifier-status")
    );

    var waitedForResult = 0;
    (function whenBuilt() {
      var heading = readText("result-heading");
      if (document.getElementById("result-card").hidden === false && heading.indexOf("classifier") !== -1) {
        report(heading === "Recipe (classifier + rules)", "a classifier recipe is shown with its engine", heading);
        var stub = window.__transformersStub || {};
        report(
          stub.pipeline >= 1 && stub.classify >= 1,
          "the module the page imported was served and its pipeline ran",
          JSON.stringify(stub)
        );
        report(
          readText("notes").indexOf("Classifier heard: 'timer'") !== -1,
          "the heard intent is reported with its score",
          readText("notes")
        );
        report(
          readText("notes").indexOf("the model wrote no JSON") !== -1,
          "the classifier route says the model wrote no JSON",
          readText("notes")
        );
        report(
          readText("recipe-out").indexOf('"timer"') !== -1,
          "the classifier recipe carries a timer section",
          readText("recipe-out")
        );
        report(readText("classifier-status") === "", "the classifier status clears after the build", readText("classifier-status"));

        /* An intent the classifier hears, on a description no engine can extract
           for it: the page's own catch reports it, with the engines' reasons. */
        var realClassify = classifier.classify;
        classifier.classify = function () {
          return resolvedSync({ label: "timer", score: 0.93, labels: ["timer"], scores: [0.93] });
        };
        document.getElementById("description").value = "banana";
        document.getElementById("go").click();
        var waitedForRefusal = 0;
        (function whenRefused() {
          if (readText("result-heading") === "Understood the intent, not the details") {
            report(
              readText("notes").indexOf("no extractor produced it") !== -1,
              "an intent the engines cannot extract for is reported, with their reasons",
              readText("notes").slice(0, 120)
            );
            classifier.classify = realClassify;

            /* The same catch with a throw that carries no message: the page
               falls back to String(err), which is the other half of what that
               line can do. extractWithIntent is replaced for the one call. */
            var realExtract = classifier.extractWithIntent;
            classifier.extractWithIntent = function () {
              throw "no engine could read that";
            };
            document.getElementById("description").value = "a 5 minute timer for tea";
            document.getElementById("go").click();
            var waitedForString = 0;
            (function whenStringCaught() {
              if (readText("notes").indexOf("no engine could read that") !== -1) {
                report(
                  readText("result-heading") === "Understood the intent, not the details",
                  "a throw with no message from the extraction is reported by its own text",
                  readText("result-heading") + " / " + readText("notes").slice(0, 90)
                );
                classifier.extractWithIntent = realExtract;
                runBrowserAiPhase();
                return;
              }
              waitedForString += 10;
              if (waitedForString > 3000) {
                classifier.extractWithIntent = realExtract;
                report(
                  false,
                  "a throw with no message from the extraction is reported by its own text",
                  readText("result-heading") + " / " + readText("notes")
                );
                finish();
                return;
              }
              setTimeout(whenStringCaught, 10);
            })();
            return;
          }
          waitedForRefusal += 10;
          if (waitedForRefusal > 3000) {
            classifier.classify = realClassify;
            report(
              false,
              "an intent the engines cannot extract for is reported, with their reasons",
              readText("result-heading") + " / " + readText("notes")
            );
            finish();
            return;
          }
          setTimeout(whenRefused, 10);
        })();
        return;
      }
      waitedForResult += 10;
      if (waitedForResult > 3000) {
        report(false, "a classifier recipe is shown", heading + " / " + readText("notes"));
        finish();
        return;
      }
      setTimeout(whenBuilt, 10);
    })();
  }

  /* extractWithIntent with runners the page would never supply: one engine
     throwing, one producing the wrong section type, and one matching. The
     point is the attempt list and the engine it settles on, which is what the
     page shows when the classifier hears an intent. */
  try {
    var heard = window.dayaClassifier.extractWithIntent("timer", "a 25 minute timer", function (engine) {
      if (engine === "rules") throw new Error("rules: not this one");
      if (engine === "grammar") return { recipe: { sections: [{ type: "counter" }] }, notes: [] };
      return { recipe: { sections: [{ type: "timer", label: "x", seconds: 1500 }] }, notes: ["from template"] };
    });
    report(heard.engine === "template", "extractWithIntent settles on the engine that matched", heard.engine);
    report(
      heard.notes.indexOf("from template") !== -1,
      "the matching engine's notes are kept",
      JSON.stringify(heard.notes)
    );
    var refused = "";
    try {
      window.dayaClassifier.extractWithIntent("timer", "a 25 minute timer", function (engine) {
        if (engine === "rules") throw new Error("rules: not this one");
        return { recipe: { sections: [{ type: "counter" }] }, notes: [] };
      });
    } catch (err) {
      refused = err.message;
    }
    report(
      refused.indexOf("rules: not this one") !== -1 &&
        refused.indexOf("produced counter") !== -1 &&
        refused.indexOf("no extractor produced it") !== -1,
      "a refusal names what every engine did",
      refused.slice(0, 120)
    );
  } catch (err) {
    report(false, "extractWithIntent", "threw: " + err.message);
  }

  /* Route 2, browser-provided AI. Chrome on this machine has no LanguageModel,
     so the page can only show its "not available" sentence; the stub below is
     the API the page asks for, not the model. It is asserted to be used, and
     it exercises both outcomes: a reply with no JSON, then a valid recipe on
     the retry, and then a model that never produces one. */
  function runBrowserAiPhase() {
    var asked = [];
    var replies = [
      "sorry, I cannot help with that",
      JSON.stringify({
        domain: "web",
        title: "From the browser model",
        sections: [{ type: "counter", label: "pages" }],
      }),
    ];
    window.LanguageModel = {
      create: function () {
        return Promise.resolve({
          prompt: function (text) {
            asked.push(text);
            return Promise.resolve(replies.length ? replies.shift() : "still no json");
          },
        });
      },
    };
    var radio = document.getElementById("radio-browser-ai");
    radio.disabled = false;
    radio.checked = true;
    document.getElementById("description").value = "a counter for pages";
    document.getElementById("go").click();

    var waited = 0;
    (function whenDone() {
      var heading = readText("result-heading");
      if (document.getElementById("result-card").hidden === false && heading.indexOf("browser AI") !== -1) {
        report(heading === "Recipe (browser AI)", "the browser AI route shows its recipe", heading);
        report(asked.length === 2, "the browser AI route retries a reply with no JSON", asked.length + " call(s)");
        report(
          asked.length > 1 && asked[1].indexOf("previous JSON failed validation") !== -1,
          "the retry carries the failure back to the model",
          asked.length > 1 ? asked[1].slice(0, 90) : "no retry"
        );
        report(
          readText("notes").indexOf("attempt 2 of 3") !== -1,
          "the recipe says which attempt produced it",
          readText("notes").slice(0, 80)
        );
        schemaRetryCase();
        return;
      }
      waited += 10;
      if (waited > 3000) {
        report(false, "browser AI route", heading + " / " + readText("notes"));
        finish();
        return;
      }
      setTimeout(whenDone, 10);
    })();

    /* A reply that is JSON but not a recipe: the page keeps the validator's
       errors and sends them back on the retry, which is a different path from a
       reply with no JSON at all. */
    function schemaRetryCase() {
      var askedAgain = [];
      var repliesAgain = [
        JSON.stringify({ domain: "web", title: "" }),
        JSON.stringify({
          domain: "web",
          title: "Second time lucky",
          sections: [{ type: "counter", label: "pages" }],
        }),
      ];
      window.LanguageModel = {
        create: function () {
          return Promise.resolve({
            prompt: function (text) {
              askedAgain.push(text);
              return Promise.resolve(repliesAgain.length ? repliesAgain.shift() : "still no json");
            },
          });
        },
      };
      document.getElementById("description").value = "a counter for pages";
      document.getElementById("go").click();
      var waitedForSchema = 0;
      (function whenAnswered() {
        if (askedAgain.length === 2 && document.getElementById("result-card").hidden === false) {
          report(
            readText("result-heading") === "Recipe (browser AI)" &&
              readText("notes").indexOf("attempt 2 of 3") !== -1,
            "a reply that is JSON the schema refuses is retried and can still succeed",
            readText("result-heading") + " / " + readText("notes").slice(0, 90)
          );
          report(
            askedAgain[1].indexOf("title:") !== -1,
            "the retry carries the validator's own error back to the model",
            askedAgain[1].slice(0, 140)
          );
          giveUpCase();
          return;
        }
        waitedForSchema += 10;
        if (waitedForSchema > 3000) {
          report(false, "a reply that is JSON the schema refuses is retried", readText("result-heading") + " / " + readText("notes"));
          finish();
          return;
        }
        setTimeout(whenAnswered, 10);
      })();
    }

    function giveUpCase() {
      var calls = 0;
      window.LanguageModel = {
        create: function () {
          return Promise.resolve({
            prompt: function () {
              calls += 1;
              return Promise.resolve("never json");
            },
          });
        },
      };
      document.getElementById("go").click();
      var waitedForGiveUp = 0;
      (function whenGivenUp() {
        var heading = readText("result-heading");
        if (document.getElementById("result-card").hidden === false && heading.indexOf("could not produce") !== -1) {
          report(calls === 3, "a model that never answers is tried three times and then refused", calls + " call(s)");
          report(
            readText("notes").indexOf("Tried 3 times") !== -1,
            "the refusal says how many attempts it made",
            readText("notes").slice(0, 90)
          );
          runWasmPhase();
          return;
        }
        waitedForGiveUp += 10;
        if (waitedForGiveUp > 3000) {
          report(false, "browser AI gives up", heading + " / " + readText("notes"));
          finish();
          return;
        }
        setTimeout(whenGivenUp, 10);
      })();
    }
  }

  /* Route 3, the in-page model. The runtime and the model are served from the
     wllama stub at the network boundary; the page's own loading, progress,
     chat call and retry logic is what runs. */
  function runWasmPhase() {
    var radio = document.getElementById("radio-wasm");
    radio.checked = true;
    radio.dispatchEvent(new Event("change"));
    report(
      document.getElementById("load-model").hidden === false,
      "choosing the in-page model offers the load",
      document.getElementById("load-model").hidden
    );
    document.getElementById("load-model").click();
    report(
      readText("wasm-status") === "Loading runtime...",
      "the load starts by naming the runtime",
      readText("wasm-status")
    );

    var waited = 0;
    (function whenLoaded() {
      if (readText("wasm-status").indexOf("Model loaded") === 0) {
        report(true, "the model reports loaded", "loaded");
        report(
          document.getElementById("model-progress").value === 1,
          "the progress bar finishes at one",
          document.getElementById("model-progress").value
        );
        build();
        return;
      }
      waited += 10;
      if (waited > 3000) {
        report(false, "the in-page model reports loaded", readText("wasm-status"));
        finish();
        return;
      }
      setTimeout(whenLoaded, 10);
    })();

    function build() {
      var stub = window.__wllamaStub || {};
      report(stub.loads === 1, "the model was loaded once", JSON.stringify(stub));
      document.getElementById("description").value = "a counter for pages";
      document.getElementById("go").click();
      var waitedForResult = 0;
      (function whenBuilt() {
        var heading = readText("result-heading");
        if (document.getElementById("result-card").hidden === false && heading.indexOf("in-page model") !== -1) {
          report(heading === "Recipe (in-page model)", "the in-page model route shows its recipe", heading);
          report(
            readText("notes").indexOf("attempt 2 of 3") !== -1,
            "the in-page route retries a reply with no JSON and says which attempt worked",
            readText("notes").slice(0, 90)
          );
          report((window.__wllamaStub || {}).chats === 2, "the chat call was made twice", JSON.stringify(window.__wllamaStub));
          failures();
          return;
        }
        waitedForResult += 10;
        if (waitedForResult > 3000) {
          report(false, "the in-page model route", heading + " / " + readText("notes"));
          finish();
          return;
        }
        setTimeout(whenBuilt, 10);
      })();
    }
  }

  /* The routes' failure paths: a clipboard that refuses, a classifier that will
     not load, one that fails to classify, and one that understands the intent
     but cannot extract the details. Each is a state the page has a message for,
     and none of them is reached by a run where everything works. */
  function failures() {
    var classifier = window.dayaClassifier;
    var realClassify = classifier.classify;
    var realExtract = classifier.extractWithIntent;
    var realLoad = classifier.load;
    var realIsLoaded = classifier.isLoaded;
    var radio = document.getElementById("radio-classifier");
    radio.checked = true;
    radio.dispatchEvent(new Event("change"));

    try {
      var realWrite = navigator.clipboard && navigator.clipboard.writeText;
      if (navigator.clipboard) {
        navigator.clipboard.writeText = function () { return Promise.reject(new Error("denied")); };
      }
      document.getElementById("copy-prompt").click();
      report(
        document.getElementById("prompt-out").value.length > 20,
        "a clipboard that refuses still shows the prompt to copy by hand",
        document.getElementById("prompt-out").value.slice(0, 40)
      );
      if (navigator.clipboard && realWrite) navigator.clipboard.writeText = realWrite;

      // A classifier that will not load: the tap answers with the reason.
      classifier.isLoaded = function () { return false; };
      classifier.load = function () { return Promise.reject(new Error("no runtime")); };
      var loadBtn = document.getElementById("load-classifier");
      loadBtn.disabled = false;
      loadBtn.hidden = false;
      loadBtn.click();
      setTimeout(function () {
        report(
          readText("classifier-status").indexOf("Classifier load failed:") === 0,
          "a classifier that will not load says so",
          readText("classifier-status")
        );
        classifier.load = realLoad;
        classifier.isLoaded = function () { return true; };

        // A classifier that loads but cannot classify.
        classifier.classify = function () { return Promise.reject(new Error("no answer")); };
        document.getElementById("description").value = "a 5 minute timer for tea";
        document.getElementById("go").click();
        setTimeout(function () {
          report(
            readText("result-heading") === "Classifier failed",
            "a classifier that fails to classify says so",
            readText("result-heading")
          );

          // An intent heard, and no extractor able to turn it into details.
          classifier.classify = function () {
            return Promise.resolve({ label: "timer", score: 0.9, labels: ["timer"], scores: [0.9] });
          };
          classifier.extractWithIntent = function () { throw new Error("no engine matched"); };
          document.getElementById("description").value = "a 5 minute timer for tea";
          document.getElementById("go").click();
          setTimeout(function () {
            report(
              readText("result-heading") === "Understood the intent, not the details",
              "an intent with no extractable details says which part failed",
              readText("result-heading")
            );
            classifier.classify = realClassify;
            classifier.extractWithIntent = realExtract;
            classifier.isLoaded = realIsLoaded;
            finish();
          }, 400);
        }, 400);
      }, 400);
    } catch (e) {
      report(false, "the routes' failure paths", e.message);
      finish();
    }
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
})();

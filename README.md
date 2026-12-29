# daya

Deterministic code generator: a chatbot (or a person) writes a small
structured recipe, daya validates it and compiles it into working code.
Same recipe in, byte-identical code out.

Live: <https://vanipy.com/daya/> (examples and the compose page at
`/daya/compose.html`, served from `docs/`).

The idea: a chatbot that cannot write code can still fill in a small
structured form. Deterministic tools do the rest. Validation reports
every problem with a field path, so the chatbot can fix its recipe and
try again without human help.

The roadmap is the [Roadmap](#roadmap): one line per item, each pointing at its issue.

## Quickstart

No dependencies, no install. Python 3 standard library only.

```sh
./daya build examples/focus-timer.json -o focus-timer.html
./daya validate examples/reading-quiz.json
./daya domains
./daya schema web
```

Open the generated `.html` in any browser. It is one self-contained
file that works offline.

## Checks

One command runs every check, locally and in CI:

```sh
pip install -r requirements-dev.txt
sh tools/check.sh
```

It lints and formats with ruff, type-checks with pyright, then runs the
tests under coverage and fails below **100%** of `dayalib/`. No exclusions,
no ignore list: a new module or a new branch arrives with its test. The
three Chrome-driven suites under `tests/browser_test*.mjs` are not pytest
tests; they run directly (`node tests/browser_test.mjs`) and need a browser
and Node 22 or newer.

## How it works

1. A recipe is a small JSON object with a `domain` field.
2. The domain pack validates the whole recipe and lists every problem
   with a path (`sections[2].choices: must be a list of 2..6 choices`).
3. A valid recipe compiles through fixed, reviewed templates. Generated
   output passes a self-check before it is written.

## From words to a recipe: daya describe (route 1 of 3)

`daya describe` turns a short plain-text description into a valid web
recipe. It is a **bounded rule-based parser**: a fixed set of documented
phrasings is recognized, anything else is reported as "not understood"
instead of guessed, and the same text always yields the same recipe.
No network, no AI service, no cost. The parsed recipe passes the same
validation as an AI-written one before it is printed, so a description
can never produce a recipe the schema would reject.

```sh
./daya describe 'a 25 minute timer for focus, called "Focus"'
./daya describe 'a todo list with items: buy rice, call ana and book the train, called "Errands"' -o errands.json
./daya build errands.json -o errands.html
```

Recognized phrasings (case-insensitive), one per sentence:

- `... called "Name"` / `named` / `titled` — the page title
- `description: ...` / `described as ...` — the description
- a color name (`indigo`, `blue`, `violet`, `rose`, `green`, `slate`) —
  the accent
- `a 25 minute timer for X` / `countdown of 90 seconds` / `pomodoro`
  (durations clamp to the schema's 5..3600 second range, with a note)
- `a counter` / `a counter for X`
- `a todo list` / `task list` / `shopping list ...`
  (`with items: a, b and c` seeds the list; a deterministic storage key
  is derived from the title)
- `a list: a, b and c` — a static list
- `text: ...` / `a note that says ...` — a text section

Anything unrecognized is listed as a note and ignored; a description
with no recognized sections fails with the list of supported phrasings.

This is route 1 (deterministic) of five text-to-recipe routes. The
`docs/compose.html` page (served at `/daya/compose.html`) offers all five
in the browser. The deterministic side is not one method but a
cascade of four offline engines, strictest first (the Snips NLU
pattern: deterministic parser first, statistical fallback; per Snips'
own write-up, deep models gave no gain over classical ones for this
kind of task - https://medium.com/snips-ai/an-introduction-to-snips-nlu-the-open-source-library-behind-snips-embedded-voice-platform-b12b1a60a41a):

1. `rules` - the regex keyword parser (a JS port of `daya describe`,
   parity-tested against fixtures in `tests/compose_fixtures.json`).
2. `grammar` - a small recursive-descent parser: number words
   ("twenty five minutes"), flexible word order ("timer for tea of 10
   minutes").
3. `template` - Chatito-style template/slot matching
   (https://github.com/rodrigopivi/Chatito) that tolerates one typo per
   word (including adjacent transpositions) and filler words.
4. `bayes` - a multinomial naive Bayes intent classifier trained in the
   page on samples generated from the same blueprints (no download),
   with rule slot filling; it reports its confidence per sentence and
   refuses to guess below a threshold.

`auto` tries them strictest first and says which engine answered; when
nothing matches, the error lists each method's reason. Every engine's
output passes the same schema validation. Rules, grammar and template
are exact only within their own grammars: an ambiguous description can
match an unintended template, so the recipe deserves a read before
building. The bayes number is a confidence score from a tiny in-page
training sample, not a calibrated probability of correctness, and the
fixture tests pin behavior on covered cases - they do not establish
semantic quality beyond them. Two more routes:
browser-provided AI (Chrome's
built-in model API, feature-detected; today it exists only on some
desktop Chrome installs, not on Android or iOS), and a small open model
(SmolLM2-360M-Instruct, ~219 MB, Apache-2.0) running in the page via
wllama/WebAssembly - downloaded from Hugging Face only on an explicit
tap, with the size shown first. Every route validates its output
against the same web schema in the page before showing it; the AI
routes retry at most 3 times and then show the validator's errors
as-is. The in-page model is chosen by real in-browser testing
(2026-11-19, all through the production page's own UI, single-thread
wasm on a desktop CPU): SmolLM2-135M (101 MB) answered a shopping-list
description with a schema-valid but wrong timer section, with both the
one-example and two-example prompts. Qwen2.5-0.5B (469 MB) produced the
correct list section but was rejected for its download size.
SmolLM2-360M imitated the wrong shape under the one-example
prompt, then produced the correct todo section with all items once the
prompt carried two examples - verified at its Q4_K_M (271 MB),
Q3_K_M (235 MB) and Q2_K (219 MB) quants (one attempt each, ~66-96 s
of inference). The page ships the Q2_K file. That is
one passing sample, not a reliability claim: speed and output quality
on phones remain untested, and the deterministic route is the reliable
default.
Model revision and sha256 are pinned in the page source.

A fourth, experimental route puts a small neural model in front of the
classical engines instead of replacing them: a zero-shot text classifier
(MobileBERT fine-tuned on MNLI, ~27 MB int8, Xenova/mobilebert-uncased-mnli
via transformers.js, plus a ~3 MB runtime; downloaded from Hugging Face and
cdn.jsdelivr.net only on an explicit tap) classifies the description's
intent among timer / counter / todo list / checklist / quiz / text notes.
The classical engines above then extract the details as usual, and an
engine's recipe is accepted only when its section types match the
classified intent; intents the engines cannot extract (quiz, text notes)
fail with an honest refusal instead of a mis-extraction, and the same
validator gates the final recipe. The model classifies only - it writes
no JSON. Measured 2026-11-19 through the production page: model load
about 3 s, three descriptions (a shopping list, a timer, a counter) each
classified correctly (scores 0.44, 0.97, 0.98). That score is a zero-shot
match score, not a probability of being right; three samples show the
wire works, not that it is reliable, multi-part descriptions are
unsupported, and speed on phones is untested.

A fifth, manual route needs no AI support in the browser at all: the
page builds a prompt (your description plus the schema and one example)
for you to copy into any AI chatbot, and validates the answer you paste
back against the same schema before showing it. Nothing is sent
anywhere by the page; the chatbot runs wherever you paste the prompt,
and validation checks the recipe's shape, not that the chatbot
understood the description.

The compose page is
AI-written tooling: pages generated from recipes keep their
self-contained, no-network property.

## Demo

The example recipes are published from `docs/`: `focus-timer.html`,
`reading-quiz.html`, `shared-list.html` and `pen-and-ink.html` as pages,
plus `shared-list-v0.1.1.xdc`, the same list packaged as a mini-app zip.

## Domains

- `web` — one self-contained HTML mini-app: styled text, lists,
  counters, quizzes, timers (with pause, resume and reset), todo
  lists (add, tick done, archive instead of delete, restore; the list
  persists in the browser's local storage) and handwriting or drawing
  sections (pre-rendered strokes drawn as inline SVG; the recipe carries only
  validated numbers, e.g. produced by
  `experiments/pengpt-handwriting/render_recipe.py`, so the build
  stays deterministic and the generated page needs no model and no
  network). No links, no images, no
  custom code: the only JavaScript is a fixed template, and every recipe
  string is data that gets escaped before it reaches the page.
- `webxdc` — wraps a `web` recipe into a complete `.xdc` mini-app (a
  zip with `index.html` and `manifest.toml`), the file format DeltaChat
  mini-apps use. Manifest strings are character-restricted so a recipe
  cannot inject TOML. No icon support yet, generated apps keep state on
  the device (no webxdc sync), and the generated `.xdc` has not yet
  been validated inside a chat client.
- `tindak-view` (proposal stage) — one focus-view page for the tindak
  webxdc shared list. The page holds no state of its own: it renders
  immutable snapshots from an owner-authored headless controller and
  writes only through the controller's commands, so merge, sync and
  restore semantics stay exactly the app's own. self_check rejects any
  output referencing localStorage, webxdc, MergeDoc or sendUpdate. No
  app uses this output yet; the controller contract is pending the
  tindak owner's confirmation. Recipes saved under the earlier domain string
  no longer load; re-save them as `tindak-view`.

More domains are planned (CLI tools, automations, app screens). Each
domain is a small pack: schema, templates, checks.

The `todo` section is the first piece aimed at an existing app: it
models the core list behavior of
[tindak](https://github.com/irvan-putra/tindak) (add, done, archive
instead of delete) as a generated companion with its own independent
storage. It is not a tindak data client: it does not read, write or
sync tindak's lists. Applying generated code to an app remains a
separate, reviewed step.

## Security

Generated pages make no network requests and contain no images or
forms. The one link exception is the optional `back` field: a relative
`.html` path validated to exclude schemes, hosts and parent traversal,
or the literal `"./"` for the directory index (the published examples
use it to link back to the index). Todo lists
keep their state in the browser's local storage under the recipe's
`storage_key`; nothing leaves the browser. Recipe
strings never enter the JavaScript block: the script
is a fixed template and a test asserts the shipped script matches it
byte for byte. Interactive behaviour is driven by `data-*` attributes
holding validated whole numbers or validated slugs.

Tested threat scope: HTML markup injection, attribute injection via
quotes, `</script>` breakout, and oversized inputs, via explicit cases
plus a 200-round seeded adversarial fuzz. JavaScript string injection
and U+2028/U+2029 line-separator escapes do not apply because no recipe
data reaches the script block. This is a tested scope statement, not an
absolute guarantee.

## Roadmap

Ideas from the [It review](https://vanipy.com/kaji/it/) (a pattern study of a source-available project, not a dependency), plus later additions with their own sources. Nothing here is built yet. Any implementation is written from scratch: It's license bars including its code in a product, so only the ideas are reused.

- **Page actions return to the agent.** A generated page could send a tap, form value or choice back to the chatbot as a structured message, so the page is a two-way surface and not a dead end. Tracked as [issue #1](https://github.com/irvan-putra/daya/issues/1).
- **Patch page state instead of regenerating.** When the agent changes something, send a small recipe change that updates the running page and keeps its state, rather than generating the whole page again. Tracked as [issue #2](https://github.com/irvan-putra/daya/issues/2).
- **A review-page recipe domain.** One page per decision set: options with their limits and non-goals, not-proposed items listed, ticks kept in the browser and a plain-text review to paste back; the method is the [Kaji note](https://vanipy.com/kaji/human-review-pages/). Tracked as [issue #13](https://github.com/irvan-putra/daya/issues/13).
- **A one-field ask page (idea).** The smallest page a chatbot needs: one field, a number with its unit and range or a choice among a few, the question, and the reason it is being asked printed beside it. Daya compiles it deterministically like any other recipe, and the value goes back through the action channel [#1](https://github.com/irvan-putra/daya/issues/1) asks for; until that exists the page prints the value for the person to copy. The reason is required by the schema, so a page cannot ask for a number without saying what it is for. From [the weight reader](https://vanipy.com/kaji/weight-reader/). Nothing built. Tracked as [issue #40](https://github.com/irvan-putra/daya/issues/40).
- Both need a schema for actions and patches, deterministic validation like the existing recipes, and tests for markup and script injection before anything ships.
- **Image redaction as a recipe domain (idea).** A generated page that handles an image (upload, annotate, share) could offer masking as a first-class step: solid masks on a canvas, re-encoded to a fresh flattened PNG so no original bytes or metadata survive. The pattern is from Image Redactor, checked against its source on the [Image Redactor note](https://vanipy.com/kaji/image-redactor/). Nothing built. Tracked as [issue #3](https://github.com/irvan-putra/daya/issues/3).
- **Decision model as a route (idea).** A Jev-style typed-decision model as another text-to-recipe route next to rules, grammar, the Bayes classifier and the in-page LLM: the schema is the set of recipe questions, the answer comes back typed with probabilities. Engines: the hosted TypeSafe Jev API, or local open weights in the Bespoke Nimble class. See [Jev and its alternatives](https://vanipy.com/kaji/jev-alternatives/). Nothing built. Tracked as [issue #4](https://github.com/irvan-putra/daya/issues/4).
- **A language where everything becomes a tree, and whether to take Unison's step (idea).** Irvan's idea for a language of his own where everything becomes an AST, human languages included, so a small NLP-style model acts on the structure instead of a large model guessing at the sentence. The existing art is surveyed at the [tree note](https://vanipy.com/kaji/ast-everything/): Universal Dependencies for syntax trees in nearly 200 languages, AMR for meaning graphs, Attempto Controlled English as a subset of English that parses without ambiguity, and Unison, where a definition is identified by the hash of its syntax tree. The wall is that a code grammar gives one canonical tree and a sentence gives several analyses, so the idea is one of two projects: a controlled subset with one reading, or a tree carrying readings with scores. For Daya the first shape is already the deterministic route taken to prose, and Unison's step (storing a recipe by the hash of its tree instead of by filename) is worth taking on its own merits whatever happens to the wider language. See [issue #15](https://github.com/irvan-putra/daya/issues/15). Nothing built.
- **A polisher stage in front of the deterministic route (idea).** The dictation pipeline's shape, applied to Daya: a small model stage (about 270 million parameters, 237 MB at a 2-bit quantisation) that only rewrites the person's words into the domain's own vocabulary, the building names, plate names and field values the recipe already declares, before the deterministic stage validates and compiles. The model never writes the recipe, so "same recipe in, byte-identical code out" is untouched, and the raw words are kept and shown beside the polished ones. It is not another route that guesses: it is a normaliser in front of the one route that does not. From the [on-device dictation note](https://vanipy.com/kaji/on-device-dictation/). Weights trained rather than published, under Gemma terms; untested on Indonesian input. Nothing built. Tracked as [issue #14](https://github.com/irvan-putra/daya/issues/14).
- **A closed-set decision route, with a working example to read (idea).** The route above has an implementation to check the schema against: [Eling](https://vanipy.com/kaji/eling/) takes a question plus a closed set of answers (noul / choice / score) with a calibrated confidence, ships four providers including the hosted Jev API, and fails open to the offline heuristic on a timeout, with the adapters and their tests written. Its command surface (ingest / recall / grep / forget, fixed JSON out) is also the shape a memory tool needs to be usable by a chatbot that cannot code. Reference only: a Rust binary against Daya's Python generator and static pages. Nothing built. Tracked as [issue #5](https://github.com/irvan-putra/daya/issues/5).
- **Image editing as a recipe domain, with the model outside the page (idea).** A recipe could describe an edit chain instead of a page: the starting image, each step as one change plus what must stay, the palette and the exact text, validated against a schema before anything runs. The page would hold the queue of steps and their state; the pixels would come from a local image model service, because a model large enough to edit well needs its own GPU and cannot live in a generated page. Ideogram 4.6 dev is a working example of the shape: a required caption structure, a verifier that refuses a bad caption before sampling, and a small LoRA that rewrites plain words into that caption. It breaks the no-network rule, so the domain would need a documented local-port exception and a test that no other host is reachable. See [the Ideogram 4.6 note](https://vanipy.com/kaji/ideogram-4-6/). Nothing built. Tracked as [issue #6](https://github.com/irvan-putra/daya/issues/6).
- **A teach-back recipe with a restatement check at each step (idea).** A recipe domain for the loop rather than a page: the topic, the steps that explain it, and after each step one check the recipe cannot skip, "the other side restates this step in its own words, without quoting", with the restatement stored as that step's result. A step passes only when its restatement covers what the step claimed; a vague or missing restatement sends the loop back to the same step with a question instead of moving on, and a run ends with the chain of restatements saved as one note. Deterministic parts: the schema, the fixed step order, the rule that a gap is a question and never a filled-in guess, and validation that every step carries a restatement before the run closes. The restatements come from whatever is talking to the page, so the page holds the structure and the record, not the judgement. See [Teach-back](https://vanipy.com/kaji/teach-back/). Nothing built. Tracked as [issue #7](https://github.com/irvan-putra/daya/issues/7).

- **A factory-definition review page as a recipe domain (idea).** Daya validates a recipe and compiles it into a page; the [Open Factory Spec](https://vanipy.com/kaji/open-factory-spec/) is the same shape applied to agent teams, and it ships JSON Schemas with no open validator: Warp's own examples are checked by a hosted service, and all 22 of them fail the spec's own v0.1 schema. A `factory` domain could take a `factory.yaml` with its workers and stages, check what the schemas can check, and compile one static page that draws the stage graph, marks the gates, and lists the cross-file rules no schema can decide. Deterministic parts: schema validation, graph layout, the report. The judgment stays with whoever reads the page, as with every Daya domain. Unverified: whether anyone wants a review page for a four-day-old format, and whether the recipe schema can stay smaller than the format it reviews. Nothing built. Tracked as [issue #8](https://github.com/irvan-putra/daya/issues/8).

- **A capture-and-extract recipe domain (idea).** Daya compiles a recipe into a page and does not guess, so the half of "giving a chatbot eyes" that belongs here is the deterministic half: a domain that takes a screenshot or a UI dump, produces a fixed JSON record with a field path on every problem the way the other domains report, and compiles a page that shows what was read so the person can correct it before anything uses it. The pixels and the inference stay outside, the same split as the image-editing idea. From the [Blind and deaf](https://vanipy.com/kaji/sight-and-hearing/) note, where the four sight routes and two hearing routes are set out with what each costs and where it breaks. Nothing built. Tracked as [issue #9](https://github.com/irvan-putra/daya/issues/9).

- **A bounded-authority payment tool: mandate in, spend record out (idea).** The deterministic half of buying, pointed at money instead of pixels: a tool that takes a bounded authority (a ceiling, a merchant or a set of them, a category, a window, one use or recurring), takes an amount, and returns a fixed JSON record of what was authorised and what was spent, then compiles a page that shows the authorisation next to the spend. The model stays outside the money: it decides what to buy, the tool decides whether that is allowed and writes down what happened. It differs from the capture-and-extract domain above in who checks the record and when: a payment record has to be checkable after the fact by somebody who was not there, which is why a refusal belongs in the page as a refusal rather than an error. From [Readable, not purchasable](https://vanipy.com/kaji/htmx-and-webmcp/). Nothing built. Tracked as [issue #10](https://github.com/irvan-putra/daya/issues/10).

- **A pass-or-fail report a chatbot can read, for validate and build (idea).** Daya is the check that [A coding agent that keeps analyzing](https://vanipy.com/kaji/agent-overthinking/) says an agent needs: with nothing to run that says the work is done, an agent has only "looks done" to go on, so it keeps reading. The recipe schema is that check, and the compose page's two model routes already feed the last validation errors back for a bounded three attempts (`MAX_ATTEMPTS = 3` in `docs/compose.html`). What the command line lacks is the same shape: `validate` and `build` print `error: <path>: <message>` lines to stderr and a one-line success, so a chatbot driving the CLI has to parse prose to learn what to fix. A report with pass or fail, every problem with its path, the output's sha256, and the same exit code would make the loop mechanical, out of values `domain.validate` already returns. Unverified: whether a chatbot reading the report does better than one reading the same lines, and whether anything consumes it yet, since no chatbot here drives Daya's CLI today. Nothing built. Tracked as [issue #11](https://github.com/irvan-putra/daya/issues/11).

- **A 3D-asset recipe domain, with the generator outside the page (idea).** Same split as the image-editing idea above: a recipe names the source image, the target (splat, mesh or both) and the background-removal setting, the domain validates it with a field path on every problem, and it compiles one self-contained page that holds the job record and shows the result in a splat viewer. The pixels come from a local [FLiTo](https://vanipy.com/kaji/flito/) service, because Apple's 4.1 GB one-step generator needs MLX or CUDA and cannot live in a generated page, so it needs the same documented local-port exception as the image-editing domain, with a test that no other host is reachable. Deterministic parts: the schema, the record (what went in, what came out, which checkpoint, the output hash), the report. Unverified: whether a splat viewer fits in a single self-contained file inside the no-network rule, and whether anyone wants a 3D page from a chatbot. Nothing built. Tracked as [issue #12](https://github.com/irvan-putra/daya/issues/12).

- **A stable error code per rule, and a vocabulary lookup beside the report (idea).** `validate` and `build` print `error: <recipe>: <line>` to stderr (`dayalib/cli.py:42`, `dayalib/cli.py:66`) and the compose page feeds the last errors back for three attempts (`MAX_ATTEMPTS = 3`, `docs/compose.html:135`); issue #11 asks for the pass-or-fail report, so the report is not the new part. What Contract adds is a code per rule next to the path: today two different rules can produce the same sentence shape, so a chatbot that has seen `sections[2].choices: must be a list of 2..6 choices` still has to read the prose to know whether the fix is a type change or a bound. A code (`E_CHOICES_COUNT`) plus a `daya vocab <code>` command that prints the rule, an example and what to write instead makes the repair mechanical and keeps the sentence for the person at the terminal, and the same values behind `--json` serve the same end, because the reader of a failure is a program. Contract's other bet is already Daya's shape: specs rather than code as the source of truth is a recipe compiled by reviewed templates. What does not transfer: the language, the compiler, the verification layer (every domain validates before it compiles) and the premise that nobody reads the code, since a recipe and the page it compiles are both read by a person and only the failure path is for a program. See [Exact and Contract](https://vanipy.com/kaji/exact-contract/). Nothing built. Tracked as [issue #16](https://github.com/irvan-putra/daya/issues/16).

- **A pooled free-router route for the compose demo (idea).** Irvan's call: good enough here at least as a demo, not as the shipping path, which makes it a sixth text-to-recipe route beside the deterministic one, the browser-provided model, the in-page model, the polisher and the manual form. The demo is the whole loop on a machine with no Chrome built-in model and no in-page download: words in, recipe out, the validator's field paths, the page compiled. Keyless is the fewest steps (`pip install freellmpool`, or a hosted keyless service, with no account and no key); freellmapi is one free key per provider pasted in once. Two things block it and both are real: `compose.html` is served over https, so a self-hosted router on `http://localhost:3000` is blocked as mixed content unless it sits behind https or the page is opened from disk; and a keyless route sends the person's words to a donated endpoint whose limits and terms nobody has read. What it would not show: a shipping path, since every user would need their own router and keys, and nothing about determinism, since it guesses at a recipe like the other model routes. See [FreeLLMAPI and the alternatives](https://vanipy.com/kaji/freellmapi/). Nothing built. Tracked as [issue #18](https://github.com/irvan-putra/daya/issues/18).
- **The guarantee stays in the schema, not the weights (idea).** Daya's premise stated as a principle: what makes a small model shippable is the constraint around it, the schema that validates and the tools that act, because a sampled token cannot be an audit and a guarantee cannot be sampled. The note that argues it also marks where control does and does not move into the weights: reasoning and tool calling did, collaboration did not, and enforcement lands on hardware and law rather than on the file. For Daya that is the case for keeping the model outside the compiler, not a limitation to grow out of. From [Outside the model, then inside the weights](https://vanipy.com/kaji/into-the-weights/). Nothing built. Tracked as [issue #19](https://github.com/irvan-putra/daya/issues/19).

- **A note recipe that rewrites only the lines it changes (idea).** Daya's promise is byte-identical output from the same recipe, and [Memora](https://vanipy.com/kaji/memora/) applies the same discipline to a document that already exists: a note in the Obsidian Kanban format is parsed into lanes and cards that keep their raw lines, so a board renders back byte for byte, an edit rewrites only the lines it changes, and the note still opens in Obsidian afterwards. A `note` domain could take a recipe describing one markdown note (title, frontmatter keys, tags, wikilinks, a checklist or a board), compile a page that edits it, and print both the whole note and the minimal diff, with the parts Daya already does: a schema that reports a field path on every problem, a writer, and tests that round-trip a fixture and compare bytes. What it would not do: read or write a real vault, since a generated page has no filesystem and no network; the person copies the note out. Unverified: whether a minimal diff can be guaranteed for input a person has edited by hand, or only for notes the recipe itself wrote. Nothing built. Tracked as [issue #20](https://github.com/irvan-putra/daya/issues/20).
- **Rex: sessions that outlive the client (idea).** A terminal whose sessions live on a server you own and continue on any device; see the [Rex note](https://vanipy.com/kaji/rex/). A generated page is a dead end once it is closed or opened elsewhere, because its state lives in that browser; Rex is a worked example of the opposite, carried by a small protocol rather than a whole application server. Nothing built. Tracked as [issue #21](https://github.com/irvan-putra/daya/issues/21).
- **Determinism plus a review a person owns (idea).** The [software-factory note](https://vanipy.com/kaji/software-factory/) now carries the Codex Community Meetup livestream of 19 Dec 2026: same recipe in, byte-identical page out is only half the claim, and the other half is who reviews the page and what they need to see. Nothing built. Tracked as [issue #22](https://github.com/irvan-putra/daya/issues/22).

- **A model-free control path for a real desktop, and why the agent does not fit here (idea).** [NOCA](https://vanipy.com/kaji/noca/) is NVIDIA's Apache-2.0 computer-use agent, and its Lite mode is the part with anything to say to Daya: the same three controllers with no model at all, every request validated and recorded, a person or a program choosing each one. That is Daya's premise, the guarantee living in the schema and the tools rather than the weights, applied to a desktop instead of a page, and it is the shape #1 and #2 would need if a generated page ever drives something rather than only showing it. What does not transfer: the runtime (Linux containers, VMs and a logged-in X11, Windows or macOS desktop, against a Python script that emits one self-contained file with no network and no target machine), the computer-use premise itself (choosing actions on a live screen is the opposite of compiling a fixed page from a recipe), and the model class it is measured with. The second habit worth naming is smaller and already asked for: NOCA verifies every artifact it deploys against a signed manifest and a digest before using it, which is the way #11's sha256 should be read, as the thing a caller checks rather than a line in a log. Nothing built. Tracked as [issue #23](https://github.com/irvan-putra/daya/issues/23).

- **A generated page as an installed app, and the capability list it would have to carry (idea).** [Pi Roam](https://vanipy.com/kaji/roam/) is a server you host yourself where everything beyond a small base is a plugin: an app is a folder with a `plugin.json` and its code, applied with `pi-roam apply`, which builds only what changed since the last apply and answers "restart needed" for a change to the base, and the built-in coding app is itself a plugin written against the same contract a third party would use. Daya cannot call it (a Pi's only surfaces are a TypeScript plugin API inside the server and a CLI over a local socket, with no token and no HTTP) and cannot run on it (a Node 26.15.1 server that hosts pages, needing a browser and a model to write the app, against a Python script that emits one self-contained file with no network). What transfers: the installable-app shape as the answer to what happens to a page after it is handed over, which is #1 and #2's open question with the honest half attached; a kind's ticks as the capability declaration a generated page lacks, carried in the recipe and checked by the validator, which is #19's premise applied to what a page may do rather than to what it says; and "restart needed" as the part of a patch that names what did not take instead of regenerating everything. What does not transfer is the multiplayer half, which has nothing to say to a generator that emits a file for one reader. Nothing built. Tracked as [issue #24](https://github.com/irvan-putra/daya/issues/24).

- **A cache-friendly prompt prefix, and a token count per compile attempt (idea).** The compose page sends the same grammar and schema before the person's words and retries up to three times, so keeping the fixed part byte-identical across attempts makes every retry after the first a cache hit on whatever hosts the model, and the report in #11 can print what a compile actually cost. From [Open models: harness, model, and the server in between](https://vanipy.com/kaji/open-models-primer/), where flash-class models are cheap because they reward cache hits. Unverified: whether the fixed part is large enough to matter at Daya's prompt sizes, and whether a keyless route caches at all. Nothing built. Tracked as [issue #25](https://github.com/irvan-putra/daya/issues/25).
- **A gate on what the browser suites cover.** The three Chrome-driven suites now print the
  ranges V8 executed in the page's own scripts (web 50/61, compose 385/510, view 15/17); the gate
  that reads them, and the one `tools/browser-checks.sh` step that runs them, are not built.
  Tracked as [issue #27](https://github.com/irvan-putra/daya/issues/27).

- [#26 Small non-LLM model demos in the page, Piper first](https://github.com/irvan-putra/daya/issues/26)
- **A wake-word demo in the page (idea).** 3.3 MB of openWakeWord, running on two clips in the browser, so the page can show a wake word without a server. Tracked as [issue #28](https://github.com/irvan-putra/daya/issues/28).
- **A time-series demo in the page (idea).** PatchTST at 0.8 MB, forecasting real air temperature on the page. Tracked as [issue #29](https://github.com/irvan-putra/daya/issues/29).
- [Mutation testing: the gate, the weekly run and the first measurement](https://github.com/irvan-putra/daya/issues/30)
- **The Android build under the same checks as everything else.** Gradle in place of `android/build.sh`, the four checks and the emulator run, with the APK measured before and after so the size the script was protecting is a number rather than a hope. Tracked as [issue #32](https://github.com/irvan-putra/daya/issues/32).
- **A store path a page could climb out of.** `storeFile` compared string prefixes, so a `..` in a `/store/...` path reached files outside the model folder. Fixed in f0d09c6 by comparing canonical paths, so a build made before that commit is the one to check. Tracked as [issue #34](https://github.com/irvan-putra/daya/issues/34).

- **A small model with some sense of style, for judging marks and layouts (idea).** Irvan's own words on 27 December 2026, after a drawn mark missed: "you literally don't have a sense of art style, which maybe we will need to add into Daya small models research". The gap is not measurement. A mark can be measured completely, and the mini-PyCon logo shows what that buys: eight first-round marks were rejected, five second-round marks were then drawn to every rule the page could write down, every one of them passes those measurements, and the choice between them was still a person's ([mini-PyCon logo page](https://vanipy.com/kaji/mini-pycon-logo/)). A small model could sit in the review path as a ranker rather than a drawer: given a set of candidate marks or layouts with the project's palette and brief, return an ordering with a one-line reason for each candidate, and show the measurements beside it so a number and a preference are never read as the same thing. Evaluation is agreement with a person's ranking, not a rubric: the mini-PyCon marks are a ready test set, eight rejected and five second-round, plus the mark Tom is drawing now, scored as pairwise agreement and rank correlation against Irvan's own ordering, with a second test set of layouts from this project's own pages; and a model that contradicts a measurement, calling an off-palette mark acceptable or ranking a sub-pixel drawing first for a 16 px slot, fails whatever its agreement. What it would not do: draw, or give a verdict that reads as a measurement. Unverified: whether a model small enough to run locally holds a style judgement rather than a preference for its own training set, and whether one person's ranking is enough to evaluate against. Nothing built. Tracked as [issue #31](https://github.com/irvan-putra/daya/issues/31); the evidence is the mini-PyCon page.
- **The three questions before a recipe automates a page (idea).** A compiled recipe answers the first of [Yoga's three questions](https://vanipy.com/kaji/ai-subset-software-engineering/) and nothing else; the other two are whether the page runs reliably and controllably, and whether the person using it is better off than with the chatbot alone. Nothing built. Tracked as [issue #39](https://github.com/irvan-putra/daya/issues/39).

## Small models that are not language models

A set of tooling pages under `docs/`, one per modality, each running its own small model in the
browser and saying what it costs before it starts. Irvan's order is the set a companion robot
needs first: speech in behind a voice-activity gate, Piper speaking back, motion from the IMU,
touch and pressure, proximity, a hand from the camera, and feedback sounds. The survey behind them,
with the exact files, sizes, licences and where each one runs, is
[issue #26](https://github.com/irvan-putra/daya/issues/26).

The rule the pages keep: a number only where the file was read, "runs here" only where it was
seen running, and "no small model that works" where that is the truth.

- [The hub](https://vanipy.com/daya/small-models.html)
- [Speech out: Piper](https://vanipy.com/daya/small-models-tts.html)
- [Speech in: a gate, then Whisper](https://vanipy.com/daya/small-models-stt.html)
- [Motion from the IMU](https://vanipy.com/daya/small-models-motion.html)
- [Touch and pressure](https://vanipy.com/daya/small-models-touch.html)
- [Proximity](https://vanipy.com/daya/small-models-proximity.html)
- [Vision: a hand from the camera](https://vanipy.com/daya/small-models-vision.html)
- [Sound effects](https://vanipy.com/daya/small-models-sfx.html)
- [Wake word](https://vanipy.com/daya/small-models-wakeword.html)
- [3D parsing](https://vanipy.com/daya/small-models-3d-parse.html)
- [Time series](https://vanipy.com/daya/small-models-timeseries.html)
- [Audio events](https://vanipy.com/daya/small-models-audio-events.html)
- [Vision on video](https://vanipy.com/daya/small-models-vision-video.html)
- [Motion: capture and generation](https://vanipy.com/daya/small-models-motion-gen.html)
- [Image generation (nothing small works)](https://vanipy.com/daya/small-models-image-gen.html)
- [Video generation (nothing small works)](https://vanipy.com/daya/small-models-video-gen.html)
- [3D generation (nothing small works)](https://vanipy.com/daya/small-models-3d-gen.html)
- [Music generation (nothing small works)](https://vanipy.com/daya/small-models-music.html)
- [Game policies and world models](https://vanipy.com/daya/small-models-worlds.html)
- [Thermal and infrared](https://vanipy.com/daya/small-models-thermal.html)
- [Radar and millimetre wave](https://vanipy.com/daya/small-models-radar.html)
- [EEG and EMG](https://vanipy.com/daya/small-models-biosignals.html)
- [Tactile and haptics](https://vanipy.com/daya/small-models-tactile.html)

## Honest limits

- daya removes the need to write code, not the need to describe the
  right result. A valid recipe can still be the wrong app.
- Deterministic generation covers only what a domain schema describes.
  Anything outside it needs a new domain or a new schema version.
- `daya describe` is not natural-language understanding: it recognizes
  the documented phrasings above and honestly reports the rest as not
  understood. Free-language input is the compose page's AI routes,
  whose phone performance and output quality are untested.
- A generated todo list persists only in the browser where it was used;
  there is no sync between devices or people.
- A generated `.xdc` has no icon yet, and its state stays on each
  device: no webxdc sync, no shared state.

## Experiments

Offline experiments live in `experiments/`. The first one,
`experiments/purpose-trained-model/`, measures how well the text-to-recipe
routes handle AI-written paraphrases and whether a small purpose-trained
model is worth building (synthetic data only, no shipped-code changes).

## Development

After cloning, run `sh ci/install-hooks.sh` once, so the identity check runs
before every commit.

```sh
python3 -m unittest discover -s tests -v
```

Tests cover validation, byte-for-byte determinism, escaping and script
injection (including a seeded adversarial fuzz), bounds, and the CLI.

Live-browser interaction tests (counter, quiz right and wrong, timer
start/pause/resume/expiry/restart/reset, todo add/toggle/archive/
restore and storage load/save) run in headless Chrome, driven from Node:

```sh
node tests/browser_test.mjs
```

The compose page has a parity suite that replays the fixtures
`tests/generate_compose_fixtures.py` writes against the browser port of
the parser and the validator, and checks the page's own routes:

```sh
node tests/browser_test_compose.mjs
```

The tindak-view pack has its own browser suite against a mock
controller (loading and ready states, rendering, add/done commands,
markup-injection safety):

```sh
node tests/browser_test_view.mjs
```

Each run prints the checks it made and then the ranges V8 executed in the
page's own scripts, for example `browser coverage (web): 1 scripts, ranges
50/61`. The files the harness injects to drive the page are left out of
that figure, so the number is the page, not the test.

## Related: text to speech (reference only)

If Daya needs text to speech, [Piper](https://github.com/OHF-Voice/piper1-gpl) is a candidate local neural TTS engine. This is a reference only: no dependency, voice download or speech feature is added here.

The engine is GPL-3.0-or-later. Voice models need a separate review: check the `MODEL_CARD` shipped with the exact voice copy and its training provenance before use or redistribution. See Piper's [voice licensing](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/LICENSING.md) and [commercial-use guidance](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md). This pointer does not establish license compatibility or grant rights to any voice.

## License

AGPL-3.0, see LICENSE.

## Model reference

[Models so far in Kaji](https://vanipy.com/kaji/models/) compares named classifier and generator artifacts, sizes, licenses and runtime limits, including Inkling 2 Mini. Catalog only; existing routes and research notes are unchanged.

---

Built with AI assistance (Instinct and others). Not everything has been reviewed by Irvan.

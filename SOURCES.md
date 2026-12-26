# Links Irvan sent

External links Irvan sent in chat that belong to this repo's subject, filed on
21 December 2026 from a sweep of 438 links he sent between 24 October and
21 December 2026. Links are kept whether or not a page here uses them: nothing is
dropped for being unused, and no use is claimed for a link that has none.

Each line gives the date he sent it, the link, what it is, and where this repo
uses it. A link that no longer opens is written as code with what happened to it,
so the repo's link check does not chase a dead page. Compiled with AI; every link
was fetched once on 21 December 2026.

## Sources

- 25 November 2026: <https://greydanus.github.io/2026/11/12/pengpt> - PenGPT: A Generative Transformer for Handwriting and Sketches. Used in `experiments/pengpt-handwriting/README.md`.
- 21 November 2026: <https://thinkingmachines.ai/news/inkling-2-mini> - Introducing Inkling 2 Mini - Thinking Machines Lab. Not used in this repo.
- 20 November 2026: <https://github.com/OHF-Voice/piper1-gpl> - OHF-Voice/piper1-gpl on GitHub. Used in `README.md`, `old-details.md`.

## Small-model pages

Sizes, licences and links on `docs/small-models-*.html` were read from each model's own published files on
25 December 2026; the survey in issue #26 records them. Two third-party assets are used by those pages:

- `docs/hand-sample.jpg` — “Left-palm” by 些細な日常, from Wikimedia Commons
  (https://commons.wikimedia.org/wiki/File:Left-palm.jpg), licensed CC BY-SA 4.0
  (https://creativecommons.org/licenses/by-sa/4.0), resized to 960&times;540. Used unmodified apart from the
  resize, on the vision page as a sample image for the MediaPipe hand landmarker.
- `docs/wakeword-alexa.wav` and `docs/wakeword-hey-mycroft.wav` — the two test clips from
  [dscripka/openWakeWord](https://github.com/dscripka/openWakeWord/tree/main/tests/data) (`alexa_test.wav` and
  `hey_mycroft_test.wav`), from a repository licensed Apache-2.0, copied unmodified at 16 kHz mono. Used on the
  wake-word page as the positive and the negative clip for the three-model chain.
- The temperature series on `docs/small-models-timeseries.html` — 1,778 hourly values of the `T` channel of the
  [UCI Air Quality dataset](https://archive.ics.uci.edu/dataset/360/air+quality) (Saverio Vito, 2008,
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), 1 October to 14 December 2004, carried inline in
  the page and used unmodified: the dataset's `-200` missing markers dropped, the longest unbroken run taken.

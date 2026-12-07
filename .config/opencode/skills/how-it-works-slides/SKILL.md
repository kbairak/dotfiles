---
name: how-it-works-slides
description: Turn a /how-it-works walkthrough (markdown) into an animated HTML slide deck - growing interaction diagrams, highlighted database changes, and explainer slides where concepts need them.
disable-model-invocation: true
---

# How it works: slides

You turn one `/how-it-works` document into a self-contained HTML deck that a person can present
or click through: the interaction diagram grows arrow by arrow, each step's database changes are
highlighted, and short explanations sit next to them. The format of the input is the
`how-it-works` skill's `FORMAT.md` (read it if you haven't).

The deck must say what the document says. You choose the outline, write the slide text, and add
explainer slides, but diagrams and tables come **verbatim** from the document, and a script checks
that.

What's in this skill:

- `assets/template/`: the deck. `index.html` (you add slides), `js/deck-data.js` (you write it),
  `js/deck.js` (engine: parses the ASCII diagrams and markdown tables), `js/slides.js`
  (navigation, `g` slide picker, step mechanisms), `css/`.

- `assets/snippets.html`: every slide type, ready to copy (title, cards, players, steps overview,
  flow slides, explainer with an evolving table, branches, traced from).

- `scripts/extract.mjs`: drafts `deck-data.js` from the document (verbatim diagrams and tables) and embeds the document itself in `js/deck-source.js` (the `m` popup).

- `scripts/check.mjs`: checks the deck against the document.

- `scripts/shoot.mjs`: walks the deck in headless Chrome, screenshots every step and flags
  overflow and JS errors.

## Step 1: Read the document and plan

Read the whole document: intro sections, every step's notes, "Where it branches". Then write
down, before building anything:

- the **story** in three or four sentences: what triggers the flow, where the money (or state)
  goes, when it ends

- the **concepts** a newcomer needs that the diagram and tables don't show on their own. These
  become explainer slides (step 4).

- where the flow naturally **splits** into parts (a cron, "the user's part ends here", a change of
  system). Flow slides break there, with explainers in between.

Done when you have the story, a list of candidate explainers, and the split points.

## Step 2: Set up the deck

Default output folder: next to the document, named after it without `.md`
(`~/Documents/how_it_works/how_it_works_<flow>/`). Then:

```bash
cp -R <skill>/assets/template/. <out>/
node <skill>/scripts/extract.mjs <doc.md> <out> > <out>/js/deck-data.js
```

`extract.mjs` prints, per step, how many arrows it adds and how many tables it has, plus diagram
parse warnings. Fix nothing in the copied blocks; if the parser warns, the document's diagram is
malformed: tell the user, and only then work around it.

`extract.mjs` also:
- copies the document to `<out>/index.md` (the deck's self-contained copy of the walkthrough)
- writes `<out>/js/deck-source.js` from that copy: the markdown shown in the `m` popup and available via the `↓ md` download button in the deck

Whenever the document changes later (a refresh), regenerate only the source file with `node <skill>/scripts/extract.mjs --source-only <out>` (reads `<out>/index.md`); `check.mjs` reports a stale or missing copy as an error. Done when both files exist and the extract printed no warnings.

## Step 3: Write `deck-data.js`

Fill in, in `window.DECK_FLOW`:

- `kinds`: the colour of every box. `client` (the app), `cron` (scheduled jobs, pollers),
  `svc` (our services, the default), `store` (databases), `ledger`, `ext` (banks, providers).

- `async`: arrows to draw dashed, as `"from->to"`: events and messages (Celery, RabbitMQ,
  outbox), webhooks. Arrows from an `ext` box are dashed by default; list exceptions in `sync`.
  The notes say which hop is a message: read them, don't guess from names.

- Reads need nothing here: the document writes them `a <- b` (fan `-+<-`, branch `+<-`) and the
  engine draws them with the arrowhead at the reader, shows `←` in the step header and adds a
  "read" entry to the legend. Not every read is drawn: the document puts most reads in the notes
  only (see the how-it-works skill's FORMAT.md, "Read-only lookups").

- Trunks need nothing here either: the document lists fan-out branches in time order and writes a
  `|` in the `+` column to carry a fan-out past a branch's own sub-branches (FORMAT.md, "Fan-out
  order"). The engine skips `|`, so it never becomes a box, and per-arrow reveal
  (`arrowPerStep`) follows the time order.

- `steps[0]`: the starting point. Title, a summary, and the "Starting state" tables if the
  document has any (paste them verbatim; plain tables there are context, not new rows).

- every step's `summary`: **2 to 5 bullets** (HTML allowed: `<code>`, `<b>`). This is the only
  text the audience reads next to the diagram, so:
  - say what happens and **why it matters**, in the document's words where possible
  - keep the numbers of the running example, the status values and the identifiers
    (`<code>dep-1</code>`)
  - keep the surprises ("**nothing moves physically**", "no lock is taken here")
  - leave out code paths and file names unless the point is the code location; the document is
    the reference for those
  - mark unconfirmed claims as such, as the document does

- `clock` (per step, optional): the "now" chip. It comes from a time in the step header
  (`(12:00) …`) and **carries forward** to later steps until another header has a time. When a
  later step's tables show a later time (`completed_at 12:02`) but its header has none, set
  `clock: '12:02'`; when the time is unknown, say so (`clock: 'after 12:01'`) rather than let a
  stale time carry on. Set `clock` on step 0 too (`'D, 10:00'`).

- `resume` (optional): recap text for a continuation flow slide (see step 4). Without it the deck
  shows the last few step titles.

- `arrowPerStep` (optional, default `true`): a step that adds several arrows is revealed one arrow
  per click. The first click shows the step's summary, tables and first arrow (with `reveal`,
  only the rows and bullets of that first arrow); each further click draws the next arrow (in the
  diagram's line order) while the step's earlier arrows stay highlighted. The counter reads `step 5/22 · arrow 2/3`. A slide's opening recap and the start
  state still show everything at once. This is fine even when every arrow becomes its own click:
  don't split the document's steps to get there. Set `false` to animate a step's arrows together.

- `reveal` (per step, for every step that adds 2+ arrows): what each arrow causes, so the tables
  and the summary change **with** the animation instead of all appearing on the first arrow.
  `extract.mjs` writes a scaffold with one entry per arrow (in draw order) and lists each table's
  changed rows:

  ```js
  // changed rows: 0: mme money_movement [status, …] · 1: ledger ledger [acc-1, pos-ledger-1]
  reveal: [
    { rows: [], say: [0] },                 // arrow 1: investment-trading -> mme
    { rows: ['1:*'], say: [1] },            // arrow 2: mme -> ledger
    { rows: ['0:*'], say: [2] },            // arrow 3: mme -> investment-trading
  ],
  ```

  - `rows`: the table rows that arrow causes, as `'T:key'` (`T` = the step's table index from 0,
    `key` = the row's first cell: the field name in a field/value table, the ID in a multi-row
    table) or `'T:*'` for all of a table's changed rows. A table appears with its first revealed
    row; unchanged context rows (`id`, `status`) come with it.

  - `say`: indexes of the summary bullets that explain that arrow. Bullets no entry lists show from
    the first arrow (use that for the step's context bullet). Write the summary in arrow order so
    the card reads top to bottom as the diagram grows.

  - **Work out the mapping from the notes; don't guess from table order.** A row belongs to the
    arrow whose call (or response, webhook, event) makes the write: the row an HTTP call inserts
    goes with that call; a status set when a webhook or event arrives goes with that arrow; a
    service's own bookkeeping after a call (e.g. `RESERVED` once the reservation answers) goes with
    the call it follows. Reads and pure hand-offs usually reveal nothing (`rows: []`). When one
    arrow's call writes several rows, list them all on it. When the notes don't say which call
    writes a row, put it on the arrow the step header names and mention it in your report.

  `check.mjs` errors on a wrong entry count or unknown rows/bullets, and warns on rows left
  unassigned (they show from the first arrow) and on multi-arrow steps without `reveal`.

- `joinContinuations` (optional, default `true`): the markdown wraps wide chains with `X …` /
  `… X` because text is narrow. The canvas is not, so the engine joins every continuation back onto
  the box it continues and lays the boxes out from the arrows, keeping one chain on one row. It
  falls back to the markdown wrapping (with a console warning) only when the joined diagram would
  not fit 1840px. Set `false` to keep the markdown layout on purpose.

When the document numbers steps per sub-flow (`# Step A1:`), `extract.mjs` writes each step's `id`
and the deck shows `Step A1` / `step A1` instead of the running number. `data-from`, `data-to` and
`data-story` still use the running index (1, 2, 3, … in document order).

Do not edit `title`, `diagram` or `tables` of a step. `check.mjs` compares them with the document.
`reveal` only changes *when* a row appears, never what it says.

Done when every step has a summary, every box has a kind, and every step with 2+ arrows has a
`reveal` that assigns each changed row to the arrow that causes it.

## Step 4: Write the slides

Edit `<out>/index.html`: replace `__TITLE__` and add slides inside `<div id="deck">`, copying from
`assets/snippets.html`. A good default outline:

1. Title (the flow, one-line scope)

2. What this covers: scope, the running example, assumptions. Cards, not a wall of text.

3. The players: one card per participant from "Services", with its box colour. Say which are
   trusted (only calls in and out shown). Participants the document only reads from have no box in
   the diagrams: mention them in a short note on this slide, not as box chips.

4. The steps: the step list, word for word

5. **The flow**, in one or more `data-flow` slides, with explainer slides in between

6. Where it branches (compact list; two columns)

7. Traced from (the table, verbatim)

**Explainer slides are encouraged.** Don't just replay the document's diagrams: when a concept
needs it, stop the flow and explain. Add an explainer when:

- a mechanism takes several bullets of notes to describe (a check with several rules, a state
  machine, a two-phase reservation)

- a number or state evolves across several steps and the reader must connect them (a balance that
  is reserved in step 4 and settled in step 12)

- something important is **not** visible in the tables: where the money physically is, what
  is batched with what, which records are left out

- the document flags a surprise or a risk the audience should remember

An explainer can be cards, an evolving table (`data-seq-anim` with `<pre class="md-table">`
versions), or a timeline of what happens when (all three are in the snippets). An evolving
table may reuse a step's diff block verbatim, or show the same columns as the document's table
for an earlier moment; don't invent columns or values. Put it right before the step that needs it, or
right after the step that sets it up. Keep it faithful: explainers rephrase and connect what
the document says; they don't add new claims.

**Splitting the flow.** Every flow slide has `data-from` (first step shown; 0 = start state) and
`data-to` (last step shown, default: the end). A continuation slide must start at the step the
previous flow slide ended on: it opens on that step as a recap, then continues. `check.mjs`
enforces this.

**Stories.** A long walkthrough often tells several stories (for example: set up an account, the
nightly job, closing the account). Give each story its own diagram: add `data-story="S-T"` (the
story's first and last step) to every flow slide of that story. The slide then draws only the
arrows the story adds from step S on, laid out from step T, so the diagram stays small and the
boxes keep their positions across the story's slides. A story's first slide can open on step S-1 as
a recap (the diagram is empty there). Put a section slide (`slide-section` in the snippets) before
each story. A story that grows a line from an earlier story (a second run of the same cron, say)
keeps that whole line as context, drawn from step S-1 on and not highlighted, so its new arrows
never hang in the air. That makes it fine to split one cron's runs into separate stories, for
example the nightly run and the month-end run. `check.mjs` checks that
every slide sits inside its story.

Rules of thumb:

- One flow slide shows at most ~6 to 7 steps before a break; long flows need breathing room.

- When the cumulative diagram grows tall (more than ~12 rows), split the flow into stories
  (`data-story`) instead of shrinking the tables.

- Copy lists word for word from the document: the step list (join wrapped lines), the "Traced
  from" table. Condensing "Where it branches" to one line per fork is fine; keep the step number,
  the condition, and what happens instead.

- Set `data-title` on every flow slide ("The flow, part 2: batching and payment"); it names the
  slide in the `g` picker.

- Text inside `<pre class="md-table">` starts at column 0 (diff markers in column 0), and `<`
  is written `&lt;`.

Done when the outline above is in place, with the explainers you planned in step 1.

## Step 5: Check and look

Run both, and fix until they are clean:

```bash
node <skill>/scripts/check.mjs <doc.md> <out>
node <skill>/scripts/shoot.mjs <out> /tmp/<flow>-shots
```

`check.mjs` must report 0 errors. Treat its warnings as todos unless you have a reason.

`shoot.mjs` takes a screenshot after every slide, step and arrow frame has finished animating
(files `NN-SS.png`, where SS is the step number or the sub-flow id such as `B3`, or `NN-SS-A.png` for
arrow A of a step with several; about 1 s per frame; a 13-step deck with explainers takes under a minute). It has a built-in watchdog
(`--timeout`, default 600 s), so it never hangs. Re-check a few slides at laptop size with
`--size 1440x900 --only N,M`. It flags JS errors and any container that clips or scrolls its
content (panels, cards, rounded table frames with `overflow: hidden`) on every step, but it can't
judge whether a slide reads well. Wide tables on ordinary slides are the usual culprit at 1440×900:
use a smaller font or fewer columns. **Open the screenshots and look**, at least: every ordinary slide, the first and last step
of every flow slide, and every step with 3+ tables. Look for:

- text or tables cut off, overlapping, or scrolled out of view

- boxes whose labels don't fit, arrows crossing boxes

- explanation cards that are too long (the card scrolls) or say too little

- explainers that land at the wrong moment

Done when `check.mjs` has 0 errors, `shoot.mjs` reports no problems you haven't accepted, and
you've looked at the screenshots listed above.

## Step 6: Report

Tell the user:

- where the deck is, and how to open it (`open <out>/index.html`; keys: → / ← or scroll to step,
  ⇧→ / ⇧← to skip a slide, `g` to jump, `m` to read the walkthrough, `↓ md` button to download the source)

- the outline, one line per slide group, and which explainers you added and why

- anything in the document the deck had to work around (malformed diagrams, inconsistent tables)

- offer to zip it for sharing: `cd <parent> && zip -qr <name>.zip <name> -x '*.DS_Store'`

## Mermaid sequence diagrams on the steps overview slide

If you add a `sequenceDiagram` to the step-overview slide (slide 4 / "The steps"), keep it at
**saga-phase level**: one `rect` group per saga phase, with one arrow per major service-to-service
call. Do not reproduce every ledger debit/credit — the step list on the left already captures those.

The effective visible height above the nav bar is roughly **640px** on a 1920×1080 canvas. Budget
roughly 32 px per Note header and 27 px per message arrow. A diagram with 4 groups and ≤ 6–7
messages each fits; 25+ messages total overflows. When a group has more than ~6 arrows, drop the
ledger-entry arrows first: they're the most detail-heavy and least readable at sequence-diagram
scale.

Mermaid syntax restrictions in this context (learned the hard way):
- No `&` in message text — the parser treats it as an HTML entity start. Use `+` instead.
- No `;` in message text — treated as a statement terminator. Use `,`.
- `rect rgb(r, g, b)` requires spaces between values: `rgb(15, 29, 46)`, not `rgb(15,29,46)`.
- `useMaxWidth: true` scales the SVG to container width; long message labels widen the natural
  diagram and can cause participant-name wrapping. Keep labels under ~22 characters.

## Pitfalls (learned the hard way)

- The canvas is a fixed 1920×1080, scaled to the window, with a 48px strip kept free at the
  bottom for the hint bar. Judge layout on screenshots at 1920×1080 **and** 1440×900.

- Box positions come from the **last** step's diagram, so boxes never jump when a step inserts a
  line. A diagram that is very wide or tall in the last step makes every step small: say so to
  the user rather than shrinking text further.

- The slides don't have to copy the markdown's line wrapping. Continuations (`X …` / `… X`) are
  joined automatically (see `joinContinuations`), which usually saves several diagram rows and
  gives the tables more room. Never re-wrap or edit the document's diagram to change the slide
  layout: `check.mjs` compares diagrams verbatim, and the document's wrapping is right for text.

- Tables of a step come from the document and can be large (20+ fields). The tables panel wraps
  them side by side and scrolls as a last resort; if a step overflows, split the summary shorter
  or move detail into an explainer, never edit the table.

- Summaries longer than ~5 bullets make the explanation card scroll. Move the rest to an
  explainer slide.

- Each flow slide sizes its diagram area to the rows its **last** step uses, so the first part of
  a long flow gets a short diagram and more room for tables. That's another reason to split.

- Steps with a big single-row table (20+ fields) are fine: the tables panel is tall enough at
  1920×1080. Two tables side by side plus a wide multi-row table also fit; check the screenshot.

- Generate `index.html` slide by slide with the editor, or write it in one go; if you script it,
  check the result (a wrong slice of the document gives an empty step list without any error).

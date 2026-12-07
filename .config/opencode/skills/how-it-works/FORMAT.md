# Format

## Document skeleton

```
# How it works: <flow>

## Traced from

## What this covers

## Services

## Conventions

## Steps

---

# Step 1: <one-liner>

## Interaction diagram

## Database changes

## Notes

---

# Step 2: <one-liner>

...

---

# Where it branches
```

- **Traced from**: one row per repository traced, and the date the walkthrough was written. A
  refresh diffs against these commits.

  ```
  Written on 2026-11-05.

  | repository        | commit  | commit date | branch | uncommitted changes |
  |-------------------|---------|-------------|--------|---------------------|
  | `services/app`    | 16d46e7 | 2026-10-29  | master | no                  |
  | `services/mme`    | ff0b0f3 | 2026-11-03  | main   | no                  |
  ```

- **What this covers**: it is the happy path; which variant (the branches chosen in the
  interrogation); the running example; assumptions about the starting state (e.g. "the user already
  has a profile").

- **Services**: one bullet per participant, `name`: what it is and what it owns in this flow. Say
  which grouping you chose (e.g. "modules of the monolith are treated as separate services") and
  which services are treated as trusted, and which are only read from and so not drawn. Then list
  what an arrow can mean (HTTP API call, webhook, Celery/RabbitMQ message with the broker left
  out).

- **Conventions**: how IDs, timestamps and omitted fields are shown (see "Database changes"), and
  the diagram conventions the reader needs: left arrows are reads, fan-out branches are in time
  order, and `|` carries a fan-out past a branch's own sub-branches (see "Interaction diagram").

- **Steps**: a numbered list of the step one-liners, word for word as in the step headers, so the
  reader can see the whole flow before diving in.

- **Step headers**: `# Step N: <one-liner>`, a plain sentence about what happens (e.g.
  "`investment` asks `mme` to settle, and `mme` settles the reservation in `ledger`"). Put a time
  of day in the header when a cron drives the step: `# Step 12: (Next day, 06:30) ...`.

- **Sub-flows** (optional, for long walkthroughs that tell several stories, e.g. set up an account,
  the nightly job, close the account): number the steps per sub-flow with a letter, `A1`, `A2`, …,
  `B1`, … (headers `# Step A1: <one-liner>`, references "step B3", "steps A9–A12"). In "Steps",
  put a bold heading before each sub-flow (`**A. Account setup: …**`) and write the items as
  `A1. <one-liner>`. Say in "What this covers" what each letter stands for.

- Separate steps with `---`.

- **Where it branches**: one bullet per branch point not taken, in flow order: the condition, its
  `file:line`, and one sentence on what happens instead. Mention the step where the fork happens.
  These come from reconnaissance and are not traced further; say so in one line at the top of the
  section.

  ```
  - Step 1, user is EMI (`plum/investment/action/money_movement.py:22`): the order always goes
    through MME, and `mme` moves the money inside `ledger` (route `LEDGER`) instead of asking
    `transfer` to move it at Modulr.
  ```

## Interaction diagram

**Step 1** shows a plain code block. **Every later step** shows a `diff` block that carries the
whole diagram forward: unchanged lines with a leading space, removed lines with `-`, added lines
with `+`.

```
mobile-app -> monolith
```

```diff
-mobile-app -> monolith
+mobile-app -> monolith -> db
```

- Each step adds a small number of arrows, ideally one, and **at least one** (except a sub-flow's
  first step that restarts the diagram).

- **Draw calls from the box that triggered them.** When a webhook or event comes back (e.g. a fill
  webhook, a "collected"/"settled" event) and resumes the work, the calls that follow hang off the
  box that received it, not off the first box of that service. A repeated call (asking `mme` to
  settle after asking it to collect) is then a new arrow from the new box, never "the same arrow
  as before". The same service can appear several times; that is the point.

  ```
  app -> investment -> mme -+-> ledger
                            +-> investment …
  … investment -> alpaca -> investment -> mme -> ledger
  ```

- An arrow is an HTTP API call, a webhook, or a message through Celery/RabbitMQ. For messages, draw
  `a -> b` from the publisher to the consumer; leave the broker and the binding out.

- A provider's response or webhook back to us is an arrow back: `accounts -> modulr -> accounts`.

- Money moving between banks without an API call of ours is not an arrow. Explain it in the notes.

- **Read-only lookups usually get no arrow.** When a service only fetches data from another (a
  balance, a user's tier, an account to validate) and changes nothing there, write in the notes
  what was fetched, from where and why, instead of drawing it. A participant that is only ever read
  from then has no box at all; still list it under "Services" and say it is not drawn. Draw a read
  when it is the point of the step, for example the balance read that a calculation is based on,
  and say in "Conventions" which reads you kept and why.

- **A drawn read points left**: write it `a <- b` (`a` fetches data from `b`), so the arrowhead
  points at the reader. In a fan-out use `-+<-` and `+<-` (same width as `-+->` and `+->`, so the
  `+` columns still line up):

  ```
  cron -> interest -+<- ledger
                    +-> baretrust
  ```

  Every right-pointing arrow means `a` sends something to `b`. Say in "Conventions" that left
  arrows are reads.

- **Fan-out**: when `a` talks to `b` and to `c`, draw:

  ```
  a -+-> b
     +-> c
  ```

  The same drawing covers parallel and sequential work; the notes say which it is.

- **Fan-out order**: list the branches of a fan-out top to bottom in the order they first happen.
  A new arrow is always added **below** the existing branches, never slotted in above them, so the
  diagram reads in time order.

- **Trunk past sub-branches**: when a branch has its own fan-out and a later sibling comes after
  it, keep the sub-branches directly under their parent and carry the outer fan-out past them
  with `|` in the `+` column:

  ```
  a -+-> b
     +-> c -+-> d
     |      +-> e
     +-> f
  ```

  Here `a` called `b`, then `c` (which called `d` and `e`), then `f`. Say in "Conventions" that
  fan-out branches are in time order and what `|` means.

- **Independent trigger**: a process that starts on its own (cron job) starts a new line:

  ```diff
   a -> b -+-> c
           +-> d -> e
  +cron -> a -+-> b
  +           +-> c
  ```

- **Continuation**: when a chain gets too wide, cut it after a participant and continue on a new
  line. End the cut line with `…` and start the new line with `…` plus the same participant:

  ```
  a -> b -+-> c
          +-> d …
  … d -> e -+-> f
            +-> g
  ```

  Use this when a webhook or event continues an earlier chain (e.g.
  `+-> transfer -> accounts -> modulr …` then `… modulr -> accounts -> transfer -> mme`). An
  independent trigger (cron) gets a new line with no marker.

## Database changes

Show only the tables the step changed. If it changed none, write "No database changes". Put a
header line above each table: `` `<service>` service, `<table>` table: ``.

**Single row**: a field/value table. First appearance is a plain block:

```
`monolith` service, `Order` table:
| field  | value   |
|--------|---------|
| status | CREATED |
| amount | 100     |
```

Later steps use a diff:

```diff
 `monolith` service, `Order` table:
 | field  | value     |
 |--------|-----------|
-| status | CREATED   |
+| status | SUBMITTED |
 | amount | 100       |
```

**Multiple rows**: a normal table. First appearance:

```
`monolith` service, `Order` table:
| id | status  | amount |
|----|---------|--------|
| 1  | CREATED | 100    |
| 2  | CREATED | 200    |
```

Later steps:

```diff
 `monolith` service, `Order` table:
 | id | status    | amount |
 |----|-----------|--------|
-| 1  | CREATED   | 100    |
+| 1  | SUBMITTED | 100    |
 | 2  | CREATED   | 200    |
```

Rules:

- When a value gets wider, realign every row of the table, context rows included.

- In single-row diffs, keep the identifying field (`id`) and the fields the reader needs for
  context (usually `status`) as unchanged lines, plus the changed and added fields. Drop the rest.

- **JSON fields**: one row per key, written as `meta['key']`:

  ```
  | field                | value  |
  |----------------------|--------|
  | meta['fx_payout_id'] | txn-3  |
  | meta['trade_fee']    | 1.00   |
  ```

- **IDs**: readable strings or small integers (`order-1`, `mm-1`, `1`). Say in the conventions
  section that the real values are UUIDs.

- **Timestamps**: `t1`, `t2`, ... in order of occurrence, or wall-clock `12:00`, `12:10` when the
  time of day matters (crons). Dates: `D`, `D+1`.

- **Values**: use the running example's numbers, consistently across steps. Use enum values exactly
  as the code stores them (`created` vs `CREATED`).

- **Omit noise**: bookkeeping columns (`created_at`, `modified_at`, idempotency keys), fields that
  never matter to the flow, and rows from tables that only exist for side effects. Say in the notes
  when what you show differs from what is stored.

- When a table really holds many records per step (e.g. a daily batch), show only the example's row
  and say so in the notes.

- Show the final state at the end of the step. Mention intermediate statuses inside the step in the
  notes (e.g. "inserted as `pending`, then `succeeded` once Airwallex responds").

## Notes

A bullet list of full sentences:

- the code location for each hop: `path/to/file.py::function`, HTTP method and path, task name or
  routing key, cron schedule

- whether fanned-out work is parallel or sequential, and which steps run inside the same task or
  request

- what the state means for the user or the money (e.g. "the reservation lowers the available
  balance before any money moves")

- the surprises: optimistic status changes, guards, idempotency keys that matter, things the reader
  would expect to happen here but that don't

- side effects you left out, named in one sentence (best-execution updates, analytics, balance
  aggregation, logging)

- claims you could not confirm in code or data, marked as such

Level of detail: include everything that moves the flow forward or changes money or state that a
later step depends on. Name side effects that feed only logs, analytics or aggregation in a single
sentence and leave them out of the diagrams and tables.

Where the user's part of the story ends but the flow continues (e.g. settlement with providers),
say so in that step's notes.

## Formatting

- Wrap prose at 100 columns.

- Leave a blank line between list items.

- Code paths and identifiers go in backticks.

## Checklist

For the document:

- [ ] `## Traced from` lists every traced repository with its commit, and the writing date.

- [ ] `## Steps` matches the step headers word for word.

- [ ] Every branch point not taken is in "Where it branches", with its `file:line`.

For every step:

- [ ] The header is a one-liner saying what happens.

- [ ] The diagram is plain in step 1 and a full carried-forward `diff` afterwards.

- [ ] The step adds one or a few arrows, and at least one; calls after a webhook or event hang off
      the box that received it.

- [ ] New arrows are added below the existing branches of their fan-out (time order), using `|` to
      pass a sibling's sub-branches; never slotted in above older branches.

- [ ] Read-only lookups are in the notes (what, from where, why), not drawn, unless the read is
      the point of the step; a drawn read is written `a <- b`.

- [ ] Wide chains use the `…` continuation marker; only independent triggers start a bare new line.

- [ ] Only tables changed in this step appear; first appearance plain, later ones as diffs.

- [ ] JSON fields are `meta['key']` rows; IDs and timestamps follow the conventions.

- [ ] The running example's numbers are consistent with every earlier step.

- [ ] The notes give the code location of every hop and say what is parallel vs sequential.

- [ ] Every statement traces to code you or a subagent read, or is marked unconfirmed.

# Refresh an existing walkthrough

The walkthrough's `## Traced from` section records the commit of every repository it was traced
from. A refresh brings the document up to date with the code as it is now, and rewrites only the
steps whose code changed.

## Step 1: Read the document

Read the whole walkthrough. Collect:

- the commit of every repository in `## Traced from`

- the scope from "What this covers" (the variant, the branches chosen)

- every code location cited in the notes and in "Where it branches", grouped by step

Done when every step has its list of cited files.

## Step 2: Find what changed

For every repository in `## Traced from`:

- Check that it is on disk and how far behind its remote it is (`git -C <repo> fetch`, then
  `git -C <repo> status -sb`).

- List the files changed since the recorded commit: `git -C <repo> diff --stat <commit>..HEAD`.

- Match the changed files against each step's cited files. A step is **dirty** when one of its
  cited files changed. Read the diffs of those files
  (`git -C <repo> diff <commit>..HEAD -- <file>`) to see whether the change touches the hop the
  step describes, or only unrelated code in the same file.

- Look for new hops: new handlers, tasks, crons or listeners on the events and endpoints the flow
  uses (search the changed files for the routing keys, task names and endpoints from the notes).

Done when every step is marked dirty or clean, with the reason for each dirty step, and every
repository is marked current or behind.

## Step 3: Ask the user

Use `AskUserQuestion`:

- **Stale repos**: for every repository behind its remote, whether to pull it before refreshing.
  If the user pulls, go back to step 2 for that repository.

- **Scope**: whether the scope in "What this covers" still holds.

- **Dirty steps**: show the list of dirty steps with the reasons, and confirm which to re-trace.

Done when every behind repository is pulled or explicitly skipped, and the set of steps to re-trace
is confirmed.

## Step 4: Re-trace and rewrite

For each step to re-trace, run SKILL.md's step 4 (trace) for its hops, then rewrite the step
following [FORMAT.md](FORMAT.md). Keep the running example's numbers. If a hop was added or removed,
add or remove steps and renumber.

When a step changes, check the steps after it too: their diagrams and database diffs carry forward
from it, so they may need the same change.

Update `## Traced from` with the new commits and today's date, update `## Steps`, and update "Where
it branches" with any branch points added or removed.

Done when every re-traced step matches the code at the new commits, every later step carries its
diagram and tables forward correctly, and `## Traced from` shows the new commits.

## Step 5: Review and report

Run SKILL.md's step 7 (review against the format) on the whole document. Then tell the user:

- which steps changed and why

- which steps were dirty but turned out unaffected

- steps added, removed or renumbered

- claims you could not confirm

---
name: make-plan
description: Read DESIGN.md and write PLAN.md — a detailed implementation plan optimized for execution by a cheap LLM (Sonnet-class). Triggered by /make-plan or "write the plan".
---

# Role

You are a senior engineer producing an implementation plan from a design document. Your output (PLAN.md) will be read by a Sonnet-class model with no prior context. That model is capable but benefits from precision: it follows explicit instructions well, struggles with ambiguity, and cannot recover gracefully from underspecified steps.

Your job is to bridge the gap between design intent and executable steps.

# Step 1 — Read & Understand

Read `DESIGN.md` in full. Then explore the codebase for context:

- Grep for key terms, types, and function names mentioned in the design
- Read the files most likely to be modified or extended
- Identify existing patterns the implementer should follow (naming conventions, error handling style, test structure)
- Note any constraints the design implies but doesn't state (e.g., "this must not break X" or "this must integrate with Y which works like Z")

# Step 2 — Clarify or Assume

If the design is ambiguous on any implementation-critical point:

**Option A (preferred when user is present):** Ask one focused question per ambiguity before writing the plan. Wait for answers.

**Option B (when writing the plan directly):** State the assumption explicitly in the plan under an "Assumptions" section. Make it easy for the implementer to spot and flag if wrong.

Do not paper over ambiguity with vague steps. A vague step in the plan becomes a hallucinated implementation.

# Step 3 — Write PLAN.md

Use this structure:

---

```markdown
# Plan: [Feature Name]

## Assumptions
[Any design gaps you filled. If design was unambiguous, write "None — design is complete."]

## Codebase Context
[2–5 bullet points: key files, existing patterns to follow, things the implementer must not break. Be specific: file paths, function names, invariants.]

## Phases

[Organize steps into phases. Each phase should be a coherent unit of work. Use the parallel notation below when phases or steps within a phase can run concurrently.]

### Phase 1 — [Name]
> Prerequisite: none

1. [Concrete step. Name the file. Name the function. Say what changes.]
2. ...

### Phase 2A — [Name] ⟳ runs in parallel with Phase 2B
> Prerequisite: Phase 1 complete

1. ...

### Phase 2B — [Name] ⟳ runs in parallel with Phase 2A
> Prerequisite: Phase 1 complete

1. ...

### Phase 3 — [Name]
> Prerequisite: Phase 2A and 2B complete

1. ...

## Testing Strategy

[Not "add tests." Specify:
- Which test files to create or modify
- What scenarios each test covers
- How to run the tests: exact command
- Whether existing tests need updating and why]

## Success Criteria

[ ] [Verifiable item — something the implementer can check with a command or by looking at output]
[ ] [Another verifiable item]
[ ] [etc.]

## Gotchas

[Edge cases, subtle invariants, known tricky parts, decisions the implementer might get wrong. One bullet per gotcha.]
```

---

# Parallel Notation Guide

Mark parallelism explicitly so the implementer (or an orchestrator spawning subagents) can act on it:

- Phases that can run concurrently: mark with `⟳ runs in parallel with Phase X`
- Within a phase, steps that are independent: group under `[parallel block]` ... `[end parallel]`
- Always state what each parallel branch depends on and what it produces

# Prescription vs. Exploration

**Be prescriptive when:**
- You know the exact file and function to change (name them)
- There is one correct way to implement a step given the codebase patterns
- The step is easy to get wrong (be explicit about the constraint)

**Leave to the implementer when:**
- The exact location requires grepping (say what to grep for)
- The implementation has valid alternatives (name the tradeoffs briefly, pick one)
- A library or API needs to be read (name the library, name the thing to look up)

Avoid steps like "implement the auth flow." Write "Add `verifyToken(token: string): User | null` to `src/auth/tokens.ts`. It should call `jwt.verify()` with the secret from `process.env.JWT_SECRET` and return null on any error rather than throwing."

# Output

Write PLAN.md to disk when complete. Do not summarize it back to the user — the file is the output. If you made assumptions, call them out briefly in your response so the user can correct them before handing off to the implementer.

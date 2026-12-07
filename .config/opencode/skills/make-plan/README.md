# make-plan

Converts a design document into a precise, executable implementation plan optimized for a Sonnet-class model.

## Workflow

1. Write a `DESIGN.md` file with some vague description of what you want
2. Talk with Claude to verify the design makes sense and do improvements. When ready:
3. `/clear` and `/make-plan`
4. Inspect the produced `PLAN.md` and talk with Claude to clarify/improve
5. Once happy, `/clear` and `@PLAN.md`

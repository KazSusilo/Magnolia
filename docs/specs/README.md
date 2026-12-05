# Specs

One spec per PR: **what we agreed it must do, before any code**. The tests are written from its promises; when
plans change while trying it, the spec is updated first (and its Changes log says so), then the tests, then the
code. So every behaviour traces back: promise → tests → code → PR.

How the other docs fit: [`DESIGN.md`](../DESIGN.md) is the whole system as it is now (and why);
[`SECURITY.md`](../../SECURITY.md) is the threat model; [`DEVLOG.md`](../DEVLOG.md) is the story of each PR; a
spec is the agreement for one PR.

## Index

| PR  | Spec                                                                            | Status                         |
| --- | ------------------------------------------------------------------------------- | ------------------------------ |
| #14 | [The booth screen and the Layout step](14-booth-layout.md)                      | Implemented in #14             |
| #15 | [Booth polish: your name on your tag; Refresh room removed](15-booth-polish.md) | Implemented in #15 (in review) |

Specs for the PRs merged before specs existed (#1–#13) are being written after the fact, from their PR
descriptions, the DESIGN doc and the tests, so the whole project is traceable.

## Template

```markdown
# <PR#>: <name>

**Status:** Draft · Agreed · Implemented in #<n> · **PR:** #<n> · **Tag:** `progress/<NN>-<name>`

## Goal

One or two sentences: what this gives the couple, and why now.

## Promises

Numbered, in plain words, with real numbers (limits, sizes, wording). The tests name them (P1, P2…).

- **P1.** …
  - Positive: …
  - Negative / attack / cost / boundary (exactly at a limit, one over, after it resets): …

## Not in scope

## Decisions

| Question | Answer (and who decided) |
| -------- | ------------------------ |

## Cost and abuse (the 5 questions)

- **Cost:** what each action costs against the free allowances; can someone burn them?
- **Finding things:** can a stranger find, guess or leak their way in?
- **Bothering the partner:** can one person spam, trick or expose the other?
- **Growth:** what breaks at 10× or 100× the users?
- **Many at once:** races, two tabs, both clicking at the same instant.

## Test plan

| Promise | Tests |
| ------- | ----- |

## Changes

- <date>: what changed, and why (e.g. "after trying it: …").
```

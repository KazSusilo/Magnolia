# Design skills (vendored)

Third-party Claude Code skills for Magnolia's UI work, copied unchanged from their repos at a fixed commit (each
keeps its licence). Project-only: they're used when working on Magnolia, not in other projects. Nothing here runs
on its own; only `ui-ux-pro-max`'s offline search script (Python, standard library, no network) is run, by hand,
when a skill asks for it.

| Skill | Source (at the pinned commit) | Commit | Licence |
| ----- | ----------------------------- | ------ | ------- |
| `frontend-design` | [anthropics/skills](https://github.com/anthropics/skills/tree/c82f95bc9d46711013adb11f692bcd915f559ce0/skills/frontend-design) | `c82f95bc9d46` | Apache-2.0 |
| `shadcn` | [shadcn-ui/ui](https://github.com/shadcn-ui/ui/tree/c666d3cf934de461faf5ebfb24717cf06ab3bbd5/skills/shadcn) | `c666d3cf934d` | MIT |
| `web-design-guidelines` | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills/tree/5a37a6329fbad3666c3207392a6a7c0110e92efb/skills/web-design-guidelines) | `5a37a6329fba` | MIT |
| `react-best-practices` | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills/tree/5a37a6329fbad3666c3207392a6a7c0110e92efb/skills/react-best-practices) | `5a37a6329fba` | MIT |
| `ui-ux-pro-max` | [nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/tree/21d014575319fbfe42a16a2f087c28683fdbca25/.claude/skills/ui-ux-pro-max) | `21d014575319` | MIT |

What each is for, and the workflow that uses them: [docs/DESIGN-WORKFLOW.md](../../docs/DESIGN-WORKFLOW.md).

**Updating one:** copy the folder again from a newer commit, in its own PR, and read the diff before using it.
**Not vendored, on purpose** (researched 2026-12-08): Taste Skill, Impeccable, GSAP skills, Motion AI Kit,
Anthropic's webapp-testing; reasons in the workflow doc.

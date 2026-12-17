# Rules - ignis

The base rules ship with VULCAN (`node_modules/@venizia/vulcan/base/rules/`, one file per rule). This
folder holds this project's own rules, one file each: `<group>/<topic>/<ID>.md`, for example
`write/general/W-01.md`. A rule has frontmatter (`id`, `title`, `description`, `group`, `topic`) and a
body that starts with a one-sentence statement. Project IDs are bare (`W-01`, `C-19`); base IDs carry the
`V-` namespace (`V-W-01`), so the two never collide; never give a project rule a `V-` ID.

Look rules up with `bun node_modules/.bin/vulcan rules search "<2-5 words>"`.

## Carried over from .agents/rules.md

**The rules every agent follows in this repository. This is the only file that holds them.**
[`AGENTS.md`](../AGENTS.md) and every per-developer tool file (`CLAUDE.md`, `GEMINI.md`, ...) point
here and restate nothing - a rule changes in one place or not at all.
Behavior only. Project *facts* live in the [knowledge bundle](knowledge/index.md).
IDs are stable and grouped by domain, so new rules never renumber old ones. Cite them by ID in
reviews, pull requests and reports ("breaks B-05").
These rules extend the shared VULCAN base, `node_modules/@venizia/vulcan/base/rules.md` (IDs `V-*`),
which every agent reads too. A row that says **Extends V-X** states only what IGNIS adds; the base
rule still applies in full.
---
The default is: **produce the change, hand it over.** Git is a tool the agent may use; it is never a
decision the agent makes alone.
IGNIS is infrastructure other products stand on. A shortcut here ships to every consumer.
<!-- minimap-shape:start -->
One shape, so every session draws the same map. The labels are not fixed words: the human reader's
owner profile supplies them (column headers, status marks, the blocker label, the language). For
another agent, use the plain format that agent asked for. Placeholders below stand for those labels.
```
| # | <step column> | <status column> |
|---|---|---|
| 1 | <an outcome, with a way to verify it> | <done mark> |
| 2 | <an outcome> | <current mark> |
| 3 | <an outcome> | <pending mark> |
<blocked label>: <what blocks, or the profile's "none" word>
```
- The first message of a task posts the map **before** any work starts. Executing before the map
  exists is how work drifts out of the reader's sight.
- A step is an outcome with a verification, never an activity: "kernel suite green after the
  change", not "run tests".
- Exactly one row carries the `<current mark>`. A step takes the `<done mark>` only after its
  verification ran (B-03).
- When the plan changes, the map changes and the message says why. A blocker is named on the
  `<blocked label>` line, never buried in prose.
- For a framework change the rows are at least the ladder of P-04.
<!-- minimap-shape:end -->
The wiki (`docs/wiki/`, package `@venizia/ignis-docs`) is what people read. VULCAN's `vulz-docs` skill
reads its paths from the manifest and applies these rules.
The code and writing rules are the shared VULCAN base, `V-C-01` … `V-C-20`, in
`node_modules/@venizia/vulcan/base/rules.md` - IGNIS's own C rules, moved upstream so every project
codes the same way. Cite them as `V-C-xx`.
Six rules stay IGNIS's own. Three bind the framework and its stack, not every project, so the base
retired `V-C-03` and `V-C-05` and kept only the last clause of `V-C-18`; the other two are the
exceptions `V-C-04` and `V-C-13` leave to each project. They keep the IDs they had before the move, so an old citation still
means the same rule. The sixth, C-22, is new and fixes how this framework names its factories.
---
Most of these rules hold because agents read this file. Only these have tooling behind them.
| Rule | Enforced by | Actually blocks? |
|---|---|---|
| C-21 | VULCAN's `make wiki-shared-check` (its release gate) compares `docs/wiki/site/.vitepress/theme/shared` with the copy IGNIS publishes on develop | Fails VULCAN's release when a copy differs |
| B-02 | `.githooks/pre-commit` runs `make lint-all` (after `make setup-hooks`); `make build` and the tests run by hand | Lint blocks a commit; build and tests are not gated |
| C-05, V-C-02, V-C-06, V-C-14 | ESLint `houseConfigs` (`@venizia/no-new-error`, `@venizia/max-params-own`, the naming convention) through `make lint-all` | Yes, at pre-commit |
| P-03 | `make okf-check-strict` in CI; the `vulz-docs` skill with each change | Blocks a pull request, not a commit - a per-commit check cannot tell whether prose is still true |
| V-C-52 | `make api-undocumented` (in `make build-all` and CI), which lists a public export with no TSDoc | Blocks a pull request, not a commit; the gate checks that TSDoc exists, not that it is true |
| Agent setup | `make vulcan-doctor` in CI (after `make vulcan-sync`); locally by hand | Blocks a pull request; not run at pre-commit |
| Every rule row | VULCAN's base SessionStart digest prints the base rules and every row of this file; it adds the most-dropped IDs (`agent.digest.oftenDropped` in `.configs/vulcan/agent.mts`) and the minimap shape | Reminds, never blocks |
| everything else | this file | No |
Git is deliberately not blocked: W-01 is a rule about *when*, not a deny list. Treat the session
hook as the ceiling of what tooling will do.
To change a rule, edit this file. Never fork the list into a tool-specific file.

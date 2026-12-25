# Undertow

A browser incremental game. You drag the moon, the sea follows, and the coast falls. Full design: `docs/spec.md`. Approved feel: `prototype/undertow3d.html`.

## Rules

- Everything water moves changes where water goes next. A feature that breaks this rule is wrong.
- Players read rhythm from the water. Never add timing rings, beat bars or judgement text.
- The coast is one continuous simulation with layered rock. No separate bays.
- Towns are empty before they fall. Nobody is ever hurt.
- No player-facing text explains the chain or the ending before it happens.
- `src/sim` is pure: no DOM, clock, `Math.random` or rendering. Fixed step of 1/60 s. Seeded randomness only.
- Numbers live in `src/content/*.json`, not in code.
- No runtime libraries. No server. Relative asset paths, because the site runs on GitHub Pages under the repository name.
- Never edit `prototype/`. It is the reference.
- Old saves must keep loading. Any change to the save shape needs a version bump, a migration and a test.

## Commands

- `npm run dev`: play locally
- `npm run check`: types, lint, unit tests and build. This is the full test suite
- `npm run shots`: Playwright pictures of each view
- `npm run bot`: balance bot, writes `tools/bot/report.csv`

Session 1.1 creates these.

## How work runs

Work is split into `docs/modules/module-N.md`. Each session names its builder. The main chat gives a session to a new subagent of that type, reviews the diff against the spec, runs the checks itself, sends problems back to the same subagent, then commits and updates `docs/progress.md`. Subagents never commit.

The full `npm run check` takes about 27 minutes and uses every core, so run it once per session, not once per change:

- Subagents run only types, lint and the tests their change touches (`npx vitest run <files>`, or one e2e spec with `--trace off`). They report what they ran and what they did not.
- The main chat reviews the diff first and sends problems back. It runs the full check once the code has settled, and again only if something changes after that.
- Never run two full checks at the same time.
- No session is committed without a full check that passed on the code being committed.

Sessions tagged `needs-me` belong to the human. Stop there, and say what to open and what to look for.

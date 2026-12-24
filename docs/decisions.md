# Decisions

One line each: date, session, what was unclear, what was chosen.

- 2026-12-24, 1.1: whether `npm run check` runs Playwright. It does, after the build, because it is the full test suite. A machine without a browser needs `npx playwright install chromium` once.
- 2026-12-24, 1.1: how to catch `globalThis` and `self` access in `src/sim`. Both names are banned there outright.
- 2026-12-24, 1.1: what `shots` and `bot` do before there is a game. `shots` pictures the empty page at both sizes into `shots/`; `bot` writes a header-only `report.csv`, which is not committed.
- 2026-12-24, 1.2: where the world constants of section 3 live. In `src/sim/constants.ts`, because they set array sizes and indexing. All tunable land numbers are in `src/content/land.json`.
- 2026-12-24, 1.2: how a seed changes the prototype's fixed coast. It shifts the prototype's lattice hash. Seed 0 is the prototype's own coast, and a test compares the two exactly.
- 2026-12-24, 1.2: ore and coves on a scale of 40 to 70 columns, read as the average distance along x from one rich stretch or cove to the next. The prototype's coves already fit (about 48). Its ore did not (about 32), so ore noise cells are 15 columns wide instead of 8 (about 60).
- 2026-12-24, 1.2: rock type is stored as a layer number and starts at 0 everywhere. Layers, their hardness and their ore come with sessions 1.4 and 2.3.
- 2026-12-24, 1.2: what the state hash covers. Every field of `GameState`, foam included, found by walking the object, so later sessions cannot forget one.

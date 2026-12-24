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
- 2026-12-24, 1.3: what the strongest pull is. `moon.mass` adds 5% of the base pull per level, so ×2 at level 20, and that is read as its safe limit. Compounding to ×2.65 lets the water volume drift 3.6%, past the 3% allowed. Resonance 6 caps the multiplier at ×7, which adds 60%. Together that is a height of 19.2. The second moon is not counted, because it does not exist yet.
- 2026-12-24, 1.3: the 3% volume check runs at the base radius of 14. With `moon.reach` at its maximum (radius 20) and the strongest pull, volume dips by up to 4.5% for moments and comes back. It stays within 3% there up to a height of about 16. The session that adds `moon.reach` must lower the safe limit for wide moons or change the level rule.
- 2026-12-24, 1.3: "volume drifts back to `SEA` at 2% per tick" is the prototype's rule: the mean surface of water deeper than 3 is moved toward `SEA`. It is not a count of all water. The check measures all water.
- 2026-12-24, 1.3: "still water" means water with no pull on it. A moon held still leaves a slow eddy of about 3.7 under it for good, as in the prototype.
- 2026-12-24, 1.3: `MoonInput` is `held` plus how far to move the target this step. Drag scale and key speed belong to the UI. `Command` and `SimEvent` are empty types until something needs them, and the list `step` returns is reused.
- 2026-12-24, 1.3: water is worked out up to row `Z0 + 26`, as in the prototype. That row limit is in `src/sim/constants.ts`, because it sets indexing.

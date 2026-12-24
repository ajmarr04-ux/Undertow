# Decisions

One line each: date, session, what was unclear, what was chosen.

- 2026-12-24, 1.1: whether `npm run check` runs Playwright. It does, after the build, because it is the full test suite. A machine without a browser needs `npx playwright install chromium` once.
- 2026-12-24, 1.1: how to catch `globalThis` and `self` access in `src/sim`. Both names are banned there outright.
- 2026-12-24, 1.1: what `shots` and `bot` do before there is a game. `shots` pictures the empty page at both sizes into `shots/`; `bot` writes a header-only `report.csv`, which is not committed.

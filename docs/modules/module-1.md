# Module 1: Testable core

The prototype, rebuilt in TypeScript so that it can run and be tested without a screen. It must feel the same.

Do the sessions in order. Spec sections are in `docs/spec.md`.

## 1.1 Project setup

- **Builder:** `session-builder-light`
- **Read:** spec 11

Vite, strict TypeScript, Vitest, Playwright, ESLint, folders from section 11, the four npm commands, and a GitHub Actions workflow that runs checks and publishes to GitHub Pages.

**Done when**

- [x] `npm run check` exits 0 on a fresh clone
- [x] The built page loads from a subfolder path, tested with Playwright
- [x] A lint rule fails if `src/sim` uses `Math.random`, `Date`, `performance`, `window` or `document`

## 1.2 World and random numbers

- **Builder:** `session-builder`
- **Read:** spec 3, 11

`GameState`, typed arrays, seeded generator, land generation at 240 columns, state hash.

**Done when**

- [x] Same seed gives the same hash
- [x] All arrays are created once and reused

## 1.3 Water

- **Builder:** `session-builder`
- **Read:** spec 4

Port the solver and moon force. Leave sleeping tiles for 1.6.

**Done when**

- [ ] Still water stays still for 60 s
- [ ] A flat-basin wave travels at the square root of `G` × depth, within 8%
- [ ] Volume stays within 3% over 10 minutes of random input
- [ ] No NaN at the strongest pull

## 1.4 Cliff, sand and land advance

- **Builder:** `session-builder`
- **Read:** spec 3.1, 5

Port undercutting, slabs, transport and piles. Add coast-wide advance and layered hardness, with the first sea's four layers as plain hardness values.

**Done when**

- [ ] First slab falls 5 to 12 s into on-beat play
- [ ] The even coast check in section 12 passes
- [ ] Loose sand stays below 6% of the bay volume after 5 minutes

## 1.5 Resonance

- **Builder:** `session-builder`
- **Read:** spec 4.1

Port crest detection and the multiplier. Emit an event for each hit, miss and fade.

**Done when**

- [ ] The tempo table keeps its shape, as described in section 4.1
- [ ] Resonance code never reads moon position or input, except the column used to measure `T`

## 1.6 Speed

- **Builder:** `session-builder`
- **Read:** spec 4, 11.1

Sleeping tiles, no allocation in `step`, and a benchmark in `npm run check`.

**Done when**

- [ ] Average and 99th percentile are within budget at 240 columns, and the numbers are printed
- [ ] Results with and without sleeping tiles differ by less than 2% in sand after 2 minutes

## 1.7 Renderer and input

- **Builder:** `session-builder`
- **Read:** spec 3.2, 8

Port the WebGL renderer and dragging, using the Corner view only. Port the HUD in its simplest form.

**Done when**

- [ ] Pictures at both sizes match the prototype's look when reviewed side by side
- [ ] A lost WebGL context recovers
- [ ] Dragging is tested with Playwright

## 1.8 Play it

- **Builder:** `needs-me`

Play for 10 minutes on your phone beside the prototype.

**Look for**

- [ ] It feels at least as good as the prototype
- [ ] Note any stutter or heat, with your phone model

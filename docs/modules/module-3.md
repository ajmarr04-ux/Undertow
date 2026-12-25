# Module 3: The loop

Something to spend on, and a reason for the next five minutes.

Do the sessions in order. Spec sections are in `docs/spec.md`.

## 3.1 Upgrades as data

- **Builder:** `session-builder-light`
- **Read:** spec 7, 11

JSON format with checks, costs, effects as add or multiply on named stats, purchase command.

**Done when**

- [x] A bad content file fails the build with a clear message
- [x] Every row in section 7 loads
- [x] Buying never takes a currency below 0

## 3.2 Shop

- **Builder:** `session-builder-light`
- **Read:** spec 10

Bottom sheet and side panel, upgrade rows, system icons that pulse in the bay, unlock rules.

**Done when**

- [x] The coast stays visible and moving with the shop open
- [x] Everything works by keyboard
- [x] Pictures at both sizes

## 3.3 First upgrades

- **Builder:** `session-builder`
- **Read:** spec 7

Wire up moon, resonance, cliff and sand upgrades.

**Done when**

- [x] Each upgrade has a test that its effect shows in the sim
- [x] At maximum pull the stability check still passes

## 3.4 Crabs

- **Builder:** `session-builder`
- **Read:** spec 6.1

Gathering, walking, being swept off, swimming back, burrows and all four crab upgrades.

**Done when**

- [x] Crabs earn from sand that waves never reach
- [x] A strong swell sweeps them off, and all return
- [x] 24 crabs cost less than 0.3 ms a tick

## 3.5 Balance bot

- **Builder:** `session-builder`
- **Read:** spec 7.1, 12

Idle, casual and skilled players that swing, travel and buy. A report with the time of each milestone.

**Done when**

- [x] Runs to 1 h of game time in under 3 minutes
- [x] Milestones up to 30 min land within 25%
- [x] Prints any gap over 4 minutes between purchases

## 3.6 Hints

- **Builder:** `session-builder-light`
- **Read:** spec 10

One-line hints shown when needed, including after unlocks.

**Done when**

- [ ] No hint is over 12 words
- [ ] A hint never shows once the player has done what it teaches

## 3.7 Play it

- **Builder:** `needs-me`

Play from a new save for 30 minutes.

**Look for**

- [ ] Did you always know what you wanted next?
- [ ] Did crabs change where you swing?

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

- [x] No hint is over 12 words
- [x] A hint never shows once the player has done what it teaches

## 3.7 Play it

- **Builder:** `needs-me`

Play from a new save for 30 minutes.

**Look for**

- [x] Did you always know what you wanted next? Yes
- [x] Did crabs change where you swing? No, so 3.8 changes the crabs

**First play, 2026-12-25:** it feels like a game now, and works well. Crabs did not convince: sand from the cliff top is not what holds the player back, the sand on the floor is. See 3.8.

## 3.8 Crabs on the sea floor

- **Builder:** `session-builder`
- **Read:** spec 6, 6.1, the crab rows of 7

Crabs roam the floor and push sand into the deep, prefer large and near piles, find a way around rock, are not moved by water, are nudged by a near moon, and dig at the cliff only as a backup.

**Done when**

- [x] With crabs, more floor sand reaches the deep than without, on several coasts
- [x] A crab goes to a large pile before a small one as near, and to a near one before a far one as large
- [x] The strongest swell does not move a crab, and a moon close by nudges it a little
- [x] Crabs dig at the cliff only when little sand is near, and go back to pushing after
- [x] Bigger claws and Quick feet each make both pushing and digging bring in more
- [x] No sand appears or vanishes, and older saves load
- [x] 24 crabs cost less than 0.3 ms a tick

## 3.9 Play it again

- **Builder:** `needs-me`

**Look for**

- [x] Do the crabs feel useful, and is it fun to have them near the moon? Useful, yes. Having them near the moon was not commented on
- [x] Did you always know what you wanted next? Not really, but it is good as it is

**Second play, 2026-12-26:** the crabs are useful now, and great at collecting the piled up sand. The player mostly went along with the upgrades instead of wanting a certain one, but never waited very long between two. Prices stay. Look at this again in 4.8, when boulders, reef and hamlets give more to aim for.

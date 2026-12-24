# Module 6: The Moored Sea

The city, the Mooring and the ending.

Do the sessions in order. Spec sections are in `docs/spec.md`.

## 6.1 Third sea

- **Builder:** `session-builder`
- **Read:** spec 3.3, 4.1

The deep basin and the layers: granite, singing glass with ring waves, old foundations with chains.

**Done when**

- [ ] The three rhythms check passes for this sea
- [ ] A chain of glass breaks always ends: 200 breaks at most from one hit
- [ ] Granite is hurt only by focused or spring tide crests

## 6.2 The tidal city

- **Builder:** `session-builder`
- **Read:** spec 6.7

Four districts, tide gates and canals, stacked buildings, weight on overhangs, `town.gate`.

**Done when**

- [ ] Gates follow their pattern exactly, and the pattern differs by district
- [ ] `step` stays within budget with a full city
- [ ] The people leave a whole district in time, in 500 random runs

## 6.3 The Mooring

- **Builder:** `session-builder`
- **Read:** spec 7.2

The ring, its 5 links with their conditions, and the wilder tide after each.

**Done when**

- [ ] Each link has a test for its condition and for near misses
- [ ] Links can be broken in any order, and stay broken after a reload
- [ ] The skilled bot can finish, and the casual bot can within 30 minutes

## 6.4 Lift her

- **Builder:** `session-builder`
- **Read:** spec 7.2, 10.1

The silence, the upward drag, the camera, the town lamps, stars, credits and the still bay.

**Done when**

- [ ] Works by touch, mouse and keyboard
- [ ] Reduced motion has its own gentle version
- [ ] A reload during the ending returns to it

## 6.5 New Moon

- **Builder:** `session-builder`
- **Read:** spec 7.3

Reset, phases, phase upgrades, twists and a moon that can be lifted.

**Done when**

- [ ] Nothing outside the kept list survives a reset, tested
- [ ] A second run takes the skilled bot 30% to 45% of the first

## 6.6 Balance all three seas

- **Builder:** `session-builder`
- **Read:** spec 7, 7.1, 12

Tune the whole game.

**Done when**

- [ ] All milestones land within 25%, and the ending within 9 to 10.5 h
- [ ] Active play earns 4 to 8 times idle at 1, 4 and 8 hours
- [ ] No gap longer than 25 minutes without something new

## 6.7 Play it

- **Builder:** `needs-me`

Use the test menu to start at the third sea, then finish the game.

**Look for**

- [ ] Did lifting the moon land without being told why?
- [ ] Is the city hard in a good way?
- [ ] Is any stretch of the four hours thin?

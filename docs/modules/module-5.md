# Module 5: The Harbour Sea

A slower rhythm, lamplit towns that push back, and a second moon.

Do the sessions in order. Spec sections are in `docs/spec.md`.

## 5.1 Second sea

- **Builder:** `session-builder`
- **Read:** spec 3.3, 4.1

The sand bar bed, the steady swell from the left, and the four layers: sandstone, slate, basalt, coral stone.

**Done when**

- [ ] Each layer has a behaviour test
- [ ] The three rhythms check in section 12 passes for this sea
- [ ] Basalt takes no damage below ×2.5

## 5.2 Kelp

- **Builder:** `session-builder`
- **Read:** spec 6.4

Damping, clearing clouded water, charge and release.

**Done when**

- [ ] Sideways motion near kelp drops by 30% or more
- [ ] Clouded water clears at least twice as fast near kelp

## 5.3 Second moon

- **Builder:** `session-builder`
- **Read:** spec 6.6

Orbit editing, pull, spring tides.

**Done when**

- [ ] A spring tide raises crests 30% to 50%
- [ ] The orbit can be edited in all three views

## 5.4 Harbour towns

- **Builder:** `session-builder`
- **Read:** spec 6.7

Six towns with sea walls, breakwaters, groynes and repairs. New building styles.

**Done when**

- [ ] A sea wall reflects at least 70% of a wave's height, a breakwater bends waves around it, and a groyne traps sand, each tested
- [ ] Repairs stop when the people have left
- [ ] A wall in front of a cliff makes a streak easier to hold

## 5.5 Town upgrades

- **Builder:** `session-builder-light`
- **Read:** spec 7

All `town` upgrades except `town.gate`, and the `flick` upgrade.

**Done when**

- [ ] Each upgrade has a test that its effect shows in the sim

## 5.6 Second wall and Dip

- **Builder:** `session-builder`
- **Read:** spec 3.4, 6.8, 7.2

Second crossing, the chain in the cliff, Dip and its upgrades.

**Done when**

- [ ] Dip needs ×4 or more, and never triggers during a normal drag in 1,000 recorded swings
- [ ] The crossing check passes for this wall

## 5.7 Tune the second sea

- **Builder:** `session-builder`
- **Read:** spec 7, 7.1

Tune content only.

**Done when**

- [ ] Second-sea milestones land within 25%
- [ ] Wave height at maximum upgrades stays readable and stable: crests under 26 voxels

## 5.8 Play it

- **Builder:** `needs-me`

Play the second sea.

**Look for**

- [ ] Did the slower rhythm feel new or just worse?
- [ ] Do the towns feel like a puzzle?
- [ ] Have you guessed what the chain is?

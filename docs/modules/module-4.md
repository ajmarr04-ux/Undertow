# Module 4: The first sea

Tools, hamlets and the first crossing: a complete 2.5 hour game.

Do the sessions in order. Spec sections are in `docs/spec.md`.

## 4.1 Boulders

- **Builder:** `session-builder`
- **Read:** spec 6.2, 3.3

Boulders from flint, hold and drag, placement limit, rolling and return.

**Done when**

- [x] Two boulders with a gap raise the crest behind them by at least 20%, tested
- [x] Dragging a boulder never drags the moon
- [x] A boulder is never lost

## 4.2 Reef

- **Builder:** `session-builder`
- **Read:** spec 6.3

Seeding, growth from settling sand, raised bed, pearls, chipping.

**Done when**

- [x] A grown reef makes waves break earlier, tested by foam position
- [x] Reefs grow in calm sand and do not grow in clean fast water

## 4.3 Tide memory

- **Builder:** `session-builder`
- **Read:** spec 6.5

Record 4 swings, replay them, streak share, idle rate from the replay.

**Done when**

- [x] Replaying a good recording earns 12% to 80% of good active play (was 12% to 25%, changed by the human: see decisions.md, 4.3)
- [x] A recording survives a reload

## 4.4 Buildings

- **Builder:** `session-builder`
- **Read:** spec 6.7

Buildings made of instanced boxes on real columns: tipping, sliding, floating as wood, washing out for gold. A generator that takes a style and size.

**Done when**

- [x] A building falls when half its columns are gone, tested
- [x] 260 buildings add less than 0.5 ms to `step`
- [x] Floating wood follows the current and is removed or collected within 60 s

## 4.5 Hamlets and the people leaving

- **Builder:** `session-builder`
- **Read:** spec 6.7

Five hamlets, jetties, the bell, lanterns walking inland, names that carry on.

**Done when**

- [x] Every lantern is inland before the first building falls, in 500 random runs
- [x] A jetty lowers the crest behind it
- [x] The next town reuses the name

## 4.6 Keepsakes

- **Builder:** `session-builder-light`
- **Read:** spec 6.7, 10

Data for 36 keepsakes in three sets, each a tiny voxel object with one line of text. The shelf.

**Done when**

- [x] No duplicate drops until a set is complete
- [x] A set gives its bonus once
- [x] No text explains the chain or the ending

## 4.7 First wall and crossing

- **Builder:** `session-builder`
- **Read:** spec 3.4, 6.8

The wall, the 90% rule, the 5 crests, the flood, the slide to a new coast, the chain link and Flick.

**Done when**

- [x] The crossing check in section 12 passes
- [x] The moon can be dragged through the whole crossing
- [x] A save made in the middle of a crossing loads correctly

## 4.8 Tune the first sea

- **Builder:** `session-builder`
- **Read:** spec 7, 7.1

Tune content only. No code changes in `src/sim`.

**Done when**

- [ ] First-sea milestones land within 25%
- [ ] Every upgrade in play is bought by at least one bot player

## 4.9 Play it

- **Builder:** `needs-me`

Play the first sea from a new save. Use the test menu to skip ahead if you need to.

**Look for**

- [ ] Did you stop to look at a hamlet before taking it?
- [ ] Does the crossing give you chills, or does it drag?
- [ ] Which tool feels weakest?

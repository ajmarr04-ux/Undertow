# Module 4: The first sea

Tools, hamlets and the first crossing: a complete 2.5 hour game.

Do the sessions in the order in which they stand here. Spec sections are in `docs/spec.md`.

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

## 4.10 Emergence

- **Builder:** `session-builder`
- **Read:** spec 6.1, 6.9

Comes before 4.8. The numbers of 4.8 and 4.9 stay, as other documents refer to them. Work on the behaviours of 6.9 that the trial did not show, still behind `?abrasives`: beaches, coves, water along trails, and playing that beats waiting.

Keep measuring short: 2 coasts of 3 minutes while trying things, 4 coasts of 5 minutes once at the end, in threads. At most 3 tries at each behaviour. One that still does not arise is reported, and not scripted.

**Done when**

- [x] Every target of 6.9 is measured in one short report that can be run again, and each that is missed is named with the reason
- [ ] At least two of these three arise in ordinary play: beaches that form and are stripped, coves that dig and then choke, water that is faster along trails
- [x] On the beat carves more than casual play, and casual play more than idling, in flint chalk and in packed clay
- [x] Without `?abrasives` the game plays exactly as before

The second item was not met, and the human accepted the session without it on 2026-12-29: beaches arise in packed clay only, a cove with stones digs about 50% faster than the same cove without them but no faster than the coast beside it for certain, and water does not run faster along trails. That last target is dropped from 6.9.

## 4.11 Abrasives in the game

- **Builder:** `session-builder`
- **Read:** spec 6.1, 6.9, 7, 11.2

Comes after 4.10 and before 4.8. Stones, the iron ball and the new crabs in every game. Saving, the ball in the shop, and the four upgrades of 6.9 with prices and rows in section 7.

**Done when**

- [x] An older save loads, and stones, ball and trails survive a save and a load
- [x] The ball is bought once and never lost, not in a crossing either
- [x] Each of the four upgrades has a test that its effect shows in the sim
- [x] The first chalk plays as before until the first stones fall, and a new game is never stuck
- [x] Nobody is late in the hamlet check, and all 200 crossings pass

## 4.8 Tune the first sea

- **Builder:** `session-builder`
- **Read:** spec 7, 7.1

Tune content only. No code changes in `src/sim`.

**Done when**

- [x] First-sea milestones land within 25%
- [x] Every upgrade in play is bought by at least one bot player

## 4.9 Play it

- **Builder:** `needs-me`

Play the first sea from a new save. Use the test menu to skip ahead if you need to.

**Look for**

- [x] Did you stop to look at a hamlet before taking it? Yes
- [x] Does the crossing give you chills, or does it drag? "Real chills"
- [ ] Which tool feels weakest? The question was not clear. The human wants the crabs rethought or removed

The human also said: the iron ball feels heavy, which is good. They never ran out of things to aim for. The pulsing on the wave hits made clear what the wall wants. Boulders and shop buttons are fine on a phone.

## 4.12 Trial: crabs that gather stones

- **Builder:** `session-builder`
- **Read:** spec 6.4, 6.9, 7

Asked for by the human after 4.9: crabs bring in nothing the sea does not. In this trial they fetch loose stones that the water has carried off and bring them back to the foot of the cliff, near where the moon works, for the waves to throw again. Crabs never harm rock themselves. The human hopes for stones that circle: the wake pushes them out and back, the crabs bring them in. It must arise, and not be scripted.

Behind `?crabs` in the address. The normal game does not change. If the trial fails, crabs are removed.

**Done when**

- [ ] 12 gathering crabs carve clearly more than none, in flint chalk and in packed clay, on the same coasts and with the same swings
- [x] Whether stones circle is measured, with pictures, and said plainly
- [x] Without `?crabs` the game plays exactly as before

The first item was not met. In flint chalk stones struck 46% more, but they do only about an eighth of the carving there, so the pace hardly showed it (+4%, within the noise). In packed clay about half of all stones are in reach without crabs (-4%). Stones made 4 times and 1.8 times as many round trips, but in lines and not in circles. The human let the crabs go on 2026-12-31. The code of the trial is kept in `docs/trials/stone-crabs.patch`, against commit `ec4c787`, for a sea where stones are scarce and strong.

## 4.13 Remove the crabs

- **Builder:** `session-builder`
- **Read:** spec 6.1, 6.9, 7, 11.2

Crabs, their upgrades and their trails leave the game. The iron ball takes their place at about 8 minutes. The spec is brought in line.

**Done when**

- [x] No crab, crab upgrade or trail is left in the game, its text or its tests
- [x] An older save loads, and gets back the gold that its crab upgrades cost
- [x] The iron ball is within reach at about 8 minutes, for casual play, and works in the first chalk
- [x] A new game always has something to buy with gold, and is never stuck

## 4.14 Stones that matter

- **Builder:** `session-builder`
- **Read:** spec 6.9, 7, 7.1

Every stone upgrade can be felt, and one is added: stones that the water grips harder, so that they are thrown harder and carried off farther. Then the first sea is tuned again.

**Done when**

- [x] Each stone upgrade at its highest level carves clearly more, or does clearly something else that a player sees, in flint chalk and in packed clay. The human played it on 2027-01-01: "Stones feel good". Nothing was said of the Sill
- [x] First-sea milestones land within 25%
- [x] Every upgrade in play is bought by at least one bot player

# Module 2: Wide coast and camera

Three views, layers you can see, and saves that can be trusted.

Do the sessions in order. Spec sections are in `docs/spec.md`.

## 2.1 Camera views

- **Builder:** `session-builder`
- **Read:** spec 3.2

Three views, arrows, `Q` and `E`, eased change, saved choice.

**Done when**

- [x] Dragging toward the cliff moves the moon toward the cliff in all three views, tested
- [x] Dragging during a change never makes the moon jump more than 2 columns
- [x] Pictures of all three views at both sizes

## 2.2 Follow camera

- **Builder:** `session-builder`
- **Read:** spec 3.2

Follow along x with a still middle zone and soft ends.

**Done when**

- [x] The moon can reach both ends of the coast in one drag
- [x] Camera movement alone never changes the moon's target

## 2.3 Layers and seas as data

- **Builder:** `session-builder`
- **Read:** spec 3.1, 3.3

Seas and layers in JSON: length, hardness, colour, ore, sea bed shape. Full behaviour for the first sea's layers. Layer colours on the cliff, and the event when the average face enters a new layer.

**Done when**

- [x] Each first-sea layer has a behaviour test
- [x] A cove 10 rows ahead of the rest shows the next layer's colour in a picture
- [x] The bed shapes of all three seas give `T` within 10% of section 3.3
- [x] At the start, at least two different good spots are visible from any point

## 2.4 Saving

- **Builder:** `session-builder-light`
- **Read:** spec 11.2

Save, backup, migrations, damaged-coast recovery, save codes.

**Done when**

- [x] A round trip keeps currencies, upgrades and the coast
- [x] A cut-off save falls back to the backup
- [x] A code is under 2,000 characters and restores on a clean browser

## 2.5 Idle and offline

- **Builder:** `session-builder-light`
- **Read:** spec 6.5, 11.3

A free moon that earns, the idle rate and the away screen. No Tide memory yet.

**Done when**

- [x] A new game left alone for 2 minutes earns at least 8% of the on-beat rate
- [x] Time away is limited, and a clock set backwards gives 0

## 2.6 Play it

- **Builder:** `needs-me`

Try all three views on a phone and a computer.

**Look for**

- [x] Which view do you use most? Should it be the default?
- [ ] Can you tell where the coast is uneven just by looking?
- [ ] Do you want to go and level it?

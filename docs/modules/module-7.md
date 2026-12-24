# Module 7: Make it pop

Light, water and sound.

Do the sessions in order. Spec sections are in `docs/spec.md`.

## 7.1 Effect pipeline

- **Builder:** `session-builder`
- **Read:** spec 8

Render targets, pass order, tiers, Auto, fallback for 8-bit targets, and a debug menu that switches each effect.

**Done when**

- [ ] Low tier with all effects off matches the old picture
- [ ] Auto never changes tier more than once in 20 s

## 7.2 Bloom and colour

- **Builder:** `session-builder`
- **Read:** spec 8

Effects 3, 7 and 8.

**Done when**

- [ ] Pictures of all three seas and the ending
- [ ] Only glowing pixels bleed light
- [ ] Town windows glow at night without hiding crests

## 7.3 Water surface

- **Builder:** `session-builder`
- **Read:** spec 8

Effect 2.

**Done when**

- [ ] Crest outlines keep a contrast of 1.5:1 or more against the water behind, measured from pictures

## 7.4 Shadows and shafts

- **Builder:** `session-builder`
- **Read:** spec 8

Effects 1 and 4.

**Done when**

- [ ] Shadows move with the moon and with swells
- [ ] High tier adds less than 5 ms a frame on the CI machine, or the result is reported as not measurable there

## 7.5 Tilt-shift and impact

- **Builder:** `session-builder`
- **Read:** spec 8

Effects 5 and 6.

**Done when**

- [ ] Blur never covers the third of the screen around the moon
- [ ] All movement effects are off with reduced motion

## 7.6 Sound

- **Builder:** `session-builder-light`
- **Read:** spec 9

Everything in section 9.

**Done when**

- [ ] No clicks when notes overlap, checked by rendering offline
- [ ] Mute silences everything within 50 ms

## 7.7 Look test

- **Builder:** `needs-me`

Open the debug menu on your phone. Switch each effect on and off while you swing.

**Look for**

- [ ] Keep, soften or cut each effect
- [ ] Can you still read the rhythm with everything on?

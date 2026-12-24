# Module 8: Ship it

Everything between a good game and a game people can start.

Do the sessions in order. Spec sections are in `docs/spec.md`.

## 8.1 Accessibility

- **Builder:** `session-builder`
- **Read:** spec 10.1

Keyboard play, Tide assist, announcements, contrast and shapes.

**Done when**

- [ ] The first 10 minutes can be completed by keyboard alone, tested
- [ ] Tide assist earns 60% to 80% of the on-beat rate

## 8.2 Settings

- **Builder:** `session-builder-light`
- **Read:** spec 8, 9, 10

Quality, sound sliders, reduced motion, save codes, reset with a confirm step.

**Done when**

- [ ] Every setting survives a reload

## 8.3 Home Screen and link preview

- **Builder:** `session-builder-light`
- **Read:** spec 11.2

Web manifest, icons, preview picture, title and description.

**Done when**

- [ ] The game opens full screen from the Home Screen
- [ ] No service worker is added unless `docs/decisions.md` explains why

## 8.4 Hard cases

- **Builder:** `session-builder`
- **Read:** spec 11

Rotation, resizing, background tabs, two open tabs, no storage, no WebGL 2, very slow devices.

**Done when**

- [ ] Each case has a test or a written manual check
- [ ] Two open tabs never overwrite a newer save

## 8.5 Final speed pass

- **Builder:** `session-builder`
- **Read:** spec 11.1

Meet every budget.

**Done when**

- [ ] The budget table is printed with measured values
- [ ] Download is under 400 KB compressed

## 8.6 Last playthrough

- **Builder:** `needs-me`

Play from a new save to the ending on your own phone. Give the link to three people and watch them start without helping.

**Look for**

- [ ] Do they find the rhythm in 2 minutes?
- [ ] Anything that made you stop playing

# Undertow: game spec

Undertow is an incremental browser game. You drag the moon over a voxel bay. The sea follows it, breaks the cliffs, and carries the sand back out to you. You spend that sand on things that change how the water moves.

There are three seas, one behind another. Something in the last one has held the moon in place all along.

The approved prototype is `prototype/undertow3d.html`. **Its feel is the reference.** Where this spec is silent, do what the prototype does. Where they disagree, the spec wins.

## 1. The rules that decide arguments

1. **Everything water moves changes where water goes next.** Every feature must answer two questions: what does water do to it, and how does it change the water? A feature that answers only one gets redesigned or cut.
2. **The water is the interface.** Rhythm is read from swells, foam, glow and sound. No timing rings, beat bars or "perfect!" text.
3. **The moon is always the main verb.** No upgrade makes dragging pointless. Playing well earns 4 to 8 times what idling does at the same upgrades.
4. **An upgrade raises a number and opens a connection.** At least two thirds of upgrades must change how two systems meet.
5. **Kind to the player.** No ads, purchases, daily streaks or lost progress. Water can knock things about, but nothing bought is ever destroyed.

## 2. Scope

| Item | Target |
| --- | --- |
| Platform | Browsers with WebGL 2, on phones and computers |
| Hosting | GitHub Pages, static files only, no server |
| Session style | 2 to 10 minutes active, with idle and offline progress |
| Length | About 9.5 to 10 hours to the ending: 2.5 h, 3 h and 4 h across three seas. Then optional New Moon runs |
| Currencies | Sand, gold, pearls, phases |
| Libraries at runtime | None. Dev tools only |
| Out of scope for 1.0 | Accounts, leaderboards, multiplayer, app stores, translation |

## 3. World

Coordinates: **x** runs along the coast, **z** runs from the deep (0) toward the cliff, **y** is up. One unit is one voxel.

| Constant | Value | Note |
| --- | --- | --- |
| `NX` | 240 | Fixed on every device, so a save fits every screen |
| `NZ` | 92 | |
| `Z0` | 52 | Resting line of the cliff face |
| `SEA` | 18 | Still water height |
| `DEEP` | 3 | Rows 0 to 2 collect sand |
| `MOON_Y` | 50 | The moon never changes height |
| `G` | 180 | Gravity in voxels per second squared |

The world is a grid of columns, not cubes. Each column stores: floor height, solid rock top, sand depth, gold share of that sand, hanging cap bottom and top, cap fall speed, rock health, rock type, ore density, water depth, and foam. Cubes exist only in the shader.

### 3.1 The wide coast

The prototype's bay was 62 or 116 columns wide. The final coast is 240, and the camera shows about 90 at a time. It is one continuous simulation: no separate bays, no seams, no loading.

- **Travel has a reason.** Ore, coves and towns vary along x, on a scale of 40 to 70 columns. A player should see a better spot from where they are.
- **Advance is coast-wide.** Distance carved is the average advance of the cliff face over all 240 columns. When the average passes `Z0 + 5`, the land slides one row toward the deep, at most 6 rows a second. Two rows are one metre.
- **Local limit.** Waves can cut at most 24 rows behind the average face.

#### Layers keep the coast even

Rock lies in layers that run the whole length of the coast, one behind another. Each layer is about 1.9 times harder than the one before. A cove dug too deep hits hard rock early, while the stretches beside it are still soft. The best move is usually to go and level the coast. Nothing forces it, and no text says so.

- Layers are measured from the coastline the sea started with. Their edges wander by up to 2 rows, so they look natural.
- Each layer has its own colour. A cove that has gone ahead shows the next colour, so the player can see where the coast is uneven.
- Ore is richer at the back of each layer, so digging ahead stays a real choice.
- When the average face enters a new layer, the coast marks it: a low note, a new chord, and a shift of light.

Tested on a copy of the prototype at 240 columns, 5 minutes per run, Resonance 2, cliff softness 2, layers 10 rows thick. One run each, so treat the numbers as a guide.

| Player | Layers | Average advance | Unevenness | Sand |
| --- | --- | --- | --- | --- |
| Stays in one cove | No | 94 rows | 19.5 rows | 26,900 |
| Seeks the part furthest behind | No | 163 rows | 6.0 rows | 58,500 |
| Stays in one cove | Yes | 29 rows | 9.2 rows | 19,900 |
| Seeks the part furthest behind | Yes | 37 rows | 2.4 rows | 25,400 |

Unevenness is the standard deviation of the cliff face. Layers cut it by more than half. Keeping the coast even earned about 27% more than staying put, and a stubborn player still made progress.

### 3.2 Camera

Three fixed views. All look down at the bay.

| View | Yaw | Pitch | Best for |
| --- | --- | --- | --- |
| Along the coast | 90° | 35° | Seeing swells side-on, reading rhythm. Fills a phone screen |
| Corner | 45° | 40° | Default. Reading the whole bay |
| Facing the cliff | 0° | 41° | Aiming at ore and weak rock |

- On-screen left and right arrows step through the views in the order above and stop at each end. Keys: `Q` and `E`.
- A change takes 450 ms with ease in and out. It is instant with reduced motion.
- Dragging works during a change. The moon follows the finger on its plane in every view, so "toward the cliff" is always toward the cliff on screen.
- The camera follows the moon along x. Nothing moves while the moon is inside the middle half of the view. Camera movement alone never moves the moon.
- The chosen view is saved.
- Only the top, front, left and right faces of columns are drawn. No view may show the back.

### 3.3 The three seas

Upgrades and structures come with the player from sea to sea. Boulders, reefs, kelp and heavy items (6.9) return to the hand, ready to place again. Loose stones stay behind.

| | First sea: the Chalk Sea | Second: the Harbour Sea | Third: the Moored Sea |
| --- | --- | --- | --- |
| Time | 2.5 h | 3 h | 4 h |
| Length | 360 m | 450 m | 600 m |
| Feel | Gentle, pale, dusk | Busy, slate and lamplight, night | Vast, dark iron and glass, aurora then dawn |
| Sea bed | A plain slope | A long sand bar halfway in | A deep basin |
| Slosh time `T` | About 2.3 s | About 2.6 s, a slower swing | About 1.7 s, a quick one |
| New trouble | None | A steady swell from the left | Tide gates in the city |
| Towns | Hamlets | Harbour towns | One tidal city |
| New tools | Crabs, stones, the iron ball, boulders, Tide memory, reefs | Kelp, second moon, Flick | Tuned glass, Dip |

The slosh times are calculated from the sea bed shapes. Tune the bed, never the rhythm window, to change them. Each sea therefore asks the player to find a new rhythm.

**Layers.** Hardness is relative to the first chalk.

| Sea | Layer | Metres | Hardness | Behaviour |
| --- | --- | --- | --- | --- |
| 1 | Chalk | 0 to 80 | 1 | Clean slabs |
| 1 | Flint chalk | 80 to 180 | 1.9 | Falls leave boulders and flints |
| 1 | Packed clay | 180 to 280 | 3.6 | Slumps without undercutting. Clouds the water, so waves lose 15% more energy until it settles |
| 1 | Ironstone, then the first wall | 280 to 360 | 7 | Big slabs, big splash waves |
| 2 | Sandstone | 0 to 100 | 13 | Yields twice the sand and builds bars that slow waves. Clouds the water, as clay does |
| 2 | Slate | 100 to 220 | 25 | Splits into sheets that skim and carry far |
| 2 | Basalt | 220 to 350 | 47 | Hurt only by crests at resonance ×2.5 or more |
| 2 | Coral stone, then the second wall | 350 to 450 | 90 | Grows back slowly if left alone |
| 3 | Granite | 0 to 130 | 170 | Hurt only by focused or spring tide crests |
| 3 | Singing glass | 130 to 290 | 320 | Each broken slab sends out a ring wave of its own |
| 3 | Old foundations | 290 to 450 | 610 | City stone and iron, held up by chains that must be broken first |
| 3 | The Mooring | 450 to 600 | 1,150 | See section 7.2 |

### 3.4 Crossing to the next sea

1. The last layer of each sea is a wall about 14 rows thick, with light showing through the cracks.
2. The wall cannot be hurt until 90% of the coast has reached it. This is the one place where an even coast is required, and the player has been learning it for hours.
3. Then 5 strong crests in a row at resonance ×3 or more bring it down along its whole length.
4. The next sea stands 4 voxels higher, so it pours in. This is the real simulation, not a film.
5. The land and the sea bed slide 60 rows over about 20 s, and the new coast arrives. The player can swing the moon the whole time.
6. A huge iron chain link, half buried in the wall, falls into the deep. The moon brightens and gains a new move.

The first two walls work this way. The third sea ends at the Mooring.

## 4. Water

Keep the prototype's solver: 2D shallow water on a staggered grid, 3 substeps per 1/60 s tick, with overtopping, wetting and drying, and spill on slopes steeper than 1.3.

- **Moon force:** a Gaussian pull, base height 6, base radius 14.
- **Energy:** friction as in the prototype. Total water volume drifts back to `SEA` at 2% of the error per tick.
- **Limits:** speed clamped at 75. No height, depth or speed may ever be NaN or infinite.
- **Sleep:** split the bay into tiles of 20 × 23 columns. A tile with no speed above 0.4, no falling caps and no loose sand on a slope skips its update. Any active neighbour wakes it.

### 4.1 Resonance

Resonance reads the water, never the finger. It multiplies on top of the real wave build-up.

- `T` is the bay's slosh time: twice the time a wave needs to cross from the deep to the cliff under the moon. It is about 2.3 s in the first sea, 2.6 s in the second and 1.7 s in the third.
- A **strong crest** is a crest at the coast higher than 3.2 that then drops below 72% of its peak.
- A strong crest 0.72 to 1.32 `T` after the last one adds a step. One outside that window removes a step. After 1.6 `T` with none, a step fades every half `T`.
- Each step adds ×0.25. The cap is 4 steps per Resonance level.
- The multiplier applies fully to sand delivered. It raises cliff damage by its square root and moon pull by 10% per ×1.
- **Feedback:** crests glow blue-green as steps rise. Each hit pulses the glow and plays the next note of a pentatonic scale. When the streak fades, so does the light.

Measured in the prototype over 40 s at Resonance 2, phone size. The prototype has the first sea's bed:

| Seconds per half swing | Sand | Average multiplier |
| --- | --- | --- |
| 0.6 | 882 | 1.0 |
| 0.85 | 1,850 | 1.3 |
| 1.05 | 4,090 | 2.5 |
| 1.25 | 3,305 | 2.4 |
| 1.5 | 1,278 | 1.9 |
| 1.9 | 38 | 1.0 |

The final game must keep this shape: the best tempo earns at least 3 times the tempos of 0.6 and 1.5.

## 5. Cliff and sand

- **Undercut:** water damages rock at the tide line by speed squared, more on a high run-up. So do the stones it throws (6.9). At zero health the column becomes a notch with a hanging cap.
- **Collapse:** a cap more than 2 to 4.4 columns from whole rock falls, with its connected neighbours within 11 columns.
- **Yield:** 22% of a fallen cap's height becomes loose sand. More than this buries the bay and kills the waves, so do not raise it. Change `SAND_VALUE` (0.2 per unit) to tune income.
- **Transport:** water faster than 2.5 carries sand. The pull toward the deep is 2.5 times stronger than the push toward the coast.
- **Piles:** sand slides on slopes above 1.15 dry and 0.7 wet.
- **Protection:** sand and rubble in front of a cliff take the wave's energy. Collecting and attacking therefore depend on each other.

## 6. Systems and how they connect

| System | What water does to it | How it changes the water | Also feeds |
| --- | --- | --- | --- |
| Moon | Nothing | Pulls the swell | Everything |
| Cliff | Undercut and dropped | A cove focuses waves, a headland splits them. Slabs make splash waves | Sand, gold, boulders, stones |
| Sand | Carried and piled | Shallows steepen and slow waves | Income, crabs, reef |
| Resonance | Raised by crests in time | Stronger pull and bite | Pearls, glass, kelp |
| Stones | Dragged, lifted, thrown and ground to sand | They break rock and so shape the coast. A beach of them slows waves and shelters the cliff | Cliff, sand, crabs |
| Heavy items | Rolled by strong surges | Waves bend around them, and they smash the foot of the cliff | Cliff, stones |
| Crabs | Almost nothing. A moon close by nudges them aside | They push sand and light stones along the bed, and wear trails into it, which changes its shape and so the waves | Sand that lies on the floor |
| Boulders | Rolled slowly by the strongest surges | Waves bend around them and meet behind | Focused hits on basalt |
| Reef | Fed by sand settling in calm water, chipped by hard surges | Raises the bed, so waves break earlier and steeper | Pearls |
| Kelp | Sways, and torn loose above speed 30, then regrows | Calms side slosh and clears clouded water | Holds glow and releases it on a ×3 crest |
| Tide memory | Replays your own swing | Runs the moon while you are away | Idle income |
| Second moon | Nothing | Adds a second swell. Moons in line make a spring tide | Granite, glass, the Mooring |
| Towns | Undercut, then houses slide in and break up | Sea walls reflect waves, breakwaters bend them, groynes trap sand, tide gates turn them | Gold, keepsakes, reefs |

### 6.1 Crabs

Crabs roam the sea floor and push loose sand into the deep. They collect, and do not damage the cliff: that is for the water and what it throws. The sand stays real sand on the bed all the way, so where they work the floor changes, and the waves with it.

- **Choosing:** each crab looks for sand by itself. It prefers large piles and near ones, leaves alone what another crab is after, and finds a way around rock.
- **Crowds:** a crab at a big pile draws others to it. The crowd breaks up as the pile shrinks. No crab leads, and nothing assigns them.
- **Trails:** crabs wear the floor down a little where they walk, and it fills in again over about 90 s. Later crabs prefer worn floor, and so does running water.
- **Stones:** a crab shoves light stones along with the sand, and walks around heavy ones.
- **Water:** waves and currents do not move them, not even strong ones.
- **The moon:** when it comes close, within about one more radius of the ball the player sees, it nudges them slowly aside. The reach of its pull does not matter here, and Wider moon does not change it. They keep to the floor, are never thrown, and go back to work when it has passed. A player can herd them, but does not have to avoid them.
- **Nothing to do:** with no sand near, a crab wanders, rather along trails than beside them.

### 6.2 Boulders

The flint chalk layer leaves boulders, 3 × 3 columns and 5 high. The player holds one for 0.4 s and drags it anywhere on the bed. Up to 6 can be placed. Two boulders with a gap make a focused beam behind them. A placed boulder is never lost: if a surge rolls it into the deep, it returns to the hand.

### 6.3 Reef

Bought as a seed and placed on the sea bed. It grows where sand settles at a speed below 6, up to 7 high. A grown reef makes 1 pearl for each strong crest that passes over it at resonance ×2 or more. A surge above 40 chips it, for a burst of 3 pearls and lost height.

### 6.4 Kelp

Planted in patches of 5 × 5. It damps sideways motion by 35% and forward motion by 8%, which makes the rhythm cleaner near it. It charges while the bay is calm. A crest at ×3 or more releases the charge as light and adds one resonance step.

### 6.5 Tide memory

This is how the game becomes idle. The player swings the moon and the game records the last 4 full swings. On letting go, the moon repeats that loop at 60% of the resonance steps the player reached. A better swing makes better idle income, and the recording is the player's own.

Before Tide memory is bought, a free moon drifts by itself and must earn something: at least 8% of a good on-beat rate. **The prototype fails this.** A new game left alone for two minutes earned 0 sand.

### 6.6 Second moon

Bought in the second sea. Smaller, with a pull of 55%. It runs on a circular path the player drags to size and position. When both moons are within 12 columns, their pulls add up and crests are about 40% higher: a spring tide.

### 6.7 Towns

Little voxel towns stand on the cliff tops, and in the end the sea takes them. They should be charming enough that the player slows down to look.

**The people always leave first.** Nobody is ever hurt or seen in the water. When the cliff comes within 8 rows, a bell rings and small lanterns walk inland. The next town back has their boats, their bell and a few more windows. The tone is moving house, not disaster.

**How a town falls.** Each building stands on real columns. When half of them are gone, the building tips and slides in with the slab. It floats for a while as planks, roofs and barrels, which the water carries to the deep for gold. A stone building that sinks whole becomes a base that a reef can grow on.

**How a town changes the water.** Its walls and piers are real obstacles in the simulation.

| Sea | Towns | Size | What they are made of | What they do to waves |
| --- | --- | --- | --- | --- |
| 1 | 5 hamlets | 4 to 9 buildings | Huts, net racks, wooden jetties, smoking chimneys, washing lines | Jetties break the swell up slightly. Nothing is repaired |
| 2 | 6 harbour towns | 12 to 25 | Terraces, a windmill, cranes, stone quays, a market with awnings, ferries | Sea walls reflect waves back. Breakwaters bend them. Groynes trap sand. One wall section is repaired every 40 s while a town has people |
| 3 | One city in 4 districts | 40 to 60 in each | Stacked streets, bridges, water wheels, bell towers, chained houses, glass roofs | Tide gates open and close every 4 `T`, and send waves along canals. Each district has its own pattern, which can be learned and used |

- A sea wall that reflects a wave cleanly makes resonance easier in front of it. Breaking it early is not always right.
- Windows light at night and reflect in the water. Bells swing on strong crests, tuned to the resonance scale.
- Buildings add weight, so an overhang below a town falls sooner.
- Each town has a generated name on a small sign, such as Little Wick or Saltmarrow. The name comes back in the next town: New Saltmarrow, then Upper Saltmarrow.
- **Keepsakes.** Each town leaves 2 to 4 small objects, 36 in all: a music box, a blue door, a brass fish. They sit on a shelf with one line each. A full set from one sea gives +10% gold. Many of the later ones show a chain, a ring or a moon.
- At most 260 buildings exist at once, drawn as instanced boxes. No building has more than 14.

### 6.8 New moves for the moon

Each chain link that falls gives the moon back some freedom.

- **Flick** (after the first sea): let go while moving fast, and the moon glides on and slows down by itself. Two quick flicks can hold a rhythm across the bay.
- **Dip** (after the second sea): at resonance ×4 or more, hold still for half a second and the moon sinks low over the water. The next push is twice as strong, and the streak drops by half. This is the first time the player ever sees the moon change height.

### 6.9 Abrasives

Stones and other hard things that the water throws at the cliff. **Only water moves them, never the moon itself.** The moon moves the sea, and the sea does the damage. The human approved a first version in a trial on 2026-12-29 (`?abrasives`).

**Where stones come from.** They break out of the cliff. A stone is a part of the rock that fell, so its weight in sand is taken off what that fall leaves, and comes back as it wears. Each layer therefore arms the player for the next one. Some rock is rich in stones, which shows in the cliff before it falls, so aiming at it is a choice.

| Kind | From | Character |
| --- | --- | --- |
| Chalk rubble | Chalk | Soft and light. Crumbles after a few hits |
| Flint | Flint chalk, packed clay | Hard and sharp. The first sea's main tool |
| Pumice | Drifts in from the deep | Floats and rides the crests, until it soaks and sinks |
| Later seas | Slate, basalt, coral stone, granite, glass | One kind each at most, and only if it moves or breaks rock in a way that no earlier kind does |

**What decides what a stone does.** Each kind has a density, a drag, a hardness and a bluntness, as data. Damage follows from its weight, its speed, its sharpness, and how much harder it is than the rock. Nothing is scripted by kind, place or beat.

- **Water still wears rock by itself.** The first chalk plays as it did without stones, and no coast is ever a dead end. In harder rock, stones do more and more of the work: about half in packed clay when the player swings on the beat.
- **They wear out.** Hits and rolling make a stone smaller and blunter, until it is sand. There is no timer. At most 250 exist, and when there are more the most worn one crumbles first. One that rolls into the deep is banked as sand.
- **Few are tools, many are cover.** Loose stones break rock. Stones packed together hide each other from the water, slow the waves above them and shelter the cliff behind.
- **They never hurt anyone.** A hit does nothing to a hamlet's ground, or to the 12 rows in front of it, while people live there, and nothing anywhere while they are leaving. Stones never land on the cliff top. They do not hurt the wall at the end of a sea, buildings, boulders or reefs.

**Heavy items** are bought once, with gold, and kept for good. The player places them as boulders are placed. They never wear out, and one that rolls into the deep returns to the hand. Each is a single big thing with a character of its own, not a stronger version of the last.

| Item | Sea | What it does |
| --- | --- | --- |
| Iron ball | 1 | Lies still in calm water. A strong surge rolls it into the foot of the cliff, and it leaves a crater |
| Millstone | 2 | Rolls along the coast on its edge, and grinds a long low notch |
| Ship's mast | 3 | Floats, and rams the cliff end first when a crest carries it |

**Upgrades** change what falls and how long it lasts. They never sell stones. Their prices are in the table in section 7:

| Name | Effect |
| --- | --- |
| Coarse breaks | Falls leave more of their rock as stones, and less as sand |
| Tough stones | Stones wear more slowly |
| Sharp edges | Stones keep their edge longer. They bite more, but roll less far |
| Sill | A low ridge along the deep that turns some stones back |

**What should arise by itself.** These are the reason for the system. Each must come from the rules above, with no code that knows its name, and each is measured in ordinary play over at least four coasts. The trial column is what was measured on 2026-12-29.

| Behaviour | Target | Trial |
| --- | --- | --- |
| Stones are tools when loose and cover when packed | A dense beach cuts the loss of the cliff behind it by at least 20% | Yes, with a beach laid by hand |
| Beaches form and are stripped again | In 10 minutes of play at least one dense beach forms, and a run of strong crests clears it | No. Natural beaches stay thin |
| Coves collect stones and dig themselves deeper, until stones or sand choke them | A cove with stones advances faster than the coast beside it, then slows, and the coast stays inside the limits of 3.1 | No. Coves hold about a third of the stones, but advance half as fast as the rest |
| Crabs crowd and disperse | The largest crowd is at least twice what it is without the rule | Yes |
| Trails last | A trail outlives the crab that made it by a minute | Yes |
| Placing a heavy item matters | Placed well, the ball hits at least 5 times as often as when left alone | Not measured. Alone it hits 2 to 3 times in 10 minutes |

If one of these can only be had by scripting it, drop the target instead, and say so.

**Playing still beats waiting.** The rule in section 1 holds with stones: on the beat earns the most, casual play less, and idling the least, in every layer. The trial breaks this in packed clay, where idling carved faster than casual play. It also roughly doubled the pace, so the prices and times in section 7 need tuning again.

## 7. Economy

Sand buys strength. Gold buys structures. Pearls buy changes to the rules. Phases last through New Moon.

Rates measured in the prototype, on the beat, phone size: about 1,000 sand a minute with no upgrades, 3,600 at Resonance 1, 6,000 at Resonance 2, 17,700 at Resonance 4.

Hardness rises about 1,150 times from first chalk to the Mooring. Damage upgrades, resonance, focusing and spring tides together must keep up with it. Waves themselves must not grow without limit, so later power comes mostly from damage and focus, not height.

All values live in `src/content/*.json`. Costs follow base × growth^level. These are **starting values** for the balance bot to tune.

| ID | Name | Effect per level | Max | Cost | Opens |
| --- | --- | --- | --- | --- | --- |
| `moon.mass` | Heavier moon | Pull +5%, up to a safe limit in the water | 20 | 60 sand × 1.7 | |
| `moon.reach` | Wider moon | Radius +1 | 6 | 400 sand × 2.4 | Slower, broader swells |
| `moon.grip` | Undertow | Sand carried out +15% | 10 | 90 sand × 1.75 | |
| `res.level` | Resonance | Cap +×1 | 6 | 200, 2.5k, 40k, 600k, 20M, 900M sand | Glow, basalt, Dip |
| `res.ear` | Patient sea | Rhythm window +4% each side | 4 | 1.5k sand × 4 | |
| `res.echo` | Long echo | Fade starts 0.3 `T` later | 4 | 6k sand × 3.5 | |
| `res.harmonic` | Harmonics | Half-time crests also hold the streak | 1 | 60 pearls | Two tempos |
| `cliff.salt` | Salt cracks | Tide line damage ×1.2 | 40 | 120 sand × 1.8 | Every new layer |
| `cliff.weight` | Long overhangs | Slabs hang 0.5 further before falling | 5 | 3k sand × 3 | Bigger splash waves |
| `cliff.splash` | Falling thunder | Slab splash wave +25% | 5 | 25 gold × 2.4 | Splash can hold a streak |
| `sand.sieve` | Fine sieve | Gold +15% | 8 | 800 sand × 2.1 | |
| `crab.count` | Crabs | +1 crab | 24 | 15 gold × 1.28 | Sand on the sea floor, trails |
| `crab.carry` | Bigger claws | Pushes 40% more at a time | 8 | 30 gold × 1.9 | |
| `crab.grip` | Quick feet | Walks and pushes 20% faster | 5 | 40 gold × 2.2 | |
| `crab.surf` | Surfing crabs | To be decided: crabs are no longer swept off | 1 | 40 pearls | |
| `boulder.hold` | Boulder hand | +1 placed boulder | 5 | 50 gold × 2.3 | Wave focusing |
| `boulder.smooth` | Smooth stone | Focused waves +10% | 5 | 15 pearls × 1.8 | Basalt |
| `ball.iron` | Iron ball | One iron ball, kept for good | 1 | 120 gold | Craters in the cliff |
| `stone.coarse` | Coarse breaks | Stones from falls +20% | 5 | 2.5k sand × 2.6 | Tools and beaches |
| `stone.tough` | Tough stones | Stones wear 15% more slowly | 5 | 4k sand × 2.6 | |
| `stone.sharp` | Sharp edges | Edges last 20% longer and bite 10% more, but roll less far | 5 | 60 gold × 2.2 | |
| `stone.sill` | Sill | A ridge along the deep, 1.5 voxels higher | 3 | 150 gold × 2.4 | Stones stay in the bay |
| `reef.seed` | Reef seed | +1 reef | 5 | 80 gold × 2.5 | Pearls |
| `reef.lime` | Lime | Reefs grow 25% faster from passing sand | 5 | 120 gold × 2 | |
| `reef.spill` | Living reef | Chipped pieces seed small new reefs | 1 | 90 pearls | |
| `kelp.patch` | Kelp | +1 patch | 6 | 100 gold × 2.2 | Clear water, clean rhythm |
| `kelp.glow` | Lantern kelp | Stored charge +50% | 4 | 25 pearls × 2 | |
| `memory.unlock` | Tide memory | The moon repeats your swing | 1 | 12k sand | Idle |
| `memory.keep` | Deep memory | Keeps +8% of your streak | 5 | 60k sand × 3.5 | |
| `memory.sleep` | Night tide | Offline limit +2 h | 4 | 20 pearls × 2 | Offline |
| `second.moon` | Second moon | A second swell | 1 | 250 pearls | Spring tides |
| `second.mass` | Its weight | Pull +9% | 5 | 60 pearls × 1.7 | |
| `glass.ring` | Tuned glass | Ring waves hold the streak | 3 | 400 pearls × 2 | Chain breaks |
| `town.salvage` | Beachcombers | Gold from towns +20% | 6 | 200 gold × 2 | |
| `town.raft` | Driftwood | Floating wood calms the water around it | 1 | 900 gold | Clean rhythm |
| `town.wall` | Borrowed walls | Fallen quay stone can be placed like a boulder | 3 | 2.5k gold × 2.5 | Reflection |
| `town.wheel` | Water wheels | Sunken wheels turn passing crests into gold | 4 | 6k gold × 2.2 | Resonance |
| `town.gate` | Gate keeper | Hold a tide gate open or shut for one swing | 3 | 700 pearls × 1.9 | The city |
| `flick.glide` | Long glide | Flick carries 20% further | 4 | 80 pearls × 1.9 | |
| `dip.deep` | Heavy dip | Dip push +20% | 4 | 900 pearls × 1.8 | Granite |
| `dip.keep` | Light touch | Dip costs less of the streak | 3 | 1.2k pearls × 2 | Resonance |

### 7.1 Pacing

Tuned for a player who is active about a third of the time. The balance bot must land within 25%.

| Sea | Moment | Time |
| --- | --- | --- |
| 1 | First slab falls | 5 to 12 s |
| 1 | First purchase | 45 s |
| 1 | Resonance 1 | 2 min |
| 1 | First crab | 8 min |
| 1 | First hamlet falls | 15 min |
| 1 | Flint chalk, first boulder | 25 min |
| 1 | Tide memory | 40 min |
| 1 | Packed clay, first reef and pearl | 1 h 10 min |
| 1 | Ironstone | 1 h 45 min |
| 1 | First wall falls. Flick | 2 h 30 min |
| 2 | First harbour town, kelp | 2 h 45 min |
| 2 | Slate, second moon | 3 h 20 min |
| 2 | Basalt | 4 h |
| 2 | Coral stone | 4 h 45 min |
| 2 | Second wall falls. Dip | 5 h 30 min |
| 3 | First city district | 5 h 50 min |
| 3 | Singing glass | 6 h 30 min |
| 3 | Old foundations | 7 h 30 min |
| 3 | The Mooring is uncovered | 8 h 40 min |
| 3 | Ending | 9 h 30 min |

- Between 30 s and 4 min should pass between useful purchases in the first sea, and 1 to 7 min in the third.
- Something the player has never seen should appear at least every 25 minutes: a layer, a town, a tool, a keepsake set or a move.

### 7.2 What the moon wants

**She wants to go up.** The moon has never changed height, because she can't. Long ago the people of the last city wanted steady tides, so they chained her to the sea bed. She has been wearing her way through three coasts to reach the other end of the chain.

The fixed height starts as a rule of the game and turns out to be the story. **Never explain this in text before the end.** Let players work it out:

- **First sea:** hamlets hang old iron rings over their doors. Dragging the moon hard against the edge of the bay gives a faint metal creak. A chain link falls out of the wall.
- **Second sea:** a chain runs through the cliff in cross-section, always leading inland. Harbour towns moor their boats to it without knowing what it is.
- **Third sea:** the city is built around the chain. Its bells and gates run on the tides that the moon was made to keep. At night, a thin glint runs from the moon down to the cliff.

**The Mooring.** Under the city lies a ring of iron as wide as 60 columns, holding the end of the chain. It is held by 5 links spread along the coast, and each asks for something the player has learned:

1. A plain on-beat swing, held for 12 crests
2. A beam focused between two boulders
3. A ring wave from singing glass
4. A spring tide
5. A Dip at full resonance

A broken link stays broken. The other links pull tighter as each one goes, and the tide grows wilder.

**The ending.** The last link parts. The sea goes flat and silent for the first time. One line appears: "Lift her." The player drags up, the one direction that never worked, and the moon rises. The camera tilts to follow. Every town lamp on the coast goes out to watch. The higher she goes, the more stars there are. When the player lets go she stays there, small and free, and the credits run.

**After.** A quiet still bay, kept as a scene to visit. Then, one evening, a faint swell: she has come back for a visit, without a chain. That is New Moon.

### 7.3 New Moon

New Moon starts a fresh first sea with a new seed. It resets everything except phases, keepsakes, records and settings. A run should take 3 to 4 hours. Phases earned = seas crossed, plus 1 for every 12 keepsakes found in that run. Each run has one twist, such as a permanent swell, a coast of coves, or towns that rebuild twice as fast. In New Moon the moon can always be lifted. Higher means a wider, gentler pull.

| ID | Phase upgrade | Effect | Cost in phases |
| --- | --- | --- | --- |
| `ph.sand` | Old sand | All sand ×1.5 | 1 × 1.6, 10 levels |
| `ph.start` | Remembered tide | Start with Tide memory | 2 |
| `ph.crab` | Loyal crabs | Start with 6 crabs | 2 |
| `ph.map` | Chart | Ore shows through the cliff | 3 |
| `ph.third` | Dark moon | A third moon that pushes water away | 8 |

## 8. Look

The prototype's look stays: dusk sky, pale chalk, deep blue water, chunky cubes, a cut-away block in empty space. Post-processing makes it look like a small lit model on a table. **No effect may hide a crest's outline**, because that is how players read rhythm.

Effects in order. Tier is the lowest quality setting that uses the effect:

| # | Effect | What it does | Tier |
| --- | --- | --- | --- |
| 1 | Moon shadows | March 16 steps through the height texture toward the moon. Cliffs and swells cast real shadows | High |
| 2 | Water | Refracted sea bed, sky reflection at low angles, moving light patterns on the bed, a lit rim on thin crests | Medium |
| 3 | Bloom | Moon, glow, gold, foam and town windows bleed light. Half resolution, only from glowing pixels | Low |
| 4 | Moon shafts | Soft light through spray and mist | High |
| 5 | Tilt-shift | Slight blur at the top and bottom edges, 3 px at most. Never over the moon's third of the screen | Medium |
| 6 | Impact | A slab hit sends one faint ripple through the picture and a 2% camera punch | Medium |
| 7 | Colour grade | Dusk in the first sea, lamplit night in the second, aurora in the third, and dawn as the moon rises | Low |
| 8 | Edge shade and grain | Very light | Low |

- **Tiers:** Low, Medium and High, plus Auto. Auto starts at Medium. It drops a tier after 2 s below 50 frames a second, and raises one after 20 s with time to spare. It never changes more than once in 20 s.
- **Fallback:** without half-float render targets, use 8-bit ones and skip effects 1 and 4.
- **Reduced motion:** no shake, punch or ripple.
- **Flashing:** no full-screen brightness change faster than 3 times a second.

## 9. Sound

All generated in Web Audio, with no sound files.

- **Sea:** filtered noise that follows the crest height at the coast, panned by where the crest is on screen.
- **Resonance:** rising pentatonic notes. A soft held chord joins at ×3.
- **Towns:** bells, gulls, a hint of music from the market. They fade as the people leave.
- **Slabs:** low thumps scaled by size. Glass rings, and basalt clacks.
- **Music:** a slow pad that changes chord with each layer and key with each sea, tuned to the same scale.
- Separate sliders for sea, notes and music. One mute button. Sound starts on the first touch.

## 10. Screen

- **Top:** sand, gold, pearls (each hidden until first earned), distance. Multiplier in the middle.
- **Bottom:** a row of system buttons, each hidden until unlocked, with a dot when something is affordable. Camera arrows sit at the left and right edges at thumb height.
- **Shop:** opens as a bottom sheet on phones and a side panel on wide screens. It never covers the coast. The sea keeps moving behind it.
- **Upgrade row:** name, one line on what it does, current and next value, price, and small icons for the systems it touches. Touching an icon makes that system pulse in the bay.
- **Teaching:** one line of text at a time, shown when it is needed. No pop-ups. Never more than 12 words.
- **Shelf:** keepsakes, opened from the distance counter.
- **Away screen:** what the sea brought in, with one button.

### 10.1 Accessibility

- Whole game playable by keyboard: arrows move the moon, `Q` and `E` turn the view, `Tab` reaches the shop, `Space` holds a boulder or dips the moon, and Page Up lifts her at the end.
- **Tide assist:** holding still over the bay swings the moon for you at a good tempo. Earns 70% of the on-beat rate.
- Text 16 px or larger, contrast 4.5:1, touch targets 44 px.
- Ore, reef, kelp and each kind of stone differ by shape as well as colour.
- Currency gains and new unlocks are announced to screen readers, at most one every 5 s.

## 11. Technical design

- **Tools:** TypeScript in strict mode, Vite, Vitest, Playwright, ESLint. No runtime libraries.
- **Rendering:** raw WebGL 2, as in the prototype. One instanced column mesh, heights in float textures, water drawn depth first and blended once.
- **Deploy:** GitHub Actions builds and publishes to GitHub Pages. Use relative asset paths, because the site lives under the repository name.
- **Threads:** none needed. GitHub Pages cannot send the headers that shared memory requires.

| Folder | Holds | Must not |
| --- | --- | --- |
| `src/sim` | World, water, cliff, sand, towns, systems, economy | Touch the DOM, clock, `Math.random` or rendering |
| `src/content` | JSON for seas, layers, towns, keepsakes, upgrades, text | Hold logic |
| `src/render` | WebGL, camera, post-processing | Change the world |
| `src/ui` | HUD, shop, hints, input | Hold game rules |
| `src/audio` | Sound | Block a frame |
| `src/save` | Save, load, migrate, codes | Know about rendering |
| `tools/bot` | Balance bot that plays without a screen | Ship in the build |

The simulation has one entry point:

```ts
class Sim {
  constructor(content: Content, state: GameState)
  step(input: MoonInput, commands: Command[]): SimEvent[] // always exactly 1/60 s
  readonly state: GameState
}
```

- All randomness comes from a seeded generator kept in `state`. The same seed and inputs give the same result on the same machine.
- Rendering reads typed arrays from `state`. UI, audio and hints react to `SimEvent`s.
- Reuse arrays. No allocation inside `step` after start-up.

### 11.1 Speed budget

Measured in the prototype on a test machine, in milliseconds per tick with no sleeping tiles: 62 columns 1.1, 116 columns 1.9, 180 columns 2.9, 240 columns 4.2. Phones will be slower, and have not been measured.

| Measure | Budget |
| --- | --- |
| `step` at 240 columns, busy bay, on the CI machine | 4 ms average, 8 ms at the 99th percentile |
| Mid-range phone | 60 frames a second at Low, 45 or more at Medium |
| Background tab | Fully paused |
| First playable frame | 2 s on a fast phone connection |
| Download | 400 KB compressed |

If the budget cannot be met, move `src/sim/water` to WebAssembly before cutting the coast's width.

### 11.2 Saving

- Save to `localStorage` every 10 s, on every purchase, and when the page is hidden. Keep the previous save as a backup.
- Every save has a `version`. Migrations run in order, and each has a test with a real old save.
- If the coast data is damaged, rebuild it from its seed, sea and distance. Never lose currencies or upgrades to a damaged coast.
- **Safari can delete a site's data after 7 days without a visit.** So the game also gives a save code with progress, sea, upgrades, keepsakes and seed, under 2,000 characters, which can be copied and pasted. After 20 minutes of play it suggests once that the player add the game to the Home Screen or copy a code.
- Ask for persistent storage where the browser offers it.

### 11.3 Offline

On return: idle rate × time away × 50%, for at most 4 hours before upgrades. Idle rate is the average from the last 5 minutes without touch. If there is none, use 8% of the best active rate. The sea and cliff do not change while away.

## 12. Checks

- **Repeatable:** 20,000 ticks with one seed and input log give the same state hash twice.
- **Stable:** 10 minutes at the strongest pull with random input gives no NaN, and water volume stays within 3%.
- **Feel guard:** the tempo table in 4.1 keeps its shape. The best tempo earns at least 3 times 0.6 and 1.5.
- **Even coast:** over 5 minutes, a bot that seeks the part furthest behind earns 15% to 50% more sand than one that stays in a cove, and the one that stays still advances at least 50% as fast.
- **Three rhythms:** the best tempo in each sea is within 12% of its own `T`, and the tempo table keeps its shape in all three.
- **Crossing:** 200 crossings from random states finish with no NaN, no lost upgrades and the right water level.
- **Towns:** no test may ever leave a lantern in the water.
- **Idle:** a new game left alone for two minutes earns sand.
- **Stones:** ten minutes of random play loses no sand, never passes the cap, and leaves no stone on the land. The targets in 6.9 are measured, and a miss is reported and not hidden.
- **Balance bot:** three players (idle, casual, skilled) run through all three seas. Results go to `tools/bot/report.csv`.
- **Pictures:** Playwright takes each view of each sea at 390 × 760 and 1280 × 800 from a fixed state.
- Automated checks cannot judge fun. Sessions tagged `needs-me` exist for that.

## 13. Assumptions to confirm

1. The thing the moon wants is to be let off her chain, and the ending is lifting her.
2. Towns empty before they fall, so the mood stays warm.
3. Upgrades carry over between seas. Only the coast is new.
4. The game is free on GitHub Pages.

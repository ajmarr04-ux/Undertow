# Progress

| Session | Tests | Commit | Notes |
| --- | --- | --- | --- |
| 1.1 | 18 unit, 1 e2e passed | d36eff8 | CI workflow not yet run on GitHub |
| 1.2 | 39 unit, 1 e2e passed | 9a1720b | Ore veins widened from 8 to 15 columns for the wide coast |
| 1.3 | 64 unit, 1 e2e passed | 9ecafb6 | Volume dips up to 4.5% with the widest moon at the strongest pull; cap it when moon.reach is added |
| 1.4 | 85 unit, 1 e2e passed | 20e4f63 | First slab 18 of 20 coasts in 5 to 12 s, all within 25%. Even coast gain 34% on average, single coasts 15 to 53%. Result depends on where the staying bot stands |
| 1.5 | 100 unit, 1 e2e passed | bd13eb7 | Best tempo 4.5 times 0.6 and 3.6 times 1.5, mean of 8 coasts with a smooth swing between rows 10 and 50. Wider swings fall below 3 times 1.5, in the prototype too. T climbs to its limit when the moon stays in one deep cove |
| 1.6 | 114 unit, 1 e2e passed | aa15386 | Step 2.2 ms average, 4.2 ms at the 99th percentile here; GitHub's machine not measured. Sand is the same with sleep in constant play. With rests, single coasts move up to 2.8% and the total 0.5%. Sleep saves nothing in a busy bay |
| 1.7 | 140 unit, 8 e2e passed | 2bcbe60 | Camera is 45 and 40 degrees as in spec 3.2, not the prototype's angles. Speed and heat on a real phone not measured. Starts at Resonance 0 with no shop; ?resonance=1 to compare |
| 1.8 | Played by the owner | 85551b6 | Asked for the whole coast in view, now done. Module 1 closed by the owner. No phone model, stutter or heat was reported |
| 2.1 | 213 unit, 17 e2e passed | 033152a | The view buttons and Q and E work during a drag. Along the coast leaves a strip of sky on the left of wide windows. Facing on a phone shows 65 to 82 columns, not 90. Not tried on a real phone or in Safari |
| 2.2 | 364 unit, 23 e2e passed | a765e86 | A finger held at the edge of the window carries the moon on along the coast. Edge width 12% and 80 columns a second are first guesses, for 2.6 to judge on a real phone. Facing on a phone has no soft end, because the moon has no room there |
| 2.3 | 409 unit, 23 e2e passed | f2ba703 | About 40% more gold shows on the cliff than before, for 4.8 to balance. Two good spots are certain on the 40 tested coasts, which include the one every new game uses; 1 of 200 other coasts had a small gap. Later seas are data only and fall like chalk. Boulders make waves hit the rock behind them harder. Clay is close to the step budget here, 3.98 of 4 ms |
| 2.4 | 448 unit, 30 e2e passed | 2d8a165 | Took one fix round: a bad save could have replaced both copies. About 8 ms to save every 10 s here, not measured on a phone. Safari, Firefox and long-press paste not tried. The Save button shows from the start. A code brings back progress, not the exact coast |
| 2.5 | 475 unit, 37 e2e passed | 62383c5 | Alone for 2 minutes earns 11% to 26% of the on-beat rate on 8 coasts, 16% on the one every new game uses. Four hours away can pay about 25,000 sand early on, for 4.8 to balance. A clock set back more than a day and then forward can pay up to 4 h again. Not tried on a real phone, in Safari or in Firefox |
| 2.6 | Played by the owner. 499 unit, 39
499
37 e2e passed | a48a9b2 | Corner stays the default. Facing raised to 47 degrees and the edge scroll made even between the views, as asked. A small stutter on saving was seen, hardly noticeable. The owner can tell by looking where the coast is uneven, and wants to level it. They also saw that it partly evens out by itself, because waves reach the sides, weaker than near the moon |
| 3.1 | 526 unit, 37 e2e passed | c65bf9f | All 41 rows of section 7 are data, and the build checks them. No upgrade but Resonance has an effect yet. Prices are not rounded, so a phase upgrade can cost 1.6. One older save test got a new set-up, because the state now holds what was bought |
| 3.2 | 544 unit, 52 e2e passed | ec0a201 | Ten rows can open, each at about half its first price, which is a guess for 3.5 and 4.8. Rows other than Resonance do nothing until 3.3. The font’s 2 and 5 are easily read as other signs in small prices, for the owner to judge in 3.7. If prices are lowered later, a row that was open but never bought can close again |
| 3.3 | 568 unit, 52 e2e passed | bbdcad4 | Pull and rock wear have safe limits; moon.grip and cliff.weight earn little so far |
| 3.4 | 586 unit, 52 e2e passed | d32338d | No sand ever lies dry by itself, so crabs also loosen the cliff top into real sand; the owner should confirm. Gold comes in far faster than crabs cost. Saves are now version 3 |
| 3.5 | 592 unit, 52 e2e passed | 9e44b10 | the owner accepted: the hour is estimated, milestones judged on the middle of 8 exact games; hamlet not in the game yet |
| 3.6 | 615 unit, 53 e2e passed | d322b2f | Six hints. Saves are now version 4. Games saved before this do not know about rhythm, crabs or travel, so those lines can show until done once more |
| 3.8 | 637 unit, 53 e2e passed | 9577673 | Bot: all medians within 25% of spec 7.1. Nudge reach 9 columns after one review round |
| 3.9 | Played by the owner | 9169678 | Crabs are useful now. Upgrades were bought as they came rather than aimed for, with no long waits; look again in 4.8. Module 3 done |
| 4.1 | 683 unit, 58 e2e passed | e037b05 | Two with a gap raise the crest 22 to 58%; the grid needs a modelled push for it. Saves are now version 6. Step 2.91 ms average, 5.40 ms p99 with crabs and boulders. Smooth stone enters the shop in 4.2 |
| 4.2 | 730 unit, 62 e2e passed | 778ebd2 | Waves break 4 to 24 rows earlier over a grown reef. Bot's first pearl at 58 to 72 min in 3 of 4 games. Saves are now version 7. Step 3.34 ms average, 5.24 ms p99. Bot not rerun: nothing changes for it in the first 30 min |
| 4.3 | 768 unit, 65 e2e passed | c4ace33 | The human kept the 60% and widened the income target to 12% to 80%. Saves are now version 8. Step 2.99 ms average, 3.78 ms p99. Bot: all judged medians within 25%, but it had not bought Tide memory by 55 min, for 4.8 to look at |
| 4.4 | 812 unit, 67 e2e passed | 6793077 | 260 buildings add about 0.1 ms, and 0.24 ms when all keep falling. Step 3.05 ms average, 4.03 ms p99. Wood follows the sand rule, or none reaches the deep. Saves are now version 9. No game has buildings until 4.5, so the bot was not rerun |

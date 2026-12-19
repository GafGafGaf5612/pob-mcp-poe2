
## 9. Mana flask charge fix (2026-11-26)

### Root cause

- Bleeding Concoction consumes **5 mana flask charges per throw** as its own skill stat: `flask_throw_base_charges_used = 5` (`Data/Skills/other.lua:2563`, PoB2 0.5.5h; stat text in `Data/StatDescriptions/skill_stat_descriptions.lua:21705-21718`: "Consumes {0} Charges from your Mana Flask"; the same line is on the poe2db skill page).
- The flask's "32% reduced Charges per use" is `FlaskChargesUsed` (the **drink** cost, "Consumes 10 of 75 Charges on use"), not the throw cost. The game data keeps them separate: `ModParser.lua:946-950` maps "charges per use" to `FlaskChargesUsed`, while the skill uses `flask_throw_base_charges_used`. The equipped Chemist flask therefore did not reduce the throw cost. This is not verified in game; 6 poe.ninja Bleeding Concoction builds (3 Standard + 3 Forbidden Rites) use Ample (3), Sylvan (2) or Surgeon (1) on the mana flask, and none use Chemist.
- Attack rate: 90 DPS build **2.244 throws/s**, 76/tank **2.15985/s**. Drain 11.22 charges/s (90) and 10.8/s (76). 75 charges lasted **6.7 s** (90) and **6.9 s** (76) of continuous combat. Passive regen was only 0.3/s: Alchemist's Boon level 10 = 12/min = 0.2/s + Arcane Alchemy 0.1/s (2.7% of drain).
- On maps charges come back only from kills (a normal monster has a small chance to give one charge; poe2db Flask). The map 6L used Concentrated Area: **1.2 m** radius, 1 projectile, few kills per throw, little refund.
- The original `banki2.xml` had only the **Surgeon** (item 1, the user's own flask). Ample (item 15) and Chemist (item 25) were added in the previous pass; the Chemist was equipped - that was the previous pass's mistake: `FlaskChargesUsed` does not reduce the throw cost.
  - item 1: `Substantial Ultimate Mana Flask of the Surgeon`, **34% Chance to gain a Charge when you kill an enemy**. PoB2 does not parse this mod (it does not model flask charge generation), but the item is legal (magic, 0 implicits). The mod exists in `Data/ModFlask.lua` (`FlaskChanceRechargeOnKill3`, 31-35%), trade stat `explicit.stat_828533480`. This is the user's original flask and the right one for maps.
  - item 15: `Chemist's Ultimate Mana Flask of the Ample`, 68% increased Charges -> **126 max** (75 x 1.68); `parse_item` unparsed []. It was not in the original file: if the user does not have it in game, buy an Ample for 5-12 ex (0.02-0.05 div), 68% roll ~1 annul (0.38 div).
  - item 25: Chemist, added in the previous pass; it was equipped and does not reduce the throw cost.
- The previous pass assumed 5 x (1 - 0.32 - 0.25) = 2.15 charges per throw (JOURNAL: "5 -> 2.15"; multiplicative would be 2.55); that did not hold: `FlaskChargesUsed` is the drink stat, not the throw stat. This explains "runs out fast".
- The `Fate Shackle` belt already gives 34% increased Flask Charges gained and the ascendancy gives +20% - a total of +54% to kill-based charges; what was missing was the on-kill chance (Surgeon) and the map area.

### Delivered files

- `banki2-dps-90-final6.xml` - boss: item 15 (Ample, 126 charges; buy an Ample for 5-12 ex if it is not in game), **74,744 DPS** / 8,197 EHP, ~11.2 s of continuous fire.
- `banki2-dps-90-map6.xml` - map: item 1 (Surgeon, 34%), 6L `Brutality III + Heft + Deliberation + Magnified Area II + Mana Bounty`, **48,288 DPS**, radius **2.1 m** vs 1.2 m for the boss setup (area ~2.7-3.1x), +100% mana flask charges from killing blows; Killing Palm group added (10% cull, power charges, usable at 0 charges).
- `banki2-bleed-76-final5.xml` - level 76 boss: item 15 (Ample, 126), **43,892** / 7,651, ~11.7 s at 2.16/s.
- `banki2-bleed-76-map5.xml` - level 76 map: item 1 (Surgeon), 6L with Magnified Area II + Close Combat II, **33,590**, radius 2.1 m. If still dry: Close Combat II -> Mana Bounty (**28,198**).
- `banki2-bleed-90-tank-final3.xml` - tank: item 15 (Ample, 126), **43,892** / 13,295.

### Map 6L measurements (PoB2; `map-probe.log`, `map-probe2.log`, `map76-probe.log`)

| Setup | 90 DPS | Radius | 76/tank |
|---|---:|---:|---:|
| Boss: B3+Heft+Delib+ConcArea+Close2 | 74,744 | 1.2 m | 43,892 |
| M1: B3+Heft+Delib+Magnified2+Close2 | 57,378 (-23.2%) | 2.1 m | 33,590 |
| M4: M1 with Close2 -> Mana Bounty | 48,288 (-35.4%) | 2.1 m | 28,198 |
| M9: ConcArea + Mana Bounty | 63,167 (-15.5%) | 1.2 m | 37,022 |

Multishot II was measured but not used: M2 (Delib+Multishot2+Magnified2) = 30,292, M3 (Delib+Multishot2+Close2) = 35,855; PoB counts all 3 projectiles on one target, so the real single-target number is even lower.

### poe.ninja control (snapshot 2026-11-26)

Standard has only 3 characters with Bleeding Concoction (all of them):
- LaMariposa (91) - https://poe.ninja/poe2/builds/standard/character/Dewhole-2742/LaMariposa - mana flask of the Ample (66% -> 124), 1.2 throws/s.
- MsThing (90) - https://poe.ninja/poe2/builds/standard/character/NalevQT-7712/MsThing - mana flask of the Sylvan (0.25/s), life flask of the Surgeon (33%), 1.7/s, Alchemist's Boon 18.
- EARangerPoison (80) - https://poe.ninja/poe2/builds/standard/character/Gaardean-6831/EARangerPoison - mana flask of the Sylvan (0.25/s), 1.9/s, Alchemist's Boon 14.

Because Standard has fewer than 4, 3 characters from the current league (Forbidden Rites) were added for mechanical comparison:
- CONCOCHUD (97, 778k) - https://poe.ninja/poe2/builds/forbiddenrites/character/christophermoltisanti-0302/CONCOCHUD - mana flask of the Ample (70% -> 127), 3.3/s, Multishot II.
- CONCOTARD (91) - https://poe.ninja/poe2/builds/forbiddenrites/character/Raikuri-4128/CONCOTARD - mana flask of the Ample (70% -> 127), 3.0/s.
- Karas_petrovich (90) - https://poe.ninja/poe2/builds/forbiddenrites/character/KarasPetrovich-5886/Karas_petrovich - mana flask of the Surgeon (33%), 2.0/s.

Taken: the mana flask suffix pattern (Ample/Sylvan/Surgeon; none use Chemist), Alchemist's Boon in all, Magnified Area II/Multishot II for clear. Rejected: their trees and gear (6-21k DPS in Standard), Concoct II (life flask drain), Multishot II for the boss 6L (30,292 DPS), their keystones (Hollow Palm etc.).

### Prices (Standard, 2026-11-26)

poe.ninja rates: 1 div = 223.4 exalted = 2.12 chaos (1 chaos = 105.4 exalted). The Surgeon is already owned - 0; Ample - 5-12 ex (0.02-0.05 div), 68% roll ~1 annul (0.38 div).

- Magnified Area II: uncut support gem L3 - 4th lot 3 chaos = **1.42 div** (median 1.42; 107 lots).
- Mana Bounty: uncut support gem L1 - 4th lot 1 chaos = **0.47 div** (median 0.47; 82 lots).
- Killing Palm: uncut skill gem L15 - 4th lot 1 exalted = **0.004 div** (123 lots); L20 costs 10-15 div and is not needed (the cull is a fixed 10% at every level).
- Total fix: **~2.0-2.3 div** (Ample + two map supports + Killing Palm); the Surgeon is already owned.

### Caveats

- PoB2 does not model charge-on-kill: the Surgeon mod shows as `unparsed` (it is an existing build item, not a new one). The base chance per normal monster is not public; the report gives multipliers, not absolute kill income.
- The exact in-game interaction of `FlaskChargesUsed` with the throw cost is not verified; the data uses separate stats. Ample is better in both models: 126/5 = 25.2 throws vs 75/3.4 = 22.1 (+14%), and +68% if `FlaskChargesUsed` does not apply.
- Mana Bounty is legal for Bleeding Concoction: poe2db lists the skill as supported, PoB2 `CalcTools.lua:61-81` (OR semantics of `requireSkillTypes`), and `get_build_issues` reports no unsupported support. PoB2 does not calculate the +100% effect.
- Killing Palm damage is 0 in PoB2 (no unarmed base without Hollow Palm); the value is the fixed 10% cull and power charges.

### League

The user plays **Standard**, not Forbidden Rites. The purchases above are priced in Standard. The old core gear list (5.18 div) was priced in Forbidden Rites; it needs re-pricing for Standard if bought from scratch (the user already owns the build).

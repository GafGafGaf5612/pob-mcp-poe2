# PoE2 0.5.5h: Bleeding Concoction Pathfinder, DPS pass (76 → 90)

Date: 2026-11-26. League: **Forbidden Rites**. Game data: **0.5.5h** (PoB2 Community 0.23.1; `tools/poe2/pinnacle.mjs check` = PASS, client index `47c172b3aa04...`).
Task folder: `builds/2026-11-25_poe2-banki/`. The user's `banki2.xml` was not modified.

Final files (PoB path `_agents/2026-11-25_poe2-banki/`):

- `banki2-dps-90-final5.xml` - level 90 DPS build, 113 common points + 8 ascendancy, main skill level 20, 74,744 DPS / 8,197 EHP.
- `banki2-bleed-76-final4.xml` - level 76 build, 99 common points + 8 ascendancy, main skill level 17, 43,892 DPS / 7,651 EHP.
- `banki2-bleed-90-tank-final2.xml` - level 90 tank, same 90 tree as the old tank (14 defensive nodes), 43,892 DPS / 13,295 EHP.

## 1. Result

The previous pass ended at 44,070 DPS at level 90. This pass raises it to **74,744** (+69.6%) with a small EHP change. The 76 build and the tank build also gain.

| Build | DPS before | DPS after | Δ DPS | EHP before | EHP after | Δ EHP |
|---|---:|---:|---:|---:|---:|---:|
| 76 | 32,338 | **43,892** | **+35.7%** | 6,384 | **7,651** | **+19.9%** |
| 90 DPS | 44,070 | **74,744** | **+69.6%** | 8,863 | **8,197** | **−7.5%** |
| 90 tank | 36,003 | **43,892** | **+21.9%** | 11,736 | **13,295** | **+13.3%** |

Conditional lines for the 90 DPS build (not the headline):

| Mode | DPS | Condition |
|---|---:|---|
| Main (boss) | **74,744** | no stationary/banner conditions; Close Combat II + Concentrated Area |
| Turret (Dauntless) | **92,113** | stand still 1.5 s, then 3.75 s ramp to +45% |
| War Banner planted | **93,768** | Glory required; banner has a duration |
| Map (no Concentrated Area) | **64,299** | full 1.8 m radius; Rapid Attacks II instead of Concentrated Area |

The 90 DPS split is `49,399` hit + `25,345` bleed = 74,744; bleed is 33.9% of the sheet (it was 20.2%). The config is Pinnacle, enemy level 82, no Culling/rage/flasks. `conditionChampionIntimidate` and `inDemonForm` were toggled: neither changes the number (`config-honesty.log`).

## 2. What changed

### 2.1. Supports

Old: Brutality III + Heft + Deliberation + Rapid Attacks II + Close Combat I.
New: **Brutality III + Heft + Deliberation + Concentrated Area + Close Combat II**.

Measured on the final 90 build (`clear-sets.log`, `final5-options.log`):

| Set | DPS | Δ vs final |
|---|---:|---:|
| B3 + Heft + Delib + Concentrated Area + Close Combat II (final) | **74,744** | - |
| B3 + Heft + Delib + Rapid Attacks II + Concentrated Area | 70,789 | -5.3% |
| B3 + Heft + Delib + Rapid Attacks II + Close Combat II (full radius) | 64,299 | -14.0% |
| B3 + Heft + Delib + Rapid Attacks II + Close Combat I (old) | 60,593 | -18.9% |

Why (PoB2 sources):

- **Brutality III**: 30% more physical, no elemental/chaos (`Data/Skills/sup_str.lua`, `SupportBrutalityPlayerThree`).
- **Heft**: 30% more maximum physical damage (`sup_str.lua`, `SupportHeftPlayer`).
- **Deliberation**: 20% more damage, -30% movement speed while performing the action (`sup_dex.lua`, `SupportDeliberationPlayer`).
- **Concentrated Area**: 30% more area damage, -50% area (`sup_int.lua`, `SupportConcentratedAreaPlayer`). The explosion radius goes from 1.8 m to about 1.27 m; this is the clear-speed cost.
- **Close Combat II**: 30% more damage at <=10 units, falling linearly to 0 at 35 units (`sup_dex.lua`, `SupportCloseCombatPlayerTwo`). For a boss, the throw lands at close range.

The full candidate sweep is `support-sweep2.log` (Bleed I-IV, Deep Cuts, Concoct, Execute, Culling, Longshot, Hit and Run, Volatility, Rage, Stoicism, Dauntless, Momentum, etc.). Combinations are in `combo2.log` and `dps90-support.log`.

### 2.2. Tree: 14 damage nodes instead of 14 defensive nodes

The old 90 tree was the 76 tree plus 14 armour/evasion nodes. The new 90 tree is the 76 tree plus **14 damage/bleed nodes** and the jewel socket. There is **no respec at 76**: every added node is allocated only at 90.

Grower: `node builds/2026-11-25_poe2-banki/grow-tree.mjs --from banki2-bleed-76.xml --out banki2-dps-90.xml --max-points 113 --ehp-weight 0` (`grow-dps-90.log`). The picked nodes:

- Bleeding Damage (37361, 40043) + Bloodletting (54990);
- Wasting cluster (51213, 1773, 40918, 36298, 61976);
- Damage (2200, 35689);
- Fast Acting Toxins cluster (8510, 13030, 55);
- Attack Speed and Accuracy (11153);
- jewel path 56978 + 54127 (2 points); the two weakest grower nodes (2200, 11153) were removed for the socket, then 11153 was restored as the spare point.

The tree alone, measured at the 76 state: **32,338 → 40,040 (+23.8%)** at the same 6,384 EHP (`grow-dps-90.log`). At 90 it scales with level, gem level and the jewel.

### 2.3. Jewel socket 54127

Socket 54127 is 2 points from the tree (56978 → 54127). A synthetic 4-mod jewel (15% attack damage, 15% global physical, 4% attack speed, 20 life) gave **+7.3%** on the old tree (`socket-tests.log`), but no such lot exists on the market.

Real lot: **Rapture Pause, Emerald** - 13% increased Attack Damage, 4% increased Attack Speed, 13% increased Damage with Bows (dead), 3% Attack Speed with Quarterstaves (dead). 1 chaos (`dps-gear-bands4.json`). On the final build it gives 74,744 versus 72,205 with the synthetic jewel (the synthetic is 2.8% better but not purchasable).

Search band: "jewel, increased Attack Damage >=10, price <=1 div" - **13 lots**, 4th lot 1 ex; the best measured DPS lot is Rapture Pause at 1 chaos. Logs: `jewel-search.log`, `real-jewel.log`.

### 2.4. Amulet: +3 projectile levels

Old **Empyrean Heart** (+2 projectile, +19 all attributes, 16% all res, 38 life, 49% ES).
New **Agony Idol, Bloodstone Amulet** - +3 to Level of all Projectile Skills, +140 life, +16 all Attributes, +15% fire res, +59 ES, +34 life implicit. **1 chaos**.

Measurement (`amulet-probe.log`): **65,269 → 72,205 (+10.6%)**, life 2,158 → 2,294, EHP 6,998 → 7,431. Attributes: Str 71 → 68, Dex 101 → 98, Int 74 → 71; **Str 68 < 70** (War Banner requirement), so a Strength rune was added to the helmet (below).

Band: "amulet, +3 projectile, life >=50, price <=5 div" - **4 lots**, all 1 chaos; 4th lot 1 chaos. The chosen lot is the best on attributes/life (Agony Idol). Log: `dps-gear-search2.log`.

### 2.5. Runes and Artificer's Orbs

A rare armour piece can take one augment socket with **Artificer's Orb** (0.208 chaos in `rates_poe2.json`) and one rune. In PoB2 the item text needs `Sockets: S`, `Rune: <name>` and a `{rune}...` line; verified on the helmet (`rune-test2.log`): +75 life applied and `parse_item` returned `unparsed: []`.

Applied:

- helmet: **Perfect Robust Rune** (+15 Str) - fixes the amulet's Strength deficit;
- body/gloves/boots: **Perfect Body Rune** (+75 life each).

Result: life 2,294 → 2,541 (+247), EHP 7,431 → 8,197 (+10.3%). Rune prices from the poe.ninja exchange (`Runes`, 2026-11-24 snapshot): Perfect Body 7 chaos, Perfect Robust 7.58 chaos; volume is low, so these are indicative. Cheap replacement: Greater Body Rune (+60 life, 0.031 chaos) and Greater Robust Rune (+12 Str, 0.067 chaos) - about 45 life less for ~1.4 div saved.

### 2.6. What was tested and rejected

- **Concoct II** (+9.3% on the old tree): consumes 30% of maximum Life Flask charges per use (`sup_str.lua`, `SupportConcoctPlayerTwo`). At 2.24 throws/s and 75 charges the flask empties in ~1.5 s; the life flask is the only life recovery besides leech. Not viable for bosses.
- **Momentum**: +40% more damage if 2 m are travelled during the skill use (`sup_dex.lua`, `SupportMomentumPlayer`; config `momentumDamage`). The skill itself has `movement_speed_+%_final_while_performing_action = -70` (`Data/Skills/other.lua:2560`); one use lasts ~0.45 s at 2.24/s, so the character covers ~0.5-0.7 m, not 2 m. PoB gives +26.2% with the config, but the condition is not achievable. Not used; marked unverified in game.
- **Dauntless**: +23.2% (92,113) at `conditionStationary=4`; 3% more per 250 ms stationary, cap 45%, cannot be used until stationary for 1.5 s (`sup_str.lua`, `SupportDauntlessPlayer`). A separate turret mode, not the headline.
- **Hit and Run**: +40% more speed, but requires 100 units of movement between uses (`sup_dex.lua`, `SupportHitAndRunPlayer`); not realistic for a boss.
- **Vulnerability** via Blasphemy: only **+2.4%** (44,070 → 45,126), requires Int 100 and 60 spirit; `SpiritUnreserved` goes to -50. Not used (`curse-probe.log`).
- **Crit**: base 5%, the build has 8% chance and 2.55 multiplier; Supercritical -6.8%, Inexorable Critical I -3.3%, Pinpoint -9.4%. Not used.
- **Deep Cuts / Bleed support**: -23.7% / -25.8% (the build is hit-based; bleed is 34%). Not used.
- **Second jewel socket 46882**: 3 points for ~+4.2% (a second Rapture Pause) versus ~+4.3% from three damage nodes - a wash; skipped.
- **Gloves/rings**: "gloves, adds phys >=12, attack speed >=12, life >=70, res >=40" - **0 lots**; "ring, adds phys >=15, life >=60, res >=50" - 2 lots, but no Int, and replacing Fate Nail (-33 Int) breaks the Int 67 requirement. The current Morbid Touch (3 div) and Fate Nail are kept. Logs: `dps-gear-search*.log`, `gloves-search.log`.
- **Banner**: War Banner planted gives +25.5% (93,768), but requires Glory and has a duration; a separate line, not the headline.
- **Amulet anoint**: in PoE2 0.5 the Liquid Emotions (`Data/LiquidEmotions.lua`) craft jewels, not amulet anoints; there is no amulet anoint to take.

## 3. Before/after table

| Metric | 76 before | 76 after | 90 before | 90 after | Tank before | Tank after |
|---|---:|---:|---:|---:|---:|---:|
| CombinedDPS | 32,338 | **43,892** | 44,070 | **74,744** | 36,003 | **43,892** |
| Hit DPS | 25,717 | 34,326 | 35,150 | 49,399 | 28,666 | 34,326 |
| Bleed DPS | 6,621 | 9,566 | 8,920 | 25,345 | 7,337 | 9,566 |
| TotalEHP | 6,384 | **7,651** | 8,863 | **8,197** | 11,736 | **13,295** |
| Life | 1,960 | 2,365 | 2,137 | 2,541 | 2,391 | 2,718 |
| Armour | 175 | 175 | 486 | 175 | 2,036 | 2,036 |
| Evasion | 4,178 | 4,178 | 7,091 | 4,178 | 7,793 | 7,793 |
| Phys max hit | 2,177 | 2,590 | 2,384 | 2,766 | 2,720 | 3,048 |
| Elemental max hit | 7,917 | 9,393 | 8,687 | 10,022 | 9,413 | 10,582 |
| Chaos max hit | 2,215 | 2,655 | 2,405 | 2,844 | 2,646 | 2,998 |
| Fire/Cold/Light/Chaos | 75/75/75/7 | 75/75/75/7 | 75/75/75/7 | 75/75/75/7 | 75/75/75/7 | 75/75/75/7 |
| Str/Dex/Int | 71/101/74 | **83/98/71** | 71/101/74 | **83/98/71** | 76/106/79 | **76/106/79** |
| Points / ascendancy | 99 / 8 | 99 / 8 | 113 / 8 | **113 / 8** | 113 / 8 | 113 / 8 |

Sources: `verify-final3.log`, `final-dps90.log`, `tank-variants.log`, `final4.log`, `spare-point.log`, `points_check`.

The 90 DPS build lost evasion (7,091 → 4,178), so EHP is lower than before, but life is +404 and the max hit is +382. It is not a tank; the tank variant keeps the defensive 90 tree and has 13,295 EHP.

## 4. Flask and boss

- Ultimate Mana Flask: 75 charges; 5 base per throw; `of the Chemist` -32%, Fate Shackle -25%.
- Old model: 2.15 charges/throw. At 2.244 throws/s that is 4.83 charges/s → **15.5 s** window; even at a conservative 2.55/throw it is 13.1 s.
- Alchemist's Boon 10: +0.2 charges/s.
- The Bodach: 452,306 HP; the 15 s threshold is 30,154 DPS (`tools/poe2/pinnacle.mjs`).

| Build | DPS | The Bodach kill | 15 s threshold |
|---|---:|---:|---:|
| 76 | 43,892 | **10.31 s** | 1.46× |
| 90 DPS | 74,744 | **6.05 s** | 2.48× |
| 90 DPS turret | 92,113 | **4.91 s** | 3.05× |
| 90 DPS + banner | 93,768 | **4.82 s** | 3.11× |
| 90 tank | 43,892 | **10.31 s** | 1.46× |

Old values: 76 - 13.99 s, 90 - 10.26 s, tank - 12.56 s. The flask window (13-15 s) is longer than the kill time in every mode; the 76 build has about 5 s of margin.

Pinnacle output: `pinnacle-dps90-final.log`, `pinnacle-dps90-turret-final.log`; `pinnacle check` PASS (22 encounters, client index `47c172b3aa04...`, decoded 2026-11-23).

## 5. Budget and purchases

Rate: 1 divine = 475.69 exalted = 15.17 chaos (`rates_poe2.json`, 2026-11-24 snapshot). All prices are real trade2 lots except runes (poe.ninja exchange, low volume).

The existing core gear (8 slots) is **5.18 div** (DPS) / **5.19 div** (tank). It is unchanged except for the amulet and the runes.

New purchases for the 90 DPS build:

| Item | Price | Band / source |
|---|---:|---|
| Agony Idol, Bloodstone Amulet (+3 projectile, 140 life, +16 all, 15% fire) | **1 chaos** | 4 lots, 4th 1 chaos; `dps-gear-bands2.json` |
| Rapture Pause, Emerald (13% AD, 4% AS) | **1 chaos** | 13 lots (AD >=10, <=1 div), 4th 1 ex; `dps-gear-bands4.json` |
| Perfect Robust Rune | 7.58 chaos | poe.ninja `Runes`, low volume |
| Perfect Body Rune ×3 | 21 chaos | poe.ninja `Runes`, low volume |
| Artificer's Orb ×4 | 0.83 chaos | `rates_poe2.json` |
| Close Combat II + Concentrated Area | not fetched | uncut support gems, cheap |

New total: **~31.4 chaos = 2.07 div**. With the core gear: **~7.25 div**, inside the 10-30 div budget.

Cheap rune replacement: Greater Body Rune (+60 life, 0.031 chaos) ×3 and Greater Robust Rune (+12 Str, 0.067 chaos) - ~1.4 div saved, ~45 life lost (EHP ~8.0k instead of 8.2k). The XML keeps the Perfect runes as the maximum.

## 6. Checks

- `node tools/poe2/points_check.mjs`: 76 - 99 points, 8 ascendancy, min level 76; 90 - 113/8, min level 90; tank - 113/8, min level 90. No errors.
- `node tools/items/item_check.mjs`: **all items OK** for the three finals (the unequipped Widowhail and quiver were removed from the XMLs; they had 5 implicits and were not worn).
- `parse_item` on the new items (amulet, jewel, runes): `unparsed: []`.
- `get_build_issues`: only empty weapon slots (unarmed), empty Arm/Leg (league mechanic), and overcap fire 2 / cold 35 / light 48. No attribute or reservation errors.
- `pinnacle.mjs check` - PASS; `pinnacle.mjs report "The Bodach" --dps 74744 --preset pinnacle --max-hit 2766` - 15 s threshold passed with 2.48× margin.
- Attributes: Str 83 >= 70, Dex 98 >= 87, Int 71 >= 67 (all three finals; tank 76/106/79).
- `sockets_check`/`validate_build` are PoE1-shaped for PoE2: skills are not socketed into gear; `get_build_issues` covers empty slots. `validate_build` only emits a generic "Life is very low" (PoE1 threshold 4,000), which does not apply to PoE2.

## 7. Caveats

1. **Concentrated Area** is -50% area: radius 1.8 → ~1.27 m. Worse for maps, fine for bosses. The map variant without it is 64,299 DPS (-14.0%) at full radius (`clear-sets.log`).
2. **Close Combat II** is distance-dependent (10-35 units). 74,744 is the close-range number; it falls off at range.
3. **Dauntless/banner** are separate lines, not the headline: 1.5 s stationary / Glory and duration.
4. **Momentum** was measured with the config, but the 2 m condition is not achievable at -70% movement speed during the action; not used and not verified in game.
5. **Runes**: poe.ninja exchange price, low volume; Perfect Body 7 chaos is an indication, not a lot. Greater versions are much cheaper.
6. **Support gem prices**: uncut support gems were not fetched; not included in the budget (level 1 supports are cheap).
7. **EHP 90 DPS is lower than before** (8,197 vs 8,863) because the 14 armour/evasion nodes were removed; life (+404) and runes compensate. The tank variant has 13,295 EHP.
8. **Chaos resist 7%** as before. Fire overcap 2.
9. **PoB2 vs game**: the skill is ascendancy-granted and is level 20 at character 90 (poe2db: level 20 requires 90); PoB2 models it as a 20/0 copy with supports. In game the supports go on the granted skill; the set is the same.
10. **The Bodach**: base hit model 1,037; boss skill damage is not in the client tables. Max hit 2,766 phys / 10,022 elemental / 2,844 chaos.

## 8. Files

- `banki2-dps-90-final5.xml` - main 90 DPS: 74,744 / 8,197, 113 points, Close Combat II + Concentrated Area, +3 amulet, Rapture Pause jewel, runes.
- `banki2-bleed-76-final4.xml` - 76: 43,892 / 7,651, 99 points, same supports/amulet/runes.
- `banki2-bleed-90-tank-final2.xml` - 90 tank: 43,892 / 13,295, 113 points, defensive 90 tree, Dire Crown / Agony Beads.
- Old files (`banki2-bleed-76.xml`, `banki2-bleed-90.xml`, `banki2-bleed-90-tank.xml`) are kept for comparison.
- Logs: `grow-dps-90.log`, `support-sweep2.log`, `combo2.log`, `dps90-support.log`, `final5-options.log`, `clear-sets.log`, `jewel-probe.log`, `socket-tests.log`, `real-jewel.log`, `amulet-probe.log`, `rune-test2.log`, `final-dps90.log`, `tank-variants.log`, `verify-final3.log`, `config-honesty.log`, `pinnacle-dps90-final.log`, `dps-gear-search*.log`, `jewel-search.log`.
- Band JSON: `dps-gear-bands2.json`, `dps-gear-bands3.json`, `dps-gear-bands4.json`, `fix-lots.json`, `rates_poe2.json`.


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

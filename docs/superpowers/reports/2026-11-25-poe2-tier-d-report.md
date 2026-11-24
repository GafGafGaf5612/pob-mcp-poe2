# PoE2 Tier B/D parity — Plan 5 progress report

Date: 2026-11-25
Branch: `poe2-port-foundation`
Gate: `npm run test:poe2` → `{"ok":94,"notSupported":10,"skipped":9}`, 0 errors
Log: `builds/2026-11-23_poe2-port/logs/plan5-leveling.log`

## Scope

This slice converts three tools from `notSupported` to data-backed PoE2 answers:

1. `classify_item_affixes` — Tier B.
2. `check_boss_readiness` — Tier D.
3. `plan_leveling` — Tier D.

It also updates `README.md` and `.mcp.json` for the PoE2 setup (Plan 5, Task 6).

## 1. `classify_item_affixes`

**Finding:** PoB2 0.23.1 ships no `Data/ModMaster.lua` because PoE2 has no crafting
bench. The shared matcher only needed the explicit tables; `loadMasterMods()` now
returns an empty list when `POB_GAME=poe2` instead of throwing on the missing file.

**Verification** (`tests/poe2/affix-classify.mjs`):
`+160 to maximum Life` → `Prefix "Fecund" (IncreasedLife)`, minimum item level 65,
`Prefixes: 1/3 (2 open)`. Source: PoB2 `Data/ModItem.lua`.

## 2. `check_boss_readiness`

**Data:** client 0.5.5h `WorldAreas` × `MonsterVarieties` × `DefaultMonsterStats`.
A boss is a `MonsterVarieties` row referenced by `WorldAreas.Bosses_MonsterVarietiesKeys`.

Formula:

```
hp = DefaultMonsterStats(areaLevel).life × LifeMultiplier / 100
base hit = Damage × DamageMultiplier / 100
```

**Verification** (`tests/poe2/boss-readiness.mjs`):
Jamanra, the Abomination (`MapUberBoss_CopperCitadel`, level 80, `LifeMultiplier=608`)
→ 188,875 HP = 31,065 × 608%. At 100,000 DPS the time to kill is 1.89 s.

Boss skill damage, monster resistances, area/map modifiers and pinnacle scaling are
not in these tables and are labelled **not modelled** in the answer. The base hit is
a normal-monster hit, not a boss slam.

## 3. `plan_leveling`

**Data:**
- PoB2 0.23.1 `Data/QuestRewards.lua` — 29 permanent rewards, 8 chapters
  (`Act 1`–`Act 4`, `Interlude 1`–`Interlude 3`, `Epilog`), 24 weapon-set passive points.
- Client 0.5.5h `WorldAreas` — area levels by name.
- Client 0.5.5h `SkillGems` + `BaseItemTypes` — `MinLevelReq` for the main skill.

**Output:** one table per chapter with area, client level, reward (including choice
options) and quest, plus the main skill's gem item level.

**Finding — stale levels in PoB2:** 17 of 29 areas have a different level in
`QuestRewards.lua` than in the 0.5.5h client (for example Wolvenhold: PoB2 64,
client 56; Keth: PoB2 25, client 21; The Azak Bog: PoB2 36, client 40). The tool
shows both and does not silently prefer either. Treat PoB2's `AreaLevel` as an
older-patch value, not as the current area level.

**Not invented:** the client has no campaign order column and no class-to-gem table,
so the plan does not generate a route or a starter/support gem recommendation.
Ascendancy trials are not named in `QuestRewards.lua`.

**Verification** (`tests/poe2/leveling.mjs`): 29 rewards, 8 chapters, 24 weapon-set
points, 0 unmatched areas, 17 level disagreements; Clearfell `+10% to Cold Resistance`
(level 2), Wolvenhold `56 (PoB2 records 64)`, Kingsmarch `53 (PoB2 records 62)`.

## 4. PoE2 `tools/pinnacle`

**Data:** the same client tables. Encounters are selected by the client's area-id
conventions (`MapUberBoss_*`, `*LeagueBoss`, `Abyss_Pinnacle`, `BreachDomain_*`,
`Sanctum_4`, `G3_10`), skipping `*_Quest` duplicates.

- `list` — 22 encounters (17 pinnacle + 5 campaign-level rows shown separately).
- `show` — HP, DPS for 60/30/15 s, base-hit model, campaign warning.
- `report --dps --ehp` — Markdown verdict.
- `check` — index hash, decoded tables, 22 encounters, finite HP.

**Verification** (`tests/poe2/pinnacle.mjs`): Arbiter of Ash 147,381 HP
(14,887 × 990%, level 74), Jamanra 188,875 HP, Xesht at level 79,
Zarokh flagged as campaign level 22. `check` PASS.

The tool does **not** claim pinnacle HP for `Sanctum_4` / `G3_10`: WorldAreas
stores the campaign levels (22 and 38), and endgame scaling is not in the table.
`check_boss_readiness` now prints the same warning.

## 5. Lua literal parsing

`parseLuaLiteralFile` is now exported from `modDataStore.ts` and used for
`QuestRewards.lua`. Lua escapes (`\n`, `\t`, decimal codes) are decoded correctly;
previously `\n` became the letter `n`. No `ModItem.lua` line contains a `\n` escape,
so affix parsing is unchanged (affix test still passes).

## Remaining `notSupported` (10)

| Tool | Tier | Reason |
|---|---|---|
| `list_craftable_mods` | B | PoE2 has no crafting bench; runes/essences are not bench crafts |
| `suggest_crafting` | B | no PoE2 crafting/price source wired |
| `generate_shopping_list` | B | per-slot prices are hard-coded PoE1 chaos tiers |
| `gem_upgrade_path` | B | PoE1 advice (20/21, Hillock); PoE2 uncut-gem rules need separate work |
| `create_budget_build` | D | PoE1 chaos/Tabula advice; needs real PoE2 lots and rates |
| cluster jewels ×3 | C | PoE2 has no cluster jewels |
| `suggest_watchers_eye` | C | not in PoB2 data |
| `find_arbitrage` | C | one rate per currency, no spread |

## Next

- `create_budget_build`: needs real trade bands and `rates_poe2.json`; do not rename
  PoE1 chaos budgets.
- `generate_shopping_list`: same trade-band prerequisite.

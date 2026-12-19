# PoE2 weapon / gem-source checks

Two static checks for the Firebolt class of error: a skill that looks like a
gem in PoB2 but is actually granted by a weapon, a quest, an ascendancy or a
unique.

## `weapon_check.mjs` — one saved build

```powershell
node tools/poe2/weapon_check.mjs <build.xml> [--json]
```

For every loadout (`<SkillSet>` matched to `<ItemSet>` by title; a single-set
file is `Default`) and every **active** gem in it, not only the main one:

- `Tier 0` in PoB2 `Data/Gems.lua` → FAIL (not an uncut gem);
- client `SkillGems.CraftingLevel 0` → FAIL (second witness);
- wrong `Weapon 1` type under `weaponRequirements` → FAIL;
- spell with no explicit requirement but a non-caster weapon → FAIL.

Exit code 1 on FAIL. This catches Firebolt hidden as a secondary trigger in a
Living Bomb loadout, which a main-skill-only check misses.

## `gem_source_check.mjs` — the whole data layer

```powershell
node tools/poe2/gem_source_check.mjs [--json]
```

Compares all PoB2 active skills with the client 3.30 `SkillGems` table. The
client `CraftingLevel` is the uncut gem tier; for every real gem it must equal
PoB2 `Tier`. Tier 0 names are listed as "not uncut gems". Exit code 1 on a
mismatch or a PoB2 active missing from the client table.

Current result (2026-12-05): 384 PoB2 actives, 158 Tier 0, 0 mismatches.
`Purity of Fire` is Tier 0 because PoE2DB says it comes from `Shrine Sceptre`,
not because the check is guessing.

## Evidence for Firebolt

- PoE2DB `Firebolt`: **From /3 Ashen Staff · Spriggan Staff · Icicle Staff**.
  The 0.3.0 version history lists it among "inherent skills on Wands and
  Staves": Bone Blast, Chaos Bolt, Decompose, Firebolt, Freezing Shards,
  Lightning Bolt, Power Siphon, Solar Orb.
- Client `SkillGems`: Firebolt `CraftingLevel 0`, `CraftingTypes []`; Spark 1,
  Fireball/Bone Cage/Living Bomb 3, Ember Fusillade/Raise Zombie 5.
- `Attuned Wand` implicit is `Grants Skill: Level (1-20) Mana Drain`, not
  Firebolt.
- PoB2 `Data/Gems.lua` has Firebolt as `Tier 0` with no `weaponRequirements`;
  the old sweep defaulted every spell without a requirement to Attuned Wand.
  That default was the bug, not a legal source.

## Pool rule

The task catalog keeps only **Tier 1–5** with client `CraftingLevel >= 1`.
Tier 0 (inherent weapon / quest / ascendancy / unique) is excluded from the
sweep, ranking, Stage 2 and the final build. Old pre-fix `sweep-*.jsonl` rows
are filtered by `rank.mjs` / `stage2.mjs`; a new sweep reads the cleaned
`catalog.json`.

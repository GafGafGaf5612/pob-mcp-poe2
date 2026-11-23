# Path of Exile 3.30 — данные клиента (Steam)

Дата выгрузки: 2026-11-21.
Клиент: `D:\SteamLibrary\steamapps\common\Path of Exile`, Steam-версия, лига **Covens of Umbra (3.30)**.
Это не GGPK: данные лежат в `Bundles2` (45 бандлов, ~66 ГБ), внутри — Oodle-сжатые `*.bundle.bin`,
а таблицы — в формате `data/*.datc64`.

## Что выгружено

| Файл | Строк | Что внутри |
|---|---:|---|
| `ActiveSkills.json` | 1 953 | активные скиллы: Id, DisplayedName, GrantedEffect, ActiveSkillTypes, IsGem, ... |
| `GrantedEffects.json` | 13 247 | «выданные эффекты»: Id, ActiveSkill, StatSet1, CastTime, IsSupport, ... |
| `GrantedEffectStatSets.json` | 13 180 | наборы статов: ImplicitStats, ConstantStats/Values, BaseEffectiveness |
| `GrantedEffectStatSetsPerLevel.json` | 80 485 | значения статов по уровням: BaseResolvedValues, DamageEffectiveness, крит, ... |
| `GrantedEffectsPerLevel.json` | — | стоимость маны, кулдаун, требования уровня по уровням |
| `SkillGems.json` | 860 | гемы: BaseItemTypesKey, IsSupport, GemColour, GemVariants |
| `BaseItemTypes.json` | 5 670 | названия базовых предметов (в т.ч. имён гемов) |
| `Stats.json` | 23 651 | Id статов (`base_number_of_projectiles`, `number_of_chains`, ...) |
| `Projectiles.json` | 1 438 | скорость снаряда, радиус коллизии, наследование |
| `GemTags.json` | — | теги гемов |
| `ActiveSkillType.json` | 135 | типы активных скиллов (`Spell`, `Projectile`, `Chains`, ...) |

Схема: [poe-tool-dev/dat-schema](https://github.com/poe-tool-dev/dat-schema), файл
`dat-schema/3_30_Covens_of_Umbra.gql` + `_Core.gql` (JSON-релиз `schema.min.json`).

## Как воспроизвести

1. **Индекс и бандлы.** Собрать `ooz` (https://github.com/zao/ooz) MinGW/CMake и взять
   `bun_extract_file`:
   ```
   bun_extract_file list-files "D:\SteamLibrary\steamapps\common\Path of Exile" > paths.txt
   bun_extract_file extract-files "D:\SteamLibrary\steamapps\common\Path of Exile" out \
     data/activeskills.datc64 data/grantedeffects.datc64 \
     data/grantedeffectstatsets.datc64 data/grantedeffectstatsetsperlevel.datc64 \
     data/grantedeffectsperlevel.datc64 data/skillgems.datc64 data/stats.datc64 \
     data/projectiles.datc64
   ```
2. **JSON-экспорт.** Поставить `pathofexile-dat@16.0.1` (внутри `ooz-wasm` и
   `pathofexile-dat-schema`), создать `config.json`:
   ```json
   {
     "steam": "D:\\SteamLibrary\\steamapps\\common\\Path of Exile",
     "translations": ["English"],
     "tables": [
       { "name": "ActiveSkills", "columns": ["Id", "DisplayedName", "GrantedEffect", "ActiveSkillTypes", "IsGem"] },
       { "name": "GrantedEffects", "columns": ["Id", "ActiveSkill", "StatSet1", "CastTime", "IsSupport"] },
       { "name": "GrantedEffectStatSets", "columns": ["Id", "ImplicitStats", "ConstantStats", "ConstantStatsValues", "BaseEffectiveness", "IncrementalEffectiveness"] },
       { "name": "GrantedEffectStatSetsPerLevel", "columns": ["StatSet", "GemLevel", "PlayerLevelReq", "SpellCritChance", "DamageEffectiveness", "BaseResolvedValues", "AdditionalStats", "AdditionalStatsValues", "FloatStats", "FloatStatsValues"] },
       { "name": "GrantedEffectsPerLevel", "columns": ["GrantedEffect", "Level", "CostAmounts", "Cooldown", "StoredUses"] },
       { "name": "SkillGems", "columns": ["BaseItemTypesKey", "IsSupport", "GemColour", "GemVariants"] },
       { "name": "BaseItemTypes", "columns": ["Id", "Name", "ItemClassesKey"] },
       { "name": "Stats", "columns": ["Id"] },
       { "name": "Projectiles", "columns": ["Id", "ProjectileSpeed", "CollisionRadius", "CollisionCandidateRadius"] }
     ]
   }
   ```
   Затем `node node_modules/pathofexile-dat/dist/cli/run.js` — файлы появятся в
   `tables/English/*.json`.
3. **Важно:** `ActiveSkills.GrantedEffect` — строка, и для трансфигурированных гемов она
   указывает на **базовый** эффект. Правильная связка — `GrantedEffects.ActiveSkill` →
   `ActiveSkills._index`, но у одного active skill может быть несколько GE
   (например, `BallLightningAltX`, `BallLightningAltTrapMercenary`, `PietyBallLightning`).
   Берём GE с точным именем варианта (`SparkAltX`, `BallLightningAltX`,
   `LightningConduitAltX`, ...), а не первый попавшийся mercenary/trap-дубль.

## Ограничения

- Это **статические данные**. Вероятность попадания Spark, разброс снарядов и геометрия
  экрана в них не заданы — это по-прежнему допущения модели.
- `DamageEffectiveness` в клиенте хранится как **бонус сверх 100%**: полная эффективность =
  `1 + DamageEffectiveness/10000` (проверено на Fireball, Arc, Spark, Ball Lightning,
  Lightning Conduit, Storm Brand, Galvanic Field: совпало с PoB).
- У PoB 2.68.1 данные сгенерированы из клиента, поэтому большинство чисел совпадает;
  расхождения ищем в **моделях** (формы клира, число целей, частота ударов), а не в базовых
  статах.

# Колонки данных

## `bosses_all.csv` / `bossbar_only.csv`

| Колонка | Значение |
|---|---|
| `row` | номер строки в `MonsterVarieties.datc64` (0-based) |
| `id` | внутренний Id монстра |
| `name` | отображаемое имя |
| `lifeMultiplier` | `LifeMultiplier` из клиента (проценты) |
| `damageMultiplier` | `DamageMultiplier` из клиента (проценты) |
| `attackMs` | `AttackDuration` в мс |
| `bossBar` | настоящий `BossHealthBar=true` |
| `includedBy` | причина попадания в набор: `bossBar`, `life>=1000`, `pinnacle-keyword` |
| `typeId` | `MonsterTypes` строка |
| `resFire/Cold/Lightning/Chaos` | Merciless-сопротивления из `MonsterResistances` |
| `areaId/areaName/areaLevel` | первая (highest-level) зона, где строка указана в `Bosses_MonsterVarietiesKeys` |
| `areaIsMap` | `IsMapArea` |
| `hp` | HP по формуле для primary appearance; пусто, если зоны нет |
| `genericHitMin/Max` | автоатака (не скилл!), нижняя оценка |
| `dps60/30/15` | `hp / 60/30/15` для **одной** полосы; фазы не учтены |
| `oneHit` | `hp` — один удар по одной полосе |
| `dataQuality` | `client+area` или `client-only(area unknown)` |

В JSON дополнительно: `hpByLevelMap` и `hpByLevelNoMap` для уровней 60–90, `appearances` (все зоны), `genericHitByLevel`.

## `pinnacle.csv`

| Колонка | Значение |
|---|---|
| `variant` | `base` или `uber` |
| `areaLevel` | уровень арены: 84 для base, 85 для uber (у Atziri — 70/80) |
| `hpRaw` | raw HP встречи (сумма фаз/полос, минимум — быстрое прохождение фаз) |
| `hpRawMax` | raw HP в худшем случае (все хилы/полные фазы; для Shaper 275% полосы) |
| `damageRequired` | нужный raw-урон: для Uber `hpRaw / 0.3`, для base = `hpRaw` |
| `damageRequiredMax` | то же для `hpRawMax` |
| `dps60/30/15` | `damageRequired / 60/30/15` — это число показывает PoB с пресетом `Guardian/Pinnacle Boss` |
| `dpsPobPinnacle60/30/15` | то же самое (явный alias) |
| `dpsPobUber60/30/15` | сколько нужно в PoB с пресетом `Uber Pinnacle Boss` (70% less уже применён) = `hpRaw / T`, в 3,33 раза меньше; для base пусто |
| `firstPhaseHpRaw` | raw HP первой полосы/сущности |
| `firstPhaseThresholdRaw` | HP, на котором срабатывает первая HP-фаза (например, 50% полосы); это **не** требование к удару |
| `firstPhaseThresholdDamageRequired` | `firstPhaseThresholdRaw` с учётом 70% less (сколько raw-урона надо, чтобы дойти до порога) |
| `firstPhaseDamageRequired` | сколько raw-урона нужно, чтобы **убить** до первой фазы = полная полоса / 0,3 для Uber |
| `oneHitBeforeFirstPhase` | то же, что `firstPhaseDamageRequired` (один удар по полной полосе) |
| `oneHitBeforeFirstPhaseRawPob` | то же в Pinnacle-пресете |
| `oneHitBeforeFirstPhasePobUber` | то же в Uber-пресете (для base пусто) |
| `wholeFightOneHit` | один удар по всей односущностной встрече (худший случай фаз); пусто для multi-bar/multi-entity |
| `wholeFightOneHitRawPob` | то же в Pinnacle-пресете |
| `wholeFightOneHitPobUber` | то же в Uber-пресете (для base пусто) |
| `phaseModel` | `single`, `shaper`, `elder`, `sirus`, `maven`, `venarius`, `uber_elder`, `incarnation`, `atziri` |

## `summary.csv`

DPS + EHP summary. Поля DPS: `hpRaw`, `hpRawMax`, `damageRequired`, `damageRequiredMax`, `dps60/30/15`, `pinnacle60/30/15`, `uber60/30/15`, `firstPhaseDamageRequired`, `oneHitRawPob`, `oneHitPobUber`, `wholeFightRawPob`, `wholeFightPobUber`. Поля EHP: `maxHit` — максимальный **точный** удар (PoB preset или wiki); `maxHitHits` — сколько таких ударов в серии (Maven Memory Game = 3); `maxHitAttack` — атака; `maxHitComposition` — типы; `maxHitFlags` — флаги; `genericLowerBound` — автоатака, если точного числа нет.

## `burst.csv`

| Колонка | Значение |
|---|---|
| `totalHpRaw` | raw HP всей встречи (phase-aware, минимум фаз) |
| `totalDamageRequired` | нужный raw-урон всей встречи: для Uber `totalHpRaw / 0.3` |
| `burst1Pinnacle`, `burst2Pinnacle` | `totalDamageRequired / 1` и `/ 2` — PoB Pinnacle-пресет |
| `burst1PobUber`, `burst2PobUber` | `totalHpRaw / 1` и `/ 2` — PoB Uber-пресет; для base пусто |
| `firstPhaseDamageRequired` | один удар по полной первой полосе (с 70% less для Uber) |
| `firstPhaseBurst1Pinnacle`, `firstPhaseBurst2Pinnacle` | `firstPhaseDamageRequired / 1` и `/ 2` |
| `firstPhasePobUber` | тот же удар в Uber-пресете; для base пусто |
| `verdictCode` | `hp-gated`, `multi-bar`, `time-gated-unknown` или `single-unverified` |
| `verdictText` | расшифровка вердикта |

## `attack_table.csv`

| Колонка | Значение |
|---|---|
| `encounter`, `variant`, `areaLevel` | встреча |
| `attack` | имя пресета/атаки |
| `type` | `hit` или `dot` |
| `composition` | типы урона |
| `rawMin`, `rawMax` | raw урон. Для PoB preset `rawMax` — значение при дефолтном 70% roll, `rawMin` пустой (истинный min/max roll не считался). Для wiki — 3.29 min/max |
| `pen` | penetration |
| `flags` | Cannot be Blocked/Dodged/Suppressed, always ignite, и т. п. |
| `source` | файл/строка или wiki-страница |
| `generic` | `true` — автоатака, не скилл |
| `note` | пояснение |

## `validation.csv`

17 сверок клиентской формулы с poedb: `client`, `poedb`, `delta`, `deltaPct`, `status` (все `exact`).

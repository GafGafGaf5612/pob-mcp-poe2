# `client/` — декомпилированные таблицы клиента 3.30 (крайний случай)

> **Правило:** сначала PoB. Этот раздел — для вопросов, на которые PoB и `tools/data/`
> не отвечают: ailment threshold конкретного монстра, мод-ключи `MonsterVarieties`,
> минимальный action speed босса, `no_movement_speed` / `rain_of_arrows_pin`, точные
> статы скиллов из клиента.
>
> Любой вывод отсюда — доказательство **только при совпадении версии клиента**.
> `node tools/client/client_probe.mjs check` должен пройти (FAIL — нельзя, WARN — писать
> «не проверено» и причину). Смешивать таблицы разных версий нельзя.

## Зачем

PoB считает freeze duration и freeze chance, но **не считает**:

- action speed врага и его минимальный порог (пинакл-боссы);
- `CannotBeSlowedBelowValueBosses` / `MonsterCannotBeSlowed`;
- pin / immobilise (Bear Trap) и его длительность;
- ailment threshold конкретного монстра (у PoB есть только generic-пресеты);
- map-моды `avoid freeze and chill` и random ailment immunity.

Для этого читаем таблицы клиента 3.30:

| Таблица | Что даёт |
|---|---|
| `MonsterVarieties.datc64` | `LifeMultiplier`, `AilmentThreshold`, `BossHealthBar`, `Mods`, `Tags` |
| `MonsterTypes.datc64` | `AltLife1/2`, `IsPlayerMinion`, сопротивления |
| `DefaultMonsterStats.datc64` | базовая жизнь и **базовый ailment threshold** по уровню |
| `MonsterMapBossDifficulty.datc64` | `BossLifePercentIncrease`, `BossAilmentPercentDecrease` |
| `MonsterMapDifficulty.datc64` | `LifePercentIncrease` карт |
| `WorldAreas.datc64` | уровень зоны и `IsMapArea` для конкретного монстра |
| `Mods.datc64` | имена мод-ключей из `MonsterVarieties.Mods` (**только exact build**) |
| `BuffDefinitions.datc64` | статы баффов/дебаффов (`frozen`, `freeze_immunity`, ...) |
| `Stats.datc64` / `Stats.json` | id статов (`is_frozen`, `action_speed_-%_from_freeze`, ...) |

## Запуск

```bash
# проверка версии и якорей
node tools/client/client_probe.mjs check

# босс: порог, нужный удар, freeze cap
node tools/client/client_probe.mjs freeze "The Shaper"
node tools/client/client_probe.mjs freeze "Talin, Faithbreaker" --level 83 --hp 86161158 --hit 1000000
node tools/client/client_probe.mjs freeze "Rek'tar, the Breaker" --level 83 --hit 5000000
# точный вариант строки MonsterVarieties (например, Uber Atziri row 3701)
node tools/client/client_probe.mjs freeze "Atziri, Queen of the Vaal" --row 3701 --level 80

# кто вообще умеет pin / immobilise
node tools/client/client_probe.mjs pin
node tools/client/client_probe.mjs pin --skill "Bear Trap"

# сырые ключи и статы
node tools/client/client_probe.mjs mod 4713
node tools/client/client_probe.mjs stat 12600
node tools/client/client_probe.mjs buff frozen
node tools/client/client_probe.mjs tags boss

# поиск монстра
node tools/client/client_probe.mjs monster "The Shaper" --first
```

Пример вывода `freeze "The Shaper"`:

```
The Shaper  [row 5385]  L84 map boss
  variety: life 2560%  ailment 504%
  base ailment threshold (level 84): 16,265
  boss ailment multiplier: 0.47x  (BossAilmentPercentDecrease -53%)
  threshold: 6,598,042
  cold hit for 0.3s: 329,902   1s: 1,099,674   3s: 3,299,021
  freeze cap: 50% action speed — CannotBeSlowedBelowValueBosses (mod key 4713)
```

Коды выхода: `0` — OK/WARN, `1` — FAIL (или WARN при `--strict`), `2` — ошибка использования/данных.

## Данные и версии

По умолчанию:

```
--client    builds/2026-11-22_pinnacle-boss-db/client
--json-dir  client-data/3_30
```

Это снимок **3.30.0d** из `D:\SteamLibrary\steamapps\common\Path of Exile` (см.
`builds/2026-11-22_pinnacle-boss-db/SOURCES.md`) и JSON-выгрузка 3.30.

Опционально:

```
--mods      <Mods.datc64>           # точная версия клиента
--buffdefs  <BuffDefinitions.datc64> # точная версия клиента
--tags      <Tags.datc64>            # точная версия клиента
```

Локальные распаковки на этой машине:

| Файл | Версия | Можно ли использовать |
|---|---|---|
| `E:\Cargo\target\new-client-3.30\dat\new\Mods.datc64` | 3.30, но **другой build** | Да, только после `check`: якоря 4156/4713/13467 совпадают, поздние (23708/32575/33191) — нет; имена после сдвига не доверять |
| `E:\LocalExile\assets\data\mods.datc64` | 3.29 | Нет для 3.30 |
| `E:\LocalExile\assets\data\buffdefinitions.datc64` | 3.29 | Нет для 3.30; индексы статов не совпадают (`12606` — не `action_speed_-%_from_freeze`) |

`check` печатает PASS/WARN/FAIL по каждому якорю. WARN по `Mods.datc64` означает: имена
поздних ключей не доверять, но встроенные ключи `4156`, `4713`, `13467` всё равно
проверены. WARN по `BuffDefinitions` означает: файл не 3.30 и в расчёт не идёт.
`check --strict` падает и на WARN; в этом окружении это ожидаемо для `Mods`/`BuffDefinitions`
(локальные копии — другой build/3.29). Для freeze/pin достаточно, чтобы якоря
`4156`, `4713`, `13467` были PASS; остальные имена тогда помечаются `?`.

## Формулы

### Freeze duration

```
duration = 0.06 × (cold hit / ailment threshold) × FreezeDurationMod
```

- минимум **0.3 с** → удар не меньше **5%** порога;
- максимум **3 с** → удар не меньше **50%** порога;
- удар меньше 5% порога отбрасывается (кроме Hoarfrost).

PoB: `Modules/CalcOffence.lua:5455` — «For freeze to apply for the minimum of 0.3 seconds,
target must have no more than `baseVal * 20 * FreezeDurationMod` Ailment Threshold»;
`CalcOffence.lua:5453` — состав `FreezeDurationMod`; `EnemyFreezeEffect` в него **не входит**.

### Ailment threshold

Модель PoB (`CalcOffence.lua:5378–5386`):

```
threshold = DefaultMonsterStats.AilmentThreshold[level]
          × MonsterVarieties.AilmentThreshold / 100
          × rarityMult            // 7.98 для unique/boss, 1 для обычного
          × (1 + BossLifePercentIncrease / 100)
          × (1 + BossAilmentPercentDecrease / 100)
```

Если известна одна полоса HP босса (`pinnacle.json`, `firstPhaseHpRaw`), точнее:

```
threshold = HP
          × (varietyAilment / varietyLife)
          × (1 + BossAilmentPercentDecrease / 100)
          × mapFactor

mapFactor = (1 + BossLife/100) / (1 + BossLife/100 + MapLife/100)
```

`mapFactor` — потому что `MonsterMapDifficulty.LifePercentIncrease` в модели PoB
увеличивает жизнь, но не порог. Если в игре он увеличивает и порог, числа на ~5% выше;
`freeze` печатает оба конца диапазона (`model range`).

Для generic-боссов без `pinnacle.json` используется `rarityMult = 7.98` (unique life
multiplier); PoB использует `7.68` — разница ~4%. Для точной цифры передайте `--hp`
(одна полоса HP) или `--row`/`--level` из конкретной зоны.

### Freeze cap (action speed)

| Мод-ключ | Имя | Что делает |
|---:|---|---|
| `4713` | `CannotBeSlowedBelowValueBosses` | action speed не ниже **50%** базы; freeze — только 50% slow |
| `13467` | `MonsterCannotBeSlowed` | action speed не ниже базы; freeze не замедляет |
| `4156` | `MonsterMapBoss` | маркер карт-босса |

Все пинакл-боссы 3.30 (Shaper, Elder, Sirus, Maven, Exarch, Eater, Atziri) имеют `4713`.
Kitava, Rek’tar и ещё 42 монстра имеют `13467`. Если в строке нет ни `4713`, ни `13467`,
полный стоп возможен — при условии, что удар проходит порог.

`4713` = 50% — это текст игрового мода, не значение PoB. `check` подтверждает только
имя ключа в `Mods.datc64`; значение 50% берётся из игровых таблиц/тултипа.

### Результаты 3.30 (клиентские таблицы, 2026-11-23)

| Цель | Уровень | Порог | 0.3 с | 1 с | 3 с | Freeze cap |
|---|---:|---:|---:|---:|---:|---|
| The Shaper | 84 | 6 598 042 | 329 902 | 1 099 674 | 3 299 021 | 50% action speed (`4713`) |
| Sirus | 84 | 6 598 042 | 329 902 | 1 099 674 | 3 299 021 | 50% (`4713`) |
| The Maven | 84 | 6 598 042 | 329 902 | 1 099 674 | 3 299 021 | 50% (`4713`) |
| The Elder | 83 | 5 687 261 | 284 363 | 947 877 | 2 843 631 | 50% (`4713`) |
| The Searing Exarch | 84 | 3 940 497 | 197 025 | 656 750 | 1 970 249 | 50% (`4713`) |
| The Eater of Worlds | 84 | 3 848 858 | 192 443 | 641 476 | 1 924 429 | 50% (`4713`) |
| Atziri (Uber, lvl 80) | 80 | 3 746 860 | 187 343 | 624 477 | 1 873 430 | 50% (`4713`) |
| Atziri (normal, lvl 70) | 70 | 596 578 | 29 829 | 99 430 | 298 289 | 50% (`4713`) |
| Talin, Faithbreaker (3400/2200) | 83 | 24 825 347 | 1 241 267 | 4 137 558 | 12 412 674 | нет; полный стоп возможен |
| Типичный карт-босс 400/400 | 83 | 4 513 699 | 225 685 | 752 283 | 2 256 850 | нет; полный стоп возможен |
| Обычный монстр | 83 | 15 319 | 766 | 2 553 | 7 660 | нет |

Числа — холодный удар **после сопротивлений**, без `FreezeDurationMod` и без
`FreezeAsThoughDealing`; с ними требуемый удар делится на соответствующий множитель.
`Talin` — пример карт-босса, который **не** имеет `4713`/`13467`; `Rek'tar` имеет `13467`
и не замедляется вообще.

## Pin / immobilise

- `no_movement_speed` (7038) — **только движение**. Нет стата, запрещающего attack/cast.
- `rain_of_arrows_pin` (2235) — флаг старого Vaal Rain of Arrows / монстр-вариантов.
- Bear Trap (`GrantedEffectStatSets 2130/2131`) — `no_movement_speed`; кулдаун 4000 мс,
  3 заряда; `base_skill_effect_duration=3000` — это послеdebuff, not the root; длительность
  самого иммобилайза «based on damage» в стат-сете не лежит.
- Текущий Vaal Rain of Arrows (`9810`) пина **не** имеет: `global_maim_on_hit` +
  `maim_effect_+% 150`. Пин остался у `1367/1372/1374/9804` (монстры/легаси).
- PoB не использует `no_movement_speed`/`rain_of_arrows_pin` в модулях: pin не считается
  ни в DPS, ни в защите. Проверять в игре.

## Что инструмент **не** делает

- Не заменяет замер PoB: это таблицы, а не расчёт билда.
- Не меняет билды и не пишет в `builds/`.
- Не считает аптайм pin, геометрию клира и вероятность попадания.
- Не моделирует редкость обычных монстров: `rarityMult` 7.98 применяется только к
  unique/boss; жизнь магических и редких монстров от их модов не пересчитывается.
- Не подтверждает 100% vs 70% base freeze action speed: в 3.30 `Stats.json` есть
  `action_speed_-%_from_freeze` (12600), но значения в выгруженных таблицах нет.
  PoB для игрока использует −70% (`CalcPerform.lua:904–906`); для врагов PoB action speed
  не моделирует. Для пинакл-боссов это неважно: у них пол 50% (`4713`).
- Не гарантирует мод-имена за пределами проверенных якорей: `Mods.datc64` должен быть
  ровно от того же build, иначе `check` даёт WARN и `freeze` показывает `?`.

## Источники

- `client-data/3_30/Stats.json` — `is_frozen` 1843, `action_speed_-%_from_freeze` 12600,
  `no_movement_speed` 7038, `rain_of_arrows_pin` 2235, `hoarfrost_on_non_freezing_freezing_hit` 20804.
- `client-data/3_30/GrantedEffectStatSets.json` — Bear Trap 2130/2131, Vaal RoA 9810,
  old Vaal RoA 1367/1372/1374, Atlas Uber RoA 9804.
- `client-data/3_30/ActiveSkills.json` — 200 (old Vaal RoA, «pinned»), 205 (current, без pin),
  268 (Bear Trap, «immobilises»).
- `builds/2026-11-22_pinnacle-boss-db/client/*.datc64` — снимок 3.30.0d.
- `builds/2026-11-22_pinnacle-boss-db/data/pinnacle.json` — одна полоса HP боссов.
- PoB `Modules/CalcOffence.lua:5378–5386, 5443–5456`; `Modules/CalcPerform.lua:904–906`;
  `Data/Skills/act_dex.lua:1183–1268`.

Подробный разбор механики freeze/pin — в ответе и в `builds/2026-11-22_pinnacle-boss-db/`
(если нужен отчёт, положить туда `REPORT.md`/`JOURNAL.md`; этот README — только инструмент).

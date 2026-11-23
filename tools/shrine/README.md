# Шрайны 3.30 — механика, источники и проверка актуальности

Документ описывает **player-шрайны** Path of Exile 3.30 по исходникам PoB
(`E:\pob-mcp\PathOfBuilding\src`). Это не гайд «что взять», а справочник:
что именно считает PoB, откуда берётся каждый шрайн, как стакается эффект и где
модель PoB расходится с игрой.

Проверка актуальности — `tools/shrine/shrine_check.mjs`; снимок —
`tools/data/shrines.json`. Если PoB обновился, `check` покажет FAIL/WARN, пока
снимок и этот файл не пересмотрены.

## Команды

```powershell
cd E:\pobmcp

# проверка: живой PoB против снимка
node tools\shrine\shrine_check.mjs check
node tools\shrine\shrine_check.mjs check --strict   # WARN тоже FAIL
node tools\shrine\shrine_check.mjs check --json

# пересобрать снимок после осознанного изменения PoB
node tools\shrine\shrine_check.mjs sync

# справочник
node tools\shrine\shrine_check.mjs list
node tools\shrine\shrine_check.mjs show "Echoing"
node tools\shrine\shrine_check.mjs calc "Echoing" --effect 155
node tools\shrine\shrine_check.mjs sources

# живая проверка парсера предметов (нужен pob MCP)
node tools\shrine\shrine_check.mjs probe
```

`check` сравнивает с `tools/data/shrines.json`:

- **FAIL** — изменились флаги, конфиг, формулы, предметы, mod id, узлы дерева,
  скиллы, Crucible/Vestigial или версия дерева. Сначала читаем diff, потом `sync`.
  Отдельно проверяются жёсткие инварианты (14/6/5, 25 флагов, 6 уников + Viscera,
  29 mod id, узлы Guardian 61372/46952, константы скиллов): если PoB добавил или
  убрал шрайн/предмет, `check` упадёт даже после `sync`, пока не обновлены
  `README.md` и `EXPECTED` в скрипте.
- **WARN** — изменились хэши исходников, маркеры известных багов или снимок старше
  30 дней. `--strict` превращает WARN в FAIL.
- **PASS** — данные совпадают, снимок свежий.

`probe` проверяет фактическое поведение `parse_item`: The Gull duration,
The Covetous Dark, The Golden Charlatan, Viscera. Он нужен, потому что часть
механики зависит не от данных, а от парсера PoB.

## Формула

```text
shrineEffectMod = 1 + (ShrineBuffEffect + BuffEffectOnSelf) / 100
value           = floor(base × shrineEffectMod)     # почти все статы
```

Источник: `Modules/CalcPerform.lua:298`. `BuffEffectOnSelf` — например, Ichimonji
+10% (`Data/Uniques/sword.lua:195`). Обе суммы складываются **аддитивно**.

Важно: PoB считает в double и только потом делает `math.floor`. Поэтому при
`E=155%` множитель равен `2.5499999999999998`, и `100 × 2.55 = 254.999… → 254`,
а не 255. Это не ошибка расчёта, а поведение PoB; `shrine_check.mjs calc`
повторяет его.

Правила стака:

- **Один и тот же шрайн не стакается.** Флаги булевы: два источника Brutal Shrine
  не дают 2×.
- **Regular подавляет Lesser.** `CalcSetup.lua:116–121` включает `LesserXShrine`
  только если нет `XShrine`. Blunderbore’s Lesser Massive не складывается с
  обычным Massive.
- **Разные шрайны стакаются** (разные флаги).
- **Эффект стакается аддитивно** из всех источников `ShrineBuffEffect` и
  `BuffEffectOnSelf`.
- **Длительность PoB не считает.** У The Gull строка
  `increased Duration of Shrine Effects on you` попадает в `unparsed`
  (`probe`), то есть в PoB не даёт ничего.

Потолки роллов:

| Сценарий | E |
|---|---:|
| The Gull 50 + Blunderbore 75 + Screams greater 20 + Guardian 10 | **155%** |
| то же + Ichimonji 10 | **165%** |
| legacy Gull 75 + Blunderbore 75 + Screams 20 + Guardian 10 + Ichimonji 10 | **190%** |
| Waxen Soul вместо Blunderbore, 60% life reserved | 50 + 24 + 20 + 10 + 10 = **114%** |

## Все player-шрайны (25)

Базовые величины — `Modules/CalcPerform.lua:299–397`; тексты —
`Modules/ConfigOptions.lua:1719–1792`. Колонка «E=155» — значение после
`floor(base × 2.5499999999999998)`, то есть ровно как в PoB.

### Обычные (14)

| Шрайн | База (E=0) | E=155% | Что не считает PoB |
|---|---|---|---|
| Acceleration | +50% Action Speed, +80% Projectile Speed | +127% AS, +204% proj | Projectile Speed не DPS |
| Brutal | +50% Damage, +30% Stun Duration, knockback | +127% damage, +76% stun, knockback 100% | Knockback не DPS |
| Diamond | All hits are Critical Strikes | то же | — |
| Divine | Cannot be Damaged | то же | — |
| Echoing | 100% more Attack/Cast Speed, repeat 1 | **254% more speed**, +2 repeats | Повторы не DPS обычных скиллов |
| Gloom | 10% non-chaos as extra chaos; 40% explode on kill | 25% extra chaos | Взрыв на убийстве |
| Greater Freezing | 30% phys as extra cold; ice novas | 76% | Новы |
| Greater Shocking | 30% phys as extra lightning; shock novas | 76% | Новы |
| Greater Skeletal | 30% phys as extra chaos; skeletons | 76% | Скелеты |
| Impenetrable | +100% Armour/Evasion/ES | **+254%** | — |
| Massive | +40% Life, +40% AoE, +30% size | 102% Life/AoE | Size |
| Replenishing | +200% Mana Regen, 6.7% Life Regen/s | 509.999…% Mana Regen, 17.085% Life/s | — |
| Resistance | +50% all elemental res, +10% max res | +127% res, +25% max res | Max res cap 90% |
| Resonating | +1 max Power/Frenzy/Endurance; 20% on hit, 60% on kill | +2 max charges | Генерация зарядов |

### Lesser (6)

| Шрайн | База | E=155% |
|---|---|---|
| Lesser Acceleration | +10% AS, +30% proj | +25% AS, +76% proj |
| Lesser Brutal | +20% Damage, +20% Stun, knockback | +51% damage, +51% stun |
| Lesser Impenetrable | +50% Armour/Evasion/ES | +127% |
| Lesser Massive | +20% Life/AoE, +10% size | +51% Life/AoE |
| Lesser Replenishing | +100% Mana Regen, 3.3% Life/s | 254.999…% Mana Regen, 8.415% Life/s |
| Lesser Resistance | +25% res, +2% max res | +63% res, +5% max res |

### Blood (5)

| Шрайн | База | E=155% |
|---|---|---|
| Blood Shrine of Rats | 30% elemental as extra chaos | 76% |
| Blood Shrine of Locusts | +30% DoT Multiplier | +76% |
| Blood Shrine of Toads | +25% Explosive Toad trigger | +63%; с Waxen 10% = 73% |
| Blood Shrine of Crows | +50% chaos res; 10% elemental/phys taken as chaos | +127% chaos res; 25%/25% |
| Blood Shrine of Bats | Enfeeble on hit; +1 curse | Enfeeble lvl 1; +2 curse limit |

### Не player-buff

- **Lab-only, 8:** Burning, Freezing, Hexing, Lightning, Shrouded, Skeletal,
  Static, Thorned (`Data/ModScalability.lua:11701–11717`). В PoB нет ни флагов,
  ни расчёта.
- **Map-only:** Covetous, Terror, Dark, Greed, Faridun, Evolution,
  Apparition/Evolving (`client-data/3_30/Stats.json`, например
  `map_shrine_covetous_chance_+%`, `map_terror_shrines`,
  `map_shrines_are_darkshrines`). Это механики карт.

## Источники

### Предметы

| Источник | Слот / база | Что даёт | Условие | Effect |
|---|---|---|---|---|
| **The Gull** | Helmet, Raven Mask | Trigger Level 1 Create Lesser Shrine on kill; 25–50% effect; 25–50% duration | 100% on kill, CD 20 c, шрайн 10 c, стартует на кулдауне | 25–50% current; 75% pre-3.29 |
| **Blunderbore** | Body, Astral Plate | Lesser Brutal + Lesser Massive | всегда | 50–75% |
| **Waxen Soul** | Body, Saint’s Hauberk | Random Blood Shrine every 10 c; 10% Explosive Toad on kill | всегда | 2% за 5% reserved life |
| **Screams of the Desiccated** | Belt, Leather Belt | Один из 13 обычных шрайнов | **только без активных флаконов** | 15–20% только greater-варианты (6/7/8) |
| **The Golden Charlatan** | 2H sword, Lion Sword | Random shrine 30 c on rare/unique kill | on kill | — |
| **The Covetous Dark** | Claw, Eye Gouger, вариант Incarnation of Dread | Random shrine 15 c on blinding rare/unique | on blind | —; **в PoB unparsed** |
| **Greater Incarnation of Dread’s Head** | Viscera, Head | Random shrine 1–4 c on rare/unique kill | on kill | — |
| **Vestigial implicit The Gull** | unique helmet без `Source` (или Stasis Prison), кроме The Gull | 50% increased Effect of Shrine Buffs on you | всегда | 50% |
| **Vestigial implicit Blunderbore** | unique body без `Source` (или Stasis Prison), кроме Blunderbore | Lesser Brutal / Lesser Massive | всегда | — |
| **Runesmithing enchant** | Runesmith-предмет (в данных — Serle’s Masterwork, Settlers) | Random shrine every 10 c | всегда | —; legacy |
| **Crucible passive** | weapon tree, Raging Spirit/Phantasm | Diamond + Massive для миньонов | minion-only | фиксировано |

Детали:

- **The Gull** — `Data/Uniques/helmet.lua:1452–1471`; триггер — `ModCache.lua:22230`;
  скилл — `Data/Skills/other.lua:1167–1194`. Level 1: CD 20 c, duration 10 c,
  100% chance on kill. Level 20 (CD 10 c) в данных есть текстом, но ни один
  предмет его не использует.
- **Blunderbore** — `Data/Uniques/body.lua:5–15`. В этих данных у него **нет**
  Shrine Slam, только Lesser Brutal/Massive.
- **Waxen Soul** — `Data/Uniques/body.lua:1164–1174`. Формула:
  `2 × (LifeReservedPercent / 5)` = `0.4 × LifeReservedPercent`.
  50% reserved → 20%, 60% → 24%, 70% → 28%, 80% → 32%.
- **Screams** — `Data/Uniques/belt.lua:790–832`. 13 вариантов; **Divine-варианта
  нет**. Greater-варианты (6/7/8) дают 15–20% effect.
- **The Golden Charlatan** — `Data/Uniques/sword.lua:847–859`. Требует 200 Int
  (локальный `IntRequirement`, `Classes/Item.lua:2664`), база 65 ур.,
  104 Str / 122 Dex. Криты этим оружием не дают extra damage.
- **The Covetous Dark** — `Data/Uniques/claw.lua:366–416`; `parse_item` возвращает
  три `unparsed`: «Blind you inflict is permanent» и две строки shrine-мода.
- **Viscera** — `Data/Viscera.lua:2416–2420`; `parse_item` разбирает строку,
  PoB использует максимум 4 c из диапазона 1–4.
- **Vestigial** — `Data/Vestigial.lua:656–660`, `:1238–1239`;
  `Modules/AddImplicitPopup.lua:121–145`; `Modules/Data.lua:857–866`.
- **Runesmithing** — `Data/ModItemExclusive.lua:8243`; `parse_item` строку
  `Gain a random shrine buff every 10 seconds` разбирает. Это Settlers-контент;
  доступность в текущей лиге не проверена.
- **Crucible** — `Data/Crucible.lua:2369`; `Modules/ModParser.lua:4576–4582`.
  Minion-баффы фиксированные: Diamond = 100% crit, Massive = +40% life;
  player’s ShrineBuffEffect на них не переносится.

### Скиллы

| Скилл | Откуда | Что делает |
|---|---|---|
| **Create Lesser Shrine** | The Gull, скрытый triggered skill | 100% on kill, CD 20 c (level 1), duration 10 c, starts on cooldown; открывает `CanHaveLesserShrines` |
| **Explosive Toad** | Waxen Soul / Blood Shrine of Toads | 40% жизни трупа хаосом, radius 15, CD 0.15, 3 uses, нельзя саппортить, не зависит от spell damage, не отражается |

Обычных гемов, которые дают шрайны, в данных нет.

### Восхождение

Только **Guardian**:

- **Harmony of Purpose** (`TreeData/3_30/tree.lua:82638–82657`):
  `Gain a random Shrine buff every 10 seconds`; reminder — random shrine buffs
  have base duration 20 seconds.
- Малый узел (`tree.lua:62838–62856`): 14% Armour, 5% ES,
  **10% increased Effect of Shrine Buffs on you**.

Других восхождений со шрайнами в дереве 3_30 нет.

## Что PoB считает не так

1. **The Covetous Dark не работает в PoB.** `probe` и `parse_item` показывают
   `unparsed` для shrine-мода; чекбоксы regular shrine от него не открываются,
   DPS его шрайна в PoB = 0.
2. **The Gull duration не работает в PoB.** Строка
   `increased Duration of Shrine Effects on you` — `unparsed`. Длительность
   шрайнов не моделируется ни у одного источника.
3. **Рандом не бросается.** PoB открывает чекбоксы, но какой шрайн включён —
   выбирает пользователь. Ожидаемый DPS случайного шрайна нужно считать
   отдельно, с явным распределением.
4. **Одинаковые шрайны не стакаются.** Флаги булевы; Regular подавляет Lesser.
5. **Echoing’s repeats не дают DPS обычным скиллам.** DPS растёт от `more speed`;
   повтор — только для traps/mines (`CalcOffence.lua:901`) и cooldown-лимита
   (`:2454`).
6. **Screams требует отсутствия активных флаконов.** Условие —
   `Condition:UsingFlask` с `neg=true` (`ModCache.lua:18959–18971`). Любой
   активный флакон отключает шрайн пояса; 15–20% effect остаётся.
7. **Max res cap 90%.** `Modules/Data.lua:246`, `CalcDefence.lua:598`.
   Resistance Shrine’s +25% max res при E=155 не даёт 100% max res.
8. **Minion-шрайны Crucible не масштабируются** player’s ShrineBuffEffect:
   Diamond = 100% crit, Massive = +40% life фиксированно.
9. **Не считаются:** Gloom explode, ice/shock novas, skeletons, Resonating
   charge generation, Massive size, Brutal knockback (как DPS), Acceleration
   projectile speed (как DPS).

## Как использовать как ось развития

Шрайны — такая же ось, как заряды, атрибуты или кластерные самоцветы. В проходе
проверяем:

1. **Источник и условие.** Постоянный (Screams/Blunderbore), on kill
   (The Gull/Golden Charlatan/Viscera), on blind (Covetous), periodic
   (Guardian/Waxen), minion (Crucible).
2. **Аптайм.** The Gull: 10 c / 20 c = максимум 50%, на боссе без аддов — 0.
   Golden Charlatan/Viscera — только на редких/униках; Covetous — 15 c с блинда;
   Guardian/Waxen — каждые 10 c, база 20 c (у Waxen длительность не задана).
3. **E и цена.** Какие слоты/восхождение/флаконы отдаём; что ломается
   (Screams — без флаконов; Waxen — тело вместо Blunderbore; Guardian —
   восхождение; Golden Charlatan — 2H и 200 Int).
4. **Замер.** Включить конкретный шрайн в конфиге PoB и измерить DPS/EHP; не
   включать все чекбоксы сразу. Для рандома — отдельные замеры по каждому
   шрайну и явное распределение.
5. **Запись.** В `REPORT.md`/`JOURNAL.md`: источник, аптайм, E, что даёт в DPS и
   EHP, цена, что проверено и что отвергнуто.

Быстрый справочник:

```powershell
node tools\shrine\shrine_check.mjs list
node tools\shrine\shrine_check.mjs show "Resistance"
node tools\shrine\shrine_check.mjs calc "Resistance" --effect 155
```

## Актуальность

`sync` пересобирает `tools/data/shrines.json` из установленного PoB. После
`sync` обязательно перечитать этот файл: если изменились числа, источники или
баги, `README.md` надо обновить вручную. `check` не «чинит» документацию
автоматически — он только показывает, что она устарела.

При обновлении PoB:

```powershell
node tools\shrine\shrine_check.mjs check --strict
node tools\shrine\shrine_check.mjs probe
```

Если `check` FAIL — сначала diff, потом `sync`, потом правка этого файла.
Если `probe` WARN — изменилось поведение парсера (например, Covetous починили
или The Gull duration начал разбираться); это тоже повод переписать раздел
«Что PoB считает не так».

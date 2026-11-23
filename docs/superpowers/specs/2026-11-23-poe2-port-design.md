# PoE2-порт pob-mcp — дизайн

Дата: 2026-11-23
Статус: черновик на утверждение
Репозиторий: `E:\pobmcp2` (побайтовая копия `E:\pobmcp` по `src/`, `lua/`, `scripts/`, `tests/`, `package.json`, `tsconfig.json`)

## 1. Цель

Переделать `E:\pobmcp2` в MCP-сервер для **Path of Exile 2** с той же структурой и тем же
набором инструментов, что у PoE1-проекта, но с данными и моделью PoE2:

- расчёты — движком **Path of Building — PoE2** (установлен 0.23.1), а не своей формулой;
- трейд — **trade2** (`pathofexile.com/api/trade2`, realm `poe2`);
- экономика — **poe.ninja PoE2** (`poe.ninja/poe2/...`);
- дерево, гемы, предметы, классы, конфиг — из данных PoB2 (`TreeData/0_5`, `Data/*`).

`E:\pobmcp` остаётся PoE1-сервером. В этом репозитории PoE1-режима не будет.

## 2. Что значит «1:1 по функциям»

Принято пользователем 2026-11-23:

1. **Имена инструментов не меняются** — все 113 имён из `src/server/toolSchemas.ts` остаются.
   Проверено по собранному `build/server/toolSchemas.js`: 10 групп схем, 113 уникальных имён.
2. **Структура не меняется** — `src/handlers` → `src/services` → `lua/` → `tools/` → `builds/`.
3. **Внутри — PoE2**: дерево 0_5, 8 классов и 23 восхождения, гемы/саппорты PoE2, руны и
   соул-коры, Spirit, чармы, trade2, экономика в Exalted.
4. **Где механики в PoE2 нет** (cluster jewels, eldritch, bandits/pantheon, awakened) —
   инструмент остаётся зарегистрированным и возвращает явное `notSupported` с причиной.
   Выдуманная цифра вместо ответа запрещена.

### 2.1. Планка «1:1» — четыре уровня (согласовано 2026-11-23)

«1:1» не значит «каждый из 113 инструментов переписать заново». Планка:

| Уровень | Что входит | Критерий |
|---|---|---|
| **A. Работает end-to-end** (~80) | загрузка/сохранение/создание билда, статы, дерево (включая weapon-set), предметы, гемы/саппорты, конфиг, трейд, валюта, защита, валидация, снапшоты, watch, импорт/экспорт | замер в PoB2, XML round-trip, ссылка на лот/лог |
| **B. Обязательно работает на данных PoE2** (~20) | `optimize_tree`, `suggest_optimal_nodes`, `get_passive_upgrades`, `suggest_masteries`, `optimize_skill_links`, `suggest_support_gems`, `find_item_upgrades`, `generate_shopping_list`, `find_resistance_gear`, `classify_item_affixes`, `find_affix_tiers`, `list_craftable_mods`, `suggest_crafting`, `lua_stat_weights`, `find_best_anointment` | те же эвристики, но входы/статы PoE2; замер до/после; без `notSupported` |
| **C. `notSupported`** (~5) | cluster jewels, eldritch, awakened, PoE1-боссы, `suggest_watchers_eye` (если унику нет в PoE2) | явная причина, без цифры |
| **D. После данных 0.5** (~3) | `plan_leveling`, `create_budget_build`, `check_boss_readiness`, `tools/pinnacle` | client-данные скачиваются; как появятся — отдельный этап |

**Решение пользователя:** A и B обязательны в любом случае. C — `notSupported`.
D — ждём скачивания client-данных 0.5, затем реализуем отдельным этапом (не отменяем).

## 3. Проверенные факты (не предположения)

Все артефакты — в `builds/2026-11-23_poe2-port/`.

### 3.1. Копия проекта

`Get-FileHash` по `src/`, `lua/`, `scripts/`, `tests/`, `package.json`, `tsconfig.json`:
A=70/3/6/83 файла, diff=0. Это действительно 1:1 копия, а не другая версия.

### 3.2. Движок PoB2 поднимается headless

- Установка: `%APPDATA%\Path of Building Community (PoE2)`, `manifest.xml` → версия **0.23.1**,
  release-раскладка (`Launch.lua`, `Modules/`, `Data/`, `TreeData/0_1…0_5`, `lua/`).
- `HeadlessWrapper.lua` в release-раскладке **отсутствует** — нужен свой бутстрап.
- Проба `probe_boot.lua` + `HeadlessWrapper.lua` (upstream, без первой строки `#@`) +
  `lua/pob_compat.lua` (`accept_launcher_headers`) + `package.path` на `<root>/lua`:
  **boot = true**, LuaJIT 2.1.1794386141, лог `probe_boot.log`.
- Новый билд: `Ranger`, уровень 1, `targetVersion="0_1"`, spec treeVersion `0_5`.
- 651 ключ в `mainOutput`; есть `Spirit=100`, `SpiritUnreserved`, `DeflectChance`,
  `DeflectionRating`, `EffectiveBlockChance`, `EvadeChance`, `EffectiveMovementSpeedMod`,
  `Devotion`, `Tribute`, `FullDPS`.
- `build:SaveDB()` даёт XML с корнем **`<PathOfBuilding2>`** (`probe-new-build.xml`).

### 3.3. `pob_ops.lua` частично работает на PoB2

`probe_ops.lua` / `probe_ops.log`:

| Функция | Результат |
|---|---|
| `set_level(90)` | true; Life 1187, Mana 424, Spirit 100, EHP 872 |
| `export_stats({...})` | true; `Spirit` отдаётся |
| `create_socket_group` | true, index 1 |
| `add_gem("Lightning Arrow", 20)` | true; без оружия CombinedDPS 0 (ожидаемо) |
| `add_item_text` (лук) + `add_gem` (Lightning Arrow) + `add_gem` (Rapid Attacks I) | true; In `probe_ops2.log`: AverageDamage 9.36, TotalDPS 11.625, HitChance 80, ManaCost 40; группа «Lightning Arrow + Rapid Attacks I» |
| `parse_item` (PoE2-текст) | true; `unparsed=[]`, explicit-моды разобраны |
| `get_tree` | true; 1 узел, `classId=2`, `treeVersion=0_5` |
| `get_config` | true; 46 записей |

### 3.4. XML билда PoE2

`probe-new-build.xml`:

- корень `<PathOfBuilding2>`;
- `<Build className="Ranger" ascendClassName="None" level="1" targetVersion="0_1" mainSocketGroup="1">`;
- слоты: `Weapon 1/2`, `Weapon 1/2 Swap`, `Helmet`, `Body Armour`, `Gloves`, `Boots`, `Amulet`,
  `Belt`, `Ring 1/2/3`, `Flask 1/2`, `Charm 1/2/3`, `Arm 1/2`, `Leg 1/2`;
- `<Skills>` с `SkillSet`; поддержки — гемы в той же группе, линков предметов нет;
- `<Config>` с `<Placeholder>` (в т.ч. `enemyLevel=82`, `enemyPhysicalDamage=965`) и `<Input>`.

### 3.5. Дерево PoE2

`probe_tree.lua` / `probe_tree2.lua`:

- 8 классов: Ranger, Huntress, Warrior, Mercenary, Druid, Witch, Sorceress, Monk;
- 23 восхождения (включая Spirit Walker, Martial Artist, Abyssal Lich, Disciple of Varashta);
- 31 jewel socket, кластерных гнёзд нет;
- узел: `skill` (id), `name`, `isNotable`, `stats`, `connections`, `group`, `orbit`,
  `orbitIndex`, `icon`, `recipe`, `activeEffectImage`;
- у класса: `integerId`, `base_str/dex/int`, `ascendancies`, `background`; `startNode` нет —
  стартовые узлы ищем по `classStart`/связям, а не по полю класса.

### 3.6. Trade2

- `GET /api/trade2/data/leagues` → realm `poe2`, лиги: `Forbidden Rites` (текущая),
  `Runes of Aldur`, `Standard`, HC/SSF-варианты.
- Категории: `weapon.spear`, `weapon.flail`, `weapon.warstaff` (quarterstaff),
  `weapon.crossbow`, `armour.focus`, `armour.buckler`, `flask.charm`, `map.waystone`,
  `currency.rune`, `currency.soulcore`, `gem.metagem`; **нет** cluster jewel, eldritch,
  awakened, oils.
- `POST /api/trade2/search/poe2/Forbidden%20Rites` + `GET /api/trade2/fetch/...?...&realm=poe2`
  с `POESESSID` из `.poe-session.env`: 200, `total` и `result` есть (`trade2_search.json`,
  `trade2_fetch.json`).
- **Важно:** в PoE2 fetch **нет `item.extended.text`** (в отличие от PoE1). Предмет приходит
  структурированным (`name`, `typeLine`, `baseType`, `properties`, `requirements`,
  `explicitMods`, `sockets`, `socketedItems`). Значит текст для PoB2 надо собирать из JSON,
  а не брать готовым base64.
- Проверено: конвертер «trade2 JSON → PoB2 text» на реальном луке (`trade2_item_text.txt`,
  `probe_parse_trade.log`) даёт `unparsed=[]`, `requirements` {level 59, dex 104}, предмет
  надевается в `Weapon 1`, TotalDPS 21.82. Формат требований — одна строка
  `Requires: Level 59, 104 Dex`; построчные `Dex: 104` PoB2 принимает за мод.
- `item.explicitMods` содержит разметку (`[Physical]`, `[Fire|Fire]`) — её надо снимать.
- Trade2 stat feed: 855 КБ, группы `pseudo`/`explicit`/`implicit`/`rune` и т.д.;
  pseudo-статы (`pseudo.pseudo_total_life`, `..._cold_resistance`) есть.

### 3.7. poe.ninja PoE2

- Экономика: `GET https://poe.ninja/poe2/api/economy/exchange/current/overview?league=Forbidden%20Rites&type=Currency`
  → 200, JSON `{core, lines, items}`; базовая валюта — **Exalted** (`primaryValue`), не Chaos.
- `GET /poe2/api/data/index-state` работает, но `snapshotVersions` в нём **больше нет**;
  текущий лист билдов отдаёт `/poe2/api/data/build-index-state` (JSON, `leagueBuilds`).
- Список билдов на странице грузится через **`/api/protected/poe2/builds/{version}/search`**
  (protobuf). Из Node без браузера — 403 (Cloudflare), из встроенного браузера — 200
  (`application/x-protobuf`). Версия и `snapshotName` лежат в props `astro-island`.
- В текущем сервере инструментов билдов poe.ninja **нет** (`poeNinjaHandlers.ts` — только
  currency/arbitrage/profit). Значит для 1:1 порта достаточно экономики; билды poe.ninja —
  исследование через браузер, не серверный инструмент.

### 3.8. Конфиг PoB2

- `enemyIsBoss`: `None` / `Boss` / `Pinnacle` / `Uber` (как в PoE1), defaultIndex 3.
- `enemyLevel`: максимум 85; pinnacle/uber минимум 82.
- `presetBossSkills` есть.
- `bandit`, `pantheon` в `ConfigOptions.lua` не найдены.
- Импорт/экспорт кода билда есть (`Inflate`/`Deflate` + `common.base64`), мост уже даёт
  реальные zlib-функции.

### 3.9. Бюджет очков PoE2 (не как в PoE1)

`probe_points.lua` / `probe_points.log`:

- `maxActs = 7`; накопленные `questPoints` по актам: 0, 4, 8, 12, 16, 22, 24;
- `maxWeaponSets = 24`;
- `usedMax = 99 + maxWeaponSets + extra = 123 + extra` обычных очков (не 122, как в PoE1);
- `normalPassives = PointsUsed - min(weaponSet1Used, weaponSet2Used)`;
- восхождения: `ascMax = 8`, `secondaryAscMax = 8` (вторичное восхождение в UI скрыто,
  но в данных есть);
- максимум уровня персонажа — 100.

Вывод: формула `99 + 23 + ExtraPoints` из `AGENTS.md` к PoE2 **неприменима**. В порте
бюджет очков берём из `PassiveSpec:CountAllocNodes()` + `Build.lua:EstimatePlayerProgress`,
а не из захардкоженного числа.

### 3.10. Референсный билд (локальный, не публикуем)

В установке PoB2 лежит `poe_api_response.json` — импорт живого персонажа через официальный
character API: уровень **93**, Mercenary (Gemling Legionnaire), лига **Forbidden Rites**,
15 предметов, 11 групп скиллов, 102 общих пассива, `specialisations.set1 = 24` и
`set2 = 24` (weapon-set), 5 самоцветов, 15 `quest_stats`.

PoB2 умеет импортировать этот JSON (`ImportTab:ImportPassiveTreeAndJewels` +
`ImportItemsAndSkills`). Используем его как **локальный end-to-end эталон** в `builds/`
(не в `tests/`, без имени персонажа в отчётах). Приёмка: числа MCP совпадают с PoB2 GUI
на том же сохранённом XML, а не с «числами из игры» (PoB2 — расчётная модель, не клиент).

Согласовано 2026-11-23. Копия: `builds/2026-11-23_poe2-port/reference/poe_api_response.json`,
SHA256 `B7502D718125830424D2654B2379DD509AAF0656D18C5D89E9364C2166F5CA9E`.

**Зачем эталон.** Он ловит именно те ошибки, которые синтетический билд не поймает:

- 24 + 24 weapon-set узла: без реального билда round-trip молча теряет половину дерева;
- 11 групп скиллов и 5 сокетов гемов: поддержки могут примениться не к тому скиллу;
- руны/соул-коры в 15 предметах: конвертер текста может потерять сокеты;
- `specialisations`, `quest_stats`, `jewel_data`: импорт персонажа целиком, а не по частям;
- один и тот же XML в GUI и через MCP: если цифры разошлись — ошибка в порте, а не в игре.

Без эталона проверка «boot + round-trip» доказывает только отсутствие падения, но не
правильность чисел. Если пользователь не хочет отдавать своего персонажа — берём публичный
билд Runes of Aldur с poe.ninja или синтетический, но тогда часть пунктов выше остаётся
«не проверено».

### 3.11. Trade2: опции цены

`trade_filters.price`:
- без `option` — **Exalted Orb Equivalent** (база PoE2);
- явные опции: `exalted_divine`, `aug`, `transmute`, `exalted`, `regal`, `chaos`, `vaal`,
  `alch`, `divine`, `annul`, `mirror`.

`chaos` — это именно **Chaos Orb**, не алиас Exalted. В порте `price.option` передаём как есть,
а `chaosEquivalent` в ответах не выдаём за Chaos.

## 4. Архитектура порта

Слои остаются нашими; меняются данные и адаптеры.

```
MCP client
  ↓ stdio
src/index.ts → toolRouter → handlers/*  (113 имён, те же)
  ↓
services/*  (build, trade2, poe.ninja, items, stats, validation, optimization)
  ↓ JSON-lines
lua/vanilla_stdio_bridge.lua  (наш)
  ↓
lua/pob_ops.lua (PoE2-ветки)
  ↓
PoB2 0.23.1 (release или git-checkout)
```

### 4.1. Lua-слой

- `lua/headless_pob2.lua` — форк upstream `HeadlessWrapper.lua`:
  - без `#@`-строки;
  - `package.path`/`cpath` на `<root>/lua` и `<root>/*.dll` (release) или `<src>/lua` (checkout);
  - реальные `Deflate`/`Inflate` через LuaJIT FFI + zlib;
  - `continuousIntegrationMode` выключен (нужен ModCache).
- `lua/vanilla_stdio_bridge.lua`:
  - определяет игру (`POB_GAME=poe2`), корень (`POB2_ROOT`) и режим (release/checkout);
  - больше не делает жёсткий `dofile('HeadlessWrapper.lua')` — берёт наш бутстрап;
  - сохраняет JSON-lines протокол и все текущие action'ы.
- `lua/pob_ops.lua` — PoE2-ветки:
  - `get_build_info`: `treeVersion` из `spec.treeVersion` (0_5), а не из `targetVersion`
    нового билда (0_1);
  - `add_gem`: искать гем через `build.skillsTab:FindSkillGem(name)` (PoE2-имена,
    сокращения), а не перебором `data.gems`;
  - `create_socket_group`/`add_gem`: поддержки — в той же группе; линков нет;
  - `set_main_selection`: сейчас обращается к `build.skillsTab.socketGroupList`, а PoB2
    держит группы в `build.skillsTab.skillSets[activeSkillSetId].socketGroupList` — в порте
    читаем группу из активного набора (проверено в `probe_ops2.lua`);
  - `get_items`/`add_item_text`: слоты PoE2 (`Charm 1..3`, `Ring 3`, `Arm/Leg`, `Weapon Swap`);
  - `get_tree`/`update_tree_delta`: `classStart`/`ascendancyName`, без cluster-узлов;
  - `get_mastery_options`: проверить, что в 0_5 это мастерства, а не остатки PoE1;
  - `set_flask_active`: флаконы и чармы PoE2;
  - `get_timeless_jewels`: проверить наличие/формат PoE2;
  - `parse_item`: уже работает; добавить руны/соул-коры/десекрейт-моды;
  - `import_from_node_list`: `integerId` классов PoE2 (1..8), 8 восхождений;
  - `calc_with`/`export_stats`: карта ключей PoE2 (`Spirit`, `DeflectChance`,
    `EffectiveBlockChance`, `EvadeChance`, …).
- Новые PoE2-функции (внутри тех же action'ов): `spirit`, `supportSlots`, `runes`,
  `distilledEmotions` (anoint), `waystones`/`tablets`.

### 4.2. TypeScript-слой

| Файл | Что меняется |
|---|---|
| `src/services/buildService.ts` | корень `<PathOfBuilding2>`, слоты и группы PoE2 |
| `src/services/treeService.ts` | данные `TreeData/0_5`, поля `skill`/`stats`/`connections`, 8 классов |
| `src/services/itemParser.ts` | PoE2-текст (Item Class, Rune, Soul Core, Rune Level), конвертер trade2 JSON → PoB2-текст |
| `src/services/tradeClient.ts` | `/api/trade2`, realm `poe2`, лиги из `/api/trade2/data/leagues` |
| `src/services/tradeQueryBuilder.ts` | категории и stat id trade2, pseudo, цена в Exalted/Divine, без cluster/awakened/eldritch |
| `src/services/poeNinjaClient.ts` | PoE2 economy endpoint, Exalted как база, join `lines`+`items` |
| `src/services/statMapper.ts` | карта статов PoE2 (Spirit, Deflect, Block, Evade, …), удалить PoE1-only |
| `src/services/defensiveAnalyzer.ts` | защита PoE2: Life/ES/Mana, Armour/Evasion/Deflection, Block, Evade, Spirit, чармы; без spell suppression/pantheon/bandits |
| `src/services/validationService.ts` | капы сопротивлений PoE2, Spirit-резерв, слоты саппортов, руны |
| `src/services/craftingDataService.ts` | PoE2: эссенции, руны, соул-коры, омены; без eldritch |
| `src/services/buildExportService.ts` | `<PathOfBuilding2>`, PoE2-слоты, заметки ASCII |
| `src/utils/pobXml.ts`, `buildXml.ts` | корень и атрибуты PoE2 |
| `src/handlers/*` | имена не трогаем; схемы расширяем **аддитивно** (PoE2-значения/enum/поля), существующие поля не удаляем и не переименовываем; PoE1-only → `notSupported` |

### 4.3. Данные

`tools/data/` сейчас содержит PoE1-снимки (`tree330*.json`, `mast330.json`, `gemlevels.json`,
`monster_dmg.json`, `campaign_route.json`, `rates.json`). Для PoE2 нужен отдельный набор:

- `tree05.json` — из `TreeData/0_5/tree.lua` (узлы, классы, восхождения, 31 сокет);
- `gems_poe2.json` — из `Data/Gems.lua` (967 записей: 567 support, 99 spell, 155 attack;
  `Tier`, `naturalMaxLevel`, requirements, tags);
- `bases_poe2.json` — из `Data/Bases/*.lua`;
- `uniques_poe2.json` — из `Data/Uniques/*.lua` (33 файла);
- `mods_poe2.json` — `Data/ModItem.lua`, `ModRunes.lua`, `ModCharm.lua`, `ModFlask.lua`,
  `Essence.lua`, `LiquidEmotions.lua`;
- `monster_dmg_poe2.json` — из PoB2 `monsterDamageTable` (проверить формат);
- `rates_poe2.json` — из poe.ninja economy (Exalted/Divine);
- `campaign_route_poe2.json` — отдельный вопрос: в PoB2 маршрута кампании нет.

Генераторы — `tools/data/gen/*.mjs`, читают установленный PoB2, пишут JSON в `tools/data/`.
Никаких рукописных списков классов/гемов/баз.

### 4.4. Что делаем с PoE1-only инструментами

| Инструмент | PoE2-решение |
|---|---|
| `analyze_cluster_jewels`, `analyze_build_cluster_jewels`, `search_cluster_jewels` | `notSupported`: кластерных самоцветов в PoE2 нет; обычные самоцветы — через `analyze_items`/`search_trade_items` |
| `find_best_anointment` | PoE2: Distilled Emotions на амулет; слот `Belt` — проверить, есть ли аналог |
| `suggest_watchers_eye` | проверить, существует ли Watcher's Eye в PoE2; если нет — `notSupported` |
| `check_boss_readiness` | PoE2-боссы (пинаклы 0.5), данные — из client/PoB2, не из PoE1-таблицы |
| `find_optimal_links`, `analyze_skill_links`, `validate_gem_quality` | PoE2: слоты саппортов, а не линки; качество гемов остаётся |
| `toggle_flask` | флаконы + чармы PoE2 |
| `create_budget_build`, `plan_leveling` | PoE2-кампания/акты; данные маршрута — отдельная задача |
| `find_resistance_gear` | капы PoE2; resistance penalty другой |
| `lua_import_pobb` | PoB2 поддерживает коды и URL; проверить pobb.in |
| `lua_get_timeless_jewels` | проверить PoE2-таймлесс-самоцветы; если нет — `notSupported` |
| `shaper`/`elder`/`maven` в `check_boss_readiness` | заменить на PoE2-боссов; PoE1-имена → `notSupported` |

### 4.5. Weapon-set дерево — обязательная поддержка

PoE2 0.5 хранит два набора пассивов: `specialisations.set1` и `set2` (у референсного
персонажа по 24 узла), плюс общие 102 узла. PoB2 пишет их в `<WeaponSet1/2>`
(`Classes/PassiveSpec.lua:104–144, 272–275, 321–369`) и считает два пула очков
(`CountAllocNodes`), бюджет — `99 + maxWeaponSets` (`Modules/Build.lua:1007`).

Без поддержки round-trip через MCP сольёт или потеряет 48 узлов, и DPS/EHP будут неверными
уже на референсном билде. Поэтому:

- `get_tree`/`update_tree_delta`/`lua_set_tree` получают поле `weaponSet` (1/2/общий);
- `pob_ops.import_from_node_list` передаёт `weaponSets` в `PassiveSpec:ImportFromNodeList`;
- `points_check` считает `normalPassives = PointsUsed - min(set1Used, set2Used)`, лимиты
  set1/set2 — `maxWeaponSets + PassivePointsToWeaponSetPoints`;
- `compare_trees`/`suggest_optimal_nodes`/`tools/tree` учитывают набор.

Отказ от поддержки — только если пользователь явно согласится на «weapon-set не поддерживаем»,
и тогда это ограничение в отчёте, а не тихая потеря узлов.

## 5. Этапы

### Этап 0 — проба совместимости (сделано)

Артефакты и логи в `builds/2026-11-23_poe2-port/`. Вывод: установленная 0.23.1 пригодна,
свой бутстрап обязателен, `pob_ops` переносится частично.

### Этап 1 — движок и ядро билда

- `headless_pob2.lua`, правки `vanilla_stdio_bridge.lua`, `pob_ops.lua` (PoE2-ветки).
- XML `<PathOfBuilding2>`, слоты, группы, `targetVersion=0_5` для новых билдов.
- Загрузка/сохранение/создание билда, `get_stats`, `set_level`, `get_tree`, `set_tree`,
  `get_items`, `add_item`, `get_skills`, `add_gem`, `get_config`, `set_config`.
- Smoke: boot → new build → level 90 → allocate node → add gem → measure → save → reload → same stats.

**Приёмка:** `npm run build`; smoke-лог с числами; XML round-trip; 0 `notSupported` среди
core-инструментов.

### Этап 2 — предметы, трейд, экономика, защита

- PoE2 item text (руны, соул-коры), конвертер trade2 JSON → PoB2-текст.
- `tradeClient` на trade2, `tradeQueryBuilder` на категории/статы trade2, полосы 4–20.
- `poeNinjaClient` на PoE2 economy (Exalted).
- `statMapper`/`defensiveAnalyzer`/`validationService` под PoE2.
- Smoke: один поиск + fetch с сессией; импорт лота в PoB2; цена в Exalted/Divine.

**Приёмка:** лот с трейда добавляется в PoB2 и меняет статы; экономика отдаёт Exalted;
ни одного PoE1-стата в ответах PoE2-билда.

### Этап 3 — оптимизация, прокачка, крафт, anoint

- Адаптация `optimize_*`, `suggest_*`, `find_*`, `plan_leveling`, `create_budget_build`,
  `suggest_crafting`, `find_best_anointment`.
- PoE1-only → `notSupported` с причиной.
- Проверка бюджета очков PoE2 (уровень/квесты/восхождения) — по данным, не по формуле PoE1.

**Приёмка:** каждый из 113 инструментов либо работает на PoE2-билде, либо возвращает
`notSupported` с причиной; ни один не падает.

### Этап 4 — `tools/` и данные

- Генераторы `tools/data/gen/*` из PoB2.
- Порт `tools/audit`, `tools/sim`, `tools/tree`, `tools/items`, `tools/trade`, `tools/leveling`,
  `tools/pinnacle`, `tools/shrine`, `tools/client` — по одному, с проверкой на PoE2-билде.
- PoE2-правила (очки, капы, саппорты, руны) — отдельный документ, **не** правка `AGENTS.md`
  без разрешения пользователя.

**Приёмка:** скрипты работают из папки задачи, данные — из `tools/data/`, без PoE1-путей.

### Этап 5 — приёмка и документация

- Параллельный аудит: 113/113, diff XML, отсутствие выдуманных цифр.
- README/WINDOWS-SETUP под PoE2, `.mcp.json` на PoB2, `run-pob-mcp.mjs` с `POB2_ROOT`.
- Итоговый отчёт с путями к логам.

## 6. Риски и неизвестные

| Риск | Что делаем |
|---|---|
| Лимит саппортов на скилл в PoE2 | Проверить по клиенту/PoB2, не выдумывать; до проверки — «не проверено» |
| Нет `extended.text` в trade2 | Конвертер проверен на одном реальном луке (`unparsed=[]`); нужен прогон 4–20 лотов и рун |
| Бюджет очков PoE2 | Уже проверено (3.9): `99 + 24 + extra`; в порте — `CountAllocNodes`/`EstimatePlayerProgress`, не формула PoE1 |
| Маршрут кампании PoE2 | Нет в PoB2; client-данные 0.5 скачиваются → Tier D после появления |
| Пинакл-боссы PoE2 | Нет в PoB2; client-данные 0.5 скачиваются → Tier D после появления |
| Версия PoB2 обновится | Пин 0.23.1 + version/hash gate; иначе явная ошибка и перегенерация `tools/data` |
| 83 PoE1-теста | Не удаляем; skip в PoE2-прогоне; новый PoE2-набор (boot, reference build, item, trade2, weapon-set) |
| `add_gem` без оружия даёт 0 DPS | Проверить с луком/заклинанием и саппортом; не считать багом |
| Мастерства/таймлесс/анoint в PoE2 | Проверить наличие в 0_5; иначе `notSupported` |
| Cloudflare на builds poe.ninja | Серверные инструменты билдов не обещаем; экономика — public; билды — браузер |
| Лицензии референсов | Идеи/эндпоинты — можно; код копируем только с соблюдением MIT и указанием источника |

## 7. Референсы (только справка, не структура)

- `juddisjudd/pob-mcp` — подтверждает: release-установку PoB2 можно вести headless
  форком `HeadlessWrapper` + zlib; полезно для бутстрапа.
- `zgrummons/pob2-mcp` — предыдущий порт **этого же** кода на PoE2; полезен для карты
  trade2/полей, но не является истиной и не определяет нашу структуру.
- `HivemindOverlord/poe2-mcp` — извлечение данных PoE2, DPS-модели, история ninja protobuf;
  его ninja-эндпоинт устарел (`snapshotVersions` больше нет).

## 8. Решения, принятые мной (можно отменить)

1. `E:\pobmcp2` — PoE2-only; PoE1 остаётся в `E:\pobmcp`.
2. Основной движок — установленная PoB2 0.23.1; git-checkout поддерживаем опцией.
3. Имена 113 инструментов не меняем.
4. PoE1-only механики → `notSupported` с причиной, без фейковых чисел.
5. Новые билды — `targetVersion=0_5` (текущее дерево), а не 0_1 по умолчанию PoB2.
6. `AGENTS.md` не правим; PoE2-правила — отдельный файл после согласования.
7. Экономика poe.ninja — Exalted-база; поле `chaosEquivalent` внутри переименуем/помечаем,
   чтобы не выдавать Exalted за Chaos.
8. Список билдов poe.ninja серверным инструментом не делаем (его нет в текущих 113);
   если понадобится — через браузер/сессию, отдельным решением.
9. Схемы расширяем аддитивно: имена и существующие поля не меняем, добавляем PoE2-значения
   (`check_boss_readiness.boss`, weapon-set поля, `price.option: "exalted"` уже есть).
10. Weapon-set дерево поддерживаем обязательно (см. 4.5).
11. Приёмка — совпадение с PoB2 GUI на одном и том же XML + референсный персонаж
    из `poe_api_response.json` (локально, без публикации имени).
12. `chaosEquivalent` не переименовываем (совместимость), но добавляем
    `exaltedEquivalent` и `primaryCurrency: "Exalted"`; в тексте ответов пишем Exalted.
13. Версия PoB2: пин `0.23.1` + проверка версии/хэша данных при старте; несовпадение —
    явная ошибка с инструкцией перегенерировать `tools/data`, а не тихая работа на других данных.
14. Тесты: PoE1-фикстуры не удаляем; в PoE2-прогоне они помечаются skip, добавляется
    PoE2-набор (boot, reference build, item round-trip, trade2, tree/weapon-set).
15. A и B обязательны (решение пользователя 2026-11-23); C — `notSupported`.
16. `plan_leveling`, `create_budget_build`, `check_boss_readiness`, `tools/pinnacle` —
    Tier D: client-данные 0.5 скачиваются; после появления — отдельный этап, не отменяем.
17. Референсный билд — локальный эталон для end-to-end приёмки (см. 3.10); согласовано
    2026-11-23, копия в `builds/2026-11-23_poe2-port/reference/`, в `tests/` не коммитим.

## 9. Что не входит

- Переписывание PoB2 или его патчинг.
- Копирование чужих билдов с poe.ninja как источника истины.
- Обещание «потолка» без полного домена и замеров.
- Правка `AGENTS.md`, `CLAUDE.md`, `.mcp.json` без разрешения (кроме явно согласованных
  пунктов порта).

## 10. Ответы пользователя (2026-11-23)

1. **Планка 2.1:** A и B обязательны в любом случае. C — `notSupported`. D — после
   скачивания client-данных 0.5.
2. **Данные Tier D:** скачиваются; пользователь сообщит, когда готовы. До этого этап D
   не начинаем, но и не отменяем.
3. **Референсный билд:** согласовано 2026-11-23 — используем локально
   `builds/2026-11-23_poe2-port/reference/poe_api_response.json` (SHA256
   `B7502D7181...F5CA9E`), без публикации имени и без коммита в `tests/`.

# `tools/data` — общие снимки и их актуальность

Здесь лежат данные, которые читают скрипты из `tools/`: дерево 3.30, уровни гемов, урон монстров,
справочники трейда, курс валют, снимки пинакл-боссов и шрайнов. **Это снимки, а не «вечные» данные.**
После обновления PoB или смены лиги они устаревают, и скрипт, который их молча прочитал, выдаёт
неверные цифры. Поэтому у каждого файла есть запись в `manifest.json` и проверка перед использованием.

## Правила (обязательны для новых скриптов)

1. **Читать только через `data(name)` / `readData(name)`** из `lib/paths.mjs` (JS) или
   `freshness.verify(name)` из `lib/freshness.py` (Python). Они сверяют файл с `manifest.json`
   и исходниками PoB; устаревший файл — ошибка с командой обновления, а не «примерно те же цифры».
2. **Никаких путей к PoB руками.** `~/Library/Application Support/PathOfBuildingMac/src`,
   `POB_SRC || ...` и `tools/data/...` строкой запрещены: путь к PoB — `lib/pobsrc.mjs`
   (`POB_PATH` из `.mcp.json`; переменные `POB_PATH`/`POB_SRC` переопределяют его), путь к общим
   данным — `data()`.
3. **Писать общий файл** (генератор) можно только через `dataOut(name)`; обычный `data()` на записи
   упадёт, если файл устарел, — это защита от перезаписи «свежим» старым.
4. **Новый общий файл:** запись в реестр (`ENTRIES` / `EXTERNAL` / `SELF_CHECKED`
   в `tools/data/refresh.mjs`) + строка в таблице ниже.
   Если источник — PoB, генератор обязан воспроизводить файл; проверка — `refresh.mjs --verify <группа>`.
5. **Скрипт, который читает исходники PoB напрямую** (не через `data()`), обязан иметь команду
   `check`: сравнить хэши исходников и версию дерева с записанными. Образцы: `pinnacle/pinnacle.mjs check`,
   `shrine/shrine_check.mjs check`. После обновления PoB их `check` входит в `selfcheck`.
6. **Обход только для воспроизведения старых отчётов:** `POB_DATA_ALLOW_STALE=1`. В отчёте
   пишется, что данные были старыми. Для приёмки — `POB_DATA_STRICT=1` (предупреждения становятся ошибкой).

## Команды

```text
node tools/data/refresh.mjs                    # обновить всё, что обновляется автоматически
node tools/data/refresh.mjs tree               # группы: tree gemlevels monster catalog trade rates
node tools/data/refresh.mjs --verify tree      # пересобрать и сравнить с файлами (без записи)
node tools/data/refresh.mjs --dry-run          # показать, что будет записано
node tools/data/refresh.mjs --stamp gem_avail.json campaign_route.json   # после ручного обновления снимка

node tools/audit/data_check.mjs                # таблица OK/STALE/... + pinnacle check + shrine check
node tools/audit/data_check.mjs --strict       # предупреждения тоже FAIL
node tools/audit/selfcheck.mjs                 # то же + (с --build) checklist/points/sockets/cfg_check
```

**После обновления PoB или раз в год:**

```text
node tools/data/refresh.mjs
node tools/audit/data_check.mjs --strict
```

`refresh` сам определяет версию PoB (`manifest.xml`) и дерева (`GameVersions.lua → latestTreeVersion`),
поэтому имя `tree330.json` — стабильный алиас, а содержимое всегда соответствует текущему дереву.
Фактическая версия записана в `manifest.json` (`treeVersion`); при смене дерева проверка падает
до `refresh`.

## Что обновляется автоматически

| Файл | Источник | Генератор |
|---|---|---|
| `tree330.json`, `tree330_stats.json`, `mast330.json` | `TreeData/<версия>/tree.lua` | `refresh.mjs tree` (luajit, `data/gen/dump_*.lua`) |
| `gemlevels.json` | `Data/Gems.lua` + `Data/Skills/*.lua` | `refresh.mjs gemlevels` (`data/gen/gemlevels.mjs`) |
| `monster_dmg.json` | `Data/Misc.lua` (`monsterDamageTable`) | `refresh.mjs monster` (`data/gen/monster_dmg.mjs`) |
| `skill_catalog.json` | `Data/Gems.lua` + `Data/Skills/*.lua` | `refresh.mjs catalog` (`search/skill_catalog.mjs`) |
| `trade_stats.json`, `trade_filters.json` | `/api/trade/data/stats`, `/api/trade/data/filters` | `refresh.mjs trade` |
| `rates.json` | poe.ninja, лига из `POE_LEAGUE` или из прошлого `manifest` | `refresh.mjs rates` |

`rates.json`: `POE_LEAGUE` нужен только при первом обновлении (и при смене лиги); дальше лига
берётся из `manifest.json`, но `refresh` сверяет её со списком `/api/trade/data/leagues` и падает,
если лиги больше нет. Лимит возраста — 7 дней (`ageSeverity: fail`), трейд-справочники — 30 дней.

## Что проверяется своим модулем

| Файл | Проверка |
|---|---|
| `shrines.json` | `node tools/shrine/shrine_check.mjs check` (хэши 18 исходников PoB, `treeVersion`, возраст) |
| `pinnacle/` | `node tools/pinnacle/pinnacle.mjs check` (хэши, 17/17 HP, версия клиента, возраст) |

Их `sync` пересобирает снимок; после `sync` нужно прочитать соответствующий `README.md` и убедиться,
что изменившиеся числа/формулировки объяснены. Автоматически `refresh` их не перезаписывает.

## Что обновляется вручную (внешние снимки)

| Файл | Источник | Обновление |
|---|---|---|
| `gem_avail.json` | exile-leveling (`quests.json`, `gems.json`) | обновить `data/exile-leveling`, пересобрать, затем `refresh.mjs --stamp gem_avail.json` |
| `campaign_route.json` | exile-leveling (`routes/act-*.txt`) | то же, затем `--stamp campaign_route.json` |

У них `maxAgeDays: 365`, `ageSeverity: warn`: через год `data_check` предупредит, но не запретит
работу — источник не обновляется из PoB. Для внешних снимков возраст берётся по `mtime` файла,
поэтому ручная замена файла сразу считается свежей.

## Файлы задачи

Списки кандидатов, `prices_*.json`, `bench_*.json`, `doryani_*.txt` и прочие входные файлы лежат
в папке задачи и **не** входят в `manifest.json`: это входные данные конкретной задачи, а не общий
справочник. Их актуальность (цена лота, срез рынка) проверяет автор задачи; для цен действует
правило 4–20 и `rates.json` (лига/дата). Общий гейт их не трогает, чтобы не блокировать
воспроизведение старых отчётов.

## `manifest.json`

```json
"tree330.json": {
  "type": "pob",                       // pob | network | external | self-checked
  "generatedAt": "2026-11-22T11:39:21.791Z",
  "generator": "node tools/data/refresh.mjs tree",
  "source": ["TreeData/3_30/tree.lua"],
  "sourceSha256": { "TreeData/3_30/tree.lua": "a6c7…" },
  "treeVersion": "3_30",
  "sha256": "3177…"
}
```

Проверка `data(name)`:

- `MISSING` — файла нет → FAIL;
- `STALE` — изменился исходник PoB, пропал исходник или сменилась версия дерева → FAIL;
- `EDITED` — хэш файла не совпадает с записью (ручная правка/старый генератор) → FAIL;
- `OLD` — возраст больше лимита (`network` → FAIL, `external` → WARN);
- `UNVERIFIED` — нет записи в манифесте → WARN в `data()` (первый запуск без манифеста) и FAIL в `data_check`/`--strict`;
- `SELF` — проверяется своим модулем;
- `OK` — всё совпало.

## Проверено 2026-11-22

- `refresh.mjs --verify tree` — 3 файла совпали с PoB побайтово по смыслу: 3468 узлов, все поля и `adj`.
- `gemlevels`: 824/824 гемов, все значения равны прежнему файлу (генератор `data/gen/gemlevels.mjs`).
- `monster_dmg`: 100/100 значений (округление до 2 знаков, как в исходном файле).
- `skill_catalog`: совпал, кроме `generatedAt`.
- `trade_stats` / `trade_filters` / `rates` получены с живых API; курс `divine` обновился 188.2 → 209.1
  (старый файл от 2026-11-19 уже был неверным на ~11%).
- `data_check --strict` — PASS, 0 failures, 0 warnings; `pinnacle check` и `shrine check` — 0/0.

# pinnacle — требования пинакл-боссов 3.30

Инструмент отвечает на вопросы финального отчёта о билде:

- сколько **raw DPS** нужно, чтобы убить босса за 60 / 30 / 15 секунд;
- сколько нужно в **PoB-пресете Pinnacle** и в **PoB-пресете Uber** (это разные числа);
- сколько нужно на **один удар**, чтобы снять первую полосу или весь бой;
- сколько нужно на **бурст 1 с / 2 с**;
- какой **сырой удар** босс наносит (проверка EHP через `MaximumHitTaken`);
- **актуальны ли данные** для установленного клиента и PoB.

Данные — снимок **3.30.0d** из задачи `builds/2026-11-22_pinnacle-boss-db`
(отчёт `REPORT.md`, доказательства `SOURCES.md`). Инструмент не считает билд:
он даёт требования, с которыми сравниваются цифры PoB.

## Быстрый старт

```powershell
cd E:\pobmcp

# список встреч
node tools\pinnacle\pinnacle.mjs list

# карточка босса (base + uber)
node tools\pinnacle\pinnacle.mjs show "shaper"

# только Uber-вариант
node tools\pinnacle\pinnacle.mjs show "uber shaper"

# бурст 1 с / 2 с
node tools\pinnacle\pinnacle.mjs burst "uber maven"

# максимальные удары босса
node tools\pinnacle\pinnacle.mjs ehp "shaper"

# блок для финального отчёта: ваш DPS и ваш MaximumHitTaken
node tools\pinnacle\pinnacle.mjs report "uber shaper" --dps 7000000 --preset pinnacle --max-hit 18000

# проверка актуальности данных
node tools\pinnacle\pinnacle.mjs check
```

На macOS пути те же относительно репозитория: `node tools/pinnacle/pinnacle.mjs …`.

## Команды

| Команда | Что делает |
|---|---|
| `list` | 15 встреч и их варианты (`base`, `uber`) |
| `show <boss>` | HP, нужный raw-урон, DPS 60/30/15, один удар, бурст, максимальный удар, вердикт |
| `burst <boss>` | только бурст 1 с / 2 с в обоих пресетах |
| `ehp <boss>` | все атаки босса: raw-урон, тип, penetration, флаги, источник |
| `report <boss...>` | Markdown-блок для финального отчёта; можно несколько боссов |
| `search <text>` | поиск по всем 470 строкам клиента (имя, id, зона, HP) |
| `check` | актуальность: версия клиента, PoB, хэши, 17/17 HP, возраст |

Опции:

| Опция | Значение |
|---|---|
| `--variant base или uber` | только один вариант |
| `--dps N` | ваш DPS из PoB (для `report`) |
| `--preset pinnacle или uber` | в каком пресете измерен DPS (по умолчанию `pinnacle`) |
| `--max-hit N` | ваш `MaximumHitTaken` из PoB (для `report`) |
| `--client-log <path>` | `Client.txt`, если он не найден автоматически |
| `--strict` | предупреждения в `check` считать ошибкой |
| `--json` | машинный вывод `check` |

Поиск босса понимает id, имя и короткие алиасы: `shaper`, `uber shaper`,
`uber elder` (обычная встреча Uber Elder), `uber uber elder` (её Uber-версия),
`maven`, `exarch`, `eater`, `sirus`, `venarius`/`cortex`, `atziri`, `uber atziri`,
`apex`, `alluring`, `neglect`, `fear`, `dread`, `black star`, `hunger`.

## Как читать цифры

### Два пресета PoB

- **`Guardian/Pinnacle Boss`** — уровень 84, **без** 70% less. Число в этом пресете =
  нужный raw-урон / время.
- **`Uber Pinnacle Boss`** — уровень 85, в пресет **уже внутри** `Monsters take 70% less Damage`
  (`ConfigOptions.lua:2206`: `enemyModList:NewMod("DamageTaken", "MORE", -70, "Boss")`).
  Поэтому его число в **3,33 раза меньше** Pinnacle-пресета.

Нельзя взять «нужный raw-урон» и ещё раз разделить на 0,3: это двойной учёт 70%.
Если вы меряете в Pinnacle-пресете — сравнивайте с колонками Pinnacle; если в Uber —
с колонками Uber. Для Uber в Pinnacle-пресете поставьте `Enemy Level = 85` вручную.
`--preset uber` применим только к Uber-вариантам: для base он печатает `n/a`.

### Что значит «нужный raw-урон»

- обычный босс: `raw HP` — столько урона надо нанести;
- Uber: `raw HP / 0.3` — столько raw-урона надо нанести, потому что 70% уходит в никуда.

`HP raw (min / max)` — сумма фаз в лучшем и худшем случае (хилы/интермиссии).
Для Shaper это 145% и 275% одной полосы; в таблицах DPS используется min, для
«весь бой одним ударом» — max.

### Один удар и бурст

- **`1 удар до фазы`** — полная полоса, а не порог: босс умирает на 0%, а не на 50%.
  Для Uber это `полоса / 0.3` в Pinnacle-пресете; в PoB Uber-пресете — сама полоса.
- **`Весь бой 1 удар`** — сумма всех фаз/хилов (max). Для multi-bar встреч — `—`.
- **Бурст 1 с / 2 с** — `нужный raw-урон всей встречи / окно`; 100% аптайм,
  immunity-окна и перебежки не вычтены. Это арифметика, а не обещание:
  HP-порог срабатывает на хите, а multi-bar встречу нельзя добить одной полосой.

Вердикты:

| Код | Что значит |
|---|---|
| `hp-gated` | фаза на HP-пороге; мультиударный бурст её запустит. Один удар — теоретический минимум, обрезка урона на пороге не проверена |
| `multi-bar` | несколько полос/сущностей; весь бой одним бурстом невозможен |
| `time-gated-unknown` | одна полоса, но есть immunity-фазы; тайминг в вики не указан |
| `single-unverified` | одна полоса, HP-порогов в вики нет; не проверено |

### EHP

`ehp` показывает **сырые** удары босса. Сравнивайте их с PoB `MaximumHitTaken`
для того же типа урона. Это не «одно число EHP»:

- DoT — не удар, его нельзя сравнивать с `MaximumHitTaken`;
- серия из нескольких ударов (Maven Memory Game — 3 удара) требует пережить каждый;
- **смешанный удар** (Sirus Meteor 25/25/25/25) проверяется по каждому компоненту:
  37 067 — это 9 267 физ + 9 267 огонь + 9 267 молния + 9 267 хаос, а не 37 067 в одном типе;
- у части Uber-пресетов PoB нет `UberDamageMultiplier` — их Uber-значение только
  уровень 85, реальный удар может быть выше (см. `REPORT.md`, «Что не проверено»).

## Актуальность данных

`check` проверяет:

1. **Хэши файлов** `tools/data/pinnacle/*` против `meta.json` — данные не подменены.
2. **17/17 exact** в `validation.csv` — формула HP всё ещё совпадает с poedb.
3. **Внутреннюю согласованность**: 15 встреч / 25 вариантов / 25 строк бурста,
   `DPS = damageRequired / T`, `Uber DPS = raw HP / T`.
4. **PoB**: SHA-256 `Data/BossSkills.lua` и `Modules/ConfigOptions.lua` против
   записанных в `meta.json`. Если PoB обновился — цифры пресетов могли измениться.
5. **Клиент**: последняя строка `release/tags/…` в `logs/Client.txt` должна совпадать
   с `3.30.0d`. `Client.txt` ищется по записанному пути, `--client-log`,
   `POE_CLIENT_LOG` и стандартным путям Steam.
6. **`Bundles2/_.index.bin`** не новее снимка данных; если новее — клиент обновился.
7. **Возраст снимка** — предупреждение после 30 дней.

Коды: `OK`, `WARN`, `FAIL`. `FAIL` — код выхода 1. `--strict` делает `WARN` ошибкой.
Если `check` не PASS — цифры в отчёт не идут: сначала обновить данные.
Команда `report` запускает те же проверки и печатает `Data check: PASS/WARN/FAIL` прямо в блоке;
при `FAIL` она всё равно печатает данные, но с предупреждением и кодом выхода 1.

Что `check` **не** может: увидеть скрытый хотфикс без смены версии/индекса,
проверить poedb онлайн, восстановить тайминги immunity-фаз. Это остаётся
«не проверено» и указано в `REPORT.md`.

## Обновление данных

Источник — папка задачи `builds/2026-11-22_pinnacle-boss-db`. Порядок:

```powershell
cd E:\pobmcp\builds\2026-11-22_pinnacle-boss-db
node scripts\parse_client.cjs
node scripts\pob_presets.cjs
node scripts\build_pinnacle.cjs
node scripts\build_attacks.cjs
node scripts\summarize.cjs
node scripts\build_burst.cjs
node scripts\make_tables.cjs
node scripts\inject_tables.cjs
node scripts\check_report.cjs

cd E:\pobmcp
node tools\pinnacle\sync.mjs --from builds/2026-11-22_pinnacle-boss-db
node tools\pinnacle\pinnacle.mjs check
```

`sync.mjs` копирует компактные JSON/CSV в `tools/data/pinnacle/` и пишет `meta.json`
с версией, датой, хэшами и счётчиками. Полные клиентские `.datc64` и `REPORT.md`
остаются в папке задачи — это доказательства.

## Файлы

| Путь | Что |
|---|---|
| `tools/pinnacle/pinnacle.mjs` | CLI: `list`, `show`, `burst`, `ehp`, `report`, `search`, `check` |
| `tools/pinnacle/sync.mjs` | обновление `tools/data/pinnacle/` из папки задачи + `meta.json` |
| `tools/data/pinnacle/meta.json` | версия, дата, хэши, счётчики, пути PoB/клиента |
| `tools/data/pinnacle/pinnacle.json` | 15 встреч × base/uber: HP, фазы, DPS, one-hit |
| `tools/data/pinnacle/burst.json` | бурст 1 с / 2 с + вердикт |
| `tools/data/pinnacle/summary.json` | плоская DPS + EHP таблица |
| `tools/data/pinnacle/attack_table.json` | все атаки: raw, тип, pen, флаги, источник |
| `tools/data/pinnacle/pob_preset_damage.json` | абсолютные значения 10 пресетов PoB |
| `tools/data/pinnacle/pob_boss_skills.json` | извлечённые пресеты `BossSkills.lua` |
| `tools/data/pinnacle/pinnacle_model.json` | фазовые модели (что именно суммируется) |
| `tools/data/pinnacle/validation.csv` | 17 сверок клиент vs poedb (все exact) |
| `tools/data/pinnacle/client_manifest.json` | SHA-256 клиентских таблиц 3.30.0d |
| `tools/data/pinnacle/bosses_all.json` | 470 строк клиента (для `search`) |
| `tools/data/pinnacle/bossbar_only.csv` | 191 настоящий `BossHealthBar=true` |

## Ограничения

- Данные — **3.30.0d**. Другая версия клиента → `check` скажет `FAIL`.
- Immunity-фазы Exarch/Eater/Incarnations/Venarius в DPS не добавлены; таблица —
  нижняя граница, реальное время больше.
- Maven final phase — множитель 3240% inferred по строке `TheMavenEnraged_`;
  вики не даёт число.
- Shaper intermission — диапазон 145–275%; в DPS используется минимум.
- Uber Elder — uptime не учтён; если бьёт только один босс, DPS нужен примерно в 2 раза больше.
- Атаки Elder/Venarius/Incarnations/Black Star/Hunger: точных чисел в вики нет;
  `generic` — автоатака, не скилл и не EHP-цель.
- `1 удар до фазы` — теоретический минимум; обрезка избыточного урона на HP-пороге
  не проверена.

Все цифры и оговорки — в `builds/2026-11-22_pinnacle-boss-db/REPORT.md`.

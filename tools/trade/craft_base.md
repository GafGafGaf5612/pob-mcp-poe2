# `craft_base.mjs` — поиск заготовки под крафт (3.30)

Крайний случай: готовой вещи в бюджете нет или она дороже, а на рынке есть rare с 4–5 нужными
модами и открытым префиксом/суффиксом. Такую вещь можно докрафтить станком (детерминированно)
или, если нужного мода на станке нет, попробовать экзальт — но только после расчёта шансов.

Инструмент не заменяет `band_check.mjs`: `band_check` ищет **похожие готовые вещи**, а этот —
**заготовки с открытым слотом** и считает, что даст станок.

## Запуск

```text
node ../../tools/trade/craft_base.mjs <build.xml> <spec.json>
node ../../tools/trade/craft_base.mjs check
```

`check` обязателен после обновления PoB: он сверяет версию PoB/дерева и sha256
`Data/ModMaster.lua`, `Data/ModExplicit.lua`, `Data/Bases/*.lua` с `craft_data.check.json`.
После осознанного обновления источников:

```text
node tools/trade/craft_base.mjs check --stamp
```

Скрипт читает исходники PoB напрямую (не через `tools/data/`), поэтому без `check` его цифры
не считаются проверенными.

Пример `spec.json`:

```json
{
  "slot": "Body Armour",
  "base": "Majestic Plate",
  "capDiv": 10,
  "open": "prefix",
  "ilvl": 86,
  "keyMods": [
    { "id": "pseudo.pseudo_total_life", "min": 80 },
    { "id": "pseudo.pseudo_total_fire_resistance", "min": 30 }
  ],
  "req": { "str": { "max": 368 }, "int": { "max": 155 } },
  "links": 6,
  "benchGroups": ["IncreasedLife", "FireResistance", "LocalIncreasedArmourAndLife"],
  "exalt": true,
  "limit": 8
}
```

- `slot` — точное имя слота PoB (`Body Armour`, `Helmet`, `Ring 1`, `Weapon 1`, …).
- `base`/`bases` — точная база или несколько баз.
- `open` — `"prefix"`, `"suffix"`, `"any"` или `{"prefix":1,"suffix":1}`.
- `ilvl` — минимум; должен быть не ниже уровня мода станка (например, 80 для +85 жизни).
- `keyMods` — stat id из trade (`search_stats` / `band_check.mjs`); минимумы подбираются 4–20.
- `req` — максимумы атрибутов, которые персонаж реально наденет.
- `links` — для основного 6L; для кольца/амулета/пояса не нужен.
- `benchGroups` — необязательно; по умолчанию берутся дешёвые бюджетные моды.
- `exalt` — считать шансы экзальта для открытого типа.
- `limit` — сколько лотов fetch-ить и симулировать.

Результат пишется в текущую папку задачи:

```text
craft_base_<slot>.json
craft_base_<slot>.md
```

## Что делает

1. Строит trade-запрос:
   - `pseudo_number_of_empty_prefix_mods` или `pseudo_number_of_empty_suffix_mods` (не
     `empty_affix`: он может считать дополнительный influence-слот и не равен объединению
     префикса/суффикса). Для `open: "any"` API не принимает OR-группу
     (`Invalid statgroup type type`), поэтому там `empty_affix` используется только как широкий
     фильтр, а точный слот решается по лоту;
   - `rarity: rare`, `ilvl`, `misc_filters.corrupted/mirrored: false`;
   - `req_filters` по атрибутам;
   - `socket_filters.links`, если задан;
   - `price.max` **без `option`** (Chaos Orb Equivalent, иначе отсекаются лоты в другой валюте).
2. Подбирает фильтры до 4–20 лотов: ослабляет/усиливает `keyMods`, при необходимости опускает
   потолок цены до 20-го лота.
3. Для каждого лота:
   - `parse_item` в PoB; если есть `unparsed` — лот отбрасывается;
   - группы существующих модов определяются по trade-метаданным (`hash` + affix + level), а не
     по числу строк: гибридный мод — один аффикс;
   - база симулируется в слоте;
   - перебираются легальные моды станка: тип слота, `level <= ilvl`, группа не занята, стоимость
     известна; в текст вставляется **max** диапазона, а не среднее;
   - лучший мод выбирается по `ln(DPS'/DPS) + 0.5·ln(EHP'/EHP)`.
4. Если `exalt: true`, считает шансы по группам модов для открытого типа и ожидаемую цену
   `(цена базы + экзальт) / p`. Для влияющих баз шансы **не** моделируются: в пул входят
   influence-моды, и PoB/клиентский пул без `InfluenceTypes` даёт неполную картину.

## Что проверено и где границы

- **4–20 и пустые слоты**: live-тесты Covens 22.11.2026. `empty_prefix/suffix min 1` работают;
  `max: 0` возвращает 0 (не «нет открытых»); `empty_affix` на rare дал 138 против 133 у
  объединения prefix/suffix — поэтому он не используется как замена.
- **Станок = max диапазона**: живой `Glyph Charm` с `+8% to Quality of Socketed Gems` при
  клиентском диапазоне 7–8; PoB через UI поставил бы 50% (`Main.lua:113`), поэтому max
  вписывается вручную.
- **Стоимость станка**: из клиентской `CraftingBenchOptions` (+ `Mods`), не из PoB. В
  `craft_base_lib.mjs` зашиты проверенные строки (жизнь, сопр., ES, броня+жизнь, suppress,
  движение, атрибуты, meta). Для группы без записи `cost` = `unknown`, и по умолчанию такой мод
  не берётся (`allowUnknownCost: true` в spec — если готов проверить цену сам).
- **PoB не судья легальности**: `parse_item` принял `{crafted}+85 to maximum Life` на ilvl 1 и
  `{crafted}+35% Fire Res` при уже имеющейся `+30% Fire Res`. Уровень, группу, лимит аффиксов,
  атрибуты и сокеты проверяет этот инструмент/чек-лист, а не PoB.
- **Fetch 3.30 не отдаёт `prefixes`/`suffixes`/`mods`**: в `extended` только `hashes`, `text`,
  `es`, `base_defence_percentile`; тип `TradeItem.extended.prefixes` в `src/types/tradeTypes.ts`
  устарел. `extended.text` также не содержит `(crafted)` — станок определяется по
  `explicitMods[].domain === "crafted"` / `flags.crafted`.
- **`crafted.*` и `misc_filters.crafted` — не станок**: в 3.30 они ловят рунные/дополнительные
  P0/R3-моды. Поэтому инструмент не использует их для поиска «чистой» базы.
- **Влияние**: фильтра influence в `/api/trade/data/filters` нет; влияющие лоты отсекаются после
  fetch (`item.influences`), если это важно для Eldritch. Влияющая база с 3P/3S может иметь
  `empty_prefix=1` (дополнительный influence-слот); PoB такой слот не моделирует, поэтому
  легальность станка на таком лоте — **не проверено** до теста в игре.
- **Runesmith P0/R3**: trade считает их crafted, PoB парсит как обычные explicit-строки. Они не
  занимают нормальные 3+3 слота, но их лимит с «3 crafted mods» не проверен. Если нужен
  гарантированный станок, берите лот без `domain: crafted`. Если на лоте уже есть crafted-мод,
  инструмент не считает лимит crafted-модов: `crafting` в JSON показывает их число, лимит
  проверяется в игре/на станке.

## Тесты

```text
node --test tools/trade/craft_base_lib.test.mjs
```

Покрыты: max диапазона, стоимость жизни, ilvl/группа/открытый слот, форма trade-запроса
(`stats` массив, нет `option` у цены), вероятности экзальта, нормализация строк, выбор группы
по trade-метаданным (гибриды), разбор Windows-чисел PoB.

## Что инструмент не делает

- не покупает и не меняет билд; `lua_simulate` — только в памяти;
- не заменяет `sockets_check.mjs` и `attr_check.mjs`: после выбора вещи их надо прогнать;
- не считает аптайм флаконов, ману и устойчивость — это отдельные проверки;
- не называет цену «потолком»: он даёт полосу 4–20 и худший/медианный/лучший лот.

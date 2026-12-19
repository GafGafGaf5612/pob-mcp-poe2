# PoB2 parity в MCP: наборы, миньоны, power report, compare, tree conversion

Дата: 2026-12-07. Задача: `builds/2026-12-07_mcp-pob2-parity/`.

## Зачем

MCP уже покрывает основную работу с билдом (дерево, гемы, предметы, конфиг,
статы, импорт/экспорт), но не даёт четыре вещи, которые PoB2 делает из коробки:
наборы, миньоны, power report/breakdown, сравнение билдов и конвертацию версии
дерева. Цель — повторять поведение PoB2, а не изобретать своё.

## Что проверено (headless, до написания кода)

Проба: `probe.lua`, запуск на `builds/2026-11-23_poe2-port/reference/reference.xml`
и `builds/2026-12-05_act1-singletarget/stage2/Raise_Zombie_witch_b3_best.xml`.
Результаты: `probe-ref.json`, `probe-minion.json`, `probe-*.saved.xml`.

- item/skill/config set создаются, переключаются и сохраняются в XML;
- `NewLoadout` создаёт спек и три набора с одним именем, `SyncLoadouts` видит
  loadout, `SetActiveLoadout` переключает все четыре (`probe-ref.json`:
  `loadout = {specId=2, itemSetId=3, skillSetId=3, configSetId=3}`);
- breakdown: 132–153 ключа в `actor.breakdown`, у `Life` 5 строк;
- power report: 3705 узлов, coroutine доходит до `dead` за 2 шага;
- compare: `build.compareTab:ImportBuild(xml, "cmp")` даёт entry с
  `calcsTab.mainOutput`;
- tree conversion: `0_5 → 0_1` создаёт новый спек (2 → 3), активным становится он;
- миньон: `Raise Zombie` даёт `minionList = { RaisedZombie }`,
  `Minion.CombinedDPS = 25.02`, item sets видны.

## Границы

**Делаем:** item/skill/config sets, loadouts, миньоны (выбор миньона, скилла,
stat set, item set, надевание вещи в набор миньона), power report по узлам,
breakdown по ключу, compare-сессию (импорт XML/код, список/выбор/удаление,
сводка, дифф конфигов, копирование предмета/спека), список версий дерева и
конвертацию.

**Не делаем:** party-вкладку, импорт персонажа с аккаунта, экспорт share-кода,
Item DB, undo/redo, крафт/правку модов, управление файлами билдов. Они остаются
в списке непокрытого.

**PoE1:** инструменты не должны падать на PoE1; для PoE1 наборы/лоадауты есть в
PoB1, но проверяем только PoE2. Если метод недоступен, ответ `notSupported`.

## Общее решение

Инструментов будет 8, а не по одному на кнопку PoB2: 150+ инструментов уже
перегружают контекст. Каждый инструмент повторяет группу кнопок PoB2 и имеет
`action`.

1. `pob2_sets` — kind `item|skill|config`, action
   `list|create|copy|rename|delete|select`.
2. `pob2_loadouts` — action `list|create|copy|rename|delete|select`.
3. `pob2_minions` — action
   `options|select|set_skill|set_stat_set|set_item_set|equip_item|remove_item`.
4. `pob2_power_report` — action `list|report`.
5. `pob2_breakdown` — action `list|get`.
6. `pob2_compare` — action
   `import_xml|import_code|list|select|remove|summary|config_diff|copy_item|copy_spec|clear`.
7. `list_tree_versions`.
8. `convert_tree_version`.

Все изменяющие операции работают с загруженным билдом в памяти и сохраняются
только через `lua_save_build`, как в PoB2. Compare-сессия в XML не пишется
(в PoB2 она тоже не сохраняется).

## Семантика по PoB2

**Sets.** Использовать методы PoB2: `NewItemSet`, `CopyItemSet`,
`RenameItemSet`, `DeleteItemSet`, `SetActiveItemSet`; аналогично skill/config.
Удалять последний набор нельзя (PoB2 не даёт). После `select`/`delete` —
пересчёт. `delete` принимает id набора, индекс в order list вычисляется сам.
После create/copy возвращать полный список; `copy_from` по умолчанию активный.

**Loadouts.** Loadout в PoB2 — не отдельная сущность, а совпадение имён спека и
трёх наборов; список строится `build:SyncLoadouts()`. Поэтому:
`list` вызывает `SyncLoadouts` и возвращает имена из `build.loadoutsList`;
`create` — `build:NewLoadout(name)`; `copy` — `build:CopyLoadout(copyFrom,name)`;
`rename` — `build:RenameLoadout(old,new)`; `delete` — `build:DeleteLoadout(name,nextName)`;
`select` — `build:SetActiveLoadout(build:GetLoadoutByName(name))`.

**Minions.** Данные берём ровно как PoB2:
`skillsTab.socketGroupList[mainSocketGroup].displaySkillList[mainActiveSkill]`,
`grantedEffect.minionList` / `minionHasItemSet`, `activeSkill.minion.activeSkillList`,
`srcInstance.skillMinion*`. Выбор пишет и обычные, и `*Calcs` поля (как
`ImportTab`), затем пересчёт. `equip_item` добавляет предмет в набор миньона
через `itemsTab:AddItem(item, true)` + `EquipItemInSet(item, itemSetId)`, не
переключая активный набор. `remove_item` очищает слот набора.
`options` возвращает всё, что показывают выпадающие списки PoB2.

**Power report.** Список статов — `data.powerStatList`. Отчёт повторяет
`CalcsTab:PowerBuilder` + `TreeTab:BuildPowerReportList`: coroutine до `dead`,
только узлы `Normal/Keystone/Notable` без восхождения, `power` и `pathPower`
(на очко), `allocated` отдельным флагом. `limit` — только размер вывода.
Ошибка/таймаут возвращается текстом, а не пустым списком.

**Breakdown.** Читать `calcsTab.calcsEnv.player.breakdown` (или `.minion`).
`list` отдаёт ключи и число строк; `get` — текстовые строки и таблицы, как в
`CalcBreakdownControl:AddBreakdownSection`. Если ключа нет — явная ошибка со
списком доступных.

**Compare.** `ImportBuild(xml,label)` / `ImportFromCode(code)`.
`summary` — ключевые статы primary vs entry и разница; `config_diff` — только
реально различающиеся ключи с подписями из `ConfigOptions`; `copy_item` —
`CopyCompareItemToPrimary(slot, entry, andUse)`; `copy_spec` —
`CopyCompareSpecToPrimary(andUse)`; `clear` — удалить все entry. Пустой список
не считается ошибкой.

**Tree versions.** `treeVersionList`, `treeVersions[v].display`,
`latestTreeVersion`. `convert` — `treeTab:ConvertToVersion(version, remove)`,
`remove=false` сохраняет старый спек, `true` заменяет; после — пересчёт и
список спеков.

## Ошибки и честность

- Неизвестный id/имя/версия — ошибка с допустимым диапазоном.
- Нельзя удалить последний набор/спек — ошибка, как в PoB2.
- Если features нет в PoB2 (например, minion list пуст) — пустой список с
  объяснением, а не выдуманные данные.
- Compare/миньоны не сохраняются автоматически; это пишется в описании tool.
- Power report может быть дорогим: в описании предупреждение, в ответе — время.

## Тесты

- `tests/unit/pob2ParityHandlers.test.ts` — маршрутизация, ошибки, формат
  ответов с фейковым Lua-клиентом.
- `tests/poe2/pob2-parity.mjs` — живой прогон на reference и Raise Zombie:
  создать/скопировать/переименовать/удалить наборы, loadout, выбрать миньона,
  power report, breakdown, compare import/summary/config diff/copy, tree
  conversion; сохранить XML, перезагрузить, проверить наборы и loadout.
- `tools/poe2/tool-parity.mjs` — добавить аргументы новых инструментов.
- `npm run build && npm test && npm run test:poe2` — гейты.

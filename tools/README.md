# tools — общие скрипты для всех билдов

> **Правило:** каждый вывод — замер PoB, симуляция с явной моделью или исходник PoB/клиента 3.30.
> Без доказательства — «не проверено»; такие цифры не идут в отчёт как факт.

Скрипты, которые раньше жили в папках задач (`builds/<дата>_<тема>/`), собраны здесь и работают для любого билда в `builds/`.

## Как запускать

- Запускаем **из папки задачи**: `cd ~/pob-mcp/builds/<папка> && node ../../tools/<раздел>/<скрипт>.mjs <билд.xml> …`.
- Путь к билду — относительно текущей папки (или абсолютный), но внутри `builds/`: `lib/paths.mjs → bn()` переводит его в имя для MCP-сервера.
  Можно читать билд из другой папки (`../2026-…/x.xml`), а писать — только в свою.
- Результаты (`*.json`, `*.log`, новые `*.xml`) пишутся в текущую папку задачи.
- Общие данные (дерево 3_30, мастерства, таблицы гемов, справочники трейда, маршрут кампании, урон монстров,
  снимок пинакл-боссов) — в `data/` (`data(name)` в `lib/paths.mjs`; генераторы — `data/gen/`).
  Курс валют: `rates.json` папки задачи, иначе `data/rates.json`.
- Входные файлы задачи (списки кандидатов, цены, спецификации) лежат в папке задачи и читаются оттуда.
- Главный скилл — тот, что выбран в самом билде (`mainSocketGroup`): `set_main_skill { group_index: "main" }`.
  Связки «Clear» и «Move» находятся по подписи группы.
- Если билд не загрузился, скрипт падает с ошибкой (`lib/pobmcp.mjs`), а не считает пустой билд.
- Python: `python3 ../../tools/<раздел>/<скрипт>.py …`; shell: `../../tools/<раздел>/<скрипт>.sh …`.
- Скрипты рецептов одной задачи (с вписанными именами её файлов) остаются в папке задачи и импортируют модули отсюда.

## Актуальность данных (обязательно)

Общие снимки в `data/` устаревают после обновления PoB или смены лиги. Молча считать на старых данных
нельзя — это не «примерно те же цифры», а неверный вывод.

1. Любой общий файл читается только через `data(name)` / `readData(name)` (`lib/paths.mjs`) или
   `freshness.verify(name)` (`lib/freshness.py`). Они сверяют файл с `data/manifest.json`: хэш файла,
   хэши исходников PoB, версию дерева, возраст. Устарело → скрипт падает с точной командой обновления.
2. Путь к исходникам PoB — только `lib/pobsrc.mjs` (`POB_PATH` из `.mcp.json`). Жёстко прописанный
   `~/Library/Application Support/PathOfBuildingMac/src` — ошибка (на Windows не работает).
3. Новый общий файл: запись в реестр (`ENTRIES` / `EXTERNAL` / `SELF_CHECKED` в `data/refresh.mjs`)
   + строка в `data/README.md`.
4. Скрипт, который читает исходники PoB напрямую, обязан иметь команду `check` (образцы:
   `pinnacle/pinnacle.mjs check`, `shrine/shrine_check.mjs check`).
5. После обновления PoB / раз в год: `node tools/data/refresh.mjs` → `node tools/audit/data_check.mjs --strict`
   → при необходимости `node tools/audit/selfcheck.mjs --build <билд>`. Подробности — `data/README.md`.
6. Обход только для воспроизведения старых отчётов: `POB_DATA_ALLOW_STALE=1` (и это пишется в отчёт).
   Для приёмки — `POB_DATA_STRICT=1`.

## Разделы

### `lib/` — Общие модули (импортируются другими скриптами)

| Скрипт | Что делает | Откуда |
|---|---|---|
| `ail_lib.mjs` | Element-aware hits and ailments on you (shock, freeze, ignite, bleed, corrupted blood) + reflect, for map_run2 / campaign_sim2. | 2026-11-19_leveling |
| `flaskmana.mjs` | Mana two full mana flasks give at the start of a fight: best mana flask base the character can use (PoB Data/Bases/flask.lua), | 2026-11-19_leveling |
| `gemlab.mjs` | helpers: replace the gems of a socket group and measure | 2026-11-19_leveling |
| `geo_clear.mjs` | Geometry of screen clear (PoB does not model it): 24 magic monsters spread evenly around you within the screen (radius 7 m), | 2026-11-19_leveling |
| `freshness.mjs` | Data freshness gate: `verifyData(name)` / `checkData(name)` / `verifyAll()` against `data/manifest.json` and the live PoB sources | новый |
| `freshness.py` | The same gate for Python tools: `verify(name)` | новый |
| `paths.mjs` | bn(file)      PoB build name for the MCP server: a build file given relative to the current folder (or absolute) -> its path relative | новый |
| `pobmcp.mjs` | Minimal stdio MCP client for the project's `pob` server (config from ~/pob-mcp/.mcp.json). | 2026-11-19_leveling |
| `trade_pob.mjs` | PoB-weighted trade search with a price cap, every listing re-checked in the PoB engine. | 2026-11-19_leveling |

### `audit/` — Проверки билда: можно ли надеть, чек-лист, аудит против текущего PoB

| Скрипт | Что делает | Откуда |
|---|---|---|
| `ail_probe.mjs` | Raw PoB outputs relevant to ailments on you and reflect: node ail_probe.mjs <build.xml> <M> [filters...] | 2026-11-19_leveling |
| `attr_check.mjs` | Attribute requirements of every gem / item are met?  node attr_check.mjs <build.xml> ... | 2026-11-19_leveling |
| `audit.mjs` | Checklist audit of one build (stage of the leveling or final) in PoB 2.68.1 + the v2 models (ail_lib.mjs, geo_clear.mjs). | 2026-11-19_leveling |
| `cfg_check.mjs` | Every config name / value the simulators set: does the current PoB accept it?  node cfg_check.mjs | 2026-11-19_leveling |
| `checklist.mjs` | Final checklist per build: resistances, life, attributes, mana pool and sustain (cost/s vs regen + leech). | 2026-11-19_duelist-20m |
| `cost_check.mjs` | Can the main skill be used non-stop? Compare its cost per second with the matching recovery (PoB outputs). | 2026-11-18_ranger-unblinking-eye |
| `data_check.mjs` | Shared data check: every `tools/data` file vs `manifest.json` and the live PoB source, plus the self-checked modules (pinnacle, shrine); `--json`, `--strict`, `--no-modules`. | новый |
| `defstats.mjs` | Key offence/defence numbers for the report.  node defstats.mjs <build.xml> ... | 2026-11-19_duelist-20m |
| `final_validate.mjs` | Final buildability check: PoB validate_build issues, mana/life reservation, attributes. | 2026-11-18_trauma-selfdamage |
| `points_check.mjs` | Passive-point budget vs level + quest books (`Build.lua` acts), plus PoB `EstimatePlayerProgress`: `node points_check.mjs <build.xml> [act]`. Catches trees that PoB accepts but the game cannot allocate. | новый |
| `gem_req.py` | Attribute requirement of every enabled gem in a build (PoB CalcTools.lua:179): | 2026-11-19_leveling |
| `inspect.mjs` | Print the state of a build: info, items, skills, active config, key stats. | 2026-11-19_duelist-20m |
| `key_check.mjs` | Which stat keys the task scripts read actually exist in the current PoB export (a missing key silently reads as 0). | 2026-11-19_leveling |
| `mastery_audit.mjs` | Mastery audit against the current tree (3_30 of PoB 2.68.1): | 2026-11-19_leveling |
| `overcap.mjs` |  | 2026-11-18_ranger-unblinking-eye |
| `res_check.mjs` | Resistances / life / EHP of several builds side by side. | 2026-11-18_ascendancy-check |
| `res_need.mjs` | Resistance the listed slots must supply together: put a blank item of the same base in each, read the deficit to the cap. | 2026-11-19_duelist-20m |
| `ring_deficit.mjs` | How much resistance / life the two ring slots must supply: equip plain Iron Rings in both and read the deficits. | 2026-11-18_ranger-unblinking-eye |
| `selfcheck.mjs` | One command after a PoB / league update: data_check + pinnacle + shrine + `craft_base check`, and with `--build` checklist + points + sockets + cfg_check. | новый |
| `show_flasks.py` | Flasks, pantheon and masteries of a PoB build file: python3 show_flasks.py <build.xml> | 2026-11-19_leveling |
| `show_groups.py` | Socket groups per slot vs the equipped item's sockets (active item set / skill set).  python3 show_groups.py <build.xml> | 2026-11-19_leveling |
| `sockets_check.mjs` | Buildability: gems per slot (enabled socket groups) vs sockets / largest link group of the equipped item. | 2026-11-19_duelist-20m |
| `stats_dump.mjs` | Dump offense stats of a build (optionally filter by regex).  node stats_dump.mjs <build> [regex] | 2026-11-19_duelist-20m |
| `stub_attr_check.mjs` | Attribute check: replace every placeholder rare by the same item without attribute lines, then list unmet requirements. | 2026-11-19_duelist-20m |
| `survive.mjs` | Trauma self-damage timeline (formula: PoB CalcOffence.lua:6097-6108 and poewiki): | 2026-11-18_trauma-selfdamage |
| `weights.mjs` | What a typical roll of each affix is worth to this build (PoB lua_stat_weights), plus ailments check. | 2026-11-19_duelist-20m |
| `wording_check.mjs` | Wording audit: every equipped item (all item sets) of the given builds through PoB's own parser; lists mod lines PoB cannot turn | 2026-11-19_leveling |

### `sim/` — Симуляции: карты, кампания, залп, отражение, клир, защита

| Скрипт | Что делает | Откуда |
|---|---|---|
| `campaign_sim2.mjs` | Campaign simulator v2 = campaign_sim.mjs + ailments on you and an immunity plan by act (ail_lib.mjs). Hits as in v1 (PoB's default | 2026-11-19_leveling |
| `clear360.mjs` | 360 / 130-degree screen-clear check: each candidate gets its own link (skill + greedy supports chosen for the GEOMETRIC screen-clear | 2026-11-19_leveling |
| `clear_bench.mjs` | Pack-clear bench for leveling: each candidate skill gets its own 4-link (skill + greedy 3 supports) on a stage build, | 2026-11-19_leveling |
| `def_levers.mjs` | Defensive levers for a final build (greedy, measured in PoB): utility flasks, auras / guard skills in free sockets, swaps of | 2026-11-19_leveling |
| `final_clear.mjs` | Screen clear for FINAL builds: time to kill 24 magic map monsters spread evenly around you within the screen (radius 7 m), | 2026-11-19_leveling |
| `final_probe.mjs` | Candidate clear skills on a FINAL build (map monsters, not boss): a new group in a given slot, skill alone, raw PoB outputs. | 2026-11-19_leveling |
| `flask_real.mjs` | Realistic flask set: crit-charge prefix (Surgeon's / Doctor's) instead of Alchemist's, so the flasks sustain themselves on a boss. | 2026-11-18_ranger-unblinking-eye |
| `flask_set.mjs` | Final flask set (one evasion suffix only: PoB merges identical magic-flask mods, CalcPerform.lua:1733-1766). | 2026-11-18_ranger-unblinking-eye |
| `map_run2.mjs` | Map run simulator v2 = map_run.mjs + element-aware packs + ailments on you + corrupted blood (ail_lib.mjs). | 2026-11-19_leveling |
| `mk_real.mjs` | Honest config for the Ranger base: every condition without a source in the build is switched off. | 2026-11-19_duelist-20m |
| `mk_shock.mjs` | Honest shock from lua_get_ailments ("Would inflict on the configured enemy: N%") written into the config. | 2026-11-19_duelist-20m |
| `realism.mjs` |  | 2026-11-18_ranger-unblinking-eye |
| `reflect2.mjs` | Reflect v2 (Punishing = physical, Mirrored = elemental, 18% at T16): your damage share by type (enemy-resistance probe, works for | 2026-11-19_leveling |
| `volley2.mjs` | Projectile volley v2: 7 monsters shoot at once, attack projectiles (arrows) and spell projectiles, PER DAMAGE TYPE (v1 used PoB's | 2026-11-19_leveling |
| `zone_sim.mjs` | - удар обычного монстра в PoB только физический (ConfigOptions.lua:2121) — стихии, хаос и сопротивления не видны; | 2026-11-19_leveling |

### `sim/legacy/` — Устаревшие v1 (оставлены для воспроизводимости старых отчётов)

| Скрипт | Что делает | Откуда |
|---|---|---|
| `campaign_sim.mjs` | - удар обычного монстра в PoB только физический (ConfigOptions.lua:2121) — стихии, хаос и сопротивления не видны; | 2026-11-19_leveling |
| `map_run.mjs` | - удар обычного монстра в PoB только физический (ConfigOptions.lua:2121) — стихии, хаос и сопротивления не видны; | 2026-11-19_leveling |
| `reflect_probe.mjs` | - удар обычного монстра в PoB только физический (ConfigOptions.lua:2121) — стихии, хаос и сопротивления не видны; | 2026-11-19_leveling |
| `volley.mjs` | - удар обычного монстра в PoB только физический (ConfigOptions.lua:2121) — стихии, хаос и сопротивления не видны; | 2026-11-19_leveling |

### `tree/` — Дерево пассивок и восхождение

| Скрипт | Что делает | Откуда |
|---|---|---|
| `add_path.mjs` | Add a passive path (+ optional mastery effect) to a build, then save; trimming back is done by trim_tree.mjs with KEEP. | 2026-11-19_duelist-20m |
| `asc_any.mjs` | Generic ascendancy search for any class: every notable set within 8 points for each of the class's ascendancies, measured in PoB. | 2026-11-19_duelist-20m |
| `asc_pick.mjs` | Ascendancy order while leveling: among the final build's ascendancy nodes, the connected set of k points that contains | 2026-11-19_leveling |
| `grow_final.mjs` | Leveling tree = a prefix of the final tree: greedy growth from the current allocation, candidates restricted to the | 2026-11-19_leveling |
| `grow_tree.mjs` | Machine tree builder: greedy growth from the class start, each candidate path/mastery valued by PoB itself. | 2026-11-19_duelist-20m |
| `imm_tree.mjs` | Add immunity / avoidance nodes (path + mastery effects) to a build's tree, then trim the same number of points back: greedy removal | 2026-11-19_leveling |
| `reach.py` | Cost in passive points from a build's tree to the nearest node with each immunity / avoidance stat (BFS over the 3.30 tree). | 2026-11-19_leveling |
| `respec.mjs` | Respec optimizer: trim N weakest points, regrow N best (both valued by PoB), repeat; reports regret cost. | 2026-11-19_duelist-20m |
| `trim_tree.mjs` | Greedy trim: remove N passive points (leaf nodes only, connectivity kept) with the least loss of | 2026-11-19_duelist-20m |

### `items/` — Вещи, флаконы, гемы

| Скрипт | Что делает | Откуда |
|---|---|---|
| `fix_2h.py` | Empty "Weapon 2" when "Weapon 1" holds a staff (PoB's add_item does not clear the offhand for two-handers). | 2026-11-19_leveling |
| `fix_bases.py` | Stub rares (Camp Crown / Camp Grip / Camp Stride) must use a base the character can wear: the highest Evasion base of the slot with | 2026-11-19_leveling |
| `fix_sockets.py` | Move socket groups out of over-filled slots into equipped items with free sockets (active item / skill set). | 2026-11-19_leveling |
| `gem_fit.py` | Lower gem levels to the highest level whose attribute requirement the build meets. | 2026-11-19_leveling |
| `gem_levels.mjs` | Value of corrupted gem levels / quality in the main link (PoB measurement, group 4 = Body Armour 6L). | 2026-11-18_ranger-unblinking-eye |
| `gem_quality.mjs` | Value of 20% quality per gem: set each gem (except the listed keepers) to quality 0 alone and measure DPS / EHP. | 2026-11-19_duelist-20m |
| `imm_variant.py` | Add immunity suffixes to flasks of a build (writes a new file in this folder). | 2026-11-19_leveling |
| `kit.mjs` | Leveling kit for a stage: greedy, each round equips the unique (from the priced candidate list, wearable at this level) | 2026-11-19_leveling |
| `set_q.mjs` | Set gem qualities by name (others untouched) and save:  node set_q.mjs <in.xml> <out.xml> '{"Gem Name":0,...}' | 2026-11-19_duelist-20m |
| `sweep.mjs` | Leveling unique sweep: every unique in PoB's data that the character can wear at its level (max of the unique's | 2026-11-19_leveling |
| `unique_sweep.mjs` | Machine sweep of EVERY unique in PoB's data for each slot of the build: one lua_simulate per item (current variant, | 2026-11-19_duelist-20m |
| `variant_probe.mjs` | Every variant of a unique (by "Selected Variant: N") simulated in a slot.   node variant_probe.mjs <build.xml> <slot> <unique name> [file] | 2026-11-19_duelist-20m |

### `search/` — Поиск скиллов, саппортов и рычагов с нуля

| Скрипт | Что делает | Откуда |
|---|---|---|
| `aura_bench.mjs` | Greedy aura / herald / curse bench: each candidate is its own socket group in a free socket; kept only if | 2026-11-19_duelist-20m |
| `bench_real.mjs` | Greedy 5-support search under the realistic config; condition-granting supports switch their condition on. | 2026-11-18_ranger-unblinking-eye |
| `curse_probe.mjs` | +1 curse: Doedre's Damning in Ring 2 and a self-cast curse in a free Boots socket, next to Sniper's Mark. | 2026-11-18_ranger-unblinking-eye |
| `dory_bench.mjs` | Lightning skills with The Annihilating Light, with and without Doryani's Prototype (body), empty tree, 3 typical supports. | 2026-11-19_duelist-20m |
| `dory_links.mjs` | Honest links: Doryani's 6L (all 6 gems) vs 5L (best 5-gem subset), sustained DPS.   node dory_links.mjs <build.xml> | 2026-11-19_duelist-20m |
| `elem_bench.mjs` | Stage-1 bench of elemental spells/traps/mines/brands with The Annihilating Light on an empty-tree skeleton: | 2026-11-19_duelist-20m |
| `lever_search.mjs` | Greedy lever search: each lever swaps real listings / adds a gem group; every step re-measures all remaining levers | 2026-11-19_duelist-20m |
| `mine_skills.py` | Mechanic mining: active skills whose own stats contain multiplicative scalers. Output: mine_skills.json + printed digest. | 2026-11-19_duelist-20m |
| `proto.sh` | Prototype pipeline: init -> supports -> grow tree from scratch -> ascendancy -> supports again -> checklist. | 2026-11-19_duelist-20m |
| `proto_init.mjs` | Prototype skeleton: new L90 character, honest placeholder gear (life + resistances, no attributes), Tabula Rasa 6L, | 2026-11-19_duelist-20m |
| `proto_totem.sh` | Totem prototype: like proto.sh, but Spell Totem is forced and DPS is multiplied by the totem limit (PoB shows one totem). | 2026-11-19_duelist-20m |
| `skill_bench.mjs` | Machine benchmark: every staff-usable attack in the Slayer's main 6L, then greedy support search for the best ones. | 2026-11-18_ranger-unblinking-eye |
| `support_opt.mjs` | Main-skill support re-optimisation on the current build: drop listed aura groups, then greedy 5 supports for | 2026-11-19_duelist-20m |
| `wand_bench.mjs` | Wand skill bench under the honest config. | 2026-11-18_ranger-unblinking-eye |

### `trade/` — Трейд (только с сессией пользователя, строго последовательно)

| Скрипт | Что делает | Откуда |
|---|---|---|
| `assemble_band.mjs` | Assemble the build from 4–20 bands: in every slot equip the worst / median / best listing of its band, measure, save. | 2026-11-19_duelist-20m |
| `band_check.mjs` | Rule 4–20 (~/pob-mcp/AGENTS.md): for each item of the build find trade filters that leave 4–20 listings, | 2026-11-19_duelist-20m |
| `craft_base.mjs` | Крайний случай: find a rare craft base with 4–5 key mods + an open prefix/suffix, then re-check every listing in PoB and finish it with the deterministic 3.30 bench (max roll, cost, ilvl/group/req checks); optional exalt odds. `check` verifies the PoB data files. | новый |
| `craft_base_lib.mjs` | Pure helpers for `craft_base.mjs` (bench max text, costs, legality, trade query, exalt probabilities); tests: `node --test tools/trade/craft_base_lib.test.mjs`. | новый |
| `craft_data.lua` | Dump PoB 3.30 `Data/ModMaster.lua`, `Data/ModExplicit.lua` and `Data/Bases/*.lua` for `craft_base.mjs`; no PoB process, no writes. | новый |
| `craft_data.check.json` | Записанные PoB/дерево + sha256 `ModMaster.lua`, `ModExplicit.lua`, `Bases/*.lua`; `craft_base.mjs check` падает после обновления, пока не сделан `check --stamp`. | новый |
| `craft_base.md` | Спецификация `craft_base.mjs`, проверенные стоимости/уровни станка, границы (influence-слот, Runesmith, fetch без prefixes/suffixes). | новый |
| `gear_knapsack.mjs` | Budget-constrained greedy gear fit: repeatedly buy the listing with the best (gain / price), equip it for real, re-evaluate. | 2026-11-18_ranger-unblinking-eye |
| `pick_ref.mjs` | Pick the reference listing for a slot by gain = ln(DPS'/DPS) + w·ln(EHP'/EHP) (full PoB simulate, EHP included). | 2026-11-18_trauma-selfdamage |
| `price_named.mjs` | "Piece" items (uniques, gems, magic flasks): cheapest-first search, price = 4th cheapest listing (rule 4–20). | 2026-11-19_leveling |
| `trade_meta.mjs` | Fetch trade filter metadata (categories, filter keys) once; saved to trade_filters.json. | 2026-11-18_ranger-unblinking-eye |
| `trade_named.mjs` | Cheapest-first searches for named items / exact mods, each listing simulated in the PoB build. | 2026-11-18_ranger-unblinking-eye |

### `leveling/` — Прокачка: этапы, гемы по уровням, гайд в одном PoB-файле

| Скрипт | Что делает | Откуда |
|---|---|---|
| `add_groups.mjs` | Add clear / movement socket groups to stage builds (gem levels by character level); optionally replace the main group. | 2026-11-19_leveling |
| `bandit_sim.mjs` | Bandit choice under the zone scenario (monsters L+5): run speed and hits to die (normal / Boss config) for Kill all, Kraityn, Alira. | 2026-11-19_leveling |
| `from_final.mjs` | Late leveling stage built from the final build: same gems and config, character level lowered, every gem at the level the | 2026-11-19_leveling |
| `gem_opt.mjs` | Leveling gem choice for a stage: greedy supports for the main group from the gems the character can have at this point, | 2026-11-19_leveling |
| `meas.mjs` | Measure a leveling stage: damage, hit, speed, defence, resource sustain, attribute deficit, time to kill campaign monsters. | 2026-11-19_leveling |
| `merge_guide.py` | One PoB file per character with every leveling stage as a named tree spec, item set and skill set. | 2026-11-19_leveling |
| `mkpool.py` | Gem pools per class and stage from gem_avail.json (earliest quest/vendor offer incl. Lilly Roth in act 3). | 2026-11-19_leveling |
| `run_stage.sh` | One leveling stage: build -> gems -> ascendancy -> tree prefix of the final tree -> gems again -> measure. | 2026-11-19_leveling |
| `set_clear.mjs` | Set the "Clear" link of stage builds to the chosen 360/130-degree clear (gem levels by character level); adds the group if missing. | 2026-11-19_leveling |
| `speed_probe.mjs` | Bandit choice and speed nodes for leveling: Kill all (+1 point) vs Alira (+15% res) vs Kraityn (+8% MS) vs Oak (+40 life); | 2026-11-19_leveling |
| `stage.mjs` | Leveling stage builder: a fresh character at a campaign level, typical campaign rares (life + resistances scaled to | 2026-11-19_leveling |
| `swap_clear.mjs` | Replace the gems of the group labelled "Clear" in a build and save under a new name. | 2026-11-19_leveling |

### `pinnacle/` — Требования пинакл-боссов 3.30 (DPS, бурст, EHP)

| Скрипт | Что делает | Откуда |
|---|---|---|
| `pinnacle.mjs` | `list` / `show` / `burst` / `ehp` / `report` / `search` / `check`: HP, нужный raw DPS 60/30/15 с, один удар, бурст 1/2 с, максимальные удары босса и проверка актуальности данных. | 2026-11-22_pinnacle-boss-db |
| `sync.mjs` | Копирует снимок из папки задачи в `data/pinnacle/` и пишет `meta.json` (версия, дата, хэши, счётчики). | 2026-11-22_pinnacle-boss-db |

Подробности, формулы и ограничения — `pinnacle/README.md`. В финальном отчёте о билде требования берём только отсюда;
`pinnacle.mjs check` обязателен (версия клиента, PoB, 17/17 HP, возраст снимка).

### `shrine/` — Шрайны 3.30: механика, источники, проверка актуальности

| Скрипт | Что делает | Откуда |
|---|---|---|
| `shrine_check.mjs` | `list` / `show` / `calc` / `sources` / `sync` / `check` / `probe`: 25 player-шрайнов, формула `ShrineBuffEffect + BuffEffectOnSelf`, все предметы/скиллы/восхождения, сравнение с `data/shrines.json` и живая проверка `parse_item`. | 2026-11-22_shrines |

Подробности, таблицы и ограничения — `shrine/README.md`. `check` обязателен после обновления PoB;
`probe` проверяет парсер предметов (The Gull duration, Covetous Dark, Golden Charlatan, Viscera).

### `client/` — декомпилированные таблицы клиента 3.30 (крайний случай)

| Скрипт | Что делает | Откуда |
|---|---|---|
| `client_probe.mjs` | `check` / `monster` / `freeze` / `pin` / `mod` / `stat` / `buff` / `tags`: читает `MonsterVarieties`, `DefaultMonsterStats`, `MonsterMapBossDifficulty`, `MonsterMapDifficulty`, `WorldAreas`, `Mods`, `BuffDefinitions`, `Tags` и JSON-таблицы скиллов. Считает ailment threshold, нужный холодный удар для 0.3/1/3 с, проверяет freeze cap (`4713` = 50% action speed, `13467` = no slowdown) и pin (`no_movement_speed` / `rain_of_arrows_pin`). | новый |

Подробности, формулы, версии и ограничения — `client/README.md`. `check` обязателен:
без совпадения якорей вывод — «не проверено». Это **крайний случай**, когда PoB и
`tools/data/` не отвечают на вопрос; таблицы 3.29 и 3.30 не смешивать.

### `data/` — Общие данные и их обновление

| Скрипт | Что делает | Откуда |
|---|---|---|
| `refresh.mjs` | Rebuilds the auto-refreshable snapshots (tree, gemlevels, monster_dmg, skill_catalog, trade dictionaries, rates) and rewrites `manifest.json`; `--verify`, `--dry-run`, `--stamp` for external snapshots. | новый |
| `manifest.json` | Per-file provenance: source paths and their sha256 at build time, tree version, generator, age limit. Written only by `refresh.mjs`. | новый |

Правила и таблица источников — `data/README.md`.

### `data/gen/` — Генераторы данных из исходников PoB

| Скрипт | Что делает | Откуда |
|---|---|---|
| `dump_mast.lua` |  | 2026-11-19_leveling |
| `dump_tree.lua` |  | 2026-11-19_leveling |
| `dump_tree_stats.lua` | Dump every passive node with its stats: luajit dump_tree_stats.lua <tree.lua> > tree330_stats.json | 2026-11-19_leveling |
| `node_stats.lua` |  | 2026-11-18_ranger-unblinking-eye |
| `gemlevels.mjs` | Gem name -> gem level -> character level requirement from `Data/Gems.lua` + `Data/Skills/*.lua` (824/824 verified). | новый |
| `monster_dmg.mjs` | `data.monsterDamageTable` from `Data/Misc.lua` (100 values, two decimals). | новый |

## Данные (`data/`)

Все общие файлы проверяются перед чтением через `data()` / `readData()`; устаревший файл — ошибка.
Обновление — `node tools/data/refresh.mjs [группа]`, проверка — `node tools/audit/data_check.mjs`.

| Файл | Что | Обновление / проверка |
|---|---|---|
| `tree330.json`, `mast330.json` | узлы дерева (соседи, классы) и мастерства; содержимое всегда соответствует `latestTreeVersion`, имя файла — стабильный алиас | `refresh.mjs tree` (luajit `gen/dump_tree.lua`, `gen/dump_mast.lua`) |
| `tree330_stats.json` | узлы со статами, группами и эффектами мастерств | `refresh.mjs tree` |
| `monster_dmg.json` | `data.monsterDamageTable` PoB (урон монстра по уровню) | `refresh.mjs monster` |
| `gemlevels.json` | уровень требования гемов (гем → уровень гема → уровень персонажа) | `refresh.mjs gemlevels` |
| `skill_catalog.json` | каталог основных скиллов из PoB | `refresh.mjs catalog` |
| `gem_avail.json` | гемы по классам и актам (exile-leveling) | внешний снимок: обновить вручную, затем `refresh.mjs --stamp gem_avail.json` |
| `campaign_route.json`, `exile-leveling/` | маршрут кампании акты 1–10 и исходники exile-leveling | внешний снимок: обновить вручную, затем `--stamp campaign_route.json` |
| `trade_stats.json`, `trade_filters.json` | справочники трейда | `refresh.mjs trade` (`/api/trade/data/stats`, `/filters`, лимит 30 дней) |
| `rates.json` | курс валют (лига из `POE_LEAGUE` при первом обновлении, дальше из `manifest.json`; лимит 7 дней) | `refresh.mjs rates` |
| `pinnacle/` | снимок пинакл-боссов 3.30.0d: 15 встреч × base/uber, бурст, атаки, 470 строк клиента; `meta.json` с версией/хэшами | `pinnacle/sync.mjs --from builds/2026-11-22_pinnacle-boss-db`; затем `pinnacle.mjs check` |
| `shrines.json` | снимок механики шрайнов 3.30: 25 флагов/эффектов, 6 уников + Viscera, 29 mod id, Guardian-узлы, скиллы, Crucible/Vestigial, хэши исходников | `shrine/shrine_check.mjs sync`; затем `shrine_check.mjs check` |
| `manifest.json` | провенанс всех файлов: источники, хэши, версия дерева, генератор, возраст | пишется только `refresh.mjs`; `data_check.mjs` читает |

После обновления PoB: `node tools/data/refresh.mjs` → `node tools/audit/data_check.mjs --strict`;
проверить `audit/cfg_check.mjs`, `audit/key_check.mjs` на опорном билде и `audit/selfcheck.mjs --build <билд>`.
Версию дерева `refresh` определяет сам (`GameVersions.lua`), переименовывать файлы не нужно.

Происхождение каждого скрипта — `PROVENANCE.json` (из какой папки задачи взята версия). Оригиналы в папках задач не тронуты
(кроме `2026-11-19_leveling`, откуда скрипты перенесены; их бэкап — `builds/2026-11-19_leveling/backup/2026-11-20_tools/`).

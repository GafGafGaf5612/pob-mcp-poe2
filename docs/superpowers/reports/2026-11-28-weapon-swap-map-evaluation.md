# Оценка weapon-swap билда по карте: `evaluate_map` (PoE2 0.5)

Дата: 2026-11-28. Ветка: `feat/weapon-swap-map-eval`.
Игра: **PoE2 0.5.5h**, PoB2 Community **0.23.1**.
Фикстура: `builds/2026-11-28_weapon-set-eval/sticky-oil.xml`.
Спецификация: `docs/superpowers/specs/2026-11-28-weapon-swap-map-evaluation-design.md`.
План: `docs/superpowers/plans/2026-11-28-weapon-swap-map-evaluation.md`.
Сырой результат: `builds/2026-11-28_weapon-set-eval/map-evaluation.json`.

## 1. Что добавлено

- Lua: `set_weapon_set`, `set_skill_slot`, `measure_weapon_sets`.
  `measure_weapon_sets` снимает снапшот, меряет каждую группу в каждом сете
  и восстанавливает билд; `restored=true` только после сверки статистики.
- TypeScript: `weaponSetService`, `poe2MapData`, `mapModel`, `ehpScenarios`,
  `crossSetEffects`, `mapEvaluationService`.
- MCP-инструмент `evaluate_map` (PoE2-only) + handler и схема.
  Схема лежит в `getLuaToolSchemas()`, поэтому попадает и в `allToolSchemas()`,
  и в список инструментов при включённом Lua; отдельная правка `src/index.ts`
  не нужна.
- Live-гейты: `tests/poe2/weapon-set-actions.mjs`,
  `tests/poe2/weapon-set-measure.mjs`, `tests/poe2/map-evaluation.mjs`.
- Юнит-тесты: 18 в `mapEvaluationService`, 9 в `crossSetEffects`,
  8 в `ehpScenarios`, 15 в `mapModel`, 12 в `weaponSetService`, 1 в handler.

## 2. Формула и гейты

Три непересекающиеся оси, чтобы DPS босса не считался дважды:

```
S = 1/3 * ln(DPS_boss / DPS_ref)
  + 1/3 * ln(R_score)
  + 1/3 * ln(T_clear_ref / T_clear)

R_score = min(EHP_margin, r_sat)
T_map   = T_clear + T_boss
```

- `DPS_boss` — пинакл-босс (`enemyIsBoss: "Pinnacle"`, `enemyLevel = max(82, level)`),
  `DPS_ref = HP_boss / target_boss_seconds`.
- `T_clear` — карта без босса: движение + паки + редкие + swap'ы клира.
- `T_map` и stress test **не входят** в балл: они reported и gated.
- `EHP_margin` — минимум по фазово-релевантным сценариям (клир-сет, боссовый
  сет, окно swap'а) при пороге `1 + ehp_buffer`.
- `k* = EHP_margin / (1 + ehp_buffer)`: `< 1.0` — fail, `[1.0, 1.3)` — risk,
  `>= 1.3` — pass. Это stress test, а не второй гейт.
- Неизвестный сценарий → `risk`, никогда не `pass`.
- Minion/totem/brand/trigger в v1 не считаются уроном игрока: группа попадает
  в `not_modeled`, а если это единственная боевая группа — verdict `fail`.
- Матрица риска теперь содержит фазу в имени сценария:
  `clear:hit_physical`, `boss_slam:hit_physical`, `target:volley` и т.д.

## 3. Live-гейт на `sticky-oil.xml`

```
verdict        fail
score          2.012
T_clear        6.65 min
T_map          6.71 min
T_move         243.49 s
T_packs        123.98 s
T_rares        31.60 s
T_boss         3.30 s
T_swaps        0 s
T_utility      0 s
DPS_boss       910,768
DPS_map_boss   587,035
EHP_margin     3.51
R_score        2.00 (r_sat = 2)
k*             2.923 (порог 1.2) — pass
swap           250 ms (fallback; WeaponSwapSpeed = 0)
```

Гейты:

| Гейт | Статус | Детали |
|---|---|---|
| `ehp` | pass | минимальный фазовый запас 3.51 против 1.2 |
| `boss_kill` | pass | картовый босс 3.30 с против 10 с |
| `pinnacle_kill` | pass | 0.16 с против 30 с |
| `map_time` | pass | 6.71 мин против 16 мин |
| `sustain` | **fail** | clear и boss: мана 0/825, мана/с 398 против 98.3 |
| `volley` | pass | 331.05 удара против 7 |

Почему `sustain` провален: авто-политика выбрала клир-скиллом **Flameblast**
(группа 11, 1.48 млн DPS в клир-конфиге). Это каналируемый скилл: PoB2 отдаёт
`Speed = 0.0997` (10.03 с полного канала) и `ManaPerSecondCost = 398` при
`ManaRegenRecovery = 98.3`. Гейт по дизайну считает только реген и лич;
мана-фляконы, Mana Remnants и восстановление при убийстве не учитываются —
это записано в `not_modeled`. Поэтому `fail` — честный вердикт модели, а не
утверждение, что билд нельзя играть.

Разбор сетов:

| Сет | Предметы | DPS босса (до проклятия) | EHP margin |
|---|---|---|---|
| 1 | Havoc Goad, Ashen Staff | 747,378 | 64.42 |
| 2 | Vortex Core, Siege Crossbow | 17,257 | 16.10 |

Ротация целиком в сете 1, поэтому `T_swaps = 0`: менять сет на кроссбоу с
17 тыс. DPS невыгодно. Это не ошибка модели, а результат авто-политики.

Кросс-сет эффекты:

- `Blasphemy, Elemental Weakness` распознан как проклятие по `IsBlasphemy`
  (не по имени скилла) и даёт −20 к огню/холоду/молнии. После перезамера
  `DPS_boss` вырос с 747,378 до 910,768 (+21.9%).
- DoT не переносится: Tornado — клир-группа, которая в боссовой ротации не
  кастуется; учитывать её DoT было бы завышением.
- Остальные баффы (Virtuous Barrier, Arctic Armour, Mana Remnants, Infernal Cry)
  перечислены как неучтённые.

## 4. Допущения и что не смоделировано

Допущения (полный список — в JSON):

- `T_map` — оценка модели, а не замер времени карты; сравнивать варианты,
  а не абсолютные минуты.
- Базовая скорость бега 3.7 м/с; скилл перемещения даёт +0.5 м/с.
- 12 паков × 8 монстров, 3 редких, 1600 единиц пути.
- Шесть T3-модов по среднему роллу: Fecund 45% life, Savage 24% damage,
  Resistant 40/25, Titan's 35% boss life, Burning 100% phys as fire,
  Buffered 45% life as ES.
- HP картового босса — медианные 250% `LifeMultiplier`; удар — PoB2 `Boss`
  preset (`monsterDamage × 1.5 × 4 / 4.4`).
- Слэм — `bossHit × 2.0`; DoT — `monsterHit × 0.1` в секунду в течение 2 с.
- Окно переноса DoT — 4 с.
- Exposure/curse — фиксированные −20% сопротивления; generic curse
  применяется только к огню/холоду/молнии (у PoB2 нет `enemyPhysicalResist`).
- `boss = clear fallback`: в билде нет отдельной боссовой группы, поэтому
  Flameblast используется и на боссе.

`not_modeled`:

- базовые сопротивления монстров не декодированы; используются дефолты PoB2
  и мод Resistant;
- сопротивления конкретного босса не декодированы; используются пресеты PoB2;
- кровотечение на игроке не моделируется;
- Buffered ES считается частью эффективного пула жизни;
- гейт устойчивости считает только реген и лич; фляконы, remnants,
  on-kill и on-hit восстановление не учитываются;
- баффы боссовой ротации: Virtuous Barrier, Arctic Armour, Mana Remnants,
  Infernal Cry.

## 5. Проверки

Выполнено:

- `npm.cmd run build` — PASS.
- `node tests/poe2/weapon-set-actions.mjs` — PASS,
  `set1 Life 4075 / EHP 83813.07`, `set2 Life 4047 / EHP 83291.57`.
- `node tests/poe2/weapon-set-measure.mjs` — PASS,
  `groups=14 weaponTypes={"1":["Staff"],"2":["Crossbow"]} restored=true`.
- `node tests/poe2/map-evaluation.mjs` — PASS (структурный гейт),
  вердикт `fail` только из-за `sustain`.
- Реальный MCP-путь (stdio, `initialize` → `tools/list` → `tools/call`):
  `evaluate_map` есть в списке (107 инструментов), вызов с
  `build_name: 2026-11-28_weapon-set-eval/sticky-oil.xml` вернул тот же
  `verdict=fail`, `score=2.012` и все секции отчёта. Через тот же router
  прошли `set_weapon_set` (сет 2 → сет 1) и `set_skill_slot`
  (`Weapon 1` → `(none)`).
- Юнит-тесты затронутых сервисов: 30/30 PASS
  (`mapEvaluationService` 19, `crossSetEffects` 10, handler 1).

Полный `npm.cmd run test:unit` на этой машине: 604 passed, 11 failed в 5
наборах. Это не регрессия этой задачи: падают проверки форматирования чисел
(`simulateHandler` ожидает `5,000`, а Windows-локаль печатает `5.000`), плюс
зависящие от них handler-тесты. Файлы этих тестов не менялись.

`node tools/poe2/points_check.mjs builds/2026-11-23_poe2-port/reference/reference.xml`
падает с `needs level 94, build is 93` — это состояние чужой фикстуры
reference-билда, к `evaluate_map` отношения не имеет. Не исправлялось.

## 6. Ограничения v1

- Абсолютные минуты — оценка; решение принимается по сравнению вариантов.
- Каналируемый клир-скилл считается по полному каналу (10.03 с у Flameblast),
  поэтому `T_clear` консервативен.
- Форма клира — приближение: радиус/снаряды/цепочки, без реальной геометрии.
- Моды карты 7+ не моделируются; при `map_mods < 6` всё равно применяется
  консервативный профиль шести модов.
- HP пинакла берётся одной полосой из `tools/poe2/pinnacle.mjs`; повторные
  фазы, если они есть, не суммируются.
- Порча/DoT на игроке, отражение и ailment'ы на игроке в v1 не входят в EHP.

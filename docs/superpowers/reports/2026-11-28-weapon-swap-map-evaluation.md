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
  Отклонённый `config` тоже восстанавливает снапшот, а не оставляет
  полуприменённые ключи.
- TypeScript: `weaponSetService`, `poe2MapData`, `mapModel`, `ehpScenarios`,
  `crossSetEffects`, `mapEvaluationService`.
- MCP-инструмент `evaluate_map` (PoE2-only) + handler и схема.
  Схема лежит в `getLuaToolSchemas()`, поэтому попадает и в `allToolSchemas()`,
  и в список инструментов при включённом Lua.
- В отчёте есть `applied_effects` и `risk_flags`, а `risk_matrix` содержит
  состояния `A` и `B` для клира, босса и слэма, плюс окно swap'а.
- Live-гейты: `tests/poe2/weapon-set-actions.mjs`,
  `tests/poe2/weapon-set-measure.mjs`, `tests/poe2/map-evaluation.mjs`.
- Юнит-тесты: 78 в шести файлах (`mapModel`, `ehpScenarios`,
  `crossSetEffects`, `mapEvaluationService`, `mapEvaluationHandler`,
  `weaponSetService`).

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
- Неизвестный сценарий → `risk`, никогда не `pass`: положительный входящий
  урон без `MaximumHitTaken`/`DotEHP` даёт `risk`-клетку и флаг, а не ноль.
- Minion/totem/brand/trigger в v1 не считаются уроном игрока: группа попадает
  в `not_modeled`, а если это единственная боевая группа — verdict `fail`.
- Матрица риска: `clear:*`, `boss:*`, `boss_slam:*`, `target:*`,
  `target_slam:*` для `A`/`B`, плюс `swap`; шок/заморозка вынесены в
  `risk_flags`.

## 3. Live-гейт на `sticky-oil.xml`

```
verdict        fail
score          n/a (formula-only 1.946; hidden because a hard gate fails)
T_clear        6.65 min
T_map          6.71 min
T_move         243.49 s
T_packs        123.98 s
T_rares        31.60 s
T_boss         3.30 s
T_swaps        0 s
T_utility      0 s
DPS_boss       747,378
DPS_map_boss   587,035
EHP_margin     3.51
R_score        2.00 (r_sat = 2)
k*             2.923 (порог 1.2) — pass
swap           250 ms (fallback; WeaponSwapSpeed = 0)
risk_flags     shock_risk
applied_effects curse
```

Гейты:

| Гейт | Статус | Детали |
|---|---|---|
| `ehp` | pass | минимальный фазовый запас 3.51 против 1.2 |
| `boss_kill` | pass | картовый босс 3.30 с против 10 с |
| `pinnacle_kill` | pass | 0.20 с против 30 с |
| `map_time` | pass | 6.71 мин против 16 мин |
| `sustain` | **fail** | clear и boss: мана 0/825, мана/с 398 против 98.3 |
| `volley` | pass | clear 331.05 / boss 331.05 удара против 7 |

Почему `sustain` провален: авто-политика выбрала клир-скиллом **Flameblast**
(группа 11, 1.145 млн DPS в клир-конфиге). Это каналируемый скилл: PoB2 отдаёт
`Speed = 0.0997` (10.03 с полного канала) и `ManaPerSecondCost = 398` при
`ManaRegenRecovery = 98.3`. Гейт по дизайну считает только реген и лич;
мана-фляконы, Mana Remnants и восстановление при убийстве не учитываются —
это записано в `not_modeled`. Поэтому `fail` — честный вердикт модели, а не
утверждение, что билд нельзя играть.

Даже если бы `sustain` прошёл, вердикт был бы `risk` из-за `shock_risk`:
у фикстуры `ShockAvoidChance = 0`.

Разбор сетов (собственный запас каждого сета, не чужой):

| Сет | Предметы | Лучший DPS сета | EHP margin |
|---|---|---|---|
| 1 | Havoc Goad, Ashen Staff | 747,378 | 3.51 |
| 2 | Vortex Core, Siege Crossbow | 1,084 | 3.49 |

Ротация целиком в сете 1; модель считает, что карта начинается в клир-сете,
поэтому `T_swaps = 0`. Кроссбоу с 1,084 DPS не стоит swap'а.

Кросс-сет эффекты:

- `Blasphemy, Elemental Weakness` — включённая аура; PoB2 **уже** применяет её
  к измеренному `CombinedDPS`. Проверка на фикстуре: с группой 747,377.83,
  с выключенной группой 434,708.58 (`ratio 1.7193`). Поэтому в v1 никакой
  дополнительный −20 к сопротивлению не добавляется — иначе двойной счёт.
  `applied_effects` показывает `curse`, `resistanceDelta = 0`.
- DoT не переносится: Tornado — клир-группа, которая в боссовой ротации не
  кастуется; учитывать её DoT было бы завышением. DoT другой боссовой группы
  учитывается вместе со временем каста и swap'ом.
- `Oil Grenade` создаёт ground effect, но у группы нет видимого DoT/длительности
  → она в `not_modeled`, а не тихо игнорируется.
- `Cast on Dodge, Tornado` — meta/trigger-группа; она в `not_modeled`.
- Остальные баффы (Virtuous Barrier, Arctic Armour, Mana Remnants, Infernal Cry)
  перечислены как неучтённые.

Альтернатива по политике: `Firebolt` (группа 14) в том же клир-конфиге даёт
335,052 DPS при `Speed = 1.778` и `ManaPerSecondCost = 0`; с
`policy.clear_group = 14` (и отдельной боссовой группой, если нужно) `sustain`
проходит, а `T_clear` падает примерно до 4.4 мин. Это не результат
авто-политики, а явный выбор другого клир-скилла; 4.4 мин — оценка модели,
а не отдельный прогон `policy.clear_group` (замеренные входы — в JSON).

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
- Слэм — `bossHit × 2.0`; DoT — `monsterHit × 0.1` в секунду в течение 2 с;
  окно переноса DoT — 4 с.
- Карта начинается в клир-сете; Titan's 70% increased AoE не моделируется.
- Нет симуляции смертей: EHP-гейты — прокси выживания.
- Авто-клир — самый высокий DPS в клир-конфиге; другой скилл задаётся
  `policy.clear_group`.
- Пинакл меряется на 82 уровне, а `DPS_ref` использует HP встречи
  (консервативно); удар целевого босса — обычный удар монстра, не скилл.
- Залп использует урон врага из клир-конфига для обоих сетов.

`not_modeled`:

- базовые сопротивления монстров не декодированы; используются дефолты PoB2
  и мод Resistant;
- сопротивления конкретного босса не декодированы; используются пресеты PoB2;
- кровотечение на игроке не моделируется;
- Buffered ES считается частью эффективного пула жизни;
- гейт устойчивости считает только реген и лич; фляконы, remnants,
  on-kill и on-hit восстановление не учитываются;
- сопротивления на капе, требования атрибутов, сокеты/линки и симуляция
  смертей не проверяются `evaluate_map` v1 (для этого есть отдельные
  инструменты);
- DoT-перенос использует только `IgniteDuration`; длительности poison/bleed
  не измеряются;
- pre-pack utility не моделируется: utility-время списывается только перед
  боссом;
- недоступный weapon set не оценивается, его `sets[].ehpMargin` — `n/a`;
- `Cast on Dodge, Tornado` (meta/trigger) и `Oil Grenade` (ground без
  видимого DoT) — не смоделированы;
- кросс-сет/ротационные эффекты: Virtuous Barrier, Arctic Armour,
  Mana Remnants, Infernal Cry.

## 5. Проверки

Выполнено:

- `npm.cmd run build` — PASS.
- `node tests/poe2/weapon-set-actions.mjs` — PASS,
  `set1 Life 4075 / EHP 83813.07`, `set2 Life 4047 / EHP 83291.57`;
  `Crossbow Shot.weaponTypes = [["Crossbow"]]`.
- `node tests/poe2/weapon-set-measure.mjs` — PASS,
  `groups=14 weaponTypes={"1":["Staff"],"2":["Crossbow"]} restored=true`;
  проверены `Crossbow Shot`, meta-гем `Cast on Dodge` и восстановление после
  отклонённого `config`.
- `node tests/poe2/map-evaluation.mjs` — PASS (структурный гейт),
  вердикт `fail` из-за `sustain`, `risk_flags = shock_risk`.
- Реальный MCP-путь (stdio, `initialize` → `tools/list` → `tools/call`):
  `evaluate_map` есть в списке (107 инструментов), вызов с
  `build_name: 2026-11-28_weapon-set-eval/sticky-oil.xml` вернул тот же
  `verdict=fail`, `score=n/a` (formula-only 1.946) и все секции отчёта. Через тот же router
  прошли `set_weapon_set` (сет 2 → сет 1) и `set_skill_slot`
  (`Weapon 1` → `(none)`).
- Юнит-тесты шести затронутых файлов: 87/87 PASS.

Полный `npm.cmd run test:unit` на этой машине: 11 failed в 5 старых наборах.
Это не регрессия задачи: падают проверки форматирования чисел
(`simulateHandler` ожидает `5,000`, а Windows-локаль печатает `5.000`),
плюс зависящие от них handler-тесты. Файлы этих тестов не менялись.

`node tools/poe2/points_check.mjs builds/2026-11-23_poe2-port/reference/reference.xml`
падает с `needs level 94, build is 93` — это состояние чужой фикстуры
reference-билда, к `evaluate_map` отношения не имеет. Не исправлялось.

## 6. Ограничения v1

- Абсолютные минуты — оценка; решение принимается по сравнению вариантов.
- Каналируемый клир-скилл считается по полному каналу (10.03 с у Flameblast),
  поэтому `T_clear` консервативен; авто-политика берёт самый высокий DPS,
  а не самый удобный для карты скилл.
- Форма клира — приближение: радиус/снаряды/цепочки, без реальной геометрии.
- Моды карты 7+ не моделируются; при `map_mods < 6` всё равно применяется
  консервативный профиль шести модов.
- HP пинакла берётся одной полосой из `tools/poe2/pinnacle.mjs`; повторные
  фазы, если они есть, не суммируются.
- Порча/DoT на игроке, отражение и ailment'ы на игроке в v1 не входят в EHP.
- Легальность проверяется только по мане/жизни (sustain). Сопротивления на
  капе, атрибуты, сокеты и смерть — `not_modeled`, а не «пройдено».

## 7. Второе ревью (2026-11-28)

Закрыто после повторной проверки:

- недоступный weapon set не оценивается: A/B-клетки строятся только для
  `available`-сетов; `sets[].ehpMargin` для такого сета — `null` → `n/a`,
  а не ложный ноль;
- persistent curse в неактивном сете больше не считается применённым:
  он попадает в `not_modeled` («curse in an inactive set»);
- отключённая **группа** (не только гем) не считается активной;
  inactive ground и clear/boss curse попадают в `not_modeled`, а не теряются;
- clear-role exposure, boss-role proliferation и ground DoT без известной
  длительности явно попадают в `not_modeled`, а не теряются;
- отключённый support/meta-гем не попадает в `supportGems`;
- DoT другой боссовой группы учитывается и в `mapBossDps`/`T_boss`;
- множитель proliferation `1.25` и pre-pack utility — явные
  `assumptions`/`not_modeled`;
- live-гейт проверяет `risk_flags = shock_risk` и
  `applied_effects = curse`; 87/87 юнит-тестов.

Осознанно оставлено на v1: авто-клир по максимальному DPS
(`policy.clear_group` для другого скилла), одна консервативная swap-клетка
(худший из сетов) вместо полной cross-state матрицы, и legality за пределами
sustain — `not_modeled`.

## 8. После консультации Opus 5.5

Внедрены четыре приоритета консультанта:

1. **Нет данных ≠ 0.** Lua `readDefense` отдаёт только измеренные числа,
   отсутствующие ключи — `null`, а не `0`. `SetDefense` стал partial,
   `volleyKnown` обязателен, статусы получили `n/a`; нулевой входящий урон
   и `boss=map` — `n/a`, не `pass`. `sustain` трёхзначный: отсутствие
   маны/регена даёт `risk`, а не «прошло». Группа без сета не оценивается
   в сете 1. `score`, `ehpMargin`, `rScore`, `k*` — `number | null`.
2. **Герметичный замер.** `measure_weapon_sets` принимает `baseline` и
   применяет его до `config`; `evaluate_map` сбрасывает enemy damage/resist/
   level/boss preset перед всеми четырьмя замерами. Наследуемые баффы и
   заряды билда остаются как сохранены — это записано в `assumptions`.
3. **Честный score и sanity.** `score = null`, если провален хотя бы один
   жёсткий гейт (формула при этом видна в отчёте как formula-only).
   `sanity_warnings` ловят: reference kill < 1 с, движение > 60% `T_clear`,
   packs на cast-time floor, `T_clear` не реагирует на +50% DPS, одна ось
   даёт > 80% результата. `metrics.axisShares` показывает доли осей.
   `tools/poe2/sensitivity.mjs` печатает доли и ±30–50% по осям/референсам.
4. **Регрессия.** Фикстура скопирована в `tests/fixtures/weapon-swap.xml`
   (локальный `builds/` остаётся fallback); `REQUIRE_LIVE=1` превращает
   отсутствие движка/фикстуры в FAIL, а не SKIP. Добавлены metamorphic-тесты
   (масштаб HP/DPS, монотонность DPS/EHP, `n/a` для map-boss) и live
   ablation-тест проклятия: `enabled 747,377.83`, `disabled 434,708.58`,
   модель `747,377.83`, `delta=0`.

Текущий live-результат: `score=n/a` из-за `sustain`, formula-only 1.946;
`axis_shares = 86.1% DPS / 11.9% EHP / 2.1% T_clear`; `sanity_warnings`
перечисляют четыре причины не доверять абсолютной цифре на этой фикстуре.
Это ожидаемое поведение после консультации: сначала честность, потом балл.

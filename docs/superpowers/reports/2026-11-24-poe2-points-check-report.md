# PoE2 `points_check` — report

**Date:** 2026-11-24  
**Branch:** `poe2-port-foundation`  
**Plan:** `docs/superpowers/plans/2026-11-24-poe2-points-check.md`  
**Rules:** PoB2 `Classes/PassiveSpec.lua:992`, `Modules/Build.lua:1003-1011`

## 1. What works

`tools/poe2/points_check.mjs` validates a build XML without PoB2:

```
level 93, points 141 (common 117/123, spare 6), weapon sets 24/24 of 24, asc 8/8, secondary 0/8, minimum level 94
error: needs level 94, build is 93
```

`node tests/poe2/points-check.mjs` prints three PASS lines, including a live
cross-check against PoB2 `get_tree`.

## 2. Reference numbers

| Value | Checker | PoB2 `get_tree` |
|---|---:|---:|
| allocated ids | 152 | — |
| counted points (`PointsUsed`) | 141 | — |
| common (`pointsUsed − min(ws1, ws2)`) | 117 | `commonPointsUsed` 117 |
| weapon set 1 / 2 | 24 / 24 | 24 / 24 |
| ascendancy points | 8 | 8 |
| budget at level 100 | 123 | `pointsBudget` 123 |
| spare | 6 | — |
| minimum level | 94 | — |

Classification: 1 class start, 1 ascendancy start, 8 ascendancy, 1
multiple-choice option, 141 points (6 of them jewel sockets). The multiple-choice option and
both starts are excluded exactly as `CountAllocNodes` does.

## 3. Finding

The reference fixture is **level 93** but its 117 common points need **level
94** (`141 + 1 − 24 − 24`). The existing live gate only compared 117 against the
level-100 budget of 123, so it never surfaced. The checker reports it; the
build needs one more level (or one fewer point) to be legal at 93.

## 4. Checks and exit codes

Errors (exit 1):

- common points over `99 + questPoints + extra`;
- weapon set over the quest-point budget (24 each);
- ascendancy > 8, secondary ascendancy > 8;
- level below `minimumLevel`;
- unknown node id;
- weapon-set node that is not in `<Spec>`;
- `--ceiling`: level ≠ 100, spare ≠ 0, ascendancy ≠ 8.

`--json` prints the full report (including `errors` and `warnings`) and keeps
the exit code.

## 5. Limits

- Connectivity/orphan nodes are not checked (only membership in the tree).
- The act-clamped level estimate is not modelled; `minimumLevel` uses the global
  formula (all 24 quest points assumed) and is clamped to at least 1.
- PoE2 0.5 has no secondary ascendancies; `secondaryAscendClassId` is ignored
  with a warning and all ascendancy nodes count as primary, as PoB2 does.
- Sockets are part of `PointsUsed` (as in PoB2) and are also reported.
- The CLI needs `npm run build` first: `build/data/tree05.generated.js` is
  compiled from the committed `src/data/tree05.generated.ts`.
- Only the loadout selected by `<Tree activeSpec>` is checked.

## 6. Gate

`npm run test:poe2` now runs `node tests/poe2/points-check.mjs` before parity.
Evidence: `builds/2026-11-23_poe2-port/logs/plan7-final.log`.

## 7. Review fixes

Independent review of `a9d0923..a625e1a` found 1 Critical and 5 Important
defects, all fixed with tests:

1. **Multi-spec files were checked against the first loadout.** `<Tree
   activeSpec>` is now read and the checker validates that `<Spec>` (and its
   `<WeaponSet1/2>` children). Test: two specs, `activeSpec="2"` -> 2 nodes.
2. **Free nodes were counted.** `isFreeAllocate` was missing from the tree
   snapshot; `scripts/dump-tree05.lua` now exports it, the snapshot is
   regenerated, and free nodes are skipped. Test: Sanguimancy (8415) does not
   change 141 points / 8 ascendancy.
3. **Secondary ascendancy was misclassified.** PoE2 0.5 never builds
   `secondaryAscendNameMap`; the attribute is now ignored with a warning and all
   asc nodes count as primary. Test: `secondaryAscendClassId="3"` -> 8/0.
4. **Docs said sockets are free; they are budgeted.** PoB2 counts sockets in
   `PointsUsed`; docs/report corrected (`141 points, 6 sockets` is one number).
5. **The CLI needed a build and did not say so.** The import now fails with
   `tree snapshot not built; run: npm run build`; docs state the requirement.
6. **Weapon-set strays changed the counts.** Sets are filtered to nodes present
   in `<Spec>`; a stray id is one error and does not move `common`. Test: stray
   in both sets -> common still 117, spare 6.

Also: POSIX direct-run guard uses `pathToFileURL`; `minimumLevel` is clamped to
1; `--json` prints a JSON error object (exit 2) for tool/parse errors; missing
class ids are reported; the test now has a ceiling-pass case (level 100, 123
common, 8 asc -> exit 0).

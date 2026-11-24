# `tools/poe2/points_check.mjs` — PoE2 point budget

Validates an exported PoB2 build XML without starting PoB2. Reads the XML and
the tree snapshot compiled from `src/data/tree05.generated.ts` into
`build/data/tree05.generated.js` — run `npm run build` first, as for the other
`build/` consumers. It never touches the game install. The checked loadout is
the one selected by `<Tree activeSpec>`; a multi-spec file is not read from its
first `<Spec>`.

```bash
node tools/poe2/points_check.mjs <build.xml>
node tools/poe2/points_check.mjs <build.xml> --ceiling
node tools/poe2/points_check.mjs <build.xml> --json
node tools/poe2/points_check.mjs <build.xml> --quest-points 24 --extra 0
```

Example on the reference fixture:

```
level 93, points 141 (common 117/123, spare 6), weapon sets 24/24 of 24, asc 8/8, secondary 0/8, minimum level 94
error: needs level 94, build is 93
```

Exit code is 1 when any error is reported, 0 otherwise.

## Counting rules

From PoB2 `Classes/PassiveSpec.lua:992` and `Modules/Build.lua:1003-1011`:

- Skip `ClassStart`, `AscendClassStart` and free nodes (`isFreeAllocate`).
- A node with `ascendancyName` counts as ascendancy unless it is a
  multiple-choice option.
- Weapon-set nodes (`<WeaponSet1>` / `<WeaponSet2>`) are part of `PointsUsed`
  and are also counted per set, but only when they are present in `<Spec>`.
- Sockets are counted in `PointsUsed` (as PoB2 does) and also reported
  separately.
- `usedMax = 99 + questPoints + extra` (quest points are 24 in 0.5).
- `common = pointsUsed − min(weaponSet1, weaponSet2)`.
- `spare = usedMax − common`.
- `minimumLevel = pointsUsed + 1 − questPoints − extra − min(weaponSet1, weaponSet2)`.

The reference build has 152 allocated ids: 1 class start, 1 ascendancy start,
8 ascendancy, 1 multiple-choice option, 141 counted points, 6 sockets. Both
weapon sets have 24 nodes, so `common = 141 − 24 = 117`; the budget is 123 and
the build needs level **94**, while the file says 93. The checker reports that
instead of passing it.

## `--ceiling`

Adds errors unless the build is level 100, has exactly 0 spare common points,
and 8 ascendancy points. It is a gate for "this is the finished build", not a
report.

## Limits

- Connectivity and orphan nodes are not checked; a node id that is not in the
  tree is an error, but a legal node disconnected from the tree is not.
- The act-clamped level estimate from PoB2 is not modelled; `minimumLevel` is
  the global formula (all quest points assumed), clamped to at least 1.
- PoE2 0.5 has no secondary ascendancies (`secondaryAscendNameMap` is never
  built). `secondaryAscendClassId` is ignored with a warning; all ascendancy
  nodes count as primary, matching PoB2.
- Weapon-set ids missing from `<Spec>` are errors and do not change the counts.
- Sockets are part of the budget (as in PoB2) and are reported separately.

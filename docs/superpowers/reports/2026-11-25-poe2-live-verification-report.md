# PoE2 remaining live verification — import, lifecycle, network

Date: 2026-11-25
Branch: `poe2-port-foundation`
Offline gate: `npm run test:poe2` → `{"ok":91,"notSupported":8,"skipped":14}`, 0 errors
Log: `builds/2026-11-23_poe2-port/logs/plan7-import-lifecycle.log`

## Scope

After Plan 6, the only tools not yet exercised live were:

- `lua_import_code` — a PoE2 export code;
- `lua_import_pobb` — a pobb.in / poedb.tw share link;
- `lua_start` / `lua_stop` — lifecycle;
- the remaining trade2 / poe.ninja network tools.

All are now verified.

## 1. `lua_import_code` — PASS

A real PoE2 export code was taken from the poe.ninja character page
`heygyus-0416/ResurrectForbidden` (Forbidden Rites, fetched 2026-11-25) and
stored as `tests/fixtures/poe2/import-code.txt`:

- 12,792 characters, SHA-256
  `B7760354DD331566E5F480BCFF9FF1029FAD7840D2504E6F5E3759F83F788CC8`;
- source and build details: `tests/fixtures/poe2/README.md`.

`tests/poe2/import-code.mjs` calls the real `handleLuaImportCode` handler:

```
PASS import-code: Mercenary 100, Life 1839, EHP 68502, DPS 306058
```

The loaded build is Mercenary / Gemling Legionnaire, level 100, tree version
`0_5`, matching the poe.ninja character page (Life 1,839, EHP 68,501,
DPS 306,057).

## 2. `lua_import_pobb` — PASS

The same public code was mirrored to pobb.in for the fetch path:

- <https://pobb.in/0kwDoxV_gSel>

`tests/poe2/import-pobb.mjs` calls `handleLuaImportPobb`, which fetches the
raw code and loads it through the same import path:

```
PASS import-pobb: https://pobb.in/0kwDoxV_gSel -> Mercenary 100, Life 1839, EHP 68502
```

The share is a mirror of a public poe.ninja code; it contains no private data.

**Finding:** poedb.tw's `POST /pob/api/paste` rejects PoE2 codes with
`error pob1 version`; the PoE2 share path is pobb.in, not poedb.tw. The handler
supports both hosts, and the PoE2 test uses pobb.in.

## 3. `lua_start` / `lua_stop` — PASS

`tests/poe2/lifecycle.mjs` calls the handlers in order:

```
PASS lifecycle: start -> stop -> start (Ranger)
```

`lua_start` reports `started successfully`, `lua_stop` reports
`stopped successfully`, and a second `lua_start` starts the bridge again with a
usable default build.

## 4. Network tools — PASS

Live parity with the real session
(`builds/2026-11-23_poe2-port/logs/plan6-network-live.log`):
`{"ok":98,"notSupported":8,"skipped":7}`, 0 errors.

| Tool | Live result |
|---|---|
| `search_trade_items` | 10,000 found, 3 shown |
| `get_item_price` | Defiance of Destiny, 4,049 listings |
| `compare_trade_items` | `tests/poe2/compare-trade.mjs`: two real lots |
| `find_resistance_gear` | 40 fire → 3 lots (1 transmute ≈ 2.17 ex) |
| `find_weighted_trade_items` | 10,000 found, 3 shown |
| `get_leagues` | 6 leagues |
| `get_currency_rates` | live poe.ninja feed |
| `calculate_trading_profit` | divine → chaos → divine |

`generate_shopping_list` / `create_budget_build` have their own live gate
(`plan6-live-final.log`): trade2, bands (18 lots, 4th 5.00 ex), shopping and
budget all passed.

## 5. Offline gate

`npm run test:poe2` includes the new offline import-code and lifecycle tests:

```
{"ok":91,"notSupported":8,"skipped":14}
```

The 8 `notSupported` are the same PoE1-only/absent-data tools (crafting bench,
gem 20/21, cluster jewels ×3, Watcher's Eye, arbitrage).

## Caveats

- The import fixture is one public PoE2 build. It proves the decode/load path
  for the 0.5.5h code format, not every build variant.
- `lua_import_pobb` depends on pobb.in availability; poedb.tw does not host
  PoE2 codes.
- The live network parity skips `lua_import_pobb` (covered by its own test) and
  shopping/budget (own live gate).

## Files

- `tests/fixtures/poe2/import-code.txt`, `README.md`
- `tests/poe2/import-code.mjs`, `import-pobb.mjs`, `lifecycle.mjs`
- `tests/poe2/compare-trade.mjs`
- `package.json` (`test:poe2`, `test:poe2:live`)

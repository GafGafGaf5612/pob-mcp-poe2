# Plan 2 — PoE2 items, trade2, economy, defence: acceptance report

Date: 2026-11-23
Branch: `poe2-port-foundation`
Plan: `docs/superpowers/plans/2026-11-23-poe2-items-trade.md`

## Gate

Command: `npm run test:poe2`

Result: **EXIT 0**

```
PASS boot: ... pobVersion=0.23.1, treeVersion=0_5
PASS reference: tree=152 (spec 152, sets 24/24), items=113, groups=13, Life=2807, EHP=10378.47467312, Spirit=100
leagues: 6, Forbidden Rites present
search: total=153 league=Forbidden Rites
item: Rare Ornate Plate (20 lines)
import: Life 1187 -> 1372
economy: primary=divine secondary=chaos 1 divine = 13.3958 chaos
runed lot: Paragon Greathelm, runes=["Greater Body Rune"]
PASS trade2
```

Logs:

- `builds/2026-11-23_poe2-port/logs/plan2-final.log`
- `builds/2026-11-23_poe2-port/logs/trade2.log`
- `builds/2026-11-23_poe2-port/logs/trade2-item.txt` (the converted lot)

The trade2 step SKIPs when `POE_SESSION_ID` is absent; it is not a public test.

## What was measured, not assumed

### Trade2 transport

- Search endpoint: `https://www.pathofexile.com/api/trade2/search/poe2/Forbidden%20Rites` (HTTP 200, `total=157`).
- Fetch endpoint: `/api/trade2/fetch/<ids>?query=<id>&realm=poe2`.
- Leagues: `/api/trade2/data/leagues` returns realm `poe2` (Forbidden Rites, HC Forbidden Rites,
  Runes of Aldur, HC Runes of Aldur, Standard, Hardcore).
- A 429 is final: the limiter no longer retries it (`FinalApiError` check in `tradeClient.ts`).
- 4xx is final; 5xx/network are retried exponentially (existing tests kept).

### Item text (no `extended.text` in PoE2)

Four real listings were captured (sanitized: no account, whisper, id or note) and converted:

| Fixture | PoB2 parse | Result |
|---|---|---|
| rare Warmonger Bow | `unparsed=[]`, base `Warmonger Bow` | RARE |
| rare Paragon Greathelm + Greater Body Rune | `unparsed=[]`, base `Paragon Greathelm` | RARE, 1 socket |
| magic Imperial Greathelm | `unparsed=[]`, base `Imperial Greathelm` | MAGIC |
| rare Prismatic Ring (implicit) | `unparsed=[]`, base `Prismatic Ring` | RARE, 1 implicit |

Verified in PoB2: a converted runed body armour changed Life **1187 → 1271** and Armour **0 → 638**
(`builds/2026-11-23_poe2-port/probe_converter_import.log`). The live gate repeated the import:
a real trade lot changed Life **1187 → 1372** and a second live search imported a **filled**
`Greater Body Rune` (`runes=["Greater Body Rune"]`, `unparsed=[]`).

Format facts pinned by measurement:

- requirements are one line: `Requires: Level 59, 104 Dex` (a multi-line `Level 80, 63 Dex` is parsed as a mod);
- rune effects must be present as `{enchant}{rune}` lines counted in `Implicits: N`; `Rune:` alone is stored
  but not applied by PoB2 (`Classes/Item.lua`, `UpdateRunes` runs only when rune mod lines exist);
- PoB2 normalizes quality itself (`Item.lua:1367-1374`): a missing quality becomes 0, and a present
  quality below the base's quality becomes the engine default 20 unless the item is corrupted/mirrored.
  The converter therefore emits `Quality` when the API has it **and** emits `Corrupted`/`Mirrored`/
  `Sanctified`/`Item Level` so the engine can apply that rule correctly.

### poe.ninja economy

`https://poe.ninja/poe2/api/economy/exchange/current/overview?league=Forbidden%20Rites&type=Currency`
(HTTP 200, 25 484 bytes, snapshot `builds/2026-11-23_poe2-port/ninja_poe2_currency.json`).

- `core.primary` is **divine** in this snapshot, `secondary` is **chaos** — the spec's "Exalted base" is
  not stable, so the client never hardcodes a base.
- Exalted `primaryValue = 0.002204` → 1 divine = 453.7 exalted; Chaos `primaryValue = 0.07456` →
  1 divine = 13.3958 chaos (gate output).
- `find_arbitrage` returns `notSupported`: the feed has one rate per currency, so a round
  trip is 1.0 by construction; reporting "opportunities" would be fabricated.
- `calculate_trading_profit` is a rate conversion with the primary named in the output.
- Value metrics are denominated in **Exalted** when the feed has it (trade2's default price option),
  with prices converted through the feed's `unitsPerPrimary` map. Unconvertible currencies are reported
  as such instead of being ranked as free.

### Defence and validation

Reference build stats (PoB2 `export_full_stats`, 538 keys):

- Life 2 807, Mana 708, ES 0, Armour 8 886, Evasion 571;
- Fire/Cold/Lightning 75, Chaos 29; overcap 27/15/1/0;
- Spirit 100, reserved 100, **unreserved −58**;
- Block 0, BlockChanceMax 50, EffectiveBlockChance 0; DeflectChance 0; EvadeChance 6; TotalEHP 10 378.47.

`analyze_defenses` now reports exactly those PoE2 fields, a Spirit deficit recommendation, and the
`Missing*Resist` gaps. It no longer emits spell suppression, dodge, PDR-from-armour claims, pantheon,
Brine King, bandits or awakened gems. `validate_build` uses `Missing*Resist` and flags Spirit
over-reservation as critical.

Resistance cap evidence: PoB2 `Data/Misc.lua:148` `base_maximum_all_resistances_% = 75`; PoB2 exports
`Missing<Type>Resist` and `*ResistMax` (`Modules/CalcDefence.lua:938-942`), which the analyzer prefers
over a hardcoded number.

### Stat search

`/api/trade2/data/stats` was regenerated into `src/data/trade2Stats.generated.ts` (8 317 entries,
groups `pseudo:36, explicit:3108, implicit:182, fractured:1264, crafted:1081, enchant:1001, rune:595,
desecrated:755, sanctum:164, skill:131`). `search_stats` now returns PoE2 ids only.

## Fixtures and provenance

- `tools/poe2/capture-trade2-fixtures.mjs` (session-aware, sequential, 4.5 s/1.6 s waits) wrote
  `tests/fixtures/poe2/trade2/*.json`, containing only `result[i].item`; it fails if a file contains
  `POESESSID`, `account`, `whisper` or `note`.
- `tests/fixtures/poe2/ninja/economy-currency.json` is the public economy response.
- `tests/fixtures/poe2/item-oracle.json` is PoB2's own `parse_item` output for five texts
  (`scripts/generate-item-oracle-poe2.mjs`), including runes and an implicit.

## Deviations and limits

1. **PoE1 item tests**: the old item-format suite's crafting-metadata case (`Intangibility`,
   `Memory Strands`) is absent from PoB2 0.23.1 and stays skipped; the catalyst cases run with PoE2's
   `Adaptive` catalyst. The new PoE2 oracle replaces the PoE1 oracle, which is skipped rather than
   silently comparing PoE1 expectations.
2. **`validateDamageScaling` removed**: it recommended PoE1 support names (`Controlled Destruction`,
   `Multistrike`, `Impale`, `Close Combat`) and claimed "endgame bosses have 40% elemental resistance",
   which is not verified for PoE2. Plan 3 can restore a data-driven version.
3. **Support-slot cap**: PoB2 0.23.1 data has no `supportSlots`/`MaxSupports` field (grep over the
   install returned nothing), so validation reports group composition but does not claim a numeric
   support cap.
4. **Unique + rune**: a rune on Erian's Cobble parsed but produced no stat delta in PoB2, while the
   same rune on a rare body armour produced +84 Life. The converter emits the API's `runeMods`, which
   makes the engine behave as it does for a PoB-saved item; the unique case is engine/DB behaviour, not
   a converter loss (the XML keeps `Rune:` and `{enchant}{rune}` lines).
5. **`getCurrencyExchangeMap`** is kept as a deprecated alias (units per primary) for the legacy
   crafting-advisor code path. In PoE2 `suggest_crafting` returns `notSupported` until Plan 3, so the
   alias cannot report a wrong "live" rate in production.
6. **Not supported in this plan** (returns `notSupported` with a reason): `search_cluster_jewels`,
   `analyze_cluster_jewels`, `analyze_build_cluster_jewels`, `suggest_watchers_eye`,
   `find_weighted_trade_items`, `generate_weighted_trade_query`, `find_arbitrage_opportunities`.

## Review fixes (post-acceptance)

Independent review of `8c9ae9c..dfd2302` returned "with fixes" (0 Critical, 8 Important, 12 Minor).
Fixed:

1. **Converter metadata loss** — `Item Level`, `Corrupted`, `Mirrored`, `Sanctified` are emitted.
   `Item Level` is placed immediately before `Implicits` with no separator: PoB2's implicit scanner
   (`Classes/Item.lua:526`) uses it to decide where implicits end, and a separator flips the first
   implicit into an explicit (measured with four orderings; `probe_ilvl_order*.mjs`).
   A corrupted oracle sample and fixture-derived tests cover it.
2. **Value metrics** — `CostBenefitAnalyzer` is denominated in Exalted when the feed has it, adds
   `priceConvertible`, and no longer has invented default rates. The resistance engine accepts the
   exchange map and scores "resistance per Exalted".
3. **Crafting advisor** — returns `notSupported` until Plan 3 (its chaos price model would report
   1 divine = 1 chaos as "live").
4. **Rune sockets** — the search output prints `Rune sockets: N`, not `Links: NL`; the JSON keeps
   `links: 0` and adds `runeSockets`.
5. **PoE1 advice** — removed `Constitution`, `Heart of Oak`, `Vitality`, `Precision`, `Warlord's Mark`,
   `Wicked Ward`, `of Curing`, `Grace`, `Determination`, `Amethyst`, `Acrobatics` from the generated
   advice; banned-token tests now cover them.
6. **`generate:trade2-stats --check`** — entries are sorted by `(type,id,text)` before writing and
   comparing, so the check is order-insensitive and passes against the live feed.
7. **Fixture sanitizer** — logs only the token label (never the session value) and removes nested ids.
8. **Price consumers** — `generate_shopping_list` returns `notSupported` until Plan 3; `find_resistance_gear`
   converts prices through the feed.

Minor fixes: trade2 User-Agent and the stale retry comment; `find_arbitrage` tool name; weighted-trade
descriptions; dead `min_links` builder call; resistance caps read `*ResistMax`; the live gate asserts
leagues, `converted !== 1`, and a runed lot; the PoE2 catalyst suite is re-enabled with
`Catalyst: Adaptive` (1 crafting-metadata test remains skipped); one/two-hand item classes and the
feed's extra categories are mapped; desecrated/mutated lines no longer spend the implicit budget.

## Legacy suite

`node node_modules/jest/bin/jest.js --runInBand` → **4 failed suites / 9 failed tests / 596 passed /
34 skipped** (639 total). The four suites (`simulateHandler`, `ailmentHandler`, `connectNodesHandler`,
`luaReloadBuild`) are the remaining pre-existing Windows/locale failures; the earlier baseline run at
`e65437d` had the same tests red. Plan 1's `defensiveAnalyzer` + `analyzeDefensesHandler` and the
Plan 2 item/validation suites are now green.

## Reproduce

```powershell
cd E:\pobmcp2
npm run test:poe2            # boot + reference + live trade2 (SKIP without a session)
node node_modules/jest/bin/jest.js --runInBand --cache=false
npm run generate:item-format:check
npm run generate:trade2-stats:check
```

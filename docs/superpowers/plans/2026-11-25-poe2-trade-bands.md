# PoE2 trade bands — Plan 6

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the PoE1 hard-coded chaos budget in `generate_shopping_list` and `create_budget_build` with real PoE2 trade2 lots: a 4–20-lot band per slot, the 4th-cheapest price, a median, and conversion to Exalted/chaos from `rates_poe2.json`.

**Architecture:** A rate loader turns the dated poe.ninja snapshot into `chaosPerUnit`/`toExalted`. A band service searches trade2 by slot category (or base type), tightens or widens the stat/price filter until the band holds 4–20 lots, and reports the 4th lot and median. Both tools call one shared plan builder, so they cannot disagree about a slot's price.

**Tech Stack:** Node 22 ESM/TypeScript, `TradeApiClient` (`/api/trade2`), `TradeQueryBuilder`, PoE2 trade2 stat ids, `tools/data/rates_poe2.json`.

**Spec:** `docs/superpowers/specs/2026-11-23-poe2-port-design.md` §2.1 (Tier B/D), §4.3 (rates), and the trade rules in `AGENTS.md`.

## Global Constraints

- PoE2 only. Every price comes from a real fetched lot; an unknown currency or an empty band is an error/`unpriced`, never zero.
- A slot's band must contain 4–20 lots. A band with fewer than 4 is reported as `band: weak`; a band with more than 20 is tightened to the 10th fetched lot (one extra search, no second fetch).
- trade2's account policy is **3 requests / 5 s** (measured `x-rate-limit-account: 3:5:60`); the IP policy is `8/10 s, 15/60 s, 60/300 s, 600/10800 s`. The shopping plan prices at most **3 slots per call**, paces every trade call by **5 s**, and defers the rest.
- Live trade tests run only with `POE2_LIVE_TRADE=1` (`npm run test:poe2:live`). A full gate with live tests priced 10 slots, exceeded the IP window and earned a **30-minute** `Retry after 1800000ms` penalty; the default `npm run test:poe2` must stay offline.
- Budget denomination is **Exalted** (trade2's default price option); chaos and divine are conversions from the dated rate snapshot.
- `POE_SESSION_ID` is required for live searches. No session means a clear error, not a guessed price.
- No `AGENTS.md` edits. Work on `poe2-port-foundation`.

## Review Focus

- A listing priced in an unknown currency must not silently become 0; the lot is excluded and the result says so.
- A slot whose base type is unknown (empty weapon slot) must be `unpriced`, not searched as a random category.
- `rates_poe2.json` is a dated snapshot: every output must name its league and `generatedAt`.
- Trade2 may return a lot whose 0.5.5h mods PoB2 cannot parse; bands price lots from the feed, while the existing trade2 gate stays the parser check.
- Two slots of the same category (Ring 1/Ring 2) must run sequentially, not in parallel, because the trade limiter is global.

---

### Task 1: Rate loader

**Files:**
- Create: `src/services/poe2Rates.ts`
- Test: `tests/poe2/rates.mjs`
- Modify: `package.json` (`test:poe2` chain)

**Interfaces:**
- Consumes: `tools/data/rates_poe2.json` (`_meta`, numeric currency keys).
- Produces:
  - `export interface Poe2Rates { league: string; generatedAt: string; source: string; units: Readonly<Record<string, number>>; }`
  - `export function loadPoe2Rates(file?: string): Poe2Rates`
  - `export function chaosPerUnit(rates: Poe2Rates, currency: string): number`
  - `export function toChaos(rates: Poe2Rates, amount: number, currency: string): number`
  - `export function toExalted(rates: Poe2Rates, amount: number, currency: string): number`
  - `export function formatRateSnapshot(rates: Poe2Rates): string`

- [ ] **Step 1: Write the failing test**

```js
process.env.POB_GAME = "poe2";
const { loadPoe2Rates, chaosPerUnit, toChaos, toExalted, formatRateSnapshot } =
  await import("../../build/services/poe2Rates.js");
const rates = loadPoe2Rates();
assert.equal(chaosPerUnit(rates, "chaos"), 1);
assert.ok(chaosPerUnit(rates, "divine") > 1);
assert.ok(chaosPerUnit(rates, "exalted") > 0 && chaosPerUnit(rates, "exalted") < 1);
assert.equal(toChaos(rates, 2, "divine"), 2 * rates.units.divine);
assert.equal(toExalted(rates, 1, "divine"), rates.units.divine / rates.units.exalted);
assert.throws(() => toChaos(rates, 1, "not-a-currency"), /Unknown currency/);
assert.match(formatRateSnapshot(rates), /Forbidden Rites/);
assert.match(formatRateSnapshot(rates), /1 divine = /);
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node tests/poe2/rates.mjs`
Expected: FAIL `ERR_MODULE_NOT_FOUND` for `build/services/poe2Rates.js`.

- [ ] **Step 3: Implement the loader**

Read the file once (cache on path + mtime). Validate `_meta.secondary === "chaos"`, `units.chaos === 1`, and every numeric unit `> 0`; otherwise throw with the file path. `chaosPerUnit` throws `Unknown currency "<id>" in rates_poe2.json; cannot convert a lot price` for a missing/non-positive entry. `formatRateSnapshot` returns `Rate snapshot: 1 divine = <units.divine> chaos, 1 exalted = <units.exalted> chaos (<league>, <generatedAt>)`.

- [ ] **Step 4: Run the test**

Run: `node tests/poe2/rates.mjs`
Expected: `PASS rates: ...`

- [ ] **Step 5: Add to the gate and commit**

Append `node tests/poe2/rates.mjs` before `tests/poe2/parity.mjs` in the `test:poe2` script.

```bash
git add src/services/poe2Rates.ts tests/poe2/rates.mjs package.json
git commit -m "feat(poe2): load trade rates with explicit units"
```

---

### Task 2: Trade band service

**Files:**
- Create: `src/services/poe2TradeBands.ts`
- Test: `tests/poe2/bands.mjs`
- Modify: `package.json`

**Interfaces:**
- Consumes: `TradeApiClient` (`searchItems`, `fetchItems`), `TradeQueryBuilder`, `Poe2Rates`, `toChaos`/`toExalted`.
- Produces:
  - `export type BandTier = "budget" | "medium" | "endgame";`
  - `export interface BandRequest { slot: string; category?: string; baseType?: string; lifeMin: number; resMin: number; dpsMin?: number; }`
  - `export interface BandLot { id: string; amount: number; currency: string; chaos: number; exalted: number; link: string; }`
  - `export interface BandResult { slot: string; total: number; fetched: number; lots: BandLot[]; fourthCheapestExalted: number | null; medianExalted: number | null; band: "ok" | "weak" | "broad"; filter: { lifeMin: number; resMin: number; dpsMin?: number; priceMaxExalted?: number }; searchUrl: string; notes: string[]; }`
  - `export function slotCategory(slot: string): string | null`
  - `export function bandRequestForSlot(slot: string, tier: BandTier, current?: { baseType?: string; weaponDps?: number }): BandRequest | null`
  - `export async function findBand(trade: TradeApiClient, league: string, rates: Poe2Rates, request: BandRequest): Promise<BandResult>`

- [ ] **Step 1: Write the failing live test**

```js
const session = process.env.POE_SESSION_ID || readSessionFile();
if (!session) { console.log("SKIP bands: POE_SESSION_ID is not configured"); process.exit(0); }
const { TradeApiClient } = await import("../../build/services/tradeClient.js");
const { loadPoe2Rates } = await import("../../build/services/poe2Rates.js");
const { findBand } = await import("../../build/services/poe2TradeBands.js");
const trade = new TradeApiClient({ requestsPerSecond: 3 });
const band = await findBand(trade, "Forbidden Rites", loadPoe2Rates(), {
  slot: "Body Armour", category: "body armour", lifeMin: 60, resMin: 60,
});
assert.ok(band.total >= 4, `band total ${band.total}`);
assert.ok(band.fetched >= 1);
assert.ok(band.fourthCheapestExalted !== null);
assert.ok(band.lots.every((lot) => lot.chaos > 0 && lot.exalted > 0));
assert.match(band.searchUrl, /\/trade2\/search\/poe2\/Forbidden%20Rites\//);
console.log(`PASS bands: ${band.total} lots, 4th ${band.fourthCheapestExalted} ex, median ${band.medianExalted} ex`);
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node tests/poe2/bands.mjs`
Expected: FAIL `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implement `findBand`**

Build the query with `withOnlineStatus("online")`, `withSort("price", "asc")`, `withStats([{id:"pseudo.pseudo_total_life",min:lifeMin},{id:"pseudo.pseudo_total_elemental_resistance",min:resMin}])`, and category or base type. For a base type use `withType(baseType)`; add `withDPS(dpsMin)` only when present. Fetch at most 10 ids (one request), convert known currencies, sort by Exalted.

Band selection: if the wide total is `< 4` or fewer than 4 lots convert, lower `lifeMin`/`resMin` by 10 and retry once. When the total is `> 20`, cap at the 10th fetched price and run one extra search **without a second fetch**; `band` is `"ok"` for 4–20, `"weak"` for fewer than 4 priced lots, `"broad"` when the capped search still exceeds 20. Unknown-currency lots are excluded with a note. Offline coverage: `tests/poe2/bands-offline.mjs` (cap, widening, divine conversion, unknown currency).

- [ ] **Step 4: Run the test**

Run: `node tests/poe2/bands.mjs`
Expected: `PASS bands: <n> lots, 4th <x> ex, median <y> ex`.

- [ ] **Step 5: Add to the gate and commit**

The test skips without `POE_SESSION_ID`, so it is safe in `test:poe2`.

```bash
git add src/services/poe2TradeBands.ts tests/poe2/bands.mjs package.json
git commit -m "feat(poe2): price trade lots in 4-20 bands"
```

---

### Task 3: `generate_shopping_list` on real lots

**Files:**
- Create: `src/services/poe2Shopping.ts`
- Modify: `src/services/shoppingListService.ts` (expose `baseType` and `weaponDps` in `currentItem`)
- Modify: `src/handlers/shoppingListHandlers.ts`
- Modify: `src/server/toolSchemas.ts`
- Test: `tests/poe2/shopping.mjs`
- Modify: `tools/poe2/tool-parity.mjs` (add `generate_shopping_list` to `NETWORK`)

**Interfaces:**
- Consumes: `ShoppingListService.generateShoppingList`, `findBand`, `bandRequestForSlot`, `loadPoe2Rates`.
- Produces:
  - `export interface Poe2SlotMarket { slot: string; band: BandResult | null; note?: string; }`
  - `export interface Poe2ShoppingPlan { list: ShoppingList; markets: Map<string, BandResult>; unpriced: Array<{ slot: string; note: string }>; skipped: Array<{ slot: string; note: string }>; deferred: Array<{ slot: string; note: string }>; rates: Poe2Rates; tier: BandTier; totalFourthExalted: number; }`
  - `export async function buildPoe2ShoppingPlan(deps: { buildService: BuildService; tradeClient: TradeApiClient; league: string; tier: BandTier; maxSlots?: number; paceMs?: number }, buildName: string): Promise<Poe2ShoppingPlan>`
  - `export function formatPoe2ShoppingPlan(plan: Poe2ShoppingPlan): string`

- [ ] **Step 1: Write the failing live test**

```js
if (!session) { console.log("SKIP shopping: POE_SESSION_ID is not configured"); process.exit(0); }
const { handleGenerateShoppingList } = await import("../../build/handlers/shoppingListHandlers.js");
const response = await handleGenerateShoppingList(
  { buildService: new BuildService({ pobDirectory: "builds/2026-11-23_poe2-port" }), tradeClient: new TradeApiClient({ requestsPerSecond: 3 }) },
  { build_name: "reference.xml", league: "Forbidden Rites", budget: "budget" },
);
const text = response.content[0].text;
assert.match(text, /=== PoE2 shopping list:/);
assert.match(text, /Rate snapshot: 1 divine = /);
assert.match(text, /Market: \d+ lots/);
assert.match(text, /4th lot: /);
assert.match(text, /https:\/\/www\.pathofexile\.com\/trade2\/search\/poe2\//);
assert.match(text, /Total \(priced slots, 4th lots\): /);
assert.match(text, /Deferred \(/);
console.log("PASS shopping: real bands and total");
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node tests/poe2/shopping.mjs`
Expected: FAIL with the current `notSupported` text.

- [ ] **Step 3: Implement the plan builder and handler**

Remove the PoE2 `notSupported` branch. If `context.tradeClient` is absent, throw `Trade API is not enabled. Set POE_TRADE_ENABLED=true to enable.` Build the shopping list with the existing service, then price at most 3 slots sequentially (5 s between calls; 3 slots make at most 15 requests, under the 15/60 s IP policy); the rest go to `deferred`. Add `baseType` to `currentItem` in `analyzeSlot`; do not filter weapon DPS, because PoE2 item text carries no damage/APS lines. A slot without a trade category or an empty weapon goes to `skipped`. Format slots in priority order with: current item, reason, the actual `Target (trade filter)`, `Market: N lots`, `4th lot: X ex`, `Median: Z ex`, a link, and up to three sample lots. The total sums the 4th-lot Exalted prices **of priced slots** and prints `n/a` when no band has a 4th lot; the deferred list says what was not priced and why. The default gate must not call trade2: live tests require `POE2_LIVE_TRADE=1`.

Update the schema description: PoE2, real trade2 lots, Exalted/chaos/divine snapshot, 4–20 band, live session required.

- [ ] **Step 4: Run the test**

Run: `node tests/poe2/shopping.mjs`
Expected: `PASS shopping: real bands and total`.

- [ ] **Step 5: Commit**

```bash
git add src/services/poe2Shopping.ts src/services/shoppingListService.ts src/handlers/shoppingListHandlers.ts src/server/toolSchemas.ts tests/poe2/shopping.mjs tools/poe2/tool-parity.mjs
git commit -m "feat(poe2): generate shopping list from real trade bands"
```

---

### Task 4: `create_budget_build` on the same plan

**Files:**
- Modify: `src/handlers/advancedOptimizationHandlers.ts`
- Modify: `src/server/toolRouter.ts` (pass `tradeClient`)
- Modify: `src/server/toolSchemas.ts` (optional `league`)
- Test: `tests/poe2/budget.mjs`
- Modify: `tools/poe2/tool-parity.mjs` (add `create_budget_build` to `NETWORK`)

**Interfaces:**
- Consumes: `buildPoe2ShoppingPlan`, `formatPoe2ShoppingPlan`, `AdvancedOptimizationContext.tradeClient?`.
- Produces: a PoE2 branch in `handleCreateBudgetBuild(context, buildName, budgetTier, league?)` that prints the same real bands under the heading `=== PoE2 budget build: <build> ===`.

- [ ] **Step 1: Write the failing live test**

```js
if (!session) { console.log("SKIP budget: POE_SESSION_ID is not configured"); process.exit(0); }
const { handleCreateBudgetBuild } = await import("../../build/handlers/advancedOptimizationHandlers.js");
const response = await handleCreateBudgetBuild(
  { buildService, pobDirectory: ".", getLuaClient: () => null, ensureLuaClient: async () => {}, tradeClient },
  "reference.xml", "league-start", "Forbidden Rites",
);
const text = response.content[0].text;
assert.match(text, /=== PoE2 budget build: reference\.xml ===/);
assert.match(text, /Rate snapshot: 1 divine = /);
assert.match(text, /Total \(4th lots\): /);
assert.doesNotMatch(text, /Tabula Rasa/);
assert.doesNotMatch(text, /< 50 Chaos Orbs/);
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node tests/poe2/budget.mjs`
Expected: FAIL with the current `notSupported` text.

- [ ] **Step 3: Implement the PoE2 branch**

Pass `tradeClient` from the router by extending the inline context:
`const budgetBuildContext = { ...deps.contextBuilder.buildAdvancedOptimizationContext(), tradeClient: deps.tradeClient ?? undefined };`
Extend `AdvancedOptimizationContext` with `tradeClient?: TradeApiClient`. When `POB_GAME=poe2`, require the client and a league; resolve a missing league from `tradeClient.getLeagues()` by taking the first id that is not `Standard`/`Hardcore`, and print which league was chosen. Build and format the same plan as Task 3. Keep the PoE1 path unchanged.

- [ ] **Step 4: Run the test**

Run: `node tests/poe2/budget.mjs`
Expected: `PASS budget: real bands, no PoE1 tiers`.

- [ ] **Step 5: Commit**

```bash
git add src/handlers/advancedOptimizationHandlers.ts src/server/toolRouter.ts src/server/toolSchemas.ts tests/poe2/budget.mjs tools/poe2/tool-parity.mjs
git commit -m "feat(poe2): budget build from real trade bands"
```

---

### Task 5: Gate, parity, docs

**Files:**
- Modify: `README.md`
- Modify: `docs/superpowers/plans/2026-11-25-poe2-tier-d-parity.md`
- Create: `docs/superpowers/reports/2026-11-25-poe2-trade-bands-report.md`

- [ ] **Step 1: Keep `test:poe2` offline; add `test:poe2:live`**
- [ ] **Step 2: Run `npm run test:poe2`; record the new counts**

Expected: 0 errors; `generate_shopping_list`/`create_budget_build` are `skipped` (network) but covered by `test:poe2:live`, offline band/plan tests pass, and the remaining `notSupported` is 8.

- [ ] **Step 3: Update README/parity table and write the report**

The report must state the rate snapshot (league, date, 1 divine = X chaos, 1 exalted = Y chaos), the measured account/IP limits, the 30-minute penalty that forced the 4-slot/4-s pacing, the band algorithm, the real lots used, and what is **not** modelled (0.5.5h mods PoB2 cannot parse, seller response, map-tier availability).

- [ ] **Step 4: Commit**

```bash
git add README.md docs/superpowers/plans/2026-11-25-poe2-tier-d-parity.md docs/superpowers/reports/2026-11-25-poe2-trade-bands-report.md
git commit -m "docs(poe2): trade bands report and parity"
```

## Acceptance

- [x] `generate_shopping_list` and `create_budget_build` answer from real trade2 lots, with league, rate date, 4th lot, median and a search link per slot; at most 3 slots per call, the rest deferred.
- [x] No PoE1 chaos tier text (`< 50 Chaos Orbs`, Tabula Rasa) remains in the PoE2 path.
- [x] `npm run test:poe2` is green offline; `npm run test:poe2:live` is the only path that calls trade2.
- [x] `AGENTS.md` unchanged.

## Status (2026-11-25)

Tasks 1–5 are implemented. Commits: `66da886` (rates), `9353f72` (bands),
`10f977d` (shopping list), `791b595` (budget build), plus the 3-slot/5-s pacing
and offline tests committed with this report.

Offline gate: `{"ok":91,"notSupported":8,"skipped":14}`, 0 errors
(`builds/2026-11-23_poe2-port/logs/plan6-review-fixes.log`).

Live gate: **PASS** end-to-end on 2026-11-25
(`builds/2026-11-23_poe2-port/logs/plan7-live-final.log`): trade2 (168 lots),
compare-trade, import-pobb, bands (10 lots, 4th 2.00 ex, median 6.50 ex),
shopping and budget. The first live re-run hung on `requestsPerSecond: 0.2`; the
limiter now uses integer reservoirs + `minTimeMs`, pinned by
`tests/poe2/trade-limiter.mjs`. The first full gate then failed
`find_weighted_trade_items` because parity started its server without
`POE_SESSION_ID`; parity now loads `.poe-session.env`, and the handler trims a
weighted query on a 400 (`tests/poe2/weighted-trim.mjs`).

Live network parity: **PASS** (`plan6-network-live.log`),
`{"ok":98,"notSupported":8,"skipped":7}`, 0 errors: `search_trade_items`,
`get_item_price`, `find_resistance_gear`, `find_weighted_trade_items`,
`get_leagues`, `get_currency_rates` and `calculate_trading_profit` answered with
real data. `compare_trade_items` has its own live test
(`tests/poe2/compare-trade.mjs`, two real ids); `lua_import_code`,
`lua_import_pobb` and `lua_start`/`lua_stop` are verified in
`docs/superpowers/reports/2026-11-25-poe2-live-verification-report.md`;
shopping/budget have their own live gate.

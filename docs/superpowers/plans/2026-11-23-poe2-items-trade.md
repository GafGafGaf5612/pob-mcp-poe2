# Plan 2 — PoE2 items, trade2, economy, defence

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make trade2, poe.ninja economy, item-text import and the defensive/validation tools work on PoE2 data, with PoB2 measurements as the only proof.

**Architecture:** Keep the existing layers. Transport (`tradeClient`) moves to `/api/trade2` + `realm=poe2`. The query builder emits trade2 filter groups only. Trade2 JSON is converted to PoB2 item text (no `extended.text` in PoE2), then PoB2 parses it. poe.ninja feeds a currency-agnostic economy model built from `core.primary`. Defence/validation read PoE2 stat keys and PoB2's own `Missing*Resist` / `*ResistMax` / `Spirit*` values instead of PoE1 formulas.

**Tech Stack:** TypeScript (Node 22, ESM), Jest, MCP stdio, LuaJIT + PoB2 0.23.1, poe.ninja, GGG trade2 API.

**Spec:** `docs/superpowers/specs/2026-11-23-poe2-port-design.md` (§3.6 trade2, §3.7 poe.ninja, §3.11 price options, §4.2 TypeScript layer, §5 stage 2)

## Global Constraints

- PoE2 only; PoE1 behaviour stays in `E:\pobmcp`. Do not add a dual-mode switch.
- PoB2 is pinned at 0.23.1; never modify the install.
- Do not edit `AGENTS.md`.
- Never print, log, copy into fixtures, or commit `POE_SESSION_ID` / `POESESSID`, account names, whisper text, or the local reference character.
- Every number in code/report comes from a PoB2 measurement, a PoB2/client source line, or a named API response. No invented caps or spreads: use `Missing*Resist`, `*ResistMax`, `SpiritUnreserved`, and `core.primary`.
- Schema changes are additive: no existing tool name, field or enum value is removed or renamed.
- Trade requests are sequential; honour `Retry-After`; no parallel trade calls.
- Unit tests: `node node_modules/jest/bin/jest.js <path> --runInBand --cache=false`.
- Plan gate: `npm run test:poe2` (tsc + boot + reference + trade2 gate; the trade2 gate SKIPs without a session).

## Review Focus

1. **Session leak.** A real session cookie is used by the capture script and the live gate; a reasonable user expects it to never reach a fixture, log, error message or report. Test: sanitizer/capture asserts no `POESESSID`, `account`, `whisper`, `note` keys in committed fixtures (Task 5); gate logs carry no cookie (Task 9).
2. **Runes and sockets in the converter.** PoE2 `fetch` has no `extended.text` and the rune effect appears only in `runeMods`; a reasonable user expects an imported runed item to change stats. Test: `parse_item` on the converted runed body armour yields `unparsed: []` and +60 Life (Task 5 and Task 9).
3. **Price currency semantics.** Omitting `price.option` means Exalted Orb Equivalent; `chaos` means Chaos Orb. A reasonable user expects prices never relabelled. Test: builder omits `option` by default and passes `chaos` unchanged (Task 2); display converts with the economy's own primary (Task 6).
4. **PoE1-only advice/stats in PoE2 output.** A reasonable PoE2 user must not be told to take a pantheon, Brine King, spell suppression, bandits or awakened gems. Test: analyzer/validator output never contains those tokens (Tasks 7, 8); stat search returns trade2 ids only (Task 3).
5. **Rate limits and fetch batching.** A reasonable user expects a 429 to stop instead of hammering, and >10 ids to be batched. Test: 429 throws without retry and `fetchItems` splits into 10-id requests (Task 1).

---

### Task 1: Trade2 transport and leagues

**Files:**
- Modify: `src/services/tradeClient.ts`
- Modify: `src/types/tradeTypes.ts` (add `TradeItem.runeMods`, `desecratedMods`, `mutatedMods`, `sockets[].type`, `sanctified`)
- Test: `tests/unit/tradeClient.test.ts` (keep its batching/cache/retry cases; update the PoE1 URL parsing; add the PoE2 transport cases below)

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `TradeApiClient.searchItems(league: string, query: TradeQuery): Promise<SearchResult>`, `fetchItems(ids: string[], queryId?: string): Promise<ItemListing[]>`, `getLeagues(): Promise<LeagueData>` — all against `https://www.pathofexile.com/api/trade2`, search path `/search/poe2/<league>`, fetch query `realm=poe2`.

- [ ] **Step 1: Write the failing test**

```ts
// appended to tests/unit/tradeClient.test.ts
import { TradeApiClient } from '../../src/services/tradeClient';

describe('trade2 transport', () => {
  afterEach(() => jest.restoreAllMocks());

  it('searches the poe2 realm and sends the session cookie', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(() => ok({ id: 'q1', result: [], total: 0 }));
    process.env.POE_SESSION_ID = 'test-session';
    const client = new TradeApiClient({ requestsPerSecond: 100 });
    await client.searchItems('Forbidden Rites', { query: { status: { option: 'online' }, filters: {} } });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://www.pathofexile.com/api/trade2/search/poe2/Forbidden%20Rites');
    expect((init.headers as Record<string, string>).Cookie).toBe('POESESSID=test-session');
    delete process.env.POE_SESSION_ID;
  });

  it('fetches with query id and realm', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(() => ok({ result: [] }));
    const client = new TradeApiClient({ requestsPerSecond: 100 });
    await client.fetchItems(['a', 'b'], 'q1');
    expect(fetchMock.mock.calls[0][0]).toBe('https://www.pathofexile.com/api/trade2/fetch/a,b?query=q1&realm=poe2');
  });

  it('reads league data for the poe2 realm', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(() =>
      ok({ result: [{ id: 'Forbidden Rites', realm: 'poe2', text: 'Forbidden Rites' }] }));
    const client = new TradeApiClient({ requestsPerSecond: 100 });
    const leagues = await client.getLeagues();
    expect(fetchMock.mock.calls[0][0]).toBe('https://www.pathofexile.com/api/trade2/data/leagues');
    expect(leagues.result[0].realm).toBe('poe2');
  });

  it('treats 429 as final and does not retry', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(() =>
      Promise.resolve(new Response('rate limited', { status: 429, headers: { 'Retry-After': '7' } })));
    const client = new TradeApiClient({ requestsPerSecond: 100, maxRetries: 3, retryBaseDelayMs: 1 });
    await expect(client.searchItems('Forbidden Rites', { query: { filters: {} } })).rejects.toThrow(/Rate limited/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node node_modules/jest/bin/jest.js tests/unit/tradeClient.test.ts --runInBand --cache=false`
Expected: FAIL — URL has `/api/trade/search/` (no poe2), no `realm=poe2`.

- [ ] **Step 3: Implement**

In `tradeClient.ts`: `baseUrl = 'https://www.pathofexile.com/api/trade2'`; search path `${baseUrl}/search/poe2/${encodeURIComponent(league)}`; fetch URL `${baseUrl}/fetch/${ids}${queryId ? `?query=${queryId}&realm=poe2` : '?realm=poe2'}`; `getLeagues` → `${baseUrl}/data/leagues`; User-Agent `pob-mcp-poe2/1.0`; rate-limit parsing prefers `X-Rate-Limit-Account` + `X-Rate-Limit-Account-State`, falls back to the `Ip` pair. Add the PoE2 item fields to `TradeItem` (all optional).

- [ ] **Step 4: Run it to verify it passes**

Run: `node node_modules/jest/bin/jest.js tests/unit/tradeClient.test.ts --runInBand --cache=false`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/services/tradeClient.ts src/types/tradeTypes.ts tests/unit/tradeClient.test.ts
git commit -m "feat(poe2): move the trade client to trade2"
```

---

### Task 2: Trade2 query builder

**Files:**
- Modify: `src/services/tradeQueryBuilder.ts`
- Test: `tests/unit/poe2/tradeQueryBuilder.test.ts`

**Interfaces:**
- Consumes: `TradeQuery` from Task 1.
- Produces: `TradeQueryBuilder.withType(type)` (PoE2 category map), `withPriceRange(min?, max?, currency?)` (omits `option` when `currency` is `undefined`), `withDefenses(ar?, ev?, es?)` writing `equipment_filters`, `withSpirit(min?, max?)`, `withRuneSockets(min?, max?)`, `withLinks()` throwing `PoE2 items have no links; use support slots`, `withSockets()` throwing `PoE2 sockets are rune sockets; use withRuneSockets`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/unit/poe2/tradeQueryBuilder.test.ts
import { TradeQueryBuilder } from '../../../src/services/tradeQueryBuilder.js';

describe('trade2 query builder', () => {
  it('maps PoE2 item types to trade2 categories', () => {
    expect(new TradeQueryBuilder().withType('spear').build().query.filters?.type_filters?.filters?.category?.option)
      .toBe('weapon.spear');
    expect(new TradeQueryBuilder().withType('quarterstaff').build().query.filters?.type_filters?.filters?.category?.option)
      .toBe('weapon.warstaff');
    expect(new TradeQueryBuilder().withType('focus').build().query.filters?.type_filters?.filters?.category?.option)
      .toBe('armour.focus');
  });

  it('omits the price option by default (Exalted Orb equivalent)', () => {
    const price = new TradeQueryBuilder().withPriceRange(1, 5).build()
      .query.filters?.trade_filters?.filters?.price;
    expect(price).toEqual({ min: 1, max: 5 });
    const chaos = new TradeQueryBuilder().withPriceRange(1, 5, 'chaos').build()
      .query.filters?.trade_filters?.filters?.price;
    expect(chaos?.option).toBe('chaos');
  });

  it('uses equipment_filters for defence and spirit', () => {
    const filters = new TradeQueryBuilder()
      .withDefenses({ min: 500 }, { min: 100 }, { min: 50 })
      .withSpirit(30)
      .build().query.filters as any;
    expect(filters.equipment_filters.filters).toMatchObject({
      ar: { min: 500 }, ev: { min: 100 }, es: { min: 50 }, spirit: { min: 30 },
    });
    expect(filters.armour_filters).toBeUndefined();
  });

  it('refuses PoE1 link and colour socket filters', () => {
    expect(() => new TradeQueryBuilder().withLinks(5)).toThrow(/no links/);
    expect(() => new TradeQueryBuilder().withSockets(1, 1, 1, 0)).toThrow(/rune sockets/);
  });

  it('keeps pseudo resistance ids and and-group stats', () => {
    const q = new TradeQueryBuilder().withResistances({ fire: 40, cold: 40, lightning: 40 }).build();
    expect(q.query.stats?.[0].filters.map((f) => f.id)).toEqual([
      'pseudo.pseudo_total_fire_resistance',
      'pseudo.pseudo_total_cold_resistance',
      'pseudo.pseudo_total_lightning_resistance',
    ]);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node node_modules/jest/bin/jest.js tests/unit/poe2/tradeQueryBuilder.test.ts --runInBand --cache=false`
Expected: FAIL — `weapon.bow`-era map, `armour_filters`, default `chaos`, no throws.

- [ ] **Step 3: Implement**

Replace the category map with trade2 ids: `boots/gloves/helmet/body armour/chest/shield/buckler/focus/quiver/ring/amulet/belt/jewel/bow/crossbow/wand/sceptre/staff/quarterstaff→weapon.warstaff/spear/flail/claw/dagger/one hand sword→weapon.onesword/two hand sword→weapon.twosword/one hand axe→weapon.oneaxe/two hand axe→weapon.twoaxe/one hand mace→weapon.onemace/two hand mace→weapon.twomace/life flask→flask.life/mana flask→flask.mana/charm→flask.charm/waystone→map.waystone/tablet→map.tablet/rune→currency.rune/soul core→currency.soulcore/omen→currency.omen`. `withPriceRange` default `currency?: string` and spread `option` only when defined. `withDefenses` writes `equipment_filters.filters.{ar,ev,es}`. Add `withSpirit(min?, max?)` → `equipment_filters.filters.spirit`. `withRuneSockets(min?, max?)` → `equipment_filters.filters.rune_sockets`. `withLinks`/`withSockets` throw the exact messages above.

- [ ] **Step 4: Run it to verify it passes**

Run: `node node_modules/jest/bin/jest.js tests/unit/poe2/tradeQueryBuilder.test.ts --runInBand --cache=false`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add src/services/tradeQueryBuilder.ts tests/unit/poe2/tradeQueryBuilder.test.ts
git commit -m "feat(poe2): build trade2 queries with PoE2 categories"
```

---

### Task 3: Trade2 stat feed and StatMapper

**Files:**
- Create: `scripts/generate-trade2-stats.mjs`
- Create: `src/data/trade2Stats.generated.ts` (generated)
- Modify: `src/services/statMapper.ts`
- Test: `tests/unit/poe2/statMapper.test.ts`

**Interfaces:**
- Consumes: `https://www.pathofexile.com/api/trade2/data/stats` (public).
- Produces: `TRADE2_STATS: readonly Trade2StatEntry[]` (`{id, text, type}`), `class StatMapper { fuzzySearch(query: string, limit?: number): StatMapping[] }` where `StatMapping` keeps `{pobName, tradeId, category, aliases, description?}`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/unit/poe2/statMapper.test.ts
import { StatMapper } from '../../../src/services/statMapper.js';
import { TRADE2_STATS } from '../../../src/data/trade2Stats.generated.js';

describe('PoE2 stat mapper', () => {
  it('loads the full trade2 feed (groups flattened)', () => {
    expect(TRADE2_STATS.length).toBeGreaterThan(7000);
    expect(TRADE2_STATS.some((s) => s.type === 'pseudo')).toBe(true);
    expect(TRADE2_STATS.some((s) => s.id === 'pseudo.pseudo_total_life')).toBe(true);
    expect(TRADE2_STATS.some((s) => s.id.startsWith('rune.'))).toBe(true);
  });

  it('finds a pseudo stat by its trade text', () => {
    const hit = new StatMapper().fuzzySearch('total maximum life')[0];
    expect(hit.tradeId).toBe('pseudo.pseudo_total_life');
    expect(hit.category).toBe('pseudo');
  });

  it('never returns PoE1-only ids', () => {
    const ids = new StatMapper().fuzzySearch('spell suppression', 20).map((s) => s.tradeId);
    expect(ids.every((id) => !id.startsWith('explicit.stat_') || id.includes('suppression'))).toBe(true);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node node_modules/jest/bin/jest.js tests/unit/poe2/statMapper.test.ts --runInBand --cache=false`
Expected: FAIL — `trade2Stats.generated.js` does not exist.

- [ ] **Step 3: Implement**

`scripts/generate-trade2-stats.mjs`: `fetch('https://www.pathofexile.com/api/trade2/data/stats')`, abort after 30 s, `fail()` unless status 200, flatten `result.flatMap(g => g.entries)`, require `>= 7000`, write `src/data/trade2Stats.generated.ts` with `export interface Trade2StatEntry { id: string; text: string; type: string }` and `export const TRADE2_STATS: readonly Trade2StatEntry[] = [...]`. Add `--check` that re-fetches and compares. `StatMapper`: delete the hand-written `STAT_MAPPINGS`; build `allStats` from `TRADE2_STATS` (`pobName = text`, `tradeId = id`, `category = id.split('.')[0] as StatMapping['category']`, `aliases = []`); keep `fuzzySearch` algorithm untouched. Run the generator once and commit the output.

- [ ] **Step 4: Run it to verify it passes**

Run: `node node_modules/jest/bin/jest.js tests/unit/poe2/statMapper.test.ts --runInBand --cache=false`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add scripts/generate-trade2-stats.mjs src/data/trade2Stats.generated.ts src/services/statMapper.ts tests/unit/poe2/statMapper.test.ts
git commit -m "feat(poe2): generate the trade2 stat table for stat search"
```

---

### Task 4: PoE2 item-format tables and rune parsing

**Files:**
- Modify: `scripts/generate-item-format.mjs` (read PoB2)
- Modify: `src/data/itemFormat.generated.ts` (regenerated)
- Modify: `src/services/itemParser.ts`
- Test: `tests/unit/poe2/itemParser.poe2.test.ts`

**Interfaces:**
- Consumes: PoB2 `Classes/Item.lua` via `resolveConfiguredPoBLayout()`.
- Produces: `ParsedItem.runes: string[]`, `ParsedItem.sockets?: number`, `ParsedModLine.type` adds `'rune'`; `parseItem(text): ParsedItem` classifies `{enchant}{rune}` lines as `rune` and does not spend the `Implicits: N` budget on tagged lines.

- [ ] **Step 1: Write the failing test**

```ts
// tests/unit/poe2/itemParser.poe2.test.ts
import { parseItem } from '../../../src/services/itemParser.js';

const runed = [
  'Rarity: RARE',
  'Test Cuirass',
  'Steel Plate',
  'Armour: 274',
  'Quality: 20',
  'Sockets: S',
  'Rune: Greater Body Rune',
  'LevelReq: 65',
  'Implicits: 3',
  '{enchant}{rune}+60 to maximum Life',
  '{enchant}{rune}Bonded: +20 to maximum Life',
  '{enchant}{rune}Bonded: +20 to maximum Mana',
  '+80 to maximum Life',
].join('\n');

describe('PoE2 item text', () => {
  it('reads Sockets and Rune lines', () => {
    const item = parseItem(runed);
    expect(item.runes).toEqual(['Greater Body Rune']);
    expect(item.sockets).toBe(1);
    expect(item.unknown).toEqual([]);
  });

  it('classifies rune lines without swallowing the explicit mod', () => {
    const item = parseItem(runed);
    expect(item.mods.filter((m) => m.type === 'rune')).toHaveLength(3);
    expect(item.explicits.map((m) => m.text)).toEqual(['+80 to maximum Life']);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node node_modules/jest/bin/jest.js tests/unit/poe2/itemParser.poe2.test.ts --runInBand --cache=false`
Expected: FAIL — `runes` undefined, rune lines land in `implicits`, explicit mod swallowed.

- [ ] **Step 3: Implement**

`scripts/generate-item-format.mjs`: use `resolveConfiguredPoBLayout()` (import from `build/utils/pobLayout.js`), take `layout.src`, so a PoE2 run reads the PoB2 `Classes/Item.lua`. Verify the regenerated file contains `Rune`, `Sockets`, `Spirit`, `Charm Slots` in `SPEC_KEYS` and `rune` in `LINE_FLAGS`; if `LINE_FLAGS` is not scraped from the same table, extend the scraper to read the domain table at `Item.lua:78`. In `itemParser.ts`: add `runes: string[]` and `sockets?: number` to `ParsedItem`; on `key === 'Rune'` push `value`; on `key === 'Sockets'` set `sockets = (value.match(/S/g) ?? []).length`; classify a line whose flags include `rune` as `type: 'rune'` (push to `implicits` too) and whose flags include `enchant` as `enchant` without consuming `implicitCount`; only untagged lines decrement the budget.

- [ ] **Step 4: Run it to verify it passes**

Run: `node node_modules/jest/bin/jest.js tests/unit/poe2/itemParser.poe2.test.ts --runInBand --cache=false`
Expected: PASS (2 tests). Also run `npm run generate:item-format:check` → PASS (with `POB_GAME=poe2`).

- [ ] **Step 5: Commit**

```bash
git add scripts/generate-item-format.mjs src/data/itemFormat.generated.ts src/services/itemParser.ts tests/unit/poe2/itemParser.poe2.test.ts
git commit -m "feat(poe2): regenerate item tables from PoB2 and parse runes"
```

---

### Task 5: Trade2 JSON → PoB2 item text

**Files:**
- Create: `tools/poe2/capture-trade2-fixtures.mjs`
- Create: `tests/fixtures/poe2/trade2/item-bow.json`
- Create: `tests/fixtures/poe2/trade2/item-runed-helmet.json`
- Create: `tests/fixtures/poe2/trade2/item-magic-helmet.json`
- Modify: `src/services/itemParser.ts`
- Test: `tests/unit/poe2/itemTextBuilder.test.ts`

**Interfaces:**
- Consumes: `TradeItem` from Task 1, `stripColourCodes`.
- Produces: `stripTradeMarkup(text: string): string` (turns `[Display|Value]` into `Value`, `[Value]` into `Value`); `itemListingToPobText(item: TradeItem): string` producing a PoB2-parsable text block.

- [ ] **Step 1: Capture sanitized fixtures**

Write `tools/poe2/capture-trade2-fixtures.mjs`: read `.poe-session.env` only for the cookie (never print it), search+fetch four items (rare bow; helmet with `rune_sockets >= 1` and a rune stat; magic helmet; rare ring with an implicit), and write **only** `result[i].item`, never `listing`, `account`, `whisper`, `id`, `note`. It must exit non-zero if a saved file contains `POESESSID`, `account`, `whisper` or `note`. Run it once.

- [ ] **Step 2: Write the failing test**

```ts
// tests/unit/poe2/itemTextBuilder.test.ts
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { itemListingToPobText, parseItem, stripTradeMarkup } from '../../../src/services/itemParser.js';

const fixture = (name: string) =>
  JSON.parse(readFileSync(join('tests/fixtures/poe2/trade2', name), 'utf8'));

describe('trade2 item text', () => {
  it('strips trade markup', () => {
    expect(stripTradeMarkup('[Physical|Physical] Damage')).toBe('Physical Damage');
    expect(stripTradeMarkup('+23 to [Armour|Armour]')).toBe('+23 to Armour');
  });

  it('converts a rare bow into PoB2 text', () => {
    const text = itemListingToPobText(fixture('item-bow.json'));
    expect(text).toContain('Item Class: Bows');
    expect(text).toContain('Rarity: Rare');
    expect(text).toContain('Physical Damage:');
    expect(text).toMatch(/Requires: Level \d+/);
    expect(text).not.toContain('[');
    const parsed = parseItem(text);
    expect(parsed.unknown).toEqual([]);
    expect(parsed.explicits.length).toBeGreaterThan(0);
  });

  it('emits sockets and rune mods for a runed item', () => {
    const text = itemListingToPobText(fixture('item-runed-helmet.json'));
    expect(text).toMatch(/^Sockets: S/m);
    expect(text).toMatch(/^Rune: Greater Body Rune$/m);
    expect(text).toContain('{enchant}{rune}+60 to maximum Life');
    const parsed = parseItem(text);
    expect(parsed.runes).toEqual(['Greater Body Rune']);
    expect(parsed.mods.filter((m) => m.type === 'rune')).toHaveLength(3);
  });

  it('keeps the magic affix name and base apart', () => {
    const text = itemListingToPobText(fixture('item-magic-helmet.json'));
    const parsed = parseItem(text);
    expect(parsed.rarity).toBe('MAGIC');
    expect(parsed.base.length).toBeGreaterThan(0);
    expect(parsed.unknown).toEqual([]);
  });
});
```

- [ ] **Step 3: Run it to verify it fails**

Run: `node node_modules/jest/bin/jest.js tests/unit/poe2/itemTextBuilder.test.ts --runInBand --cache=false`
Expected: FAIL — `itemListingToPobText`/`stripTradeMarkup` not exported.

- [ ] **Step 4: Implement**

`stripTradeMarkup`: `/\[([^\]|]+)\|([^\]]+)\]/g → $2`, then `/\[([^\]]+)\]/g → $1`. `itemListingToPobText`:
1. `Item Class:` from `properties[0]?.name` mapped to PoB's plural (`Helmet→Helmets`, `Body Armour→Body Armours`, `Focus→Foci`, `Bow→Bows`, `Quarterstaff→Quarterstaves`, `Waystone→Waystones`, …); fall back to `extended.category`.
2. `Rarity:` from `item.rarity` (uppercase) or `frameType` (0 normal, 1 magic, 2 rare, 3 unique).
3. `item.name`, `item.typeLine` (both when `name` is non-empty; for rare/magic this matches validated PoB2 parses).
4. `Properties`: every `properties` entry with values, `stripTradeMarkup(name): values.join(', ')`; skip value-less entries. Emit `Quality: <n>` when a Quality property exists.
5. `Sockets: S …` from `item.sockets?.length`, then one `Rune:` line per socket index: `socketedItems.find(s => s.socket === i)?.typeLine ?? 'None'`.
6. Requirements as one line: `Requires: Level N, N Str, N Dex, N Int` (Level first; omit zero/missing).
7. `Implicits: N` where `N = implicitMods + enchantMods + runeMods`; then implicit lines untagged, `{enchant}<line>` for enchant mods, `{enchant}{rune}<line>` for each `runeMods[].description`.
8. `craftedMods` → `{crafted}`, `fracturedMods` → `{fractured}`, `desecratedMods` → `{desecrated}`, then `explicitMods`, all stripped.

- [ ] **Step 5: Run it to verify it passes**

Run: `node node_modules/jest/bin/jest.js tests/unit/poe2/itemTextBuilder.test.ts --runInBand --cache=false`
Expected: PASS (4 tests).

- [ ] **Step 6: Commit**

```bash
git add tools/poe2/capture-trade2-fixtures.mjs tests/fixtures/poe2/trade2 src/services/itemParser.ts tests/unit/poe2/itemTextBuilder.test.ts
git commit -m "feat(poe2): convert trade2 listings into PoB2 item text"
```

---

### Task 6: poe.ninja PoE2 economy

**Files:**
- Modify: `src/services/poeNinjaClient.ts`
- Modify: `src/handlers/poeNinjaHandlers.ts`
- Test: `tests/unit/poe2/poeNinjaClient.test.ts`
- Fixture: `tests/fixtures/poe2/ninja/economy-currency.json` (sanitized snapshot of `builds/2026-11-23_poe2-port/ninja_poe2_currency.json`)

**Interfaces:**
- Consumes: `https://poe.ninja/poe2/api/economy/exchange/current/overview?league=<league>&type=Currency`.
- Produces: `interface EconomyOverview { primary: string; secondary: string; items: EconomyItem[]; lines: EconomyLine[] }`; `constructor(options?: { cacheTTL?: number })`; `getEconomyOverview(league): Promise<EconomyOverview>`; `getExchangeMap(league): Promise<Map<string, number>>` (units of a currency per 1 primary, keyed by id, name and detailsId); `convert(amount: number, from: string, to: string, league: string): Promise<number>`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/unit/poe2/poeNinjaClient.test.ts
import { readFileSync } from 'node:fs';
import { normalizeEconomyOverview, PoeNinjaClient } from '../../../src/services/poeNinjaClient.js';

const raw = JSON.parse(readFileSync('tests/fixtures/poe2/ninja/economy-currency.json', 'utf8'));

describe('poe.ninja PoE2 economy', () => {
  it('normalizes rates against the feed primary, not a hardcoded base', () => {
    const overview = normalizeEconomyOverview(raw);
    expect(overview.primary).toBe(raw.core.primary);
    const map = new Map(overview.lines.map((l) => [l.id, l.unitsPerPrimary]));
    expect(map.get(overview.primary)).toBe(1);
    expect(map.get('exalted')).toBeCloseTo(1 / raw.lines.find((l: any) => l.id === 'exalted').primaryValue, 6);
  });

  it('answers a conversion in both directions', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify(raw), { status: 200 }));
    const client = new PoeNinjaClient({ cacheTTL: 0 });
    const divines = await client.convert(1, 'divine', 'exalted', 'Forbidden Rites');
    expect(divines).toBeGreaterThan(1);
    const back = await client.convert(divines, 'exalted', 'divine', 'Forbidden Rites');
    expect(back).toBeCloseTo(1, 6);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node node_modules/jest/bin/jest.js tests/unit/poe2/poeNinjaClient.test.ts --runInBand --cache=false`
Expected: FAIL — client hits `/poe1/`, `normalizeEconomyOverview` missing.

- [ ] **Step 3: Implement**

Base URL `https://poe.ninja/poe2/api/economy/exchange/current`. `normalizeEconomyOverview(raw)` returns `{primary, secondary, items, lines: raw.lines.map(l => ({id, primaryValue: l.primaryValue, unitsPerPrimary: 1 / l.primaryValue}))}`; treat the primary's own line as 1. `getExchangeMap` keys each item by `id`, `name`, `detailsId`; `convert` = `amount / fromRate * toRate`. Handlers: `get_currency_rates` prints `Primary: <primary>` and each rate as `<x> <id> per 1 <primary>`, with no "chaos" wording unless chaos is primary; `calculate_trading_profit` uses `convert` per hop and labels the rate source; `find_arbitrage` returns `notSupported` via the Task 9 helper (single rate per currency — no bid/ask spread in the PoE2 feed).

- [ ] **Step 4: Run it to verify it passes**

Run: `node node_modules/jest/bin/jest.js tests/unit/poe2/poeNinjaClient.test.ts --runInBand --cache=false`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add src/services/poeNinjaClient.ts src/handlers/poeNinjaHandlers.ts tests/fixtures/poe2/ninja tests/unit/poe2/poeNinjaClient.test.ts
git commit -m "feat(poe2): read the poe.ninja PoE2 economy with its own primary"
```

---

### Task 7: PoE2 defensive analyzer

**Files:**
- Modify: `src/defensiveAnalyzer.ts`
- Modify: `src/handlers/optimizationHandlers.ts` (formatting)
- Modify: `src/services/resistanceSweep.ts` (only if a field rename breaks it)
- Test: `tests/unit/poe2/defensiveAnalyzer.poe2.test.ts`

**Interfaces:**
- Consumes: `StatsExport` with PoE2 keys (`Spirit`, `SpiritUnreserved`, `DeflectChance`, `EvadeChance`, `EffectiveBlockChance`, `BlockChanceMax`, `Missing*Resist`, `TotalEHP`).
- Produces: `analyzeDefenses(stats): DefensiveAnalysis` with `avoidance: { evadeChance; deflectChance; blockChance; effectiveBlockChance; armour; evasion }` (no `spellSuppression`), `spirit: { reserved; unreserved }`, and `resistances.<type>.missing` taken from `Missing*Resist`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/unit/poe2/defensiveAnalyzer.poe2.test.ts
import { analyzeDefenses } from '../../../src/defensiveAnalyzer.js';

const stats = {
  Life: 2807, Mana: 708, EnergyShield: 0, Armour: 8886, Evasion: 571,
  FireResist: 75, ColdResist: 75, LightningResist: 75, ChaosResist: 29,
  MissingFireResist: 0, MissingColdResist: 0, MissingLightningResist: 0, MissingChaosResist: 46,
  Spirit: 100, SpiritUnreserved: -58, SpiritReserved: 100,
  BlockChance: 0, BlockChanceMax: 50, EffectiveBlockChance: 0,
  DeflectChance: 0, EvadeChance: 6, TotalEHP: 10378.47,
};

describe('PoE2 defence analysis', () => {
  it('reports spirit deficit and PoE2 avoidance layers', () => {
    const a = analyzeDefenses(stats);
    expect(a.avoidance).toMatchObject({ evadeChance: 6, deflectChance: 0, blockChance: 0 });
    expect(a.spirit).toMatchObject({ reserved: 100, unreserved: -58 });
    expect(a.recommendations.some((r) => /spirit/i.test(r.issue))).toBe(true);
  });

  it('never recommends PoE1-only systems', () => {
    const text = JSON.stringify(analyzeDefenses(stats));
    for (const banned of ['pantheon', 'Brine King', 'spell suppression', 'bandit', 'awakened']) {
      expect(text.toLowerCase()).not.toContain(banned.toLowerCase());
    }
  });

  it('uses Missing*Resist for the resistance gap', () => {
    const a = analyzeDefenses(stats);
    expect(a.resistances.chaos.missing).toBe(46);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node node_modules/jest/bin/jest.js tests/unit/poe2/defensiveAnalyzer.poe2.test.ts --runInBand --cache=false`
Expected: FAIL — `spirit`/`avoidance.deflectChance` missing, suppression text present.

- [ ] **Step 3: Implement**

Add `spirit: {reserved, unreserved}`; compute deficit recommendation when `SpiritUnreserved < 0` ("reserve less Spirit or add Spirit"), and a warning at 0. Rename avoidance fields; remove suppression/dodge text and PoE1 advice. Resistance entries read `Missing<Type>Resist` first, else `*ResistMax - *Resist` (cap from `*ResistMax`, never a hardcoded 75). Keep `analyzeMaxHits` as-is (PoE2 exports `*MaximumHitTaken`). Update `formatDefensiveAnalysis` to print the new fields in PoE2 terms.

- [ ] **Step 4: Run it to verify it passes**

Run: `node node_modules/jest/bin/jest.js tests/unit/poe2/defensiveAnalyzer.poe2.test.ts --runInBand --cache=false`
Expected: PASS (3 tests). Also `node node_modules/jest/bin/jest.js tests/unit/analyzeDefensesGuard.test.ts --runInBand` → PASS.

- [ ] **Step 5: Commit**

```bash
git add src/defensiveAnalyzer.ts src/handlers/optimizationHandlers.ts src/services/resistanceSweep.ts tests/unit/poe2/defensiveAnalyzer.poe2.test.ts
git commit -m "feat(poe2): analyze PoE2 defences and Spirit"
```

---

### Task 8: PoE2 build validation

**Files:**
- Modify: `src/services/validationService.ts`
- Test: `tests/unit/poe2/validationService.poe2.test.ts`

**Interfaces:**
- Consumes: `validateBuild(build, flaskAnalysis, luaStats)` unchanged signature.
- Produces: issues that use `Missing*Resist`, `SpiritUnreserved`, `ManaUnreserved`; no PoE1 systems.

- [ ] **Step 1: Write the failing test**

```ts
// tests/unit/poe2/validationService.poe2.test.ts
import { ValidationService } from '../../../src/services/validationService.js';

const build = { Build: { className: 'Mercenary', ascendClassName: 'Gemling Legionnaire', level: '93' } } as any;
const stats = {
  Life: 2807, EnergyShield: 0, ManaUnreserved: 708, SpiritUnreserved: -58,
  FireResist: 75, ColdResist: 75, LightningResist: 75, ChaosResist: 29,
  MissingFireResist: 0, MissingColdResist: 0, MissingLightningResist: 0, MissingChaosResist: 46,
};

describe('PoE2 build validation', () => {
  it('flags negative Spirit and the chaos gap', () => {
    const result = new ValidationService().validateBuild(build, null, stats);
    const text = JSON.stringify(result).toLowerCase();
    expect(text).toContain('spirit');
    expect(text).toContain('chaos resistance');
    expect(result.isValid).toBe(false);
  });

  it('does not mention PoE1 systems', () => {
    const text = JSON.stringify(new ValidationService().validateBuild(build, null, stats)).toLowerCase();
    for (const banned of ['pantheon', 'brine king', 'spell suppression', 'bandit', 'enlighten', 'awakened']) {
      expect(text).not.toContain(banned);
    }
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node node_modules/jest/bin/jest.js tests/unit/poe2/validationService.poe2.test.ts --runInBand --cache=false`
Expected: FAIL — Brine King/Enlighten/suppression strings present, Spirit not checked.

- [ ] **Step 3: Implement**

`validateResistances`: use `Missing*Resist` when present (critical if > 0 for elements, warning for chaos) and only fall back to `*ResistMax - *Resist` when absent. `validateDefenses`: add `SpiritUnreserved < 0` as critical ("Spirit is over-reserved"), `0` as warning; keep life/ES checks. `validateMana`: drop "Enlighten Support" and other PoE1 gem advice; use "reduce Spirit/Mana reservation" wording. `validateImmunities`: remove Brine King/pantheon text; refer to charms/flask suffixes only if `flaskAnalysis` provides them. `validateDefensiveLayers`: block/deflect/evasion, no suppression/dodge. `validateDamageScaling`: remove the unverified "40% elemental resistance" line.

- [ ] **Step 4: Run it to verify it passes**

Run: `node node_modules/jest/bin/jest.js tests/unit/poe2/validationService.poe2.test.ts --runInBand --cache=false`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add src/services/validationService.ts tests/unit/poe2/validationService.poe2.test.ts
git commit -m "feat(poe2): validate resistance gaps, Spirit and mana"
```

---

### Task 9: Handler wiring, notSupported helper, live trade2 gate

**Files:**
- Create: `src/utils/notSupported.ts`
- Modify: `src/handlers/tradeHandlers.ts`
- Modify: `src/services/costBenefitAnalyzer.ts`
- Modify: `src/handlers/clusterJewelHandlers.ts`, `src/handlers/jewelAdvisorHandlers.ts` (`suggest_watchers_eye`)
- Modify: `src/server/toolSchemas.ts` (descriptions only, additive)
- Create: `tests/poe2/trade2.mjs`
- Modify: `package.json`
- Create: `docs/superpowers/reports/2026-11-23-poe2-plan2-report.md`
- Test: `tests/unit/poe2/notSupported.test.ts`, live gate

**Interfaces:**
- Consumes: Tasks 1–8.
- Produces: `notSupported(tool: string, reason: string): { content: [{ type: 'text'; text: string }] }` with text `notSupported: <tool> — <reason>`; `tests/poe2/trade2.mjs` exit 0 with `SKIP` when `POE_SESSION_ID` is absent.

- [ ] **Step 1: Write the failing test**

```ts
// tests/unit/poe2/notSupported.test.ts
import { notSupported } from '../../../src/utils/notSupported.js';

test('names the tool and the reason', () => {
  const result = notSupported('search_cluster_jewels', 'PoE2 has no cluster jewels');
  expect(result.content[0].text).toBe('notSupported: search_cluster_jewels — PoE2 has no cluster jewels');
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node node_modules/jest/bin/jest.js tests/unit/poe2/notSupported.test.ts --runInBand --cache=false`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the helper and wire it**

Create `notSupported`. In `tradeHandlers.ts`: default `price_currency = undefined`; display prices as `<amount> <currency>` plus `≈ <x> <primary>` from `getExchangeMap`; `getLeagues` stays trade2; reject `min_links` with `PoE2 items have no links; use support slots`; make `handleFindWeightedTradeItems`/`handleGenerateWeightedTradeQuery` return `notSupported(..., 'PoE2 stat weights arrive in Plan 3')`. `CostBenefitAnalyzer.analyzeItem` takes the exchange map and computes `priceInPrimary` (amount ÷ unitsPerPrimary[currency]); rename the chaos-only wording. Cluster jewel handlers return `notSupported(..., 'PoE2 has no cluster jewels')`; `suggest_watchers_eye` returns `notSupported(..., 'Watcher's Eye is not in PoB2 0.23.1 data')` (verified: no match for `Watcher's Eye` under PoB2 `Data/`). Update trade/ninja schema descriptions to say Exalted/Divine and trade2.

- [ ] **Step 4: Write the live gate**

`tests/poe2/trade2.mjs`: if `POESESSID`/`POE_SESSION_ID` missing → log `SKIP` and exit 0. Otherwise: `getLeagues` contains `Forbidden Rites`; search `armour.chest` with `pseudo.pseudo_total_life >= 60` and no price option; fetch 1; `itemListingToPobText`; `parse_item` → `unparsed: []`; load a level-90 blank build; record Life; `add_item_text` to `Body Armour`; assert Life increased; fetch the ninja economy and assert `convert(1, primary, secondary)` ≠ 1. Append to `builds/2026-11-23_poe2-port/logs/trade2.log` (never the cookie).

- [ ] **Step 5: Run unit + live gate**

Run: `node node_modules/jest/bin/jest.js tests/unit/poe2 --runInBand --cache=false` → PASS.
Run: `node tests/poe2/trade2.mjs` → PASS (or SKIP with no session), and `npm run test:poe2` → PASS.

- [ ] **Step 6: Write the report and commit**

`docs/superpowers/reports/2026-11-23-poe2-plan2-report.md`: gate output, fixture provenance, which goods were tested, what was not verified (support-slot cap has no PoB2 data; PoE2 argument that a rune's `Bonded` lines are engine-derived), and the exact PoE2 price semantics. Then:

```bash
git add src/utils/notSupported.ts src/handlers src/server/toolSchemas.ts tests/poe2/trade2.mjs package.json tests/unit/poe2/notSupported.test.ts docs/superpowers/reports/2026-11-23-poe2-plan2-report.md
git commit -m "feat(poe2): wire trade2 handlers and add the live trade gate"
```

---

## Acceptance

- [ ] `npm run test:poe2` passes; the trade gate runs or SKIPs without a session.
- [ ] A real trade2 lot converts to PoB2 text with `unparsed: []` and changes a build stat.
- [ ] A runed item's `Rune:`/`runeMods` survive the converter and change Life in PoB2.
- [ ] Economy output names its primary currency and converts Exalted/Divine/Chaos with the feed's own rates.
- [ ] Defence and validation output never names pantheon, Brine King, spell suppression, bandits or awakened gems.
- [ ] No fixture/log/report contains a session cookie, account name or whisper.
- [ ] Every remaining PoE1-only tool touched here returns `notSupported` with a reason instead of failing.

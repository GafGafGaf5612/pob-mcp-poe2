// Craft-base finder: instead of buying a finished rare, find a rare with the key mods
// and an open prefix/suffix, then finish it with the deterministic crafting bench.
// Every listing is re-checked in PoB; every bench craft is checked against the 3.30
// client bench table (level, group, cost) before it is simulated.
//
//   node ../../tools/trade/craft_base.mjs <build.xml> <spec.json>
//
// Spec (JSON):
// {
//   "slot": "Body Armour",
//   "base": "Majestic Plate",              // or "bases": ["...", "..."]
//   "capDiv": 10,                          // max price for the base, divine
//   "open": "prefix",                      // "prefix" | "suffix" | "any" | {"prefix":1,"suffix":1}
//   "ilvl": 86,                            // min item level; must be >= the bench mod level
//   "keyMods": [{"id":"pseudo.pseudo_total_life","min":80}],
//   "req": {"str":{"max":368},"int":{"max":155}},   // attr caps the character can wear
//   "links": 6,                            // main 6L; omit for non-link slots
//   "benchGroups": ["IncreasedLife","FireResistance"], // optional; default = common budget crafts
//   "exalt": true,                         // compute exalt odds for the open type
//   "limit": 8                             // listings to fetch/simulate
// }
//
// Evidence:
//   - empty_prefix/suffix filters: live Covens tests 2026-11-22; max:0 is broken, use min only.
//   - bench costs/levels: client 3.30 CraftingBenchOptions + Mods (craft_data.lua reads PoB data).
//   - bench applies the max of its range: live +8% Quality of Socketed Gems (range 7-8).
//   - PoB does NOT enforce ilvl/group: it accepted {crafted}+85 life on ilvl 1 and two
//     Fire Resistance mods of the same group. This tool checks both itself.
//   - fetch.extended has no prefixes/suffixes; never read those fields (stale TS type).
//   - crafted.* trade stats include 3.30 rune/crafted extras, not only the bench.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { connect } from "../lib/pobmcp.mjs";
import { bn, rates, TOOLS } from "../lib/paths.mjs";
import { parsePobNumber } from "../lib/format.mjs";
import { POB_CMD, POB_SRC } from "../lib/freshness.mjs";
import {
  benchCost,
  benchLegal,
  bestBenchText,
  exaltGroupProbabilities,
  groupsFromTradeMods,
  maxLine,
  normalizeItemLine,
  openCountsFromGroups,
  parseSimDeltas,
  tradeQuery,
} from "./craft_base_lib.mjs";

const LEAGUE = process.env.POE_LEAGUE || "Covens";
const UA = "pob-mcp-craft-base/0.1";
const CHECK_FILE = path.join(TOOLS, "trade", "craft_data.check.json");
let RATES_CACHE = null;
const getRates = () => (RATES_CACHE ??= rates());
const DEFAULT_BENCH_GROUPS = new Set([
  "IncreasedLife",
  "FireResistance",
  "ColdResistance",
  "LightningResistance",
  "LocalEnergyShield",
  "LocalEnergyShieldPercent",
  "ChanceToSuppressSpells",
  "MovementVelocity",
  "AllAttributes",
  "Strength",
  "Dexterity",
  "Intelligence",
  "FireAndChaosDamageResistance",
  "ColdAndChaosDamageResistance",
  "LightningAndChaosDamageResistance",
  "LocalIncreasedArmourAndLife",
  "LocalIncreasedEvasionAndLife",
  "LocalIncreasedEnergyShieldAndLife",
  "LocalIncreasedArmourAndEvasionAndLife",
  "LocalIncreasedArmourAndEnergyShieldAndLife",
  "LocalIncreasedEvasionAndEnergyShieldAndLife",
]);

const argv = process.argv.slice(2);
const isCheck = argv[0] === "check";
const isStamp = isCheck && argv.includes("--stamp");
const isHelp = argv[0] === "help" || argv[0] === "--help" || argv[0] === "-h";
if (isHelp) {
  console.log("usage: node tools/trade/craft_base.mjs <build.xml> <spec.json>");
  console.log("       node tools/trade/craft_base.mjs check");
  process.exit(0);
}
if (!isCheck && (!argv[0] || !argv[1])) {
  console.error("usage: node tools/trade/craft_base.mjs <build.xml> <spec.json>");
  console.error("       node tools/trade/craft_base.mjs check");
  process.exit(2);
}

let SESSION = null;
function session() {
  if (SESSION) return SESSION;
  const t = fs.readFileSync(new URL("../../.poe-session.env", import.meta.url), "utf8");
  const m = t.match(/^POE_SESSION_ID=(.*)$/m);
  const v = m ? m[1].replace(/["\s]/g, "") : "";
  if (!v) { console.error("session file is empty; trade search needs the user's session"); process.exit(2); }
  SESSION = v;
  return SESSION;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let nextAt = 0;
async function api(method, url, body) {
  const wait = nextAt - Date.now();
  if (wait > 0) await sleep(wait);
  let res;
  for (let attempt = 1; ; attempt++) {
    try {
      res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json", "User-Agent": UA, Cookie: `POESESSID=${session()}` },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(30_000),
      });
      break;
    } catch (e) {
      if (attempt >= 4) throw e;
      await sleep(10_000 * attempt);
    }
  }
  let pause = method === "POST" ? 4500 : 1600;
  for (const [k, v] of res.headers) {
    if (!/^x-rate-limit-.*-state$/i.test(k)) continue;
    const rules = (res.headers.get(k.replace(/-state$/i, "")) || "").split(",");
    v.split(",").forEach((st, i) => {
      const [hits, period] = st.split(":").map(Number);
      const [max] = (rules[i] || "").split(":").map(Number);
      if (max && hits / max >= 0.7) pause = Math.max(pause, period * 1000);
    });
  }
  if (res.status === 429) {
    const ra = Number(res.headers.get("retry-after") || 60);
    nextAt = Date.now() + ra * 1000 + 1000;
    return api(method, url, body);
  }
  nextAt = Date.now() + pause;
  const txt = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${txt.slice(0, 300)}`);
  return JSON.parse(txt);
}

const tradeUrl = (id) => `https://www.pathofexile.com/trade/search/${encodeURIComponent(LEAGUE)}/${id}`;

function toPoB(it) {
  if (it.extended?.text) return Buffer.from(it.extended.text, "base64").toString("utf8").replace(/\r\n/g, "\n");
  const L = [`Rarity: ${{ 0: "NORMAL", 1: "MAGIC", 2: "RARE", 3: "UNIQUE" }[it.frameType] ?? "RARE"}`];
  if (it.name) L.push(it.name);
  L.push(it.typeLine.replace(/^Superior /, ""));
  if (it.ilvl) L.push(`Item Level: ${it.ilvl}`);
  L.push(...(it.implicitMods || []));
  L.push(...(it.explicitMods || []));
  L.push(...(it.craftedMods || []).map((m) => `{crafted}${m}`));
  return L.join("\n");
}

async function search(body) {
  return api("POST", `https://www.pathofexile.com/api/trade/search/${encodeURIComponent(LEAGUE)}`, body);
}

async function fetchListings(ids, queryId) {
  const out = [];
  for (let i = 0; i < ids.length; i += 10) {
    const f = await api("GET", `https://www.pathofexile.com/api/trade/fetch/${ids.slice(i, i + 10).join(",")}?query=${queryId}`);
    out.push(...(f.result || []).filter(Boolean));
  }
  return out;
}

async function searchAndFetch(body, limit) {
  const s = await search(body);
  return { total: s.total, id: s.id, listings: await fetchListings((s.result || []).slice(0, limit), s.id) };
}

function costChaos(cost) {
  if (!cost) return null;
  const m = {
    "Chaos Orb": getRates().chaos ?? 1,
    "Divine Orb": getRates().divine,
    "Exalted Orb": getRates().exalted,
    "Orb of Alchemy": getRates().alch,
    "Orb of Transmutation": getRates().transmute,
    "Orb of Alteration": getRates().alt,
    "Orb of Augmentation": getRates().aug,
    "Gemcutter's Prism": getRates().gcp,
    "Blessed Orb": getRates().blessed,
  };
  const rate = m[cost.currency];
  return rate ? cost.amount * rate : null;
}

function loadCraftData(base, ilvl) {
  const file = path.join(TOOLS, "trade", "craft_data.lua");
  const r = spawnSync(POB_CMD, [file, POB_SRC, base, String(ilvl)], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new Error(`${file}: ${r.error.message} (POB_CMD=${POB_CMD})`);
  if (r.status !== 0) throw new Error(`${file} failed: ${(r.stderr || r.stdout || "").trim().slice(0, 400)}`);
  return JSON.parse((r.stdout || "").replace(/^\uFEFF/, "").trim());
}

function sha256File(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function pobMeta() {
  let version = "unknown";
  try {
    version = (fs.readFileSync(path.join(POB_SRC, "..", "manifest.xml"), "utf8").match(/<Version number="([^"]+)"/) || [])[1] || "unknown";
  } catch { /* no manifest */ }
  let tree = "unknown";
  try {
    const list = fs.readFileSync(path.join(POB_SRC, "GameVersions.lua"), "utf8").match(/treeVersionList\s*=\s*\{([\s\S]*?)\}/);
    if (list) {
      const versions = [...list[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
      tree = versions[versions.length - 1] || "unknown";
    }
  } catch { /* no GameVersions */ }
  return { version, tree };
}

function sourceRels() {
  const dir = path.join(POB_SRC, "Data", "Bases");
  const bases = fs.readdirSync(dir).filter((f) => f.endsWith(".lua")).sort().map((f) => `Data/Bases/${f}`);
  return ["Data/ModMaster.lua", "Data/ModExplicit.lua", ...bases];
}

function currentCheck() {
  const { version, tree } = pobMeta();
  const hashes = {};
  for (const rel of sourceRels()) hashes[rel] = sha256File(path.join(POB_SRC, rel));
  return { pobVersion: version, treeVersion: tree, hashes };
}

function check(stamp) {
  if (!fs.existsSync(POB_SRC)) {
    console.error(`FAIL: POB_SRC does not exist: ${POB_SRC}`);
    process.exit(1);
  }
  let current;
  try {
    current = currentCheck();
  } catch (e) {
    console.error(`FAIL: cannot read PoB craft sources: ${e.message}`);
    process.exit(1);
  }
  if (stamp) {
    fs.writeFileSync(CHECK_FILE, JSON.stringify(current, null, 1) + "\n");
    console.log(`stamped ${CHECK_FILE}: PoB ${current.pobVersion}, tree ${current.treeVersion}, ${Object.keys(current.hashes).length} sources`);
    return;
  }
  if (!fs.existsSync(CHECK_FILE)) {
    console.error(`FAIL: ${CHECK_FILE} is missing; run: node tools/trade/craft_base.mjs check --stamp`);
    process.exit(1);
  }
  const recorded = JSON.parse(fs.readFileSync(CHECK_FILE, "utf8"));
  const diffs = [];
  if (recorded.pobVersion !== current.pobVersion) diffs.push(`PoB ${recorded.pobVersion} -> ${current.pobVersion}`);
  if (recorded.treeVersion !== current.treeVersion) diffs.push(`tree ${recorded.treeVersion} -> ${current.treeVersion}`);
  for (const [rel, hash] of Object.entries(current.hashes)) {
    if (recorded.hashes?.[rel] !== hash) diffs.push(`${rel} changed`);
  }
  for (const rel of Object.keys(recorded.hashes || {})) {
    if (!(rel in current.hashes)) diffs.push(`${rel} removed`);
  }
  if (diffs.length) {
    console.error(`FAIL: PoB sources changed since the recorded check:\n  ${diffs.join("\n  ")}`);
    console.error("Re-read the changed files and run: node tools/trade/craft_base.mjs check --stamp");
    process.exit(1);
  }
  try {
    const d = loadCraftData("Vaal Regalia", 86);
    const ok = d.bench.length > 0 && d.exalt.length > 0 && (d.trade || []).length > 0;
    console.log(`PoB ${current.pobVersion}, tree ${current.treeVersion}; sources match ${CHECK_FILE}`);
    console.log(`craft data: tags=${d.baseTags.join(",")} bench=${d.bench.length} exalt=${d.exalt.length} trade=${d.trade.length} groups=${d.groups.length}`);
    console.log(ok ? "PASS: ModMaster/ModExplicit/Bases are readable and non-empty" : "FAIL: one of bench/exalt/trade is empty");
    if (!ok) process.exit(1);
  } catch (e) {
    console.error(`FAIL: ${e.message}`);
    process.exit(1);
  }
}

function jsonFromParseText(text) {
  const start = text.indexOf("{");
  if (start < 0) throw new Error(`parse_item: no JSON in output: ${text.slice(0, 200)}`);
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return JSON.parse(text.slice(start, i + 1));
    }
  }
  throw new Error(`parse_item: unterminated JSON: ${text.slice(0, 200)}`);
}

function addCrafted(text, crafted) {
  const lines = text.replace(/\r/g, "").split("\n");
  const special = /^(Shaper Item|Elder Item|Crusader Item|Redeemer Item|Hunter Item|Warlord Item|Searing Exarch Item|Eater of Worlds Item|Fractured Item|Corrupted|Mirrored|Split|Note:)/;
  const idx = lines.findIndex((l) => special.test(l.trim()));
  let at = idx;
  if (idx >= 0) {
    let s = idx - 1;
    while (s >= 0 && lines[s].trim() !== "--------") s--;
    if (s >= 0) at = s;
  } else {
    at = lines.length;
  }
  lines.splice(at, 0, crafted);
  return lines.join("\n");
}

function groupsOf(parsed, data, rawItem) {
  const map = new Map();
  for (const g of data.groups) {
    if (!map.has(g.n)) map.set(g.n, new Set());
    map.get(g.n).add(g.g);
  }
  const typeByGroup = new Map();
  for (const t of data.trade || []) if (!typeByGroup.has(t.g)) typeByGroup.set(t.g, t.t);
  for (const b of data.bench || []) if (!typeByGroup.has(b.group)) typeByGroup.set(b.group, b.type);
  const groups = new Set();
  const unknown = [];
  const byLine = (line) => {
    const gs = map.get(normalizeItemLine(line));
    if (gs) for (const g of gs) groups.add(g);
    else unknown.push(line);
  };
  const rawMods = rawItem?.explicitMods || [];
  if (rawMods.length) {
    // Hybrid lines share their first line with pure mods; the trade metadata
    // (hash + affix + level) resolves the exact row, so a 22% ES + 11% stun
    // hybrid does not falsely block every IncreasedArmourAnd... craft.
    const normal = rawMods.filter((m) => m.domain !== "crafted");
    const res = groupsFromTradeMods(data.trade || [], normal);
    for (const g of res.groups) groups.add(g);
    for (const d of res.unknown) byLine(d);
    for (const m of rawMods.filter((m) => m.domain === "crafted")) byLine(m.description || "");
  } else {
    for (const line of parsed.explicits || []) byLine(line);
  }
  for (const line of [...(parsed.crafted || []), ...(parsed.fractured || [])]) byLine(line);
  return { groups, unknown, open: openCountsFromGroups(groups, typeByGroup) };
}

function benchCandidates(data, parsed, open, spec, existingGroups) {
  const benchGroups = spec.benchGroups ? new Set(spec.benchGroups) : DEFAULT_BENCH_GROUPS;
  const itemType = parsed.type || spec.slot;
  const seen = new Set();
  const out = [];
  const sorted = [...data.bench].sort((a, b) => b.level - a.level);
  for (const b of sorted) {
    if (!benchLegal(b, {
      itemIlvl: parsed.itemLevel,
      open,
      existingGroups,
      corrupted: parsed.corrupted,
      mirrored: false,
      itemType,
      benchGroups,
      allowUnknownCost: !!spec.allowUnknownCost,
    })) continue;
    if (seen.has(b.group)) continue;
    seen.add(b.group);
    out.push(b);
    if (out.length >= (spec.maxBench ?? 8)) break;
  }
  return out;
}

function topExalt(data, existingGroups, type, listing, chosenGroup) {
  if (listing.item.influences && Object.keys(listing.item.influences).length) {
    return { type, modelled: false, reason: "influence base: exalt pool needs InfluenceTypes and is not modelled" };
  }
  const groups = new Set(existingGroups);
  if (chosenGroup) groups.add(chosenGroup);
  const { total, groups: rows } = exaltGroupProbabilities(data.exalt, type, groups);
  const exaltChaos = getRates().exalted ?? 0.86;
  const listingChaos = listing.listing.price
    ? listing.listing.price.amount * (getRates()[listing.listing.price.currency] ?? (listing.listing.price.currency === "chaos" ? 1 : NaN))
    : NaN;
  return {
    type,
    totalWeight: total,
    groups: rows.slice(0, 8).map((g) => {
      const best = [...g.rows].sort((a, b) => b.level - a.level)[0];
      return {
        group: g.group,
        p: Number(g.p.toFixed(4)),
        level: best.level,
        line: best.lines.map((l) => maxLine(l)).join(" / "),
        expectedChaos: Number.isFinite(listingChaos) ? Math.round((listingChaos + exaltChaos) / g.p) : null,
      };
    }),
  };
}

async function tuneQuery(makeBody, keyMods, capChaos, log) {
  const factors = [1, 0.75, 0.5, 0.35, 1.25, 1.6, 2.0];
  let best = null;
  for (const f of factors) {
    const body = makeBody(f);
    const s = await search(body);
    log(`  filters x${f}: ${s.total} listings`);
    if (s.total >= 4 && s.total <= 20) return { body, total: s.total, f, capChaos, note: "" };
    if (s.total >= 4 && (!best || Math.abs(s.total - 12) < Math.abs(best.total - 12))) best = { body, total: s.total, f, capChaos, note: "" };
  }
  if (!best) throw new Error("no filter set gives at least 4 listings; relax keyMods or raise capDiv");
  if (best.total > 20) {
    const r = await searchAndFetch(best.body, 20);
    const prices = r.listings.map((l) => l.listing.price).filter(Boolean).map((p) => p.amount * (getRates()[p.currency] ?? (p.currency === "chaos" ? 1 : NaN))).filter(Number.isFinite).sort((a, b) => a - b);
    if (prices.length >= 20) {
      let cap = Math.floor(prices[19]);
      for (let i = 0; i < 12 && cap > 0; i++, cap--) {
        const body = makeBody(best.f, cap);
        const s = await search(body);
        log(`  price cap ${cap}c: ${s.total} listings`);
        if (s.total >= 4 && s.total <= 20) return { body, total: s.total, f: best.f, capChaos: cap, note: "cap lowered to 20th listing" };
        if (s.total < 4) break;
      }
    }
  }
  return best;
}

function mdTable(rows) {
  const head = "| # | Цена | Лот | Станок | Цена станка | DPS | EHP | Life | Score | Ссылка |\n|---:|---:|---|---|---:|---:|---:|---:|---:|---|";
  const body = rows.map((r, i) => `| ${i + 1} | ${r.div.toFixed(2)} div | ${r.name} | ${r.bench ? `${r.bench.group} (${r.bench.line})` : "—"} | ${r.bench?.costDiv != null ? r.bench.costDiv.toFixed(2) + " div" : "?"} | ${r.bench?.dps ? (r.bench.dps / 1e6).toFixed(2) + "M" : "—"} | ${r.bench?.ehp ? Math.round(r.bench.ehp) : "—"} | ${r.bench?.life ? Math.round(r.bench.life) : "—"} | ${r.bench?.score != null ? (r.bench.score * 100).toFixed(1) : "—"} | ${r.search} |`);
  return [head, ...body].join("\n");
}

async function main() {
  const [build, specFile] = process.argv.slice(2);
  const spec = JSON.parse(fs.readFileSync(specFile, "utf8"));
  const bases = spec.bases || (spec.base ? [spec.base] : []);
  if (!spec.slot || !bases.length) throw new Error("spec needs slot and base/bases");
  const capChaos = (spec.capDiv ?? 10) * getRates().divine;
  const open = spec.open ?? "any";
  const ilvl = spec.ilvl ?? 86;
  const keyMods = spec.keyMods ?? [];
  const req = spec.req ?? null;
  const links = spec.links ?? null;
  const limit = spec.limit ?? 8;

  const pob = await connect();
  const out = { meta: { build, slot: spec.slot, bases, league: LEAGUE, capDiv: spec.capDiv ?? 10, open, ilvl, generatedAt: new Date().toISOString(), rates: { divine: getRates().divine, exalted: getRates().exalted } }, bases: [] };
  try {
    console.log(await pob.call("lua_load_build", { build_name: bn(build) }));
    const off = await pob.call("lua_get_stats", { category: "offense" });
    const def = await pob.call("lua_get_stats", { category: "defense" });
    const mDps = off.match(/CombinedDPS: ([\d,.]+)/);
    const mEhp = def.match(/TotalEHP: ([\d,.]+)/);
    out.meta.buildDps = mDps ? parsePobNumber(mDps[1]) : null;
    out.meta.buildEhp = mEhp ? parsePobNumber(mEhp[1]) : null;
    console.log(`build: ${out.meta.buildDps ? (out.meta.buildDps / 1e6).toFixed(2) + "M" : "?"} DPS, ${out.meta.buildEhp ? Math.round(out.meta.buildEhp) : "?"} EHP`);

    for (const base of bases) {
      console.log(`\n== ${base} (${spec.slot}) open=${JSON.stringify(open)} cap=${spec.capDiv ?? 10} div`);
      const data = loadCraftData(base, ilvl);
      console.log(`data: tags=${data.baseTags.join(",")} bench=${data.bench.length} exalt=${data.exalt.length}`);
      const makeBody = (f, cap = capChaos) => tradeQuery({
        base,
        ilvl,
        open,
        keyMods: keyMods.map((m) => ({ ...m, min: Math.max(1, Math.floor(m.min * f)) })),
        capChaos: cap,
        req,
        links,
      });
      const band = await tuneQuery(makeBody, keyMods, capChaos, console.log);
      const r = await searchAndFetch(band.body, limit);
      console.log(`band: ${r.total} listings, cap ${(band.capChaos / getRates().divine).toFixed(2)} div ${band.note ? `(${band.note})` : ""} | ${tradeUrl(r.id)}`);
      const rows = [];
      for (const listing of r.listings) {
        const text = toPoB(listing.item);
        const parsed = jsonFromParseText(await pob.call("parse_item", { text }));
        if (parsed.unparsed?.length) {
          console.log(`  ${listing.item.name}: unparsed lines -> skip (${parsed.unparsed.slice(0, 2).join(" | ")})`);
          continue;
        }
        const parsedGroups = groupsOf(parsed, data, listing.item);
        const existing = parsedGroups.groups;
        const unknown = parsedGroups.unknown;
        const effectiveOpen = open === "any" ? parsedGroups.open : open;
        if (unknown.length) console.log(`  ${listing.item.name}: ${unknown.length} mod line(s) not mapped to a group; bench legality may be optimistic`);
        const baseSimText = await pob.call("lua_simulate", { slotName: spec.slot, itemText: text });
        const baseSim = parseSimDeltas(baseSimText);
        if (!Number.isFinite(baseSim.dps) && !Number.isFinite(baseSim.ehp)) {
          console.log(`  ${listing.item.name}: no PoB numbers -> skip`);
          continue;
        }
        const candidates = benchCandidates(data, parsed, effectiveOpen, spec, existing);
        const alternatives = [];
        let best = null;
        for (const b of candidates) {
          if (!benchLegal(b, { itemIlvl: parsed.itemLevel, open: effectiveOpen, existingGroups: existing, corrupted: parsed.corrupted, mirrored: !!listing.item.mirrored, itemType: parsed.type, benchGroups: spec.benchGroups ? new Set(spec.benchGroups) : DEFAULT_BENCH_GROUPS, allowUnknownCost: !!spec.allowUnknownCost })) continue;
          const craftedText = addCrafted(text, bestBenchText(b));
          const sim = parseSimDeltas(await pob.call("lua_simulate", { slotName: spec.slot, itemText: craftedText }));
          const dDps = baseSim.dps > 0 && sim.dps > 0 ? Math.log(sim.dps / baseSim.dps) : 0;
          const dEhp = baseSim.ehp > 0 && sim.ehp > 0 ? Math.log(sim.ehp / baseSim.ehp) : 0;
          const score = dDps + 0.5 * dEhp;
          const cost = benchCost(b);
          const costChaosValue = costChaos(cost);
          const row = {
            group: b.group,
            type: b.type,
            level: b.level,
            line: b.lines.map((l) => maxLine(l)).join(" / "),
            dps: sim.dps,
            ehp: sim.ehp,
            life: sim.life,
            score,
            cost: cost ? `${cost.amount} ${cost.currency}` : "unknown",
            costDiv: costChaosValue != null ? Number((costChaosValue / getRates().divine).toFixed(3)) : null,
            reqFail: sim.reqFail,
          };
          alternatives.push(row);
          if (!best || row.score > best.score) best = row;
        }
        alternatives.sort((a, b) => b.score - a.score);
        const price = listing.listing.price;
        const div = price ? Number((price.amount * (getRates()[price.currency] ?? (price.currency === "chaos" ? 1 : NaN)) / getRates().divine).toFixed(2)) : NaN;
        const exaltType = typeof effectiveOpen === "string"
          ? (effectiveOpen === "suffix" ? "Suffix" : "Prefix")
          : (effectiveOpen.prefix > 0 ? "Prefix" : "Suffix");
        const row = {
          name: `${listing.item.name || ""} ${listing.item.typeLine || ""}`.trim(),
          ilvl: parsed.itemLevel,
          price: price ? `${price.amount} ${price.currency}` : null,
          div,
          reqFail: baseSim.reqFail,
          influences: Object.keys(listing.item.influences || {}),
          crafting: parsed.crafted?.length || 0,
          unknownGroups: unknown,
          base: { dps: baseSim.dps, ehp: baseSim.ehp, life: baseSim.life },
          bench: best,
          alternatives: alternatives.slice(0, 6),
          exalt: spec.exalt ? topExalt(data, existing, exaltType, listing, best?.group) : null,
          search: tradeUrl(r.id),
        };
        rows.push(row);
        console.log(`  ${row.name}: ${row.div} div, bench ${best ? `${best.group} (${best.cost}) score ${(best.score * 100).toFixed(1)}` : "none"}${row.reqFail ? " REQ-UNMET" : ""}`);
      }
      rows.sort((a, b) => (b.bench?.score ?? -Infinity) - (a.bench?.score ?? -Infinity) || a.div - b.div);
      out.bases.push({ base, tags: data.baseTags, band: { total: r.total, capDiv: Number((band.capChaos / getRates().divine).toFixed(2)), f: band.f, note: band.note, search: tradeUrl(r.id) }, rows });
      console.log(mdTable(rows));
    }
  } finally {
    pob.close();
  }
  const suffix = String(spec.slot).replace(/[^\w]+/g, "_");
  const jsonFile = path.join(process.cwd(), `craft_base_${suffix}.json`);
  const mdFile = path.join(process.cwd(), `craft_base_${suffix}.md`);
  fs.writeFileSync(jsonFile, JSON.stringify(out, null, 1));
  fs.writeFileSync(mdFile, `# Craft bases — ${spec.slot}\n\n` + out.bases.map((b) => `## ${b.base}\n\n${mdTable(b.rows)}\n`).join("\n"));
  console.log(`\nwrote ${jsonFile}\nwrote ${mdFile}`);
  process.exit(0);
}

if (isCheck) {
  check(isStamp);
  process.exit(0);
}
main().catch((e) => { console.error(e.stack || e.message); process.exit(1); });

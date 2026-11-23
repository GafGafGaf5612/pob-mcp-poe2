// Rule 4–20 (~/pob-mcp/AGENTS.md): for each item of the build find trade filters that leave 4–20 listings,
// then simulate every listing of that band in the PoB build and report the spread (worst / median).
//   node band_check.mjs <build.xml> <spec.json> [ehpWeight=0.5]
// spec items:
//   {slot, text, capDiv, req?}                rare: key mods chosen by PoB ablation, knob = mod minimums; req = trade req_filters
//   {label, gem:{type, level, quality}}       gem:  filter = name+level+quality, knob = price cap
// Price filter has no currency option = "Chaos Orb Equivalent" (option "divine" would show divine-priced listings only).
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { searchAndFetch, toPoB, tradeUrl } from "../lib/trade_pob.mjs";
import { bn, data, rates } from "../lib/paths.mjs";
import { parsePobNumber } from "../lib/format.mjs";

const [build, specFile, wStr = "0.5"] = process.argv.slice(2);
const W = Number(wStr);
const LO = 4, HI = 20;
const RATES = rates();
const chaosOf = (p) => (p ? p.amount * (RATES[p.currency] ?? (p.currency === "chaos" ? 1 : NaN)) : NaN);
const STATS = JSON.parse(fs.readFileSync(data("trade_stats.json"), "utf8")).result;
const group = (id) => STATS.find((g) => g.id === id)?.entries || [];
const CAT = { Jewels: "jewel", Wands: "weapon.wand", Warstaves: "weapon.staff", Staves: "weapon.staff",
  "Two Hand Swords": "weapon.2hsword", "Two Hand Axes": "weapon.2haxe", "Two Hand Maces": "weapon.2hmace",
  Bows: "weapon.bow", Claws: "weapon.claw", Daggers: "weapon.dagger",
  "One Hand Swords": "weapon.onesword", "One Hand Axes": "weapon.oneaxe", "One Hand Maces": "weapon.onemace",
  Sceptres: "weapon.sceptre",
  Helmets: "armour.helmet", Boots: "armour.boots", Gloves: "armour.gloves", "Body Armours": "armour.chest",
  Rings: "accessory.ring", Amulets: "accessory.amulet", Belts: "accessory.belt", Shields: "armour.shield" };
const FLAG = /^(Note:|Place into an allocated Jewel Socket|Corrupted|Fractured Item|Searing Exarch Item|Eater of Worlds Item|Mirrored|Split|Synthesised Item|Shaper Item|Elder Item|Crusader Item|Redeemer Item|Hunter Item|Warlord Item|Unidentified)/;
const num = (t, re) => { const m = t.match(re); return m ? parsePobNumber(m[1]) : NaN; };
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN; };

function parseItem(text) {
  const lines = text.replace(/\r/g, "").split("\n");
  const itemClass = (lines[0].match(/^Item Class: (.*)/) || [])[1] || "";
  const props = {};
  for (const l of lines) {
    let m;
    if ((m = l.match(/^Physical Damage: (\d+)-(\d+)/))) props.phys = [+m[1], +m[2]];
    if ((m = l.match(/^Attacks per Second: ([\d.]+)/))) props.aps = +m[1];
    if ((m = l.match(/^Elemental Damage: (.+?)( \(augmented\))?$/))) props.ele = [...m[1].matchAll(/(\d+)-(\d+)/g)].map((x) => (+x[1] + +x[2]) / 2).reduce((a, b) => a + b, 0);
    if ((m = l.match(/^Critical Strike Chance: ([\d.]+)%/))) props.crit = +m[1];
    if ((m = l.match(/^Armour: (\d+)/))) props.ar = +m[1];
    if ((m = l.match(/^Evasion Rating: (\d+)/))) props.ev = +m[1];
    if ((m = l.match(/^Energy Shield: (\d+)/))) props.es = +m[1];
  }
  if (props.phys && props.aps) props.pdps = ((props.phys[0] + props.phys[1]) / 2) * props.aps;
  if (props.ele && props.aps) props.edps = props.ele * props.aps;
  // sections after "Item Level": all but the last are implicits, the last one holds the explicits
  const sec = []; let cur = []; let afterIL = false;
  lines.forEach((l, i) => {
    if (l === "--------") { if (afterIL && cur.length) sec.push(cur); cur = []; return; }
    if (/^Item Level:/.test(l)) { afterIL = true; cur = []; return; }
    if (afterIL && l.trim() && !FLAG.test(l)) cur.push({ line: l.trim(), idx: i });
  });
  if (afterIL && cur.length) sec.push(cur);
  const mods = [];
  sec.forEach((s, i) => s.forEach((m) => mods.push({ ...m, kind: i < sec.length - 1 ? "implicit" : "explicit" })));
  return { itemClass, props, mods, lines };
}

function keyOf(mod, it) {
  const l = mod.line.replace(/ \((implicit|crafted|fractured)\)$/, "");
  const isWeapon = /Staves|Warstaves|Swords|Axes|Maces|Sceptres|Bows|Claws|Daggers|Wands/.test(it.itemClass);
  const isArmour = /Helmets|Boots|Gloves|Body Armours|Shields/.test(it.itemClass);
  let m;
  // local attack speed gets its own filter: with Trauma it is worth far more than its share of pDPS
  if (isWeapon && /increased Attack Speed$/.test(l)) return { id: "w:aps", label: "атак/с оружия", value: it.props.aps };
  if (isWeapon && /Physical Damage$/.test(l) && !/Spell/.test(l)) return { id: "w:pdps", label: "pDPS оружия", value: it.props.pdps };
  if (isWeapon && /^Adds \d+ to \d+ (Fire|Cold|Lightning) Damage$/.test(l)) return { id: "w:edps", label: "eDPS оружия", value: it.props.edps };
  if (isWeapon && /increased Critical Strike Chance$/.test(l)) return { id: "w:crit", label: "крит оружия", value: it.props.crit };
  if (isArmour && /^(\+\d+ to|\d+% increased) (Armour|Evasion Rating|Energy Shield|Armour and Evasion|Armour and Energy Shield|Evasion and Energy Shield|Armour, Evasion and Energy Shield)$/.test(l)) return { id: "a:def", label: "защита базы", value: 1 };
  if ((m = l.match(/^\+(\d+) to maximum Life$/))) return { id: "pseudo.pseudo_total_life", label: "+# total maximum Life", value: +m[1] };
  if ((m = l.match(/^\+(\d+)% to (Fire|Cold|Lightning|Chaos) Resistance$/))) return { id: `pseudo.pseudo_total_${m[2].toLowerCase()}_resistance`, label: `+#% total to ${m[2]} Resistance`, value: +m[1] };
  if ((m = l.match(/^\+(\d+) to (Strength|Dexterity|Intelligence)$/))) return { id: `pseudo.pseudo_total_${m[2].toLowerCase()}`, label: `+# total to ${m[2]}`, value: +m[1] };
  if (!isWeapon && (m = l.match(/^(\d+)% increased Attack Speed$/))) return { id: "pseudo.pseudo_total_attack_speed", label: "+#% total Attack Speed", value: +m[1] };
  const tpl = l.replace(/\d+(\.\d+)?/g, "#");
  const nums = (l.match(/\d+(\.\d+)?/g) || []).map(Number);
  const value = /^Adds # to #/.test(tpl) ? (nums[0] + nums[1]) / 2 : nums[0];
  const g = group(mod.kind === "implicit" ? "implicit" : "explicit");
  const hit = g.find((e) => e.text === tpl) || g.find((e) => e.text === `${tpl} (Local)`);
  return hit ? { id: hit.id, label: hit.text, value } : { id: null, label: l, value };
}

function rareQuery(keys, f, capChaos, it) {
  const stats = [], wf = {}, af = {};
  for (const k of keys) {
    if (k.id === "w:pdps") wf.pdps = { min: Math.floor(f * k.value) };
    else if (k.id === "w:edps") wf.edps = { min: Math.floor(f * k.value) };
    else if (k.id === "w:aps") wf.aps = { min: Number((f * k.value).toFixed(2)) };
    else if (k.id === "w:crit") wf.crit = { min: Number((f * k.value).toFixed(2)) };
    else if (k.id === "a:def") { for (const d of ["ar", "ev", "es"]) if (it.props[d]) af[d] = { min: Math.floor(f * it.props[d]) }; }
    else if (k.value > 0) stats.push({ id: k.id, value: { min: Math.max(1, Math.floor(f * k.value)) }, disabled: false });
  }
  // fixed floors from the spec (not scaled by f), e.g. chaos resistance the build must keep
  const notIds = [];
  for (const e of it.extra || []) {
    if (e.not) { notIds.push(e.id); continue; } // {id, not: true}: listings must not have this stat at all
    const cur = stats.find((x) => x.id === e.id);
    // {id, min} floor and/or {id, max} ceiling (e.g. no lightning resistance on gear for Doryani's Prototype)
    if (cur) { if (e.min != null) cur.value.min = Math.max(cur.value.min ?? -1e9, e.min); if (e.max != null) cur.value.max = e.max; }
    else stats.push({ id: e.id, value: { ...(e.min != null ? { min: e.min } : {}), ...(e.max != null ? { max: e.max } : {}) }, disabled: false });
  }
  const filters = {
    type_filters: { filters: { category: { option: CAT[it.itemClass] }, rarity: { option: "nonunique" } } },
    trade_filters: { filters: { price: { max: Math.round(capChaos) } } },
  };
  if (Object.keys(wf).length) filters.weapon_filters = { filters: wf };
  if (Object.keys(af).length) filters.armour_filters = { filters: af };
  // attribute caps the character can meet, e.g. {str: {max: 115}} (listings PoB would mark as unmet are useless in a band)
  if (it.req) filters.req_filters = { filters: it.req };
  const groups = [{ type: "and", filters: stats }];
  if (notIds.length) groups.push({ type: "not", filters: notIds.map((id) => ({ id })) });
  return { query: { status: { option: "securable" }, stats: groups, filters }, sort: { price: "asc" } };
}

const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(build) });
const specs = JSON.parse(fs.readFileSync(specFile, "utf8"));
const BASE = await (async () => {
  const o = await pob.call("lua_get_stats", { category: "offense" });
  const d = await pob.call("lua_get_stats", { category: "defense" });
  return { dps: num(o, /\nCombinedDPS: ([-0-9.e+]+)/), ehp: num(d, /\nTotalEHP: ([-0-9.e+]+)/) };
})();
const out = [];

for (const s of specs) {
  if (s.gem) {
    // ---- commodity item: cheapest-first, cap = price of the LO-th listing, then count listings under that cap
    const base = { query: { status: { option: "securable" }, type: s.gem.type, filters: { misc_filters: { filters: { gem_level: { min: s.gem.level }, ...(s.gem.quality ? { quality: { min: s.gem.quality } } : {}) } } } }, sort: { price: "asc" } };
    const r = await searchAndFetch(base, HI);
    const prices = r.listings.map((l) => chaosOf(l.listing.price)).filter((x) => x > 0).sort((a, b) => a - b);
    if (r.total < LO || prices.length < LO) { console.log(`\n== ${s.label}: only ${r.total} listings — fails the ${LO}-${HI} rule`); out.push({ label: s.label, total: r.total, ok: false, search: tradeUrl(r.id) }); continue; }
    const cap = prices[LO - 1];
    const b2 = structuredClone(base); b2.query.filters.trade_filters = { filters: { price: { max: Math.ceil(cap) } } };
    const r2 = await searchAndFetch(b2, 0);
    const row = { label: s.label, totalAll: r.total, capChaos: Math.ceil(cap), capDiv: Number((Math.ceil(cap) / RATES.divine).toFixed(3)), cheapestChaos: prices[0], bandTotal: r2.total, ok: r2.total >= LO, deepMarket: r2.total > HI, search: tradeUrl(r2.id) };
    out.push(row);
    console.log(`\n== ${s.label}: ${r.total} listings; cap ${row.capChaos} c (${row.capDiv} div) -> ${r2.total} under cap${row.deepMarket ? " (deep market: ties at the floor price)" : ""}; cheapest ${prices[0]} c | ${row.search}`);
    continue;
  }

  // ---- rare item: PoB ablation picks the key mods
  const it = parseItem(s.text);
  it.extra = s.extra || [];
  it.req = s.req;
  const capChaos = s.capDiv * RATES.divine;
  console.log(`\n== ${s.slot}: ${it.lines[2]} ${it.lines[3]} (${it.itemClass} -> ${CAT[it.itemClass]}), cap ${s.capDiv} div`);
  const keyMap = new Map();
  // reference = the full item in this slot (it need not be equipped): contribution of a line = ln(full / full-minus-line)
  const simAfter = async (text) => {
    const sim = await pob.call("lua_simulate", { slotName: s.slot, itemText: text });
    return { sim, dps: num(sim, /Combined DPS: [0-9,.]+ → ([0-9,.]+)/) || BASE.dps, ehp: num(sim, /Effective HP: [0-9,.]+ → ([0-9,.]+)/) || BASE.ehp };
  };
  const full = await simAfter(s.text);
  console.log(`   reference item in ${s.slot}: Combined ${(full.dps / 1e6).toFixed(2)}M, EHP ${Math.round(full.ehp)} (build now ${(BASE.dps / 1e6).toFixed(2)}M)`);
  for (const m of it.mods) {
    const t = it.lines.filter((_, i) => i !== m.idx).join("\n");
    const { sim, dps: d2, ehp: e2 } = await simAfter(t);
    const d = full.dps, e = full.ehp;
    const req = (sim.split(/Attribute requirements not met[^\n]*\n/)[1] || "").split("\n").some((l) => /needs \d+/.test(l) && !/already unmet/.test(l));
    let c = (d > 0 && d2 > 0 ? Math.log(d / d2) : 0) + W * (e > 0 && e2 > 0 ? Math.log(e / e2) : 0);
    if (req) c = Math.max(c, 0.05);
    const k = keyOf(m, it);
    console.log(`   ${(c * 100).toFixed(2).padStart(6)}%${req ? " REQ" : "    "}  ${m.kind.padEnd(8)} ${m.line.padEnd(52)} -> ${k.id ?? "(no trade stat)"}`);
    if (!k.id) continue;
    const prev = keyMap.get(k.id);
    if (prev) { prev.c += c; if (k.id.startsWith("pseudo") && !/attack_speed/.test(k.id)) prev.value += k.value; } else keyMap.set(k.id, { ...k, c, req });
  }
  const keys = [...keyMap.values()].filter((k) => k.c >= 0.005).sort((a, b) => b.c - a.c);
  console.log("   key filters: " + keys.map((k) => `${k.label} (${(k.c * 100).toFixed(1)}%)`).join("; "));
  const cache = new Map();
  const count = async (k, f) => {
    const key = `${k}:${f.toFixed(3)}`;
    if (!cache.has(key)) {
      const r = await searchAndFetch(rareQuery(keys.slice(0, k), f, capChaos, it), 0);
      cache.set(key, r.total);
      console.log(`     try ${k} filters at ${(f * 100).toFixed(0)}% of this item -> ${r.total} listings`);
    }
    return cache.get(key);
  };
  const inBand = (t) => t >= LO && t <= HI;
  async function tune(k) {
    let a = null, b = null; // a: f giving > HI, b: f giving < LO
    const t1 = await count(k, 1);
    if (inBand(t1)) return { k, f: 1, t: t1 };
    if (t1 > HI) { a = 1; for (const f of [1.25, 1.6, 2.0]) { const t = await count(k, f); if (inBand(t)) return { k, f, t }; if (t > HI) a = f; else { b = f; break; } } if (b == null) return { k, f: a, t: await count(k, a), over: true }; }
    else { b = 1; for (const f of [0.75, 0.5]) { const t = await count(k, f); if (inBand(t)) return { k, f, t }; if (t < LO) b = f; else { a = f; break; } } if (a == null) return null; }
    for (let i = 0; i < 6; i++) { const f = (a + b) / 2; const t = await count(k, f); if (inBand(t)) return { k, f, t }; if (t > HI) a = f; else b = f; }
    return { k, f: a, t: await count(k, a), over: true };
  }
  let band = null;
  for (let k = Math.min(keys.length, s.kMax ?? 99); k >= 1 && !band; k--) band = await tune(k); // kMax: use only the top-k key mods
  if (!band) { console.log("   no filter set gives >= 4 listings under the cap — item fails the rule"); out.push({ slot: s.slot, ok: false }); continue; }
  let cap = capChaos, capNote = "";
  if (band.over) {
    // filters cannot narrow the market to <= HI: the remaining knob is the price cap (cheapest HI listings)
    const r0 = await searchAndFetch(rareQuery(keys.slice(0, band.k), band.f, capChaos, it), HI);
    const p = r0.listings.map((l) => chaosOf(l.listing.price)).filter((x) => x > 0).sort((a, b) => a - b);
    for (const c of [Math.floor(p[HI - 1]), Math.floor(p[HI - 1]) - 1, Math.floor(p[Math.floor(HI / 2)])]) {
      const t = (await searchAndFetch(rareQuery(keys.slice(0, band.k), band.f, c, it), 0)).total;
      console.log(`     price cap ${c} c -> ${t} listings`);
      if (t >= LO && t <= HI) { cap = c; capNote = `потолок снижен до ${c} c`; break; }
    }
    if (!capNote) capNote = "рынок глубже 20 лотов при любом потолке";
  }
  const body = rareQuery(keys.slice(0, band.k), band.f, cap, it);
  const r = await searchAndFetch(body, HI);
  const rows = [];
  for (const l of r.listings) {
    const text = toPoB(l.item);
    const sim = await pob.call("lua_simulate", { slotName: s.slot, itemText: text });
    const dps = num(sim, /Combined DPS: [0-9,.]+ → ([0-9,.]+)/) || num(sim, /Combined DPS: ([0-9,.]+)/);
    const ehp = num(sim, /Effective HP: [0-9,.]+ → ([0-9,.]+)/) || num(sim, /Effective HP: ([0-9,.]+)/);
    const req = (sim.split(/Attribute requirements not met[^\n]*\n/)[1] || "").split("\n").some((x) => /needs \d+/.test(x) && !/already unmet/.test(x));
    rows.push({ name: `${l.item.name || ""} ${l.item.typeLine}`.trim(), div: Number((chaosOf(l.listing.price) / RATES.divine).toFixed(3)), price: l.listing.price, dps, ehp, req, text });
  }
  const okRows = rows.filter((x) => !x.req && x.dps > 0);
  const filtersUsed = [...it.extra.filter((e) => !keys.slice(0, band.k).some((k) => k.id === e.id)).map((e) => `${e.id.replace("pseudo.pseudo_", "")} ≥ ${e.min}`), ...keys.slice(0, band.k).map((k) => k.id === "w:pdps" ? `pDPS ≥ ${body.query.filters.weapon_filters.filters.pdps.min}` : k.id === "w:crit" ? `крит ≥ ${body.query.filters.weapon_filters.filters.crit.min}%` : k.id === "w:aps" ? `атак/с ≥ ${body.query.filters.weapon_filters.filters.aps.min}` : k.id === "a:def" ? Object.entries(body.query.filters.armour_filters.filters).map(([d, v]) => `${d} ≥ ${v.min}`).join(", ") : `${k.label.replace("#", "≥ " + body.query.stats[0].filters.find((x) => x.id === k.id)?.value.min)}`)];
  const res = {
    slot: s.slot, ok: inBand(r.total), total: r.total, capDiv: Number((cap / RATES.divine).toFixed(3)), capNote, f: Number(band.f.toFixed(3)), filters: filtersUsed, search: tradeUrl(r.id),
    worstDps: Math.min(...okRows.map((x) => x.dps)), medianDps: median(okRows.map((x) => x.dps)), bestDps: Math.max(...okRows.map((x) => x.dps)),
    worstEhp: Math.min(...okRows.map((x) => x.ehp)), medianEhp: median(okRows.map((x) => x.ehp)), medianDiv: median(rows.map((x) => x.div)), reqFail: rows.length - okRows.length, rows,
  };
  out.push(res);
  console.log(`   BAND: ${r.total} listings ≤ ${res.capDiv} div ${capNote} | ${filtersUsed.join("; ")}\n   ${res.search}`);
  console.log(`   DPS worst ${(res.worstDps / 1e6).toFixed(2)}M  median ${(res.medianDps / 1e6).toFixed(2)}M  best ${(res.bestDps / 1e6).toFixed(2)}M | EHP worst ${Math.round(res.worstEhp)} median ${Math.round(res.medianEhp)} | median price ${res.medianDiv} div | unmet reqs ${res.reqFail}`);
  fs.writeFileSync(specFile.replace(/\.json$/, "_band.json"), JSON.stringify(out, null, 1));
}
fs.writeFileSync(specFile.replace(/\.json$/, "_band.json"), JSON.stringify(out, null, 1));
pob.close(); process.exit(0);

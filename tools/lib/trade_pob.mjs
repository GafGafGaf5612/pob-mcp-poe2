// PoB-weighted trade search with a price cap, every listing re-checked in the PoB engine.
//   node trade_pob.mjs <build.xml> <slot> <maxDiv,maxDiv,...> [optionsJSON] [limit]
// Session: read from ~/pob-mcp/.poe-session.env (never printed). League: Covens.
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { connect } from "./pobmcp.mjs";
import { bn, rates } from "./paths.mjs";
import { parsePobNumber } from "./format.mjs";

const LEAGUE = "Covens";
const UA = "pob-mcp-budget-check/0.1";
const SESSION = (() => {
  const t = fs.readFileSync(new URL("../../.poe-session.env", import.meta.url), "utf8");
  const m = t.match(/^POE_SESSION_ID=(.*)$/m);
  return m ? m[1].replace(/["\s]/g, "") : "";
})();
if (!SESSION) { console.error("session file is empty"); process.exit(2); }

const RATES = rates(); // chaos value per currency id
const toDiv = (p) => {
  if (!p) return NaN;
  const c = RATES[p.currency] ?? (p.currency === "chaos" ? 1 : NaN);
  return (p.amount * c) / RATES.divine;
};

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
        headers: { "Content-Type": "application/json", "User-Agent": UA, Cookie: `POESESSID=${SESSION}` },
        body: body ? JSON.stringify(body) : undefined,
      });
      break;
    } catch (e) {
      // transient network errors (connect timeouts): wait and retry a few times
      if (attempt >= 4) throw e;
      await sleep(10000 * attempt);
    }
  }
  // respect rate-limit state: if any window is >= 70% used, back off for its period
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

const INF = { shaper: "Shaper Item", elder: "Elder Item", crusader: "Crusader Item", redeemer: "Redeemer Item", hunter: "Hunter Item", warlord: "Warlord Item" };
export function toPoB(it) {
  // the trade API ships the in-game clipboard text, which PoB parses natively
  if (it.extended?.text) return Buffer.from(it.extended.text, "base64").toString("utf8").replace(/\r\n/g, "\n");
  const rarity = { 0: "NORMAL", 1: "MAGIC", 2: "RARE", 3: "UNIQUE" }[it.frameType] ?? "RARE";
  const L = [`Rarity: ${rarity}`];
  if (it.name) L.push(it.name);
  L.push(it.typeLine.replace(/^Superior /, ""));
  for (const k of Object.keys(it.influences || {})) if (INF[k]) L.push(INF[k]);
  if (it.searing) L.push("Searing Exarch Item");
  if (it.tangled) L.push("Eater of Worlds Item");
  const q = (it.properties || []).find((p) => p.name === "Quality");
  if (q) L.push(`Quality: ${parseInt(q.values[0][0].replace(/[^0-9]/g, ""), 10)}`);
  if (it.sockets?.length) {
    const groups = [];
    for (const s of it.sockets) (groups[s.group] ||= []).push(s.sColour);
    L.push("Sockets: " + groups.map((g) => g.join("-")).join(" "));
  }
  if (it.ilvl) L.push(`Item Level: ${it.ilvl}`);
  const imp = [...(it.enchantMods || []).map((m) => `{enchant}${m}`), ...(it.implicitMods || [])];
  L.push(`Implicits: ${imp.length}`, ...imp);
  L.push(...(it.fracturedMods || []).map((m) => `{fractured}${m}`));
  L.push(...(it.explicitMods || []));
  L.push(...(it.craftedMods || []).map((m) => `{crafted}${m}`));
  if (it.corrupted) L.push("Corrupted");
  if (it.fractured) L.push("Fractured Item");
  return L.join("\n");
}

export async function searchAndFetch(body, limit = 10) {
  const s = await api("POST", `https://www.pathofexile.com/api/trade/search/${encodeURIComponent(LEAGUE)}`, body);
  const ids = (s.result || []).slice(0, limit);
  const out = [];
  for (let i = 0; i < ids.length; i += 10) {
    const f = await api("GET", `https://www.pathofexile.com/api/trade/fetch/${ids.slice(i, i + 10).join(",")}?query=${s.id}`);
    out.push(...(f.result || []).filter(Boolean));
  }
  return { total: s.total, id: s.id, listings: out };
}

export const tradeUrl = (id) => `https://www.pathofexile.com/trade/search/${encodeURIComponent(LEAGUE)}/${id}`;

// ---- CLI ----
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [build, slot, tiers = "5,15,40", optJson = "{}", lim = "10"] = process.argv.slice(2);
  const pob = await connect();
  await pob.call("lua_load_build", { build_name: bn(build) });
  const q = await pob.call("generate_weighted_trade_query", { slot, options: JSON.parse(optJson) });
  const bodyTxt = q.split("Request body:")[1];
  if (!bodyTxt) { console.log(q.slice(0, 500)); process.exit(1); }
  const base = JSON.parse(bodyTxt.trim().split("\n")[0]);
  const results = [];
  for (const tier of tiers.split(",").map(Number)) {
    const body = structuredClone(base);
    // PoB only asks for items better than the equipped one; for budget hunting drop that floor
    for (const g of body.query.stats || []) if (g.type === "weight" && g.value) delete g.value.min;
    body.query.filters ||= {};
    // no currency option = Chaos Orb Equivalent (option "divine" would list divine-priced items only)
    body.query.filters.trade_filters = { disabled: false, filters: { price: { max: Math.round(tier * RATES.divine) } } };
    body.query.status = { option: "securable" };
    if (process.env.EXTRA_STATS) body.query.stats.push({ type: "and", filters: JSON.parse(process.env.EXTRA_STATS).map((f) => ({ id: f.id, value: { min: f.min }, disabled: false })) });
    let r;
    try { r = await searchAndFetch(body, Number(lim)); } catch (e) { console.log(`tier ≤${tier} div: ${e.message}`); continue; }
    console.log(`\n== ${slot} | price ≤ ${tier} div | matches ${r.total} | ${tradeUrl(r.id)}`);
    for (const l of r.listings) {
      const text = toPoB(l.item);
      const sim = await pob.call("lua_simulate", { slotName: slot, itemText: text });
      const m1 = sim.match(/Combined DPS: ([\d.,]+)\s*→\s*([\d.,]+)[^\n]*?\(([-+0-9.]+)%\)/);
      const m2 = sim.match(/Combined DPS: ([\d.,]+)\s*→\s*([\d.,]+)/);
      const after = m1 ? parsePobNumber(m1[2]) : m2 ? parsePobNumber(m2[2]) : NaN;
      const pct = m1 ? m1[3] : m2 && Number.isFinite(after) ? ((after / parsePobNumber(m2[1]) - 1) * 100).toFixed(1) : (sim.includes("Combined DPS") ? "0" : "?");
      const life = (sim.match(/\n\s*Life: [^\n]*\(([-+0-9.]+)%\)/) || [])[1] ?? "0";
      const reqBlock = sim.split(/Attribute requirements not met[^\n]*\n/)[1] || "";
      const req = reqBlock.split("\n").some((l) => /needs \d+/.test(l) && !/already unmet/.test(l)) ? " REQ-UNMET" : "";
      const unrec = (sim.split(/did not recognise these item lines[^\n]*\n/)[1] || "").split("\n\n")[0].trim();
      const div = toDiv(l.listing.price);
      const row = { tier, slot, name: `${l.item.name || ""} ${l.item.typeLine}`.trim(), price: l.listing.price, div: Number(div.toFixed(2)), combined: after, pct: Number(pct), life: Number(life), req: !!req, text, search: tradeUrl(r.id), whisper: l.listing.whisper ? true : false };
      results.push(row);
      row.unrecognised = unrec;
      console.log(`  ${String(row.div).padStart(6)} div  Combined ${isNaN(after) ? "   ?   " : (after / 1e6).toFixed(1).padStart(6) + "M"} (${pct}%)  life ${life}%${req}  ${row.name}${unrec ? "  [unparsed: " + unrec.replace(/\s+/g, " ").slice(0, 60) + "]" : ""}`);
    }
  }
  fs.writeFileSync(`trade_${slot.replace(/\s+/g, "_")}_${build.replace(/[\\/]+/g, "_").replace(/\.xml$/, "")}.json`, JSON.stringify(results, null, 1));
  pob.close(); process.exit(0);
}

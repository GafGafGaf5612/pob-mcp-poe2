#!/usr/bin/env node
/*
 * pinnacle.mjs — pinnacle-boss requirements for Path of Exile 3.30.
 *
 * Answers, from a fixed evidence snapshot:
 *   - how much raw DPS a build needs for 60 / 30 / 15 seconds;
 *   - how much raw damage one hit needs to skip a phase or the whole fight;
 *   - how much a 1 s / 2 s burst needs;
 *   - which raw hit the boss deals (EHP check);
 *   - whether the snapshot is still actual for the installed client / PoB.
 *
 * Commands:
 *   node tools/pinnacle/pinnacle.mjs list
 *   node tools/pinnacle/pinnacle.mjs show "uber shaper"
 *   node tools/pinnacle/pinnacle.mjs burst "uber maven" --variant uber
 *   node tools/pinnacle/pinnacle.mjs ehp "shaper"
 *   node tools/pinnacle/pinnacle.mjs report "uber shaper" --dps 7000000 --preset pinnacle --max-hit 18000
 *   node tools/pinnacle/pinnacle.mjs check
 *   node tools/pinnacle/pinnacle.mjs search "sirus"
 *
 * Data: tools/data/pinnacle (synced from builds/2026-11-22_pinnacle-boss-db).
 * Evidence and formulas: builds/2026-11-22_pinnacle-boss-db/REPORT.md + SOURCES.md.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { ROOT, TOOLS } from "../lib/paths.mjs";

const DATA = path.join(TOOLS, "data", "pinnacle");
const meta = readJson("meta.json");
const pin = readJson("pinnacle.json");
const burst = readJson("burst.json");
const summary = readJson("summary.json");
const attacks = readJson("attack_table.json");
let bossesAll = [];
try { bossesAll = readJson("bosses_all.json").bosses || []; } catch { /* optional */ }

const args = process.argv.slice(2);
const { opts, pos } = parseArgs(args);
const cmd = pos[0] && !pos[0].startsWith("-") ? pos[0] : "help";
const positional = pos.slice(cmd === "help" ? 0 : 1);
function parseArgs(argv) {
  const opts = {};
  const pos = [];
  const FLAGS = new Set(["strict", "json", "help"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      if (FLAGS.has(key)) opts[key] = true;
      else if (argv[i + 1] && !argv[i + 1].startsWith("--")) opts[key] = argv[++i];
      else opts[key] = true;
    } else {
      pos.push(a);
    }
  }
  return { opts, pos };
}
function opt(name, fallback = null) { return opts[name] ?? fallback; }
function flag(name) { return opts[name] === true; }

function readJson(name) {
  return JSON.parse(fs.readFileSync(path.join(DATA, name), "utf8"));
}
function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}
const nf = new Intl.NumberFormat("en-US");
const fmt = v => v == null ? "—" : nf.format(Math.round(v));
const pct = v => v == null ? "—" : `${v}%`;
const norm = s => String(s).toLowerCase().replace(/[_()[\],]/g, " ").replace(/\s+/g, " ").trim();
const variantName = v => v === "uber" ? "Uber" : "Base";

const byKey = new Map();
for (const s of summary) byKey.set(`${s.id}|${s.variant}`, s);
const burstByKey = new Map();
for (const b of burst.rows) burstByKey.set(`${b.id}|${b.variant}`, b);

const ALIASES = new Map([
  ["uber elder", "uber_elder"],
  ["uber uber elder", "uber_elder"],
  ["cortex", "venarius"],
  ["venarius cortex", "venarius"],
  ["searing exarch", "exarch"],
  ["exarch", "exarch"],
  ["eater of worlds", "eater"],
  ["eater", "eater"],
  ["apex", "atziri_normal"],
  ["apex of sacrifice", "atziri_normal"],
  ["alluring abyss", "atziri_uber"],
  ["alluring", "atziri_uber"],
  ["uber atziri", "atziri_uber"],
  ["atziri uber", "atziri_uber"],
  ["atziri", "atziri"],
  ["black star", "black_star"],
  ["infinite hunger", "infinite_hunger"],
  ["hunger", "infinite_hunger"],
  ["neglect", "incarnation_neglect"],
  ["fear", "incarnation_fear"],
  ["dread", "incarnation_dread"],
  ["maven", "maven"],
  ["sirus", "sirus"],
  ["shaper", "shaper"],
  ["elder", "elder"],
]);

function findEncounters(query) {
  const q = norm(query);
  if (!q) return [];
  if (ALIASES.has(q)) {
    const id = ALIASES.get(q);
    return pin.encounters.filter(e => e.id === id || (id === "atziri" && e.id.startsWith("atziri")));
  }
  // "uber shaper" -> shaper encounter, only the uber variant.
  const u = q.match(/^uber (.*)$/);
  if (u && ALIASES.has(u[1])) {
    const id = ALIASES.get(u[1]);
    return pin.encounters.filter(e => e.id === id || (id === "atziri" && e.id.startsWith("atziri")));
  }
  const scored = [];
  for (const e of pin.encounters) {
    const id = norm(e.id), name = norm(e.name);
    let score = 0;
    if (id === q || name === q) score = 100;
    else if (name.startsWith(q)) score = 80;
    else if (name.includes(q)) score = 60;
    else if (id.includes(q)) score = 55;
    else if (q.split(" ").every(t => name.includes(t) || id.includes(t))) score = 40;
    if (score) scored.push({ e, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map(x => x.e);
}

function variants(enc, requested) {
  const out = [];
  if (requested !== "uber" && enc.base) out.push({ variant: "base", v: enc.base });
  if (requested !== "base" && enc.uber) out.push({ variant: "uber", v: enc.uber });
  return out;
}

function wantUber(query, requested) {
  if (requested) return requested;
  if (/^uber /.test(norm(query)) && !/^uber elder$/.test(norm(query))) return "uber";
  if (norm(query) === "uber uber elder") return "uber";
  return null;
}

function getStats(enc, variant) { return byKey.get(`${enc.id}|${variant}`); }
function getBurst(enc, variant) { return burstByKey.get(`${enc.id}|${variant}`); }
function compositionParts(comp) {
  if (!comp) return [];
  return comp.split(",").map(x => x.trim()).map(x => {
    const m = x.match(/^([a-z]+)\s+(\d+)%$/i);
    return m ? { type: m[1], pct: Number(m[2]) } : null;
  }).filter(Boolean);
}

function printEncounter(enc, requestedVariant) {
  const area = enc.areaLevel;
  console.log(`\n${enc.name}  [${enc.id}]`);
  console.log(`Area: ${enc.area} (level ${area}) | phase model: ${enc.phaseModel} | data ${meta.gameVersion}`);
  if (enc.phaseNote) console.log(`Phases: ${enc.phaseNote}`);
  for (const { variant, v } of variants(enc, requestedVariant)) {
    const s = getStats(enc, variant) || {};
    const b = getBurst(enc, variant) || {};
    console.log(`\n${variantName(variant).toUpperCase()}`);
    if (variant === "uber") console.log(`  Arena level ${v.areaLevel}; Monsters take ${v.damageTakenLess}% less Damage.`);
    console.log(`  HP raw (min / max): ${fmt(v.hpRaw)} / ${fmt(v.hpRawMax)}`);
    console.log(`  Required raw damage: ${fmt(v.damageRequired)}`);
    console.log(`  DPS 60 / 30 / 15 s (PoB Pinnacle): ${fmt(v.dps.t60)} / ${fmt(v.dps.t30)} / ${fmt(v.dps.t15)}`);
    if (variant === "uber") {
      console.log(`  DPS 60 / 30 / 15 s (PoB Uber):     ${fmt(v.dpsPobUber.t60)} / ${fmt(v.dpsPobUber.t30)} / ${fmt(v.dpsPobUber.t15)}`);
    }
    console.log(`  One hit before first phase: ${fmt(v.firstPhaseDamageRequired)} (full bar; ${pct(v.firstPhaseThresholdRaw ? Math.round(100 * v.firstPhaseThresholdRaw / v.firstPhaseHpRaw) : 100)} threshold)`);
    if (variant === "uber") console.log(`    in PoB Uber preset: ${fmt(v.oneHitBeforeFirstPhasePobUber)}`);
    console.log(`  Whole fight one hit (max phases): ${v.wholeFightOneHitRawPob == null ? "impossible (multi-bar/multi-entity)" : fmt(v.wholeFightOneHitRawPob)}`);
    if (variant === "uber" && v.wholeFightOneHitPobUber != null) console.log(`    in PoB Uber preset: ${fmt(v.wholeFightOneHitPobUber)}`);
    console.log(`  Burst 1 / 2 s (PoB Pinnacle): ${fmt(b.burst1Pinnacle)} / ${fmt(b.burst2Pinnacle)}`);
    if (variant === "uber") console.log(`  Burst 1 / 2 s (PoB Uber):     ${fmt(b.burst1PobUber)} / ${fmt(b.burst2PobUber)}`);
    console.log(`  Verdict: ${b.verdictCode || "—"} — ${b.verdictText || ""}`);
    if (s.maxHit != null) {
      const parts = compositionParts(s.maxHitComposition);
      const per = parts.length > 1
        ? `; per type: ${parts.map(p => `${fmt(s.maxHit * p.pct / 100)} ${p.type}`).join(", ")}`
        : "";
      console.log(`  Max hit against you: ${fmt(s.maxHit)}${s.maxHitHits > 1 ? " ×" + s.maxHitHits : ""} — ${s.maxHitAttack} (${s.maxHitComposition}${per})`);
      if (s.maxHitFlags) console.log(`    flags: ${s.maxHitFlags}`);
    } else if (s.genericLowerBound != null) {
      console.log(`  Max hit against you: no exact number; generic lower bound ${fmt(s.genericLowerBound)} (not an EHP target)`);
    }
  }
  console.log("");
}

function printBurst(enc, requestedVariant) {
  console.log(`\nBurst — ${enc.name}  [${meta.gameVersion}]`);
  for (const { variant, v } of variants(enc, requestedVariant)) {
    const b = getBurst(enc, variant);
    console.log(`${variantName(variant)}: 1 s ${fmt(b.burst1Pinnacle)} | 2 s ${fmt(b.burst2Pinnacle)}  (PoB Pinnacle)`);
    if (variant === "uber") console.log(`       1 s ${fmt(b.burst1PobUber)} | 2 s ${fmt(b.burst2PobUber)}  (PoB Uber)`);
    console.log(`       ${b.verdictCode}: ${b.verdictText}`);
  }
  console.log(`\nFormula: DPS = required raw damage / window. Uber required raw damage = raw HP / 0.3.`);
  console.log(`PoB Uber already has the 70% less inside, so its number is 0.3x the Pinnacle number.`);
  console.log("");
}

function printEhp(enc, requestedVariant) {
  console.log(`\nEHP / max hits — ${enc.name}  [${meta.gameVersion}]`);
  const rows = attacks.rows.filter(r => r.encounter === enc.id && (!requestedVariant || r.variant === requestedVariant));
  for (const variant of ["base", "uber"]) {
    const rr = rows.filter(r => r.variant === variant);
    if (!rr.length) continue;
    console.log(`\n${variantName(variant).toUpperCase()}`);
    for (const r of rr.sort((a, b) => (b.rawMax ?? -1) - (a.rawMax ?? -1))) {
      const val = r.rawMax == null ? (r.generic ? "generic" : "no exact number") : fmt(r.rawMax) + (r.hits > 1 ? " ×" + r.hits : "");
      console.log(`  ${val.padEnd(18)} ${r.attack}  [${r.type}]  ${r.composition || ""}`);
      if (r.flags) console.log(`    ${r.flags}`);
      if (r.note) console.log(`    ${r.note}`);
    }
  }
  console.log(`\nCompare the raw hit with PoB MaximumHitTaken for the same damage type.`);
  console.log(`A DoT is not a hit; a multi-hit attack needs all hits, not only the biggest one.`);
  console.log("");
}

function markdownReport(enc, requestedVariant, status = null) {
  const lines = [];
  lines.push(`### Pinnacle check — ${enc.name} (${meta.gameVersion})`);
  lines.push("");
  lines.push(`Data: ${meta.dataBuiltAt}; source: \`${meta.sourceTask}\`; preset: ${opt("preset", "pinnacle")}.`);
  if (status) {
    const label = status.failures ? "FAIL" : status.warnings ? "WARN" : "PASS";
    lines.push(`Data check: **${label}** (${status.failures} failures, ${status.warnings} warnings).`);
    if (status.failures) lines.push(`> **WARNING: data check FAILED — do not use these numbers in a final report.**`);
  } else {
    lines.push(`Data check: not run — run \`node tools/pinnacle/pinnacle.mjs check\`.`);
  }
  lines.push("");
  const dps = Number(opt("dps", "")) || null;
  const preset = opt("preset", "pinnacle");
  const maxHit = Number(opt("max-hit", "")) || null;
  lines.push(`| Variant | Required raw damage | DPS 60 s (Pinnacle) | DPS 60 s (Uber) | Your DPS | Time | Burst 1 s | Burst 2 s | Boss max hit | Your max hit | Verdict |`);
  lines.push(`|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|`);
  for (const { variant, v } of variants(enc, requestedVariant)) {
    const s = getStats(enc, variant) || {};
    const b = getBurst(enc, variant) || {};
    let time = "—";
    if (dps) {
      if (preset === "uber") {
        time = variant === "uber" ? `${(v.hpRaw / dps).toFixed(1)} s` : "n/a (Uber preset)";
      } else {
        time = `${(v.damageRequired / dps).toFixed(1)} s`;
      }
    }
    const burst1 = preset === "uber" ? b.burst1PobUber : b.burst1Pinnacle;
    const burst2 = preset === "uber" ? b.burst2PobUber : b.burst2Pinnacle;
    const parts = compositionParts(s.maxHitComposition);
    const mixed = parts.length > 1;
    const perType = mixed ? parts.map(p => `${fmt(s.maxHit * p.pct / 100)} ${p.type}`).join(" + ") : null;
    const bossMax = s.maxHit == null
      ? "—"
      : fmt(s.maxHit) + (s.maxHitHits > 1 ? " ×" + s.maxHitHits : "") + (mixed ? ` (${perType})` : "");
    const yourMax = maxHit == null ? "—" : fmt(maxHit);
    let ehp = "—";
    if (maxHit != null && s.maxHit != null) {
      if (mixed) ehp = `CHECK per type (${perType})`;
      else {
        const ok = maxHit >= s.maxHit;
        ehp = (ok ? "PASS" : "FAIL") + (s.maxHitHits > 1 ? ` (per hit; ×${s.maxHitHits})` : "");
      }
    }
    lines.push(`| ${variantName(variant)} | ${fmt(v.damageRequired)} | ${fmt(v.dps.t60)} | ${fmt(v.dpsPobUber.t60)} | ${dps ? fmt(dps) : "—"} | ${time} | ${fmt(burst1)} | ${fmt(burst2)} | ${bossMax} | ${yourMax} | ${ehp} / ${b.verdictCode || "—"} |`);
  }
  lines.push("");
  lines.push(`- ` + "Your DPS must be measured in the **same preset** as the requirement column. `Pinnacle` has no 70% less; `Uber` has it inside, so its number is 3.33x smaller.");
  lines.push(`- The ` + "`Boss max hit` is raw. Compare it with PoB `MaximumHitTaken` for the same damage type; a DoT and a multi-hit series are not covered by one number.");
  lines.push(`- ` + "For a **mixed** hit (e.g. Sirus Meteor 25/25/25/25), compare each per-type component, not the total. The total 37,067 does **not** mean 37,067 in one resistance.");
  lines.push(`- ` + "`Verdict`: `multi-bar` = the whole fight cannot be skipped in one burst; `hp-gated` = phase triggers on a hit; `single-unverified` / `time-gated-unknown` = not confirmed.");
  lines.push("");
  return lines.join("\n");
}

function printReport(encs, status = null) {
  for (const enc of encs) console.log(markdownReport(enc, opt("variant"), status));
}

function runChecks(verbose = true) {
  const result = { ok: true, warnings: 0, failures: 0, lines: [] };
  const add = (level, title, detail) => {
    if (level === "FAIL") result.failures++;
    if (level === "WARN") result.warnings++;
    result.lines.push({ level, title, detail: detail || "" });
    if (!verbose) return;
    const mark = level === "OK" ? "OK  " : level === "WARN" ? "WARN" : "FAIL";
    console.log(`[${mark}] ${title}${detail ? " — " + detail : ""}`);
  };

  if (verbose) {
    console.log(`\nPinnacle data check — ${meta.gameVersion}`);
    console.log(`Snapshot: ${meta.dataBuiltAt}; synced: ${meta.syncedAt}; source: ${meta.sourceTask}\n`);
  }

  // 1. Files that were copied must still match meta.json.
  let fileBad = 0;
  for (const [name, rec] of Object.entries(meta.files || {})) {
    const file = path.join(DATA, name);
    if (!fs.existsSync(file)) { add("FAIL", `missing data file: ${name}`); fileBad++; continue; }
    if (sha256(file) !== rec.sha256) { add("FAIL", `hash changed: ${name}`, "re-run sync.mjs"); fileBad++; }
  }
  if (!fileBad) add("OK", `data files match meta.json`, `${Object.keys(meta.files || {}).length} files`);

  // 1b. The source task's client tables, if the task folder is still present.
  const sourceClient = path.join(ROOT, meta.sourceTask || "", "client");
  if (fs.existsSync(sourceClient) && meta.client?.files?.length) {
    let checked = 0, badClient = 0;
    for (const rec of meta.client.files) {
      const file = path.join(sourceClient, rec.name + ".datc64");
      if (!fs.existsSync(file)) continue;
      checked++;
      if (sha256(file) !== rec.sha256) badClient++;
    }
    if (checked && !badClient) add("OK", "source client tables unchanged", `${checked} .datc64 hashes`);
    else if (badClient) add("FAIL", "source client tables changed", `${badClient}/${checked} hashes differ`);
  }

  // 2. HP validation against poedb.
  const valFile = path.join(DATA, "validation.csv");
  if (fs.existsSync(valFile)) {
    const rows = fs.readFileSync(valFile, "utf8").trim().split(/\r?\n/).slice(1);
    const exact = rows.filter(l => l.trim().endsWith(",exact")).length;
    if (rows.length === 17 && exact === 17) add("OK", `HP validation`, `${exact}/${rows.length} exact vs poedb`);
    else add("FAIL", `HP validation`, `${exact}/${rows.length} exact (expected 17/17)`);
  } else add("FAIL", "validation.csv missing");

  // 3. Internal consistency.
  const encs = pin.encounters.length;
  const variantsN = pin.encounters.reduce((n, e) => n + (e.base ? 1 : 0) + (e.uber ? 1 : 0), 0);
  const burstN = burst.rows.length;
  let bad = 0;
  for (const e of pin.encounters) {
    for (const v of [e.base, e.uber].filter(Boolean)) {
      for (const [key, t] of [["t60", 60], ["t30", 30], ["t15", 15]]) {
        if (v.dps[key] !== Math.round(v.damageRequired / t)) { bad++; break; }
      }
      if (v.variant === "uber" && v.dpsPobUber.t60 !== Math.round(v.hpRaw / 60)) bad++;
      const b = burst.rows.find(x => x.id === e.id && x.variant === v.variant);
      if (!b || b.totalDamageRequired !== v.damageRequired) bad++;
      const s = summary.find(x => x.id === e.id && x.variant === v.variant);
      if (!s || s.dps60 !== v.dps.t60 || s.oneHitRawPob !== v.oneHitBeforeFirstPhaseRawPob) bad++;
    }
  }
  if (meta.counts.attacks != null && meta.counts.attacks !== attacks.rows.length) bad++;
  if (encs === meta.counts.encounters && variantsN === meta.counts.variants && burstN === variantsN && bad === 0) {
    add("OK", "internal consistency", `${encs} encounters / ${variantsN} variants / ${burstN} burst rows`);
  } else {
    add("FAIL", "internal consistency", `${encs} encounters / ${variantsN} variants / ${burstN} burst rows / ${bad} mismatches`);
  }

  // 4. PoB sources.
  if (meta.pob?.root && fs.existsSync(meta.pob.root)) {
    const bs = path.join(meta.pob.root, "Data", "BossSkills.lua");
    const co = path.join(meta.pob.root, "Modules", "ConfigOptions.lua");
    if (fs.existsSync(bs) && sha256(bs) === meta.pob.bossSkillsSha256) add("OK", "PoB Data/BossSkills.lua unchanged");
    else add("WARN", "PoB Data/BossSkills.lua changed", "boss preset damage may differ; re-run pob_presets.cjs and sync.mjs");
    if (fs.existsSync(co) && sha256(co) === meta.pob.configOptionsSha256) add("OK", "PoB Modules/ConfigOptions.lua unchanged");
    else add("WARN", "PoB Modules/ConfigOptions.lua changed", "preset formula may differ; re-check");
  } else {
    add("WARN", "PoB source not found", "set POB_PATH in .mcp.json; cannot verify boss presets");
  }

  // 5. Live client.
  const log = findClientLog();
  if (log) {
    const text = fs.readFileSync(log, "utf8");
    const matches = [...text.matchAll(/release\/tags\/([^\s]+)/g)];
    const version = matches.length ? matches[matches.length - 1][1] : null;
    if (version === meta.gameVersion) add("OK", `live client version`, `${version} (${log})`);
    else add("FAIL", `live client version`, `client ${version || "unknown"} vs data ${meta.gameVersion}`);
  } else {
    add("WARN", "client log not found", "pass --client-log <Client.txt>; cannot verify the live game version");
  }

  // 6. Client bundle newer than the data?
  const index = findClientIndex();
  if (index) {
    const st = fs.statSync(index);
    const built = Date.parse(meta.dataBuiltAt);
    if (st.mtimeMs > built + 3600_000) {
      add("WARN", "client bundle is newer than the data", `${new Date(st.mtimeMs).toISOString()} > ${meta.dataBuiltAt}`);
    } else {
      add("OK", "client bundle not newer than the data", `${new Date(st.mtimeMs).toISOString()}`);
    }
  } else {
    add("WARN", "client bundle not found", "cannot compare _.index.bin mtime");
  }

  // 7. Age.
  const days = (Date.now() - Date.parse(meta.dataBuiltAt)) / 86400000;
  if (days > 30) add("WARN", "snapshot is older than 30 days", `${days.toFixed(1)} days`);
  else add("OK", "snapshot age", `${days.toFixed(1)} days`);

  result.ok = result.failures === 0 && (!flag("strict") || result.warnings === 0);
  return result;
}

function check() {
  const json = flag("json");
  const result = runChecks(!json);
  const failed = result.failures > 0 || (flag("strict") && result.warnings > 0);
  if (json) console.log(JSON.stringify(result, null, 2));
  else console.log(`\nResult: ${failed ? "FAIL" : "PASS"} (${result.failures} failures, ${result.warnings} warnings${flag("strict") ? ", strict" : ""})`);
  process.exit(failed ? 1 : 0);
}

function findClientLog() {
  const candidates = [];
  if (opt("client-log")) candidates.push(opt("client-log"));
  if (process.env.POE_CLIENT_LOG) candidates.push(process.env.POE_CLIENT_LOG);
  if (meta.client?.index?.path) candidates.push(path.join(path.dirname(path.dirname(meta.client.index.path)), "logs", "Client.txt"));
  candidates.push(
    "D:/SteamLibrary/steamapps/common/Path of Exile/logs/Client.txt",
    "C:/Program Files (x86)/Steam/steamapps/common/Path of Exile/logs/Client.txt",
    "C:/Program Files/Steam/steamapps/common/Path of Exile/logs/Client.txt",
    path.join(process.env.HOME || "", "Library/Application Support/Path of Exile/logs/Client.txt"),
  );
  return candidates.find(p => p && fs.existsSync(p)) || null;
}

function findClientIndex() {
  const candidates = [];
  if (meta.client?.index?.path) candidates.push(meta.client.index.path);
  if (process.env.POE_CLIENT_DIR) candidates.push(path.join(process.env.POE_CLIENT_DIR, "Bundles2", "_.index.bin"));
  candidates.push(
    "D:/SteamLibrary/steamapps/common/Path of Exile/Bundles2/_.index.bin",
    "C:/Program Files (x86)/Steam/steamapps/common/Path of Exile/Bundles2/_.index.bin",
  );
  return candidates.find(p => p && fs.existsSync(p)) || null;
}

function searchRoster(query) {
  const q = norm(query);
  const rows = bossesAll
    .filter(b => norm(b.name).includes(q) || norm(b.id).includes(q))
    .slice(0, 30);
  console.log(`\nRoster search "${query}" — ${rows.length} shown of ${bossesAll.length} rows (${meta.gameVersion})`);
  for (const b of rows) {
    const area = b.primary || {};
    console.log(`${String(b.row).padStart(5)}  ${b.name}`);
    console.log(`       ${b.id} | area ${area.areaName || "?"} (${area.level || "?"}) | bossBar=${b.bossBar} | lifeMult=${b.lifeMultiplier}% | HP=${b.hp == null ? "?" : fmt(b.hp)}`);
  }
  console.log("");
}

function list() {
  console.log(`\nPinnacle encounters — ${meta.gameVersion} (${pin.encounters.length} encounters)`);
  for (const e of pin.encounters) {
    const variantsTxt = [e.base ? "base" : null, e.uber ? "uber" : null].filter(Boolean).join("+");
    console.log(`  ${e.id.padEnd(22)} ${e.name.padEnd(42)} ${variantsTxt}`);
  }
  console.log(`\nUse: show <id|name>; burst <id|name>; ehp <id|name>; report <id|name> --dps N --preset pinnacle|uber --max-hit N`);
  console.log("");
}

function help() {
  console.log(`
pinnacle.mjs — pinnacle boss requirements for PoE ${meta.gameVersion}

Usage:
  node tools/pinnacle/pinnacle.mjs <command> [query] [options]

Commands:
  list                         all 15 encounters and their variants
  show <boss>                  HP, DPS, one-hit, burst, EHP for base and uber
  burst <boss>                 burst 1 s / 2 s only
  ehp <boss>                   max raw hits of the boss
  report <boss...>             Markdown block for a build report
  search <text>                search all 470 boss rows from the client
  check                        data actuality: version, hashes, validation, age

Options:
  --variant base|uber          only one variant
  --dps N                      your PoB DPS (for report)
  --preset pinnacle|uber       which PoB preset the DPS is measured in (default: pinnacle)
  --max-hit N                  your PoB MaximumHitTaken (for report)
  --client-log <path>          Client.txt for the version check
  --strict                     warnings fail the check
  --json                       machine-readable check output

Examples:
  node tools/pinnacle/pinnacle.mjs show "uber shaper"
  node tools/pinnacle/pinnacle.mjs burst "uber maven"
  node tools/pinnacle/pinnacle.mjs report "uber shaper" --dps 7000000 --preset pinnacle --max-hit 18000
  node tools/pinnacle/pinnacle.mjs check

Numbers are raw damage before mitigation. Compare with PoB MaximumHitTaken
for the same damage type. Pinnacle and Uber presets must not be mixed:
the Uber preset already applies 70% less, so its DPS is 3.33x smaller.
`);
}

if (cmd === "help" || flag("help")) { help(); process.exit(0); }
if (cmd === "check") { check(); }
if (cmd === "list") { list(); process.exit(0); }
if (cmd === "search") {
  if (!positional.length) { console.error("search needs a query"); process.exit(2); }
  searchRoster(positional.join(" "));
  process.exit(0);
}

const query = positional.join(" ").trim();
if (!query) { help(); process.exit(2); }
const found = findEncounters(query);
if (!found.length) {
  console.error(`No encounter matches "${query}". Run: node tools/pinnacle/pinnacle.mjs list`);
  process.exit(2);
}
const requestedVariant = (() => {
  const wanted = wantUber(query, opt("variant"));
  if (wanted === "uber" && found.every(e => !e.uber)) return "base";
  return wanted;
})();

if (cmd === "show") { found.forEach(e => printEncounter(e, requestedVariant)); process.exit(0); }
if (cmd === "burst") { found.forEach(e => printBurst(e, requestedVariant)); process.exit(0); }
if (cmd === "ehp") { found.forEach(e => printEhp(e, requestedVariant)); process.exit(0); }
if (cmd === "report") {
  const status = runChecks(false);
  printReport(found, status);
  process.exit(status.failures > 0 || (flag("strict") && status.warnings > 0) ? 1 : 0);
}

console.error(`Unknown command: ${cmd}`);
help();
process.exit(2);

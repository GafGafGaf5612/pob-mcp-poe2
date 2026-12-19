#!/usr/bin/env node
/**
 * Call every advertised MCP tool once against the PoE2 reference build.
 *
 *   node tools/poe2/tool-parity.mjs [--list]
 *
 * A tool passes when it returns text (including a `notSupported: ...` text) or
 * is explicitly skipped because it needs network/import input. The run writes
 * builds/2026-11-23_poe2-port/logs/parity.json and exits non-zero on any
 * unexpected error.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { startMcpServer } from "../../tests/smoke/mcpClient.mjs";
import { itemListingToPobText } from "../../build/services/itemParser.js";

const logDir = resolve("builds/2026-11-23_poe2-port/logs");
mkdirSync(logDir, { recursive: true });

// Live network mode needs the user's trade session; the standalone live tests
// read .poe-session.env themselves, but this process starts its own server.
if (!process.env.POE_SESSION_ID) {
  const sessionFile = resolve(".poe-session.env");
  if (existsSync(sessionFile)) {
    const match = readFileSync(sessionFile, "utf8").match(/^\s*POE_SESSION_ID\s*=\s*(.+)\s*$/m);
    if (match) process.env.POE_SESSION_ID = match[1].trim();
  }
}
const workDir = resolve("builds/2026-11-23_poe2-port/parity");
rmSync(workDir, { recursive: true, force: true });
mkdirSync(workDir, { recursive: true });

const reference = resolve("builds/2026-11-23_poe2-port/reference/reference.xml");
if (!readFileSync(reference, "utf8")) throw new Error("reference.xml is missing");
cpSync(reference, join(workDir, "reference.xml"));
cpSync(reference, join(workDir, "reference-save.xml"));
cpSync(resolve("builds/2026-11-23_poe2-port/reference/poe_api_response.json"), join(workDir, "character.json"));

const root = process.env.POB2_ROOT || join(process.env.APPDATA ?? "", "Path of Building Community (PoE2)");
const helmet = itemListingToPobText(
  JSON.parse(readFileSync(resolve("tests/fixtures/poe2/trade2/item-runed-helmet.json"), "utf8")),
);

const args = {
  add_gem: { group_index: 1, gem_name: "Lightning Arrow" },
  add_item: { item_text: helmet, slot_name: "Helmet" },
  add_multiple_items: { items: [{ item_text: helmet, slot_name: "Helmet" }] },
  analyze_build: { build_name: "reference.xml" },
  analyze_build_cluster_jewels: {},
  analyze_cluster_jewels: { build_name: "reference.xml" },
  analyze_defenses: { build_name: "reference.xml" },
  analyze_items: { build_name: "reference.xml" },
  analyze_skill_links: { build_name: "reference.xml" },
  batch_modify: { changes: [{ type: "set_level", level: 93 }] },
  calculate_trading_profit: { league: "Forbidden Rites", currency_chain: ["divine", "chaos", "divine"] },
  check_boss_readiness: { boss: "Jamanra, the Abomination" },
  classify_item_affixes: { mod_lines: ["+10 to maximum Life"] },
  compare_builds: { build1: "reference.xml", build2: "reference.xml" },
  compare_gem_setups: {
    build_name: "reference.xml",
    setups: [
      { name: "base", gems: ["Crossbow Shot", "Bleed I"] },
      { name: "brutality", gems: ["Crossbow Shot", "Brutality III"] },
    ],
  },
  compare_trade_items: { item_ids: [] },
  convert_tree_version: { version: "0_5", remove: false },
  export_share_code: {},
  import_character: { character_path: "character.json", label: "Parity character" },
  list_tree_versions: {},
  pob2_audit: { action: "all" },
  pob2_builds: { action: "list" },
  pob2_breakdown: { action: "list" },
  pob2_calcs: {},
  pob2_craft: { action: "list_bases", query: "Crimson", limit: 2 },
  pob2_compare: { action: "list" },
  pob2_item_db: { source: "both", query: "a", limit: 2 },
  pob2_attribute_node: {},
  pob2_simulate: { model: "survive", max_attacks: 2 },
  pob2_loadouts: { action: "list" },
  pob2_minion_library: { kind: "spectre", action: "search", query: "Lightless" },
  pob2_minions: { action: "options" },
  pob2_party: { action: "get" },
  pob2_power_report: { action: "list" },
  pob2_trade_band: { league: "Forbidden Rites", slot: "Helmet", cap_div: 2 },
  pob2_price_item: { league: "Forbidden Rites", slot: "Helmet", item_text: helmet, cap_div: 2 },
  pob2_craft_base: { league: "Forbidden Rites", base: "Expert Vaal Cuirass", cap_div: 2, ilvl: 80 },
  pob2_runes: { action: "list", slot: "Helmet" },
  pob2_sets: { kind: "item", action: "list" },
  pob2_undo: { tab: "items", action: "status" },
  compare_trees: { build1: "reference.xml", build2: "reference.xml" },
  connect_nodes: { target_node_ids: [51213] },
  create_budget_build: { build_name: "reference.xml" },
  create_no_trade_build: { mode: "regear", build_name: "reference.xml" },
  create_socket_group: { label: "Parity" },
  create_spec: { title: "Parity" },
  delete_spec: { index: 2 },
  export_build: { build_name: "reference.xml", output_name: "parity-export.xml", overwrite: true },
  export_build_summary: {},
  export_full_stats: {},
  find_affix_tiers: { search: "maximum Life" },
  find_arbitrage: { league: "Forbidden Rites" },
  find_best_anointment: { slot: "Amulet", max_results: 3 },
  find_item_upgrades: { slot: "Helmet" },
  find_optimal_links: { build_name: "reference.xml", link_count: 5 },
  find_path_to_node: { target_node_id: "51213" },
  find_resistance_gear: {
    league: "Forbidden Rites",
    fire_resist_needed: 40,
    max_price_per_item: 20,
    total_budget: 100,
    currency: "exalted",
    slots: ["Helmet"],
    limit: 3,
  },
  find_weighted_trade_items: { league: "Forbidden Rites", slot: "Helmet", limit: 3 },
  gem_upgrade_path: { build_name: "reference.xml" },
  generate_shopping_list: { build_name: "reference.xml", league: "Forbidden Rites" },
  generate_weighted_trade_query: { slot: "Helmet" },
  get_build_issues: {},
  get_build_notes: { build_name: "reference.xml" },
  get_build_stats: { build_name: "reference.xml" },
  get_config: {},
  get_currency_rates: { league: "Forbidden Rites" },
  get_equipped_items: {},
  get_item_price: { item_name: "Defiance of Destiny", league: "Forbidden Rites", rarity: "unique" },
  get_leagues: {},
  get_nearby_nodes: {},
  get_passive_upgrades: { limit: 3 },
  get_recent_changes: {},
  get_skill_setup: { main_only: false },
  list_builds: {},
  list_config_presets: {},
  list_craftable_mods: { item_class: "Helmet", item_level: 80 },
  list_item_sets: {},
  list_snapshots: { build_name: "reference.xml" },
  list_specs: {},
  load_config_preset: { name: "parity" },
  lua_get_ailments: {},
  lua_get_build_info: {},
  lua_get_build_snapshot: {},
  lua_get_capabilities: {},
  lua_get_stats: {},
  lua_get_timeless_jewels: {},
  lua_get_tree: { include_node_ids: true },
  lua_import_code: { code: "eNqV" }, // replaced by SKIP: no valid code fixture yet
  lua_import_pobb: { url_or_id: "https://pobb.in/example" },
  lua_load_build: { build_name: "reference.xml" },
  lua_new_build: { class_name: "Witch", ascendancy: "Infernalist" },
  lua_reload_build: { build_name: "reference.xml" },
  lua_save_build: { build_name: "reference-saved.xml", overwrite: true },
  lua_set_tree: { nodes: [] },
  lua_simulate: { toggleFlask: 1 },
  lua_start: {},
  lua_stat_weights: {},
  lua_stop: {},
  optimize_skill_links: { build_name: "reference.xml" },
  optimize_tree: { build_name: "reference.xml", goal: "dps", max_points: 1 },
  parse_item: { text: helmet },
  plan_leveling: { build_name: "reference.xml" },
  refresh_tree_data: { version: "0_5" },
  remove_gem: { group_index: 1, gem_index: 1 },
  remove_skill: { group_index: 4 },
  rename_spec: { index: 1, title: "Parity" },
  restore_snapshot: { build_name: "reference.xml", snapshot_id: "latest" },
  save_config_preset: { name: "parity" },
  save_tree: { build_name: "reference-save.xml", nodes: [] },
  search_cluster_jewels: { league: "Forbidden Rites", jewel_size: "Large" },
  search_stats: { query: "maximum life" },
  search_trade_items: { league: "Forbidden Rites", item_type: "body armour", max_price: 5, limit: 3 },
  search_tree_nodes: { query: "Attack Speed" },
  select_item_set: { id: 1 },
  select_spec: { index: 1 },
  set_build_notes: { build_name: "reference.xml", notes: "parity" },
  set_character_level: { level: 93 },
  set_config: { config_name: "enemyIsBoss", value: "None" },
  set_enemy_stats: {},
  set_gem_level: { group_index: 1, gem_index: 1, level: 20 },
  set_gem_quality: { group_index: 1, gem_index: 1, quality: 20 },
  set_main_skill: { group_index: "main" },
  setup_skill_with_gems: { label: "Parity2", active_gem: "Lightning Arrow", support_gems: ["Rapid Attacks I"] },
  snapshot_build: { build_name: "reference.xml", description: "parity" },
  start_watching: {},
  stop_watching: {},
  suggest_crafting: { slot: "Helmet" },
  suggest_masteries: {},
  suggest_optimal_nodes: { build_name: "reference.xml", goal: "dps", points_available: 1 },
  suggest_support_gems: { build_name: "reference.xml" },
  suggest_watchers_eye: {},
  toggle_flask: { slot_name: "Flask 1", active: true },
  toggle_gem: { group_index: 1, gem_index: 1, enabled: false },
  toggle_socket_group: { group_index: 1, enabled: false },
  update_tree_delta: { add_nodes: ["18684"] },
  validate_build: { build_name: "reference.xml" },
  validate_gem_quality: { build_name: "reference.xml" },
  watch_status: {},
};

const NETWORK = new Set([
  "search_trade_items", "get_item_price", "compare_trade_items", "find_resistance_gear",
  "find_weighted_trade_items", "generate_shopping_list", "create_budget_build",
  "get_leagues", "get_currency_rates", "calculate_trading_profit", "lua_import_pobb",
  "pob2_trade_band", "pob2_price_item", "pob2_craft_base",
]);
// Live network mode covers the trade2/poe.ninja tools that do not need a
// dynamic fixture; shopping/budget have their own live tests, compare_trade_items
// needs two real ids, and lua_import_pobb needs a real paste.
const LIVE_NETWORK =
  process.env.POE2_LIVE_NETWORK === "1" || process.env.POE2_LIVE_TRADE === "1";
const NETWORK_LIVE_SKIP = new Set([
  "compare_trade_items",
  "lua_import_pobb",
  "generate_shopping_list",
  "create_budget_build",
]);

const SKIP = new Set([
  "lua_start", "lua_stop", "lua_import_code",
]);

const listOnly = process.argv.includes("--list");
if (listOnly) {
  for (const name of Object.keys(args).sort()) console.log(name);
  process.exit(0);
}

const { child, request, notify } = startMcpServer({
  POB_GAME: "poe2",
  POB2_ROOT: root,
  POB_CMD: process.env.POB_CMD || resolve("E:/pob-mcp/tools/luajit/luajit.exe"),
  POB_TIMEOUT_MS: "180000",
  MCP_REQUEST_TIMEOUT_MS: "180000",
  POB_DIRECTORY: workDir,
  POE_TRADE_ENABLED: "true",
});

const MUTATING = new Set([
  "add_gem", "add_item", "add_multiple_items", "batch_modify", "connect_nodes", "create_socket_group",
  "create_spec", "delete_spec", "load_config_preset", "lua_import_code", "lua_new_build",
  "lua_reload_build", "lua_save_build", "lua_set_tree", "lua_simulate", "remove_gem", "remove_skill",
  "rename_spec", "restore_snapshot", "save_config_preset", "save_tree", "select_item_set", "select_spec",
  "set_build_notes", "set_character_level", "set_config", "set_enemy_stats", "set_gem_level",
  "set_gem_quality", "set_main_skill", "setup_skill_with_gems", "snapshot_build", "toggle_flask",
  "toggle_gem", "toggle_socket_group", "update_tree_delta", "convert_tree_version", "import_character",
]);

const results = [];
let dirty = false;
// Tools that need a prerequisite call in the same server state, because the
// parity loop reloads the reference before every mutation.
const prepare = {
  delete_spec: async () => call("create_spec", { title: "Parity", copyFrom: 1 }),
  load_config_preset: async () => call("save_config_preset", { name: "parity" }),
  restore_snapshot: async () =>
    call("snapshot_build", { build_name: "reference.xml", description: "parity", tag: "latest" }),
  // Weighted search asks the loaded build for its stat weights; the build must
  // be in the bridge before find_weighted_trade_items runs.
  find_weighted_trade_items: async () =>
    call("lua_load_build", { build_name: "reference.xml" }),
};
// delete_spec must see the spec its prepare call created.
const NO_RELOAD = new Set(["delete_spec"]);
const call = async (name, toolArgs) => {
  const response = await request("tools/call", { name, arguments: toolArgs });
  const text = response.result?.content?.[0]?.text ?? "";
  if (text.startsWith("notSupported:")) return { name, status: "notSupported", text };
  if (response.error || response.result?.isError) return { name, status: "error", text: text || JSON.stringify(response.error) };
  // A tool that says it did the work but dropped the requested node is a
  // failure, not an "ok" with a warning buried in the text.
  if (/\bwere NOT allocated\b/i.test(text)) return { name, status: "error", text };
  return { name, status: "ok", text: text.slice(0, 200) };
};

try {
  await request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "parity", version: "1.0" } });
  notify("notifications/initialized", {});
  const listed = await request("tools/list", {});
  const names = listed.result.tools.map((tool) => tool.name).sort();
  for (const name of names) {
    if (!(name in args)) {
      results.push({ name, status: "skipped", text: "no parity arguments" });
      continue;
    }
    if (NETWORK.has(name)) {
      if (!LIVE_NETWORK || NETWORK_LIVE_SKIP.has(name)) {
        results.push({ name, status: "skipped", text: "network/import tool; covered by its own gate" });
        continue;
      }
      // 10 s between live network tools: each tool may make a small burst of
      // requests, and trade2's IP policy is 15 requests / 60 s.
      await new Promise((resolve) => setTimeout(resolve, 10000));
    }
    if (SKIP.has(name)) {
      results.push({ name, status: "skipped", text: "lifecycle tool; covered by the boot/reference gate" });
      continue;
    }
    // Reload only before a mutating call, and once after the last one: reloading
    // the whole XML before all 80+ read-only tools is what pushed LuaJIT into a
    // multi-minute GC stall during the baseline run.
    if ((MUTATING.has(name) || dirty) && !NO_RELOAD.has(name)) {
      await request("tools/call", { name: "lua_load_build", arguments: { build_name: "reference.xml" } });
      dirty = false;
    }
    if (prepare[name]) await prepare[name]();
    console.error(`[parity] ${name}`);
    const result = await call(name, args[name]);
    if (MUTATING.has(name) && result.status !== "error") dirty = true;
    results.push(result);
  }
} finally {
  child.kill();
}

writeFileSync(join(logDir, "parity.json"), JSON.stringify(results, null, 2), "utf8");
const counts = results.reduce((acc, r) => ((acc[r.status] = (acc[r.status] ?? 0) + 1), acc), {});
console.log(JSON.stringify(counts));
for (const r of results.filter((r) => r.status === "error")) {
  console.log(`ERROR ${r.name}: ${r.text.split("\n")[0].slice(0, 200)}`);
}
process.exitCode = counts.error ? 1 : 0;

# Path of Exile 2 MCP Server — PoB2 Build Engine for AI Agents

[![Path of Exile 2](https://img.shields.io/badge/Path%20of%20Exile%202-1.0.0c-af6025?style=flat-square)](#)
[![PoB2](https://img.shields.io/badge/PoB2-0.26.0-f0b90b?style=flat-square)](#)
[![MCP tools](https://img.shields.io/badge/MCP-141%20tools-6e56cf?style=flat-square)](#available-tools)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?style=flat-square&logo=node.js&logoColor=white)](#quick-start)
[![License](https://img.shields.io/badge/license-GPL--3.0-blue?style=flat-square)](LICENSE)

**pob-mcp-poe2** is a free, open-source **MCP (Model Context Protocol) server for Path of Exile 2**. It connects AI assistants — **Claude Desktop, Claude Code, Cursor, Windsurf, VS Code** and any MCP-compatible client — to **[Path of Building 2 (PoB2)](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2)** and gives them **141 tools** backed by PoB2's real calculation engine and **Path of Exile 2 1.0.0c** game data.

Ask your AI agent to analyze a build, recalculate DPS/EHP, plan passive tree changes, socket runes, price rare gear on the PoE2 trade market, check boss readiness, or build a leveling plan — with numbers from PoB2 instead of guesses.

## Status

| | |
|---|---|
| **Game** | Path of Exile 2 **1.0.0c** |
| **Engine** | Path of Building 2 (PoB2) **0.26.0** |
| **MCP tools** | **141** with Lua bridge + Trade API · **129** with Lua bridge only · **41** XML/data only (measured via `tools/list`) |
| **Tool parity** | **113 ok / 8 notSupported / 20 skipped / 0 errors** (`node tools/poe2/tool-parity.mjs`) |
| **Offline tests** | `npm run test:poe2` (no network, no trade session) |
| **Live gate** | `npm run test:poe2:live` (opt-in; trade2, bands, shopping, budget, PoB2 parity) |
| **Data** | PoB2-generated JSON (`tree05.json`, `tree10.json`, `gems_poe2.json`, `bases_poe2.json`, `uniques_poe2.json`, `mods_poe2.json`, `monster_dmg_poe2.json`, `rates_poe2.json`) + 13 decoded client `.datc64` tables in `tools/data/poe2-client/` |
| **License** | GPL-3.0 |

## Table of Contents

- [What is pob-mcp-poe2?](#what-is-pob-mcp-poe2)
- [What can you ask it to do?](#what-can-you-ask-it-to-do)
- [Features](#features)
- [Quick start](#quick-start)
- [Connect your AI client](#connect-your-ai-client)
- [Configuration](#configuration)
- [Available tools](#available-tools)
- [Typical workflows](#typical-workflows)
- [PoE2 data and accuracy](#poe2-data-and-accuracy)
- [FAQ](#faq)
- [Troubleshooting](#troubleshooting)
- [Development and tests](#development-and-tests)
- [Credits and upstream](#credits-and-upstream)
- [License](#license)

## What is pob-mcp-poe2?

`pob-mcp-poe2` is the **Path of Exile 2 port of the [pob-mcp](https://github.com/ianderse/pob-mcp) MCP server**. It drives the unmodified **Path of Building 2** engine through a LuaJIT stdio bridge (`lua/headless_pob2.lua`, a repo-owned wrapper that loads PoB2's `Launch.lua`) and exposes its calculations, build files, passive tree, items, skills, runes, trade pricing and client data as MCP tools.

- **Real engine, not approximations:** live DPS, EHP, resistances, spirit, mana sustain and tree changes come from PoB2 itself.
- **PoE2-first data:** PoE2 1.0.0c client tables (13 decoded `.datc64` tables), PoB2 0.26.0 tree/skill/item data and PoE2 trade2 pricing.
- **Works with any MCP client:** Claude Desktop, Claude Code, Cursor, Windsurf, VS Code extensions and custom agents.
- **Offline by default:** build analysis, calculations, tree and item tools need no network. Trade tools are optional.
- **No trade session required for the core:** Trade API pricing and weighted searches are opt-in via `POE_TRADE_ENABLED=true` and `POE_SESSION_ID`.

## What can you ask it to do?

- *"Load my PoE2 build and show DPS and EHP against pinnacle bosses."*
- *"Find the best 5 passive nodes I can take with my remaining points."*
- *"Audit my resistances, spirit, mana sustain and gem links — what breaks first?"*
- *"Socket the best runes and compare the result with my current gear."*
- *"Price this rare item on the PoE2 trade market and find upgrades within my budget."*
- *"Build a no-trade leveling plan for this character."*

Website: [gafgafgaf5612.github.io/pob-mcp-poe2](https://gafgafgaf5612.github.io/pob-mcp-poe2/)

---

## Features

### Build Analysis (Always Available)
- **List & Analyze Builds**: Browse builds and extract stats, skills, items, passive trees, and notes from XML
- **Compare Builds**: Side-by-side build comparison
- **File Watching**: Real-time detection of builds saved from PoB with automatic cache invalidation
- **Tree Analysis**: Compare passive trees, find paths to nodes, and discover nearby notables from saved builds

### High-Fidelity Calculations (Lua Bridge)
- **Live Stats**: Calculate stats using PoB's own engine; compare with the GUI using the same engine version, build, spec, item set, skill, and configuration
- **Build Loading & Creation**: Load existing builds or create new ones from scratch by class/ascendancy
- **Passive Tree Editing**: Set full tree allocation and see immediate stat recalculation
- **Tree Specs**: List, switch, create, copy, rename, and delete passive tree specs
- **Node Search**: Search the passive tree for nodes by name or stat text
- **Character Level**: Set level and watch all stats update accordingly
- **Anointment Ranking**: Simulate every anointable notable through PoB's live calculator and rank by DPS/EHP impact

### Item & Skill Management (Lua Bridge)
- **Items**: Add items from PoE clipboard text, view all equipped gear
- **Flasks**: Toggle flasks active/inactive with immediate stat feedback
- **Skills**: Full gem management — create socket groups, add/remove/level/quality gems
- **Batch Operations**: `setup_skill_with_gems` and `add_multiple_items` for efficient workflows

### Build Optimization
- **Defensive Analysis**: 3-layer framework (avoidance / mitigation / recovery) — evaluates EHP, spell suppression, armour/PDR, evasion, block, life regen, and leech
- **Node Suggestions**: Archetype-aware suggestions by goal (damage, life, ES, defense, resist)
- **Passive Simulations**: Rank passive upgrades and mastery choices by live stat impact
- **Tree Optimization**: Recommend nodes within reach of the current allocation
- **Item Upgrade Analysis**: Slot-by-slot upgrade recommendations based on live stats
- **Shopping Specs**: Describe bases and mods to look for based on the loaded build's gaps, without requiring the Trade API
- **Skill Link Optimization**: Detect missing "more" multipliers, penetration gaps, anti-synergies
- **Budget Build Creation**: Generate starter build plans with skill links, gearing strategy, and passive priorities

### Build Validation
- **Comprehensive Checks**: Resistances, life pool, defensive layers, mana, flask immunities, accuracy, damage scaling
- **Severity Classification**: Critical / Warning / Info with actionable suggestions
- **Dual Source**: Uses Lua bridge stats when available, falls back to XML parsing
- **Overall Score**: 0–10 build health score for named saved builds

### Configuration & Scenario Testing (Lua Bridge)
- **Config State**: View bandit, pantheon, enemy settings
- **Toggle Conditions**: Charges, buffs (Onslaught, Fortify, Leeching), boss mode
- **Enemy Tuning**: Set enemy level, resistances, armour, evasion for boss DPS testing

### PoB2 Parity (Lua Bridge)
- **Sets & Loadouts**: Item, skill and config sets plus loadouts (spec + matching sets), with create/copy/rename/delete/select
- **Minions**: List and choose the main skill's minions, minion skills, stat sets and item sets; equip/remove items in a minion's set
- **Power Report**: Run PoB2's own node power report for any stat from `data.powerStatList`, with power and power per path point
- **Breakdown**: Read the same base/increased/more/conversion/reservation tables PoB2 shows in the Calcs tab
- **Compare Session**: Import a second build (XML or code), diff stats and config, copy an item or tree spec into the primary build
- **Tree Versions**: List supported tree versions and convert the loaded tree (Convert / Copy + Convert), including all specs
- **Share & Character Import**: Generate a PoB2 share code or import a character JSON through PoB2's ImportTab
- **Calcs & Item DB**: Labeled Calcs rows, local unique/rare item DB search, rune listing/socketing, party buff blocks
- **Audit**: Point budget, item implicits, gems vs sockets, and mana/life sustain in one call

### Skill Gem Analysis
- **Archetype Detection**: Classify builds (Elemental Bow Attack, Summoner, Critical Spell, etc.)
- **Support Gem Recommendations**: Ranked suggestions with DPS estimates and cost context
- **Quality Validation**: Identify missing quality, awakened upgrade paths, corruption targets
- **Optimal Links**: Auto-generate best support gem combinations for 4/5/6-link setups
- **Budget Tiers**: League-start, mid-league, and endgame recommendations

### Build Export & Persistence
- **Export**: Copy builds to XML files with optional notes
- **Save Tree**: Write optimized passive tree back to an existing build file
- **Snapshots**: Versioned build history with tags, cached stat metadata, and a restore tool; restoring the active source also reloads the engine

### Affix Data (No Lua Bridge Required)
- **Affix Classification**: Match explicit mod lines to prefixes, suffixes, and hybrid affixes
- **Bench Crafts**: Find crafts allowed for an item class and item level
- **Affix Tiers**: Look up roll ranges, required item levels, and base tags from PoB data

These tools need the corresponding data files from a PoB installation or checkout.

### Currency & Market Data (poe.ninja)
- **Exchange Rates**: Real-time currency prices in Chaos Orb equivalent
- **Arbitrage Detection**: Find profitable currency trading loops
- **Trade Profit Calculator**: Evaluate custom trading chains

### Trade API (Optional, `POE_TRADE_ENABLED=true`)
- **Item Search**: Search trade with stat filters, price range, link count
- **Weighted BIS Search**: Build-specific best-in-slot listings using PoB's native TradeQueryGenerator stat weights (requires `POE_SESSION_ID`)
- **Price Checking**: Min/max/median/average from recent listings
- **Resistance Gear**: Find affordable gear to cap resistances
- **Cluster Jewels**: Search trade listings by size, passives, and notables
- **Shopping List**: Generate a prioritized shopping list from build analysis

---

## Quick start

### Requirements

- **Node.js 20+**
- **[Path of Building 2 (PoB2)](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2) 0.26.0** (release install or checkout) — required for the live Lua bridge
- **LuaJIT** 2.1 compatible executable (`POB_CMD`) — required for the Lua bridge
- Optional: **PoE trade session** (`POE_SESSION_ID`) for authenticated trade tools; the server works without it

### Install

```bash
git clone https://github.com/GafGafGaf5612/pob-mcp-poe2.git
cd pob-mcp-poe2
npm install
npm run build
```

On Windows, set `POB_CMD` to a command-line `luajit.exe` (LuaJIT 2.1 build from July 2026 or later); PoB2's `lua51.dll` alone is not a CLI interpreter.

## Connect your AI client

### Claude Desktop

Config file:
- **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows:** `%APPDATA%\Claude\claude_desktop_config.json`

Minimal XML/data-only config (no Lua bridge, no PoB2 engine needed):

```json
{
  "mcpServers": {
    "pob": {
      "command": "node",
      "args": ["/absolute/path/to/pob-mcp-poe2/build/index.js"],
      "env": {
        "POB_DIRECTORY": "/path/to/your/Path of Building/Builds"
      }
    }
  }
}
```

Full config with the live PoB2 engine:

```json
{
  "mcpServers": {
    "pob": {
      "command": "node",
      "args": ["/absolute/path/to/pob-mcp-poe2/build/index.js"],
      "env": {
        "POB_LUA_ENABLED": "true",
        "POB_GAME": "poe2",
        "POB2_ROOT": "/path/to/Path of Building Community (PoE2)",
        "POB_CMD": "/absolute/path/to/luajit",
        "POB_DIRECTORY": "/absolute/path/to/pob-mcp-poe2/builds",
        "POE_TRADE_ENABLED": "true",
        "POE_SESSION_ID": "optional-for-authenticated-trade-tools",
        "POB_TIMEOUT_MS": "180000"
      }
    }
  }
}
```

Notes:

- `POB2_ROOT` is the PoB2 root (the folder with `Launch.lua` and `Modules/`) for a release install, or the `src/` folder of a PoB2 checkout (with a sibling `runtime/` directory). If omitted, the server checks the default PoB2 install location for your OS and then `POB_PATH`.
- `POB_GAME` defaults to `poe2` in this fork.
- `POB_CMD` is a command-line LuaJIT executable, not a DLL. Check syntax support against your PoB2 revision (see [Setting up the Lua bridge](#setting-up-the-lua-bridge)).
- Keep `POE_SESSION_ID` out of commits. The cross-platform launcher `run-pob-mcp.mjs` reads it from `.poe-session.env` next to the repo root (already in `.gitignore`).
- For **Claude Code**, **Cursor**, **Windsurf** or any other MCP client, use the same `command` / `args` / `env` block in that client's MCP configuration. Point `args` at the absolute path of `build/index.js`. A copy-paste template is in [`claude_desktop_config.example.json`](claude_desktop_config.example.json).

## Configuration

### Environment Variables

| Variable | Default | Description |
|---|---|---|
| `POB_DIRECTORY` | detected Builds dir | Path to your Path of Building builds directory (this repo uses `builds/`) |
| `POB_GAME` | `poe2` | Game profile: `poe2` (default) or `poe1` (legacy tests only) |
| `POB_LUA_ENABLED` | `false` | Set `"true"` to enable the Lua bridge (live PoB2 calculations) |
| `POB2_ROOT` | detected PoB2 install | PoB2 root: release folder with `Launch.lua`/`Modules`, or checkout `src/` with a sibling `runtime/` |
| `POB2_ALLOW_VERSION_MISMATCH` | `false` | Set `"true"` to bypass the PoB2 `0.26.0` version check (not recommended) |
| `POB_PATH` | (none) | Legacy fallback path used when `POB2_ROOT` is unset |
| `POB_CMD` | `luajit` | Compatible LuaJIT executable; resolved through `PATH` unless an absolute path is supplied. Not detected from the app. A path ending in `.py` is a Python launcher script and is run with `POB_PYTHON` |
| `POB_PYTHON` | `python` (Windows), `python3` | Python used when `POB_CMD` ends in `.py` |
| `POB_TIMEOUT_MS` | `30000` | Lua request timeout (ms) |
| `POB_DEBUG` | `false` | Set `"true"` for verbose Lua bridge logging |
| `POB_ARGS` | (none) | Arguments passed to the Lua process (overrides the default adapter arguments). Space-separated, or a JSON array of strings (`["C:\\My Files\\a.lua"]`) when a path contains spaces |
| `POB_LUA_PREWARM` | `false` | Set `"true"` (with `POB_LUA_ENABLED=true`) to start the Lua bridge, a few seconds of PoB boot, when the server starts instead of on the first Lua tool call. A failed prewarm is only logged; the next Lua call retries |
| `POE_TRADE_ENABLED` | `false` | Enable Trade API tools |
| `POE_SESSION_ID` | (none) | Your POESESSID cookie value; required for the `find_weighted_trade_items` tool |
| `POE_CACHE_TTL` | `300` | Trade API response cache TTL in seconds |
| `POE_RATE_LIMIT_PER_SECOND` | `4` | Trade API requests per second |

### Saving and restoring builds

`lua_save_build` writes atomically. Saving back to the file loaded into the bridge
is allowed. To replace a different existing file, pass `overwrite: true` explicitly;
otherwise choose a new name. Saved-file stats are invalidated immediately, and names
with or without `.xml` share the same cache entry.

`save_tree` preserves unrelated XML elements and writes mastery selections in PoB's
native format. Snapshot restore reloads the engine when that exact source file is
active. If the reload fails, the response states that the file was restored but
live stats are not yet synchronized. Another active build is left untouched.

Affix tools support both current `Data/ModExplicit.lua` and legacy `Data/ModItem.lua`
installations. Unmatched or ambiguous explicit lines leave remaining slots unknown.

### Setting up the Lua bridge

#### 1. Locate PoB2

A **release install** is detected automatically at the default PoB2 location:

- **Windows:** `%APPDATA%\Path of Building Community (PoE2)`
- **macOS:** `~/Library/Application Support/Path of Building Community (PoE2)`
- **Linux:** `~/.local/share/Path of Building Community (PoE2)`

For a **checkout**, clone PoB2 and set `POB2_ROOT` to its `src/` directory (the checkout must have a sibling `runtime/` directory with Lua modules):

```bash
git clone https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git
export POB2_ROOT="/absolute/path/to/PathOfBuilding-PoE2/src"
```

Set `POB_DIRECTORY` separately to your builds folder. The server requires PoB2 **0.26.0** (`REQUIRED_POB2_VERSION` in `src/utils/pob2Environment.ts`); a different version fails with an explicit error unless `POB2_ALLOW_VERSION_MISMATCH=true` is set.

#### 2. Choose a compatible LuaJIT interpreter

The server launches a command-line LuaJIT executable. It does not discover an
interpreter inside the PoB2 app or bundle one with this repository.

For PoB revisions that use standard Lua syntax, system packages are sufficient:

```bash
# macOS
brew install luajit

# Ubuntu/Debian
sudo apt-get install luajit
```

Newer PoB2 / PoB sources can use compound assignment such as `count += 1`. LuaJIT v2.1 builds from July 2026 on parse it (commit `a2ce8114`), and so does the current Homebrew `luajit`. With an older system package, supply a newer or patched interpreter and set `POB_CMD` to its path. This repository does not provide an installer for it.
On Windows, a CLI executable is still required; PoB's `lua51.dll` alone is not a command-line interpreter.

Check the chosen interpreter against your engine before configuring the server:

```bash
export POB_CMD="/absolute/path/to/pob-compatible/luajit"
"$POB_CMD" -v
"$POB_CMD" -bl "$POB2_ROOT/Modules/Main.lua" > /dev/null
```

The second command only compiles the file. An error such as `'=' expected near '+'`
means the interpreter cannot parse that PoB revision. Passing this check establishes
syntax support; the tests below exercise initialization and calculations.
For a release install, use the install root as `POB2_ROOT` in this check.

#### 3. Lua modules and the headless wrapper

Release installs ship the Lua modules under `<root>/lua/` and native libraries next to `Launch.lua`; the bridge loads them from `POB2_ROOT`. For a checkout, native modules must be built for your LuaJIT and platform (PoB's bundled Windows DLLs cannot serve as macOS or Linux modules); the bridge searches the checkout's `runtime/` and `~/.luarocks/lib/lua/5.1`. For example:

```bash
luarocks --lua-version=5.1 --lua-dir=/path/to/your/luajit-prefix --local install luautf8
```

PoB2 release installs omit `HeadlessWrapper.lua`, so this repository ships its own wrapper (`lua/headless_pob2.lua`, forked from PoB2's MIT-licensed `HeadlessWrapper.lua`) and drives `Launch.lua` over stdio without modifying PoB2 source. Use `lua_get_capabilities` for the loaded bridge's action list.

#### 4. Verify

After building the project, run the offline PoE2 suite:

```bash
npm run test:poe2
```

It type-checks the project, verifies generated PoE2 data and runs the offline PoE2 test scripts (no network, no trade session). It resolves PoB2 the same way the server does, so `POB2_ROOT` (or the default install location) must point at PoB2 0.26.0. For the opt-in live gate (trade2, bands, shopping, budget, PoB2 parity, tool parity), put your session cookie in `.poe-session.env` as `POE_SESSION_ID=...` and run:

```bash
npm run test:poe2:live
```

Then update your MCP client configuration (above) and restart the client.

---

## Available Tools

With `POB_LUA_ENABLED=true` and `POE_TRADE_ENABLED=true` (and `POE_SESSION_ID` set for authenticated trade tools),
the server advertises **141 tools**. It advertises **41** with Lua and Trade disabled,
and **129** with Lua enabled and Trade disabled (measured via `tools/list`). Tool discovery is not a guarantee
that the required engine, data files, credentials, or network service are usable.

### XML-Based Tools (Always Available)

| Tool | Description |
|---|---|
| `list_builds` | List all `.xml` build files |
| `analyze_build` | Full build summary: class, stats, skills, items, tree |
| `compare_builds` | Side-by-side build comparison |
| `get_build_stats` | Extract raw stats from build XML |
| `get_build_notes` | Get build notes from XML |
| `set_build_notes` | Set build notes in XML |
| `start_watching` | Monitor builds directory for changes |
| `stop_watching` | Stop file monitoring |
| `watch_status` | Show watching status and cache info |
| `get_recent_changes` | List recently modified builds |
| `refresh_tree_data` | Clear passive tree data cache |

### Tree Analysis Tools (Always Available)

| Tool | Description |
|---|---|
| `compare_trees` | Show node differences between two builds |
| `get_nearby_nodes` | Find notables/keystones reachable from current allocation |
| `find_path_to_node` | Shortest path to a target node ID |
| `connect_nodes` | Cheapest connected set of nodes linking several targets to your tree (Steiner tree); previews stat change when the Lua bridge is running |

### Affix Data (Always Advertised)

These tools read PoB data files without starting the Lua bridge. They require a
PoB installation or checkout containing the relevant mod tables.

| Tool | Description |
|---|---|
| `classify_item_affixes` | Match explicit lines to prefixes, suffixes, and hybrid affixes; report uncertainty for unmatched or ambiguous lines |
| `list_craftable_mods` | List bench crafts for an item class and level; does not check an equipped item's existing conflicts |
| `find_affix_tiers` | Look up affix ranges, minimum item levels, and base tags |

### Lua Bridge — Core (Require `POB_LUA_ENABLED=true`)

| Tool | Description |
|---|---|
| `lua_start` | Start a separate headless PoB process over stdio |
| `lua_stop` | Stop the engine and free resources |
| `lua_get_capabilities` | Report the bridge adapter and supported actions |
| `lua_get_build_snapshot` | Compact current-state view: core stats, tree count, equipped items, and main gems |
| `lua_new_build` | Create a blank build for a given class/ascendancy |
| `lua_load_build` | Load a build file into the engine |
| `lua_import_code` | Decode a PoB import/export code (e.g. from pobb.in or the desktop app's Generate button) and load it into the engine |
| `lua_import_pobb` | Fetch a build from a pobb.in or poedb.tw link (https, those hosts only) and load it via the same path as `lua_import_code` |
| `lua_save_build` | Save the current in-memory build to a `.xml` file |
| `lua_reload_build` | Reload the current build from disk |
| `lua_get_build_info` | Get current build metadata (class, level, etc.) |
| `set_character_level` | Set level and recalculate all stats |
| `lua_get_stats` | Get calculated stats (`category`: `offense`/`defense`/`all`) |
| `lua_get_timeless_jewels` | Timeless jewels as applied: seed, conqueror, lookup-table status, every conquered passive; warns when a jewel is doing nothing |
| `lua_get_ailments` | Non-damaging ailment magnitude, and whether the DPS calc is crediting it |
| `lua_stat_weights` | Measure what a typical roll of each common affix is worth to this build, as % DPS and % EHP, ranked |
| `lua_simulate` | Try an item swap, flask toggle, passive or mastery change and read the delta, without changing the build |
| `export_full_stats` | Every numeric stat PoB calculated (several hundred keys), optionally filtered by key substring |
| `parse_item` | Dry-run an item text through PoB's parser without equipping it; flags mod lines PoB cannot read |
| `batch_modify` | Apply several item/config/tree/flask/level edits atomically; rolls the build back if any one fails |
| `lua_get_tree` | View passive tree: class, ascendancy, all allocated node IDs |
| `lua_set_tree` | Replace passive tree allocation (preserves class if omitted) |
| `update_tree_delta` | Add/remove individual nodes without replacing entire tree |
| `search_tree_nodes` | Search passive tree by name or stat text |
| `list_specs` | List all tree specs in the current build |
| `select_spec` | Switch active tree spec |
| `create_spec` | Create a new tree spec, optionally copying an existing one |
| `rename_spec` | Rename a tree spec |
| `delete_spec` | Delete a tree spec |
| `list_item_sets` | List all item sets in the current build |
| `select_item_set` | Switch active item set |
| `plan_leveling` | Generate a leveling plan for a build |

**`lua_set_tree` class IDs**: 0=Scion, 1=Marauder, 2=Ranger, 3=Witch, 4=Duelist, 5=Templar, 6=Shadow

**Witch ascendancy IDs**: 1=Occultist, 2=Elementalist, 3=Necromancer

Use `lua_save_build` before reading live edits through saved-file tools such as
`analyze_build` or `get_build_stats`. `validate_build` without `build_name` can
check the current in-memory build directly.

### Lua Bridge — Item & Skill Management

| Tool | Description |
|---|---|
| `add_item` | Add item from PoE clipboard text to a slot |
| `add_multiple_items` | Add multiple items in one operation |
| `get_equipped_items` | List all equipped gear with name, base, and rarity |
| `toggle_flask` | Activate/deactivate flask 1–5; returns updated stats |
| `get_skill_setup` | Show all socket groups with gems, levels, and quality |
| `set_main_skill` | Set which group/gem is used for DPS calculations |
| `create_socket_group` | Create a new socket group (label, slot, enabled) |
| `add_gem` | Add a gem to a socket group (name, level, quality) |
| `set_gem_level` | Set gem level by group + gem index |
| `set_gem_quality` | Set gem quality (Default/Anomalous/Divergent/Phantasmal) |
| `remove_gem` | Remove a gem by group + gem index |
| `remove_skill` | Remove an entire socket group |
| `toggle_socket_group` | Enable/disable an entire socket group |
| `toggle_gem` | Enable/disable a single gem within a group |
| `setup_skill_with_gems` | Create a socket group with active gem + supports in one call |
| `find_item_upgrades` | Generate a shopping spec from the loaded build's gaps; no Trade API required |

**Common equipment slot names**: `Weapon 1`, `Weapon 2`, `Helmet`, `Body Armour`,
`Gloves`, `Boots`, `Amulet`, `Ring 1`, `Ring 2`, `Belt`, `Flask 1`–`Flask 5`.
PoB versions and builds may expose additional slots such as `Ring 3` and `Graft 1/2`.
`get_equipped_items` reports equipped slot names; it omits empty slots. Skill groups
use their own slot list in the tool schema.

### Build Optimization (Always Advertised)

| Tool | Description | Runtime requirements |
|---|---|---|
| `analyze_defenses` | 3-layer defensive audit: avoidance / mitigation / recovery | Lua bridge |
| `suggest_optimal_nodes` | Archetype-aware node suggestions by goal | Lua bridge |
| `optimize_tree` | Recommend nearby nodes to allocate for a goal; does not apply changes | Lua bridge |
| `analyze_items` | Slot-by-slot item analysis with upgrade priorities | Lua bridge, or saved XML fallback |
| `optimize_skill_links` | Audit supports: "more" multipliers, penetration, anti-synergies | Lua bridge, or saved XML fallback |
| `create_budget_build` | Generate a starter build plan from a named saved build and budget tier | Saved XML |

### Lua Bridge — Diagnostics and Advice

These tools are advertised when `POB_LUA_ENABLED=true`. They do not require the
Trade API. `analyze_cluster_jewels` reads saved XML; the other diagnostic tools use
the loaded engine build. `suggest_crafting` can use an explicit base without a
loaded build and fetches crafting/currency context from network services.

| Tool | Description |
|---|---|
| `get_build_issues` | Get prioritized list of build problems and suggestions |
| `get_passive_upgrades` | Rank unallocated notables by simulated DPS/EHP impact |
| `suggest_masteries` | Rank effects available on allocated mastery nodes by live stat impact |
| `check_boss_readiness` | Evaluate readiness for specific boss encounters |
| `suggest_watchers_eye` | Suggest Watcher's Eye mods for the build's auras |
| `find_best_anointment` | Rank anointable notables by live DPS/EHP impact (Amulet or anointable Belt) |
| `generate_weighted_trade_query` | Build PoB's stat-weighted trade query for a slot as JSON plus a trade-site link; no network call, no `POE_SESSION_ID` |
| `analyze_cluster_jewels` | Analyze a cluster jewel setup from a build file |
| `analyze_build_cluster_jewels` | Analyze cluster jewels equipped in the loaded build |
| `suggest_crafting` | Suggest crafting methods using a slot, base, desired mods, and available build context |

**`suggest_optimal_nodes` goals**: `damage`, `defense`, `life`, `es`, `resist`, `speed`

**Defensive layers**:
- **Avoidance** — evasion, spell suppression, dodge, block
- **Mitigation** — armour/PDR, endurance charges
- **Recovery** — life regen (≥1%/s), leech, ES recharge

A build with all 3 layers is considered exceptional.

### Configuration & Enemy Settings

| Tool | Description |
|---|---|
| `get_config` | View bandit, pantheon, and enemy settings |
| `set_config` | Toggle charges, buffs, conditions (e.g. `usePowerCharges`, `enemyIsBoss`) |
| `set_enemy_stats` | Set enemy level, resistances, armour, evasion for DPS scenarios |
| `save_config_preset` | Save current config as a named preset |
| `load_config_preset` | Load a saved config preset |
| `list_config_presets` | List all saved config presets |

### PoB2 Parity

| Tool | Description |
|---|---|
| `pob2_sets` | List/create/copy/rename/delete/select item, skill and config sets |
| `pob2_loadouts` | List/create/copy/rename/delete/select loadouts (spec + matching sets) |
| `pob2_minions` | Minion options and selection, minion skill/stat set/item set, equip/remove minion items |
| `pob2_power_report` | PoB2 node power report for any `powerStatList` stat |
| `pob2_breakdown` | PoB2 Calcs breakdown lines and tables for a stat |
| `pob2_compare` | In-memory comparison session: import, summary, config diff, copy item/spec |
| `list_tree_versions` | Supported tree versions, latest and current |
| `convert_tree_version` | Convert / Copy + Convert the loaded passive tree (one or all specs) |
| `export_share_code` | Generate the PoB2 share/import code for the loaded build |
| `import_character` | Import a character JSON through PoB2's ImportTab and load/save it |
| `pob2_calcs` | Labeled Calcs sidebar rows plus section names |
| `pob2_item_db` | Search PoB2's local unique/rare item DB |
| `pob2_runes` | List, socket or clear runes on an equipped item |
| `pob2_craft` | List bases, create an item from a base + mods, anoint an equipped item |
| `pob2_minion_library` | List/search/add/remove spectres and beasts in the build library |
| `pob2_party` | Read/set/clear/export/import Party-tab buff blocks |
| `pob2_undo` | Undo, redo or report the items/skills/calcs/config undo buffer |
| `pob2_audit` | Point budget, item implicits, sockets vs gems, cost sustain |
| `pob2_builds` | List/rename/copy/delete build files under POB_DIRECTORY |
| `pob2_trade_band` | PoB2 weighted trade query → 4–20 band, 4th lot and median |
| `pob2_price_item` | Price an item text as a band (base/name + build weights) |
| `pob2_craft_base` | Search rare bases with an open affix for a bench craft |
| `pob2_attribute_node` | List attribute nodes / re-pick Strength-Dexterity-Intelligence |
| `pob2_simulate` | Volley, reflect and Trauma-survival simulations |

### Build Validation

| Tool | Description |
|---|---|
| `validate_build` | Check resistances, life, defensive layers, mana, immunities, accuracy, damage scaling |

For a named saved build, returns critical issues, warnings, and recommendations
with an overall 0–10 health score. Uses matching Lua stats when available and falls
back to XML. Omitting `build_name` checks the currently loaded Lua build with a
smaller set of live-stat checks; that path does not produce the full XML validation
or its health score.

### Skill Gem Analysis

| Tool | Description |
|---|---|
| `analyze_skill_links` | Evaluate support gems and detect build archetype |
| `suggest_support_gems` | Ranked support gem recommendations with DPS estimates |
| `validate_gem_quality` | Find gems needing quality, awakened upgrades, or corruption |
| `compare_gem_setups` | Side-by-side structural comparison of gem configurations |
| `find_optimal_links` | Auto-generate best support combo for a 4/5/6-link and budget |
| `gem_upgrade_path` | Show upgrade path for a gem (awakened, quality variants) |

`gem_upgrade_path` requires a loaded Lua bridge build. The other tools read a
named saved build; their DPS estimates are heuristic rather than live simulations.

**Budget tiers**: `league_start`, `mid_league`, `endgame`

### Build Export & Persistence

| Tool | Description |
|---|---|
| `export_build` | Copy a build to a new XML file with optional notes |
| `save_tree` | Write passive tree back to an existing build file |
| `snapshot_build` | Create a versioned snapshot with description and tag |
| `list_snapshots` | List all snapshots for a build |
| `restore_snapshot` | Restore from a snapshot (auto-backs up current state) |
| `export_build_summary` | Export a human-readable build summary |

Snapshots are stored in `POB_DIRECTORY/.pob-mcp/snapshots/`.
Their stat metadata comes from cached `<PlayerStat>` entries in the saved XML.
Missing cached stats display as `N/A`. `export_build_summary` requires a loaded
Lua bridge build.

**Note**: `export_build` copies from the XML file, not from the Lua bridge. Use `lua_save_build` first if you want to export in-memory changes.

### Currency & Market Data (poe.ninja)

| Tool | Description |
|---|---|
| `get_currency_rates` | Live exchange rates for all currencies (Chaos Orb equivalent) |
| `find_arbitrage` | Detect profitable currency trading loops |
| `calculate_trading_profit` | Evaluate a specific trading chain |

Rates are fetched on demand and cached for 5 minutes. Pass the **exact** league
name returned by `get_leagues` when Trade is enabled, or use `Standard` explicitly.

### Trade API Tools (Require `POE_TRADE_ENABLED=true`)

| Tool | Description |
|---|---|
| `search_trade_items` | Search trade with stat filters, price range, link count |
| `find_weighted_trade_items` | Build-specific BIS search via PoB's TradeQueryGenerator stat weights (requires `POE_SESSION_ID` and the Lua bridge) |
| `get_item_price` | Price statistics (min/max/median/average) for an item |
| `get_leagues` | List available leagues |
| `search_stats` | Look up Trade API stat IDs |
| `find_resistance_gear` | Find affordable gear to cap specific resistances |
| `compare_trade_items` | Compare multiple trade listings side by side |
| `search_cluster_jewels` | Search for cluster jewels by notable |
| `generate_shopping_list` | Generate a prioritized shopping list from build analysis |

---

## Typical Workflows

### Analyze an existing build
```text
1. lua_start
2. lua_load_build (build_name: "MyBuild.xml")
3. validate_build (build_name: "MyBuild.xml")
4. lua_get_stats (category: "offense")
```

For a fast live issue scan instead of full validation, use `get_build_issues`.
Use `analyze_defenses` separately when you need the detailed defensive breakdown.

### Build from scratch
```text
1. lua_start
2. lua_new_build (class_name: "Witch", ascendancy: "Necromancer")
3. setup_skill_with_gems (label: "Skeletons", active_gem: "Summon Skeletons", support_gems: ["Minion Damage Support", "Melee Physical Damage Support"])
4. set_main_skill (group_index: the index returned by step 3)
5. lua_get_tree, then lua_set_tree with your complete connected node list and any mastery_effects
6. lua_get_stats (category: "offense")
7. lua_save_build (build_name: "MySummoner.xml")
```

### Optimize passive tree
```text
1. lua_load_build (build_name: "MyBuild.xml")
2. suggest_optimal_nodes (build_name: "MyBuild.xml", goal: "life", points_available: 5)
3. search_tree_nodes (query: "maximum life")
4. lua_get_tree   ← copy current node list
5. lua_set_tree   ← add new nodes to the list
6. lua_get_stats  ← verify improvement
7. lua_save_build (build_name: "MyBuild.xml") ← persist
```

Check reachability and point cost before applying a suggestion. Simulated stat
gains alone do not establish a legal allocation.

### Test DPS against a pinnacle boss
```text
1. lua_load_build (build_name: "MyBuild.xml")
2. set_enemy_stats (level: 84, fire_resist: 40, cold_resist: 40, lightning_resist: 40)
3. set_config (config_name: "enemyIsBoss", value: "Pinnacle")
4. lua_get_stats (category: "offense")
```

`enemyIsBoss` is a dropdown value, not a boolean. The bridge also maps the legacy
name `"Shaper"` to `"Pinnacle"`. Check whether configuration writes were accepted
before interpreting the stats.

### Find the best anointment and shop for upgrades
```
1. lua_load_build (build_name: "MyBuild.xml")
2. find_best_anointment (slot: "Amulet", focus: "both")
3. find_weighted_trade_items (league: "Standard", slot: "Amulet")   ← requires POE_TRADE_ENABLED + POE_SESSION_ID
```

---

## PoE2 data and accuracy

The fork ships the data it calculates with, so results can be reproduced offline:

- **PoB2 data:** `tree05.json`, `tree10.json`, `gems_poe2.json`, `bases_poe2.json`, `uniques_poe2.json`, `mods_poe2.json`, `monster_dmg_poe2.json`, `rates_poe2.json` under `tools/data/` (see `tools/data/README-poe2.md`).
- **Client tables:** 13 decoded `.datc64` tables for PoE2 **1.0.0c** in `tools/data/poe2-client/` (`baseitemtypes`, `mods`, `stats`, `worldareas`, `monstertypes`, `monstervarieties`, `skillgems`, `supportgems`, `tags`, `defaultmonsterstats`, `monsterresistances`, `monstermapdifficulty`, `monstermapbossdifficulty`). Verify the snapshot with `node tools/poe2/pinnacle.mjs check` and `node tools/poe2/gem_source_check.mjs`.
- **PoB2 version:** the Lua bridge requires PoB2 **0.26.0** (`src/utils/pob2Environment.ts`). Other versions fail loudly unless `POB2_ALLOW_VERSION_MISMATCH=true`.
- **Tool parity:** `node tools/poe2/tool-parity.mjs` runs every advertised tool against the reference PoE2 build. Current result: **113 ok / 8 notSupported / 20 skipped / 0 errors**.
- **Offline tests:** `npm run test:poe2` (type-check, generated-data checks, PoE2 test scripts). **Live gate:** `npm run test:poe2:live` (trade2, bands, shopping, budget, PoB2 parity, tool parity).
- **Limits:** the 8 `notSupported` tools are PoE1-only mechanics without a PoE2 equivalent. Trade tools require `POE_TRADE_ENABLED=true`; authenticated weighted searches also require `POE_SESSION_ID`. PoB2's own calculation model remains the source of truth for live stats.

Reports and plans for the port live in `docs/superpowers/reports/` and `docs/superpowers/plans/`.

## FAQ

### What is an MCP server for Path of Exile 2?

An MCP (Model Context Protocol) server exposes tools and data to AI assistants. `pob-mcp-poe2` exposes **Path of Building 2** — build files, the passive tree, items, skills, runes, trade pricing and PoB2's calculation engine — so an AI assistant can analyze and edit PoE2 builds with real numbers.

### How is this different from the upstream pob-mcp?

The upstream [ianderse/pob-mcp](https://github.com/ianderse/pob-mcp) targets Path of Exile 1. This fork targets **Path of Exile 2**: PoE2 1.0.0c client data, PoB2 0.26.0 tree/skill/item data, PoE2 trade2 pricing, runes, PoB2 sets/loadouts/minions/power report/breakdown, and PoE2-specific tests. The MCP server architecture and many tool names are inherited from upstream.

### Do I need the Path of Exile 2 trade API?

No. Build analysis, live calculations, passive tree editing, items, runes and audits work without trade access. Trade tools are optional and enabled with `POE_TRADE_ENABLED=true`; authenticated weighted searches also need `POE_SESSION_ID`.

### Does it work with Claude Desktop, Claude Code and Cursor?

Yes. Any MCP-compatible client that can launch a stdio server works. Use the `command` / `args` / `env` block from [Connect your AI client](#connect-your-ai-client) in Claude Desktop, Claude Code, Cursor, Windsurf or another MCP client.

### Do I need Path of Building 2 installed?

The XML/data-only tools (41 tools) work with build files alone. Live calculations, tree edits, item simulations and PoB2 parity tools require a PoB2 **0.26.0** install or checkout plus a LuaJIT executable (`POB_CMD`) via the Lua bridge.

### Is it free?

Yes. The project is open source under **GPL-3.0**.

### Why do I get a PoB2 version mismatch error?

The bridge is pinned to PoB2 **0.26.0**. Update PoB2, or set `POB2_ROOT` to the matching install/checkout. `POB2_ALLOW_VERSION_MISMATCH=true` bypasses the check for testing but is not supported.

---

## Troubleshooting

### XML Features

**No builds found**
- Verify `POB_DIRECTORY` is correct and contains `.xml` files
- Check file permissions

**Parse errors**
- Open the build in PoB GUI to verify it isn't corrupted
- Ensure PoB is up to date

### Lua Bridge

**`luajit command not found`**
Set `POB_CMD` to the absolute path of a compatible command-line LuaJIT executable.
Check the [interpreter requirements](#2-choose-a-compatible-luajit-interpreter)
before using a system package; some PoB revisions require patched syntax support.

**`'=' expected near '+'` (or another compound-assignment operator)**
The interpreter cannot parse the chosen PoB source. Increasing the timeout or
installing a Lua module will not add syntax support. Upgrade LuaJIT or use a
compatible interpreter, and verify it with the compile-only command in the setup
section.

**`Expected PoB2 0.26.0 at ..., found ...`**
The configured PoB2 install is missing or has a different version. Update PoB2 to **0.26.0**, or set `POB2_ROOT` to the correct release install / checkout `src/`. `POB2_ALLOW_VERSION_MISMATCH=true` bypasses the check for testing only.

**`Not a Path of Building PoE2 install (Launch.lua/Modules missing)`**
`POB2_ROOT` must point to a PoB2 release folder containing `Launch.lua` and `Modules/`, or to the `src/` directory of a checkout.

**`unexpected symbol near '#'` (launcher header)**
PoB's launcher files start with a `#@` line. LuaJIT builds from 20 Oct 2026 on read a
leading `#` as a line number directive and skip only `#!`. The adapter removes the
header before it loads these files, so this error means an adapter older than that fix.
Update this server.

**`Failed to find valid ready banner`**
`POB2_ROOT` must point to the directory containing `Launch.lua` and `Modules/`:
```bash
ls "$POB2_ROOT/Launch.lua"   # must exist
ls "$POB2_ROOT/Modules/"     # must exist
```

**`Timed out waiting for response`**
- If startup is slow, increase `POB_TIMEOUT_MS` above its default (try `60000` or `180000`).
- Check the server's stderr for missing-module or syntax errors.
- Run `npm run test:poe2` to exercise the repo-owned adapter against the resolved engine.
  Run commands from this project's directory with `POB2_ROOT` configured.

**Stats don't match PoB GUI**
- Check bandit/pantheon/enemy settings with `get_config`
- Ensure the correct tree spec is active in the XML
- Make sure your PoB2 install is 0.26.0 and the build uses the matching tree version

**Bridge becomes unresponsive**
```
lua_stop → wait a moment → lua_start
```
If still unresponsive, restart your MCP client.

**Nodes dropped after `lua_set_tree`**
Nodes must form a valid connected path from the class starting node. Disconnected nodes are silently dropped by PoB. Ensure all intermediate nodes are included.

---

## Development and tests

```bash
npm run build   # compile TypeScript
npm run dev     # watch mode
npm run test:poe2        # offline PoE2 suite (requires PoB2 0.26.0 in POB2_ROOT or default install)
npm run test:poe2:live   # opt-in live gate (network + trade session)
```

### Drawing a build's passive tree

```bash
npm run dossier:tree -- --build "/path/to/Build.xml" --out ./dossier [--spec N] [--planned id,id] [--icons]
```

Writes `tree.svg`, and `ascendancy.svg` when the spec has an ascendancy, for the
offline build reports the `building-character-dossiers` agent skill describes.
The tree version, class, ascendancy, and allocation come from the selected spec;
node positions come from the same PoB the server uses.

## Path of Building XML Structure

PoB builds are XML files with:
- `<Build>`: Character info and stats
- `<Tree>`: Passive skill tree node allocations
- `<Skills>`: Socket groups and gem links
- `<Items>`: Equipped items
- `<Notes>`: Build notes

## Contributing

Issues and pull requests are welcome! When reporting a problem, include your PoE2 client version, PoB2 version, the tool call and the full error text.

## Credits and upstream

This project is a **Path of Exile 2 fork** of [ianderse/pob-mcp](https://github.com/ianderse/pob-mcp). Thanks to Ian and all upstream contributors listed below for the original MCP server architecture and PoB bridge.

- Upstream project: <https://github.com/ianderse/pob-mcp>
- Path of Building 2 (PoB2): <https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2>
- Model Context Protocol: <https://modelcontextprotocol.io>
- PoE2 client data snapshot: client **1.0.0c**, see `tools/data/poe2-client/`

## Contributors

<!-- readme: collaborators,contributors -start -->
<table>
  <tbody>
    <tr>
      <td align="center"><a href="https://github.com/ianderse"><img src="https://avatars.githubusercontent.com/u/5242189?v=4" width="100" alt="ianderse"/><br /><sub><b>Ian</b></sub></a></td>
      <td align="center"><a href="https://github.com/rchasman"><img src="https://avatars.githubusercontent.com/u/1267219?v=4" width="100" alt="rchasman"/><br /><sub><b>Roey D. Chasman</b></sub></a></td>
      <td align="center"><a href="https://github.com/notquitedrdeath"><img src="https://avatars.githubusercontent.com/u/890462?v=4" width="100" alt="notquitedrdeath"/><br /><sub><b>Tim Death</b></sub></a></td>
      <td align="center"><a href="https://github.com/J-Gierend"><img src="https://avatars.githubusercontent.com/u/39157646?v=4" width="100" alt="J-Gierend"/><br /><sub><b>J-Gierend</b></sub></a></td>
      <td align="center"><a href="https://github.com/gonzodamus"><img src="https://avatars.githubusercontent.com/u/219195895?v=4" width="100" alt="gonzodamus"/><br /><sub><b>gonzodamus</b></sub></a></td>
      <td align="center"><a href="https://github.com/Kloggzer"><img src="https://avatars.githubusercontent.com/u/19823711?v=4" width="100" alt="Kloggzer"/><br /><sub><b>Marius K</b></sub></a></td>
    </tr>
    <tr>
      <td align="center"><a href="https://github.com/mcagnion"><img src="https://avatars.githubusercontent.com/u/22574458?v=4" width="100" alt="mcagnion"/><br /><sub><b>Mickael Cagnion</b></sub></a></td>
      <td align="center"><a href="https://github.com/exception0x876"><img src="https://avatars.githubusercontent.com/u/676813?v=4" width="100" alt="exception0x876"/><br /><sub><b>exception0x876</b></sub></a></td>
    </tr>
  </tbody>
</table>
<!-- readme: collaborators,contributors -end -->

## License

GPL-3.0

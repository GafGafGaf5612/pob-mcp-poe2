/**
 * Tool Schemas
 *
 * Defines all MCP tool schemas for the PoB server.
 * These schemas describe the available tools, their parameters, and documentation.
 */

import { POE2_STAT_KEYS } from "../services/statMapper.js";

/**
 * One MCP tool advertisement. `inputSchema.properties` values are JSON Schema
 * objects (arbitrary nesting — some properties carry `properties`,
 * `additionalProperties`, or no `type` at all); the values reach the MCP SDK
 * unchanged, so this is the wire contract, not a local invention.
 */
export interface ToolSchema {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties?: Record<string, Record<string, unknown>> & { type?: string };
    required?: string[];
  };
  /**
   * Server-side policy flag: large text responses from this tool are
   * truncated to keep token use bounded. Declared per tool next to its
   * definition (the previous hand-maintained name list in index.ts rotted -
   * five unbounded-output tools had silently fallen outside it). Never sent
   * over the wire; stripped in ListTools.
   */
  truncatable?: boolean;
}

/**
 * Get all tool schemas for registration with the MCP server
 */
export function getToolSchemas(): ToolSchema[] {
  return [
    {
      name: "analyze_build",
      truncatable: true,
      description: "Analyze a Path of Building build file and extract detailed information including stats, skills, gear, passive skill tree analysis with keystones, notables, jewel sockets, build archetype detection, and optimization suggestions",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Name of the build file (e.g., 'MyBuild.xml')",
          },
        },
        required: ["build_name"],
      },
    },
    {
      name: "compare_builds",
      description: "Compare two Path of Building builds side by side",
      inputSchema: {
        type: "object",
        properties: {
          build1: {
            type: "string",
            description: "First build file name",
          },
          build2: {
            type: "string",
            description: "Second build file name",
          },
        },
        required: ["build1", "build2"],
      },
    },
    {
      name: "list_builds",
      description: "List all available Path of Building builds",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "get_build_stats",
      description: "Extract specific stats from a build (Life, DPS, resistances, etc.)",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Name of the build file",
          },
        },
        required: ["build_name"],
      },
    },
    {
      name: "start_watching",
      description: "Start monitoring the builds directory for changes. Builds will be auto-reloaded when saved in PoB.",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "stop_watching",
      description: "Stop monitoring the builds directory for changes.",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "get_recent_changes",
      description: "Get a list of recently changed build files.",
      inputSchema: {
        type: "object",
        properties: {
          limit: {
            type: "number",
            description: "Maximum number of recent changes to return (default: 10)",
          },
        },
      },
    },
    {
      name: "watch_status",
      description: "Check if file watching is currently enabled.",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "refresh_tree_data",
      description: "Force refresh the passive skill tree data cache. Use this if tree data seems outdated.",
      inputSchema: {
        type: "object",
        properties: {
          version: {
            type: "string",
            description: "Specific tree version to refresh (optional, defaults to all versions)",
          },
        },
      },
    },
    {
      name: "compare_trees",
      description: "Compare passive skill trees between two builds, showing differences in allocated nodes",
      inputSchema: {
        type: "object",
        properties: {
          build1: {
            type: "string",
            description: "First build file name",
          },
          build2: {
            type: "string",
            description: "Second build file name",
          },
        },
        required: ["build1", "build2"],
      },
    },
    {
      name: "get_nearby_nodes",
      description: "Find notable and keystone passives near your current tree allocation. Uses loaded Lua bridge build when no build_name is provided.",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Build file to analyze (optional if a build is loaded via lua_load_build)",
          },
          max_distance: {
            type: "number",
            description: "Maximum path distance to search (default: 5)",
          },
          filter: {
            type: "string",
            description: "Optional text filter for node names/stats",
          },
        },
      },
    },
    {
      name: "find_path_to_node",
      description: "Find the shortest path from your current tree to a specific passive node. Uses loaded Lua bridge build when no build_name is provided. Supply from_node_id to route between any two arbitrary nodes regardless of the current build (e.g. measuring distance between keystones). Each node in the result includes its name, type and stat lines.",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Build to analyze (optional if a build is loaded via lua_load_build)",
          },
          target_node_id: {
            type: "string",
            description: "ID of the target passive node",
          },
          from_node_id: {
            type: "string",
            description: "Route from this specific node instead of the build's allocated frontier. Enables any-node-to-any-node routing independent of the current build.",
          },
        },
        required: ["target_node_id"],
      },
    },
    {
      name: "connect_nodes",
      description: "Find the cheapest connected set of passive nodes that links several target nodes (keystones, notables, jewel sockets) to your current tree, sharing travel nodes between targets instead of pathing to each separately. Minimum-point Steiner tree: proven optimal for up to 8 targets, near-optimal above that. Reports points spent, points saved versus separate paths, allocation order, and the stat change via PoB when the Lua bridge is running. Does not modify the build. For a single target use find_path_to_node.",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Build to analyze (optional if a build is loaded via lua_load_build)",
          },
          target_node_ids: {
            type: "array",
            items: { type: "string" },
            description: "IDs of the passive nodes to connect (max 40)",
          },
          validate: {
            type: "boolean",
            description: "Preview the stat change with PoB calcWith when the Lua bridge is running (default: true)",
          },
        },
        required: ["target_node_ids"],
      },
    },
    {
      name: "get_build_notes",
      description: "Read the notes/documentation from a PoB build file",
      inputSchema: {
        type: "object",
        properties: {
          build_name: { type: "string", description: "Name of the build file (e.g., 'MyBuild.xml')" },
        },
        required: ["build_name"],
      },
    },
    {
      name: "set_build_notes",
      description: "Write notes/documentation into a PoB build file (overwrites existing notes)",
      inputSchema: {
        type: "object",
        properties: {
          build_name: { type: "string", description: "Name of the build file" },
          notes: { type: "string", description: "Notes content to write (plain text or markdown)" },
        },
        required: ["build_name", "notes"],
      },
    },
    {
      name: "classify_item_affixes",
      description: "Resolve an item's explicit mod lines back to the affixes that produced them, using Path of Building's ModExplicit (legacy ModItem) and ModMaster tables. Reports matched prefix and suffix counts, remaining slots when the classification is complete and unambiguous, affix ranges and minimum item levels, and which lines belong to one hybrid affix. USE THIS BEFORE recommending any craft or reroll: one affix can print several lines, and counting those lines separately inverts the answer (a hybrid energy shield prefix also prints stun recovery, which reads like a suffix). LIMITS: explicit mods only. Unmatched lines may be unrecognized explicit affixes that still occupy slots. Remaining slots are reported as unknown when any lines are unmatched or ambiguous. An item whose lines admit more than one reading is flagged as ambiguous rather than guessed. Slot counts assume a rare, which holds three prefixes and three suffixes; a magic item holds one of each.",
      inputSchema: {
        type: "object",
        properties: {
          mod_lines: {
            type: "array",
            items: { type: "string" },
            description: "The item's mod lines, one per entry, exactly as printed (e.g. '+42 to maximum Life'). PoB tags such as {crafted} are stripped automatically.",
          },
        },
        required: ["mod_lines"],
      },
    },
    {
      name: "list_craftable_mods",
      description: "List the crafting bench mods an item class can take at a given item level, from Path of Building's ModMaster table. Use it to answer 'what can I put in the open suffix', and to say what a higher item level would unlock. A craft occupies a slot of its own type, so check the type of the affix being replaced, not only the one being added. LIMITS: bench crafts only, no essences, fossils or veiled mods, and no metacrafting. It does not know what the item already has, so pair it with classify_item_affixes.",
      inputSchema: {
        type: "object",
        properties: {
          item_class: {
            type: "string",
            description: "Item class as PoB names it: 'Body Armour', 'Helmet', 'Gloves', 'Boots', 'Shield', 'Ring', 'Amulet', 'Belt', 'Quiver', 'Wand', 'Bow', 'Staff', 'Sceptre', 'Dagger', 'Claw', 'One Handed Sword', and so on. A wrong value returns the full list of known classes.",
          },
          item_level: {
            type: "number",
            description: "The item's item level. Crafts requiring a higher level are reported separately rather than hidden.",
          },
          affix_type: {
            type: "string",
            enum: ["Prefix", "Suffix"],
            description: "Restrict to the slot type you actually have open.",
          },
          search: {
            type: "string",
            description: "Optional wording, affix name, group or mod tag filter (e.g. 'Cold Resistance', 'life').",
          },
        },
        required: ["item_class", "item_level"],
      },
    },
    {
      name: "find_affix_tiers",
      description: "Look up every tier of a rollable affix in Path of Building's ModExplicit table (ModItem on older installs): prefix or suffix, minimum item level, the value range per entry, and the base tags it can roll on. Displays affix names and item levels without inventing T1/T2 labels from filtered result order. Use it to price an affix before pricing an item, since a top-tier rare suffix often replaces a costly unique built around the same stat. LIMITS: slot filtering uses PoB's base tags, not slot names. Body armour bases carry str_armour / dex_armour / int_armour and their hybrids; influenced variants add a suffix like _elder or _shaper; a plain 'armour' tag exists too and does not cover the attribute-specific ones. Pass several tags when unsure. Mods whose spawn weights are all zero are excluded unless include_unobtainable is set.",
      inputSchema: {
        type: "object",
        properties: {
          search: {
            type: "string",
            description: "Stat wording, affix name, group or mod tag (e.g. 'Chaos Resistance', 'of Bameth', 'ChaosResistance').",
          },
          affix_type: {
            type: "string",
            enum: ["Prefix", "Suffix"],
            description: "Restrict to prefixes or suffixes.",
          },
          slot_tags: {
            type: "array",
            items: { type: "string" },
            description: "PoB base tags the mod must be able to roll on, matched exactly, any one of them. Examples: 'ring', 'amulet', 'belt', 'int_armour', 'body_armour', 'bow'.",
          },
          max_item_level: {
            type: "number",
            description: "Drop tiers the item level cannot reach.",
          },
          include_unobtainable: {
            type: "boolean",
            description: "Include mods with no non-zero spawn weight. They exist in the data but nothing can roll them. Default false.",
            default: false,
          },
          max_results: {
            type: "number",
            description: "Maximum affix groups to return (default 10).",
            default: 10,
          },
        },
        required: ["search"],
      },
    },
  ];
}

/**
 * Get Lua-specific tool schemas (only included if Lua is enabled)
 */
export function getLuaToolSchemas(): ToolSchema[] {
  return [
    {
      name: "lua_get_capabilities",
      description: "Report the active PoB bridge mode, adapter version, and supported actions.",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "lua_get_build_snapshot",
      description: "Get a compact, current-state summary after loading or editing a build: metadata, core live stats, passive-node count, equipped items, and main skill gems. Use detailed tools only when you need the underlying data.",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "lua_start",
      description: "Start the PoB headless API process. This will spawn the LuaJIT process that can load builds and compute stats using the actual PoB calculation engine.",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "lua_stop",
      description: "Stop the PoB headless API process and clean up resources.",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "lua_new_build",
      description: "Create a new blank build with specified class and ascendancy. Auto-starts the Lua bridge if needed (no need to call lua_start first). PoE2 classes: Ranger, Huntress, Warrior, Mercenary, Druid, Witch, Sorceress, Monk. PoE2 ascendancies: Ranger: Deadeye, Pathfinder | Huntress: Amazon, Spirit Walker, Ritualist | Warrior: Titan, Warbringer, Smith of Kitava | Mercenary: Tactician, Witchhunter, Gemling Legionnaire | Druid: Oracle, Shaman | Witch: Infernalist, Blood Mage, Lich, Abyssal Lich | Sorceress: Stormweaver, Chronomancer, Disciple of Varashta | Monk: Martial Artist, Invoker, Acolyte of Chayula. Unknown names are rejected.",
      inputSchema: {
        type: "object",
        properties: {
          class_name: { type: "string", description: "PoE2 class name (e.g., 'Witch', 'Ranger')" },
          ascendancy: { type: "string", description: "PoE2 ascendancy name (optional, e.g., 'Infernalist')" },
        },
        required: ["class_name"],
      },
    },
    {
      name: "lua_save_build",
      description: "Save the currently loaded in-memory Lua bridge build atomically. Saving back to its source file is allowed; replacing another existing file requires overwrite=true. Required before using file-based tools (validate_build, analyze_build, etc.) on an in-memory build.",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Output filename (e.g., 'MyBuild.xml'). .xml extension added automatically if missing.",
          },
          overwrite: {
            type: "boolean",
            description: "Explicitly allow replacing a different existing build file (default: false).",
            default: false,
          },
        },
        required: ["build_name"],
      },
    },
    {
      name: "lua_load_build",
      description: "Load a build file into the PoB calculation engine. Required before using other lua_* tools. AUTO-RETURNS a brief summary (life, DPS, EHP, resistances, top issues) — do NOT immediately follow with lua_get_stats or get_build_issues just to get basic numbers. Call additional tools only when you need details beyond the summary.",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Name of the build file to load. Exactly one of build_name or build_xml must be provided.",
          },
          build_xml: {
            type: "string",
            description: "Raw PoB build XML to load directly instead of reading a file. Exactly one of build_name or build_xml must be provided.",
          },
          name: {
            type: "string",
            description: "Display name for the loaded build (optional; defaults to the build filename when build_name is used)",
          },
        },
      },
    },
    {
      name: "lua_import_code",
      description: "Import a PoB build/passive-tree export code (the string generated by PoB's 'Generate' button or a pobb.in-style share code — URL-safe base64 + zlib deflate) directly into the PoB calculation engine. AUTO-RETURNS a brief summary (life, DPS, EHP, resistances, top issues), same as lua_load_build. Follow up with lua_save_build to persist it to a file.",
      inputSchema: {
        type: "object",
        properties: {
          code: {
            type: "string",
            description: "The PoB import/export code to decode and load.",
          },
          name: {
            type: "string",
            description: "Display name for the imported build (optional; defaults to 'Imported Build').",
          },
        },
        required: ["code"],
      },
    },
    {
      name: "lua_import_pobb",
      description: "Fetch a build from a pobb.in or poedb.tw share link (https only; those two hosts only) and load it into the PoB engine via the same path as lua_import_code. Accepts https://pobb.in/<id>, https://pobb.in/u/<user>/<id>, https://poedb.tw/<locale>/PathOfBuilding?id=<id>, or a bare pobb.in ID. Downloads only the share code; nothing is uploaded. AUTO-RETURNS a brief summary like lua_import_code.",
      inputSchema: {
        type: "object",
        properties: {
          url_or_id: {
            type: "string",
            description: "pobb.in or poedb.tw build URL, or a bare pobb.in build ID.",
          },
          name: {
            type: "string",
            description: "Display name for the imported build (optional).",
          },
        },
        required: ["url_or_id"],
      },
    },
    {
      name: "list_specs",
      description: "List all passive tree specs in the currently loaded build. Each spec can have a different tree allocation, class, and ascendancy.",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "select_spec",
      description: "Switch the active passive tree spec in the currently loaded build. Recalculates all stats with the selected spec.",
      inputSchema: {
        type: "object",
        properties: {
          index: { type: "number", description: "Spec index (1-based, use list_specs to see available specs)" },
        },
        required: ["index"],
      },
    },
    {
      name: "create_spec",
      description: "Create a new passive tree spec in the currently loaded build, optionally copying an existing spec. Requires Lua bridge with a loaded build.",
      inputSchema: {
        type: "object",
        properties: {
          title: { type: "string", description: "Title for the new spec (optional)" },
          copyFrom: { type: "number", description: "Spec index (1-based) to copy the tree allocation from (optional, use list_specs to see available specs)" },
          activate: { type: "boolean", description: "Make the new spec active immediately (default: false)" },
        },
      },
    },
    {
      name: "delete_spec",
      description: "Delete a passive tree spec from the currently loaded build. Requires Lua bridge with a loaded build.",
      inputSchema: {
        type: "object",
        properties: {
          index: { type: "number", description: "Spec index to delete (1-based, use list_specs to see available specs)" },
        },
        required: ["index"],
      },
    },
    {
      name: "rename_spec",
      description: "Rename a passive tree spec in the currently loaded build. Requires Lua bridge with a loaded build.",
      inputSchema: {
        type: "object",
        properties: {
          index: { type: "number", description: "Spec index to rename (1-based, use list_specs to see available specs)" },
          title: { type: "string", description: "New title for the spec" },
        },
        required: ["index", "title"],
      },
    },
    {
      name: "list_item_sets",
      description: "List all item sets in the currently loaded build. Each item set can have different gear equipped.",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "set_weapon_set",
      description:
        "Switch the active weapon set (1 or 2) of the active item set in the currently loaded build. Recalculates all stats.",
      inputSchema: {
        type: "object",
        properties: {
          use_second_weapon_set: {
            type: "boolean",
            description: "true selects weapon set 2, false selects weapon set 1",
          },
        },
        required: ["use_second_weapon_set"],
      },
    },
    {
      name: "set_skill_slot",
      description:
        "Assign a skill group to an item slot (Weapon 1, Weapon 1 Swap, Helmet, ...) in the currently loaded build. Use null to clear the assignment.",
      inputSchema: {
        type: "object",
        properties: {
          group_index: {
            type: "number",
            description: "1-based skill group index from get_skills",
          },
          slot: {
            type: ["string", "null"],
            description: "Item slot name, or null to clear",
          },
        },
        required: ["group_index", "slot"],
      },
    },
    {
      name: "evaluate_map",
      description:
        "Evaluate a PoE2 weapon-swap build on a typical T15 map: T_clear, T_map, boss DPS, EHP margin, gates, stress test and a balanced score. PoE2 only.",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Optional build path relative to the builds directory; omit to use the current build",
          },
          map_tier: { type: "number", description: "Map tier (default 15, level 79)" },
          map_mods: { type: "number", description: "Number of map mods (default 6)" },
          boss: {
            type: "string",
            description: 'Pinnacle encounter name, or "map" for the map boss',
          },
          boss_resistances: {
            type: "object",
            properties: {
              fire: { type: "number" },
              cold: { type: "number" },
              lightning: { type: "number" },
              chaos: { type: "number" },
            },
            required: ["fire", "cold", "lightning", "chaos"],
          },
          target_map_minutes: { type: "number", description: "Target map time, minutes (default 8)" },
          target_clear_minutes: { type: "number", description: "Override T_clear reference in minutes" },
          max_map_minutes: { type: "number", description: "Maximum allowed T_map, minutes (default 16)" },
          target_boss_seconds: { type: "number", description: "Pinnacle kill limit, seconds (default 30)" },
          target_map_boss_seconds: { type: "number", description: "Map boss kill limit, seconds (default 10)" },
          ehp_buffer: { type: "number", description: "EHP gate buffer (default 0.2)" },
          r_sat: { type: "number", description: "Saturation point for R_score (default 2.0)" },
          policy: {
            description: 'auto, or {clear_group, boss_group, move_group, utility_groups}',
            anyOf: [
              { type: "string", enum: ["auto"] },
              {
                type: "object",
                properties: {
                  clear_group: { type: "number" },
                  boss_group: { type: "number" },
                  move_group: { type: "number" },
                  utility_groups: { type: "array", items: { type: "number" } },
                },
              },
            ],
          },
        },
      },
    },
    {
      name: "select_item_set",
      description: "Switch the active item set in the currently loaded build. Recalculates all stats with the selected item set.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "Item set ID (use list_item_sets to see available item sets)" },
        },
        required: ["id"],
      },
    },
    {
      name: "set_character_level",
      description: "Set the character level for the currently loaded build. Recalculates all stats.",
      inputSchema: {
        type: "object",
        properties: {
          level: {
            type: "number",
            description: "Character level (1-100)",
          },
        },
        required: ["level"],
      },
    },
    {
      name: "lua_simulate",
      description: "Answer a 'what if' about the loaded build without changing it: swap an item into a slot, toggle a flask, allocate or unallocate passives, or pick mastery effects, and get the resulting stats with the delta against the current build. This is the tool to reach for before recommending any gear or tree change, because it costs nothing to undo — nothing is written, nothing is saved, and the build the player has open is untouched. It also reports when the simulated gear would leave an attribute requirement unmet, which PoB itself will happily quote full DPS for even though the game would disable the item. What it does NOT do: it does not equip, buy, price or persist anything (use add_item for a real change); it does not check socket colours, links, item level or affix legality, so it will price a physically impossible item as if it existed; and it simulates one change at a time against the current build, not a sequence.",
      inputSchema: {
        type: "object",
        properties: {
          itemText: { type: "string", description: "Full PoB item text to try in slotName. Requires slotName. The item is parsed and calculated, never equipped." },
          slotName: { type: "string", description: "Equipment slot the item replaces, exactly as PoB names it: 'Body Armour', 'Weapon 1', 'Ring 1', 'Amulet'. A base type such as 'Chest' or 'Ring' is rejected. Use get_equipped_items for the slot names of this build." },
          toggleFlask: { type: "number", description: "Flask slot 1-5 to FLIP: an active flask is simulated off, an inactive one on. The slot must hold a flask." },
          addNodes: { type: "array", items: { type: "number" }, description: "Passive node IDs to allocate for this calculation." },
          removeNodes: { type: "array", items: { type: "number" }, description: "Passive node IDs to unallocate for this calculation." },
          masteryEffects: { type: "object", description: "Mastery effect choices as { nodeId: effectId } (see suggest_masteries)." },
          useFullDPS: { type: "boolean", description: "Total the DPS of every enabled skill instead of the main one." },
        },
      },
    },
    {
      name: "export_full_stats",
      truncatable: true,
      description: "Dump every numeric stat PoB calculated for the loaded build's main skill (several hundred keys), plus per-skill DPS and minion stats. Use it when lua_get_stats does not carry the stat you need (for example a specific damage-type conversion, a hit-pool or cost figure, or a *MaximumHitTaken key), or to check the exact key name before passing it to another tool. Pass `filter` to keep only keys containing a substring; an unfiltered call is large. Limits: raw engine keys with no labels or units, values for the main skill only (full-DPS rows are listed under _skillDPS), and non-numeric stats are omitted. Read-only.",
      inputSchema: {
        type: "object",
        properties: {
          filter: { type: "string", description: "Case-insensitive substring; only stat keys containing it are returned (e.g. 'Resist', 'Leech', 'Minion')." },
        },
      },
    },
    {
      name: "lua_get_timeless_jewels",
      description: "List timeless jewels (Glorious Vanity, Lethal Pride, Brutal Restraint, Militant Faith, Elegant Hubris, Heroic Tragedy, and the Abyss eye jewels) as the engine actually applied them: seed, conqueror, whether the lookup table loaded, and every conquered passive with its post-conquest stats. Call this for any build with a timeless jewel before trusting its numbers, and after swapping seeds or sockets.",
      inputSchema: {
        type: "object",
        properties: {
          include_unallocated: {
            type: "boolean",
            description: "Also list conquered passives in range that are not allocated (useful when deciding where to path). Default false.",
          },
        },
      },
    },
    {
      name: "parse_item",
      description: "Check an item text with Path of Building's own parser WITHOUT adding or equipping it: returns the recognised base, rarity, item level, quality, requirements and the implicit / explicit / crafted / fractured / enchant mod lines, and lists any mod line PoB could not turn into a modifier (those calculate as nothing). Use it to validate pasted or hand-written item text before add_item or lua_simulate, since a mistyped affix or base otherwise fails silently or is priced as having no effect. Limits: it checks that PoB understands the text, not that the item can exist in game (affix legality, tiers, item level and influence are not validated). Read-only; needs the Lua bridge but no loaded build.",
      inputSchema: {
        type: "object",
        properties: {
          text: { type: "string", description: "Full item text in PoB / in-game copy format (max 10240 bytes)." },
        },
        required: ["text"],
      },
    },
    {
      name: "batch_modify",
      description: "Apply several edits to the loaded build as ONE atomic unit: all of them land, or none do. The build is snapshotted first; if any change is rejected or fails, the snapshot is restored and the error says which change failed and whether the restored build was verified identical. Returns the stat delta of the whole batch. Use it to set up a coherent scenario (gear + config + tree + level) without leaving the build half-edited if one step is wrong. Changes run in order, up to 25. Limits: this really edits the in-memory build (use lua_simulate for a what-if that writes nothing); nothing is saved to disk; a batch is rejected up front if any change is malformed; config keys PoB does not recognise, tree nodes it cannot allocate and unknown slot names count as failures and trigger the rollback; skill/gem edits are not supported here (use the dedicated gem tools).",
      inputSchema: {
        type: "object",
        properties: {
          changes: {
            type: "array",
            maxItems: 25,
            description: "Ordered edits. Each has a `type`: equip_item {item_text, slot (exact PoB slot name, e.g. 'Body Armour')}; set_config {config: {optionName: value}}; set_tree {classId?, ascendClassId?, nodes: number[], masteryEffects?}; update_tree_delta {addNodes?, removeNodes?, masteryEffects?}; set_flask_active {index 1-5, active: boolean}; set_level {level 1-100}.",
            items: {
              type: "object",
              properties: {
                type: { type: "string", enum: ["equip_item", "set_config", "set_tree", "update_tree_delta", "set_flask_active", "set_level"] },
              },
              required: ["type"],
            },
          },
        },
        required: ["changes"],
      },
    },
    {
      name: "lua_stat_weights",
      description: "Measure what a typical high-tier roll of each common affix is worth to THIS build: percentage change in DPS and in EHP for about fifty affixes (life, resistances, armour, evasion, damage types, speed, crit, flat added damage, penetration), ranked. Use it to decide what to craft or buy for, or to explain why one affix matters more than another on this build. Each probe is a real PoB calculation (a copy of an equipped ring, amulet or armour piece with one extra line, nothing equipped or saved), so the numbers reflect the build's actual scaling, caps and breakpoints rather than a generic weighting. Resistances are limited to the room below their cap; an affix whose effect changes with size is flagged nonlinear; a line PoB cannot parse is reported rather than shown as zero. What it does NOT do: the figures are single-roll effects at the current build, not per-point exchange rates, and they shift as the build changes; it measures DPS and EHP only, so movement speed, recovery, charges and ailment effects are not scored; weapon-local mods (physical damage on a weapon, local attack speed) are not covered; it ranks affixes, not trade listings, and does not price anything.",
      inputSchema: {
        type: "object",
        properties: {
          focus: { type: "string", enum: ["dps", "defence", "both"], description: "What the ranking scores: 'dps', 'defence' (EHP), or 'both' (default, equal weight)." },
          slot: { type: "string", description: "Equipped slot to carry the probe lines, exactly as PoB names it (e.g. 'Ring 2'). Default: the first filled ring, amulet, belt or armour slot, which disturbs the build least." },
        },
      },
    },
    {
      name: "lua_get_ailments",
      description: "Show non-damaging ailments (Shock, Chill, Scorch, Brittle, Sap) with what the DPS calculation is actually crediting next to what the main skill would inflict on the configured enemy. Call this for any build that shocks or chills: PoB applies a chance-based ailment only when its magnitude is entered by hand, so an uncounted shock silently understates every DPS figure. Magnitude is measured for the MAIN skill against the CURRENT enemy config, and it falls off steeply with enemy life, so re-read it per enemy rather than quoting one number for all content.",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "lua_get_stats",
      truncatable: true,
      description: `Get comprehensive calculated stats from the currently loaded build (requires lua_load_build first). Use category='offense' for DPS details, category='defense' for survivability, category='all' only when you need everything at once. Avoid calling multiple times with different categories - pick the right one. PoE2 calculator keys include: ${POE2_STAT_KEYS.join(", ")}.`,
      inputSchema: {
        type: "object",
        properties: {
          category: {
            type: "string",
            description: "Stat category: 'offense', 'defense', 'all' (default: all)",
          },
        },
      },
    },
    {
      name: "lua_get_tree",
      truncatable: true,
      description: "Get passive tree allocation from currently loaded build",
      inputSchema: {
        type: "object",
        properties: {
          include_node_ids: {
            type: "boolean",
            description: "Include the full list of allocated node IDs in the response (default: false). Omit unless you need to pass node IDs to another tool.",
          },
        },
      },
    },
    {
      name: "lua_set_tree",
      description: "Set passive tree allocation (modifies currently loaded build). IMPORTANT: (1) All nodes must form a connected path from the class start node — any node not reachable through other allocated nodes back to the start will be silently dropped. Use find_path_to_node first to discover the intermediate travel nodes needed to reach your target. (2) Maximum 8 ascendancy points — do not allocate more than 8 ascendancy nodes (excluding the ascendancy start node).",
      inputSchema: {
        type: "object",
        properties: {
          nodes: {
            type: "array",
            items: { type: "string" },
            description: "Array of node IDs to allocate",
          },
          classId: {
            type: "number",
            description: "PoE2 tree integerId (use the value from lua_get_tree/TreeData/0_5; do not assume a 0-7 PoE1 index). If omitted, preserves current class.",
          },
          ascendClassId: {
            type: "number",
            description: "PoE2 ascendancy index (1-based position in that class's ascendancy list). Prefer lua_new_build with the ascendancy name; see its description for the full PoE2 list.",
          },
          masteryEffects: {
            type: "object",
            description: "Map of mastery node ID -> chosen effect ID (from get_mastery_options). A Mastery node with no effect selection is silently dropped by the tree import, so provide one entry per mastery node you want allocated. Existing mastery selections already on the build are preserved automatically and only need to be listed here if you want to change them.",
            additionalProperties: { type: "number" },
          },
          weaponSets: {
            type: "object",
            description: "PoE2 weapon-set passives: {\"1\": [nodeIds], \"2\": [nodeIds]}. These nodes count against the weapon-set pools, not the common passive pool. Omit to keep only common nodes.",
            properties: {
              "1": { type: "array", items: { type: "number" } },
              "2": { type: "array", items: { type: "number" } },
            },
          },
          weaponSet1: {
            type: "array",
            items: { type: "number" },
            description: "PoE2 weapon-set 1 node IDs (same shape lua_get_tree returns). Ignored when weaponSets is provided.",
          },
          weaponSet2: {
            type: "array",
            items: { type: "number" },
            description: "PoE2 weapon-set 2 node IDs (same shape lua_get_tree returns). Ignored when weaponSets is provided.",
          },
        },
        required: ["nodes"],
      },
    },
    {
      name: "update_tree_delta",
      description: "Incrementally add or remove specific passive nodes from the current tree allocation. Automatically finds and includes intermediate path nodes when adding nodes that aren't directly adjacent to the current tree. Safer than lua_set_tree because you only specify the nodes to change, not the entire tree. Note: max 8 ascendancy points allowed.",
      inputSchema: {
        type: "object",
        properties: {
          add_nodes: {
            type: "array",
            items: { type: "string" },
            description: "Node IDs to add to the current allocation",
          },
          remove_nodes: {
            type: "array",
            items: { type: "string" },
            description: "Node IDs to remove from the current allocation",
          },
          mastery_effects: {
            type: "object",
            additionalProperties: { type: "number" },
            description: "Effect to select for each Mastery node being added, as {\"<nodeId>\": <effectId>}. Required to allocate a Mastery: Path of Building refuses to allocate a Mastery node that has no effect chosen. Use suggest_masteries or search_tree_nodes to find effect IDs.",
          },
          weapon_set: {
            type: "number",
            enum: [1, 2],
            description: "PoE2 only: allocate add_nodes into weapon set 1 or 2 instead of the common pool.",
          },
        },
      },
    },
    {
      name: "lua_get_build_info",
      description: "Get metadata about the currently loaded build: name, character level, class, ascendancy, and tree version. Useful to confirm which build is active after lua_load_build or lua_new_build. PoE2 classes: Ranger, Huntress, Warrior, Mercenary, Druid, Witch, Sorceress, Monk. PoE2 ascendancies: Ranger: Deadeye, Pathfinder | Huntress: Amazon, Spirit Walker, Ritualist | Warrior: Titan, Warbringer, Smith of Kitava | Mercenary: Tactician, Witchhunter, Gemling Legionnaire | Druid: Oracle, Shaman | Witch: Infernalist, Blood Mage, Lich, Abyssal Lich | Sorceress: Stormweaver, Chronomancer, Disciple of Varashta | Monk: Martial Artist, Invoker, Acolyte of Chayula",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "lua_reload_build",
      description: "Reload the current build from disk, picking up any changes made in PoB GUI or via direct XML editing. If build_name is omitted, reloads the build that is currently loaded (determined via lua_get_build_info).",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Name of the build file to reload (e.g., 'MyBuild.xml'). If omitted, reloads the currently loaded build.",
          },
        },
      },
    },
    {
      name: "search_tree_nodes",
      description: "Search passive tree for nodes matching specific criteria",
      inputSchema: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Search query for node names or stats",
          },
          node_type: {
            type: "string",
            description: "Filter by type: 'keystone', 'notable', 'jewel', or 'any' (default)",
          },
          limit: {
            type: "number",
            description: "Maximum results to return (default: 20)",
          },
          include_allocated: {
            type: "boolean",
            description: "Include nodes that are already allocated in the results (default: false)",
          },
        },
        required: ["query"],
      },
    },
    {
      name: "add_item",
      description: "Add an item to the build from item text (paste from game)",
      inputSchema: {
        type: "object",
        properties: {
          item_text: {
            type: "string",
            description: "Full item text from clipboard",
          },
          slot_name: {
            type: "string",
            description: "Slot to equip in, using PoB's exact slot names: Weapon 1, Weapon 2, Helmet, Body Armour, Gloves, Boots, Amulet, Ring 1, Ring 2, Belt, Flask 1-5, plus any version-specific slots (e.g. Ring 3, Graft 1/2) as reported by get_equipped_items. Unknown names fail with the item reported as added-but-not-equipped.",
          },
          no_auto_equip: {
            type: "boolean",
            description: "Add the item to the build's item list without equipping it in a slot (default: false)",
          },
        },
        required: ["item_text", "slot_name"],
      },
    },
    {
      name: "get_equipped_items",
      description: "Get all currently equipped items (empty slots are omitted). Returns name, base, rarity, and all mod lines (implicit, explicit, crafted, enchant) for each equipped item. Use when you need to evaluate gear choices or read specific affixes.",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "toggle_flask",
      description: "Toggle a flask on/off",
      inputSchema: {
        type: "object",
        properties: {
          flask_number: {
            type: "number",
            description: "Flask slot number (1-2 in PoE2). Omit when using slot_name.",
          },
          slot_name: {
            type: "string",
            description: "PoE2 slot name: 'Flask 1-2' or 'Charm 1-3'. When set, flask_number is ignored.",
          },
          active: {
            type: "boolean",
            description: "true to activate, false to deactivate",
          },
        },
        required: ["active"],
      },
    },
    {
      name: "get_skill_setup",
      description: "Get current skill gem setup. Default main_only=true shows only the main DPS socket group — use this first. Set main_only=false only if you need to see all utility/aura/movement groups too.",
      inputSchema: {
        type: "object",
        properties: {
          main_only: {
            type: "boolean",
            description: "Only show the main socket group (default: true). Set to false to see all socket groups.",
          },
        },
      },
    },
    {
      name: "set_main_skill",
      description: "Set which skill group is the main skill for DPS calculations",
      inputSchema: {
        type: "object",
        properties: {
          group_index: {
            type: "number",
            description: "Socket group index (1-based)",
          },
          active_skill_index: {
            type: "number",
            description: "Active skill index within group (1-based, optional). Selects which active skill in the group to use for DPS calculation — relevant when a group has multiple active skills.",
          },
          skill_part: {
            type: "number",
            description: "Skill part index (1-based, optional). Selects which part of a multi-part skill to use for DPS calculation.",
          },
        },
        required: ["group_index"],
      },
    },
    {
      name: "create_socket_group",
      description: "Create a new socket group for skill gems",
      inputSchema: {
        type: "object",
        properties: {
          label: {
            type: "string",
            description: "Label for the socket group (e.g., 'Main Skill', 'Auras')",
          },
          slot: {
            type: "string",
            description: "Item the skill is socketed in - PoB's skill group slots: 'Weapon 1', 'Weapon 2', 'Weapon 1 Swap', 'Weapon 2 Swap', 'Helmet', 'Body Armour', 'Gloves', 'Boots', 'Amulet', 'Ring 1', 'Ring 2', 'Belt' (plus 'Ring 3' on newer PoB versions). Omit for an unattached group.",
          },
          enabled: {
            type: "boolean",
            description: "Whether group is enabled (default: true)",
          },
          include_in_full_dps: {
            type: "boolean",
            description: "Include this group's skills in Full DPS totals (default: false)",
          },
        },
        required: ["label"],
      },
    },
    {
      name: "add_gem",
      description: "Add a gem to a socket group. IMPORTANT: Use the gem's base name WITHOUT 'Support' suffix — e.g. 'Brutality' not 'Brutality Support', 'Concentrated Effect' not 'Concentrated Effect Support', 'Melee Physical Damage' not 'Melee Physical Damage Support'. The server will auto-resolve names but correct names ensure proper matching.",
      inputSchema: {
        type: "object",
        properties: {
          group_index: {
            type: "number",
            description: "Socket group index (1-based)",
          },
          gem_name: {
            type: "string",
            description: "Gem name WITHOUT 'Support' suffix (e.g. 'Brutality', 'Concentrated Effect', 'Multistrike')",
          },
          level: {
            type: "number",
            description: "Gem level (default: 20)",
          },
          quality: {
            type: "number",
            description: "Gem quality % (default: 0)",
          },
          quality_type: {
            type: "string",
            description: "Type: 'Default', 'Anomalous', 'Divergent', 'Phantasmal' (optional)",
          },
          enabled: {
            type: "boolean",
            description: "Whether gem is enabled (default: true)",
          },
        },
        required: ["group_index", "gem_name"],
      },
    },
    {
      name: "set_gem_level",
      description: "Set the level of a gem",
      inputSchema: {
        type: "object",
        properties: {
          group_index: {
            type: "number",
            description: "Socket group index (1-based)",
          },
          gem_index: {
            type: "number",
            description: "Gem index within group (1-based)",
          },
          level: {
            type: "number",
            description: "New gem level",
          },
        },
        required: ["group_index", "gem_index", "level"],
      },
    },
    {
      name: "set_gem_quality",
      description: "Set the quality of a gem",
      inputSchema: {
        type: "object",
        properties: {
          group_index: {
            type: "number",
            description: "Socket group index (1-based)",
          },
          gem_index: {
            type: "number",
            description: "Gem index within group (1-based)",
          },
          quality: {
            type: "number",
            description: "Quality percentage (0-23 for normal, up to 30+ for corrupted)",
          },
          quality_type: {
            type: "string",
            description: "Type: 'Default', 'Anomalous', 'Divergent', 'Phantasmal' (optional)",
          },
        },
        required: ["group_index", "gem_index", "quality"],
      },
    },
    {
      name: "remove_skill",
      description: "Remove an entire socket group",
      inputSchema: {
        type: "object",
        properties: {
          group_index: {
            type: "number",
            description: "Socket group index to remove (1-based)",
          },
        },
        required: ["group_index"],
      },
    },
    {
      name: "remove_gem",
      description: "Remove a specific gem from a socket group",
      inputSchema: {
        type: "object",
        properties: {
          group_index: {
            type: "number",
            description: "Socket group index (1-based)",
          },
          gem_index: {
            type: "number",
            description: "Gem index to remove (1-based)",
          },
        },
        required: ["group_index", "gem_index"],
      },
    },
    {
      name: "toggle_socket_group",
      description: "Enable or disable an entire socket group. Stats are recalculated. Requires Lua bridge with a loaded build.",
      inputSchema: {
        type: "object",
        properties: {
          group_index: {
            type: "number",
            description: "Socket group index (1-based)",
          },
          enabled: {
            type: "boolean",
            description: "true to enable the group, false to disable it",
          },
        },
        required: ["group_index", "enabled"],
      },
    },
    {
      name: "toggle_gem",
      description: "Enable or disable a single gem within a socket group. Stats are recalculated. Requires Lua bridge with a loaded build.",
      inputSchema: {
        type: "object",
        properties: {
          group_index: {
            type: "number",
            description: "Socket group index (1-based)",
          },
          gem_index: {
            type: "number",
            description: "Gem index within group (1-based)",
          },
          enabled: {
            type: "boolean",
            description: "true to enable the gem, false to disable it",
          },
        },
        required: ["group_index", "gem_index", "enabled"],
      },
    },
    {
      name: "setup_skill_with_gems",
      description: "Setup a complete skill with multiple support gems in one operation. Does NOT auto-set as main skill for DPS. Call set_main_skill with the returned group_index afterward if this should be the primary DPS skill.",
      inputSchema: {
        type: "object",
        properties: {
          label: {
            type: "string",
            description: "Label for skill group",
          },
          active_gem: {
            type: "string",
            description: "Active skill gem name",
          },
          support_gems: {
            type: "array",
            items: { type: "string" },
            description: "Array of support gem names",
          },
          slot: {
            type: "string",
            description: "Item slot (optional)",
            enum: ["Weapon 1", "Weapon 2", "Helmet", "Body Armour", "Gloves", "Boots", "Amulet", "Ring 1", "Ring 2", "Belt", "Flask 1", "Flask 2", "Flask 3", "Flask 4", "Flask 5"],
          },
          enabled: {
            type: "boolean",
            description: "Whether the new group is enabled (default: true)",
          },
          include_in_full_dps: {
            type: "boolean",
            description: "Include this group's skills in Full DPS totals (default: false)",
          },
        },
        required: ["label", "active_gem", "support_gems"],
      },
    },
    {
      name: "add_multiple_items",
      description: "Add multiple items at once (efficient bulk operation)",
      inputSchema: {
        type: "object",
        properties: {
          items: {
            type: "array",
            items: {
              type: "object",
              properties: {
                item_text: { type: "string" },
                slot_name: { type: "string" },
              },
              required: ["item_text", "slot_name"],
            },
            description: "Array of items to add",
          },
        },
        required: ["items"],
      },
    },
    {
      name: "plan_leveling",
      truncatable: true,
      description: "PoE2: list the campaign's permanent quest rewards by chapter with client area levels, plus the main skill's gem item level. Rewards come from PoB2 Data/QuestRewards.lua; area levels come from the installed client WorldAreas. The client has no campaign order and no class-to-gem table, so no route or starter gem is invented; level disagreements between PoB2 and the client are shown, not hidden.",
      inputSchema: {
        type: "object",
        properties: {
          build_name: { type: "string", description: "Build file to read class/skill from (optional if build loaded in Lua bridge)" },
          class_name: { type: "string", description: "Override class name (e.g. 'Witch', 'Ranger')" },
          main_skill: { type: "string", description: "Override main skill name" },
          ascendancy: { type: "string", description: "Override ascendancy name" },
        },
      },
    },
    {
      name: "find_item_upgrades",
      truncatable: true,
      description: "Generate a shopping spec for a gear slot — describes what item type, base, and mods to look for based on the build's current gaps (resistances, life, ES, DPS). Works with a loaded build in the Lua bridge. No trade API required.",
      inputSchema: {
        type: "object",
        properties: {
          slot: {
            type: "string",
            description: "Gear slot to get a shopping spec for (e.g., 'Helmet', 'Body Armour', 'Boots', 'Gloves', 'Belt', 'Amulet', 'Ring 1', 'Ring 2', 'Weapon 1', 'Weapon 2')",
          },
          priority: {
            type: "string",
            description: "What to optimize for: 'dps', 'defense', 'resistance', or 'balanced' (default: 'balanced')",
            enum: ["dps", "defense", "resistance", "balanced"],
          },
        },
        required: ["slot"],
      },
    },
    {
      name: "pob2_sets",
      description: "Path of Building 2 item / skill / config sets: list, create, copy, rename, delete or select. Behaviour mirrors the PoB2 tabs: deleting the last set is refused, select recalculates the build, and changes are edited in memory until lua_save_build. USE THIS instead of add_item/select_item_set when you need several gear or skill variants in one build. Limits: does not edit the contents of a set; compare builds are separate.",
      inputSchema: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["item", "skill", "config"], description: "Which PoB2 set tab to operate on." },
          action: { type: "string", enum: ["list", "create", "copy", "rename", "delete", "select"], description: "Operation to perform." },
          id: { type: ["number", "string"], description: "Set id or exact title for select/rename/delete; source for copy when copy_from is omitted." },
          name: { type: "string", description: "Name for create/copy/rename." },
          copy_from: { type: "number", description: "Source set id for copy (default: active set)." },
          activate: { type: "boolean", description: "For create/copy: switch to the new set (default: create yes, copy no)." },
        },
        required: ["kind", "action"],
      },
    },
    {
      name: "pob2_loadouts",
      description: "Path of Building 2 loadouts: a loadout is one tree spec plus the matching item, skill and config sets. Mirrors Build.lua NewLoadout/CopyLoadout/RenameLoadout/DeleteLoadout/SetActiveLoadout. A loadout is derived from matching set names, so it is stored in the build XML only through those sets. create makes a new empty spec/sets and activates it, exactly like PoB2; copy duplicates the named loadout. Limits: duplicate names are refused; delete refuses the only remaining spec.",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["list", "sync", "reorder", "create", "copy", "rename", "delete", "select"], description: "Operation to perform." },
          name: { type: "string", description: "Loadout name for create/copy/select/delete; new name for rename." },
          from: { type: "number", description: "For reorder: 1-based source index." },
          to: { type: "number", description: "For reorder: 1-based destination index." },
          copy_from: { type: "string", description: "Source loadout name for copy; old name for rename." },
          next_name: { type: "string", description: "For delete: loadout to activate after removal." },
          spec_id: { type: "number", description: "For create: existing spec id to reuse (-1 or omit for a new empty one)." },
          item_set_id: { type: "number", description: "For create: existing item set id to reuse (-1 or omit for a new one)." },
          skill_set_id: { type: "number", description: "For create: existing skill set id to reuse (-1 or omit for a new one)." },
          config_set_id: { type: "number", description: "For create: existing config set id to reuse (-1 or omit for a new one)." },
        },
        required: ["action"],
      },
    },
    {
      name: "pob2_minions",
      description: "Path of Building 2 minion controls for the main skill: list the minions, minion skills, stat sets and item sets PoB2 offers, then select a minion, its skill, stat set or item set, and equip/remove an item in that minion's item set. Mirrors the main-skill minion dropdowns in Build.lua and the drag-item-onto-minion flow. Limits: only the main socket group is read; if the skill summons nothing the list is empty.",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["options", "select", "set_skill", "set_stat_set", "set_item_set", "equip_item", "remove_item"], description: "Operation to perform." },
          minion_id: { type: "string", description: "Minion id from action='options' (e.g. 'RaisedZombie')." },
          skill_index: { type: "number", description: "1-based minion skill index from action='options'." },
          stat_set_index: { type: "number", description: "1-based stat-set index for the selected minion skill." },
          item_set_id: { type: "number", description: "Item set id to use for the minion, or to equip into." },
          item_text: { type: "string", description: "Full PoB item text for equip_item." },
          slot: { type: "string", description: "Slot name for remove_item (e.g. 'Helmet')." },
        },
        required: ["action"],
      },
    },
    {
      name: "pob2_power_report",
      description: "Path of Building 2 power report for passive nodes. action='list' returns data.powerStatList; action='report' runs PoB2's own PowerBuilder coroutine and returns unallocated/allocated normal, notable and keystone nodes ranked by that stat, with power and power per path point, exactly as the Tree tab. USE THIS before buying or pathing to a node. Limits: the report can be expensive on large trees (watch the reported ms); cluster notables are not part of PoE2.",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["list", "report"], description: "'list' = available power stats; 'report' = run the report." },
          stat: { type: "string", description: "Power stat key from action='list' (e.g. CombinedDPS, TotalEHP, Life)." },
          label: { type: "string", description: "Power stat label from action='list' (e.g. 'Combined DPS')." },
          limit: { type: "number", description: "Maximum nodes to return (default 50, max 500)." },
        },
        required: ["action"],
      },
    },
    {
      name: "pob2_breakdown",
      description: "Path of Building 2 stat breakdown: action='list' returns the keys available in the player or minion calculation, action='get' returns the same text lines and tables PoB2 shows when a Calcs row is expanded (base, increased, more, conversions, reservations, gear slots). USE THIS to explain why a number is what it is. Limits: only the currently calculated build; breakdowns are generated for the stats PoB2 computed, not for arbitrary keys.",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["list", "get"], description: "'list' = available keys; 'get' = one key's breakdown." },
          key: { type: "string", description: "Breakdown key from action='list' (e.g. Life, CombinedDPS, Armour)." },
          actor: { type: "string", enum: ["player", "minion"], description: "Whose breakdown to read (default: player)." },
        },
        required: ["action"],
      },
    },
    {
      name: "pob2_compare",
      description: "Path of Building 2 comparison session: import another build XML or share code, list/select/remove entries, show a stat/tree/item summary, diff configs, and copy a compared item or tree spec into the primary build. Uses PoB2's CompareEntry (no UI chrome) and the same methods as the Compare tab. Limits: the session lives in memory and is not saved in the build XML; importing an XML needs build_name under POB_DIRECTORY.",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["import_xml", "import_code", "list", "select", "remove", "summary", "config_diff", "copy_config", "power_report", "items", "skills", "copy_item", "copy_spec", "clear"], description: "Operation to perform." },
          stat: { type: "string", description: "For power_report: power stat key (e.g. CombinedDPS)." },
          limit: { type: "number", description: "For power_report: maximum nodes to return (default 50)." },
          build_name: { type: "string", description: "For import_xml: build file under POB_DIRECTORY." },
          code: { type: "string", description: "For import_code: PoB share/import code." },
          label: { type: "string", description: "Display label for the imported build, or power stat label for power_report." },
          index: { type: "number", description: "Comparison entry index (default: active entry)." },
          slot: { type: "string", description: "For copy_item: exact PoB slot name, e.g. 'Helmet'." },
          and_use: { type: "boolean", description: "For copy_item/copy_spec: equip or activate the copied result." },
        },
        required: ["action"],
      },
    },
    {
      name: "list_tree_versions",
      description: "List the tree versions PoB2 supports (GameVersions.lua treeVersionList) with display names, the latest version, and which one the loaded build uses. Use before convert_tree_version.",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "convert_tree_version",
      description: "Convert the loaded build's passive tree to another PoB2 tree version, exactly like the Tree tab's Convert / Copy + Convert: some passives may be de-allocated because node ids changed. With remove=false the old spec is kept as a new spec; with remove=true it is replaced. Recalculates the build and returns the spec list.",
      inputSchema: {
        type: "object",
        properties: {
          version: { type: "string", description: "Target version id from list_tree_versions (e.g. '0_5')." },
          remove: { type: "boolean", description: "true = replace the current spec (Convert); false = keep it as a copy (Copy + Convert, default)." },
          all: { type: "boolean", description: "Convert every spec in the build, not just the active one (ConvertAllToVersion)." },
        },
        required: ["version"],
      },
    },
    {
      name: "export_share_code",
      description: "Generate the PoB2 share/import code for the loaded build (base64url of zlib-deflated SaveDB('code')), exactly what the Import/Export tab's Generate button produces. Optionally write the code to a .txt file under POB_DIRECTORY. Limits: the code is in-memory build state; save the XML separately if you need both.",
      inputSchema: {
        type: "object",
        properties: {
          output_name: { type: "string", description: "Optional file name under POB_DIRECTORY to write the code to." },
        },
      },
    },
    {
      name: "import_character",
      description: "Import a Path of Exile character JSON through PoB2's ImportTab (the bridge method importCharacterJson) and load/save the resulting build. Accepts the character object, its JSON string, or a .json path under POB_DIRECTORY. USE THIS instead of assembling gear by hand when the user supplies an API character. Limits: downloading a character from the account needs the PoB2 account/API auth, which this tool does not perform; provide the JSON.",
      inputSchema: {
        type: "object",
        properties: {
          character_json: { description: "Character object or JSON string from the PoE API." },
          character_path: { type: "string", description: "Path under POB_DIRECTORY to a character JSON file." },
          build_name: { type: "string", description: "Optional .xml name to save the imported build under POB_DIRECTORY." },
          label: { type: "string", description: "Display label for the loaded build." },
        },
      },
    },
    {
      name: "pob2_calcs",
      description: "Return PoB2's Calcs sidebar rows with labels, raw value and display value (percent/mod handled), plus the Calcs section names. Unlike export_full_stats (raw engine keys), this is the human-readable row set PoB2 shows. Limits: only stats available in BuildDisplayStats; rows whose stat is absent are skipped.",
      inputSchema: {
        type: "object",
        properties: {
          rows: { type: "boolean", description: "Include stat rows (default true)." },
          sections: { type: "boolean", description: "Include section labels (default true)." },
        },
      },
    },
    {
      name: "pob2_item_db",
      description: "Search PoB2's local Item DB (main.uniqueDB / main.rareDB) by name/base/type and optionally by slot, or add an entry to the build. Returns requirement levels/attributes and, on request, the raw item text. USE THIS for 'what exists' questions and offline/no-trade checks. Limits: local PoB2 data vintage; rare DB is PoB2's sample set, not the league market; add equips the DB copy, it does not price it.",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["search", "add"], description: "Search the DB (default) or add a DB entry to the build." },
          name: { type: "string", description: "For add: exact DB item name (unique name or rare entry name)." },
          source: { type: "string", enum: ["unique", "rare", "both"], description: "Which DB to search (default unique)." },
          query: { type: "string", description: "Case-insensitive substring matched against name/base/type/rarity." },
          slot: { type: "string", description: "Slot name to filter by, e.g. 'Helmet'." },
          limit: { type: "number", description: "Maximum rows (default 20, max 200)." },
          include_raw: { type: "boolean", description: "Include full item text for each result." },
        },
      },
    },
    {
      name: "pob2_attribute_node",
      description: "List attribute nodes on the tree or re-pick an allocated attribute node's stat (Strength/Dexterity/Intelligence), mirroring PoB2's ModifyAttributePopup and PassiveSpec:SwitchAttributeNode. Limits: only allocated attribute nodes can be switched; it does not allocate the node for you.",
      inputSchema: {
        type: "object",
        properties: {
          node_id: { type: "number", description: "Attribute node id to change. Omit to list attribute nodes." },
          attribute: { type: "string", enum: ["strength", "dexterity", "intelligence"], description: "New stat for the node." },
          attribute_index: { type: "number", description: "Alternative to attribute: 1 Strength, 2 Dexterity, 3 Intelligence." },
        },
      },
    },
    {
      name: "pob2_simulate",
      description: "Run an explicit PoE2 combat simulation on the loaded build: volley (7 projectiles/spells per damage type with evade/block/suppression), reflect (18% Mirrored/Punishing vs max hit and recovery) or survive (Trauma self-damage timeline). Assumptions are printed with the result. Limits: enemy damage is set explicitly from PoB2's client tables; reflect prevention is a caller input because PoB2 does not parse 'Prevent +X% of Reflected Damage'; clear360/flask uptime are not ported.",
      inputSchema: {
        type: "object",
        properties: {
          model: { type: "string", enum: ["volley", "reflect", "survive"], description: "Simulation to run." },
          monster_level: { type: "number", description: "For volley: monster level (default 80)." },
          groups: { type: "array", items: { type: "number" }, description: "For reflect: skill group indexes (default: the main group)." },
          reflection_prevention: {
            type: "object",
            description: "For reflect: fraction of reflected damage prevented, e.g. {physical: 0.5, elemental: 0.5}.",
            properties: { physical: { type: "number" }, elemental: { type: "number" } },
          },
          per_trauma: { type: "number", description: "For survive: self-damage per Trauma stack (default from SelfHitDamage)." },
          max_attacks: { type: "number", description: "For survive: attacks to simulate (default 200)." },
        },
        required: ["model"],
      },
    },
    {
      name: "pob2_runes",
      description: "List, socket or clear runes on an equipped item using PoB2's rune data and Item:UpdateRunes. Mirrors the Items tab rune dropdowns. Limits: only equipped items; rune legality is PoB2's GetValidRunesForItem; it does not price runes or alter implicits.",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["list", "set", "clear"], description: "Operation to perform." },
          slot: { type: "string", description: "Equipped slot, e.g. 'Helmet'." },
          index: { type: "number", description: "1-based rune socket index (default 1)." },
          rune: { type: "string", description: "Rune name for action='set'." },
        },
        required: ["action", "slot"],
      },
    },
    {
      name: "pob2_minion_library",
      description: "PoB2 spectre/beast library: list what is in the build, search data.spectres by name/category, add or remove an entry, or clear it. Mirrors the Build tab's Manage Spectres / Manage Beasts lists; the library is saved in the build XML. Limits: entries must exist in data.spectres; it does not assign a spectre to a gem (use pob2_minions for the main skill).",
      inputSchema: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["spectre", "beast"], description: "Library to operate on (default spectre)." },
          action: { type: "string", enum: ["list", "search", "add", "remove", "clear"], description: "Operation to perform." },
          query: { type: "string", description: "For search: substring of the minion name." },
          category: { type: "string", description: "For search: exact category, e.g. 'Undead' or 'Beast'." },
          id: { type: "string", description: "Minion id for add/remove, as returned by search/list." },
        },
        required: ["action"],
      },
    },
    {
      name: "pob2_craft",
      description: "PoB2 item crafting helpers: list bases from data.itemBases, create an item from a base plus explicit mod lines, anoint an equipped item with a notable, or apply a corruption. Mirrors the Items tab base picker and anointItem. Limits: create_item assembles item text and does not validate affix legality, tiers or item level; corrupt requires the exact modifier lines because PoB2 rolls the random corruption in a UI popup.",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["list_bases", "create_item", "anoint", "corrupt"], description: "Operation to perform." },
          query: { type: "string", description: "For list_bases: substring of base name/type." },
          base_type: { type: "string", description: "For list_bases: exact base type, e.g. 'Helmet'." },
          limit: { type: "number", description: "For list_bases: maximum rows (default 30)." },
          base: { type: "string", description: "For create_item: exact base name from list_bases." },
          name: { type: "string", description: "For create_item: item name (defaults to the base)." },
          rarity: { type: "string", enum: ["NORMAL", "MAGIC", "RARE", "UNIQUE"], description: "For create_item (default RARE)." },
          mods: { type: "array", items: { type: "string" }, description: "For create_item: explicit mod lines, exactly as PoB prints them." },
          quality: { type: "number", description: "For create_item: quality percent." },
          corrupted: { type: "boolean", description: "For create_item: add the Corrupted line." },
          slot: { type: "string", description: "For create_item/anoint/corrupt: equip slot, e.g. 'Ring 2' or 'Helmet'." },
          node: { type: "string", description: "For anoint: notable name, e.g. 'Thick Skin'." },
          corrupted_mods: { type: "array", items: { type: "string" }, description: "For corrupt: exact corrupted modifier lines (e.g. '+1 to Level of all Skill Gems'). Random corruption stays UI-only." },
        },
        required: ["action"],
      },
    },
    {
      name: "pob2_party",
      description: "Read, set, clear, export or import Party-tab buffs: auras, curses, warcries, links, enemy conditions/mods and party-member stats. Values are the same text blocks PoB2's Party tab uses. Limits: import_code expects a party export code; the effects are applied to the loaded build and saved only with lua_save_build.",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["get", "set", "clear", "export", "import_code"], description: "Operation to perform." },
          data: { type: "object", description: "For set: map of aura/curse/warcry/link/enemy_conditions/enemy_mods/party_member_stats to text." },
          code: { type: "string", description: "For import_code: PoB party export code." },
          enable_export: { type: "boolean", description: "Turn the Party tab's Export support flag on/off." },
        },
        required: ["action"],
      },
    },
    {
      name: "pob2_undo",
      description: "Undo, redo or report the undo buffer of a PoB2 tab that owns one: items, skills, calcs or config. Tree specs have no UndoHandler in PoB2. Limits: per-tab buffers only; it does not undo a saved file.",
      inputSchema: {
        type: "object",
        properties: {
          tab: { type: "string", enum: ["items", "skills", "calcs", "config"], description: "Tab whose undo buffer to use (default items)." },
          action: { type: "string", enum: ["status", "undo", "redo"], description: "Operation to perform." },
        },
        required: ["action"],
      },
    },
    {
      name: "pob2_builds",
      description: "Manage build files under POB_DIRECTORY: list, rename, copy or delete. Only names inside POB_DIRECTORY are accepted; delete requires confirm=true. Limits: file operations only; it does not load or validate the build.",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["list", "rename", "copy", "delete"], description: "Operation to perform." },
          from: { type: "string", description: "Source build name (relative to POB_DIRECTORY)." },
          to: { type: "string", description: "Destination build name for rename/copy." },
          confirm: { type: "boolean", description: "Required for delete." },
        },
        required: ["action"],
      },
    },
    {
      name: "pob2_audit",
      description: "Buildability audit from PoB2's own state: point budget and spare/over, item implicit count (<=4, {exarch}/{eater} once), gems vs sockets/links, and mana/life cost vs recovery. Complements validate_build with the checks this repo's rules require. Limits: points use PoB2's Build.lua budget, not per-act quest books; slots with no calculated group are skipped.",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["all", "points", "items", "sockets", "cost"], description: "Which check to run (default all)." },
          ceiling: { type: "boolean", description: "For points: require exactly 0 spare common points (ceiling mode)." },
        },
      },
    },
  ];
}

/**
 * Get optimization tool schemas
 */
export function getOptimizationToolSchemas(): ToolSchema[] {
  return [
    {
      name: "analyze_defenses",
      truncatable: true,
      description: "Ranks a build's defences by the BINDING CONSTRAINT: the max hit PoB computes per damage type (physical/fire/cold/lightning/chaos), lowest first, so you can see which hit kills this character and how much headroom the rest have. Use this before recommending any defensive purchase — TotalEHP averages across damage types and will rank a patch to the strongest type about level with a patch to the weakest. Also reports the usual layers (avoidance/mitigation/recovery, suppression, block, armour/PDR, regen). Limits: max hits use CAPPED resistance, so types at the cap tie and overcap counts for nothing here; the figures are for the currently loaded config and enemy settings. validate_build does NOT report max hits, so call this one for any survivability ranking.",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Build to analyze",
          },
          sweep_resistances: {
            type: "boolean",
            description: "Measure how far the binding resistance is worth buying. Steps that resistance up 5% at a time on the real engine (a few seconds) and reports the point at which the floor changes hands, past which more of it buys nothing. Each step is a hypothetical calculation that swaps an equipped item for a copy carrying the extra resistance; the loaded build is never changed. Sweeps the lowest resisted max hit, so when physical is the overall floor it still ranks resistances and says physical owns the floor.",
          },
        },
        required: ["build_name"],
      },
    },
    {
      name: "suggest_optimal_nodes",
      truncatable: true,
      description: "AI-powered suggestion of optimal passive nodes based on build goals",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Build to optimize",
          },
          goal: {
            type: "string",
            description: "Optimization goal: 'damage', 'defense', 'life', 'es', or stat name",
          },
          points_available: {
            type: "number",
            description: "Number of passive points to spend (default: 10)",
          },
        },
        required: ["build_name", "goal"],
      },
    },
    {
      name: "optimize_tree",
      truncatable: true,
      description: "Full passive tree optimization - removes inefficient nodes and reallocates to better options",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Build to optimize",
          },
          goal: {
            type: "string",
            description: "Primary optimization goal: 'damage', 'defense', 'balanced'",
          },
          constraints: {
            type: "object",
            description: "Optional constraints: { minLife, minES, protectedNodes: string[] }. protectedNodes are excluded from recommendations; minLife/minES are evaluated against current stats and reported (suggestions are not stat-recalculated).",
          },
          max_points: {
            type: "number",
            description: "Number of passive points to optimize; caps how many recommended allocations are returned (default: 10)",
          },
          max_iterations: {
            type: "number",
            description: "Maximum optimization iterations (accepted for forward compatibility; not used by the current analyzer)",
          },
        },
        required: ["build_name", "goal"],
      },
    },
    {
      name: "analyze_items",
      truncatable: true,
      description: "Analyze equipped items and suggest upgrades or improvements",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Build to analyze",
          },
        },
        required: ["build_name"],
      },
    },
    {
      name: "optimize_skill_links",
      truncatable: true,
      description: "Analyze PoE2 gem groups for 'more' multipliers, penetration and support synergy. A group has 1 active gem plus support slots; there are no links.",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Build to analyze",
          },
        },
        required: ["build_name"],
      },
    },
    {
      name: "create_budget_build",
      truncatable: true,
      description: "PoE2: price a budget version of the loaded build from real trade2 lots. Each priced slot (up to 3 per call; the rest are deferred to respect trade2 rate limits) gets a 4-20-lot band with the 4th-cheapest price, a median and a search link; totals use the dated rates_poe2.json snapshot in Exalted/chaos/divine. Requires POE_TRADE_ENABLED=true and a POE_SESSION_ID. A missing league is resolved from trade2 and printed.",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Build to create budget version of",
          },
          budget_tier: {
            type: "string",
            description: "Budget tier: 'league-start', 'low', 'medium' (default: league-start)",
          },
          league: {
            type: "string",
            description: "Exact PoE2 league name from get_leagues (optional; resolved from trade2 when omitted)",
          },
        },
        required: ["build_name"],
      },
    },
    {
      name: "create_no_trade_build",
      truncatable: true,
      description:
        "PoE2: build or re-gear a build using only self-obtainable gear (white bases + emulated crafting: essences, weighted mods, runes). Two modes: 'regear' loads build_name and replaces all ten gear slots with generated items; 'assemble' starts a new build from class_name + primary_skill + weapon_base, adds gems, grows the passive tree, then gears it. Never calls trade2 and does not need POE_SESSION_ID. Default effort is league-start; detail=true prints the model disclaimer (weights are 0/1, not game odds).",
      inputSchema: {
        type: "object",
        properties: {
          mode: { type: "string", description: "'regear' (existing build) or 'assemble' (from scratch)" },
          build_name: { type: "string", description: "regear: build to re-gear" },
          class_name: { type: "string", description: "assemble: PoE2 class name (e.g. Ranger)" },
          ascendancy: { type: "string", description: "assemble: ascendancy display name (e.g. Deadeye)" },
          primary_skill: { type: "string", description: "assemble: main skill gem name" },
          weapon_base: { type: "string", description: "assemble: weapon base name (e.g. Composite Bow)" },
          level: { type: "number", description: "Character level 1..100 (default 90)" },
          effort: { type: "string", description: "'league-start' (default), 'mid' or 'endgame'" },
          unique_policy: { type: "string", description: "'none', 'droppable' (default) or 'all'" },
          detail: { type: "boolean", description: "Include the model disclaimer and per-slot candidate counts" },
          seed: { type: "number", description: "Deterministic seed; defaults to a hash of the goal" },
          grow_budget: { type: "number", description: "assemble: cap on allocated tree points (default: PoB budget)" },
          max_candidates: { type: "number", description: "Max unique candidates measured per slot (default 5)" },
        },
        required: ["mode"],
      },
    },
  ];
}

/**
 * Get configuration tool schemas (Phase 9)
 */
export function getConfigToolSchemas(): ToolSchema[] {
  return [
    {
      name: "get_config",
      description: "View current configuration state including charge usage, enemy settings, and active conditions. Requires Lua bridge with a loaded build.",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "set_config",
      description: "Modify configuration inputs. Common keys — Charges: usePowerCharges, useFrenzyCharges, useEnduranceCharges | Conditions: buffFortification, conditionLeeching, conditionFullLife, conditionFullEnergyShield | Buffs: buffOnslaught | Enemy: enemyIsBoss ('None'/'Boss'/'Pinnacle'/'Uber'; legacy names 'Shaper'/'Sirus' map to 'Pinnacle', 'Atziri'/'Uber Atziri' to 'Boss'), enemyLevel | Build: bandit ('None'/'Oak'/'Alira'/'Kraityn'), pantheonMajorGod, pantheonMinorGod. Values outside an option's accepted set are rejected per key, never silently ignored. Pass the string '__unset__' as the value to clear a key back to PoB's default (removes the override instead of storing a value). Call get_config to see all current values.",
      inputSchema: {
        type: "object",
        properties: {
          config_name: {
            type: "string",
            description: "Name of configuration input to change (e.g., 'usePowerCharges', 'enemyIsBoss', 'buffFortification')",
          },
          value: {
            description: "New value (boolean for most flags, number for counts)",
          },
        },
        required: ["config_name", "value"],
      },
    },
    {
      name: "set_enemy_stats",
      description: "Configure enemy parameters for DPS calculations. Test against different enemy types (map boss, Shaper, Maven). Requires Lua bridge.",
      inputSchema: {
        type: "object",
        properties: {
          level: {
            type: "number",
            description: "Enemy level (default: 84)",
          },
          fire_resist: {
            type: "number",
            description: "Fire resistance % (default: 40)",
          },
          cold_resist: {
            type: "number",
            description: "Cold resistance % (default: 40)",
          },
          lightning_resist: {
            type: "number",
            description: "Lightning resistance % (default: 40)",
          },
          chaos_resist: {
            type: "number",
            description: "Chaos resistance % (default: 20)",
          },
          armor: {
            type: "number",
            description: "Enemy armor value",
          },
          evasion: {
            type: "number",
            description: "Enemy evasion value",
          },
        },
      },
    },
    {
      name: "save_config_preset",
      description: "Save the current configuration (charges, conditions, enemy settings) as a named preset for quick reuse",
      inputSchema: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description: "Preset name (e.g. 'bossing', 'mapping', 'full-charges')",
          },
        },
        required: ["name"],
      },
    },
    {
      name: "load_config_preset",
      description: "Load a previously saved configuration preset, restoring all charge, condition, and enemy settings at once",
      inputSchema: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description: "Preset name to load",
          },
        },
        required: ["name"],
      },
    },
    {
      name: "list_config_presets",
      description: "List all saved configuration presets",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
  ];
}

/**
 * Get build validation tool schemas (Phase 7)
 */
export function getValidationToolSchemas(): ToolSchema[] {
  return [
    {
      name: "validate_build",
      truncatable: true,
      description: "Comprehensive build validation: resistances, life pool, defensive layers (avoidance/mitigation/recovery), mana sustain, accuracy, flask immunities, damage scaling. Provides prioritized critical/warning/info recommendations. PREFER this over get_build_issues — it covers both in one call. It does NOT report per-damage-type max hits, so use analyze_defenses when the question is which damage type kills the character or where a defensive point should go.",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Build to validate. If omitted and Lua bridge is active, validates currently loaded build.",
          },
        },
      },
    },
  ];
}

/**
 * Get skill gem analysis tool schemas (Phase 11)
 */
export function getSkillGemToolSchemas(): ToolSchema[] {
  return [
    {
      name: "analyze_skill_links",
      truncatable: true,
      description: "Analyze a PoE2 socket group: active-skill tags, support compatibility from Data/Gems.lua, quality issues, and gem count. PoE2 has support slots, not links.",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Build to analyze",
          },
          skill_index: {
            type: "number",
            description: "Which skill to analyze (0 = main skill, default: 0)",
          },
        },
        required: ["build_name"],
      },
    },
    {
      name: "suggest_support_gems",
      truncatable: true,
      description: "Rank compatible PoE2 supports by a measured DPS delta: each candidate is swapped into the real socket group, calculated, and the group is restored.",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Build to analyze",
          },
          skill_index: {
            type: "number",
            description: "Which skill to optimize (0 = main skill, default: 0)",
          },
          count: {
            type: "number",
            description: "Number of suggestions to return (default: 5)",
          },
          include_exceptional: {
            type: "boolean",
            description: "Include Exceptional gem recommendations (default: true)",
          },
          budget: {
            type: "string",
            description: "Budget tier: 'league_start', 'mid_league', or 'endgame' (default: 'endgame')",
          },
        },
        required: ["build_name"],
      },
    },
    {
      name: "compare_gem_setups",
      truncatable: true,
      description: "Measure multiple gem setups by swapping each into the socket group, calculating DPS, and restoring the original group. Requires the Lua bridge.",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Build to test",
          },
          skill_index: {
            type: "number",
            description: "Which skill to test (default: 0)",
          },
          setups: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                gems: {
                  type: "array",
                  items: { type: "string" },
                },
              },
              required: ["name", "gems"],
            },
            description: "Array of gem setups to compare (minimum 2)",
          },
        },
        required: ["build_name", "setups"],
      },
    },
    {
      name: "validate_gem_quality",
      description: "Check all gems for quality and level improvements. Identifies missing quality, Exceptional upgrade opportunities, and corruption targets.",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Build to validate",
          },
          include_corrupted: {
            type: "boolean",
            description: "Include corruption recommendations for 21/23 gems (default: true)",
          },
        },
        required: ["build_name"],
      },
    },
    {
      name: "find_optimal_links",
      truncatable: true,
      description: "Rank supports for a PoE2 gem group (1 active gem + support slots) by measured DPS. The tool name is kept for compatibility; there are no links in PoE2.",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Build to optimize",
          },
          skill_index: {
            type: "number",
            description: "Which skill to optimize (default: 0)",
          },
          link_count: {
            type: "number",
            description: "Number of gems in the group (4, 5, or 6: 1 active + support slots)",
          },
          budget: {
            type: "string",
            description: "Budget tier: 'league_start', 'mid_league', or 'endgame' (default: 'endgame')",
          },
        },
        required: ["build_name", "link_count"],
      },
    },
    {
      name: "gem_upgrade_path",
      description: "Generate a prioritized gem upgrade shopping list showing which gems to level, quality, and upgrade to Exceptional versions, ordered by impact and budget",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Build file (optional if loaded in Lua bridge)",
          },
          budget: {
            type: "string",
            description: "Budget tier: 'league_start', 'mid_league', 'endgame' (default: endgame)",
          },
        },
      },
    },
  ];
}

/**
 * Get export and persistence tool schemas (Phase 8)
 */
export function getExportToolSchemas(): ToolSchema[] {
  return [
    {
      name: "export_build",
      description: "Export a copy of a build to an XML file. Creates a variant/copy from an existing build file. NOTE: This does NOT export from Lua bridge - use save_tree to apply Lua bridge modifications back to files.",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Source build filename (e.g., 'MyBuild.xml')",
          },
          output_name: {
            type: "string",
            description: "Output filename (without .xml extension)",
          },
          output_directory: {
            type: "string",
            description: "Sub-directory under POB_DIRECTORY to export into (optional, defaults to POB_DIRECTORY/.pob-mcp/exports). Paths outside POB_DIRECTORY are rejected.",
          },
          overwrite: {
            type: "boolean",
            description: "Allow overwriting existing file (default: false)",
          },
          notes: {
            type: "string",
            description: "Additional notes to append to build notes",
          },
        },
        required: ["build_name", "output_name"],
      },
    },
    {
      name: "save_tree",
      description: "Update only the passive tree in an existing build file. Use this to apply tree optimizations or Lua bridge modifications back to the original build.",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Target build filename to update",
          },
          nodes: {
            type: "array",
            items: { type: "string" },
            description: "Array of node IDs to allocate",
          },
          mastery_effects: {
            type: "object",
            description: "Mastery selections as object mapping node ID to effect ID (optional)",
          },
          backup: {
            type: "boolean",
            description: "Create backup before modifying (default: true)",
          },
        },
        required: ["build_name", "nodes"],
      },
    },
    {
      name: "snapshot_build",
      description: "Create a versioned snapshot of a build for easy rollback. Snapshots are stored separately with metadata tracking stats and changes.",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Build to snapshot",
          },
          description: {
            type: "string",
            description: "Description of this snapshot (optional)",
          },
          tag: {
            type: "string",
            description: "User-friendly tag (e.g., 'before-respec', 'league-start') (optional)",
          },
        },
        required: ["build_name"],
      },
    },
    {
      name: "list_snapshots",
      description: "List all snapshots for a build with metadata and stats",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Build to list snapshots for",
          },
          limit: {
            type: "number",
            description: "Maximum number of snapshots to return (optional)",
          },
          tag_filter: {
            type: "string",
            description: "Filter by tag (optional)",
          },
        },
        required: ["build_name"],
      },
    },
    {
      name: "restore_snapshot",
      description: "Restore a build from a snapshot. Optionally creates a backup of current state before restoring.",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Build to restore",
          },
          snapshot_id: {
            type: "string",
            description: "Snapshot ID (timestamp) or tag to restore from",
          },
          backup_current: {
            type: "boolean",
            description: "Create snapshot of current state before restore (default: true)",
          },
        },
        required: ["build_name", "snapshot_id"],
      },
    },
    {
      name: "export_build_summary",
      description: "Generate a clean markdown summary of the loaded build suitable for sharing on Reddit, Discord, or as build documentation",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
  ];
}

/**
 * Get Trade API tool schemas (require POE_TRADE_ENABLED=true)
 */
export function getTradeToolSchemas(): ToolSchema[] {
  return [
    {
      name: "find_weighted_trade_items",
      description: "Run PoB2's TradeQueryGenerator for a slot and search PoE2 trade2 with its weighted stats. Requires a loaded build and a trade session (POE_TRADE_ENABLED + POE_SESSION_ID). Limits: trade2 caps weighted queries; if it rejects the query as too complex, the highest-weight stats are kept and a warning is returned.",
      inputSchema: { type: "object", properties: { league: { type: "string" }, slot: { type: "string" }, options: { type: "object" }, limit: { type: "number" } }, required: ["league", "slot"] },
    },
    {
      name: "pob2_trade_band",
      description: "Turn PoB2's weighted trade query into the 4-20 band: tighten the price cap until 4-20 listings remain, then report the 4th-cheapest lot (the band ceiling) and the median, with the trade search link. Prices are converted from the dated poe.ninja snapshot. Requires a loaded build and a trade session. Limits: it prices listings, it does not simulate each listing in PoB (use lua_simulate for that).",
      inputSchema: {
        type: "object",
        properties: {
          league: { type: "string", description: "Exact league name from get_leagues." },
          slot: { type: "string", description: "Equipped slot, e.g. 'Helmet', 'Ring 1', 'Weapon 1'." },
          cap_div: { type: "number", description: "Budget cap in divine (default 10)." },
          options: { type: "object", description: "Optional overrides passed to PoB2's TradeQueryGenerator." },
          limit: { type: "number", description: "Listings to fetch (max 20)." },
        },
        required: ["league", "slot"],
      },
    },
    {
      name: "pob2_price_item",
      description: "Price a concrete item text as a 4-20 band: uniques by name, rares by base plus PoB2's weighted stats, with the 4th-cheapest lot and median. Requires a loaded build and a trade session. Limits: rare explicit rolls are not converted into exact stat filters, so this prices a similar base, not the identical item.",
      inputSchema: {
        type: "object",
        properties: {
          league: { type: "string", description: "Exact league name from get_leagues." },
          slot: { type: "string", description: "Equipment slot the item goes in, e.g. 'Helmet'." },
          item_text: { type: "string", description: "Full item text in PoB/in-game copy format." },
          cap_div: { type: "number", description: "Budget cap in divine (default 10)." },
          options: { type: "object", description: "Optional overrides for PoB2's TradeQueryGenerator." },
          limit: { type: "number", description: "Listings to fetch (max 20)." },
        },
        required: ["league", "slot", "item_text"],
      },
    },
    {
      name: "pob2_craft_base",
      description: "Find rare bases with an open prefix/suffix for a deterministic bench craft: applies rarity, ilvl, empty-affix and optional key-mod filters, then returns priced listings. This is the search half of tools/trade/craft_base.mjs. Limits: it does NOT check bench legality, bench cost, affix groups or that the finished item is legal; verify those before crafting.",
      inputSchema: {
        type: "object",
        properties: {
          league: { type: "string", description: "Exact league name from get_leagues." },
          base: { type: "string", description: "Exact base name, e.g. 'Expert Vaal Cuirass'." },
          cap_div: { type: "number", description: "Budget cap in divine (default 10)." },
          open: { type: "string", enum: ["prefix", "suffix", "any"], description: "Which affix slot must be open (default any)." },
          ilvl: { type: "number", description: "Minimum item level (default 80)." },
          key_mods: {
            type: "array",
            description: "Optional required stats: [{id, min}] using trade2 stat ids.",
            items: { type: "object", properties: { id: { type: "string" }, min: { type: "number" } }, required: ["id"] },
          },
          limit: { type: "number", description: "Listings to fetch (max 20)." },
        },
        required: ["league", "base"],
      },
    },
    {
      name: "search_trade_items",
      truncatable: true,
      description: "Search the Path of Exile 2 trade site (trade2) for items with filters. Returns matching items with prices in their listed currency plus a conversion into the poe.ninja primary currency. PoE2 has no gem links; min_links is rejected. Default limit is 5 items. REQUIRES: POE_TRADE_ENABLED=true.",
      inputSchema: {
        type: "object",
        properties: {
          league: {
            type: "string",
            description: "EXACT league name as specified by user (e.g., 'Standard', 'Settlers', 'Keepers', 'Hardcore'). Use get_leagues to see available leagues. Do not substitute or change the league name.",
          },
          item_name: {
            type: "string",
            description: "Specific item name to search for (e.g., 'Headhunter', 'Taste of Hate')",
          },
          item_type: {
            type: "string",
            description: "Base item type (e.g., 'Corsair Sword', 'Astral Plate')",
          },
          min_price: {
            type: "number",
            description: "Minimum price in the specified currency",
          },
          max_price: {
            type: "number",
            description: "Maximum price in the specified currency",
          },
          price_currency: {
            type: "string",
            description: "Optional price currency id (e.g. 'exalted', 'divine', 'chaos'). Omit for Exalted Orb Equivalent (trade2's default). 'chaos' means Chaos Orb, not Exalted.",
          },
          item_rarity: {
            type: "string",
            description: "Item rarity filter: 'unique', 'rare', 'magic', 'normal'",
          },
          min_links: {
            type: "number",
            description: "PoE2 has no gem links; this field is rejected. Use support-gem filters instead.",
          },
          corrupted: {
            type: "boolean",
            description: "Filter by corruption status (true/false/undefined for any)",
          },
          identified: {
            type: "boolean",
            description: "Filter by identification status",
          },
          online_status: {
            type: "string",
            enum: ["available", "online", "onlineleague", "securable", "any"],
            description: "Online-status filter (default: 'available'). Use 'securable' to restrict to instant-buyout listings from currently-online sellers (i.e. a click-and-buy result).",
          },
          mods: {
            type: "array",
            items: {
              type: "object",
              properties: {
                stat_id: { type: "string" },
                min: { type: "number" },
                max: { type: "number" },
              },
              required: ["stat_id"],
            },
            description: "List of stat filters with min/max values",
          },
          limit: {
            type: "number",
            description: "Maximum results (default: 5, max: 10)",
          },
        },
        required: ["league"],
      },
    },
    {
      name: "get_item_price",
      description: "Quick price check for a specific item by name. Returns current market price and recent sales. REQUIRES: POE_TRADE_ENABLED environment variable set to true. IMPORTANT: Use the EXACT league name the user specifies.",
      inputSchema: {
        type: "object",
        properties: {
          item_name: {
            type: "string",
            description: "Name of the item to price check",
          },
          league: {
            type: "string",
            description: "EXACT league name as specified by user",
          },
          item_type: {
            type: "string",
            description: "Item base type for more accurate results (optional)",
          },
          rarity: {
            type: "string",
            description: "Item rarity: 'unique', 'rare', 'magic', 'normal' (optional)",
            enum: ["unique", "rare", "magic", "normal"],
          },
        },
        required: ["item_name"],
      },
    },
    {
      name: "get_leagues",
      description: "Get list of currently active Path of Exile 2 leagues from trade2 (realm poe2). Use this to find the exact league name before searching trade or prices. REQUIRES: POE_TRADE_ENABLED=true.",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "search_stats",
      description: "Search the PoE2 trade2 stat feed for stat/mod IDs to use in trade searches. Returns the exact trade id, for example pseudo.pseudo_total_life, rune.stat_3299347043. REQUIRES: POE_TRADE_ENABLED=true.",
      inputSchema: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Search query for stat names (e.g., 'life', 'fire resistance')",
          },
          limit: {
            type: "number",
            description: "Maximum results to return (default: 10)",
          },
        },
        required: ["query"],
      },
    },
    {
      name: "compare_trade_items",
      truncatable: true,
      description: "Compare trade listings side by side with DPS/defense calculations. Takes listing ids from a prior search_trade_items result. REQUIRES: POE_TRADE_ENABLED environment variable set to true.",
      inputSchema: {
        type: "object",
        properties: {
          item_ids: {
            type: "array",
            items: { type: "string" },
            description: "Listing ids to compare, from a prior search_trade_items result",
          },
          search_id: {
            type: "string",
            description: "The search id from the same search_trade_items result. Provides the query context expected by the trade fetch endpoint.",
          },
          build_context: {
            type: "object",
            description: "Optional build needs for context-aware scoring",
            properties: {
              life_needed: { type: "number" },
              es_needed: { type: "number" },
              dps_target: { type: "number" },
              fire_resist_needed: { type: "number" },
              cold_resist_needed: { type: "number" },
              lightning_resist_needed: { type: "number" },
            },
          },
        },
        required: ["item_ids"],
      },
    },
    {
      name: "find_resistance_gear",
      truncatable: true,
      description: "Find trade listings that efficiently cover elemental or chaos resistance gaps within a per-item and total budget. REQUIRES: POE_TRADE_ENABLED=true.",
      inputSchema: {
        type: "object",
        properties: {
          league: { type: "string", description: "Exact league name; use get_leagues when needed." },
          fire_resist_needed: { type: "number", description: "Additional fire resistance needed (default: 0)." },
          cold_resist_needed: { type: "number", description: "Additional cold resistance needed (default: 0)." },
          lightning_resist_needed: { type: "number", description: "Additional lightning resistance needed (default: 0)." },
          chaos_resist_needed: { type: "number", description: "Additional chaos resistance needed (default: 0)." },
          max_price_per_item: { type: "number", description: "Maximum price for a single item (default: 50)." },
          total_budget: { type: "number", description: "Maximum combined budget (default: 200)." },
          currency: { type: "string", description: "Budget currency (default: chaos)." },
          slots: { type: "array", items: { type: "string" }, description: "Optional slots to search, such as Ring 1, Belt, Boots, or Gloves." },
          limit: { type: "number", description: "Maximum recommendations (default: 8)." },
        },
        required: ["league"],
      },
    },
    {
      name: "search_cluster_jewels",
      truncatable: true,
      description: "Search for cluster jewels with specific enchants and notables. REQUIRES: POE_TRADE_ENABLED environment variable set to true.",
      inputSchema: {
        type: "object",
        properties: {
          league: {
            type: "string",
            description: "EXACT league name as specified by user",
          },
          jewel_size: {
            type: "string",
            description: "Cluster jewel size: 'large', 'medium', or 'small'",
            enum: ["large", "medium", "small"],
          },
          enchant: {
            type: "string",
            description: "Enchant modifier name (e.g., 'Added Small Passive Skills grant: 10% increased Fire Damage')",
          },
          notables: {
            type: "array",
            items: { type: "string" },
            description: "Notable passives to search for (e.g., ['Doryani\\'s Lesson', 'Prismatic Heart'])",
          },
          max_price: {
            type: "number",
            description: "Maximum price in Chaos Orbs",
          },
          limit: {
            type: "number",
            description: "Maximum results to return (default: 5)",
          },
        },
        required: ["league", "jewel_size"],
      },
    },
    {
      name: "generate_shopping_list",
      truncatable: true,
      description: "PoE2: build a shopping list from the loaded build's needs and real trade2 lots. Each priced slot (up to 3 per call; the rest are deferred to respect trade2 rate limits) gets a 4-20-lot band with the 4th-cheapest price, a median and a search link; prices are converted to Exalted/chaos/divine with the dated rates_poe2.json snapshot. Requires POE_TRADE_ENABLED=true and a POE_SESSION_ID; no price is guessed when the band or currency is unknown.",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Build to generate shopping list for",
          },
          league: {
            type: "string",
            description: "EXACT league name as specified by user",
          },
          budget_tier: {
            type: "string",
            description: "Budget tier for recommendations (default: 'medium')",
            enum: ["budget", "medium", "endgame"],
          },
        },
        required: ["build_name", "league"],
      },
    },
  ];
}

/**
 * Get build goals/diagnostics tool schemas (require Lua bridge, no Trade API dependency)
 */
export function getBuildGoalsToolSchemas(): ToolSchema[] {
  return [
    {
      name: "get_build_issues",
      truncatable: true,
      description: "Quick issue scan: uncapped resistances, low life, over-reserved mana, incomplete spell suppression. Lighter than validate_build. Use this for a fast check; use validate_build when you want full analysis including flask immunities and damage scaling. Do NOT call both.",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "get_passive_upgrades",
      truncatable: true,
      description: "Find the best unallocated notable passives to pick up next, ranked by their actual stat impact. Uses calcWith to simulate each candidate and scores by relative DPS/EHP gain.",
      inputSchema: {
        type: "object",
        properties: {
          focus: {
            type: "string",
            description: "What to optimize for (default: 'both')",
            enum: ["dps", "defence", "both"],
          },
          max_results: {
            type: "number",
            description: "Maximum number of upgrade suggestions to return (default: 10)",
          },
        },
      },
    },
    {
      name: "suggest_masteries",
      truncatable: true,
      description: "Evaluate the effects available on allocated mastery nodes against the live PoB build and rank the strongest DPS and defence choices. Requires a loaded build.",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "find_best_anointment",
      truncatable: true,
      description: "Rank anointable notables for an equipped Amulet or anointable Belt using upstream PoB's non-destructive live stat simulation. Requires a loaded build with the selected item equipped.",
      inputSchema: { type: "object", properties: { slot: { type: "string", enum: ["Amulet", "Belt"] }, focus: { type: "string", enum: ["dps", "defence", "both"] }, max_results: { type: "number" } }, required: ["slot"] },
    },
    {
      name: "generate_weighted_trade_query",
      description: "PoE2: not supported yet (Plan 3). Returns notSupported with the reason; PoB2 has no PoE2 stat-weight generator yet.",
      inputSchema: { type: "object", properties: { slot: { type: "string", description: "Equipment slot, e.g. 'Amulet', 'Ring 1', 'Body Armour', 'Weapon 1'" }, league: { type: "string", description: "Exact league name for the trade-site link (optional)" }, options: { type: "object" } }, required: ["slot"] },
    },
    {
      name: "analyze_build_cluster_jewels",
      truncatable: true,
      description: "Analyze the cluster jewels currently equipped in the build, evaluate which notables synergize with the build archetype, and flag wasted notables",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "analyze_cluster_jewels",
      description: "Analyze the cluster jewels in a saved build file: jewel size, passive count, and allocated notables. Reads the build XML directly — does not require the Lua bridge or Trade API.",
      inputSchema: {
        type: "object",
        properties: {
          build_name: {
            type: "string",
            description: "Build file to analyze (e.g., 'MyBuild.xml')",
          },
        },
        required: ["build_name"],
      },
    },
    {
      name: "suggest_watchers_eye",
      description: "Recommend valuable Watcher's Eye jewel mods based on the build's active auras, ranked by tier (S/A/B) with best combo suggestions",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "check_boss_readiness",
      description: "PoE2: report a boss's derived HP and the loaded build's time to kill. Boss names come from the client boss tables (e.g. 'Jamanra, the Abomination', 'Count Geonor', 'Doryani, Royal Thaumaturge', 'Olroth, Origin of the Fall', 'The King in the Mists'); HP = DefaultMonsterStats(areaLevel).life x LifeMultiplier. Boss skill damage is not in the client tables and is reported as not modelled.",
      inputSchema: {
        type: "object",
        properties: {
          boss: {
            type: "string",
            description: "PoE2 boss name from the client tables, e.g. 'Jamanra, the Abomination' or 'Count Geonor'",
          },
        },
        required: ["boss"],
      },
    },
    {
      name: "suggest_crafting",
      description: "PoE2: not supported yet (Plan 3). Returns notSupported with the reason; the advisor's price model and base data are still PoE1.",
      inputSchema: {
        type: "object",
        properties: {
          slot: {
            type: "string",
            description: "Gear slot: helmet, chest, gloves, boots, weapon, offhand, ring, amulet, belt",
            enum: ["helmet", "chest", "gloves", "boots", "weapon", "offhand", "ring", "amulet", "belt"],
          },
          base: {
            type: "string",
            description: "Base item type (e.g. 'Hubris Circlet'). Auto-detected from equipped item if a build is loaded.",
          },
          desired_mods: {
            type: "array",
            items: { type: "string" },
            description: "List of desired mod descriptions (e.g. ['maximum life', 'cold resistance', 'spell damage'])",
          },
          budget: {
            type: "string",
            enum: ["low", "medium", "high"],
            description: "Crafting budget: low (<50c), medium (50-500c), high (500c+)",
          },
          ilvl: {
            type: "number",
            description: "Item level — determines which mod tiers are reachable. 84+ for top tiers on most bases.",
          },
          league: {
            type: "string",
            description: "League name for currency prices (default: Standard)",
          },
        },
        required: ["slot"],
      },
    },
  ];
}

/**
 * Get poe.ninja API tool schemas
 */
export function getPoeNinjaToolSchemas(): ToolSchema[] {
  return [
    {
      name: "get_currency_rates",
      description: "Get current PoE2 currency exchange rates from poe.ninja. Rates are quoted as units per 1 primary currency (the feed names its primary; it is Divine in the current league data). The feed publishes one rate per currency, not a bid/ask spread. REQUIRES nothing beyond network access.",
      inputSchema: {
        type: "object",
        properties: {
          league: {
            type: "string",
            description: "EXACT league name as specified by user (e.g., 'Standard', 'Settlers', 'Keepers', 'Hardcore'). Do not substitute or change this value.",
          },
        },
        required: ["league"],
      },
    },
    {
      name: "find_arbitrage",
      description: "PoE2: not supported. The poe.ninja PoE2 exchange publishes a single rate per currency (no bid/ask spread), so a round trip is 1.0 by construction. Returns notSupported with the reason.",
      inputSchema: {
        type: "object",
        properties: {
          league: {
            type: "string",
            description: "EXACT league name as specified by user (e.g., 'Standard', 'Settlers', 'Keepers', 'Hardcore'). Do not substitute or change this value.",
          },
          min_profit_percent: {
            type: "number",
            description: "Minimum profit percentage to show (default: 1.0). Lower values find more opportunities but with smaller profits.",
          },
        },
        required: ["league"],
      },
    },
    {
      name: "calculate_trading_profit",
      description: "Calculate the profit/loss from a specific trading chain using poe.ninja's PoE2 single-rate quotes. This is a rate conversion, not an executable spread. Use the EXACT league name the user specifies.",
      inputSchema: {
        type: "object",
        properties: {
          league: {
            type: "string",
            description: "EXACT league name as specified by user (e.g., 'Standard', 'Settlers', 'Keepers', 'Hardcore'). Do not substitute or change this value.",
          },
          currency_chain: {
            type: "array",
            description: "Array of currency names in trading order (e.g., ['Divine Orb', 'Chaos Orb', 'Exalted Orb', 'Divine Orb'])",
            items: {
              type: "string",
            },
          },
          start_amount: {
            type: "number",
            description: "Amount of first currency to start with (default: 1)",
          },
        },
        required: ["league", "currency_chain"],
      },
    },
  ];
}

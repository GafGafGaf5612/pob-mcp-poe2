// GENERATED FILE — do not edit by hand.
// Produced by scripts/generate-item-format.mjs from Path of Building's
// src/Classes/Item.lua (PoB 0.26.0).
//
// Regenerate after updating the PoB checkout:  node scripts/generate-item-format.mjs
// A diff here is usually a metadata key coming or going with a league mechanic;
// see src/services/itemParser.ts.

/** Path of Building version these tables were derived from. */
export const POB_VERSION = "0.26.0";

/** Metadata keys PoB recognises on a `Key: value` item line. */
export const SPEC_KEYS: readonly string[] = [
  "Allow Duplicate Variants",
  "Armour",
  "Attacks per Second",
  "Base Type Id",
  "Base Variant",
  "Block chance",
  "Catalyst",
  "CatalystQuality",
  "Chance to Block",
  "Chaos Damage",
  "Charm Slots",
  "Class:",
  "Cluster Jewel Node Count",
  "Cluster Jewel Skill",
  "Cold Damage",
  "Crafted",
  "Critical Hit Chance",
  "Critical Hit Range",
  "Elemental Damage",
  "Energy Shield",
  "Evasion",
  "Evasion Rating",
  "Fire Damage",
  "Has Alt Variant",
  "Has Alt Variant Five",
  "Has Alt Variant Four",
  "Has Alt Variant Three",
  "Has Alt Variant Two",
  "Has Variants",
  "Implicit",
  "Implicits",
  "Item Level",
  "League",
  "Level",
  "LevelReq",
  "Lightning Damage",
  "Limited to",
  "Note",
  "Physical Damage",
  "Prefix",
  "Quality",
  "Radius",
  "Reload Time",
  "Requires",
  "Requires Class",
  "Requires Level",
  "Rune",
  "Runic Ward",
  "Selected Alt Variant",
  "Selected Alt Variant Five",
  "Selected Alt Variant Four",
  "Selected Alt Variant Three",
  "Selected Alt Variant Two",
  "Selected Base Variant",
  "Selected Variant",
  "Selected Variant Group",
  "Selected Variants",
  "Selected Version",
  "Sockets",
  "Source",
  "Spirit",
  "Suffix",
  "Talisman Tier",
  "Unique ID",
  "Unreleased",
  "Upgrade",
  "Variant",
  "Version",
  "Ward",
  "Weapon Range"
];

/**
 * Metadata keys PoB matches by pattern rather than equality, as regex sources.
 * `lua` is kept alongside so a diff points back at the line in Item.lua.
 */
export const SPEC_KEY_PATTERNS: readonly { lua: string; regex: string }[] = [
  {
    lua: "Quality %(%a+ Modifiers%)",
    regex: "Quality \\([A-Za-z]+ Modifiers\\)"
  },
  {
    lua: "Quality %([%a%s]+ Modifiers%)",
    regex: "Quality \\([A-Za-z\\s]+ Modifiers\\)"
  }
];

/** Keys understood inside a `{key:value}` mod-line prefix. */
export const MOD_LINE_TAGS: readonly string[] = [
  "base",
  "corruptedRange",
  "group",
  "range",
  "tags",
  "variant",
  "version"
];

/** Boolean `{flag}` markers on a mod line. */
export const LINE_FLAGS: readonly string[] = [
  "crafted",
  "custom",
  "desecrated",
  "disabled",
  "enchant",
  "fractured",
  "implicit",
  "mutated",
  "prefix",
  "rune",
  "suffix",
  "unscalable"
];

/**
 * Catalyst item names, as written to `Catalyst: X` in a saved build.
 * Indexed in step with CATALYST_DESCRIPTORS and CATALYST_TAGS.
 */
export const CATALYST_NAMES: readonly string[] = [
  "Flesh",
  "Neural",
  "Carapace",
  "Uul-Netol's",
  "Xoph's",
  "Tul's",
  "Esh's",
  "Chayula's",
  "Reaver",
  "Sibilant",
  "Skittering",
  "Adaptive",
  "Necrotic"
];

/**
 * Catalyst mod-group wording, as the game writes it in
 * `Quality (Attribute Modifiers): +20%`. Parallel to CATALYST_NAMES.
 */
export const CATALYST_DESCRIPTORS: readonly string[] = [
  "Life",
  "Mana",
  "Defence",
  "Physical",
  "Fire",
  "Cold",
  "Lightning",
  "Chaos",
  "Attack",
  "Caster",
  "Speed",
  "Attribute",
  "Minion"
];

/** Mod tags each catalyst scales, parallel to CATALYST_DESCRIPTORS. */
export const CATALYST_TAGS: readonly (readonly string[])[] = [
  [
    "life"
  ],
  [
    "mana"
  ],
  [
    "defences",
    "armour",
    "evasion",
    "energyshield"
  ],
  [
    "physical"
  ],
  [
    "fire"
  ],
  [
    "cold"
  ],
  [
    "lightning"
  ],
  [
    "chaos"
  ],
  [
    "attack"
  ],
  [
    "caster"
  ],
  [
    "speed"
  ],
  [
    "attribute"
  ],
  [
    "minion"
  ]
];

/** Whole-line flags such as `Corrupted`, mapped to the property they set. */
export const STANDALONE_FLAGS: readonly (readonly [string, string])[] = [
  [
    "Sanctified",
    "sanctified"
  ],
  [
    "Mirrored",
    "mirrored"
  ],
  [
    "Corrupted",
    "corrupted"
  ],
  [
    "Twice Corrupted",
    "corrupted"
  ]
];

/**
 * Opening words of the line a timeless jewel stores its seed in. The seed is the
 * first number after the phrase; the conqueror is the last word on the line.
 */
export const TIMELESS_SEED_PHRASES: readonly string[] = [
  "Bathed in the blood of",
  "Carved to glorify",
  "Commanded leadership over",
  "Commissioned",
  "Denoted service of"
];

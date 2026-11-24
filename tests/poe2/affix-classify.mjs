// PoE2 affix classification: explicit mods from ModItem.lua, no bench crafts.
import assert from "node:assert/strict";
import { join } from "node:path";

process.env.POB_GAME = "poe2";
process.env.POB2_ROOT ??= join(process.env.APPDATA ?? "", "Path of Building Community (PoE2)");

const { handleClassifyItemAffixes } = await import("../../build/handlers/affixHandlers.js");
const response = await handleClassifyItemAffixes({ mod_lines: ["+160 to maximum Life"] });
const text = response.content?.[0]?.text ?? "";

assert.match(text, /Prefix "Fecund" \(IncreasedLife\)/, text);
assert.match(text, /Minimum item level: 65/, text);
assert.match(text, /Prefixes: 1\/3 \(2 open\)/, text);
console.log("PASS affix: classify a PoE2 life prefix");

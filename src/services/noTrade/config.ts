/**
 * Runtime config for the no-trade mode.
 *
 * Loaded from `tools/data/noTrade/*.json` with `findDataDir()`, the same
 * resolver `loadPoe2Data` uses, so `tsc` output does not need to copy JSON.
 * The lists stay data files (with `sources`) rather than code constants.
 */
import fs from "node:fs";
import path from "node:path";
import { findDataDir } from "./data.js";
import type { NoTradePolicy } from "./policy.js";
import type { UniqueExclusions } from "./uniquePolicy.js";

export class NoTradeConfigError extends Error {}

function read<T>(name: string): T {
  const file = path.join(findDataDir(), "noTrade", name);
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch (error) {
    throw new NoTradeConfigError(
      `cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export function loadNoTradePolicy(): NoTradePolicy {
  return read<NoTradePolicy>("policy.json");
}

export function loadUniqueExclusions(): UniqueExclusions {
  return read<UniqueExclusions>("unique-exclusions.json");
}

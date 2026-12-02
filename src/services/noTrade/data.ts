/**
 * PoE2 data dumps for the no-trade mode.
 *
 * `tools/data/*.poe2.json` are generated from the installed PoB2 by
 * `scripts/generate-poe2-data.mjs`; `poe2-data.manifest.json` records the
 * sha256 of every output. Loading verifies those hashes first, so a stale or
 * hand-edited dump fails loudly instead of producing a plausible item.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface BaseRecord {
  type: string;
  quality?: number;
  socketLimit?: number;
  tags: string[];
  implicit?: string;
  implicitModTypes?: string[][];
  weapon?: Record<string, number>;
  armour?: Record<string, number>;
  req?: { level?: number; str?: number; dex?: number; int?: number };
  subType?: string;
  hidden?: boolean;
}

export interface ModRecord {
  lines: string[];
  type: string;
  affix: string;
  level: number;
  group: string;
  statOrder: number[];
  weightKey: string[];
  weightVal: number[];
  modTags: string[];
  tradeHashes?: Record<string, string[]>;
}

export interface EssenceRecord {
  name: string;
  type: string;
  tierLevel: number;
  lines: string[];
  mods: Record<string, string>;
}

export interface RuneRecord {
  type: string;
  isSocketBound: boolean;
  rank: number[];
  lines: string[];
  statOrder: number[];
}

export interface Poe2Data {
  bases: Record<string, BaseRecord>;
  mods: Record<string, ModRecord>;
  essences: Record<string, EssenceRecord>;
  runes: Record<string, Record<string, RuneRecord>>;
  uniques: Record<string, string[]>;
}

export class Poe2DataError extends Error {}

const DEFAULT_DIR_ENV = "POB_DATA_DIR";

/**
 * Locate `tools/data` without `import.meta` (the jest build is CommonJS).
 * Walks up from the launcher path and from the working directory, so both
 * `run-pob-mcp.mjs` (repo root) and `node build/index.js` resolve the same dir.
 */
export function findDataDir(
  starts: string[] = [path.dirname(process.argv[1] ?? ""), process.cwd()],
): string {
  const fromEnv = process.env[DEFAULT_DIR_ENV];
  if (fromEnv) {
    const resolved = path.resolve(fromEnv);
    if (fs.existsSync(path.join(resolved, DATA_FILES.bases))) return resolved;
    throw new Poe2DataError(`${DEFAULT_DIR_ENV}=${resolved} has no ${DATA_FILES.bases}`);
  }
  for (const start of starts) {
    let dir = path.resolve(start);
    for (;;) {
      const candidate = path.join(dir, "tools", "data");
      if (fs.existsSync(path.join(candidate, DATA_FILES.bases))) return candidate;
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  throw new Poe2DataError(
    `tools/data not found from ${starts.join(", ")}; set ${DEFAULT_DIR_ENV} to the directory with ${DATA_FILES.bases}`,
  );
}

const DATA_FILES = {
  bases: "bases_poe2.json",
  mods: "mods_poe2.json",
  uniques: "uniques_poe2.json",
} as const;

interface ManifestOutput {
  sha256?: string;
  bytes?: number;
}

interface Manifest {
  outputs?: Record<string, ManifestOutput>;
}

interface CacheEntry {
  mtimeMs: number;
  size: number;
  value: unknown;
}

const jsonCache = new Map<string, CacheEntry>();

function readJson<T>(file: string): T {
  const resolved = path.resolve(file);
  const stat = fs.statSync(resolved);
  const cached = jsonCache.get(resolved);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    return cached.value as T;
  }
  const value = JSON.parse(fs.readFileSync(resolved, "utf8")) as T;
  jsonCache.set(resolved, { mtimeMs: stat.mtimeMs, size: stat.size, value });
  return value;
}

function verifyHash(file: string, expected: string | undefined, manifestPath: string): void {
  if (!expected) {
    throw new Poe2DataError(
      `${path.basename(file)} has no sha256 in ${manifestPath}; regenerate the dump`,
    );
  }
  const actual = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  if (actual !== expected) {
    throw new Poe2DataError(
      `manifest sha256 mismatch for ${path.basename(file)} (manifest ${manifestPath}): ` +
        `expected ${expected}, got ${actual}`,
    );
  }
}

export async function loadPoe2Data(
  options: { dataDir?: string; manifest?: string } = {},
): Promise<Poe2Data> {
  const dir = path.resolve(options.dataDir ?? findDataDir());
  const manifestPath = path.resolve(options.manifest ?? path.join(dir, "poe2-data.manifest.json"));
  const manifest = readJson<Manifest>(manifestPath);

  const paths = Object.fromEntries(
    Object.entries(DATA_FILES).map(([key, name]) => [key, path.join(dir, name)]),
  ) as Record<keyof typeof DATA_FILES, string>;

  for (const [key, name] of Object.entries(DATA_FILES)) {
    verifyHash(paths[key as keyof typeof DATA_FILES], manifest.outputs?.[name]?.sha256, manifestPath);
  }

  const bases = readJson<Record<string, BaseRecord>>(paths.bases);
  const rawMods = readJson<{
    ModItem?: Record<string, ModRecord>;
    Essence?: Record<string, EssenceRecord>;
    ModRunes?: Record<string, Record<string, RuneRecord>>;
  }>(paths.mods);
  const uniques = readJson<Record<string, string[]>>(paths.uniques);

  return {
    bases,
    mods: rawMods.ModItem ?? {},
    essences: rawMods.Essence ?? {},
    runes: rawMods.ModRunes ?? {},
    uniques,
  };
}

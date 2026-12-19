import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type PoE2LayoutKind = "release" | "checkout";

export interface PoE2Layout {
  kind: PoE2LayoutKind;
  /** PoB2 base directory (the Lua process cwd). */
  root: string;
  /** Directory containing Launch.lua. */
  src: string;
  luaPath: string[];
  luaCPath: string[];
  wrapper: string;
  version: string | null;
}

const REQUIRED_POB2_VERSION = "0.26.0";

const exists = (p: string): boolean => {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
};

function defaultPob2Root(): string {
  if (process.env.POB2_ROOT) return process.env.POB2_ROOT;
  if (process.env.POB_PATH) return process.env.POB_PATH;

  const home = os.homedir();
  if (process.platform === "win32") {
    return path.join(process.env.APPDATA ?? path.join(home, "AppData", "Roaming"), "Path of Building Community (PoE2)");
  }
  if (process.platform === "darwin") {
    return path.join(home, "Library", "Application Support", "Path of Building Community (PoE2)");
  }
  return path.join(home, ".local", "share", "Path of Building Community (PoE2)");
}

export function readPob2Version(root: string): string | null {
  try {
    const manifest = fs.readFileSync(path.join(root, "manifest.xml"), "utf8");
    return manifest.match(/Version number="([^"]+)"/)?.[1] ?? null;
  } catch {
    return null;
  }
}

function repoWrapper(): string {
  // Repo-owned file: resolve from the repo. The shipped entry sets POB_REPO_ROOT
  // (an MCP client launches the server with an arbitrary cwd); under the CJS
  // test transform __dirname is available. The cwd fallback is accepted only
  // when the wrapper is actually there, so a wrong cwd fails loudly.
  if (process.env.POB_REPO_ROOT) {
    return path.join(process.env.POB_REPO_ROOT, "lua", "headless_pob2.lua");
  }
  if (typeof __dirname !== "undefined") {
    return path.join(__dirname, "..", "..", "lua", "headless_pob2.lua");
  }
  const fromCwd = path.join(process.cwd(), "lua", "headless_pob2.lua");
  if (exists(fromCwd)) return fromCwd;
  throw new Error("Cannot locate the repo-owned PoB2 wrapper: set POB_REPO_ROOT");
}

export function resolvePoE2Layout(explicitRoot?: string): PoE2Layout {
  const given = explicitRoot ?? defaultPob2Root();
  if (!given) throw new Error("PoB2 root is not configured (set POB2_ROOT)");

  const absolute = path.resolve(given);
  const isCheckout =
    path.basename(absolute) === "src" ||
    (exists(path.join(absolute, "..", "runtime")) && !exists(path.join(absolute, "Launch.lua")));

  if (isCheckout) {
    const src = absolute;
    const root = path.dirname(src);
    const runtime = path.join(root, "runtime");
    const luaDir = path.join(runtime, "lua");
    return {
      kind: "checkout",
      root,
      src,
      luaPath: [path.join(luaDir, "?.lua"), path.join(luaDir, "?", "init.lua")],
      luaCPath: [path.join(runtime, "?.dll"), path.join(runtime, "?.so"), path.join(runtime, "?.dylib")],
      wrapper: repoWrapper(),
      version: readPob2Version(src),
    };
  }

  if (!exists(path.join(absolute, "Launch.lua")) || !exists(path.join(absolute, "Modules"))) {
    throw new Error(`Not a Path of Building PoE2 install (Launch.lua/Modules missing): ${absolute}`);
  }

  return {
    kind: "release",
    root: absolute,
    src: absolute,
    luaPath: [path.join(absolute, "lua", "?.lua"), path.join(absolute, "lua", "?", "init.lua")],
    luaCPath: [path.join(absolute, "?.dll")],
    wrapper: repoWrapper(),
    version: readPob2Version(absolute),
  };
}

export function assertPob2Version(layout: PoE2Layout, required = REQUIRED_POB2_VERSION): void {
  if (process.env.POB2_ALLOW_VERSION_MISMATCH === "true") return;
  if (layout.version === required) return;
  throw new Error(
    `Expected PoB2 ${required} at ${layout.root}, found ${layout.version ?? "missing"}. ` +
      "Update the install or set POB2_ALLOW_VERSION_MISMATCH=true.",
  );
}

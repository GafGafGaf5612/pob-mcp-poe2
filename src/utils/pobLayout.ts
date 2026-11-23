import fs from "fs";
import os from "os";
import path from "path";
import { resolvePoE2Layout, assertPob2Version } from "./pob2Environment.js";

/** Where the Lua engine lives and how to reach its modules. */
interface PoBLayout {
  kind: "checkout" | "macos-app" | "poe2-release" | "poe2-checkout";
  game: "poe1" | "poe2";
  /** Base directory for env vars (PoB2 root, or the PoE1 checkout base). */
  root?: string;
  /** PoB2 manifest version, when the layout is PoE2. */
  version?: string | null;
  /** The repo-owned bridge entry for PoE2, or the PoE1 HeadlessWrapper. */
  wrapper?: string;
  /** Directory holding HeadlessWrapper.lua; the cwd for the Lua process. */
  src: string;
  luaPath: string[];
  luaCPath: string[];
}

const exists = (p: string): boolean => {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
};

function appBundleCandidates(): string[] {
  const home = os.homedir();
  return [
    "/Applications/Path of Building.app",
    "/Applications/PathOfBuilding.app",
    path.join(home, "Applications", "Path of Building.app"),
    path.join(home, "Applications", "PathOfBuilding.app"),
  ];
}

/** A bundle only counts if it carries the pure-Lua modules. */
function findAppBundle(): string | null {
  return appBundleCandidates().find((b) => exists(path.join(b, "Contents", "Resources", "lua"))) ?? null;
}

/** The launcher's updater keeps the Application Support copy current, so prefer it. */
function macAppSrcCandidates(bundle: string): string[] {
  return [
    path.join(os.homedir(), "Library", "Application Support", "PathOfBuildingMac", "src"),
    path.join(bundle, "Contents", "Resources", "src"),
  ];
}

const stripSrc = (p: string): string =>
  p.endsWith(`${path.sep}src`) || p.endsWith("/src") ? p.slice(0, -4) : p;

function checkoutLayout(src: string): PoBLayout {
  const base = stripSrc(src);
  const runtime = path.join(base, "runtime");
  const runtimeLua = path.join(runtime, "lua");
  const luaRocks = path.join(os.homedir(), ".luarocks", "lib", "lua", "5.1");
  const ext = process.platform === "win32" ? "dll" : "so";

  return {
    kind: "checkout",
    game: "poe1",
    wrapper: path.join(src, "HeadlessWrapper.lua"),
    src,
    luaPath: [path.join(runtimeLua, "?.lua"), path.join(runtimeLua, "?", "init.lua")],
    // runtime/ first so a checkout's own modules win over luarocks
    luaCPath: [path.join(runtime, `?.${ext}`), path.join(luaRocks, `?.${ext}`)],
  };
}

function macAppLayout(bundle: string, src: string): PoBLayout {
  const lua = path.join(bundle, "Contents", "Resources", "lua");
  const macos = path.join(bundle, "Contents", "MacOS");

  return {
    kind: "macos-app",
    game: "poe1",
    wrapper: path.join(src, "HeadlessWrapper.lua"),
    src,
    // sha1 is a directory module, hence the ?/init.lua entry
    luaPath: [path.join(lua, "?.lua"), path.join(lua, "?", "init.lua")],
    // the bundle ships .dylib rather than .so
    luaCPath: [path.join(macos, "?.dylib")],
  };
}

/**
 * An explicit src wins, treated as a checkout unless it has no sibling runtime/ and an
 * app is installed. Otherwise prefer an installed app: no setup, and always the same
 * PoB the user runs.
 */
export function resolvePoBLayout(explicitSrc?: string): PoBLayout {
  const bundle = process.platform === "darwin" ? findAppBundle() : null;

  if (explicitSrc) {
    return !exists(path.join(stripSrc(explicitSrc), "runtime")) && bundle
      ? macAppLayout(bundle, explicitSrc)
      : checkoutLayout(explicitSrc);
  }

  if (bundle) {
    const src = macAppSrcCandidates(bundle).find((s) => exists(path.join(s, "HeadlessWrapper.lua")));
    if (src) return macAppLayout(bundle, src);
  }

  return checkoutLayout(path.join(os.homedir(), "Projects", "PathOfBuilding", "src"));
}

/** The PoB this server is configured to use: POB_PATH, else the installed app. */
export const resolveConfiguredPoBLayout = (): PoBLayout => {
  if ((process.env.POB_GAME ?? "poe2") === "poe2") {
    const layout = resolvePoE2Layout(process.env.POB2_ROOT || process.env.POB_PATH);
    assertPob2Version(layout);
    return {
      kind: layout.kind === "release" ? "poe2-release" : "poe2-checkout",
      game: "poe2",
      root: layout.root,
      version: layout.version,
      wrapper: layout.wrapper,
      src: layout.src,
      luaPath: layout.luaPath,
      luaCPath: layout.luaCPath,
    };
  }
  const layout = resolvePoBLayout(process.env.POB_PATH || process.env.POB_FORK_PATH);
  return { ...layout, game: "poe1", root: stripSrc(layout.src) };
};

/** Where the installed PoB actually writes builds. */
export function defaultBuildsDirectory(): string {
  const home = os.homedir();
  // Game default must match resolveConfiguredPoBLayout, which defaults to PoE2.
  if ((process.env.POB_GAME ?? "poe2") === "poe2") {
    return process.platform === "darwin"
      ? path.join(home, "Library", "Application Support", "Path of Building Community (PoE2)", "Builds")
      : path.join(home, "Documents", "Path of Building (PoE2)", "Builds");
  }
  if (process.platform !== "darwin") {
    return path.join(home, "Documents", "Path of Building", "Builds");
  }
  // current port uses Application Support; the older Qt port used ~/Path of Building
  const appSupport = path.join(home, "Library", "Application Support", "Path of Building", "Builds");
  const legacy = path.join(home, "Path of Building", "Builds");
  if (exists(appSupport)) return appSupport;
  return exists(legacy) ? legacy : appSupport;
}

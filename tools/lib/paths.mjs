// Shared paths for every tool in ~/pob-mcp/tools (works on macOS and Windows).
//   bn(file)      PoB build name for the MCP server: a build file given relative to the current folder (or absolute) -> its path relative
//                 to the server's POB_DIRECTORY (~/pob-mcp/builds). Run tools from the task folder: `node ../../tools/sim/map_run2.mjs x.xml`.
//   data(name)    a shared data file in tools/data; verifies data/manifest.json first (stale -> throws).
//   dataOut(name) the same path without the freshness check, for the generator that writes it.
//   rates()       currency rates: rates.json of the current task folder (dated), else tools/data/rates.json.
//   taskDir()     the current folder relative to the builds root (for messages / file names).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { verifyData } from "./freshness.mjs";
export const TOOLS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ROOT = path.resolve(TOOLS, "..");
const mcp = JSON.parse(fs.readFileSync(path.join(ROOT, ".mcp.json"), "utf8"));
export const BUILDS = path.resolve(ROOT, (mcp.mcpServers.pob.env || {}).POB_DIRECTORY || "builds");
export const dataOut = (name) => path.join(TOOLS, "data", name);
export const data = (name) => {
  verifyData(name);
  return dataOut(name);
};
export const readData = (name) => JSON.parse(fs.readFileSync(data(name), "utf8"));
export function bn(file) {
  const abs = path.resolve(process.cwd(), String(file));
  const rel = path.relative(BUILDS, abs);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) throw new Error(`${file}: the build must be inside ${BUILDS} (the MCP server only sees that folder)`);
  return rel.split(path.sep).join("/");
}
export const taskDir = () => path.relative(BUILDS, process.cwd()).split(path.sep).join("/");
export function rates() {
  if (fs.existsSync("rates.json")) {
    const file = "rates.json";
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    const days = (Date.now() - fs.statSync(file).mtimeMs) / 86400000;
    if (days > 7 && process.env.POB_DATA_QUIET !== "1") {
      console.warn(`[data] ${file} in the task folder is ${days.toFixed(1)} days old (${new Date(fs.statSync(file).mtimeMs).toISOString().slice(0, 10)}); trade prices may be off — refresh it or use tools/data/rates.json`);
    }
    return parsed;
  }
  return JSON.parse(fs.readFileSync(data("rates.json"), "utf8"));
}

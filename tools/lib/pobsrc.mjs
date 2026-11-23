// Shared paths for PoB game data (Windows/macOS). POB_PATH comes from .mcp.json.
import fs from "node:fs";
import path from "node:path";

const cfg = JSON.parse(fs.readFileSync(new URL("../../.mcp.json", import.meta.url), "utf8"));
const env = cfg.mcpServers?.pob?.env ?? {};
const fallback = path.join(process.env.HOME || process.env.USERPROFILE || "", "Library/Application Support/PathOfBuildingMac/src");
export const POB_SRC = path.resolve(process.env.POB_PATH || process.env.POB_SRC || env.POB_PATH || fallback);
export const pobSrc = (...parts) => path.join(POB_SRC, ...parts);
export const hasPobSrc = () => fs.existsSync(POB_SRC);

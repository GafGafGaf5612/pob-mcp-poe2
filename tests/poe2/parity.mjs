// 113-tool parity gate: every advertised MCP tool must answer, either with a
// result or with an explicit `notSupported:` reason. The heavy lifting lives in
// tools/poe2/tool-parity.mjs so it can also be run by hand with --list.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const run = spawnSync(process.execPath, [resolve("tools/poe2/tool-parity.mjs"), ...process.argv.slice(2)], {
  stdio: "inherit",
});

if (run.error) throw run.error;
process.exit(run.status ?? 1);

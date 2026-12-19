/**
 * Name of the throwaway build the Lua bridge loads to prove HeadlessWrapper came
 * up. It is not user work, so guards that protect unsaved builds must not mistake
 * it for one.
 *
 * Kept in its own module so guards can import it without pulling in the bridge
 * lifecycle (which uses `import.meta` and cannot load under the CommonJS tests).
 */
export const BOOTSTRAP_BUILD_NAME = 'Init Test';

/**
 * The throwaway build the Lua bridge loads to prove the engine came up.
 * PoE2 uses the PathOfBuilding2 root and the current tree (1_0 since game 1.0);
 * PoE1 keeps its legacy form.
 */
export function bootstrapBuildXml(game: "poe2" | "poe1" = "poe2", level = 1): string {
  if (game === "poe2") {
    return `<?xml version="1.0" encoding="UTF-8"?><PathOfBuilding2><Build level="${level}" targetVersion="1_0" className="Ranger"/></PathOfBuilding2>`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?><PathOfBuilding><Build level="${level}" targetVersion="3_0" className="Witch"/></PathOfBuilding>`;
}

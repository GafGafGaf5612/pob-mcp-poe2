-- Dump PoB2's PoE2 gem table into JSON for scripts/generate-gems05.mjs.
-- usage: luajit dump-gems05.lua <Gems.lua> <out.json>
local gemsPath, outPath = arg[1], arg[2]
if not gemsPath or not outPath then error("usage: dump-gems05.lua <Gems.lua> <out.json>") end
package.path = (os.getenv("POB2_ROOT") or "") .. "/lua/?.lua;" .. (os.getenv("POB2_ROOT") or "") .. "/runtime/lua/?.lua;" .. (os.getenv("POB2_ROOT") or "") .. "/../runtime/lua/?.lua;" .. package.path
local dkjson = require("dkjson")

local gems = dofile(gemsPath)
local out = {}
for id, gem in pairs(gems) do
  local tags = {}
  for tag, enabled in pairs(gem.tags or {}) do
    if enabled then table.insert(tags, tag) end
  end
  table.sort(tags)
  out[id] = {
    name = gem.name,
    gameId = gem.gameId,
    variantId = gem.variantId,
    gemType = gem.gemType,
    gemFamily = gem.gemFamily,
    tagString = gem.tagString,
    tags = tags,
    reqStr = gem.reqStr,
    reqDex = gem.reqDex,
    reqInt = gem.reqInt,
    tier = gem.Tier,
    naturalMaxLevel = gem.naturalMaxLevel,
  }
end
local text = dkjson.encode(out)
local file = assert(io.open(outPath, "wb"))
file:write(text)
file:close()
print("gems=" .. tostring(#text))

-- Dump PoB2's 0_5 passive tree into JSON for scripts/generate-tree05.mjs.
-- usage: luajit dump-tree05.lua <tree.lua> <out.json> <pob2-root>
local treePath, outPath, root = arg[1], arg[2], arg[3]
if not treePath or not outPath or not root then
  error("usage: dump-tree05.lua <tree.lua> <out.json> <pob2-root>")
end
package.path = root .. "/lua/?.lua;" .. root .. "/lua/?/init.lua;" .. root .. "/runtime/lua/?.lua;" .. root .. "/runtime/lua/?/init.lua;" .. root .. "/../runtime/lua/?.lua;" .. root .. "/../runtime/lua/?/init.lua;" .. package.path
local dkjson = require("dkjson")

local tree = dofile(treePath)
local out = { nodes = {}, classes = {}, groups = {} }

for id, node in pairs(tree.nodes or {}) do
  out.nodes[tostring(id)] = {
    id = tonumber(id),
    name = node.name,
    stats = node.stats,
    connections = node.connections,
    group = node.group,
    orbit = node.orbit,
    orbitIndex = node.orbitIndex,
    isNotable = node.isNotable == true,
    isKeystone = node.isKeystone == true,
    isJewelSocket = node.isJewelSocket == true,
    isAscendancyStart = node.isAscendancyStart == true,
    isMultipleChoice = node.isMultipleChoice == true,
    isMultipleChoiceOption = node.isMultipleChoiceOption == true,
    isOnlyImage = node.isOnlyImage == true,
    isFreeAllocate = node.isFreeAllocate == true,
    isAttribute = node.isAttribute == true,
    options = node.options,
    isGrantedPassive = node.isGrantedPassive == true,
    ascendancyName = node.ascendancyName,
    classesStart = node.classesStart,
    recipe = node.recipe,
    skill = node.skill,
  }
end

for id, class in pairs(tree.classes or {}) do
  local ascendancies = {}
  for i, ascendancy in ipairs(class.ascendancies or {}) do
    ascendancies[i] = {
      id = ascendancy.id,
      name = ascendancy.name,
      internalId = ascendancy.internalId,
    }
  end
  out.classes[tostring(id)] = {
    id = tonumber(id),
    name = class.name,
    integerId = class.integerId,
    base_str = class["base_str"],
    base_dex = class["base_dex"],
    base_int = class["base_int"],
    ascendancies = ascendancies,
  }
end

for id, group in pairs(tree.groups or {}) do
  out.groups[tostring(id)] = { x = group.x, y = group.y }
end

local text = dkjson.encode(out)
local file = assert(io.open(outPath, "wb"))
file:write(text)
file:close()
print("nodes=" .. tostring(#text))

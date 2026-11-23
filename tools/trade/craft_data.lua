-- Dump the PoB 3.30 data the craft-base CLI needs, without starting PoB itself:
--   luajit craft_data.lua <POB_SRC> <base name> <ilvl>
-- Output: { baseTags, bench, exalt, groups }
--   bench  = Data/ModMaster.lua rows (type/group/level/lines/types)
--   exalt  = Data/ModExplicit.lua rows eligible for the base tags and ilvl, with spawn weight
--   groups = normalized mod line -> group/type, from both files (for legality checks)
-- No network, no build, no writes.

local POB_SRC = assert(arg[1], "POB_SRC")
local baseName = assert(arg[2], "base name")
local ilvl = tonumber(arg[3]) or 86

local function readModule(rel)
  local path = POB_SRC .. "/" .. rel
  local f = io.open(path, "r")
  if not f then return nil end
  f:close()
  return dofile(path)
end

local function linesOf(mod)
  local out = {}
  for i = 1, #mod do out[#out + 1] = mod[i] end
  return out
end

local function copyTypes(types)
  local out = {}
  for k, v in pairs(types or {}) do if v then out[k] = true end end
  return out
end

local function norm(s)
  s = s:gsub("%[([^%]]*)|([^%]]*)%]", "%2")
  s = s:gsub("%[([^%]]*)%]", "%1")
  s = s:lower()
  s = s:gsub("%-?%d+%.?%d*", "#")
  s = s:gsub("#+", "#")
  s = s:gsub("[%+%%%,%s%(%)]", "")
  return s
end

-- tiny JSON encoder (no dkjson dependency: works with any PoB layout)
local function esc(s)
  s = tostring(s):gsub("\\", "\\\\"):gsub('"', '\\"'):gsub("\n", "\\n"):gsub("\r", "\\r"):gsub("\t", "\\t")
  return '"' .. s .. '"'
end
local function enc(v)
  local t = type(v)
  if t == "nil" then return "null" end
  if t == "boolean" or t == "number" then return tostring(v) end
  if t == "string" then return esc(v) end
  if t ~= "table" then return esc(v) end
  local n = #v
  if n > 0 then
    local a = {}
    for i = 1, n do a[#a + 1] = enc(v[i]) end
    return "[" .. table.concat(a, ",") .. "]"
  end
  local keys = {}
  for k in pairs(v) do keys[#keys + 1] = k end
  table.sort(keys, function(a, b) return tostring(a) < tostring(b) end)
  local a = {}
  for _, k in ipairs(keys) do a[#a + 1] = esc(k) .. ":" .. enc(v[k]) end
  return "{" .. table.concat(a, ",") .. "}"
end

-- Base tags: Bases/*.lua return a function(itemBases); call it with a fresh table.
local base = nil
local baseFiles = { "amulet", "axe", "belt", "body", "boots", "bow", "claw", "dagger", "fishing", "flask", "gloves", "graft", "helmet", "jewel", "mace", "quiver", "ring", "shield", "staff", "sword", "tincture", "wand", "wickerman" }
for _, file in ipairs(baseFiles) do
  local fn = readModule("Data/Bases/" .. file .. ".lua")
  if type(fn) == "function" then
    local bases = {}
    local ok = pcall(fn, bases)
    if ok and bases[baseName] then base = bases[baseName]; break end
  end
end
if not base then
  io.stderr:write("base not found: " .. baseName .. "\n")
  os.exit(2)
end

local baseTags = {}
for tag, on in pairs(base.tags or {}) do if on then baseTags[#baseTags + 1] = tag end end
table.sort(baseTags)
local tagSet = {}
for _, tag in ipairs(baseTags) do tagSet[tag] = true end

-- Bench mods (all; the CLI filters by slot/type/level/group).
local master = readModule("Data/ModMaster.lua") or {}
local bench = {}
for _, mod in ipairs(master) do
  if mod.type == "Prefix" or mod.type == "Suffix" then
    bench[#bench + 1] = {
      group = mod.group,
      type = mod.type,
      level = mod.level or 0,
      lines = linesOf(mod),
      types = copyTypes(mod.types),
    }
  end
end

-- Generic explicit pool for exalt odds, with the same first-matching-tag rule as
-- PoB Item:GetModSpawnWeight (Item.lua:1767-1778). Influence tags are not added:
-- the CLI marks influenced listings as "exalt odds not modelled".
local explicit = readModule("Data/ModExplicit.lua") or {}
local exalt = {}
local groups = {}
local trade = {}
local function addGroups(mod)
  for _, line in ipairs(linesOf(mod)) do
    local n = norm(line)
    if n ~= "" then
      groups[#groups + 1] = { n = n, g = mod.group, t = mod.type }
    end
  end
end
for id, mod in pairs(explicit) do
  if mod.type == "Prefix" or mod.type == "Suffix" then
    addGroups(mod)
    for h in pairs(mod.tradeHashes or {}) do
      trade[#trade + 1] = {
        h = h,
        g = mod.group,
        t = mod.type,
        level = mod.level or 0,
        affix = mod.affix or "",
        text = linesOf(mod),
      }
    end
    if (mod.level or 0) <= ilvl then
      local weight = 0
      for i, key in ipairs(mod.weightKey or {}) do
        if tagSet[key] then weight = mod.weightVal[i]; break end
      end
      for i, key in ipairs(mod.weightMultiplierKey or {}) do
        if tagSet[key] then weight = weight * mod.weightMultiplierVal[i] / 100; break end
      end
      if weight > 0 then
        exalt[#exalt + 1] = {
          id = id,
          group = mod.group,
          type = mod.type,
          level = mod.level or 0,
          weight = weight,
          lines = linesOf(mod),
        }
      end
    end
  end
end
for _, mod in ipairs(master) do
  if mod.type == "Prefix" or mod.type == "Suffix" then addGroups(mod) end
end

print(enc({
  base = baseName,
  ilvl = ilvl,
  baseTags = baseTags,
  bench = bench,
  exalt = exalt,
  groups = groups,
  trade = trade,
}))

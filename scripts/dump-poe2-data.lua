-- Dump PoB2's PoE2 item data into deterministic JSON.
--
--   luajit dump-poe2-data.lua <bases|uniques|mods> <out.json> <pobRoot> <file...>
--
-- Keys are sorted, arrays are marked explicitly where an empty table would be
-- ambiguous, so the output is byte-stable across runs (the generator --check
-- compares bytes).
local mode, outPath, root = arg[1], arg[2], arg[3]
if not mode or not outPath or not root then
  error("usage: dump-poe2-data.lua <bases|uniques|mods> <out.json> <pobRoot> <file...>")
end
local files = {}
for i = 4, #arg do files[#files + 1] = arg[i] end
if #files == 0 then error("no input files") end

local ARRAY_MT = { __json = "array" }
local OBJECT_MT = { __json = "object" }
local function asArray(t) return setmetatable(t or {}, ARRAY_MT) end
local function asObject(t) return setmetatable(t or {}, OBJECT_MT) end

local function quote(value)
  local out = value:gsub("\\", "\\\\"):gsub('"', '\\"')
  out = out:gsub("%c", function(char)
    if char == "\n" then return "\\n" end
    if char == "\r" then return "\\r" end
    if char == "\t" then return "\\t" end
    return string.format("\\u%04x", char:byte())
  end)
  return '"' .. out .. '"'
end

local function isArray(value)
  local count = 0
  for key in pairs(value) do
    if type(key) ~= "number" then return false end
    count = count + 1
  end
  return count > 0 and #value == count
end

local encode
encode = function(value)
  local kind = type(value)
  if value == nil then return "null" end
  if kind == "boolean" then return value and "true" or "false" end
  if kind == "number" then
    if value ~= value or value == math.huge or value == -math.huge then return "null" end
    return tostring(value)
  end
  if kind == "string" then return quote(value) end
  if kind ~= "table" then error("cannot encode " .. kind) end

  local mt = getmetatable(value)
  local marker = mt and mt.__json
  if marker == "object" or (marker == nil and not isArray(value)) then
    local keys = {}
    for key in pairs(value) do keys[#keys + 1] = key end
    table.sort(keys, function(a, b) return tostring(a) < tostring(b) end)
    local parts = {}
    for _, key in ipairs(keys) do
      parts[#parts + 1] = quote(tostring(key)) .. ":" .. encode(value[key])
    end
    return "{" .. table.concat(parts, ",") .. "}"
  end

  local parts = {}
  for i = 1, #value do parts[i] = encode(value[i]) end
  return "[" .. table.concat(parts, ",") .. "]"
end

local function basename(path)
  return (path:match("([^/\\]+)%.lua$") or path)
end

local function dumpBases()
  local itemBases = {}
  for _, file in ipairs(files) do
    local chunk = assert(loadfile(file))
    -- 0.24.0 base files wrap their body in `return function(itemBases) ... end`;
    -- older releases assigned through `local itemBases = ...` directly.
    local result = chunk(itemBases)
    if type(result) == "function" then result(itemBases) end
  end
  local count = 0
  -- 0.25.0 keys Data/Bases entries by metadata id and carries the display name
  -- in `base.name`; older releases keyed by name. Normalize to name keys so the
  -- server's base lookups (craft, no-trade gear) stay stable.
  local byName = {}
  local keys = {}
  for key in pairs(itemBases) do keys[#keys + 1] = key end
  table.sort(keys, function(a, b) return tostring(a) < tostring(b) end)
  for _, key in ipairs(keys) do
    local base = itemBases[key]
    count = count + 1
    byName[base.name or key] = base
  end
  itemBases = byName
  count = 0
  for _, base in pairs(itemBases) do
    count = count + 1
    if base.tags then
      local tags = {}
      for tag, enabled in pairs(base.tags) do
        if enabled then tags[#tags + 1] = tag end
      end
      table.sort(tags)
      base.tags = asArray(tags)
    end
    if base.implicitModTypes then base.implicitModTypes = asArray(base.implicitModTypes) end
    if base.req then base.req = asObject(base.req) end
  end
  return asObject(itemBases), "bases=" .. tostring(count)
end

local function dumpUniques()
  local out = {}
  local blocks = 0
  for _, file in ipairs(files) do
    local chunk = assert(loadfile(file))
    local texts = chunk() or {}
    out[basename(file) .. ".lua"] = asArray(texts)
    blocks = blocks + #texts
  end
  return asObject(out), "uniques=" .. tostring(#files) .. "/" .. tostring(blocks)
end

local function normalizeMod(mod)
  local lines = asArray({})
  for i = 1, #mod do lines[i] = mod[i] end
  local entry = asObject({ lines = lines })
  for key, value in pairs(mod) do
    if type(key) ~= "number" then entry[key] = value end
  end
  if entry.tradeHashes then
    local hashes = asObject({})
    for hash, text in pairs(entry.tradeHashes) do hashes[tostring(hash)] = text end
    entry.tradeHashes = hashes
  end
  for _, field in ipairs({ "statOrder", "weightKey", "weightVal", "modTags" }) do
    if entry[field] then entry[field] = asArray(entry[field]) end
  end
  return entry
end

local function dumpMods()
  local out = {}
  local count = 0
  for _, file in ipairs(files) do
    local name = basename(file)
    local mods = assert(loadfile(file))() or {}
    local entries = {}
    if name == "ModRunes" then
      -- Runes are nested by item and then by slot; each slot is a mod entry.
      for runeName, slots in pairs(mods) do
        local slotMap = asObject({})
        for slot, mod in pairs(slots) do
          slotMap[slot] = normalizeMod(mod)
          count = count + 1
        end
        entries[runeName] = slotMap
      end
    else
      for id, mod in pairs(mods) do
        entries[id] = normalizeMod(mod)
        count = count + 1
      end
    end
    out[name] = asObject(entries)
  end
  return asObject(out), "mods=" .. tostring(count)
end

local result, summary
if mode == "bases" then
  result, summary = dumpBases()
elseif mode == "uniques" then
  result, summary = dumpUniques()
elseif mode == "mods" then
  result, summary = dumpMods()
else
  error("unknown mode " .. mode)
end

local file = assert(io.open(outPath, "wb"))
file:write(encode(result))
file:close()
print(summary)

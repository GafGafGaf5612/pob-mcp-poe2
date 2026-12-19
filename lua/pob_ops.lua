-- Thin wrappers around PoB headless objects for programmatic operations

local Compat = ...

local M = {}

-- PoB's own config option table is the only authoritative list of valid config
-- vars and their types. Deriving from it means new upstream options work here
-- without a code change; a hand-maintained allowlist silently drifts instead.
local configVarIndex
local function getConfigVarIndex()
  if configVarIndex then return configVarIndex end
  local ok, varList = pcall(LoadModule, "Modules/ConfigOptions")
  if not ok or type(varList) ~= 'table' then return nil end
  configVarIndex = {}
  for _, varData in ipairs(varList) do
    if varData.var then
      configVarIndex[varData.var] = varData
    end
  end
  return configVarIndex
end

-- Coerce an incoming JSON value to what PoB's control for this var would store.
-- Returns value, err.
local function coerceConfigValue(varData, value)
  local t = varData.type
  if t == 'check' then
    if type(value) == 'boolean' then return value end
    if value == 'true' or value == 1 then return true end
    if value == 'false' or value == 0 then return false end
    return nil, 'expected boolean'
  elseif t == 'count' or t == 'countAllowZero' or t == 'integer' or t == 'float' then
    local n = tonumber(value)
    if not n then return nil, 'expected number' end
    return n
  elseif t == 'list' then
    -- Accept either the stored val or the human-facing label.
    for _, entry in ipairs(varData.list or {}) do
      if entry.val == value or tostring(entry.val) == tostring(value) then return entry.val end
      if entry.label and tostring(entry.label):lower() == tostring(value):lower() then return entry.val end
    end
    return nil, 'not a valid option for this list'
  end
  -- Unknown control type: store as-is rather than refusing.
  return value
end

-- Human-facing label for a stored config value, so callers see "Kill all"
-- rather than the raw "None" that PoB stores for the bandit quest.
function M.config_value_label(var, value)
  local index = getConfigVarIndex()
  local varData = index and index[var]
  if not varData or varData.type ~= 'list' then return nil end
  for _, entry in ipairs(varData.list or {}) do
    if entry.val == value or tostring(entry.val) == tostring(value) then return entry.label end
  end
  return nil
end

-- Upstream's PassiveSpec:ImportFromNodeList gained a leading className
-- parameter (9 params incl. self, up from 8). Detect which signature the
-- loaded checkout has so both old and current PoB versions work.
--
-- ImportFromNodeList also refuses to allocate a Mastery node that has no
-- effect selected in the `mastery` table, silently dropping it instead. Every
-- tree-mutation entry point (set_tree, update_tree_delta) funnels through
-- here, so the merge lives at this chokepoint: the spec's current selections
-- are merged underneath whatever the caller supplies, and caller-supplied
-- ids/effects are coerced to numbers. That way the invariant holds for every
-- caller, present and future, instead of each one having to re-implement it.
function M.import_from_node_list(spec, classId, ascendId, secondaryId, nodes, overrides, mastery, treeVersion, weaponSets)
  -- ImportFromNodeList replaces spec.hashOverrides wholesale. Those overrides are the
  -- build's tattoos and runegrafts, so passing {} quietly strips them on every tree
  -- edit (a build with 19 of them lost 7% DPS and 29% EHP on an identity re-import).
  -- PoB's own undo path passes a copy of the current overrides; so do we. Consequence:
  -- an empty `overrides` means "keep the build's", not "clear them".
  if (overrides == nil or next(overrides) == nil) and spec.hashOverrides then
    overrides = {}
    for id, override in pairs(spec.hashOverrides) do overrides[id] = override end
  end
  -- Cluster-jewel nodes (ids >= 65536) are re-allocated on every import from
  -- spec.allocExtendedNodes, so a removed cluster node silently came back (and the
  -- tree ended up a point over budget). Keep only the cluster nodes the caller asked
  -- for. get_tree / lua_get_tree include allocated cluster nodes, so round trips and
  -- update_tree_delta keep them; a caller that sends only base-tree ids drops them.
  if type(spec.allocExtendedNodes) == 'table' and type(nodes) == 'table' then
    local wanted = {}
    for _, id in ipairs(nodes) do wanted[tonumber(id)] = true end
    local keep = {}
    for _, id in ipairs(spec.allocExtendedNodes) do
      if wanted[tonumber(id)] then table.insert(keep, id) end
    end
    spec.allocExtendedNodes = keep
  end
  local mergedMastery = {}
  for k, v in pairs(spec.masterySelections or {}) do mergedMastery[k] = v end
  if type(mastery) == 'table' then
    for nodeId, effectId in pairs(mastery) do
      mergedMastery[tonumber(nodeId) or nodeId] = tonumber(effectId) or effectId
    end
  end

  local info = debug and debug.getinfo and debug.getinfo(spec.ImportFromNodeList, 'u')
  if info and info.nparams and info.nparams >= 10 then
    -- PoE2: ImportFromNodeList(className, classId, ascendClassId,
    -- secondaryAscendClassId, hashList, weaponSets, hashOverrides,
    -- masteryEffects, treeVersion).
    return spec:ImportFromNodeList(nil, classId, ascendId, secondaryId, nodes, weaponSets or {}, overrides or {}, mergedMastery, treeVersion)
  end
  if info and info.nparams and info.nparams >= 9 then
    return spec:ImportFromNodeList(nil, classId, ascendId, secondaryId, nodes, overrides or {}, mergedMastery, treeVersion)
  end
  return spec:ImportFromNodeList(classId, ascendId, secondaryId, nodes, overrides or {}, mergedMastery, treeVersion)
end

local MIN_PLAYER_LEVEL = 1
local MAX_PLAYER_LEVEL = 100
local NUM_FLASK_SLOTS = 2
local NUM_CHARM_SLOTS = 3
local MAX_ITEM_TEXT_LENGTH = 10240  -- 10KB

function M.get_main_output()
  if not build or not build.calcsTab then
    return nil, "build not initialized"
  end
  if build.calcsTab.BuildOutput then
    build.calcsTab:BuildOutput()
  end
  local output = build.calcsTab and build.calcsTab.mainOutput or nil
  if not output then
    return nil, "no output available"
  end
  return output
end

-- PoB colour codes are display-only: "^8" for grey, "^xRRGGBB" for literal.
local function stripColourCodes(text)
  if type(text) ~= 'string' then return text end
  return (text:gsub('%^[xX]%x%x%x%x%x%x', ''):gsub('%^%d', ''))
end

local function leadingNumber(text)
  return tonumber(tostring(stripColourCodes(text)):match('%-?%d+%.?%d*') or '')
end

-- PoB only *applies* a non-damaging ailment to the enemy when the source is
-- guaranteed (a ShockBase/Override/Minimum mod) or when the player has filled
-- in the matching "Effect of X" config. A chance-to-shock skill produces
-- neither, so output.CurrentShock stays 0 and every downstream number silently
-- ignores the ailment. The magnitude the skill would actually inflict is
-- computed in CalcOffence, but only into the CALCS-mode breakdown table, never
-- into output. Read it back out so callers can see both halves.
--
-- breakdown[<Ailment>DPS].rowList is an effect-by-enemy-threshold curve. The
-- one row whose threshold carries a colour-coded tag is the enemy currently
-- configured; the rest are reference points.
local function readAilmentBreakdown(breakdown, ailment)
  local rows = breakdown and breakdown[ailment .. 'DPS'] and breakdown[ailment .. 'DPS'].rowList
  if type(rows) ~= 'table' then return nil, nil end
  local table_, atConfiguredEnemy = {}, nil
  for _, row in ipairs(rows) do
    local threshold = leadingNumber(row.thresh)
    local effect = leadingNumber(row.effect)
    if threshold and effect then
      local isConfiguredEnemy = type(row.thresh) == 'string' and row.thresh:find('%^') ~= nil
      table_[#table_ + 1] = {
        ailmentThreshold = threshold,
        effect = effect,
        note = stripColourCodes(row.effect):match('%((.-)%)'),
        isConfiguredEnemy = isConfiguredEnemy or nil,
      }
      if isConfiguredEnemy then atConfiguredEnemy = effect end
    end
  end
  if #table_ == 0 then return nil, nil end
  return table_, atConfiguredEnemy
end

-- PoB names the enemy-ailment config vars five different ways
-- (conditionShockEffect but conditionEnemyChilledEffect but
-- conditionScorchedEffect...), so guessing them from the ailment name is wrong
-- for most of them. Derive both vars from the option list itself: the effect
-- control is a 'count' gated on the enemy condition it belongs to, and that
-- gate names the ailment.
local ailmentConfigIndex
local function getAilmentConfigIndex()
  if ailmentConfigIndex then return ailmentConfigIndex end
  ailmentConfigIndex = {}
  local ok, varList = pcall(LoadModule, "Modules/ConfigOptions")
  if not ok or type(varList) ~= 'table' then return ailmentConfigIndex end
  for _, varData in ipairs(varList) do
    local gate = varData.var and varData.type == 'count' and varData.ifOption
    local suffix = type(gate) == 'string' and gate:match('^conditionEnemy(%a+)$')
    -- More than one count control hangs off the same gate (ShockStacks shares
    -- conditionEnemyShocked with the effect field), so match the label too.
    local isEffectControl = suffix
      and stripColourCodes(varData.label or ''):match('^Effect of') ~= nil
    if isEffectControl then
      -- "Shocked" -> Shock, "Scorched" -> Scorch, "Brittle" -> Brittle.
      -- Longest match wins so a future ailment cannot shadow a shorter name.
      local best
      for name in pairs((data and data.nonDamagingAilment) or {}) do
        if suffix:sub(1, #name) == name and (not best or #name > #best) then best = name end
      end
      if best then
        ailmentConfigIndex[best] = { effectVar = varData.var, enabledVar = gate }
      end
    end
  end
  return ailmentConfigIndex
end

function M.get_ailments()
  local output, err = M.get_main_output()
  if not output then return nil, err end
  local configInput = build.configTab and build.configTab.input or {}
  local configIndex = getAilmentConfigIndex()
  -- BuildOutput populates two environments; the breakdown only exists in the
  -- CALCS-mode one, and get_main_output hands back the MAIN-mode output.
  local env = build.calcsTab.calcsEnv
  local breakdown = env and env.player and env.player.breakdown or nil

  -- Freeze is the one non-damaging ailment measured in seconds rather than as
  -- an effect magnitude, and CalcPerform's ailment loop skips it for that
  -- reason. It is also the only entry with no default magnitude, so filter on
  -- the data rather than hardcoding a list that would drift.
  local names = {}
  for name, ailment in pairs((data and data.nonDamagingAilment) or {}) do
    if ailment.default ~= nil then names[#names + 1] = name end
  end
  table.sort(names)

  local result = {}
  for _, name in ipairs(names) do
    local chanceOnHit = tonumber(output[name .. 'ChanceOnHit']) or 0
    local chanceOnCrit = tonumber(output[name .. 'ChanceOnCrit']) or 0
    if chanceOnHit > 0 or chanceOnCrit > 0 or (tonumber(output['Current' .. name]) or 0) > 0 then
      local thresholdTable, calculated = readAilmentBreakdown(breakdown, name)
      local applied = tonumber(output['Current' .. name]) or 0
      -- Below the game's minimum the ailment does not land at all, so a small
      -- calculatedEffect must not be read as "a small amount of shock".
      local minimum = data.nonDamagingAilment[name].min
      local config = configIndex[name] or {}
      result[#result + 1] = {
        name = name,
        chanceOnHit = chanceOnHit,
        chanceOnCrit = chanceOnCrit,
        effectMod = tonumber(output[name .. 'EffectMod']),
        duration = tonumber(output[name .. 'Duration']),
        minimumEffect = minimum,
        maximumEffect = tonumber(output['Maximum' .. name]),
        appliedEffect = applied,
        calculatedEffect = calculated,
        -- Scorch, Brittle and Sap have a minimum of 0, so a zero magnitude
        -- would otherwise read as "lands" and raise a warning about nothing.
        landsOnConfiguredEnemy = (calculated ~= nil and calculated > 0
          and calculated >= (minimum or 0)) or nil,
        creditedInCalc = applied > 0,
        effectConfigVar = config.effectVar,
        enabledConfigVar = config.enabledVar,
        enabledOnEnemy = config.enabledVar ~= nil
          and configInput[config.enabledVar] == true or nil,
        thresholdTable = thresholdTable,
      }
    end
  end
  return { ailments = result }
end

function M.export_stats(fields)
  local output, err = M.get_main_output()
  if not output then
    return nil, err
  end
  -- Callers that pass no field list get this set, so it has to answer "how is
  -- this build doing" on both axes. Damage was missing entirely, which made
  -- every such caller report a build as if it dealt none.
  local wanted = fields or {
    "TotalDPS", "CombinedDPS", "FullDPS", "AverageDamage", "Speed",
    "CritChance", "CritMultiplier",
    "Life", "EnergyShield", "Armour", "Evasion",
    "FireResist", "ColdResist", "LightningResist", "ChaosResist",
    "BlockChance", "SpellBlockChance",
    "LifeRegen", "Mana", "ManaRegen", "ManaUnreserved",
    "Ward", "DodgeChance", "SpellDodgeChance",
    "TotalEHP", "PhysicalDamageReduction",
    "AttackDodgeChance", "EffectiveMovementSpeedMod",
    "SpellSuppressionChance", "LifeLeechGainRate", "ManaLeechGainRate",
    "EnduranceChargesMax", "FrenzyChargesMax", "PowerChargesMax",
    -- PoE2
    "Spirit", "SpiritUnreserved", "DeflectChance", "DeflectionRating",
    "EffectiveBlockChance", "EffectiveSpellBlockChance", "EvadeChance",
  }
  local result = {}
  for _, k in ipairs(wanted) do
    if type(output[k]) ~= 'nil' then
      result[k] = output[k]
    end
  end
  local minionOutput = output.Minion
  if minionOutput and type(minionOutput) == 'table' then
    local minionWanted = {
      "Life", "EnergyShield", "Armour", "Evasion",
      "TotalDPS", "CombinedDPS", "AverageDamage", "Speed",
      "FireResist", "ColdResist", "LightningResist", "ChaosResist",
      "BlockChance", "PhysicalDamageReduction",
    }
    for _, k in ipairs(minionWanted) do
      if type(minionOutput[k]) ~= 'nil' then
        result["Minion" .. k] = minionOutput[k]
      end
    end
  end
  result._meta = result._meta or {}
  local treeVersion = build and ((build.spec and build.spec.treeVersion) or build.targetVersion)
  if treeVersion then
    result._meta.treeVersion = tostring(treeVersion)
  end
  if build and build.characterLevel then
    result._meta.level = tonumber(build.characterLevel)
  end
  if build and build.buildName then
    result._meta.buildName = tostring(build.buildName)
  end
  return result
end

-- Every finite numeric stat PoB computed for the main skill, unfiltered.
-- export_stats serves a curated list; this is the escape hatch for a stat that
-- list never carried. NaN and +-inf are dropped because json.encode rejects them
-- and one bad value would otherwise cost the caller the whole response.
local function numericStats(tbl)
  local out = {}
  for k, v in pairs(tbl) do
    if type(k) == 'string' and type(v) == 'number' and v == v and v ~= math.huge and v ~= -math.huge then
      out[k] = v
    end
  end
  return out
end

function M.export_full_stats()
  local output, err = M.get_main_output()
  if not output then return nil, err end

  local result = numericStats(output)

  -- output.SkillDPS is a list of { name, dps, count, ... } rows, one per skill
  -- the calc breaks out for full DPS.
  if type(output.SkillDPS) == 'table' then
    local skills = {}
    for _, row in ipairs(output.SkillDPS) do
      if type(row) == 'table' and type(row.dps) == 'number' and row.dps == row.dps and row.dps ~= math.huge then
        table.insert(skills, { name = tostring(row.name), dps = row.dps, count = tonumber(row.count) })
      end
    end
    result._skillDPS = skills
  end

  if type(output.Minion) == 'table' then
    result._minion = numericStats(output.Minion)
  end

  result._meta = {
    treeVersion = build and build.targetVersion and tostring(build.targetVersion) or nil,
    level = build and tonumber(build.characterLevel) or nil,
    buildName = build and build.buildName and tostring(build.buildName) or nil,
  }
  return result
end

local MAX_PARSE_MOD_LINES = 200

local function modLineTexts(modLines, into)
  into = into or {}
  for _, line in ipairs(modLines or {}) do
    if #into >= MAX_PARSE_MOD_LINES then break end
    if type(line) == 'table' and type(line.line) == 'string' then
      table.insert(into, line.line)
    end
  end
  return into
end

-- Dry-run an item through PoB's own parser without touching the build: the item
-- is constructed and its mods built, but never added to itemsTab, so the loaded
-- build, its item list and its undo history are exactly as they were.
function M.parse_item(params)
  if type(params) ~= 'table' or type(params.text) ~= 'string' then
    return nil, 'missing item text'
  end
  if #params.text == 0 then return nil, 'item text cannot be empty' end
  if #params.text > MAX_ITEM_TEXT_LENGTH then
    return nil, string.format('item text too long (max %d bytes)', MAX_ITEM_TEXT_LENGTH)
  end

  local ok, item = pcall(Compat.construct, 'Item', params.text)
  if not ok then return nil, 'invalid item text: ' .. tostring(item) end
  if not item or not item.baseName then
    return nil, 'failed to parse item: no recognised base type'
  end

  local built, buildErr = pcall(function()
    item:NormaliseQuality()
    item:BuildModList()
  end)
  if not built then return nil, 'item mods could not be built: ' .. tostring(buildErr) end

  local crafted, fractured, explicits = {}, {}, {}
  local unparsed = {}
  for _, line in ipairs(item.explicitModLines or {}) do
    if type(line) == 'table' and type(line.line) == 'string' and #explicits + #crafted + #fractured < MAX_PARSE_MOD_LINES then
      if line.crafted then table.insert(crafted, line.line)
      elseif line.fractured then table.insert(fractured, line.line)
      else table.insert(explicits, line.line) end
    end
  end
  -- PoB keeps a line it could not turn into a modifier (typo, wrong wording,
  -- unsupported mod) with `extra` set. Such a line is calculated as nothing.
  for _, group in ipairs({ item.enchantModLines or {}, item.implicitModLines or {}, item.runeModLines or {}, item.explicitModLines or {} }) do
    for _, line in ipairs(group) do
      if type(line) == 'table' and line.extra ~= nil and type(line.line) == 'string' and #unparsed < MAX_PARSE_MOD_LINES then
        table.insert(unparsed, line.line)
      end
    end
  end

  local req = type(item.requirements) == 'table' and item.requirements or {}
  return {
    name = item.name,
    base = item.baseName,
    rarity = item.rarity,
    type = item.type,
    itemLevel = item.itemLevel,
    quality = item.quality,
    corrupted = item.corrupted == true,
    identified = item.identified ~= false,
    implicits = modLineTexts(item.implicitModLines),
    explicits = explicits,
    crafted = crafted,
    fractured = fractured,
    enchants = modLineTexts(item.enchantModLines),
    -- PoE2: socketed runes and the mods they grant (runeModLines is built by
    -- Item:UpdateRunes; implicitModLines does not include them).
    runes = item.runes or {},
    sockets = item.itemSocketCount or 0,
    runeMods = modLineTexts(item.runeModLines),
    unparsed = unparsed,
    requirements = { level = req.level, str = req.str, dex = req.dex, int = req.int },
  }
end

function M.get_tree()
  if not build or not build.spec then
    return nil, "build/spec not initialized"
  end
  local spec = build.spec
  local out = {
    treeVersion = spec.treeVersion,
    classId = tonumber(spec.curClassId) or 0,
    ascendClassId = tonumber(spec.curAscendClassId) or 0,
    secondaryAscendClassId = tonumber(spec.curSecondaryAscendClassId or 0) or 0,
    nodes = {},
    weaponSet1 = {},
    weaponSet2 = {},
    masteryEffects = {},
  }
  for id, _ in pairs(spec.allocNodes or {}) do
    table.insert(out.nodes, id)
    local node = spec.nodes and spec.nodes[id]
    local allocMode = tonumber(node and node.allocMode) or 0
    if allocMode == 1 then
      table.insert(out.weaponSet1, id)
    elseif allocMode == 2 then
      table.insert(out.weaponSet2, id)
    end
  end

  -- PoB2's own accounting (PassiveSpec.lua:992 and Build.lua:1003): common and
  -- weapon-set nodes share one pool, while ascendancy and secondary ascendancy
  -- are separate 8-point pools. The budget is 99 + quest points + ExtraPoints;
  -- QuestRewards.lua sums to 24 in 0.23.1, so the base budget is 123.
  local used, ascUsed, secondaryAscUsed, socketsUsed, weaponSet1Used, weaponSet2Used =
    spec:CountAllocNodes()
  local output = build.calcsTab and build.calcsTab.mainOutput or nil
  if not output and build.calcsTab then
    M.get_main_output()
    output = build.calcsTab.mainOutput
  end
  local extraPoints = tonumber(output and output.ExtraPoints) or 0
  local extraWeaponSetPoints = tonumber(output and output.PassivePointsToWeaponSetPoints) or 0
  local maxWeaponSets = tonumber(build.maxWeaponSets) or 0
  out.pointsUsed = used
  out.commonPointsUsed = used - math.min(weaponSet1Used, weaponSet2Used)
  out.pointsBudget = 99 + maxWeaponSets + extraPoints
  out.maxWeaponSets = maxWeaponSets
  out.extraPoints = extraPoints
  out.extraWeaponSetPoints = extraWeaponSetPoints
  out.weaponSet1Used = weaponSet1Used
  out.weaponSet2Used = weaponSet2Used
  out.weaponSetBudget = maxWeaponSets + extraWeaponSetPoints
  out.ascendancyPointsUsed = ascUsed
  out.secondaryAscendancyPointsUsed = secondaryAscUsed
  out.ascendancyPointsMax = 8
  out.secondaryAscendancyPointsMax = 8
  out.socketsUsed = socketsUsed
  for mastery, effect in pairs(spec.masterySelections or {}) do
    out.masteryEffects[mastery] = effect
  end
  table.sort(out.nodes)
  table.sort(out.weaponSet1)
  table.sort(out.weaponSet2)
  return out
end

-- params: { classId, ascendClassId, secondaryAscendClassId?, nodes:[int], masteryEffects?:{[id]=effect}, treeVersion?, weaponSets?:{1:[int],2:[int]} }
function M.set_tree(params)
  if not build or not build.spec then
    return nil, "build/spec not initialized"
  end
  if type(params) ~= 'table' then
    return nil, "invalid params"
  end
  local classId = tonumber(params.classId or 0) or 0
  local ascendId = tonumber(params.ascendClassId or 0) or 0
  local secondaryId = tonumber(params.secondaryAscendClassId or 0) or 0
  local nodes = {}
  if type(params.nodes) == 'table' then
    for _, v in ipairs(params.nodes) do
      table.insert(nodes, tonumber(v))
    end
  end
  local mastery = params.masteryEffects or {}
  local treeVersion = params.treeVersion
  local setsParam = params.weaponSets
  if setsParam == nil and (params.weaponSet1 or params.weaponSet2) then
    setsParam = { [1] = params.weaponSet1, [2] = params.weaponSet2 }
  end
  local weaponSets = {}
  if type(setsParam) == 'table' then
    for setKey, ids in pairs(setsParam) do
      local setIndex = tonumber(setKey)
      if (setIndex == 1 or setIndex == 2) and type(ids) == 'table' then
        for _, id in ipairs(ids) do
          weaponSets[tonumber(id)] = setIndex
        end
      end
    end
  end
  M.import_from_node_list(build.spec, classId, ascendId, secondaryId, nodes, {}, mastery, treeVersion, weaponSets)
  M.get_main_output()
  return true
end

function M.export_build_xml()
  if not build or not build.SaveDB then
    return nil, 'build not initialized'
  end
  local xml = build:SaveDB('api-export')
  if not xml then return nil, 'failed to compose xml' end
  return xml
end

function M.set_level(level)
  if not build or not build.configTab then
    return nil, 'build/config not initialized'
  end
  local lvl = tonumber(level)
  if not lvl or lvl < MIN_PLAYER_LEVEL or lvl > MAX_PLAYER_LEVEL then
    return nil, string.format('invalid level (must be %d-%d)', MIN_PLAYER_LEVEL, MAX_PLAYER_LEVEL)
  end
  build.characterLevel = lvl
  build.characterLevelAutoMode = false
  if build.configTab and build.configTab.BuildModList then
    build.configTab:BuildModList()
  end
  M.get_main_output()
  return true
end

function M.get_build_info()
  if not build then return nil, 'build not initialized' end
  local info = {
    name = build.buildName,
    level = build.characterLevel,
    className = build.spec and build.spec.curClassName or nil,
    ascendClassName = build.spec and build.spec.curAscendClassName or nil,
    treeVersion = (build.spec and build.spec.treeVersion) or build.targetVersion or nil,
  }
  return info
end

function M.switch_attribute_node(params)
  if not build or not build.spec then return nil, 'build/spec not initialized' end
  params = type(params) == 'table' and params or {}
  local spec = build.spec
  local nodeId = tonumber(params.nodeId or params.node_id)
  local index = tonumber(params.attributeIndex or params.attribute_index or params.index)
  local labels = { 'Strength', 'Dexterity', 'Intelligence' }

  if not nodeId then
    local list = {}
    for id, node in pairs(spec.nodes or {}) do
      if node.isAttribute then
        local allocated = spec.allocNodes and spec.allocNodes[id] and true or false
        local current = nil
        if allocated then
          local override = spec.hashOverrides and spec.hashOverrides[id]
          local chosenName = override and override.name or nil
          if chosenName then
            for i, option in ipairs(node.options or {}) do
              if option and option.name == chosenName then
                current = i
                break
              end
            end
          end
        end
        list[#list + 1] = { nodeId = id, name = node.name or node.dn, allocated = allocated, attributeIndex = current, attribute = current and labels[current] or nil }
      end
    end
    table.sort(list, function(a, b)
      if a.allocated ~= b.allocated then return a.allocated end
      return a.nodeId < b.nodeId
    end)
    return { action = 'list', nodes = list }
  end

  if not index or index < 1 or index > 3 then
    return nil, 'attribute_index must be 1 (Strength), 2 (Dexterity) or 3 (Intelligence)'
  end
  local node = spec.nodes and spec.nodes[nodeId]
  if not node then return nil, 'node ' .. tostring(nodeId) .. ' not found on the tree' end
  if not node.isAttribute then return nil, 'node ' .. tostring(nodeId) .. ' is not an attribute node' end
  if not (spec.allocNodes and spec.allocNodes[nodeId]) then
    return nil, 'node ' .. tostring(nodeId) .. ' is not allocated'
  end
  if not (node.options and node.options[index]) then
    return nil, 'node ' .. tostring(nodeId) .. ' has no attribute option ' .. tostring(index)
  end
  spec:SwitchAttributeNode(nodeId, index)
  build.buildFlag = true
  M.get_main_output()
  return {
    action = 'set',
    nodeId = nodeId,
    attributeIndex = index,
    attribute = labels[index],
    tree = M.get_tree(),
  }
end

function M.update_tree_delta(params)
  if not build or not build.spec then return nil, 'build/spec not initialized' end
  local current, err = M.get_tree()
  if not current then return nil, err end
  local set = {}
  for _, id in ipairs(current.nodes) do set[id] = true end
  local weaponSets = {}
  for _, id in ipairs(current.weaponSet1 or {}) do weaponSets[id] = 1 end
  for _, id in ipairs(current.weaponSet2 or {}) do weaponSets[id] = 2 end
  if params and type(params.removeNodes) == 'table' then
    for _, id in ipairs(params.removeNodes) do
      local nodeId = tonumber(id)
      set[nodeId] = nil
      weaponSets[nodeId] = nil
    end
  end
  local addWeaponSet = params and tonumber(params.weaponSet) or nil
  if params and type(params.addNodes) == 'table' then
    for _, id in ipairs(params.addNodes) do
      local nodeId = tonumber(id)
      -- A no-op re-add must not promote an existing weapon-set node to the
      -- common pool; only a node that was not allocated yet starts common.
      local wasAllocated = set[nodeId] == true
      set[nodeId] = true
      if addWeaponSet == 1 or addWeaponSet == 2 then
        weaponSets[nodeId] = addWeaponSet
      elseif not wasAllocated then
        weaponSets[nodeId] = nil
      end
    end
  end
  local nodes = {}
  for id,_ in pairs(set) do table.insert(nodes, id) end
  table.sort(nodes)

  local classId = params.classId or current.classId or 0
  local ascendId = params.ascendClassId or current.ascendClassId or 0
  local secId = params.secondaryAscendClassId or current.secondaryAscendClassId or 0
  local tv = params.treeVersion or current.treeVersion
  -- import_from_node_list merges the spec's existing mastery selections
  -- underneath params.masteryEffects itself, so a bare pass-through is enough.
  M.import_from_node_list(build.spec, tonumber(classId) or 0, tonumber(ascendId) or 0, tonumber(secId) or 0, nodes, {}, params and params.masteryEffects, tv, weaponSets)
  M.get_main_output()

  -- Report what PoB actually allocated. Requesting a node is not the same as
  -- getting it: disconnected nodes and effect-less masteries are dropped.
  local after = M.get_tree()
  local allocated = {}
  for _, id in ipairs(after and after.nodes or {}) do allocated[id] = true end
  local dropped = {}
  if params and type(params.addNodes) == 'table' then
    for _, id in ipairs(params.addNodes) do
      local n = tonumber(id)
      if n and not allocated[n] then table.insert(dropped, n) end
    end
  end
  return { tree = after, droppedNodes = dropped }
end


-- PoB's calculation output is a live object graph: actors link back to their
-- parents and to shared ModStores, so it contains reference cycles. Handing it
-- straight to json.encode raises "reference cycle", which is an uncaught error
-- that takes the whole bridge process down. Copy out a JSON-safe projection:
-- scalars only, cycles broken, depth bounded.
local SANITIZE_MAX_DEPTH = 4
local function sanitizeForJson(value, depth, seen)
  local t = type(value)
  if t == 'string' or t == 'boolean' then return value end
  if t == 'number' then
    -- dkjson also refuses NaN and +/-inf.
    if value ~= value or value == math.huge or value == -math.huge then return nil end
    return value
  end
  if t ~= 'table' then return nil end
  if depth >= SANITIZE_MAX_DEPTH then return nil end
  if seen[value] then return nil end
  seen[value] = true
  local out = nil
  for k, v in pairs(value) do
    local kt = type(k)
    if kt == 'string' or kt == 'number' then
      local clean = sanitizeForJson(v, depth + 1, seen)
      if clean ~= nil then
        out = out or {}
        out[k] = clean
      end
    end
  end
  seen[value] = nil
  return out
end

function M.sanitize_for_json(value)
  return sanitizeForJson(value, 0, {})
end

-- A node this build could actually take: on the passive tree proper, or in the
-- build's own ascendancy. Mastery nodes are excluded because allocating one
-- without an effect selection is a no-op (see PassiveSpec:ImportFromNodeList).
function M.is_allocatable(node)
  if type(node) ~= 'table' then return false end
  if node.type == 'Mastery' or node.isMastery then return false end
  if node.type == 'ClassStart' or node.classStartIndex then return false end
  if node.isProxy then return false end
  local asc = node.ascendancyName
  if asc and asc ~= '' then
    local own = build and build.spec and build.spec.curAscendClassName
    if not own or own == '' or asc ~= own then return false end
  end
  return true
end

-- Item lines PoB could not turn into modifiers. A line it does not understand
-- contributes nothing, so a substituted item carrying one calculates to a zero
-- delta that looks exactly like a mod that simply does not matter. PoB marks such
-- lines (and the unparsed remainder of partly understood ones) with modLine.extra.
local UNPARSED_LINE_LISTS = {
  'enchantModLines', 'scourgeModLines', 'implicitModLines', 'explicitModLines', 'crucibleModLines',
}
function M.unrecognised_item_lines(item)
  local found = {}
  for _, listName in ipairs(UNPARSED_LINE_LISTS) do
    for _, modLine in ipairs(item[listName] or {}) do
      if modLine.extra then
        local text = tostring(modLine.line or modLine.extra):gsub('{[^}]*}', '')
        table.insert(found, text)
      end
    end
  end
  return found
end

-- params: { addNodes?: number[], removeNodes?: number[], masteryEffects?: {[nodeId]: effectId},
--           repItem?: string (item text), repSlotName?: string, toggleFlask?: number (1-NUM_FLASK_SLOTS),
--           useFullDPS?: boolean }
function M.calc_with(params)
  if not build or not build.calcsTab then return nil, 'build not initialized' end
  local calcFunc, baseOut = build.calcsTab:GetMiscCalculator()
  local override = {}
  local unrecognised = nil
  if params and (params.repItem ~= nil or params.repSlotName ~= nil) then
    if type(params.repItem) ~= 'string' or type(params.repSlotName) ~= 'string' then
      return nil, 'repItem (item text) and repSlotName must be given together'
    end
    if #params.repItem == 0 then return nil, 'repItem text cannot be empty' end
    if #params.repItem > MAX_ITEM_TEXT_LENGTH then
      return nil, string.format('repItem text too long (max %d bytes)', MAX_ITEM_TEXT_LENGTH)
    end
    -- CalcSetup matches repSlotName against itemsTab slot names, not base types.
    -- A name it never matches ("Ring", "Chest") calculates happily and returns the
    -- unchanged build, so reject it here rather than report a zero delta as truth.
    if not (build.itemsTab and build.itemsTab.slots and build.itemsTab.slots[params.repSlotName]) then
      return nil, 'unknown slot: ' .. params.repSlotName
    end
    local parsed, item = pcall(Compat.construct, 'Item', params.repItem)
    if not parsed then return nil, 'invalid item text: ' .. tostring(item) end
    if not item or not item.baseName then return nil, 'failed to parse item' end
    item:NormaliseQuality()
    -- Quality moves the item's mods, so rebuild them as ItemsTab does after normalising.
    item:BuildModList()
    override.repSlotName = params.repSlotName
    override.repItem = item
    unrecognised = M.unrecognised_item_lines(item)
  end
  if params and params.toggleFlask ~= nil then
    local idx = tonumber(params.toggleFlask)
    if not idx or idx < 1 or idx > NUM_FLASK_SLOTS then
      return nil, string.format('invalid flask index (must be 1-%d)', NUM_FLASK_SLOTS)
    end
    local slot = build.itemsTab and build.itemsTab.slots and build.itemsTab.slots['Flask ' .. tostring(idx)]
    -- The override toggles membership of env.flasks, so handing it an item that is
    -- not in the slot would switch a flask ON that the character does not carry.
    local flask = slot and slot.selItemId and build.itemsTab.items[slot.selItemId]
    if not flask then return nil, 'no flask equipped in Flask ' .. tostring(idx) end
    override.toggleFlask = flask
  end
  if params and type(params.addNodes) == 'table' then
    override.addNodes = {}
    for _, id in ipairs(params.addNodes) do
      local n = build.spec and build.spec.nodes and build.spec.nodes[tonumber(id)]
      -- spec.nodes holds every node on the tree, including other classes'
      -- ascendancies. Simulating one of those is not a meaningful "what if"
      -- and can take the calculator down, so only consider allocatable nodes.
      if n and M.is_allocatable(n) then override.addNodes[n] = true end
    end
  end
  if params and type(params.removeNodes) == 'table' then
    override.removeNodes = {}
    for _, id in ipairs(params.removeNodes) do
      local n = build.spec and build.spec.nodes and build.spec.nodes[tonumber(id)]
      if n then override.removeNodes[n] = true end
    end
  end
  -- Temporarily override mastery selections for simulation
  local origMastery = nil
  if params and type(params.masteryEffects) == 'table' then
    origMastery = {}
    for k, v in pairs(build.spec.masterySelections or {}) do
      origMastery[k] = v
    end
    build.spec.masterySelections = build.spec.masterySelections or {}
    for nodeId, effectId in pairs(params.masteryEffects) do
      -- JSON object keys/values arrive as strings; PoB keys and compares numerically.
      build.spec.masterySelections[tonumber(nodeId)] = tonumber(effectId) or effectId
    end
    -- A mastery's stats live on node.sd/modList, which PoB only rewrites from
    -- masterySelections inside BuildAllDependsAndPaths. Without this rebuild the
    -- override was ignored and every mastery simulation returned current stats.
    build.spec:BuildAllDependsAndPaths()
  end
  -- pcall returns (ok, result...): the first value is the success flag, not
  -- the stats table. Reading it as the result made every simulation silently
  -- return the caller's CURRENT stats regardless of the override.
  local calcOk, out = pcall(calcFunc, override, params and params.useFullDPS)
  -- Restore original mastery selections on EVERY path: if calcFunc raised and
  -- we skipped the restore, the next get_tree/save_build would report and
  -- persist masteries the caller never committed.
  if origMastery then
    build.spec.masterySelections = origMastery
    build.spec:BuildAllDependsAndPaths()
  end
  if not calcOk then
    return nil, 'calc_with failed: ' .. tostring(out)
  end
  -- The MiscCalculator returns a metatable-backed live object: `pairs()` on it
  -- yields only hand-set keys (nothing), so a direct sanitize would return an
  -- empty object. A table copy strips the metatable so pairs() exposes every
  -- computed stat.
  local function shallowcopy(t)
    local copy = {}
    for k, v in pairs(t) do copy[k] = v end
    return copy
  end
  -- No fallback to baseline stats here: a simulation that produced no stats
  -- table must fail loudly, not pose as the unmodified build.
  if type(out) ~= 'table' then
    return nil, 'calc_with produced no stats table'
  end
  return M.sanitize_for_json(shallowcopy(out)), M.sanitize_for_json(shallowcopy(baseOut)), unrecognised
end


function M.get_config()
  if not build or not build.configTab then return nil, 'build/config not initialized' end
  local input = build.configTab.input
  local cfg = {}
  -- Serialize the full config input table (JSON-encodable values only)
  if type(input) == 'table' then
    for k, v in pairs(input) do
      local vt = type(v)
      if type(k) == 'string' and (vt == 'string' or vt == 'number' or vt == 'boolean') then
        cfg[k] = v
      end
    end
  end
  -- Keep original keys for backward compatibility
  cfg.bandit = (input and input.bandit) or build.bandit
  cfg.pantheonMajorGod = (input and input.pantheonMajorGod) or build.pantheonMajorGod
  cfg.pantheonMinorGod = (input and input.pantheonMinorGod) or build.pantheonMinorGod
  cfg.enemyLevel = build.configTab.enemyLevel
  return cfg
end

-- Dropdown options store a val that often differs from what the UI shows: the
-- bandit quest stores "None" but reads "Kill all". Expose the labels so callers
-- can display what PoB displays instead of the raw stored value.
function M.get_config_labels()
  local cfg, err = M.get_config()
  if not cfg then return nil, err end
  local labels = {}
  for k, v in pairs(cfg) do
    local label = M.config_value_label(k, v)
    if label then labels[k] = label end
  end
  return labels
end

function M.set_config(params)
  if not build or not build.configTab then return nil, 'build/config not initialized' end
  if type(params) ~= 'table' then return nil, 'invalid params' end
  local input = build.configTab.input or {}
  build.configTab.input = input
  local index = getConfigVarIndex()
  if not index then return nil, 'could not load PoB config options' end

  local applied, rejected = {}, {}
  local changed = false
  -- PoB's saved-XML import (ConfigTab) maps legacy boss names onto the
  -- current enemyIsBoss list ('Uber Atziri'->'Boss', 'Shaper'/'Sirus' ->
  -- 'Pinnacle'). Doing the same here keeps the tool contract stable for
  -- callers who still speak the old names, instead of failing with
  -- 'not a valid option for this list' while the UI accepts the build file.
  local LEGACY_BOSS_ALIASES = {
    ['shaper'] = 'Pinnacle',
    ['sirus'] = 'Pinnacle',
    ['uber atziri'] = 'Boss',
    ['atziri'] = 'Boss',
  }
  for key, value in pairs(params) do
    if key == 'enemyIsBoss' and type(value) == 'string' then
      local alias = LEGACY_BOSS_ALIASES[value:lower()]
      if alias then value = alias end
    end
    if value == '__unset__' and index[key] then
      -- Clear an option back to PoB's default (e.g. drop a charge-count override).
      input[key] = nil
      applied[key] = '__unset__'
      changed = true
    -- Custom Modifiers. Current PoB keeps them as named groups per config set
    -- (configSet.customModsList); older PoB reads input.customMods. Write a
    -- dedicated "pob-mcp" group so the user's own groups are never overwritten
    -- (empty string removes ours), and report any line PoB cannot parse instead
    -- of silently dropping it.
    elseif key == 'customMods' then
      if type(value) ~= 'string' then
        rejected[key] = 'expected a string of modifier lines'
      else
        local tab = build.configTab
        local set = tab.configSets and tab.configSets[tab.activeConfigSetId]
        if set and set.customModsList then
          local block
          for i, b in ipairs(set.customModsList) do
            if b.title == 'pob-mcp' then
              block = b
              if value == '' then table.remove(set.customModsList, i) end
              break
            end
          end
          if value ~= '' then
            if not block then
              block = { title = 'pob-mcp', enabled = true, text = '' }
              table.insert(set.customModsList, block)
            end
            block.text, block.enabled = value, true
          end
          if #set.customModsList == 0 then
            table.insert(set.customModsList, { title = 'Default', enabled = true, text = '' })
          end
        else
          input.customMods = value
        end
        local unparsed = {}
        for line in value:gmatch('([^\n]*)\n?') do
          local stripped = line:match('^%s*(.-)%s*$')
          if stripped ~= '' then
            local mods, extra = modLib.parseMod(stripped)
            if not mods or extra then table.insert(unparsed, stripped) end
          end
        end
        applied[key] = value
        if #unparsed > 0 then rejected.customModsUnparsed = table.concat(unparsed, ' | ') end
        changed = true
      end
    -- enemyLevel lives on the tab itself, not in the input table.
    elseif key == 'enemyLevel' then
      local n = tonumber(value)
      if n then
        -- ConfigTab:UpdateLevel() overwrites configTab.enemyLevel from
        -- configSets[active].input (or the character level) during BuildModList().
        -- Write the input as well, otherwise the MCP call is a no-op.
        local cfg = build.configTab.configSets and build.configTab.configSets[build.configTab.activeConfigSetId]
        if cfg and cfg.input then cfg.input.enemyLevel = n end
        input.enemyLevel = n
        build.configTab.enemyLevel = n
        applied[key] = n
        changed = true
      else
        rejected[key] = 'expected number'
      end
    elseif index[key] then
      local coerced, err = coerceConfigValue(index[key], value)
      if err then
        rejected[key] = err
      else
        input[key] = coerced
        -- mapAffixDropDownFunction reads varControls[...].selIndex, not input;
        -- keep the dropdown in sync so map mods are calculated at the requested tier.
        if key == 'multiplierMapModTier' then
          local ctl = build.configTab.varControls and build.configTab.varControls[key]
          if ctl and ctl.SelByValue then ctl:SelByValue(coerced, 'val') end
        end
        applied[key] = coerced
        changed = true
      end
    else
      rejected[key] = 'unknown config option'
    end
  end

  if changed and build.configTab.BuildModList then build.configTab:BuildModList() end
  M.get_main_output()
  return { applied = applied, rejected = rejected }
end


-- A socket group may have no user label. PoB2 itself falls back to the names
-- of the enabled non-support gems (CalcSetup.lua:2016-2031); do the same here
-- so reports and not_modeled entries never show an empty name.
local function socketGroupLabel(group, index)
  if type(group.label) == 'string' and group.label:match('%S') then return group.label end
  local names = {}
  for _, gem in ipairs(group.gemList or {}) do
    local granted = gem.gemData and gem.gemData.grantedEffect or gem.grantedEffect
    if granted and not granted.support and gem.enabled ~= false then
      table.insert(names, gem.nameSpec or gem.name or granted.name)
    end
  end
  if #names > 0 then return table.concat(names, ', ') end
  return 'Group ' .. tostring(index)
end


function M.get_skills()
  if not build or not build.skillsTab or not build.calcsTab then return nil, 'skills not initialized' end
  local skillSetId = build.skillsTab.activeSkillSetId or 1
  local skillSet = build.skillsTab.skillSets and build.skillsTab.skillSets[skillSetId]
  local groupList = (skillSet and skillSet.socketGroupList) or build.skillsTab.socketGroupList or {}
  local skillTypeNames = {}
  for name, id in pairs(SkillType or {}) do
    if type(id) == 'number' then skillTypeNames[id] = name end
  end
  local groups = {}
  for idx, g in ipairs(groupList) do
    local names = {}
    if g.displaySkillList then
      for _, eff in ipairs(g.displaySkillList) do
        if eff and eff.activeEffect and eff.activeEffect.grantedEffect then
          table.insert(names, eff.activeEffect.grantedEffect.name)
        end
      end
    end
    local gems = {}
    if g.gemList then
      for gemIdx, gem in ipairs(g.gemList) do
        table.insert(gems, {
          index = gemIdx,
          name = gem.nameSpec or gem.name or '',
          level = gem.level or 1,
          quality = gem.quality or 0,
          qualityId = gem.qualityId or 'Default',
          enabled = gem.enabled ~= false,
          isSupport = gem.skillId and gem.skillId:find('Support') ~= nil or false,
        })
      end
    end
    local weaponTypes, skillTypes, supportGems = {}, {}, {}
    local mainSkill = g.displaySkillList and g.displaySkillList[g.mainActiveSkill or 1]
    local granted = mainSkill and mainSkill.activeEffect and mainSkill.activeEffect.grantedEffect
    if granted then
      if granted.weaponTypes then
        -- PoB2 stores weaponTypes as a flat map ({ ["Crossbow"] = true }),
        -- not as a list of maps; pairs() is required here.
        local typeNames = {}
        for weaponType, enabled in pairs(granted.weaponTypes) do
          if enabled and weaponType ~= 'None' then
            table.insert(typeNames, tostring(weaponType))
          end
        end
        table.sort(typeNames)
        if #typeNames > 0 then table.insert(weaponTypes, typeNames) end
      end
      if granted.skillTypes then
        for id, enabled in pairs(granted.skillTypes) do
          if enabled and skillTypeNames[id] then table.insert(skillTypes, skillTypeNames[id]) end
        end
        table.sort(skillTypes)
      end
    end
    if g.gemList then
      for _, gem in ipairs(g.gemList) do
        if gem.enabled ~= false and gem.skillId and (gem.skillId:find('Support') or gem.skillId:find('Meta')) then
          table.insert(supportGems, gem.nameSpec or gem.name or '')
        end
      end
      table.sort(supportGems)
    end
    table.insert(groups, {
      index = idx,
      label = socketGroupLabel(g, idx),
      slot = g.slot,
      enabled = g.enabled,
      includeInFullDPS = g.includeInFullDPS,
      mainActiveSkill = g.mainActiveSkill,
      skills = names,
      gems = gems,
      weaponTypes = weaponTypes,
      skillTypes = skillTypes,
      supportGems = supportGems,
    })
  end
  local result = {
    mainSocketGroup = build.mainSocketGroup,
    calcsSkillNumber = build.calcsTab.input and build.calcsTab.input.skill_number or nil,
    groups = groups,
  }
  return result
end

function M.set_main_selection(params)
  if not build or not build.skillsTab or not build.calcsTab then return nil, 'skills not initialized' end
  if type(params) ~= 'table' then return nil, 'invalid params' end
  if params.mainSocketGroup ~= nil then
    build.mainSocketGroup = tonumber(params.mainSocketGroup) or build.mainSocketGroup
  end
  local skillSetId = build.skillsTab.activeSkillSetId or 1
  local skillSet = build.skillsTab.skillSets and build.skillsTab.skillSets[skillSetId]
  local groupList = (skillSet and skillSet.socketGroupList) or build.skillsTab.socketGroupList or {}
  local g = groupList[build.mainSocketGroup]
  if not g then return nil, 'invalid mainSocketGroup' end
  if params.mainActiveSkill ~= nil then
    g.mainActiveSkill = tonumber(params.mainActiveSkill) or g.mainActiveSkill
  end
  if params.skillPart ~= nil then
    local idx = g.mainActiveSkill or 1
    local src = g.displaySkillList and g.displaySkillList[idx] and g.displaySkillList[idx].activeEffect and g.displaySkillList[idx].activeEffect.srcInstance
    if src then src.skillPart = tonumber(params.skillPart) end
  end
  -- Keep calcsTab in sync: use active group index
  build.calcsTab.input.skill_number = build.mainSocketGroup
  M.get_main_output()
  return true
end

function M.add_item_text(params)
  if not build or not build.itemsTab then return nil, 'items not initialized' end
  if type(params) ~= 'table' or type(params.text) ~= 'string' then return nil, 'missing text' end

  if #params.text == 0 then return nil, 'item text cannot be empty' end
  if #params.text > MAX_ITEM_TEXT_LENGTH then
    return nil, string.format('item text too long (max %d bytes)', MAX_ITEM_TEXT_LENGTH)
  end

  local ok, item = pcall(Compat.construct, 'Item', params.text)
  if not ok then return nil, 'invalid item text: ' .. tostring(item) end
  if not item or not item.baseName then return nil, 'failed to parse item' end

  item:NormaliseQuality()
  build.itemsTab:AddItem(item, params.noAutoEquip == true)
  if params.slotName then
    local slot = tostring(params.slotName)
    if not build.itemsTab.slots[slot] then
      -- Never claim a slot we did not equip into: an unknown name used to
      -- fall through silently while the response echoed the requested slot.
      -- The item IS already in the build (above), so say so - a plain error
      -- would invite a retry that duplicates the item.
      return nil, string.format('unknown slot "%s" (item was added to the build as id %d but NOT equipped) - use the exact slot names reported by get_equipped_items (they vary with the PoB version)', slot, item.id)
    end
    build.itemsTab.slots[slot]:SetSelItemId(item.id)
    build.itemsTab:PopulateSlots()
  end
  build.itemsTab:AddUndoState()
  build.buildFlag = true
  M.get_main_output()
  return { id = item.id, name = item.name, slot = params.slotName or item:GetPrimarySlot() }
end

function M.set_flask_active(params)
  if not build or not build.itemsTab then return nil, 'items not initialized' end
  if type(params) ~= 'table' then return nil, 'invalid params' end
  local active = params.active == true
  local slotName = params.slotName and tostring(params.slotName) or nil
  if slotName then
    local kind, number = slotName:match('^(%a+)%s+(%d+)$')
    local idx = tonumber(number)
    if kind == 'Flask' then
      if not idx or idx < 1 or idx > NUM_FLASK_SLOTS then
        return nil, string.format('invalid Flask slot (must be Flask 1-%d)', NUM_FLASK_SLOTS)
      end
    elseif kind == 'Charm' then
      if not idx or idx < 1 or idx > NUM_CHARM_SLOTS then
        return nil, string.format('invalid Charm slot (must be Charm 1-%d)', NUM_CHARM_SLOTS)
      end
    else
      return nil, 'unknown slot "' .. slotName .. '" (use Flask 1-2 or Charm 1-3)'
    end
  else
    local idx = tonumber(params.index)
    if not idx or idx < 1 or idx > NUM_FLASK_SLOTS then
      return nil, string.format('invalid flask index (must be 1-%d)', NUM_FLASK_SLOTS)
    end
    slotName = 'Flask ' .. tostring(idx)
  end
  if not build.itemsTab.activeItemSet or not build.itemsTab.activeItemSet[slotName] then return nil, 'slot not found: ' .. slotName end
  build.itemsTab.activeItemSet[slotName].active = active
  -- Re-populate slots so flask effects are applied before recalculating
  if build.itemsTab.PopulateSlots then
    build.itemsTab:PopulateSlots()
  end
  if build.configTab and build.configTab.BuildModList then
    build.configTab:BuildModList()
  end
  build.itemsTab:AddUndoState()
  build.buildFlag = true
  M.get_main_output()
  return true
end


function M.get_items()
  if not build or not build.itemsTab then return nil, 'items not initialized' end
  local itemsTab = build.itemsTab
  local result = { }
  -- Prefer orderedSlots for deterministic order
  local ordered = itemsTab.orderedSlots or {}
  local seen = {}
  local function add_slot(slotName)
    if seen[slotName] then return end
    seen[slotName] = true
    local slotCtrl = itemsTab.slots[slotName]
    if not slotCtrl then return end
    local selId = slotCtrl.selItemId or 0
    local entry = { slot = slotName, id = selId }
    -- PoB's own slot visibility gate (Control:IsShown evaluates .shown, a
    -- boolean or function): ItemsTab hides Ring 3 (AdditionalRingSlot flag),
    -- Graft 1/2 (pre-3_27 trees) and the inactive weapon-set variants.
    -- Consumers need shown=false to tell "empty" from "does not apply to
    -- this build". A gate that errors stays shown: analysis must not
    -- silently lose data.
    local gate = slotCtrl.shown
    local vis = true
    if type(gate) == 'function' then
      local okGate, v = pcall(gate)
      if okGate then
        vis = v ~= false and v ~= nil
      else
        -- A failing gate stays shown so analysis never loses data silently,
        -- EXCEPT the version-flagged slots: their gates dereference calcs
        -- state (Ring 3 reads mainEnv.modDB) that may not exist yet, and a
        -- wrongly-shown Ring 3 is the exact false 'slot is empty' this
        -- gate exists to prevent. For those three, unknown means hidden.
        vis = not (slotName == 'Ring 3' or slotName == 'Graft 1' or slotName == 'Graft 2')
      end
    elseif gate ~= nil then
      vis = gate ~= false
    end
    entry.shown = vis
    if selId > 0 then
      local it = itemsTab.items[selId]
      if it then
        entry.name = it.name
        entry.baseName = it.baseName
        entry.type = it.type
        entry.rarity = it.rarity
        entry.raw = it.raw
      end
    end
    -- Flask/Tincture activation flag stored in activeItemSet
    local set = itemsTab.activeItemSet
    if set and set[slotName] and set[slotName].active ~= nil then
      entry.active = set[slotName].active and true or false
    end
    table.insert(result, entry)
  end
  for _, slot in ipairs(ordered) do
    if slot and slot.slotName then add_slot(slot.slotName) end
  end
  -- Add any remaining slots not in ordered list
  for slotName, _ in pairs(itemsTab.slots or {}) do add_slot(slotName) end
  return result
end


-- params: { label?: string, slot?: string, enabled?: boolean, includeInFullDPS?: boolean }
function M.create_socket_group(params)
  if not build or not build.skillsTab then return nil, 'skills not initialized' end
  if type(params) ~= 'table' then params = {} end

  local socketGroup = {
    label = params.label or '',
    slot = params.slot,
    enabled = params.enabled ~= false,
    includeInFullDPS = params.includeInFullDPS == true,
    gemList = {},
    mainActiveSkill = 1,
    mainActiveSkillCalcs = 1,
  }

  local skillSetId = build.skillsTab.activeSkillSetId or 1
  local skillSet = build.skillsTab.skillSets[skillSetId]
  if not skillSet then return nil, 'active skill set not found' end

  table.insert(skillSet.socketGroupList, socketGroup)
  local index = #skillSet.socketGroupList

  if build.skillsTab.ProcessSocketGroup then
    build.skillsTab:ProcessSocketGroup(socketGroup)
  end

  build.buildFlag = true
  M.get_main_output()

  return { index = index, label = socketGroup.label }
end

-- params: { groupIndex: number, gemName: string, level?: number, quality?: number, qualityId?: string, enabled?: boolean }
function M.add_gem(params)
  if not build or not build.skillsTab then return nil, 'skills not initialized' end
  if type(params) ~= 'table' then return nil, 'invalid params' end
  if not params.groupIndex or not params.gemName then return nil, 'missing groupIndex or gemName' end

  local skillSetId = build.skillsTab.activeSkillSetId or 1
  local skillSet = build.skillsTab.skillSets[skillSetId]
  if not skillSet then return nil, 'active skill set not found' end

  local groupIndex = tonumber(params.groupIndex)
  local socketGroup = skillSet.socketGroupList[groupIndex]
  if not socketGroup then return nil, 'socket group not found at index ' .. tostring(groupIndex) end

  local gemInstance = {
    nameSpec = tostring(params.gemName),
    level = tonumber(params.level) or 20,
    quality = tonumber(params.quality) or 0,
    qualityId = params.qualityId or 'Default',
    enabled = params.enabled ~= false,
    enableGlobal1 = true,
    enableGlobal2 = false,
    count = tonumber(params.count) or 1,
  }

  local lookupErr, gemData = build.skillsTab:FindSkillGem(gemInstance.nameSpec)
  if lookupErr then
    -- Fall back to an exact data.gems match for names FindSkillGem normalises
    -- differently (transfigured/legacy variants). The error is kept if neither
    -- lookup finds a gem, so the caller sees the ambiguous/unrecognised reason.
    gemData = nil
    for _, candidate in pairs((build.data and build.data.gems) or {}) do
      if candidate.name == gemInstance.nameSpec or candidate.nameSpec == gemInstance.nameSpec then
        gemData = candidate
        break
      end
    end
    if not gemData then return nil, lookupErr end
  end
  gemInstance.gemId = gemData.id
  gemInstance.skillId = gemData.grantedEffectId or (gemData.grantedEffect and gemData.grantedEffect.id)
  gemInstance.gemData = gemData

  table.insert(socketGroup.gemList, gemInstance)
  local gemIndex = #socketGroup.gemList

  if build.skillsTab.ProcessSocketGroup then
    build.skillsTab:ProcessSocketGroup(socketGroup)
  end

  build.buildFlag = true
  M.get_main_output()

  return { gemIndex = gemIndex, name = gemInstance.nameSpec }
end

-- params: { groupIndex: number, gems: [name, ...], level?: number }
-- Replace a group's gems for one calculation and restore the build afterwards.
-- Used by support advice and setup comparison so the loaded build is unchanged.
function M.simulate_gems(params)
  if not build or not build.skillsTab then return nil, 'skills not initialized' end
  if type(params) ~= 'table' then return nil, 'invalid params' end
  local groupIndex = tonumber(params.groupIndex)
  local names = params.gems
  if not groupIndex or type(names) ~= 'table' or #names == 0 then
    return nil, 'groupIndex and a non-empty gems array are required'
  end

  local skillSetId = build.skillsTab.activeSkillSetId or 1
  local skillSet = build.skillsTab.skillSets[skillSetId]
  if not skillSet then return nil, 'active skill set not found' end
  local socketGroup = skillSet.socketGroupList[groupIndex]
  if not socketGroup then return nil, 'socket group not found at index ' .. tostring(groupIndex) end

  local original = socketGroup.gemList
  local originalByName = {}
  for _, gem in ipairs(original or {}) do
    if gem.nameSpec then originalByName[gem.nameSpec] = gem end
  end

  local level = tonumber(params.level) or 1
  local function makeGem(name)
    local existing = originalByName[name]
    if existing then return existing end
    local gem = {
      nameSpec = tostring(name),
      level = level,
      quality = 0,
      qualityId = 'Default',
      enabled = true,
      enableGlobal1 = true,
      enableGlobal2 = false,
      count = 1,
    }
    local lookupErr, gemData = build.skillsTab:FindSkillGem(gem.nameSpec)
    if lookupErr then
      gemData = nil
      for _, candidate in pairs((build.data and build.data.gems) or {}) do
        if candidate.name == gem.nameSpec or candidate.nameSpec == gem.nameSpec then
          gemData = candidate
          break
        end
      end
    end
    if not gemData then return nil, lookupErr or ('unknown gem: ' .. gem.nameSpec) end
    gem.level = tonumber(gemData.naturalMaxLevel) or level
    gem.gemId = gemData.id
    gem.skillId = gemData.grantedEffectId or (gemData.grantedEffect and gemData.grantedEffect.id)
    gem.gemData = gemData
    return gem
  end

  local replacement = {}
  for _, name in ipairs(names) do
    local gem, err = makeGem(tostring(name))
    if not gem then return nil, err end
    table.insert(replacement, gem)
  end

  local function copyStats(t)
    local copy = {}
    for k, v in pairs(t) do copy[k] = v end
    return copy
  end
  -- Restore the original group even if processing or the calculation errors:
  -- a failed suggestion must not leave the loaded build with swapped gems.
  local ok, result = pcall(function()
    local baseOut = M.get_main_output()
    if not baseOut then error('no base output') end
    local base = M.sanitize_for_json(copyStats(baseOut))
    socketGroup.gemList = replacement
    if build.skillsTab.ProcessSocketGroup then build.skillsTab:ProcessSocketGroup(socketGroup) end
    local afterOut = M.get_main_output()
    if not afterOut then error('no output for the replacement gems') end
    return { base = base, output = M.sanitize_for_json(copyStats(afterOut)) }
  end)
  socketGroup.gemList = original
  if build.skillsTab.ProcessSocketGroup then pcall(function() build.skillsTab:ProcessSocketGroup(socketGroup) end) end
  pcall(function() M.get_main_output() end)
  if not ok then return nil, tostring(result) end
  return result
end

-- params: { groupIndex: number, gemIndex: number, level: number }
function M.set_gem_level(params)
  if not build or not build.skillsTab then return nil, 'skills not initialized' end
  if type(params) ~= 'table' then return nil, 'invalid params' end
  if not params.groupIndex or not params.gemIndex or not params.level then
    return nil, 'missing groupIndex, gemIndex, or level'
  end

  local skillSetId = build.skillsTab.activeSkillSetId or 1
  local skillSet = build.skillsTab.skillSets[skillSetId]
  if not skillSet then return nil, 'active skill set not found' end

  local groupIndex = tonumber(params.groupIndex)
  local gemIndex = tonumber(params.gemIndex)
  local level = tonumber(params.level)

  local socketGroup = skillSet.socketGroupList[groupIndex]
  if not socketGroup then return nil, 'socket group not found' end

  local gemInstance = socketGroup.gemList[gemIndex]
  if not gemInstance then return nil, 'gem not found' end

  if level < 1 or level > 40 then return nil, 'invalid level (must be 1-40)' end

  gemInstance.level = level

  if build.skillsTab.ProcessSocketGroup then
    build.skillsTab:ProcessSocketGroup(socketGroup)
  end

  build.buildFlag = true
  M.get_main_output()

  return true
end

-- params: { groupIndex: number, gemIndex: number, quality: number, qualityId?: string }
function M.set_gem_quality(params)
  if not build or not build.skillsTab then return nil, 'skills not initialized' end
  if type(params) ~= 'table' then return nil, 'invalid params' end
  if not params.groupIndex or not params.gemIndex or not params.quality then
    return nil, 'missing groupIndex, gemIndex, or quality'
  end

  local skillSetId = build.skillsTab.activeSkillSetId or 1
  local skillSet = build.skillsTab.skillSets[skillSetId]
  if not skillSet then return nil, 'active skill set not found' end

  local groupIndex = tonumber(params.groupIndex)
  local gemIndex = tonumber(params.gemIndex)
  local quality = tonumber(params.quality)

  local socketGroup = skillSet.socketGroupList[groupIndex]
  if not socketGroup then return nil, 'socket group not found' end

  local gemInstance = socketGroup.gemList[gemIndex]
  if not gemInstance then return nil, 'gem not found' end

  if quality < 0 or quality > 23 then return nil, 'invalid quality (must be 0-23)' end

  gemInstance.quality = quality
  if params.qualityId then
    gemInstance.qualityId = tostring(params.qualityId)
  end

  if build.skillsTab.ProcessSocketGroup then
    build.skillsTab:ProcessSocketGroup(socketGroup)
  end

  build.buildFlag = true
  M.get_main_output()

  return true
end

-- params: { groupIndex: number }
function M.remove_skill(params)
  if not build or not build.skillsTab then return nil, 'skills not initialized' end
  if type(params) ~= 'table' then return nil, 'invalid params' end
  if not params.groupIndex then return nil, 'missing groupIndex' end

  local skillSetId = build.skillsTab.activeSkillSetId or 1
  local skillSet = build.skillsTab.skillSets[skillSetId]
  if not skillSet then return nil, 'active skill set not found' end

  local groupIndex = tonumber(params.groupIndex)
  local socketGroup = skillSet.socketGroupList[groupIndex]
  if not socketGroup then return nil, 'socket group not found' end

  -- Don't allow removing special groups with sources
  if socketGroup.source then
    return nil, 'cannot remove special socket groups (item/node granted skills)'
  end

  table.remove(skillSet.socketGroupList, groupIndex)

  build.buildFlag = true
  M.get_main_output()

  return true
end

-- params: { groupIndex: number, gemIndex: number }
function M.remove_gem(params)
  if not build or not build.skillsTab then return nil, 'skills not initialized' end
  if type(params) ~= 'table' then return nil, 'invalid params' end
  if not params.groupIndex or not params.gemIndex then
    return nil, 'missing groupIndex or gemIndex'
  end

  local skillSetId = build.skillsTab.activeSkillSetId or 1
  local skillSet = build.skillsTab.skillSets[skillSetId]
  if not skillSet then return nil, 'active skill set not found' end

  local groupIndex = tonumber(params.groupIndex)
  local gemIndex = tonumber(params.gemIndex)

  local socketGroup = skillSet.socketGroupList[groupIndex]
  if not socketGroup then return nil, 'socket group not found' end

  local gemInstance = socketGroup.gemList[gemIndex]
  if not gemInstance then return nil, 'gem not found' end

  table.remove(socketGroup.gemList, gemIndex)

  if build.skillsTab.ProcessSocketGroup then
    build.skillsTab:ProcessSocketGroup(socketGroup)
  end

  build.buildFlag = true
  M.get_main_output()

  return true
end


-- params: { path: string }
function M.save_build(params)
  if not build or not build.SaveDB then
    return nil, 'build not initialized'
  end
  if type(params) ~= 'table' or type(params.path) ~= 'string' or params.path == '' then
    return nil, 'missing or invalid path'
  end

  -- Sync curAscendClassName from the current ascendClassId so the Build XML
  -- element always reflects the live state (guards against stale names after
  -- set_tree or new_build with a different ascendancy).
  if build.spec and build.spec.curClass and build.spec.curClass.classes then
    local ascendId = build.spec.curAscendClassId or 0
    local ascendClass = build.spec.curClass.classes[ascendId] or build.spec.curClass.classes[0]
    if ascendClass and ascendClass.name then
      build.spec.curAscendClassName = ascendClass.name
    end
  end

  -- Re-process all socket groups so that gem modifications made via add_gem /
  -- set_gem_level / set_gem_quality are fully resolved before SaveDB serialises
  -- the skillsTab. PoE2 keeps groups per SkillSet.
  local function processGroups(list)
    for _, socketGroup in ipairs(list or {}) do
      if build.skillsTab.ProcessSocketGroup then
        build.skillsTab:ProcessSocketGroup(socketGroup)
      end
    end
  end
  if build.skillsTab then
    if build.skillsTab.skillSets then
      for _, skillSet in pairs(build.skillsTab.skillSets) do
        processGroups(skillSet.socketGroupList)
      end
    else
      processGroups(build.skillsTab.socketGroupList)
    end
  end

  local xml = build:SaveDB('api-export')
  if not xml then return nil, 'failed to compose xml' end
  local f, ferr = io.open(params.path, 'w')
  if not f then return nil, 'failed to open file: ' .. tostring(ferr) end
  local ok, werr = f:write(xml)
  f:close()
  if not ok then return nil, 'failed to write file: ' .. tostring(werr) end
  return { path = params.path, size = #xml }
end

function M.list_specs()
  if not build or not build.treeTab then return nil, 'build/treeTab not initialized' end
  local specs = {}
  for i, spec in ipairs(build.treeTab.specList or {}) do
    local nodeCount = 0
    for _ in pairs(spec.allocNodes or {}) do nodeCount = nodeCount + 1 end
    table.insert(specs, {
      index = i,
      title = spec.title or ('Spec ' .. i),
      active = (i == build.treeTab.activeSpec),
      className = spec.curClassName,
      ascendClassName = spec.curAscendClassName,
      treeVersion = spec.treeVersion,
      nodeCount = nodeCount,
    })
  end
  return { specs = specs, activeSpec = build.treeTab.activeSpec }
end

function M.select_spec(params)
  if not build or not build.treeTab then return nil, 'build/treeTab not initialized' end
  if type(params) ~= 'table' then return nil, 'invalid params' end
  local index = tonumber(params.index)
  local specCount = #(build.treeTab.specList or {})
  if not index or not build.treeTab.specList[index] then
    return nil, string.format('spec index %s not found (valid range: 1-%d)', tostring(params.index), specCount)
  end
  build.treeTab:SetActiveSpec(index)
  M.get_main_output()
  return M.list_specs()
end

function M.list_item_sets()
  if not build or not build.itemsTab then return nil, 'build/itemsTab not initialized' end
  local sets = {}
  for _, id in ipairs(build.itemsTab.itemSetOrderList or {}) do
    local itemSet = build.itemsTab.itemSets[id]
    if itemSet then
      table.insert(sets, {
        id = id,
        title = itemSet.title or ('Item Set ' .. id),
        active = (id == build.itemsTab.activeItemSetId),
        useSecondWeaponSet = itemSet.useSecondWeaponSet == true,
      })
    end
  end
  return { itemSets = sets, activeItemSetId = build.itemsTab.activeItemSetId }
end

function M.set_weapon_set(params)
  if not build or not build.itemsTab or not build.itemsTab.activeItemSet then
    return nil, 'items not initialized'
  end
  if type(params) ~= 'table' then return nil, 'invalid params' end
  local value = params.useSecondWeaponSet == true
  build.itemsTab.activeItemSet.useSecondWeaponSet = value
  if build.itemsTab.PopulateSlots then build.itemsTab:PopulateSlots() end
  if build.configTab and build.configTab.BuildModList then build.configTab:BuildModList() end
  build.buildFlag = true
  M.get_main_output()
  return M.list_item_sets()
end

function M.set_skill_slot(params)
  if not build or not build.skillsTab then return nil, 'skills not initialized' end
  if type(params) ~= 'table' then return nil, 'invalid params' end
  local index = tonumber(params.groupIndex)
  if not index then return nil, 'invalid groupIndex' end
  local skillSetId = build.skillsTab.activeSkillSetId or 1
  local skillSet = build.skillsTab.skillSets and build.skillsTab.skillSets[skillSetId]
  local groupList = (skillSet and skillSet.socketGroupList) or build.skillsTab.socketGroupList or {}
  local group = groupList[index]
  if not group then return nil, 'invalid groupIndex' end
  local slot = params.slot
  if slot ~= nil then
    if type(slot) ~= 'string' or not build.itemsTab or not build.itemsTab.slots[slot] then
      return nil, 'invalid slot: ' .. tostring(slot)
    end
  end
  group.slot = slot
  if build.skillsTab.ProcessSocketGroup then build.skillsTab:ProcessSocketGroup(group) end
  build.buildFlag = true
  M.get_main_output()
  return { groupIndex = index, slot = group.slot, enabled = group.enabled == true }
end

function M.select_item_set(params)
  if not build or not build.itemsTab then return nil, 'build/itemsTab not initialized' end
  if type(params) ~= 'table' then return nil, 'invalid params' end
  local id = tonumber(params.id)
  if not id or not build.itemsTab.itemSets[id] then
    return nil, string.format('item set id %s not found', tostring(params.id))
  end
  build.itemsTab:SetActiveItemSet(id)
  if build.itemsTab.PopulateSlots then
    build.itemsTab:PopulateSlots()
  end
  if build.configTab and build.configTab.BuildModList then
    build.configTab:BuildModList()
  end
  M.get_main_output()
  return M.list_item_sets()
end


-- params: { title?: string, copyFrom?: number (spec index), activate?: boolean }
function M.create_spec(params)
  if not build or not build.treeTab then return nil, 'build/treeTab not initialized' end
  params = type(params) == 'table' and params or {}
  local specList = build.treeTab.specList
  if not specList then return nil, 'spec list not available' end
  local source = nil
  if params.copyFrom ~= nil then
    source = specList[tonumber(params.copyFrom)]
    if not source then
      return nil, string.format('copyFrom spec index %s not found (valid range: 1-%d)', tostring(params.copyFrom), #specList)
    end
  end
  local version = (source and source.treeVersion) or (build.spec and build.spec.treeVersion) or latestTreeVersion
  local newSpec = Compat.construct('PassiveSpec', build, version)
  if source then
    -- Same copy mechanism TreeTab uses for its spec management popup
    newSpec.jewels = copyTable(source.jewels)
    newSpec:RestoreUndoState(source:CreateUndoState(), version)
    if newSpec.BuildClusterJewelGraphs then newSpec:BuildClusterJewelGraphs() end
  end
  newSpec.title = params.title and tostring(params.title)
    or (source and source.title and (tostring(source.title) .. ' (copy)'))
    or ('Spec ' .. (#specList + 1))
  table.insert(specList, newSpec)
  build.modFlag = true
  if params.activate ~= false then
    build.treeTab:SetActiveSpec(#specList)
    M.get_main_output()
  end
  return M.list_specs()
end

-- params: { index: number }
function M.delete_spec(params)
  if not build or not build.treeTab then return nil, 'build/treeTab not initialized' end
  if type(params) ~= 'table' then return nil, 'invalid params' end
  local specList = build.treeTab.specList or {}
  local index = tonumber(params.index)
  if not index or not specList[index] then
    return nil, string.format('spec index %s not found (valid range: 1-%d)', tostring(params.index), #specList)
  end
  if #specList <= 1 then return nil, 'cannot delete the only remaining spec' end
  table.remove(specList, index)
  local active = build.treeTab.activeSpec or 1
  if active > index then
    build.treeTab:SetActiveSpec(active - 1)
  elseif active == index then
    build.treeTab:SetActiveSpec(math.min(index, #specList))
  end
  build.modFlag = true
  M.get_main_output()
  return M.list_specs()
end

-- params: { index: number, title: string }
function M.rename_spec(params)
  if not build or not build.treeTab then return nil, 'build/treeTab not initialized' end
  if type(params) ~= 'table' or params.title == nil then return nil, 'missing index or title' end
  local specList = build.treeTab.specList or {}
  local index = tonumber(params.index)
  local spec = index and specList[index]
  if not spec then
    return nil, string.format('spec index %s not found (valid range: 1-%d)', tostring(params.index), #specList)
  end
  spec.title = tostring(params.title)
  build.modFlag = true
  return M.list_specs()
end

-- params: { groupIndex: number, enabled: boolean }
function M.set_socket_group_enabled(params)
  if not build or not build.skillsTab then return nil, 'skills not initialized' end
  if type(params) ~= 'table' or params.groupIndex == nil or params.enabled == nil then
    return nil, 'missing groupIndex or enabled'
  end
  local skillSetId = build.skillsTab.activeSkillSetId or 1
  local skillSet = build.skillsTab.skillSets[skillSetId]
  if not skillSet then return nil, 'active skill set not found' end
  local groupIndex = tonumber(params.groupIndex)
  local socketGroup = groupIndex and skillSet.socketGroupList[groupIndex]
  if not socketGroup then return nil, 'socket group not found' end
  socketGroup.enabled = params.enabled == true
  if build.skillsTab.ProcessSocketGroup then
    build.skillsTab:ProcessSocketGroup(socketGroup)
  end
  build.buildFlag = true
  M.get_main_output()
  return {
    groupIndex = groupIndex,
    label = socketGroup.displayLabel or socketGroup.label or ('Group ' .. groupIndex),
    enabled = socketGroup.enabled == true,
  }
end

-- params: { groupIndex: number, gemIndex: number, enabled: boolean }
function M.set_gem_enabled(params)
  if not build or not build.skillsTab then return nil, 'skills not initialized' end
  if type(params) ~= 'table' or params.groupIndex == nil or params.gemIndex == nil or params.enabled == nil then
    return nil, 'missing groupIndex, gemIndex or enabled'
  end
  local skillSetId = build.skillsTab.activeSkillSetId or 1
  local skillSet = build.skillsTab.skillSets[skillSetId]
  if not skillSet then return nil, 'active skill set not found' end
  local groupIndex = tonumber(params.groupIndex)
  local socketGroup = groupIndex and skillSet.socketGroupList[groupIndex]
  if not socketGroup then return nil, 'socket group not found' end
  local gemIndex = tonumber(params.gemIndex)
  local gemInstance = gemIndex and socketGroup.gemList[gemIndex]
  if not gemInstance then return nil, 'gem not found' end
  gemInstance.enabled = params.enabled == true
  if build.skillsTab.ProcessSocketGroup then
    build.skillsTab:ProcessSocketGroup(socketGroup)
  end
  build.buildFlag = true
  M.get_main_output()
  return true
end

-- params: { keyword: string, nodeType?: string ('normal'|'notable'|'keystone'), maxResults?: number, includeAllocated?: boolean }
function M.search_nodes(params)
  if not build or not build.spec then return nil, 'build/spec not initialized' end
  if type(params) ~= 'table' or type(params.keyword) ~= 'string' then
    return nil, 'missing or invalid keyword'
  end

  local keyword = params.keyword:lower()
  local nodeType = params.nodeType and params.nodeType:lower() or nil
  local maxResults = tonumber(params.maxResults) or 50
  local includeAllocated = params.includeAllocated ~= false

  local results = {}

  local allocatedSet = {}
  if build.spec.allocNodes then
    for id, _ in pairs(build.spec.allocNodes) do
      allocatedSet[id] = true
    end
  end

  -- Every match is collected before sorting and truncating: stopping the
  -- (unordered) pairs() walk at maxResults would return an arbitrary subset
  -- that changes with the process's table history.
  for id, node in pairs(build.spec.nodes) do
    if not includeAllocated and allocatedSet[id] then
      goto continue
    end

    if nodeType then
      local nType = 'normal'
      if node.isKeystone then nType = 'keystone'
      elseif node.isNotable then nType = 'notable'
      elseif node.isJewelSocket then nType = 'jewel'
      elseif node.isMultipleChoiceOption then nType = 'mastery'
      elseif node.ascendancyName then nType = 'ascendancy'
      end
      if nType ~= nodeType then goto continue end
    end

    local matches = false
    if node.name and node.name:lower():find(keyword, 1, true) then
      matches = true
    end

    if not matches and node.sd then
      for _, stat in ipairs(node.sd) do
        if type(stat) == 'string' and stat:lower():find(keyword, 1, true) then
          matches = true
          break
        end
      end
    end

    if not matches and node.modList then
      for _, mod in ipairs(node.modList) do
        local modStr = tostring(mod)
        if modStr:lower():find(keyword, 1, true) then
          matches = true
          break
        end
      end
    end

    if matches then
      local nodeType = 'normal'
      if node.isKeystone then nodeType = 'keystone'
      elseif node.isNotable then nodeType = 'notable'
      elseif node.isJewelSocket then nodeType = 'jewel'
      elseif node.isMultipleChoiceOption then nodeType = 'mastery'
      elseif node.ascendancyName then nodeType = 'ascendancy'
      end

      local stats = {}
      if node.sd then
        for _, stat in ipairs(node.sd) do
          if type(stat) == 'string' then
            table.insert(stats, stat)
          end
        end
      end

      table.insert(results, {
        id = id,
        name = node.name or 'Unnamed',
        type = nodeType,
        stats = stats,
        allocated = allocatedSet[id] == true,
        x = node.x,
        y = node.y,
        orbit = node.orbit,
        orbitIndex = node.orbitIndex,
        ascendancyName = node.ascendancyName,
        -- Blight notables sit off the tree and are reached by anointing, not by
        -- spending a point; callers need to tell them apart from real nodes.
        isBlighted = node.isBlighted == true,
      })
    end

    ::continue::
  end

  -- Sort results: keystones first, then notables, then normal
  table.sort(results, function(a, b)
    local typeOrder = { keystone = 1, notable = 2, jewel = 3, mastery = 4, ascendancy = 5, normal = 6 }
    local aOrder = typeOrder[a.type] or 99
    local bOrder = typeOrder[b.type] or 99
    if aOrder ~= bOrder then
      return aOrder < bOrder
    end
    if (a.name or '') ~= (b.name or '') then
      return (a.name or '') < (b.name or '')
    end
    return a.id < b.id
  end)
  while #results > maxResults do table.remove(results) end

  return { nodes = results, count = #results }
end

-- Returns all allocated mastery nodes and the available effect options for each.
-- Output: { masteries: [ { nodeId, nodeName, allocatedEffect, availableEffects: [{effectId, stat}] } ] }
function M.get_mastery_options()
  if not build or not build.spec then
    return nil, 'build/spec not initialized'
  end
  local spec = build.spec
  local result = {}
  for nodeId, _ in pairs(spec.allocNodes or {}) do
    local node = spec.nodes[nodeId]
    if node and node.isMastery and node.masteryEffects then
      local allocated = spec.masterySelections and spec.masterySelections[nodeId]
      local available = {}
      -- node.masteryEffects is an array of { effect = <id>, stats = {...} }.
      for _, effectData in ipairs(node.masteryEffects) do
        local stat = effectData.stats and table.concat(effectData.stats, ', ') or tostring(effectData.effect)
        table.insert(available, { effectId = effectData.effect, stat = stat })
      end
      table.insert(result, {
        nodeId = nodeId,
        nodeName = node.name or 'Mastery',
        allocatedEffect = allocated,
        availableEffects = available,
      })
    end
  end
  -- pairs() order is not stable across loads; list masteries by node id.
  table.sort(result, function(a, b) return a.nodeId < b.nodeId end)
  return { masteries = result }
end

-- Timeless jewels as PoB actually applied them. For each socketed timeless jewel:
-- its seed, conqueror, whether its lookup table loaded, and every passive it
-- conquered with the stats PoB now gives that passive. A jewel whose `lutLoaded` is
-- false, or that conquers nothing while allocated, is a silent no-op in the calc.
-- Output: { zlib = bool, jewels = [ { itemId, name, socketNodeId, socketAllocated,
--   seed, conqueror = {type, id}, jewelType, lutLoaded, conqueredCount,
--   conquered = [ { nodeId, name, originalName, type, allocated, stats = [string] } ] } ] }
local TIMELESS_TYPE_BY_CONQUEROR = {
  vaal = 1, karui = 2, maraketh = 3, templar = 4, eternal = 5, kalguur = 6,
  abyss_murderous = 7, abyss_searching = 8, abyss_hypnotic = 9, abyss_ghastly = 10, abyss_special = 11,
}
-- zlib stream of the string 'timeless'. Timeless lookup tables are zlib data read
-- through Inflate, so round-tripping a known stream shows whether it can work.
local ZLIB_PROBE = string.char(120, 156, 43, 201, 204, 77, 205, 73, 45, 46, 6, 0, 15, 70, 3, 103)
function M.get_timeless_jewels()
  if not build or not build.spec or not build.itemsTab then return nil, 'build/spec not initialized' end
  local spec = build.spec
  local okInflate, inflated = pcall(function() return Inflate and Inflate(ZLIB_PROBE) end)
  local zlibOk = okInflate and inflated == 'timeless'
  local jewels = {}
  for socketId, itemId in pairs(spec.jewels or {}) do
    local item = build.itemsTab.items[itemId]
    local conqueredBy = item and item.jewelData and item.jewelData.conqueredBy
    if conqueredBy then
      local jewelType = TIMELESS_TYPE_BY_CONQUEROR[conqueredBy.conqueror and conqueredBy.conqueror.type]
      local lut = data and data.timelessJewelLUTs and jewelType and data.timelessJewelLUTs[jewelType]
      local conquered = {}
      for id, node in pairs(spec.nodes) do
        if node.conqueredBy and node.type ~= 'Socket' and node.conqueredBy.id == conqueredBy.id
          and node.conqueredBy.conqueror and node.conqueredBy.conqueror.type == conqueredBy.conqueror.type then
          local original = spec.tree.nodes[id]
          local stats = {}
          for _, line in ipairs(node.sd or {}) do table.insert(stats, line) end
          table.insert(conquered, {
            nodeId = id,
            name = node.dn,
            originalName = original and original.dn or nil,
            type = node.type,
            allocated = spec.allocNodes[id] ~= nil,
            stats = stats,
          })
        end
      end
      table.sort(conquered, function(a, b)
        if a.allocated ~= b.allocated then return a.allocated end
        return a.nodeId < b.nodeId
      end)
      table.insert(jewels, {
        itemId = itemId,
        name = item.title or item.name,
        socketNodeId = socketId,
        socketAllocated = spec.allocNodes[socketId] ~= nil,
        seed = conqueredBy.id,
        conqueror = { type = conqueredBy.conqueror.type, id = conqueredBy.conqueror.id },
        jewelType = jewelType,
        lutLoaded = lut ~= nil and (lut.data ~= nil or next(lut) ~= nil),
        conqueredCount = #conquered,
        conquered = conquered,
      })
    end
  end
  table.sort(jewels, function(a, b) return a.socketNodeId < b.socketNodeId end)
  return { zlib = zlibOk, jewels = jewels }
end


-- Atomic multi-change edit. Every change is validated before anything is touched,
-- the build is snapshotted as XML, and the first change that fails (or raises)
-- reloads the snapshot, so the caller gets either all of the changes or none.
local MAX_BATCH_CHANGES = 25

local function finiteNumbers(tbl)
  local out = {}
  for k, v in pairs(tbl or {}) do
    if type(k) == 'string' and type(v) == 'number' and v == v and v ~= math.huge and v ~= -math.huge then
      out[k] = v
    end
  end
  return out
end

-- Reject a malformed change before the build is touched, so a typo in change 7
-- costs nothing instead of an apply-and-rollback of changes 1-6.
local function validateBatchChange(change)
  if type(change) ~= 'table' then return 'change must be an object' end
  local ctype = change.type
  if ctype == 'equip_item' then
    if type(change.item_text) ~= 'string' or #change.item_text == 0 then return 'equip_item needs item_text' end
    if #change.item_text > MAX_ITEM_TEXT_LENGTH then
      return string.format('item_text too long (max %d bytes)', MAX_ITEM_TEXT_LENGTH)
    end
    if type(change.slot) ~= 'string' or change.slot == '' then return 'equip_item needs slot (an exact PoB slot name such as "Body Armour")' end
  elseif ctype == 'set_config' then
    if type(change.config) ~= 'table' or next(change.config) == nil then return 'set_config needs a non-empty config object' end
  elseif ctype == 'set_tree' then
    if type(change.nodes) ~= 'table' then return 'set_tree needs a nodes array' end
  elseif ctype == 'update_tree_delta' then
    if type(change.addNodes) ~= 'table' and type(change.removeNodes) ~= 'table' then
      return 'update_tree_delta needs addNodes and/or removeNodes'
    end
  elseif ctype == 'set_flask_active' then
    local idx = tonumber(change.index)
    if not idx or idx < 1 or idx > NUM_FLASK_SLOTS or type(change.active) ~= 'boolean' then
      return string.format('set_flask_active needs index 1-%d and a boolean active', NUM_FLASK_SLOTS)
    end
  elseif ctype == 'set_level' then
    local lvl = tonumber(change.level)
    if not lvl or lvl < MIN_PLAYER_LEVEL or lvl > MAX_PLAYER_LEVEL then
      return string.format('set_level needs level %d-%d', MIN_PLAYER_LEVEL, MAX_PLAYER_LEVEL)
    end
  else
    return 'unknown change type: ' .. tostring(ctype)
  end
  return nil
end

-- Returns true on success, or false plus a reason. Ops report failure by
-- returning nil, err; a few also report a partial application in the table
-- they return, which an atomic batch must treat as failure too.
local function applyBatchChange(change)
  local ctype = change.type
  local res, err
  if ctype == 'equip_item' then
    res, err = M.add_item_text({ text = change.item_text, slotName = change.slot })
  elseif ctype == 'set_config' then
    res, err = M.set_config(change.config)
    if res and next(res.rejected or {}) ~= nil then
      local parts = {}
      for key, why in pairs(res.rejected) do table.insert(parts, tostring(key) .. ': ' .. tostring(why)) end
      table.sort(parts)
      return false, 'config rejected (' .. table.concat(parts, '; ') .. ')'
    end
  elseif ctype == 'set_tree' then
    res, err = M.set_tree(change)
  elseif ctype == 'update_tree_delta' then
    res, err = M.update_tree_delta(change)
    if res and res.droppedNodes and #res.droppedNodes > 0 then
      local ids = {}
      for _, id in ipairs(res.droppedNodes) do table.insert(ids, tostring(id)) end
      return false, 'nodes could not be allocated (disconnected or invalid): ' .. table.concat(ids, ', ')
    end
  elseif ctype == 'set_flask_active' then
    res, err = M.set_flask_active(change)
  elseif ctype == 'set_level' then
    res, err = M.set_level(change.level)
  end
  if not res then return false, tostring(err or 'operation failed') end
  return true
end

-- params: { changes = { { type = 'equip_item'|'set_config'|'set_tree'|'update_tree_delta'|
--                                 'set_flask_active'|'set_level', ... }, ... } }
-- Returns { applied, delta } on success. On failure returns nil, message; the
-- message says whether the snapshot was restored and whether the restored build
-- reproduces the original stats.
function M.batch_modify(params)
  if not build or not build.calcsTab then return nil, 'build not initialized' end
  if type(params) ~= 'table' or type(params.changes) ~= 'table' or #params.changes == 0 then
    return nil, 'changes must be a non-empty array'
  end
  local changes = params.changes
  if #changes > MAX_BATCH_CHANGES then
    return nil, string.format('too many changes (max %d)', MAX_BATCH_CHANGES)
  end
  for i, change in ipairs(changes) do
    local bad = validateBatchChange(change)
    if bad then return nil, string.format('change %d invalid: %s (nothing was applied)', i, bad) end
  end
  if type(_G.loadBuildFromXML) ~= 'function' then return nil, 'cannot snapshot: headless wrapper not initialized' end

  local output, err = M.get_main_output()
  if not output then return nil, err end
  local before = finiteNumbers(output)

  -- No snapshot, no batch: without one a mid-batch failure could not be undone.
  local snapshot = build:SaveDB('batch-rollback')
  if type(snapshot) ~= 'string' or #snapshot == 0 then
    return nil, 'cannot snapshot the build, so nothing was applied'
  end
  local buildName = build.buildName and tostring(build.buildName) or 'API Build'

  local function rollback()
    local loaded, loadErr = pcall(_G.loadBuildFromXML, snapshot, buildName)
    if not loaded then return 'ROLLBACK FAILED, the build is in an unknown state: ' .. tostring(loadErr) end
    if not build or not build.calcsTab then return 'ROLLBACK FAILED, the build did not reload' end
    local restored = M.get_main_output()
    if not restored then return 'rolled back, but stats could not be re-read to verify' end
    local after = finiteNumbers(restored)
    local differing = {}
    for k, v in pairs(before) do
      if after[k] == nil or math.abs(after[k] - v) > 1e-6 * math.max(1, math.abs(v)) then
        table.insert(differing, k)
      end
    end
    if #differing > 0 then
      table.sort(differing)
      return string.format('rolled back, but %d stat(s) differ from before (e.g. %s)', #differing, differing[1])
    end
    return 'rolled back, restored build verified identical'
  end

  for i, change in ipairs(changes) do
    local called, ok, why = pcall(applyBatchChange, change)
    if not called then ok, why = false, tostring(ok) end
    if not ok then
      return nil, string.format('change %d (%s) failed: %s; %s', i, tostring(change.type), tostring(why), rollback())
    end
  end

  build.buildFlag = true
  local afterOutput = M.get_main_output()
  if not afterOutput then
    return nil, 'could not read stats after the changes; ' .. rollback()
  end
  local after = finiteNumbers(afterOutput)
  local delta = {}
  for k, v in pairs(after) do
    local b = before[k]
    if b ~= nil and math.abs(v - b) > 1e-6 then
      delta[k] = { before = b, after = v, change = v - b, percent = b ~= 0 and ((v - b) / math.abs(b) * 100) or nil }
    end
  end
  return { applied = #changes, delta = delta }
end

function M.measure_weapon_sets(params)
  if not build or not build.itemsTab or not build.skillsTab or not build.calcsTab then
    return nil, 'build not initialized'
  end
  if type(params) ~= 'table' then return nil, 'invalid params' end
  if type(_G.loadBuildFromXML) ~= 'function' then
    return nil, 'cannot snapshot: headless wrapper not initialized'
  end

  local beforeOutput = M.get_main_output()
  if not beforeOutput then return nil, 'no output available' end
  local before = finiteNumbers(beforeOutput)
  local originalMainSocketGroup = build.mainSocketGroup
  local originalSkillNumber = build.calcsTab.input and build.calcsTab.input.skill_number
  local snapshot = build:SaveDB('weapon-set-measure')
  if type(snapshot) ~= 'string' or #snapshot == 0 then
    return nil, 'cannot snapshot the build, so nothing was measured'
  end
  local buildName = build.buildName and tostring(build.buildName) or 'API Build'

  local function restore()
    local loaded, loadErr = pcall(_G.loadBuildFromXML, snapshot, buildName)
    if not loaded then
      return false, 'ROLLBACK FAILED, the build is in an unknown state: ' .. tostring(loadErr)
    end
    if not build or not build.calcsTab then
      return false, 'ROLLBACK FAILED, the build did not reload'
    end
    build.mainSocketGroup = originalMainSocketGroup
    if build.calcsTab.input and originalSkillNumber ~= nil then
      build.calcsTab.input.skill_number = originalSkillNumber
    end
    local restored = M.get_main_output()
    if not restored then return false, 'rolled back, but stats could not be re-read' end
    local after = finiteNumbers(restored)
    for key, value in pairs(before) do
      if after[key] == nil or math.abs(after[key] - value) > 1e-6 * math.max(1, math.abs(value)) then
        return false, 'ROLLBACK FAILED, stat ' .. tostring(key) .. ' differs from before'
      end
    end
    return true
  end

  local function applyConfig(configTable, label)
    if configTable == nil then return true end
    local configResult, configErr = M.set_config(configTable)
    if not configResult then
      -- set_config applies the keys it accepts before reporting a failure, so
      -- put the snapshot back instead of leaving a half-applied config.
      local restored, restoreErr = restore()
      if not restored then return nil, restoreErr end
      return nil, (label or 'config') .. ' rejected: ' .. tostring(configErr or 'unknown key')
    end
    if configResult.rejected and next(configResult.rejected) then
      local keys = {}
      for key in pairs(configResult.rejected) do table.insert(keys, tostring(key)) end
      table.sort(keys)
      local restored, restoreErr = restore()
      if not restored then return nil, restoreErr end
      return nil, (label or 'config') .. ' rejected: ' .. table.concat(keys, ', ')
    end
    return true
  end

  local baselineOk, baselineErr = applyConfig(params.baseline, 'baseline')
  if not baselineOk then return nil, baselineErr end
  local configOk, configApplyErr = applyConfig(params.config, 'config')
  if not configOk then return nil, configApplyErr end

  local typeNames = {}
  for name, id in pairs(SkillType or {}) do
    if type(id) == 'number' then typeNames[id] = name end
  end

  local function groupMeta(group)
    local weaponTypes, skillTypes, supportGems = {}, {}, {}
    local mainSkill = group.displaySkillList and group.displaySkillList[group.mainActiveSkill or 1]
    local granted = mainSkill and mainSkill.activeEffect and mainSkill.activeEffect.grantedEffect
    if granted then
      if granted.weaponTypes then
        local names = {}
        for weaponType, enabled in pairs(granted.weaponTypes) do
          if enabled and weaponType ~= 'None' then
            table.insert(names, tostring(weaponType))
          end
        end
        table.sort(names)
        if #names > 0 then table.insert(weaponTypes, names) end
      end
      if granted.skillTypes then
        for id, enabled in pairs(granted.skillTypes) do
          if enabled and typeNames[id] then table.insert(skillTypes, typeNames[id]) end
        end
        table.sort(skillTypes)
      end
    end
    if group.gemList then
      for _, gem in ipairs(group.gemList) do
        if gem.enabled ~= false and gem.skillId and (gem.skillId:find('Support') or gem.skillId:find('Meta')) then
          table.insert(supportGems, gem.nameSpec or gem.name or '')
        end
      end
      table.sort(supportGems)
    end
    return weaponTypes, skillTypes, supportGems
  end

  local function readDefense(output)
    -- Missing keys stay nil (JSON null), never 0: "no data" must not look like
    -- "a measured zero" in the TypeScript model.
    local function g(key) return tonumber(output[key]) end
    local function byType(suffix)
      local row = {}
      for _, damageType in ipairs({ 'Physical', 'Fire', 'Cold', 'Lightning', 'Chaos' }) do
        local value = tonumber(output[damageType .. suffix])
        if value ~= nil then row[damageType] = value end
      end
      return row
    end
    return {
      maximumHitTaken = byType('MaximumHitTaken'),
      dotEhp = byType('DotEHP'),
      totalNumberOfHits = g('TotalNumberOfHits'),
      effectiveMovementSpeedMod = g('EffectiveMovementSpeedMod'),
      manaRegenRecovery = g('ManaRegenRecovery'),
      manaLeechGainRate = g('ManaLeechGainRate'),
      lifeRegenRecovery = g('LifeRegenRecovery'),
      lifeLeechGainRate = g('LifeLeechGainRate'),
      shockAvoidChance = g('ShockAvoidChance'),
      freezeAvoidChance = g('FreezeAvoidChance'),
    }
  end

  local function readOffense(output)
    local function g(key) return tonumber(output[key]) end
    return {
      combinedDps = g('CombinedDPS'),
      totalDps = g('TotalDPS'),
      averageDamage = g('AverageDamage') or g('AverageHit'),
      speed = g('Speed'),
      areaOfEffectRadiusMetres = g('AreaOfEffectRadiusMetres'),
      projectileCount = g('ProjectileCount'),
      chainMax = g('ChainMax'),
      pierceCount = g('PierceCount'),
      totalDotDps = g('TotalDotDPS'),
      igniteDps = g('IgniteDPS'),
      igniteDuration = g('IgniteDuration'),
      manaCost = g('ManaCost'),
      manaPerSecondCost = g('ManaPerSecondCost'),
      manaUnreserved = g('ManaUnreserved'),
      manaRegenRecovery = g('ManaRegenRecovery'),
      manaLeechGainRate = g('ManaLeechGainRate'),
      lifeCost = g('LifeCost'),
      lifePerSecondCost = g('LifePerSecondCost'),
      lifeUnreserved = g('LifeUnreserved'),
    }
  end

  local groups = {}
  local weaponTypesBySet = { ['1'] = {}, ['2'] = {} }
  local activeItemSetId = build.itemsTab.activeItemSetId
  local measured, measurementErr = pcall(function()
    for setIndex = 1, 2 do
      build.itemsTab.activeItemSet.useSecondWeaponSet = setIndex == 2
      if build.itemsTab.PopulateSlots then build.itemsTab:PopulateSlots() end
      if build.configTab and build.configTab.BuildModList then build.configTab:BuildModList() end
      build.buildFlag = true

      local setOutput = M.get_main_output()
      if not setOutput then error('no output for weapon set ' .. setIndex) end

      local setWeaponTypes = {}
      for _, slot in pairs(build.itemsTab.slots) do
        if slot.slotName and slot.slotName:match('^Weapon') and slot.weaponSet == setIndex then
          local selId = slot.selItemId or 0
          local item = selId ~= 0 and build.itemsTab.items[selId] or nil
          if item and item.type and item.type ~= '' then
            setWeaponTypes[item.type] = true
          end
        end
      end
      local sortedWeaponTypes = {}
      for weaponType in pairs(setWeaponTypes) do table.insert(sortedWeaponTypes, weaponType) end
      table.sort(sortedWeaponTypes)
      weaponTypesBySet[tostring(setIndex)] = sortedWeaponTypes

      local skillSetId = build.skillsTab.activeSkillSetId or 1
      local skillSet = build.skillsTab.skillSets and build.skillsTab.skillSets[skillSetId]
      local groupList = (skillSet and skillSet.socketGroupList) or build.skillsTab.socketGroupList or {}

      for groupIndex, group in ipairs(groupList) do
        local entry = groups[groupIndex]
        if not entry then
          local weaponTypes, skillTypes, supportGems = groupMeta(group)
          entry = {
            groupIndex = groupIndex,
            label = socketGroupLabel(group, groupIndex),
            slot = group.slot,
            enabled = group.enabled == true,
            weaponTypes = weaponTypes,
            skillTypes = skillTypes,
            supportGems = supportGems,
            perSet = {},
          }
          groups[groupIndex] = entry
        end
        local setKey = tostring(setIndex)
        local slot = group.slot and build.itemsTab.slots[group.slot] or nil
        if group.slot and (not slot or (slot.weaponSet and slot.weaponSet ~= setIndex)) then
          entry.perSet[setKey] = {
            available = false,
            reason = slot and 'inactive weapon set' or 'unknown slot',
          }
        else
          build.mainSocketGroup = groupIndex
          if build.calcsTab.input then build.calcsTab.input.skill_number = groupIndex end
          local groupOutput = M.get_main_output()
          if not groupOutput then
            error('no output for group ' .. groupIndex .. ' set ' .. setIndex)
          end
          local groupStats = readOffense(groupOutput)
          groupStats.available = true
          groupStats.defense = readDefense(groupOutput)
          entry.perSet[setKey] = groupStats
        end
      end
    end
    build.itemsTab.activeItemSet.useSecondWeaponSet = false
  end)

  local restored, restoreErr = restore()
  if not measured then
    local suffix = restored and '' or ('; ' .. tostring(restoreErr))
    return nil, 'measurement failed: ' .. tostring(measurementErr) .. suffix
  end
  if not restored then return nil, restoreErr end

  local sortedGroups = {}
  for _, entry in ipairs(groups) do table.insert(sortedGroups, entry) end
  table.sort(sortedGroups, function(a, b) return a.groupIndex < b.groupIndex end)

  return {
    groups = sortedGroups,
    weaponTypes = weaponTypesBySet,
    weaponSwapSpeedMs = tonumber(beforeOutput.WeaponSwapSpeed) or 0,
    weaponSwapSpeedMod = tonumber(beforeOutput.WeaponSwapSpeedMod) or 1,
    activeItemSetId = activeItemSetId,
    restored = true,
  }
end

-- ---------------------------------------------------------------------------
-- PoB2 parity: sets, loadouts, minions, power report, breakdown, compare,
-- tree versions. Every operation mirrors the corresponding PoB2 tab method;
-- nothing is invented when the data is absent.
-- ---------------------------------------------------------------------------

local SET_KINDS = {
  item = {
    tab = 'itemsTab', sets = 'itemSets', order = 'itemSetOrderList', active = 'activeItemSetId',
    newFn = 'NewItemSet', copyFn = 'CopyItemSet', renameFn = 'RenameItemSet',
    deleteFn = 'DeleteItemSet', selectFn = 'SetActiveItemSet',
  },
  skill = {
    tab = 'skillsTab', sets = 'skillSets', order = 'skillSetOrderList', active = 'activeSkillSetId',
    newFn = 'NewSkillSet', copyFn = 'CopySkillSet', renameFn = 'RenameSkillSet',
    deleteFn = 'DeleteSkillSet', selectFn = 'SetActiveSkillSet',
  },
  config = {
    tab = 'configTab', sets = 'configSets', order = 'configSetOrderList', active = 'activeConfigSetId',
    newFn = 'NewConfigSet', copyFn = 'CopyConfigSet', renameFn = 'RenameConfigSet',
    deleteFn = 'DeleteConfigSet', selectFn = 'SetActiveConfigSet',
  },
}

local function setKindOrError(kind)
  local def = SET_KINDS[kind]
  if not def then
    return nil, "invalid kind '" .. tostring(kind) .. "' (expected item, skill or config)"
  end
  local tab = build and build[def.tab]
  if not tab then return nil, 'build/' .. def.tab .. ' not initialized' end
  return def, tab
end

local function resolveSetId(def, tab, value)
  if value == nil then return nil end
  local numeric = tonumber(value)
  if numeric then return numeric end
  local title = tostring(value)
  for _, id in ipairs(tab[def.order] or {}) do
    local set = (tab[def.sets] or {})[id]
    if set and (set.title or '') == title then return id end
  end
  return nil
end

local function listSets(kind)
  local def, tab = setKindOrError(kind)
  if not def then return nil, tab end
  local sets = {}
  for _, id in ipairs(tab[def.order] or {}) do
    local set = (tab[def.sets] or {})[id]
    if set then
      sets[#sets + 1] = {
        id = id,
        title = set.title or (kind .. ' set ' .. id),
        active = (id == tab[def.active]),
      }
    end
  end
  local title = kind:sub(1, 1):upper() .. kind:sub(2)
  return { kind = kind, label = title, sets = sets, activeId = tab[def.active] }
end

local function activeSetId(kind)
  local def, tab = setKindOrError(kind)
  if not def then return nil end
  return tab[def.active]
end

-- params: { kind, action, id?, name?, copyFrom?, activate? }
function M.set_manage(params)
  if not build then return nil, 'build not initialized' end
  if type(params) ~= 'table' then return nil, 'invalid params' end
  local kind = tostring(params.kind or ''):lower()
  local def, tab = setKindOrError(kind)
  if not def then return nil, tab end
  local action = tostring(params.action or 'list'):lower()

  if action == 'list' then
    return listSets(kind)
  elseif action == 'create' then
    local name = params.name and tostring(params.name) or nil
    local set = tab[def.newFn](tab, nil, name)
    if not set then return nil, 'PoB2 refused to create a ' .. kind .. ' set' end
    if not set.title then set.title = kind .. ' set ' .. set.id end
    if params.activate ~= false then
      tab[def.selectFn](tab, set.id)
    end
  elseif action == 'copy' then
    local sourceId = resolveSetId(def, tab, params.copyFrom or params.id or tab[def.active])
    if not sourceId or not (tab[def.sets] or {})[sourceId] then
      return nil, string.format('%s set id %s not found', kind, tostring(params.copyFrom or params.id))
    end
    local name = params.name and tostring(params.name) or nil
    local set = tab[def.copyFn](tab, sourceId, name)
    if not set then return nil, 'PoB2 refused to copy the ' .. kind .. ' set' end
    if params.activate == true then tab[def.selectFn](tab, set.id) end
  elseif action == 'rename' then
    local id = resolveSetId(def, tab, params.id)
    if not id or not (tab[def.sets] or {})[id] then
      return nil, string.format('%s set id %s not found', kind, tostring(params.id))
    end
    if params.name == nil or tostring(params.name) == '' then
      return nil, 'rename requires a non-empty name'
    end
    tab[def.renameFn](tab, id, tostring(params.name))
  elseif action == 'delete' then
    local id = resolveSetId(def, tab, params.id)
    local order = tab[def.order] or {}
    local index
    for i, value in ipairs(order) do if value == id then index = i break end end
    if not id or not index then
      return nil, string.format('%s set id %s not found', kind, tostring(params.id))
    end
    if #order <= 1 then return nil, string.format('cannot delete the only remaining %s set', kind) end
    local wasActive = (id == tab[def.active])
    tab[def.deleteFn](tab, id, index)
    if wasActive then
      local nextIndex = math.min(index, #(tab[def.order] or {}))
      local nextId = (tab[def.order] or {})[nextIndex]
      if nextId then tab[def.selectFn](tab, nextId) end
    end
  elseif action == 'select' then
    local id = resolveSetId(def, tab, params.id)
    if not id or not (tab[def.sets] or {})[id] then
      return nil, string.format('%s set id %s not found', kind, tostring(params.id))
    end
    tab[def.selectFn](tab, id)
  else
    return nil, "invalid action '" .. action .. "' (list, create, copy, rename, delete, select)"
  end

  build.modFlag = true
  M.get_main_output()
  return listSets(kind)
end

-- Loadouts are a PoB2 view over matching spec + item + skill + config sets.
local function listLoadouts()
  if not build or not build.SyncLoadouts then return nil, 'build/SyncLoadouts not available' end
  build:SyncLoadouts()
  local loadouts = {}
  local activeSpec = build.treeTab and build.treeTab.activeSpec
  local activeItem = build.itemsTab and build.itemsTab.activeItemSetId
  local activeSkill = build.skillsTab and build.skillsTab.activeSkillSetId
  local activeConfig = build.configTab and build.configTab.activeConfigSetId
  for _, spec in ipairs(build.loadoutsList or {}) do
    local specId
    for i, candidate in ipairs(build.treeTab.specList) do
      if candidate == spec then specId = i break end
    end
    local name = spec.title or 'Default'
    local resolved = build:GetLoadoutByName(name) or {}
    loadouts[#loadouts + 1] = {
      name = name,
      specId = resolved.specId or specId,
      itemSetId = resolved.itemSetId,
      skillSetId = resolved.skillSetId,
      configSetId = resolved.configSetId,
      active = (resolved.specId == activeSpec and resolved.itemSetId == activeItem
        and resolved.skillSetId == activeSkill and resolved.configSetId == activeConfig),
    }
  end
  return loadouts
end

local function loadoutResult()
  local loadouts, err = listLoadouts()
  if not loadouts then return nil, err end
  return { loadouts = loadouts, count = #loadouts }
end

-- params: { action, name?, copyFrom?, nextName?, specId?, itemSetId?, skillSetId?, configSetId?, activate? }
function M.loadout_manage(params)
  if not build then return nil, 'build not initialized' end
  if type(params) ~= 'table' then return nil, 'invalid params' end
  local action = tostring(params.action or 'list'):lower()
  local name = params.name and tostring(params.name) or nil

  if action == 'list' then
    return loadoutResult()
  end
  if action == 'sync' then
    build:SyncLoadouts()
    return loadoutResult()
  end
  if action == 'reorder' then
    local from = tonumber(params.fromIndex or params.from)
    local to = tonumber(params.toIndex or params.to)
    if not from or not to then return nil, 'reorder requires from and to (1-based indices)' end
    build:ReorderLoadout(from, to)
    build.modFlag = true
    M.get_main_output()
    return loadoutResult()
  end

  if action == 'create' or action == 'copy' then
    if not name or name == '' then return nil, action .. ' requires a non-empty name' end
    -- GetLoadoutByName returns a partial table when only one set exists, so the
    -- duplicate check must look at spec titles rather than at that helper.
    for _, spec in ipairs(build.treeTab and build.treeTab.specList or {}) do
      if (spec.title or 'Default') == name then
        return nil, 'loadout "' .. name .. '" already exists'
      end
    end
    if action == 'create' then
      local ids = { specId = params.specId, itemSetId = params.itemSetId, skillSetId = params.skillSetId, configSetId = params.configSetId }
      if ids.specId or ids.itemSetId or ids.skillSetId or ids.configSetId then
        build:CustomLoadout(tonumber(ids.specId) or -1, tonumber(ids.itemSetId) or -1,
          tonumber(ids.skillSetId) or -1, tonumber(ids.configSetId) or -1, name)
      else
        build:NewLoadout(name)
      end
    else
      local source = params.copyFrom and tostring(params.copyFrom) or nil
      local sourceLoadout = source and build:GetLoadoutByName(source) or nil
      if not sourceLoadout or not sourceLoadout.specId then
        return nil, 'copyFrom loadout "' .. tostring(source) .. '" not found'
      end
      build:CopyLoadout(source, name)
    end
  elseif action == 'rename' then
    local oldName = params.copyFrom and tostring(params.copyFrom) or name
    local newName = params.name and tostring(params.name) or (params.nextName and tostring(params.nextName))
    if not oldName or not newName then return nil, 'rename requires copyFrom (old name) and name (new name)' end
    local oldLoadout = build:GetLoadoutByName(oldName)
    if not oldLoadout or not oldLoadout.specId then return nil, 'loadout "' .. oldName .. '" not found' end
    build:RenameLoadout(oldName, newName)
  elseif action == 'delete' then
    local doomed = name and build:GetLoadoutByName(name) or nil
    if not doomed or not doomed.specId then
      return nil, 'loadout "' .. tostring(name) .. '" not found'
    end
    if #(build.treeTab.specList or {}) <= 1 then return nil, 'cannot delete the only remaining loadout' end
    local nextName = params.nextName and tostring(params.nextName) or nil
    if not nextName then
      for _, spec in ipairs(build.treeTab.specList or {}) do
        local title = spec.title or 'Default'
        if title ~= name then nextName = title break end
      end
    end
    build:DeleteLoadout(name, nextName)
    -- 0.25.0's GetLoadoutByName can fail to resolve the fallback title after a
    -- delete, leaving the active set ids pointing at removed sets. CalcSetup
    -- then indexes a nil set; fall back to the first remaining set explicitly.
    if build.skillsTab and not build.skillsTab.skillSets[build.skillsTab.activeSkillSetId] then
      build.skillsTab:SetActiveSkillSet(build.skillsTab.skillSetOrderList[1])
    end
    if build.itemsTab and not build.itemsTab.itemSets[build.itemsTab.activeItemSetId] then
      build.itemsTab:SetActiveItemSet(build.itemsTab.itemSetOrderList[1])
    end
    if build.configTab and not build.configTab.configSets[build.configTab.activeConfigSetId] then
      build.configTab:SetActiveConfigSet(build.configTab.configSetOrderList[1])
    end
    if build.treeTab and not build.treeTab.specList[build.treeTab.activeSpec] then
      build.treeTab:SetActiveSpec(1)
    end
  elseif action == 'select' then
    if not name then return nil, 'select requires a name' end
    local loadout = build:GetLoadoutByName(name)
    if not loadout or not loadout.specId then return nil, 'loadout "' .. name .. '" not found' end
    build:SetActiveLoadout(loadout)
  else
    return nil, "invalid action '" .. action .. "' (list, sync, reorder, create, copy, rename, delete, select)"
  end

  build.modFlag = true
  M.get_main_output()
  return loadoutResult()
end

-- Active main skill's minion dropdown data, matching Build.lua 2008-2066.
local function minionContext()
  if not build or not build.skillsTab then return nil, 'build/skillsTab not initialized' end
  local groupIndex = tonumber(build.mainSocketGroup) or 1
  local group = (build.skillsTab.socketGroupList or {})[groupIndex]
  if not group then return nil, 'main socket group ' .. groupIndex .. ' not found' end
  local skillIndex = tonumber(group.mainActiveSkill) or 1
  local display = group.displaySkillList and group.displaySkillList[skillIndex]
  if not display then return nil, 'main active skill has no calculation entry' end
  local effect = display.activeEffect
  local src = effect and effect.srcInstance
  local granted = effect and effect.grantedEffect
  local activeSkill = display.activeSkill
  local minionList = (activeSkill and activeSkill.minionList) or (granted and granted.minionList) or {}
  return {
    group = group,
    groupIndex = groupIndex,
    skillIndex = skillIndex,
    display = display,
    effect = effect,
    src = src,
    granted = granted,
    activeSkill = activeSkill,
    minionList = minionList,
  }
end

local function minionOptions()
  local ctx, err = minionContext()
  if not ctx then return nil, err end
  local src = ctx.src or {}
  local minions = {}
  for _, id in ipairs(ctx.minionList) do
    local data = data.minions and data.minions[id]
    minions[#minions + 1] = {
      id = id,
      name = data and data.name or tostring(id),
      category = data and data.monsterCategory or nil,
      hasItemSet = ctx.granted and ctx.granted.minionHasItemSet or false,
    }
  end
  local skills = {}
  local minion = ctx.activeSkill and ctx.activeSkill.minion
  if minion and minion.activeSkillList then
    for i, skill in ipairs(minion.activeSkillList) do
      skills[#skills + 1] = {
        index = i,
        name = skill.activeEffect and skill.activeEffect.grantedEffect and skill.activeEffect.grantedEffect.name or ('Skill ' .. i),
      }
    end
  end
  local statSets = {}
  local selectedSkill = tonumber(src.skillMinionSkill) or 1
  if minion and minion.activeSkillList and minion.activeSkillList[selectedSkill] then
    local granted = minion.activeSkillList[selectedSkill].activeEffect
      and minion.activeSkillList[selectedSkill].activeEffect.grantedEffect
    for i, statSet in ipairs(granted and granted.statSets or {}) do
      statSets[#statSets + 1] = { index = i, label = statSet.label or ('Stat set ' .. i) }
    end
  end
  local itemSets = {}
  for _, id in ipairs(build.itemsTab and build.itemsTab.itemSetOrderList or {}) do
    local set = build.itemsTab.itemSets[id]
    if set then itemSets[#itemSets + 1] = { id = id, title = set.title or ('Item set ' .. id) } end
  end
  local output = build.calcsTab and build.calcsTab.mainOutput
  return {
    activeSkill = ctx.granted and ctx.granted.name,
    groupLabel = ctx.group.label,
    groupIndex = ctx.groupIndex,
    minionHasItemSet = ctx.granted and ctx.granted.minionHasItemSet or false,
    minionList = minions,
    minionSkills = skills,
    statSets = statSets,
    itemSets = itemSets,
    current = {
      minionId = src.skillMinion,
      skillIndex = src.skillMinionSkill,
      statSetIndex = src.skillMinionSkillStatSetIndexLookup
        and src.skillMinionSkillStatSetIndexLookup[ctx.granted and ctx.granted.id or '']
        and src.skillMinionSkillStatSetIndexLookup[ctx.granted and ctx.granted.id or ''][selectedSkill] or nil,
      itemSetId = src.skillMinionItemSet,
    },
    minionCombinedDPS = output and output.Minion and output.Minion.CombinedDPS or nil,
  }
end

function M.minion_options()
  if not build then return nil, 'build not initialized' end
  local group = build.skillsTab and (build.skillsTab.socketGroupList or {})[tonumber(build.mainSocketGroup) or 1]
  if not group then
    local itemSets = {}
    for _, id in ipairs(build.itemsTab and build.itemsTab.itemSetOrderList or {}) do
      local set = build.itemsTab.itemSets[id]
      if set then itemSets[#itemSets + 1] = { id = id, title = set.title or ('Item set ' .. id) } end
    end
    return {
      activeSkill = nil,
      minionHasItemSet = false,
      minionList = {},
      minionSkills = {},
      statSets = {},
      itemSets = itemSets,
      current = {},
    }
  end
  return minionOptions()
end

-- params: { action, minionId?, skillIndex?, statSetIndex?, itemSetId?, itemText?, slot? }
function M.minion_manage(params)
  if not build then return nil, 'build not initialized' end
  if type(params) ~= 'table' then return nil, 'invalid params' end
  local action = tostring(params.action or 'options'):lower()
  if action == 'options' then return minionOptions() end

  local ctx, err = minionContext()
  if not ctx then return nil, err end
  local src = ctx.src
  if not src then return nil, 'main skill has no srcInstance' end

  if action == 'select' then
    local id = params.minionId and tostring(params.minionId) or nil
    if not id then return nil, 'select requires minionId' end
    local found = false
    for _, candidate in ipairs(ctx.minionList) do if candidate == id then found = true break end end
    if not found then return nil, 'minion "' .. id .. '" is not offered by the main skill' end
    src.skillMinion = id
    src.skillMinionCalcs = id
  elseif action == 'set_skill' then
    local index = tonumber(params.skillIndex)
    local list = ctx.activeSkill and ctx.activeSkill.minion and ctx.activeSkill.minion.activeSkillList
    if not index or not list or not list[index] then
      return nil, 'skillIndex must be 1..' .. tostring(list and #list or 0)
    end
    src.skillMinionSkill = index
    src.skillMinionSkillCalcs = index
  elseif action == 'set_stat_set' then
    local index = tonumber(params.statSetIndex)
    local list = ctx.activeSkill and ctx.activeSkill.minion and ctx.activeSkill.minion.activeSkillList
    local selected = list and list[tonumber(src.skillMinionSkill) or 1]
    local granted = selected and selected.activeEffect and selected.activeEffect.grantedEffect
    if not index or not granted or not granted.statSets or not granted.statSets[index] then
      return nil, 'statSetIndex must be 1..' .. tostring(granted and granted.statSets and #granted.statSets or 0)
    end
    local effectId = granted.id
    src.skillMinionSkillStatSetIndexLookup = src.skillMinionSkillStatSetIndexLookup or {}
    src.skillMinionSkillStatSetIndexLookup[effectId] = src.skillMinionSkillStatSetIndexLookup[effectId] or {}
    src.skillMinionSkillStatSetIndexLookup[effectId][tonumber(src.skillMinionSkill) or 1] = index
    src.skillMinionSkillStatSetIndexLookupCalcs = src.skillMinionSkillStatSetIndexLookupCalcs or {}
    src.skillMinionSkillStatSetIndexLookupCalcs[effectId] = src.skillMinionSkillStatSetIndexLookupCalcs[effectId] or {}
    src.skillMinionSkillStatSetIndexLookupCalcs[effectId][tonumber(src.skillMinionSkillCalcs or src.skillMinionSkill) or 1] = index
  elseif action == 'set_item_set' then
    local id = tonumber(params.itemSetId)
    if not id or not build.itemsTab or not build.itemsTab.itemSets[id] then
      return nil, 'item set id ' .. tostring(params.itemSetId) .. ' not found'
    end
    src.skillMinionItemSet = id
    src.skillMinionItemSetCalcs = id
  elseif action == 'equip_item' then
    local text = params.itemText and tostring(params.itemText) or ''
    local id = tonumber(params.itemSetId)
    if text == '' then return nil, 'equip_item requires itemText' end
    if not id or not build.itemsTab or not build.itemsTab.itemSets[id] then
      return nil, 'item set id ' .. tostring(params.itemSetId) .. ' not found'
    end
    local ok, item = pcall(Compat.construct, 'Item', text)
    if not ok or not item then return nil, 'could not parse item text: ' .. tostring(item) end
    build.itemsTab:AddItem(item, true)
    build.itemsTab:EquipItemInSet(item, id)
    if build.itemsTab.PopulateSlots then build.itemsTab:PopulateSlots() end
  elseif action == 'remove_item' then
    local id = tonumber(params.itemSetId)
    local slot = params.slot and tostring(params.slot) or nil
    if not id or not build.itemsTab or not build.itemsTab.itemSets[id] then
      return nil, 'item set id ' .. tostring(params.itemSetId) .. ' not found'
    end
    if not slot then return nil, 'remove_item requires slot' end
    local set = build.itemsTab.itemSets[id]
    if not set[slot] then return nil, 'slot "' .. slot .. '" not found in item set ' .. id end
    set[slot].selItemId = 0
    if id == build.itemsTab.activeItemSetId and build.itemsTab.slots[slot] then
      build.itemsTab.slots[slot]:SetSelItemId(0)
    end
    if build.itemsTab.PopulateSlots then build.itemsTab:PopulateSlots() end
  else
    return nil, "invalid action '" .. action .. "' (options, select, set_skill, set_stat_set, set_item_set, equip_item, remove_item)"
  end

  build.modFlag = true
  M.get_main_output()
  return minionOptions()
end

local function powerStatList()
  local list = {}
  for _, entry in ipairs(data.powerStatList or {}) do
    list[#list + 1] = {
      label = entry.label,
      stat = entry.stat,
      combinedOffDef = entry.combinedOffDef == true,
      ignoreForNodes = entry.ignoreForNodes == true,
      ignoreForItems = entry.ignoreForItems == true,
      lowerIsBetter = entry.lowerIsBetter == true,
    }
  end
  return list
end

local function findPowerStat(params)
  local wanted = params.stat and tostring(params.stat) or nil
  local wantedLabel = params.label and tostring(params.label):lower() or nil
  for _, entry in ipairs(data.powerStatList or {}) do
    if wanted and entry.stat and entry.stat:lower() == wanted:lower() then return entry end
    if wantedLabel and entry.label and entry.label:lower() == wantedLabel then return entry end
  end
  return nil
end

local function cleanText(value)
  local text = tostring(value)
  text = text:gsub("%^x%x%x%x%x%x%x", ''):gsub("%^%d", '')
  return text
end

local function copyRows(rows, cols)
  local out = {}
  for _, row in ipairs(rows or {}) do
    local item = {}
    for _, col in ipairs(cols or {}) do
      local value = row[col.key]
      if type(value) == 'string' then value = cleanText(value) end
      if type(value) == 'number' or type(value) == 'string' or type(value) == 'boolean' then
        item[col.key] = value
      end
    end
    out[#out + 1] = item
  end
  return out
end

-- params: { action = 'list'|'report', stat?, label?, limit? }
function M.power_report(params)
  if not build or not build.calcsTab or not build.spec then return nil, 'build not initialized' end
  params = type(params) == 'table' and params or {}
  local action = tostring(params.action or 'report'):lower()
  if action == 'list' then
    return { stats = powerStatList() }
  end
  if action ~= 'report' then
    return nil, "invalid action '" .. action .. "' (list, report)"
  end

  local entry = findPowerStat(params)
  if not entry then
    return nil, 'unknown power stat; use action=list to see available stats'
  end
  if not build.calcsTab.mainOutput then
    return nil, 'no calculated main skill; select a skill group before running the power report'
  end

  local calcsTab = build.calcsTab
  local started = GetTime()
  calcsTab.powerStat = entry
  calcsTab.powerBuildFlag = true
  calcsTab.powerBuilder = coroutine.create(calcsTab.PowerBuilder)
  local steps = 0
  while coroutine.status(calcsTab.powerBuilder) ~= 'dead' do
    local ok, resumeErr = coroutine.resume(calcsTab.powerBuilder, calcsTab)
    if not ok then return nil, 'power report failed: ' .. tostring(resumeErr) end
    steps = steps + 1
    if steps > 100000 then return nil, 'power report exceeded 100000 steps' end
  end

  local displayStat
  for _, ds in ipairs(build.displayStats or {}) do
    if entry.stat and ds.stat == entry.stat then displayStat = ds break end
  end
  displayStat = displayStat or { fmt = '.1f' }
  local multiplier = (displayStat.pc or displayStat.mod) and 100 or 1

  local nodes = {}
  local mainEnv = calcsTab.mainEnv or {}
  for nodeId, node in pairs(build.spec.nodes or {}) do
    local isAlloc = node.alloc or (mainEnv.grantedPassives and mainEnv.grantedPassives[nodeId])
    if (node.type == 'Normal' or node.type == 'Keystone' or node.type == 'Notable') and not node.ascendancyName then
      local pathDist
      if isAlloc then
        pathDist = (not node.depends or #node.depends == 0) and 1 or #node.depends
      else
        pathDist = node.power and node.power.distance or ((not node.path or #node.path == 0) and 1 or #node.path)
      end
      local power = (node.power and node.power.singleStat or 0) * multiplier
      local pathPower = (node.power and node.power.pathPower or 0) / pathDist * multiplier
      nodes[#nodes + 1] = {
        id = nodeId,
        name = node.dn or node.name,
        type = node.type,
        power = power,
        pathPower = pathPower,
        pathDist = pathDist,
        allocated = isAlloc and true or false,
        offence = node.power and node.power.offence or nil,
        defence = node.power and node.power.defence or nil,
      }
    end
  end
  table.sort(nodes, function(a, b) return math.abs(a.power) > math.abs(b.power) end)
  local total = #nodes
  local limit = math.max(1, math.min(tonumber(params.limit) or 50, 500))
  local trimmed = {}
  for i = 1, math.min(limit, #nodes) do trimmed[#trimmed + 1] = nodes[i] end

  return {
    stat = entry.stat,
    label = entry.label,
    combinedOffDef = entry.combinedOffDef == true,
    total = total,
    returned = #trimmed,
    ms = GetTime() - started,
    steps = steps,
    nodes = trimmed,
  }
end

-- params: { action = 'list'|'get', key?, actor? = 'player'|'minion' }
function M.breakdown(params)
  if not build or not build.calcsTab then return nil, 'build not initialized' end
  params = type(params) == 'table' and params or {}
  local actorName = tostring(params.actor or 'player'):lower()
  local env = build.calcsTab.calcsEnv or {}
  local actor = actorName == 'minion' and env.minion or env.player
  if not actor or not actor.breakdown then
    return nil, 'no ' .. actorName .. ' breakdown data (load a build and calculate first)'
  end
  local action = tostring(params.action or 'list'):lower()
  if action == 'list' then
    local keys = {}
    for key, value in pairs(actor.breakdown) do
      keys[#keys + 1] = {
        key = key,
        lines = type(value) == 'table' and #value or 0,
        radius = type(value) == 'table' and value.radius ~= nil or false,
        hasTable = type(value) == 'table' and (value.rowList ~= nil or value.reservations ~= nil
          or value.damageTypes ~= nil or value.slots ~= nil) or false,
      }
    end
    table.sort(keys, function(a, b) return a.key < b.key end)
    return { actor = actorName, count = #keys, keys = keys }
  end
  if action ~= 'get' then
    return nil, "invalid action '" .. action .. "' (list, get)"
  end
  local key = params.key and tostring(params.key) or nil
  if not key or not actor.breakdown[key] then
    local available = {}
    for name in pairs(actor.breakdown) do available[#available + 1] = name end
    table.sort(available)
    return nil, 'breakdown key "' .. tostring(key) .. '" not found. Available: ' .. table.concat(available, ', ')
  end
  local entry = actor.breakdown[key]
  local lines = {}
  for i, line in ipairs(entry) do lines[i] = cleanText(line) end
  local tables = {}
  local function addTable(kind, list, cols, label, footer)
    tables[#tables + 1] = {
      kind = kind,
      label = label,
      footer = footer,
      columns = cols,
      rows = copyRows(list, cols),
    }
  end
  if entry.rowList and entry.colList then
    addTable('rows', entry.rowList, entry.colList, entry.label, entry.footer)
  end
  if entry.reservations then
    addTable('reservations', entry.reservations, {
      { label = 'Skill', key = 'skillName' }, { label = 'Base', key = 'base' },
      { label = 'MCM', key = 'mult' }, { label = 'More/less', key = 'more' },
      { label = 'Inc/red', key = 'inc' }, { label = 'Efficiency', key = 'efficiency' },
      { label = 'Efficiency More/less', key = 'efficiencyMore' }, { label = 'Count', key = 'count' },
      { label = 'Reservation', key = 'total' },
    })
  end
  if entry.damageTypes then
    addTable('damageTypes', entry.damageTypes, {
      { label = 'From', key = 'source' }, { label = 'Base', key = 'base' },
      { label = 'Inc/red', key = 'inc' }, { label = 'More/less', key = 'more' },
      { label = 'Converted Damage', key = 'convSrc' }, { label = 'Total', key = 'total' },
      { label = 'Conversion', key = 'convDst' },
    })
  end
  if entry.slots then
    addTable('slots', entry.slots, {
      { label = 'Base', key = 'base' }, { label = 'Inc/red', key = 'inc' },
      { label = 'More/less', key = 'more' }, { label = 'Total', key = 'total' },
      { label = 'Source', key = 'source' }, { label = 'Name', key = 'sourceLabel' },
    })
  end
  return {
    actor = actorName,
    key = key,
    lines = lines,
    radius = entry.radius,
    tables = tables,
    hasModList = entry.modList ~= nil and #(entry.modList or {}) > 0,
  }
end

local COMPARE_STATS = {
  'CombinedDPS', 'TotalDPS', 'TotalDotDPS', 'TotalEHP', 'Life', 'EnergyShield', 'Mana',
  'Armour', 'Evasion', 'Ward', 'FireResist', 'ColdResist', 'LightningResist', 'ChaosResist',
  'Str', 'Dex', 'Int', 'Spirit', 'SpiritUnreserved',
}

local function statValue(output, key)
  if not output then return nil end
  local value = output[key]
  if type(value) == 'number' then return value end
  if output.Minion and type(output.Minion[key]) == 'number' then return output.Minion[key] end
  return nil
end

local function compareEntries()
  return build and build.compareTab and build.compareTab.compareEntries or {}
end

local function compareEntryAt(index)
  local entries = compareEntries()
  local i = tonumber(index) or (build.compareTab and build.compareTab.activeCompareIndex) or 1
  if entries[i] then return entries[i], i end
  return nil, i
end

local function configLabelMap()
  local map = {}
  local ok, varList = pcall(LoadModule, 'Modules/ConfigOptions')
  if ok and type(varList) == 'table' then
    for _, varData in ipairs(varList) do
      if varData.var then map[varData.var] = varData.label or varData.var end
    end
  end
  return map
end

local function countKeys(value)
  local n = 0
  for _ in pairs(value or {}) do n = n + 1 end
  return n
end

local function compareSummary(index)
  local entry, i = compareEntryAt(index)
  if not entry then return nil, 'compare build ' .. tostring(index) .. ' not found; use action=list' end
  local primary = build.calcsTab and build.calcsTab.mainOutput
  local other = entry.calcsTab and entry.calcsTab.mainOutput
  local stats = {}
  for _, key in ipairs(COMPARE_STATS) do
    local a, b = statValue(primary, key), statValue(other, key)
    if a ~= nil or b ~= nil then
      stats[#stats + 1] = { key = key, primary = a, compare = b, delta = (b or 0) - (a or 0) }
    end
  end
  local primaryNodes = {}
  for id in pairs(build.spec and build.spec.allocNodes or {}) do primaryNodes[id] = true end
  local otherNodes = {}
  for id in pairs(entry.spec and entry.spec.allocNodes or {}) do otherNodes[id] = true end
  local added, removed = {}, {}
  for id in pairs(otherNodes) do if not primaryNodes[id] then added[#added + 1] = id end end
  for id in pairs(primaryNodes) do if not otherNodes[id] then removed[#removed + 1] = id end end
  table.sort(added); table.sort(removed)

  local items = {}
  if build.itemsTab and entry.itemsTab then
    for slotName, slot in pairs(build.itemsTab.slots or {}) do
      if not slot.nodeId then
        local a = build.itemsTab.activeItemSet and build.itemsTab.activeItemSet[slotName]
        local b = entry.itemsTab.activeItemSet and entry.itemsTab.activeItemSet[slotName]
        local aItem = a and build.itemsTab.items[a.selItemId]
        local bItem = b and entry.itemsTab.items[b.selItemId]
        local aName = aItem and aItem.name or ''
        local bName = bItem and bItem.name or ''
        if aName ~= bName then
          items[#items + 1] = { slot = slotName, primary = aName, compare = bName }
        end
      end
    end
  end
  table.sort(items, function(x, y) return x.slot < y.slot end)

  return {
    index = i,
    label = entry.label,
    stats = stats,
    tree = { added = added, removed = removed, primaryNodes = countKeys(build.spec.allocNodes), compareNodes = countKeys(entry.spec.allocNodes) },
    items = items,
  }
end

local function runPowerReportFor(targetBuild, entry, params)
  if not targetBuild or not targetBuild.calcsTab or not targetBuild.spec then
    return nil, 'comparison build has no calculation state'
  end
  if not targetBuild.calcsTab.mainOutput then
    return nil, 'comparison build has no calculated main skill'
  end
  local calcsTab = targetBuild.calcsTab
  local started = GetTime()
  calcsTab.powerStat = entry
  calcsTab.powerBuildFlag = true
  calcsTab.powerBuilder = coroutine.create(calcsTab.PowerBuilder)
  local steps = 0
  while coroutine.status(calcsTab.powerBuilder) ~= 'dead' do
    local ok, resumeErr = coroutine.resume(calcsTab.powerBuilder, calcsTab)
    if not ok then return nil, 'power report failed: ' .. tostring(resumeErr) end
    steps = steps + 1
    if steps > 100000 then return nil, 'power report exceeded 100000 steps' end
  end
  local displayStat
  for _, ds in ipairs(targetBuild.displayStats or {}) do
    if entry.stat and ds.stat == entry.stat then displayStat = ds break end
  end
  displayStat = displayStat or { fmt = '.1f' }
  local multiplier = (displayStat.pc or displayStat.mod) and 100 or 1
  local nodes = {}
  local mainEnv = calcsTab.mainEnv or {}
  for nodeId, node in pairs(targetBuild.spec.nodes or {}) do
    local isAlloc = node.alloc or (mainEnv.grantedPassives and mainEnv.grantedPassives[nodeId])
    if (node.type == 'Normal' or node.type == 'Keystone' or node.type == 'Notable') and not node.ascendancyName then
      local pathDist
      if isAlloc then
        pathDist = (not node.depends or #node.depends == 0) and 1 or #node.depends
      else
        pathDist = node.power and node.power.distance or ((not node.path or #node.path == 0) and 1 or #node.path)
      end
      local power = (node.power and node.power.singleStat or 0) * multiplier
      local pathPower = (node.power and node.power.pathPower or 0) / pathDist * multiplier
      nodes[#nodes + 1] = {
        id = nodeId, name = node.dn or node.name, type = node.type,
        power = power, pathPower = pathPower, pathDist = pathDist,
        allocated = isAlloc and true or false,
        offence = node.power and node.power.offence or nil,
        defence = node.power and node.power.defence or nil,
      }
    end
  end
  table.sort(nodes, function(a, b) return math.abs(a.power) > math.abs(b.power) end)
  local total = #nodes
  local limit = math.max(1, math.min(tonumber(params.limit) or 50, 500))
  local trimmed = {}
  for i = 1, math.min(limit, #nodes) do trimmed[i] = nodes[i] end
  return {
    stat = entry.stat, label = entry.label, combinedOffDef = entry.combinedOffDef == true,
    total = total, returned = #trimmed, ms = GetTime() - started, steps = steps, nodes = trimmed,
  }
end

local function compareConfigDiff(index)
  local entry, i = compareEntryAt(index)
  if not entry then return nil, 'compare build ' .. tostring(index) .. ' not found; use action=list' end
  local labels = configLabelMap()
  local a = build.configTab and build.configTab.input or {}
  local b = entry.configTab and entry.configTab.input or {}
  local keys, seen = {}, {}
  for key in pairs(a) do if not seen[key] then seen[key] = true; keys[#keys + 1] = key end end
  for key in pairs(b) do if not seen[key] then seen[key] = true; keys[#keys + 1] = key end end
  table.sort(keys)
  local diff = {}
  for _, key in ipairs(keys) do
    local left, right = a[key], b[key]
    if left ~= right then
      diff[#diff + 1] = { key = key, label = labels[key] or key, primary = left, compare = right }
    end
  end
  return { index = i, label = entry.label, changes = diff, count = #diff }
end

-- params: { action, buildName?, code?, label?, index?, slot?, andUse? }
function M.compare_manage(params)
  if not build or not build.compareTab then return nil, 'build/compareTab not initialized' end
  params = type(params) == 'table' and params or {}
  local action = tostring(params.action or 'list'):lower()
  local tab = build.compareTab

  if action == 'list' then
    local entries = {}
    for i, entry in ipairs(compareEntries()) do
      local output = entry.calcsTab and entry.calcsTab.mainOutput
      entries[#entries + 1] = {
        index = i,
        label = entry.label,
        combinedDPS = output and output.CombinedDPS or nil,
        totalDPS = output and output.TotalDPS or nil,
        totalEHP = output and output.TotalEHP or nil,
        active = (i == tab.activeCompareIndex),
      }
    end
    return { entries = entries, count = #entries, activeIndex = tab.activeCompareIndex }
  elseif action == 'import_xml' then
    local xml = params.xml and tostring(params.xml) or ''
    if xml == '' then return nil, 'import_xml requires xml text (the handler reads the file)' end
    local label = params.label and tostring(params.label) or 'Compared build'
    if not tab:ImportBuild(xml, label) then return nil, 'PoB2 could not import the comparison build' end
  elseif action == 'import_code' then
    local code = params.code and tostring(params.code) or ''
    if code == '' then return nil, 'import_code requires code' end
    if not tab:ImportFromCode(code) then return nil, 'PoB2 could not import the comparison code' end
  elseif action == 'select' then
    local index = tonumber(params.index)
    if not index or not compareEntries()[index] then
      return nil, 'compare build ' .. tostring(params.index) .. ' not found'
    end
    tab.activeCompareIndex = index
    if tab.UpdateBuildSelector then pcall(function() tab:UpdateBuildSelector() end) end
  elseif action == 'remove' then
    local index = tonumber(params.index)
    if not index or not compareEntries()[index] then
      return nil, 'compare build ' .. tostring(params.index) .. ' not found'
    end
    tab:RemoveBuild(index)
  elseif action == 'clear' then
    while #compareEntries() > 0 do tab:RemoveBuild(#compareEntries()) end
  elseif action == 'summary' then
    return compareSummary(params.index)
  elseif action == 'config_diff' then
    return compareConfigDiff(params.index)
  elseif action == 'copy_config' then
    local entry, i = compareEntryAt(params.index)
    if not entry then return nil, 'compare build ' .. tostring(params.index) .. ' not found' end
    if tab.activeCompareIndex ~= i then tab.activeCompareIndex = i end
    if not tab.CopyCompareConfig then return nil, 'PoB2 has no CopyCompareConfig' end
    tab:CopyCompareConfig()
    M.get_main_output()
  elseif action == 'power_report' then
    local entry, i = compareEntryAt(params.index)
    if not entry then return nil, 'compare build ' .. tostring(params.index) .. ' not found' end
    local powerEntry = findPowerStat(params)
    if not powerEntry then return nil, 'unknown power stat; use pob2_power_report list' end
    local report, err = runPowerReportFor(entry, powerEntry, params)
    if not report then return nil, err end
    report.index = i
    report.build = entry.label
    return report
  elseif action == 'items' then
    local summary = compareSummary(params.index)
    if not summary then return nil, 'compare build not found' end
    return { index = summary.index, label = summary.label, items = summary.items }
  elseif action == 'skills' then
    local entry, i = compareEntryAt(params.index)
    if not entry then return nil, 'compare build ' .. tostring(params.index) .. ' not found' end
    local function groupsOf(target)
      local out = {}
      local skillsTab = target.skillsTab
      local setId = skillsTab and skillsTab.activeSkillSetId or 1
      local set = skillsTab and skillsTab.skillSets and skillsTab.skillSets[setId]
      local list = (set and set.socketGroupList) or (skillsTab and skillsTab.socketGroupList) or {}
      for index, group in ipairs(list) do
        local gems = {}
        for _, gem in ipairs(group.gemList or {}) do
          gems[#gems + 1] = gem.nameSpec or gem.name or '?'
        end
        out[index] = { index = index, label = group.label, slot = group.slot, gems = gems }
      end
      return out
    end
    local primary, other = groupsOf(build), groupsOf(entry)
    local diffs = {}
    local maxIndex = math.max(#primary, #other)
    for index = 1, maxIndex do
      local a, b = primary[index], other[index]
      local left = a and table.concat(a.gems, ', ') or ''
      local right = b and table.concat(b.gems, ', ') or ''
      if left ~= right or (a and a.slot) ~= (b and b.slot) then
        diffs[#diffs + 1] = { index = index, primary = left, compare = right,
          primarySlot = a and a.slot or nil, compareSlot = b and b.slot or nil }
      end
    end
    return { index = i, label = entry.label, groups = diffs, count = #diffs }
  elseif action == 'copy_item' then
    local entry = compareEntryAt(params.index)
    if not entry then return nil, 'compare build not found' end
    local slot = params.slot and tostring(params.slot) or nil
    if not slot then return nil, 'copy_item requires slot' end
    tab:CopyCompareItemToPrimary(slot, entry, params.andUse == true)
    M.get_main_output()
  elseif action == 'copy_spec' then
    if not compareEntryAt(params.index) then return nil, 'compare build not found' end
    if params.index and tab.activeCompareIndex ~= tonumber(params.index) then
      tab.activeCompareIndex = tonumber(params.index)
    end
    tab:CopyCompareSpecToPrimary(params.andUse == true)
    M.get_main_output()
  else
    return nil, "invalid action '" .. action .. "' (import_xml, import_code, list, select, remove, summary, config_diff, copy_config, power_report, items, skills, copy_item, copy_spec, clear)"
  end

  build.modFlag = true
  local entries = {}
  for i, entry in ipairs(compareEntries()) do
    entries[#entries + 1] = { index = i, label = entry.label, active = (i == tab.activeCompareIndex) }
  end
  return { entries = entries, count = #entries, activeIndex = tab.activeCompareIndex }
end

-- ---------------------------------------------------------------------------
-- PoB2 parity, second wave: calcs rows, item DB, runes, party, undo/redo.
-- ---------------------------------------------------------------------------

local function outputValue(output, key)
  if not output then return nil end
  local value = output[key]
  if type(value) == 'number' then return value end
  if output.Minion and type(output.Minion[key]) == 'number' then return output.Minion[key] end
  return nil
end

-- params: { rows?: boolean, sections?: boolean }
function M.calcs_rows(params)
  if not build or not build.calcsTab then return nil, 'build not initialized' end
  params = type(params) == 'table' and params or {}
  local output = build.calcsTab.mainOutput
  if not output then
    M.get_main_output()
    output = build.calcsTab.mainOutput
  end
  if not output then return nil, 'no calculated main skill' end

  local rows = {}
  if params.rows ~= false then
    for _, ds in ipairs(build.displayStats or {}) do
      local value = outputValue(output, ds.stat)
      if value ~= nil then
        local display = value
        if ds.pc then
          display = value * 100
        elseif ds.mod then
          display = value * 100 - 100
        end
        rows[#rows + 1] = {
          stat = ds.stat,
          label = ds.label or ds.stat,
          value = value,
          display = display,
          fmt = ds.fmt,
          flag = ds.flag,
          lowerIsBetter = ds.lowerIsBetter == true,
        }
      end
    end
  end

  local sections = {}
  if params.sections ~= false then
    for _, section in ipairs(build.calcsTab.sectionList or {}) do
      local subs = {}
      for _, sub in ipairs(section.subSection or {}) do
        subs[#subs + 1] = sub.label or sub.id
      end
      sections[#sections + 1] = { id = section.id, label = section.label or section.id, subsections = subs }
    end
  end
  return { rows = rows, count = #rows, sections = sections }
end

local function itemDbMatch(item, query, slot)
  if not item then return false end
  if query ~= '' then
    local haystack = table.concat({
      tostring(item.name or ''), tostring(item.baseName or ''),
      tostring(item.type or ''), tostring(item.rarity or ''),
    }, ' '):lower()
    local index = 1
    while true do
      local s = haystack:find(query, index, true)
      if not s then return false end
      -- plain find: every occurrence counts as a match
      return true
    end
  end
  if slot and slot ~= '' and build.itemsTab and build.itemsTab.IsItemValidForSlot then
    local ok, valid = pcall(function() return build.itemsTab:IsItemValidForSlot(item, slot) end)
    if ok and not valid then return false end
  end
  return true
end

-- params: { source?: 'unique'|'rare'|'both', query?, slot?, limit?, include_raw? }
function M.item_db(params)
  if not build then return nil, 'build not initialized' end
  params = type(params) == 'table' and params or {}
  local action = tostring(params.action or 'search'):lower()
  local source = tostring(params.source or 'unique'):lower()
  local query = tostring(params.query or ''):lower()
  local slot = params.slot and tostring(params.slot) or nil
  local limit = math.max(1, math.min(tonumber(params.limit) or 20, 200))
  local includeRaw = params.include_raw == true
  local entries = {}

  local function lookup(name)
    local wanted = tostring(name or ''):lower()
    if wanted == '' then return nil end
    for _, db in ipairs({ main.uniqueDB, main.rareDB }) do
      for key, item in pairs(db and db.list or {}) do
        if tostring(key):lower() == wanted
          or tostring(item.name or ''):lower() == wanted
          or tostring(item.baseName or ''):lower() == wanted then
          return item
        end
      end
    end
  end

  if action == 'add' then
    if not build.itemsTab then return nil, 'items not initialized' end
    local item = lookup(params.name)
    if not item then return nil, 'item "' .. tostring(params.name) .. '" not found in the DB' end
    local copy = Compat.construct('Item', item:BuildRaw())
    if not copy then return nil, 'could not construct the DB item' end
    build.itemsTab:AddItem(copy, true)
    if slot then
      local slotCtrl = build.itemsTab.slots[slot]
      if not slotCtrl then return nil, 'slot "' .. slot .. '" not found' end
      slotCtrl:SetSelItemId(copy.id)
      local set = build.itemsTab.activeItemSet
      if set and set[slot] then set[slot].selItemId = copy.id end
    end
    if build.itemsTab.PopulateSlots then build.itemsTab:PopulateSlots() end
    build.buildFlag = true
    M.get_main_output()
    return { action = 'add', name = copy.name, baseName = copy.baseName, slot = slot, id = copy.id, raw = copy:BuildRaw() }
  end

  local function scan(db, kind)
    for _, item in pairs(db and db.list or {}) do
      if itemDbMatch(item, query, slot) then
        local req = item.requirements or {}
        entries[#entries + 1] = {
          source = kind,
          name = item.name or item.baseName or '?',
          baseName = item.baseName,
          type = item.type,
          rarity = item.rarity,
          level = req.level,
          str = req.str or req.strMod,
          dex = req.dex or req.dexMod,
          int = req.int or req.intMod,
          raw = includeRaw and item.raw or nil,
        }
      end
    end
  end
  if source == 'unique' or source == 'both' then scan(main.uniqueDB, 'unique') end
  if source == 'rare' or source == 'both' then scan(main.rareDB, 'rare') end

  table.sort(entries, function(a, b)
    if a.name == b.name then return tostring(a.source) < tostring(b.source) end
    return a.name < b.name
  end)
  local total = #entries
  local trimmed = {}
  for i = 1, math.min(limit, total) do trimmed[i] = entries[i] end
  return { total = total, returned = #trimmed, items = trimmed }
end

local function equippedItem(slotName)
  if not build or not build.itemsTab then return nil, 'items not initialized' end
  local slotCtrl = build.itemsTab.slots[slotName]
  if not slotCtrl then return nil, 'slot "' .. tostring(slotName) .. '" not found' end
  local item = build.itemsTab.items[slotCtrl.selItemId]
  if not item then return nil, 'slot "' .. tostring(slotName) .. '" is empty' end
  return item
end

-- params: { action = 'list'|'set'|'clear', slot, index?, rune? }
function M.runes(params)
  if not build or not build.itemsTab then return nil, 'items not initialized' end
  if type(params) ~= 'table' then return nil, 'invalid params' end
  local action = tostring(params.action or 'list'):lower()
  local item, err = equippedItem(params.slot)
  if not item then return nil, err end

  local function runeList()
    local valid = build.itemsTab:GetValidRunesForItem(item) or {}
    local out = {}
    for _, rune in ipairs(valid) do
      if rune.name and rune.name ~= 'None' then
        out[#out + 1] = { name = rune.name, type = rune.type, lines = rune.lines }
      end
    end
    return out
  end

  if action == 'list' then
    return {
      slot = params.slot,
      item = item.name,
      socketCount = item.itemSocketCount or #(item.runes or {}),
      runes = item.runes or {},
      valid = runeList(),
    }
  elseif action == 'set' or action == 'clear' then
    local index = tonumber(params.index) or 1
    local count = item.itemSocketCount or #(item.runes or {})
    if index < 1 or index > count then
      return nil, 'rune index must be 1..' .. tostring(count)
    end
    local name = 'None'
    if action == 'set' then
      name = params.rune and tostring(params.rune) or ''
      if name == '' then return nil, 'set requires rune' end
      local valid = false
      for _, rune in ipairs(runeList()) do if rune.name == name then valid = true break end end
      if not valid then
        return nil, 'rune "' .. name .. '" is not valid for ' .. tostring(params.slot)
      end
    end
    item.runes = item.runes or {}
    item.runes[index] = name
    if item.UpdateRunes then item:UpdateRunes() end
    if item.BuildAndParseRaw then item:BuildAndParseRaw() end
    build.buildFlag = true
    M.get_main_output()
    return {
      slot = params.slot,
      item = item.name,
      socketCount = count,
      runes = item.runes,
      valid = runeList(),
    }
  end
  return nil, "invalid action '" .. action .. "' (list, set, clear)"
end

-- params: { kind = 'spectre'|'beast', action = 'list'|'search'|'add'|'remove'|'clear', query?, id? }
function M.minion_library(params)
  if not build then return nil, 'build not initialized' end
  params = type(params) == 'table' and params or {}
  local kind = tostring(params.kind or 'spectre'):lower()
  if kind ~= 'spectre' and kind ~= 'beast' then return nil, "kind must be 'spectre' or 'beast'" end
  local listField = kind == 'beast' and 'beastList' or 'spectreList'
  local list = build[listField] or {}
  local function entries()
    local out = {}
    for _, id in ipairs(list) do
      local minion = data.minions and data.minions[id]
      out[#out + 1] = { id = id, name = minion and minion.name or id, category = minion and minion.monsterCategory }
    end
    return out
  end
  local action = tostring(params.action or 'list'):lower()
  if action == 'list' then
    return { kind = kind, count = #list, minions = entries() }
  elseif action == 'search' then
    local query = tostring(params.query or ''):lower()
    local category = params.category and tostring(params.category) or nil
    local out = {}
    for id, minion in pairs(data.spectres or {}) do
      local dataMinion = data.minions and data.minions[id]
      local name = dataMinion and dataMinion.name or id
      if (query == '' or name:lower():find(query, 1, true))
        and (not category or (dataMinion and dataMinion.monsterCategory) == category) then
        out[#out + 1] = { id = id, name = name, category = dataMinion and dataMinion.monsterCategory }
      end
    end
    table.sort(out, function(a, b) return a.name < b.name end)
    return { kind = kind, total = #out, minions = out }
  elseif action == 'add' then
    local id = params.id and tostring(params.id) or ''
    if id == '' then return nil, 'add requires id' end
    local minion = data.minions and data.minions[id]
    if not minion or not (data.spectres and data.spectres[id]) then
      return nil, 'minion id "' .. id .. '" is not a spectre/beast entry'
    end
    for _, existing in ipairs(list) do
      if existing == id then return { kind = kind, count = #list, minions = entries(), added = false } end
    end
    list[#list + 1] = id
    build[listField] = list
  elseif action == 'remove' then
    local id = params.id and tostring(params.id) or ''
    if id == '' then return nil, 'remove requires id' end
    for index, existing in ipairs(list) do
      if existing == id then table.remove(list, index) break end
    end
  elseif action == 'clear' then
    build[listField] = {}
    list = build[listField]
  else
    return nil, "invalid action '" .. action .. "' (list, search, add, remove, clear)"
  end
  build.modFlag = true
  build.buildFlag = true
  M.get_main_output()
  return { kind = kind, count = #list, minions = entries() }
end

-- params: { action = 'list_bases'|'create_item'|'anoint', ... }
function M.craft(params)
  if not build or not build.itemsTab then return nil, 'items not initialized' end
  params = type(params) == 'table' and params or {}
  local action = tostring(params.action or 'list_bases'):lower()

  if action == 'list_bases' then
    local query = tostring(params.query or ''):lower()
    local baseType = params.type and tostring(params.type):lower() or nil
    local limit = math.max(1, math.min(tonumber(params.limit) or 30, 300))
    local out = {}
    local seen = {}
    for key, base in pairs(data.itemBases or {}) do
      local name = base.name or key
      local typeName = tostring(base.type or ''):lower()
      if not seen[name]
        and (query == '' or name:lower():find(query, 1, true) or typeName:find(query, 1, true))
        and (not baseType or typeName == baseType) then
        seen[name] = true
        out[#out + 1] = {
          name = name,
          type = base.type,
          implicit = base.implicit,
          level = base.req and base.req.level,
          str = base.req and base.req.str,
          dex = base.req and base.req.dex,
          int = base.req and base.req.int,
        }
      end
    end
    table.sort(out, function(a, b) return a.name < b.name end)
    local total = #out
    local trimmed = {}
    for i = 1, math.min(limit, total) do trimmed[i] = out[i] end
    return { total = total, returned = #trimmed, bases = trimmed }
  elseif action == 'create_item' then
    local baseName = params.base and tostring(params.base) or ''
    local base = data.itemBases and data.itemBases[baseName]
    if not base and data.itemBases then
      for _, candidate in pairs(data.itemBases) do
        if candidate.name == baseName then base = candidate break end
      end
    end
    if not base then
      return nil, 'unknown base "' .. baseName .. '"; use action=list_bases'
    end
    local rarity = params.rarity and tostring(params.rarity):upper() or 'RARE'
    local name = params.name and tostring(params.name) or baseName
    local lines = {
      'Rarity: ' .. rarity,
      name,
      baseName,
      '--------',
    }
    for _, mod in ipairs(params.mods or {}) do
      local line = tostring(mod)
      if line ~= '' then lines[#lines + 1] = line end
    end
    if params.quality then
      table.insert(lines, 4, 'Quality: +' .. tostring(tonumber(params.quality) or 0) .. '%')
    end
    if params.corrupted == true then
      lines[#lines + 1] = 'Corrupted'
    end
    local raw = table.concat(lines, '\n')
    local ok, item = pcall(Compat.construct, 'Item', raw)
    if not ok or not item then return nil, 'PoB2 could not parse the crafted item: ' .. tostring(item) end
    build.itemsTab:AddItem(item, true)
    if params.slot then
      local slotName = tostring(params.slot)
      local slotCtrl = build.itemsTab.slots[slotName]
      if not slotCtrl then return nil, 'slot "' .. slotName .. '" not found' end
      slotCtrl:SetSelItemId(item.id)
      local set = build.itemsTab.activeItemSet
      if set and set[slotName] then set[slotName].selItemId = item.id end
    end
    if build.itemsTab.PopulateSlots then build.itemsTab:PopulateSlots() end
    build.buildFlag = true
    M.get_main_output()
    return { item = item.name or name, base = baseName, rarity = rarity, raw = raw, id = item.id }
  elseif action == 'anoint' then
    local item, err = equippedItem(params.slot)
    if not item then return nil, err end
    local nodeName = params.node and tostring(params.node) or ''
    if nodeName == '' then return nil, 'anoint requires node (notable name)' end
    local node
    for _, candidate in pairs(build.spec.nodes or {}) do
      if candidate.dn == nodeName or candidate.name == nodeName then node = candidate break end
    end
    if not node then return nil, 'tree node "' .. nodeName .. '" not found' end
    build.itemsTab.displayItem = item
    local newItem = build.itemsTab:anointItem(node)
    if not newItem then return nil, 'PoB2 anointItem returned nothing' end
    local id = item.id
    newItem.id = id
    build.itemsTab.items[id] = newItem
    local slotCtrl = build.itemsTab.slots[params.slot]
    slotCtrl:SetSelItemId(id)
    build.itemsTab:PopulateSlots()
    build.buildFlag = true
    M.get_main_output()
    return { slot = params.slot, node = nodeName, item = newItem.name, raw = newItem:BuildRaw() }
  elseif action == 'corrupt' then
    -- PoB2 rolls a random corruption in the ItemsTab popup. The deterministic
    -- part (apply the chosen mods, mark corrupted, keep anoints) is portable.
    local item, err = equippedItem(params.slot)
    if not item then return nil, err end
    local mods = params.mods or {}
    if type(mods) ~= 'table' or #mods == 0 then
      return nil, 'corrupt requires mods: the exact corrupted modifier lines to apply (random corruption is UI-only in PoB2)'
    end
    local newItem = Compat.construct('Item', item:BuildRaw())
    newItem.id = item.id
    newItem.corrupted = true
    local keep = {}
    for _, mod in ipairs(newItem.enchantModLines or {}) do
      if mod.line and mod.line:match('Allocates .*') then keep[#keep + 1] = mod end
    end
    newItem.enchantModLines = keep
    for _, line in ipairs(mods) do
      local text = tostring(line)
      if text ~= '' then
        newItem.enchantModLines[#newItem.enchantModLines + 1] = { line = text, enchant = true }
      end
    end
    newItem:BuildAndParseRaw()
    local id = item.id
    build.itemsTab.items[id] = newItem
    local slotCtrl = build.itemsTab.slots[params.slot]
    slotCtrl:SetSelItemId(id)
    if build.itemsTab.PopulateSlots then build.itemsTab:PopulateSlots() end
    build.buildFlag = true
    M.get_main_output()
    return { slot = params.slot, item = newItem.name, raw = newItem:BuildRaw() }
  end
  return nil, "invalid action '" .. action .. "' (list_bases, create_item, anoint, corrupt)"
end

local PARTY_FIELDS = {
  aura = { control = 'editAuras', actor = 'Aura', label = 'simpleAuras', kind = 'Aura' },
  curse = { control = 'editCurses', actor = 'Curse', label = 'simpleCurses', kind = 'Curse' },
  warcry = { control = 'editWarcries', actor = 'Warcry', label = 'simpleWarcries', kind = 'Warcry' },
  link = { control = 'editLinks', actor = 'Link', label = 'simpleLinks', kind = 'Link' },
  enemy_conditions = { control = 'enemyCond', actor = 'EnemyConditions', label = nil, kind = 'EnemyConditions' },
  enemy_mods = { control = 'enemyMods', actor = 'EnemyMods', label = 'simpleEnemyMods', kind = 'EnemyMods' },
  party_member_stats = { control = 'editPartyMemberStats', actor = 'modDB', label = 'output', kind = 'PartyMemberStats' },
}

local function partyText(tab, field)
  local def = PARTY_FIELDS[field]
  if not def then return nil end
  local control = tab.controls and tab.controls[def.control]
  local buf = control and control.buf
  if buf == nil or buf == '' then
    buf = tab.lastContent and tab.lastContent[def.kind] or ''
  end
  return buf or ''
end

local function parsePartyField(tab, field, text)
  local def = PARTY_FIELDS[field]
  if not def then return nil, 'unknown party field "' .. tostring(field) .. '"' end
  local control = tab.controls and tab.controls[def.control]
  if control and control.SetText then control:SetText(text or '') end
  local target
  if field == 'party_member_stats' then
    target = tab.actor and tab.actor.modDB
  elseif field == 'enemy_conditions' or field == 'enemy_mods' then
    target = tab.enemyModList
  else
    target = tab.actor and tab.actor[def.actor]
  end
  local label = def.label and tab.controls and tab.controls[def.label] or nil
  if target and tab.ParseBuffs then
    pcall(function() tab:ParseBuffs(target, text or '', def.kind, label) end)
  end
  if tab.lastContent then
    local key = field == 'enemy_conditions' and 'EnemyCond'
      or field == 'enemy_mods' and 'EnemyMods'
      or def.kind
    tab.lastContent[key] = text or ''
  end
  return true
end

-- params: { action = 'get'|'set'|'clear'|'export'|'import_code', data?, code?, enable_export? }
function M.party(params)
  if not build or not build.partyTab then return nil, 'build/partyTab not initialized' end
  params = type(params) == 'table' and params or {}
  local tab = build.partyTab
  local action = tostring(params.action or 'get'):lower()

  if action == 'get' then
    local data = {}
    for field in pairs(PARTY_FIELDS) do data[field] = partyText(tab, field) end
    return { enableExportBuffs = tab.enableExportBuffs == true, data = data }
  elseif action == 'set' then
    local data = params.data or {}
    for field, text in pairs(data) do
      local ok, err = parsePartyField(tab, field, text)
      if not ok then return nil, err end
    end
    if params.enable_export ~= nil then tab.enableExportBuffs = params.enable_export == true end
    tab.lastContent.EnableExportBuffs = tab.enableExportBuffs
    build.buildFlag = true
    M.get_main_output()
    local out = {}
    for field in pairs(PARTY_FIELDS) do out[field] = partyText(tab, field) end
    return { enableExportBuffs = tab.enableExportBuffs == true, data = out }
  elseif action == 'clear' then
    for field in pairs(PARTY_FIELDS) do parsePartyField(tab, field, '') end
    tab.lastContent.EnableExportBuffs = tab.enableExportBuffs
    build.buildFlag = true
    M.get_main_output()
    local out = {}
    for field in pairs(PARTY_FIELDS) do out[field] = partyText(tab, field) end
    return { enableExportBuffs = tab.enableExportBuffs == true, data = out }
  elseif action == 'export' then
    if params.enable_export ~= nil then tab.enableExportBuffs = params.enable_export == true end
    local out = {}
    for _, kind in ipairs({ 'Aura', 'Curse', 'Warcry', 'Link', 'EnemyMods' }) do
      out[kind] = tab:exportBuffs(kind)
    end
    return { enableExportBuffs = tab.enableExportBuffs == true, exports = out }
  elseif action == 'import_code' then
    local code = params.code and tostring(params.code) or ''
    if code == '' then return nil, 'import_code requires code' end
    local xml = Inflate(common.base64.decode(code:gsub('-', '+'):gsub('_', '/')))
    if not xml or xml == '' then return nil, 'could not decode the party code' end
    local parsed, err = common.xml.ParseXML(xml)
    if not parsed then return nil, 'could not parse the party XML: ' .. tostring(err) end
    local imported = 0
    for _, node in ipairs(parsed[1] or {}) do
      if type(node) == 'table' and node.elem == 'Party' then
        for _, child in ipairs(node) do
          if type(child) == 'table' and child.elem == 'ExportedBuffs' then
            local name = child.attrib and child.attrib.name
            local text = child[1] or ''
            local field = name == 'PartyMemberStats' and 'party_member_stats'
              or name == 'Aura' and 'aura'
              or name == 'Curse' and 'curse'
              or name == 'Warcry Skills' and 'warcry'
              or name == 'Link Skills' and 'link'
              or name == 'EnemyConditions' and 'enemy_conditions'
              or name == 'EnemyMods' and 'enemy_mods'
              or nil
            if field then
              parsePartyField(tab, field, text)
              imported = imported + 1
            end
          end
        end
      end
    end
    build.buildFlag = true
    M.get_main_output()
    return { imported = imported }
  end
  return nil, "invalid action '" .. action .. "' (get, set, clear, export, import_code)"
end

local UNDO_TABS = { items = 'itemsTab', skills = 'skillsTab', calcs = 'calcsTab', config = 'configTab' }

-- params: { tab, action = 'undo'|'redo'|'status' }
function M.undo_redo(params)
  if not build then return nil, 'build not initialized' end
  params = type(params) == 'table' and params or {}
  local tabName = tostring(params.tab or 'items'):lower()
  local tab = build[UNDO_TABS[tabName] or '']
  if not tab then
    return nil, 'undo tab "' .. tabName .. '" not available (items, skills, calcs, config)'
  end
  local action = tostring(params.action or 'status'):lower()
  if action == 'undo' then
    if not tab.Undo then return nil, 'tab has no Undo' end
    tab:Undo()
    build.buildFlag = true
    M.get_main_output()
  elseif action == 'redo' then
    if not tab.Redo then return nil, 'tab has no Redo' end
    tab:Redo()
    build.buildFlag = true
    M.get_main_output()
  elseif action ~= 'status' then
    return nil, "invalid action '" .. action .. "' (undo, redo, status)"
  end
  return {
    tab = tabName,
    canUndo = #(tab.undo or {}) > 1,
    canRedo = #(tab.redo or {}) > 0,
    undoDepth = #(tab.undo or {}),
    redoDepth = #(tab.redo or {}),
  }
end

function M.list_tree_versions()
  if not build then return nil, 'build not initialized' end
  local versions = {}
  for _, id in ipairs(treeVersionList or {}) do
    local info = treeVersions and treeVersions[id]
    versions[#versions + 1] = {
      id = id,
      display = info and info.display or id,
      latest = (id == latestTreeVersion),
      current = build.spec and build.spec.treeVersion == id or false,
    }
  end
  return {
    versions = versions,
    latest = latestTreeVersion,
    current = build.spec and build.spec.treeVersion or nil,
  }
end

-- params: { version, remove? }
function M.convert_tree_version(params)
  if not build or not build.treeTab then return nil, 'build/treeTab not initialized' end
  if type(params) ~= 'table' then return nil, 'invalid params' end
  local version = params.version and tostring(params.version) or nil
  if not version then return nil, 'convert requires version' end
  local known = false
  for _, id in ipairs(treeVersionList or {}) do if id == version then known = true break end end
  if not known then
    return nil, 'unknown tree version "' .. version .. '"; available: ' .. table.concat(treeVersionList or {}, ', ')
  end
  if params.all == true then
    build.treeTab:ConvertAllToVersion(version)
  else
    build.treeTab:ConvertToVersion(version, params.remove == true)
  end
  build.modFlag = true
  M.get_main_output()
  local specs = M.list_specs()
  return { version = version, all = params.all == true, removed = params.remove == true,
    specs = specs.specs, activeSpec = specs.activeSpec }
end

return M

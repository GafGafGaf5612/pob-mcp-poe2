-- Dump every passive node with its stats: luajit dump_tree_stats.lua <tree.lua> > tree330_stats.json
local t = dofile(arg[1])
local function esc(s) return (tostring(s):gsub('\\', '\\\\'):gsub('"', '\\"'):gsub('\n', ' ')) end
io.write('{')
local first = true
for id, n in pairs(t.nodes) do
  if tonumber(id) then
    local o, s = {}, {}
    for _, v in ipairs(n.out or {}) do o[#o+1] = '"' .. tostring(v) .. '"' end
    for _, v in ipairs(n['in'] or {}) do o[#o+1] = '"' .. tostring(v) .. '"' end
    for _, v in ipairs(n.stats or n.sd or {}) do s[#s+1] = '"' .. esc(v) .. '"' end
    local me = {}
    for _, e in ipairs(n.masteryEffects or {}) do
      local es = {}
      for _, v in ipairs(e.stats or {}) do es[#es+1] = esc(v) end
      me[#me+1] = string.format('{"effect":%d,"stats":"%s"}', e.effect, table.concat(es, ' / '))
    end
    if not first then io.write(',') end
    first = false
    io.write(string.format('"%s":{"name":"%s","adj":[%s],"stats":[%s],"group":%s,"asc":%s,"mastery":%s,"notable":%s,"keystone":%s,"jewel":%s,"me":[%s]}',
      tostring(id), esc(n.name or n.dn or ''), table.concat(o, ','), table.concat(s, ','), tostring(n.group or 'null'),
      n.ascendancyName and '"' .. esc(n.ascendancyName) .. '"' or 'null', tostring(n.isMastery == true), tostring(n.isNotable == true),
      tostring(n.isKeystone == true), tostring(n.isJewelSocket == true), table.concat(me, ',')))
  end
end
io.write('}')

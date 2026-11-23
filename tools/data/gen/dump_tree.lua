local path = arg[1]
local t = dofile(path)
local out = {}
local function esc(s) return (tostring(s):gsub('\\', '\\\\'):gsub('"', '\\"'):gsub('\n', ' ')) end
io.write('{')
local first = true
for id, n in pairs(t.nodes) do
  if type(id) == 'number' or tonumber(id) then
    local o = {}
    for _, v in ipairs(n.out or {}) do o[#o+1] = '"' .. tostring(v) .. '"' end
    for _, v in ipairs(n['in'] or {}) do o[#o+1] = '"' .. tostring(v) .. '"' end
    if not first then io.write(',') end
    first = false
    io.write(string.format('"%s":{"name":"%s","adj":[%s],"asc":%s,"mastery":%s,"notable":%s,"keystone":%s,"start":%s,"jewel":%s}',
      tostring(id), esc(n.name or n.dn or ''), table.concat(o, ','), n.ascendancyName and '"'..esc(n.ascendancyName)..'"' or 'null',
      tostring(n.isMastery == true), tostring(n.isNotable == true), tostring(n.isKeystone == true),
      n.classStartIndex and tostring(n.classStartIndex) or 'null', tostring(n.isJewelSocket == true)))
  end
end
io.write('}')

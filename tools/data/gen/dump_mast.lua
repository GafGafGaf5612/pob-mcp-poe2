local t = dofile(arg[1])
local function esc(s) return (tostring(s):gsub('\\', '\\\\'):gsub('"', '\\"'):gsub('\n', ' ')) end
io.write('{')
local first = true
for id, n in pairs(t.nodes) do
  if n.isMastery and n.masteryEffects then
    if not first then io.write(',') end; first = false
    io.write('"'..tostring(id)..'":{"name":"'..esc(n.name or '')..'","effects":[')
    for i, e in ipairs(n.masteryEffects) do
      if i > 1 then io.write(',') end
      io.write('{"effect":'..tostring(e.effect)..',"stats":"'..esc(table.concat(e.stats or {}, ' / '))..'"}')
    end
    io.write(']}')
  end
end
io.write('}')

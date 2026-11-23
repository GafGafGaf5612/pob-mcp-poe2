local t = dofile(arg[1])
local want = {}
for i = 2, #arg do want[arg[i]] = true end
for id, n in pairs(t.nodes) do
  if n.name and want[n.name] then print("["..n.name.."] "..table.concat(n.stats or {}, " | ")) end
end

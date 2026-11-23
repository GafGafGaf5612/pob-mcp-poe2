#!/bin/sh
# Totem prototype: like proto.sh, but Spell Totem is forced and DPS is multiplied by the totem limit (PoB shows one totem).
T="$(cd "$(dirname "$0")/.." && pwd)"   # ~/pob-mcp/tools
N=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['name'])" "$1")
SK=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['skill'])" "$1")
{
node "$T/search/proto_init.mjs" "$1"
TOTEM=1 SUSTAIN=1 BASEGEMS="Spell Totem" SKILL="$SK" node "$T/search/support_opt.mjs" $N-0.xml $N-1.xml | tail -2
node "$T/tree/grow_tree.mjs" $N-1.xml $N-2.xml 114 0.5 5 0.004 | tail -3
TOTEM=1 node "$T/tree/asc_any.mjs" $N-2.xml $N-3.xml | tail -5
TOTEM=1 SUSTAIN=1 BASEGEMS="Spell Totem" SKILL="$SK" node "$T/search/support_opt.mjs" $N-3.xml $N-4.xml | tail -2
node "$T/audit/checklist.mjs" $N-4.xml
} > $N.log 2>&1

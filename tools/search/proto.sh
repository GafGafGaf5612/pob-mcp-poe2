#!/bin/sh
# Prototype pipeline: init -> supports -> grow tree from scratch -> ascendancy -> supports again -> checklist.
#   ./proto.sh <spec.json>      (log: <name>.log)
T="$(cd "$(dirname "$0")/.." && pwd)"   # ~/pob-mcp/tools
N=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['name'])" "$1")
SK=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['skill'])" "$1")
{
node "$T/search/proto_init.mjs" "$1"
EXCLUDE="$EXCLUDE" SKILL="$SK" node "$T/search/support_opt.mjs" $N-0.xml $N-1.xml | tail -2
node "$T/tree/grow_tree.mjs" $N-1.xml $N-2.xml 114 0.5 5 0.004 | tail -3
node "$T/tree/asc_any.mjs" $N-2.xml $N-3.xml | tail -5
EXCLUDE="$EXCLUDE" SKILL="$SK" node "$T/search/support_opt.mjs" $N-3.xml $N-4.xml | tail -2
node "$T/audit/checklist.mjs" $N-4.xml
} > $N.log 2>&1

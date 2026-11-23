#!/bin/bash
# One leveling stage: build -> gems -> ascendancy -> tree prefix of the final tree -> gems again -> measure.
#   ./run_stage.sh <id> <stage.json> <gems.json> <points> <ascPoints> <final.xml> <area>
T="$(cd "$(dirname "$0")/.." && pwd)"   # ~/pob-mcp/tools
set -e
id=$1; spec=$2; gems=$3; pts=$4; asc=$5; fin=$6; area=$7
node "$T/leveling/stage.mjs" $spec $id-a.xml
node "$T/leveling/gem_opt.mjs" $id-a.xml $id-b.xml $gems
if [ "$asc" -gt 0 ]; then node "$T/tree/asc_pick.mjs" $id-b.xml $id-c.xml $asc $fin | tail -3; else cp $id-b.xml $id-c.xml; fi
SUSTAIN=${GROW_SUSTAIN:-} node "$T/tree/grow_final.mjs" $id-c.xml $id-d.xml $pts $fin
node "$T/leveling/gem_opt.mjs" $id-d.xml $id.xml $gems | tail -8
node "$T/leveling/meas.mjs" $id.xml $area

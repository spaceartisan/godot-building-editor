#!/usr/bin/env bash
# Rebuilds Analemma from a blank building into a NEW work directory.
# Usage (from the editor root): authoring/analemma/build.sh WORK_DIR [GODOT_BIN]
set -euo pipefail
work=${1:?usage: build.sh WORK_DIR [GODOT_BIN]}; godot=${2:-}
[ -e "$work" ] && { echo "$work already exists; choose a new directory" >&2; exit 2; }
h=authoring/analemma
mkdir -p "$work"
node $h/generate-transactions.mjs
node cli.mjs new --ops $h/analemma.edit.json --out "$work/analemma.building.json" --warnings-as-errors --quiet
node cli.mjs validate "$work/analemma.building.json" --warnings-as-errors --reachability --from "0,12" --out "$work/checks.json"
node cli.mjs export "$work/analemma.building.json" --out "$work/assets" --warnings-as-errors --quiet
node cli.mjs export "$work/analemma.building.json" --format glb --out "$work/unreal" --warnings-as-errors --quiet
if [ -n "$godot" ]; then
  node cli.mjs godot-check "$work/analemma.building.json" --godot "$godot" --walk
  node cli.mjs godot-check --assets "$work/assets" --godot "$godot" --require-collision --render --views $h/views.json --out "$work/renders"
fi

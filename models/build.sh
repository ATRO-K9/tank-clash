#!/bin/sh
# Rebuild all game models: sh models/build.sh (run from project root)
set -e
for m in tank_body tank_turret rock wall; do
  sculta eval --strict --scene --out "assets/$m.glb" --render "models/$m.png" --view iso "models/$m.sculta"
done

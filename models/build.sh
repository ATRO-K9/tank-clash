#!/bin/sh
# Rebuild all game models: npm run models (run from project root)
set -e
for m in tank_body tank_turret wall fuel_tank container; do
  sculta eval --strict --scene --out "assets/$m.glb" --render "models/$m.png" --view iso "models/$m.sculta"
done

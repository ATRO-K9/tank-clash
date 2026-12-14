# Tank Game: Design

Date: 2026-12-14

## Intent
An original tank-firing game shown from a tilted top-down camera (the kind of view used in base-building strategy games). The player drives one tank. Start small, then grow it step by step.

This is our own game. It does not copy any existing game's name, characters, art, music or levels.

## Goals (Step 1)
- One square map with grass, rocks and walls.
- Player tank: WASD drives it. The turret aims at the mouse, and a left click fires.
- Shells fly, hit things and explode.
- 3 enemy tanks drive around and shoot at the player.
- Health bars for the player and each enemy.
- Win when all enemies are destroyed. Lose when the player tank is destroyed.
- A simple **Restart** button on the win screen and the lose screen, so the player can replay at once.
- The camera follows the player tank from above at an angle.
- Runs in Chrome on a PC.

## Non-goals (Step 1)
- No phone or touch controls.
- No sound, levels, upgrades, towers or base attacks yet.
- No multiplayer.

## Approaches considered
1. **3D in the browser with Three.js and Sculta models (chosen).** It looks best, it's easy to open and test, and Sculta makes `.glb` models.
2. 2D canvas with flat drawings. Simpler, but it doesn't look as good.
3. A game engine like Godot. More to install, and harder for Claude to test.

## Decisions
- Three.js, plain JavaScript, no build step. Served by a small local server.
- Models (tank body, turret, rock, wall) are made with Sculta as `.glb`. If a model fails to load, a simple box shape is used instead.
- Fixed tilted camera angle that follows the player.

## Later steps
- Step 2: enemy towers and bases to attack.
- Step 3: more levels, tank upgrades and shell types.
- Step 4: sound and better effects.
- Step 5: phone touch controls.

## Visual style (added 2026-12-14)
- Modern military base: concrete slab ground, asphalt roads with painted lines, hazard-stripe border, concrete perimeter barriers, floodlights.
- Obstacles: concrete jersey barriers, shipping containers (blue, orange, green, red), round fuel tanks.
- Modern battle tanks with angled armor, a long gun and side skirts. Player: sand camo with a glowing blue stripe. Enemies: grey with a glowing red stripe.
- Modern UI: dark glass panels, segmented armor bar, reload bar, mission timer, enemy icons, minimap, crosshair with a reload ring, kill feed, red damage glow, and an end screen with stats and Restart.

## Waves, enemy types, upgrades (added 2026-12-14)
- 10 waves (lists in `WAVES` in src/logic.js); a boss on waves 5 and 10; beating wave 10 wins.
- Enemy types: Scout (fast, weak), Trooper (normal), Heavy (slow, tough), Sniper (long range, accurate), Boss (huge, 3-shell spread).
- After each wave: +30 armor, then pick 1 of 3 random upgrades (10 kinds, with level limits).
- Enemies plan routes around cover (A* grid). One that hasn't seen the player for 15 s drives straight at them, so a wave can never stall.

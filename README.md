# Arkanoid

A 3D paddle-and-bricks game written from scratch in WebGL 2.

Started in 2021 as a two-person project for the Computer Graphics course at Politecnico di Milano, with Riccardo Pigozzi, and later reworked.

**Play:** https://lucagenoni.github.io/Arkanoid/ · **About the project:** https://lucagenoni.github.io/Arkanoid/about.html

![The game: glowing balls after a multiball, neon bricks casting soft shadows, a light green power-up cube that helps and a dark one with orange hazard stripes that gets in the way, falling towards the paddle](img/screenshot.jpg)

- Plain WebGL 2 and a small helper library, no game engine and no build step.
- Scene graph with local and world transforms; the arena tilts on strong hits and the old bricks fall when a level ends.
- Three cameras: two perspective views and a true orthographic one.
- Lab mode (`L`): live view, projection and view×projection matrices, world axes, light direction, scene graph tree.
- Lighting: directional key light, cold fill light, arena lamp, a point light for every ball, normal and emissive maps, bloom, two colour themes (Ocean, and Original: the look of the 2021 exam with its two levels) and a day and night cycle: a midnight sun that circles the arena moves the key light and the sky together.
- Shadow mapping with PCF: the midnight sun renders a depth map (2048×2048, 1024 on phones; orthographic, refitted to the arena every frame) and the walls, blocks, bar, balls and power-ups cast soft shadows on each other and on the floor; they dim only the sun, never the neon (`6` on/off, `7` strength, depth map inset in lab mode).
- Swept time-of-impact collisions; every ball is equal in multiball, and a life is lost only when the last one falls.
- Power-ups as data: one catalog row per power-up (wide and short paddle, slow and fast ball, multiball, catch, extra life), with stacking effects that expire on their own. Light green cubes are upgrades, dark cubes with orange hazard stripes are downgrades: they differ in brightness and pattern, not only in colour.
- A campaign that never ends: eight hand-made levels with resistant and indestructible bricks, then generated levels (9, 10, ...) that keep getting tougher (more resistant bricks and steel walls) while the amount of work per level levels off. The campaign seed is fixed, so the generated levels are the same for everyone and records can be compared; Endless is the place for other seeds. Every generated level (campaign and Endless) is chosen live, in a Web Worker while the level before is played: an auto-player with the game's physics must clear it at three launch angles in under 400 simulated seconds without getting stuck, or the next of eight candidate layouts is tried; the physics runs on its own trigonometry built from correctly rounded IEEE-754 operations (`lib/dmath.js`), so the choice is bit-identical on every browser and device (checked in Chromium, Firefox and WebKit by `tools/check-engines.py`). The record keeps the best score and the best level reached.
- An Endless mode as a seed challenge: generated levels only, from a shareable seed (`?seed=abc123`).
- A Levels mode to replay any of the eight hand-made levels alone, with a record per level; levels unlock as you reach them in the campaign.
- An anti-loop rule in the physics: a ball that goes 15 seconds or 40 wall and steel bounces without touching the bar or a breakable block is steered a little closer to the vertical at every bounce, until it reaches the bar or a breakable block again, so it cannot bounce for ever between steel blocks and walls.
- Sound effects and music synthesised at runtime with the Web Audio API from hand-written data and a text score; no audio files, no libraries; every colour theme has its own sound palette and song, and every level plays its own version of that song, chosen from a seed (the speaker icon turns it on or off).
- HUD, start and end screens, keyboard and touch controls; camera, lights and tools keys only in the lab.
- The rules, the physics, the power-ups, the key bindings and the level generator are pure modules tested with Node: `node --test test/`. The tests include a reachability check of every breakable brick (hand-made levels and levels 9 to 40 of 100 campaign seeds) and a headless auto-player that clears the hand-made and generated levels with the same physics and block rules as the game (`lib/sim.js`).

Run locally with any static server from the repository root, for example `python -m http.server`, then open `http://localhost:8000/`.

Credits from the original 2021 project:

- to create the keyboard layout we used [this site](http://www.keyboard-layout-editor.com/#/)
- the first collision code took inspiration from [this page](https://developer.mozilla.org/en-US/docs/Games/Techniques/3D_collision_detection), together with the reflection formula seen during the course for specular light.

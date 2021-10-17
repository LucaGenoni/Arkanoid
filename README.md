# Arkanoid

A 3D paddle-and-bricks game written from scratch in WebGL 2, born as the project for the Computer Graphics course at Politecnico di Milano (2021).

**Play:** https://lucagenoni.github.io/Arkanoid/ · **About the project:** https://lucagenoni.github.io/Arkanoid/about.html

![The game: three glowing balls after a multiball, neon bricks, a green and a red power-up cube falling towards the paddle](img/screenshot.jpg)

- Plain WebGL 2 and a small helper library, no game engine and no build step.
- Scene graph with local and world transforms; the arena tilts on strong hits and the old bricks fall when a level ends.
- Three cameras: two perspective views and a true orthographic one.
- Lab mode (`L`): live view, projection and view×projection matrices, world axes, light direction, scene graph tree.
- Lighting: directional key light, cold fill light, arena lamp, a point light for every ball, normal and emissive maps, bloom, five colour themes and a day and night cycle on the background.
- Shadow mapping with PCF: the midnight sun renders a depth map (orthographic, refitted to the arena every frame) and the walls, blocks, bar, balls and power-ups cast soft shadows on each other and on the floor; they dim only the sun, never the neon (`6` on/off, `7` strength, depth map inset in lab mode).
- Swept time-of-impact collisions; every ball is equal in multiball, and a life is lost only when the last one falls.
- Power-ups as data: one catalog row per power-up (wide and short paddle, slow and fast ball, multiball, catch, extra life), with stacking effects that expire on their own.
- Eight hand-made levels with resistant and indestructible bricks, and an endless mode generated from a shareable seed (`?seed=abc123`).
- A Levels mode to replay any unlocked level alone, with a record per level; levels unlock as you reach them in the campaign.
- Sound effects and music synthesised at runtime with the Web Audio API from hand-written data and a text score; no audio files, no libraries; every colour theme has its own sound palette (volumes in the menu, `8` mutes).
- HUD, start and end screens, rebindable game keys, keyboard and touch controls.
- The rules, the physics, the power-ups, the key bindings and the level generator are pure modules tested with Node: `node --test test/`.

Run locally with any static server from the repository root, for example `python -m http.server`, then open `http://localhost:8000/`.

Credits from the original project:

- to create the keyboard layout we used [this site](http://www.keyboard-layout-editor.com/#/)
- the first collision code took inspiration from [this page](https://developer.mozilla.org/en-US/docs/Games/Techniques/3D_collision_detection), together with the reflection formula seen during the course for specular light.

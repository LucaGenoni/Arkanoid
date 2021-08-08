# Arkanoid

A 3D paddle-and-bricks game written from scratch in WebGL 2, born as the project for the Computer Graphics course at Politecnico di Milano (2021).

**Play:** https://lucagenoni.github.io/Arkanoid/ · **About the project:** https://lucagenoni.github.io/Arkanoid/about.html

![The game: a glowing ball heading for neon bricks, two power-up capsules falling](img/screenshot.jpg)

- Scene graph with local and world transforms; the arena tilts on strong hits.
- Lab mode (`L`): live view, projection and view×projection matrices, world axes, light direction, scene graph tree.
- Swept time-of-impact collisions in a pure module, tested with Node: `node --test test/`.
- Six hand-made levels stored as text (`lib/levels.js`), timed power-ups, five colour themes, keyboard and touch controls.

Run locally with any static server from the repository root, for example `python -m http.server`, then open `http://localhost:8000/`.

Credits from the original project:

- to create the keyboard layout we used [this site](http://www.keyboard-layout-editor.com/#/)
- the first collision code took inspiration from [this page](https://developer.mozilla.org/en-US/docs/Games/Techniques/3D_collision_detection), together with the reflection formula seen during the course for specular light.

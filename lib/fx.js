// Visual effects as pure logic: a pool of particles, the tumbling debris of the old blocks and the
// per-level tint of the backdrop. No WebGL and no DOM, so it runs in the browser and under Node
// for the tests; drawing is in lib/setup.js (drawParticles) and gameModel.js.
(function (root) {
	"use strict";

	// most particles alive at once: when the pool is full the oldest slots are reused
	var MAX_PARTICLES = 320;
	var GRAVITY = 1.6;          // field units per second squared, pulling towards the floor (-z)

	// a fixed-size pool. Each particle: x y z, velocity vx vy vz, life and maxLife (seconds),
	// colour r g b, size (field units). A dead particle has life <= 0.
	function createPool(max) {
		var list = [];
		for (var i = 0; i < max; i++) list.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1, r: 1, g: 1, b: 1, size: 0.02 });
		return { list: list, next: 0 };
	}

	// takes the next slot of the ring (an old particle is replaced when everything is alive)
	function take(pool) {
		var p = pool.list[pool.next];
		pool.next = (pool.next + 1) % pool.list.length;
		return p;
	}

	// a burst of n particles from (x, y) in a colour: a ring of sparks flying outwards and a
	// little up, so the burst reads from every camera. rnd is Math.random or a test stub.
	function burst(pool, x, y, color, n, speed, rnd) {
		rnd = rnd || Math.random;
		for (var i = 0; i < n; i++) {
			var p = take(pool);
			var a = rnd() * Math.PI * 2;
			var s = speed * (0.35 + 0.65 * rnd());
			p.x = x; p.y = y; p.z = 0.04;
			p.vx = Math.cos(a) * s;
			p.vy = Math.sin(a) * s;
			p.vz = speed * (0.2 + 0.6 * rnd());
			p.maxLife = 0.45 + 0.4 * rnd();
			p.life = p.maxLife;
			// brighter than the block, so the additive burst reads as light
			p.r = Math.min(1, color[0] * 0.8 + 0.25);
			p.g = Math.min(1, color[1] * 0.8 + 0.25);
			p.b = Math.min(1, color[2] * 0.8 + 0.25);
			p.size = 0.028 + 0.034 * rnd();
		}
	}

	// moves the particles by dt seconds and returns how many are alive
	function step(pool, dt) {
		var alive = 0;
		for (var i = 0; i < pool.list.length; i++) {
			var p = pool.list[i];
			if (p.life <= 0) continue;
			p.life -= dt;
			if (p.life <= 0) { p.life = 0; continue; }
			p.vz -= GRAVITY * dt;
			// a light drag, so the burst slows down instead of flying off
			var drag = Math.max(0, 1 - 2.2 * dt);
			p.vx *= drag; p.vy *= drag;
			p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
			// the floor is just under the field
			if (p.z < -0.09) { p.z = -0.09; p.vz = -p.vz * 0.3; }
			alive++;
		}
		return alive;
	}

	// vertex data for the points pass: x y z, size, r g b, alpha per alive particle, packed in `out`
	// (a Float32Array of at least 7 * max entries); returns the number of particles written
	function pack(pool, out) {
		var n = 0;
		for (var i = 0; i < pool.list.length; i++) {
			var p = pool.list[i];
			if (p.life <= 0) continue;
			var k = p.life / p.maxLife;
			var o = n * 8;
			out[o] = p.x; out[o + 1] = p.y; out[o + 2] = p.z; out[o + 3] = p.size * (0.5 + 0.5 * k);
			out[o + 4] = p.r; out[o + 5] = p.g; out[o + 6] = p.b; out[o + 7] = k * k;
			n++;
		}
		return n;
	}

	// DEBRIS: a block that stays after a level is cleared tumbles down and fades.
	// {x, y, z, vx, vy, vz, rx, ry, rz (degrees), sx, sy, sz (spin, degrees per second), age, life}
	var DEBRIS_GRAVITY = 2.6;
	var DEBRIS_LIFE = 1.2;

	function makeDebris(x, y, rnd) {
		rnd = rnd || Math.random;
		return {
			x: x, y: y, z: 0,
			vx: (rnd() - 0.5) * 0.35, vy: -0.15 - 0.25 * rnd(), vz: 0.15 + 0.2 * rnd(),
			rx: 0, ry: 0, rz: 0,
			sx: (rnd() - 0.5) * 260, sy: (rnd() - 0.5) * 200, sz: (rnd() - 0.5) * 160,
			age: 0, life: DEBRIS_LIFE,
		};
	}

	// moves one piece by dt seconds; returns false once it has faded out
	function stepDebris(d, dt) {
		d.age += dt;
		d.vy -= DEBRIS_GRAVITY * dt;
		d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
		d.rx += d.sx * dt; d.ry += d.sy * dt; d.rz += d.sz * dt;
		return d.age < d.life;
	}

	// opacity of a piece: solid for the first third of its life, then a smooth fade
	function debrisAlpha(d) {
		var k = Math.min(Math.max((d.age / d.life - 0.3) / 0.7, 0), 1);
		return 1 - k * k * (3 - 2 * k);
	}

	// BACKDROP per level. Level 0 keeps the theme as it is; the others shift the hue of the sky and
	// the grid by up to HUE_MAX degrees, change their brightness a little and turn the sun.
	var HUE_MAX = 42;
	var BRIGHT_SWING = 0.12;
	var SUN_MAX = 28;

	function levelBackdrop(index) {
		return {
			hue: HUE_MAX * Math.sin(index * 1.7),
			bright: 1 + BRIGHT_SWING * Math.sin(index * 2.3),
			sunAz: SUN_MAX * Math.sin(index * 1.3),
		};
	}

	// hue rotation of an [r, g, b] colour (0..1) by deg degrees, then a brightness factor.
	// It rotates around the grey axis (luma preserving matrix), so greys stay grey.
	function shiftColor(c, deg, bright) {
		var a = deg * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a);
		var r = c[0], g = c[1], b = c[2];
		var out = [
			(0.213 + cs * 0.787 - sn * 0.213) * r + (0.715 - cs * 0.715 - sn * 0.715) * g + (0.072 - cs * 0.072 + sn * 0.928) * b,
			(0.213 - cs * 0.213 + sn * 0.143) * r + (0.715 + cs * 0.285 + sn * 0.140) * g + (0.072 - cs * 0.072 - sn * 0.283) * b,
			(0.213 - cs * 0.213 - sn * 0.787) * r + (0.715 - cs * 0.715 + sn * 0.715) * g + (0.072 + cs * 0.928 + sn * 0.072) * b,
		];
		return out.map(function (v) { return Math.min(1, Math.max(0, v * bright)); });
	}

	var api = {
		MAX_PARTICLES: MAX_PARTICLES, DEBRIS_LIFE: DEBRIS_LIFE, HUE_MAX: HUE_MAX,
		createPool: createPool, burst: burst, step: step, pack: pack,
		makeDebris: makeDebris, stepDebris: stepDebris, debrisAlpha: debrisAlpha,
		levelBackdrop: levelBackdrop, shiftColor: shiftColor,
	};
	if (typeof module !== "undefined" && module.exports) module.exports = api;
	else root.Fx = api;
})(typeof window !== "undefined" ? window : this);

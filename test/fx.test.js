// Run with: node --test test/
const test = require("node:test");
const assert = require("node:assert");
const Fx = require("../lib/fx.js");

const seq = () => { let i = 0; return () => ((i++ * 0.37) % 1); };

test("a burst takes the slots of the pool and never more than its size", () => {
	const pool = Fx.createPool(10);
	Fx.burst(pool, 0.1, 0.2, [1, 0.5, 0], 25, 0.5, seq());
	assert.strictEqual(pool.list.filter(p => p.life > 0).length, 10);
	assert.ok(pool.list.every(p => p.x === 0.1 && p.y === 0.2));
});

test("particles die after their life and stay above the floor", () => {
	const pool = Fx.createPool(8);
	Fx.burst(pool, 0, 0, [1, 1, 1], 8, 0.6, seq());
	let alive = 8;
	for (let i = 0; i < 40; i++) { alive = Fx.step(pool, 0.05); assert.ok(pool.list.every(p => p.z >= -0.09 - 1e-9)); }
	assert.strictEqual(alive, 0);
});

test("pack writes eight numbers per living particle and only for those", () => {
	const pool = Fx.createPool(6);
	Fx.burst(pool, 0, 0, [1, 0, 0], 3, 0.5, seq());
	const out = new Float32Array(6 * 8);
	assert.strictEqual(Fx.pack(pool, out), 3);
	assert.ok(out[7] > 0.99 && out[7] <= 1);
});

test("debris falls, spins and fades out completely before it is dropped", () => {
	const d = Fx.makeDebris(0.2, 0.5, seq());
	assert.strictEqual(Fx.debrisAlpha(d), 1);
	let steps = 0;
	while (Fx.stepDebris(d, 0.02)) steps++;
	assert.ok(steps > 40 && steps < 80);
	assert.ok(d.y < 0.5 && d.rz !== 0);
	assert.ok(Fx.debrisAlpha(d) < 0.01);
});

test("level 0 keeps the theme, the others shift the backdrop within limits", () => {
	assert.deepStrictEqual(Fx.levelBackdrop(0), { hue: 0, bright: 1, sunAz: 0 });
	for (let i = 1; i < 12; i++) {
		const b = Fx.levelBackdrop(i);
		assert.ok(Math.abs(b.hue) <= Fx.HUE_MAX && b.bright > 0.85 && b.bright < 1.15);
	}
	assert.notStrictEqual(Fx.levelBackdrop(1).hue, Fx.levelBackdrop(2).hue);
});

test("a hue shift of zero degrees keeps a colour, and greys stay grey", () => {
	const c = [0.2, 0.5, 0.9];
	Fx.shiftColor(c, 0, 1).forEach((v, i) => assert.ok(Math.abs(v - c[i]) < 0.002));
	const g = Fx.shiftColor([0.4, 0.4, 0.4], 77, 1);
	assert.ok(Math.abs(g[0] - g[1]) < 0.002 && Math.abs(g[1] - g[2]) < 0.002);
});

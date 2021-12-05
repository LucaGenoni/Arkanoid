// Run with: node --test test/
const test = require("node:test");
const assert = require("node:assert");
const P = require("../lib/physics.js");
const Sim = require("../lib/sim.js");

const WALLS = Sim.FIELD.walls;
const R = Sim.FIELD.ballRadius;

function ball(x, y, dx, dy) {
	const l = Math.hypot(dx, dy);
	return { x, y, dx: dx / l, dy: dy / l, r: R, speed: 1 };
}
function deg(rad) { return rad * 180 / Math.PI; }

test("a fast ball does not go through a thin block", () => {
	const world = { walls: WALLS, blocks: [{ cx: 0, cy: 0.5, hx: 0.1, hy: 0.005 }] };
	const b = ball(0, 0.2, 0, 1);
	// 0.6 units in one step: ten times more than the block and the ball together
	const ev = P.moveBall(b, 0.6, world);
	assert.deepStrictEqual(ev.map(e => e.type), ["block"]);
	assert.ok(b.dy < 0, "bounced down");
	assert.ok(b.y < 0.5 - 0.005 - R + 1e-6, "stayed below the block");
});

test("a ball on the corner of a block bounces back along the diagonal", () => {
	const world = { walls: WALLS, blocks: [{ cx: 0, cy: 0, hx: 0.1, hy: 0.05 }] };
	const b = ball(-0.3, -0.25, 1, 1);
	P.moveBall(b, 0.5, world);
	assert.ok(b.dx < 0 && b.dy < 0, "both components reversed");
	assert.ok(Math.abs(Math.abs(b.dx) - Math.abs(b.dy)) < 1e-6);
});

test("two adjacent blocks hit on their common edge give one vertical bounce", () => {
	const world = { walls: WALLS, blocks: [
		{ cx: -0.1, cy: 0.5, hx: 0.1, hy: 0.05 },
		{ cx: 0.1, cy: 0.5, hx: 0.1, hy: 0.05 },
	] };
	for (const dx of [0, 0.6, -0.6]) {
		// start so that the contact point falls exactly on the shared edge x = 0
		const rise = 0.5 - 0.05 - R - 0.3;
		const b = ball(-rise * dx / 0.8, 0.3, dx, 0.8);
		const before = b.dx;
		const ev = P.moveBall(b, 0.3, world);
		assert.strictEqual(ev.filter(e => e.type === "block").length, 1, "one block per contact");
		assert.ok(b.dy < 0, "bounced down");
		assert.ok(Math.abs(b.dx - before) < 1e-9, "horizontal component unchanged");
	}
});

test("the bar decides the exit angle from the impact point", () => {
	const bar = { cx: 0, cy: -0.9, a: 0.17, R: 0.03, vx: 0 };
	const world = { walls: WALLS, blocks: [], bar };
	const centre = ball(0, -0.7, 0, -1);
	P.moveBall(centre, 0.3, world);
	const tilt = Math.abs(deg(Math.atan2(centre.dx, centre.dy)));
	assert.ok(Math.abs(tilt - deg(P.MIN_BAR_TILT)) < 1e-6 && centre.dy > 0, "almost straight up from the centre: " + tilt);
	const edge = ball(0.19, -0.7, 0, -1);
	P.moveBall(edge, 0.3, world);
	const angle = deg(Math.atan2(edge.dx, edge.dy));
	assert.ok(angle > 40 && angle <= 60 + 1e-6, "steep angle near the edge: " + angle);
	const left = ball(-0.19, -0.7, 0, -1);
	P.moveBall(left, 0.3, world);
	assert.ok(left.dx < 0, "left side goes left");
});

test("a moving bar adds a little spin", () => {
	const world = (vx) => ({ walls: WALLS, blocks: [], bar: { cx: 0, cy: -0.9, a: 0.17, R: 0.03, vx } });
	const still = ball(0, -0.7, 0, -1); P.moveBall(still, 0.3, world(0));
	const moving = ball(0, -0.7, 0, -1); P.moveBall(moving, 0.3, world(1.5));
	assert.ok(moving.dx > still.dx);
});

test("walls never leave the ball flatter than the minimum angle", () => {
	const world = { walls: WALLS, blocks: [] };
	const b = ball(0.9, 0, 1, 0.01);
	P.moveBall(b, 0.3, world);
	assert.ok(b.dx < 0);
	assert.ok(Math.abs(b.dy) >= Math.sin(P.MIN_ANGLE) - 1e-9, "dy " + b.dy);
});

test("a resting ball pushed by the bar is moved out and sent up", () => {
	const world = { walls: WALLS, blocks: [], bar: { cx: 0, cy: -0.9, a: 0.17, R: 0.03, vx: 1 } };
	const b = ball(0.18, -0.9, 0.5, -1);
	P.moveBall(b, 0.01, world);
	const p = P.penetration(b.x, b.y, 0, -0.9, 0.17, 0, 0.03 + R - 1e-6);
	assert.strictEqual(p, null, "not inside the bar");
});

test("10000 random steps: no ball inside a block or outside the walls, speed kept", () => {
	let seed = 12345;
	const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
	const blocks = [];
	for (let i = 0; i < 7; i++) for (let j = 0; j < 4; j++)
		blocks.push({ cx: -0.6 + i * 0.2, cy: 0.2 + j * 0.12, hx: 0.1, hy: 0.06 });
	const bar = { cx: 0, cy: -0.9, a: 0.17, R: 0.03, vx: 0 };
	const world = { walls: WALLS, blocks, bar };
	let b = ball(0, -0.5, rnd() - 0.5, 1);
	let stuck = 0, last = null;
	for (let step = 0; step < 10000; step++) {
		const nx = Math.max(-0.8, Math.min(0.8, b.x + (rnd() - 0.5) * 0.05));
		bar.vx = (nx - bar.cx) * 120; bar.cx = nx;
		const dist = 0.005 + rnd() * 0.06;
		P.moveBall(b, dist, world);
		assert.ok(Math.abs(Math.hypot(b.dx, b.dy) - 1) < 1e-9, "unit direction");
		assert.ok(b.x >= WALLS.left + R - 1e-6 && b.x <= WALLS.right - R + 1e-6 && b.y <= WALLS.top - R + 1e-6, "inside the walls");
		for (const k of blocks) assert.strictEqual(P.penetration(b.x, b.y, k.cx, k.cy, k.hx, k.hy, R - 1e-6), null, "inside a block at step " + step);
		if (last && Math.hypot(b.x - last[0], b.y - last[1]) < 1e-6) stuck++;
		last = [b.x, b.y];
		if (b.y < -1.1) b = ball(bar.cx, -0.8, rnd() - 0.5, 1);
	}
	assert.strictEqual(stuck, 0, "never stuck");
});

test("a still bar under the ball does not make an endless vertical bounce", () => {
	const world = { walls: WALLS, blocks: [], bar: { cx: 0, cy: -0.9, a: 0.17, R: 0.03, vx: 0 } };
	const b = ball(0, -0.5, 0, 1);
	let minX = 0, maxX = 0;
	for (let i = 0; i < 4000; i++) {
		P.moveBall(b, 0.0125, world);
		minX = Math.min(minX, b.x); maxX = Math.max(maxX, b.x);
	}
	assert.ok(maxX - minX > 0.3, "the ball drifts sideways: " + (maxX - minX));
});

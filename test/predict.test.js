// Run with: node --test test/
// The event-driven predictor (lib/predict.js) against the stepped physics the game plays (lib/sim.js stepBall):
// same positions at every step up to the bar, same hits, same blocks broken, same timing.
const test = require("node:test");
const assert = require("node:assert");
const P = require("../lib/physics.js");
const Sim = require("../lib/sim.js");
const R = require("../lib/rules.js");
const L = require("../lib/levels.js");
const E = require("../lib/endless.js");
const Pr = require("../lib/predict.js");

const F = Sim.FIELD;
const yLine = F.barY + F.barHalfHeight + F.ballRadius;
const opts = (more) => Object.assign({ velocity: F.velocityBall, stepScale: F.stepScale, dt: F.simStep }, more);

// the hand-made levels and the generated campaign levels up to 40
const LEVELS = L.LEVELS.slice();
for (let n = 9; n <= 40; n++) LEVELS.push(E.campaignLevel(E.CAMPAIGN_SEED, n, L.LEVELS.length, 0));

function lcg(seed) {
	return () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
}

// the stepped reference: n steps of Sim.stepBall with the hits applied as the game applies them
function stepped(ball, blocks, n, more) {
	more = more || {};
	const body = Object.assign({ speed: 0 }, ball), bl = blocks.map((b) => Object.assign({}, b));
	const guard = more.guard ? Object.assign({}, more.guard) : P.newGuard();
	let breaks = more.breaks || 0;
	const trace = [], events = [], kicks = [];
	for (let i = 0; i < n; i++) {
		const speed = (more.velocity || F.velocityBall) * R.speedFactor(breaks);
		body.speed = speed * 60;
		const out = Sim.stepBall(body, { walls: F.walls, blocks: bl, bar: more.bar || null }, speed * F.stepScale, guard, F.simStep);
		out.events.forEach((e) => {
			const h = out.hits.find((x) => x.index === e.index);
			events.push({ type: e.type, broken: e.type === "block" && h.result.broken, step: i + 1 });
		});
		out.hits.forEach((h) => { bl[h.index].hits = h.result.hits; if (h.result.broken) { bl.splice(h.index, 1); breaks++; } });
		trace.push([body.x, body.y, body.dx, body.dy]);
		kicks.push(guard.kicks);
	}
	return { trace, events, body, breaks, kicks };
}

// distance from a point to a polyline [x0, y0, x1, y1, ...]
function distToPolyline(pts, x, y) {
	let best = Infinity;
	for (let i = 0; i + 3 < pts.length; i += 2) {
		const ax = pts[i], ay = pts[i + 1], bx = pts[i + 2], by = pts[i + 3];
		const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
		const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / l2)) : 0;
		best = Math.min(best, Math.hypot(x - ax - vx * t, y - ay - vy * t));
	}
	return best;
}

test("up to the bar the predicted ball is the stepped one at every step (levels 1-40, fixed seeds)", () => {
	const rnd = lcg(777);
	let cases = 0, exact = 0, onLine = 0, worst = 0, worstLine = 0, steps = 0;
	LEVELS.forEach((lv) => {
		for (let k = 0; k < 40; k++) {
			const blocks = Sim.worldBlocks(lv);
			const a = (20 + rnd() * 140) * Math.PI / 180;
			const ball = { x: -0.8 + 1.6 * rnd(), y: -0.85, dx: Math.cos(a), dy: Math.sin(a), r: F.ballRadius };
			const trace = [];
			const st = Pr.start(ball, { walls: F.walls, blocks }, opts({ guard: P.newGuard(), onStep: (s) => trace.push([s.b.x, s.b.y]) }));
			const arr = Pr.toLine(st, yLine, 400, 24000);
			assert.ok(arr, lv.name + " case " + k + ": no arrival");
			const ref = stepped(ball, blocks, trace.length);
			// the polyline of the prediction: start, every contact (the point touched, then the point a hair off the
			// surface where the bounce leaves the ball), the arrival
			const poly = [ball.x, ball.y];
			st.events.forEach((e) => poly.push(e.x - e.nx * 1e-7, e.y - e.ny * 1e-7, e.x, e.y));
			poly.push(arr.x, arr.y);
			let dev = 0, line = 0;
			trace.forEach((p, i) => {
				dev = Math.max(dev, Math.abs(p[0] - ref.trace[i][0]), Math.abs(p[1] - ref.trace[i][1]));
				line = Math.max(line, distToPolyline(poly, ref.trace[i][0], ref.trace[i][1]));
			});
			// the hits, in order, with the blocks they broke
			assert.deepStrictEqual(st.events.map((e) => e.type + (e.broken ? "!" : "")), ref.events.map((e) => e.type + (e.broken ? "!" : "")), lv.name + " case " + k);
			cases++; steps += trace.length;
			if (dev <= 1e-9) exact++;
			if (line <= 1e-9) onLine++;
			worst = Math.max(worst, dev); worstLine = Math.max(worstLine, line);
		}
	});
	assert.ok(exact >= 0.99 * cases, exact + " of " + cases + " within 1e-9 (worst " + worst + ")");
	assert.ok(onLine >= 0.99 * cases, onLine + " of " + cases + " on the polyline within 1e-9 (worst " + worstLine + ")");
	assert.ok(steps > 100000, "steps compared " + steps);
});

test("resistant and steel blocks: hits left, breaks and bounces as in the stepped physics", () => {
	// a column of a 3-hit block over a steel one, between the side walls: the ball goes up and down between them
	const blocks = [
		{ cx: 0.3, cy: 0.5, hx: 0.07, hy: 0.035, hits: 3 },
		{ cx: -0.3, cy: 0.5, hx: 0.07, hy: 0.035, hits: Infinity },
		{ cx: 0, cy: 0.8, hx: 0.07, hy: 0.035, hits: 2 },
	];
	let checked = 0;
	for (let deg = 25; deg <= 155; deg += 5) {
		const a = deg * Math.PI / 180;
		const ball = { x: 0, y: -0.5, dx: Math.cos(a), dy: Math.sin(a), r: F.ballRadius };
		const trace = [];
		const st = Pr.start(ball, { walls: F.walls, blocks }, opts({ guard: P.newGuard(), onStep: (s) => trace.push([s.b.x, s.b.y]) }));
		const arr = Pr.toLine(st, yLine, 400, 24000);
		assert.ok(arr);
		const ref = stepped(ball, blocks, trace.length);
		assert.deepStrictEqual(trace, ref.trace.map((p) => [p[0], p[1]]), "angle " + deg);
		// the blocks still standing: none of the steel is ever broken; the counts match the events
		assert.ok(st.live.some((b) => b.hits === Infinity));
		assert.strictEqual(st.broken, ref.events.filter((e) => e.broken).length);
		assert.strictEqual(st.steel + st.soft + st.broken, st.events.filter((e) => e.type === "block").length);
		st.live.forEach((b) => assert.ok(b.hits > 0));
		if (st.soft > 0) checked++;
		// the snapshot blocks are never changed
		assert.deepStrictEqual(blocks.map((b) => b.hits), [3, Infinity, 2]);
	}
	assert.ok(checked > 5, "flights that hit a resistant block without breaking it: " + checked);
});

test("timing: arrival step with the speed progression, and the anti-loop guard", () => {
	const lv = L.LEVELS[0];
	let faster = 0, kicks = 0;
	[0, 2, 5, 11, 40].forEach((breaks) => {
		for (let deg = 30; deg <= 150; deg += 7) {
			const a = deg * Math.PI / 180;
			const ball = { x: 0.1, y: -0.8, dx: Math.cos(a), dy: Math.sin(a), r: F.ballRadius };
			// a guard about to find a loop, or already in one and about to turn the ball at the next bounce: the
			// predictor must do the same at the same step
			const guard = deg % 3 === 0 ? { idle: P.LOOP_SECONDS - 0.2, bounces: 0, kicks: 0, after: -1 }
				: deg % 3 === 1 ? { idle: 0, bounces: P.LOOP_BOUNCES - 1, kicks: 1, after: -1 }
				: { idle: 0, bounces: 0, kicks: 1, after: P.LOOP_DELAY - 1 };
			const st = Pr.start(ball, { walls: F.walls, blocks: Sim.worldBlocks(lv) }, opts({ breaks, guard }));
			const arr = Pr.toLine(st, yLine, 400, 24000);
			const n = Math.floor(arr.steps) + 1;
			const ref = stepped(ball, Sim.worldBlocks(lv), n, { breaks, guard });
			// the ball crosses the bar line in the step the prediction says, and not before
			const before = n >= 2 ? ref.trace[n - 2] : [ball.x, ball.y];
			assert.ok(before[1] > yLine && ref.trace[n - 1][1] <= yLine, "breaks " + breaks + " angle " + deg);
			assert.ok(Math.abs(arr.x - (before[0] + (ref.trace[n - 1][0] - before[0]) * (before[1] - yLine) / (before[1] - ref.trace[n - 1][1]))) < 1e-9);
			// state left at the start of the arrival step: the blocks broken and the guard kicks of the steps before it
			const upTo = stepped(ball, Sim.worldBlocks(lv), n - 1, { breaks, guard });
			assert.strictEqual(st.breaks, upTo.breaks);
			assert.strictEqual(st.guard.kicks, n >= 2 ? upTo.kicks[n - 2] : guard.kicks);
			kicks += st.guard.kicks - guard.kicks;
			if (R.speedFactor(st.breaks) > R.speedFactor(breaks)) faster++;
		}
	});
	assert.ok(faster > 0, "flights that sped up on the way: " + faster);
	assert.ok(kicks > 10, "guard kicks predicted: " + kicks);
});

test("through the bar: the contact with a standing bar is the stepped one, bit for bit", () => {
	const rnd = lcg(4242);
	let hits = 0, misses = 0;
	for (let k = 0; k < 300; k++) {
		const a = (200 + rnd() * 140) * Math.PI / 180;
		const ball = { x: -0.9 + 1.8 * rnd(), y: -0.3, dx: Math.cos(a), dy: Math.sin(a), r: F.ballRadius };
		const w = 0.08 + 0.3 * rnd();
		const st = Pr.start(ball, { walls: F.walls, blocks: [] }, opts());
		const arr = Pr.toLine(st, yLine, 50, 6000);
		if (!arr) continue;
		const cx = R.clampBar(arr.x + (rnd() - 0.5) * 2.4 * w, w);
		const bar = { cx, cy: F.barY, a: Math.max(w - F.barHalfHeight, 0.001), R: F.barHalfHeight, vx: 0 };
		const res = Pr.throughBar(st, bar, 200);
		const ref = stepped(ball, [], st.steps + 200, { bar });
		const barStep = ref.events.find((e) => e.type === "bar");
		if (!res) { assert.ok(!barStep || barStep.step > st.steps + 200, "case " + k); misses++; continue; }
		assert.strictEqual(res.contact, barStep.step, "case " + k);
		assert.deepStrictEqual([res.state.b.x, res.state.b.y, res.state.b.dx, res.state.b.dy], ref.trace[res.contact - 1], "case " + k);
		hits++;
	}
	assert.ok(hits > 150 && misses > 20, hits + " hits, " + misses + " misses");
});

test("the preview draws the next bounces: solid up to the bar, dashed after it", () => {
	const blocks = Sim.worldBlocks(L.LEVELS[0]);
	const ball = { x: 0, y: -0.8, dx: Math.cos(1.2), dy: Math.sin(1.2), r: F.ballRadius };
	const bar = { cx: 0, cy: F.barY, a: 0.17, R: F.barHalfHeight };
	const p = Pr.preview(ball, { walls: F.walls, blocks }, opts(), { yLine, bar, lost: -1.075 }, 3);
	assert.ok(p.solid.length >= 4 && p.solid.length % 2 === 0);
	assert.strictEqual(p.dashed.length % 2, 0);
	[...p.solid, ...p.dashed].forEach((v) => assert.ok(Number.isFinite(v)));
	// a ball going straight down at an empty field: one solid segment to the bar line, a dashed one after
	const down = Pr.preview({ x: 0.5, y: 0, dx: 0.3, dy: -Math.sqrt(1 - 0.09), r: F.ballRadius }, { walls: F.walls, blocks: [] }, opts(), { yLine, bar, lost: -1.075 }, 3);
	assert.strictEqual(down.solid.length, 4);
	assert.ok(Math.abs(down.solid[3] - yLine) < 1e-12);
	assert.ok(down.dashed.length >= 4);
});

test("nextImpact is what moveBall uses: the first hit, and blocks a cheap reject skips are never hit", () => {
	const rnd = lcg(99);
	const blocks = Sim.worldBlocks(E.campaignLevel(E.CAMPAIGN_SEED, 30, L.LEVELS.length, 0));
	const world = { walls: F.walls, blocks, bar: null };
	for (let k = 0; k < 3000; k++) {
		const a = rnd() * 2 * Math.PI, len = rnd() < 0.5 ? 0.02 : 3;
		const x = -0.95 + 1.9 * rnd(), y = -0.9 + 1.85 * rnd();
		const mx = Math.cos(a) * len, my = Math.sin(a) * len;
		const got = P.nextImpact(x, y, F.ballRadius, mx, my, world, []);
		// brute force over every block, no reject
		let best = null;
		blocks.forEach((b, i) => {
			const h = P.sweepRoundRect(x, y, mx, my, b.cx, b.cy, b.hx, b.hy, F.ballRadius);
			if (h && (best === null || h.t < best.t - 1e-12)) { best = h; best.index = i; }
		});
		if (got && got.type === "block") assert.ok(best && best.index === got.index && best.t === got.t, "case " + k);
		else if (best) assert.ok(got && got.t <= best.t, "case " + k + ": a wall comes first");
	}
});

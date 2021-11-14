// One step of a ball in a level, as pure functions: physics, block hit rules and the anti-loop guard.
// gameModel.js moves its balls with stepBall(), and test/sim.test.js plays whole levels with it
// headless (no WebGL, no DOM), so the tests run the same rules as the game.
(function (root) {
	"use strict";

	var P = typeof module !== "undefined" && module.exports ? require("./physics.js") : root.Physics;
	var R = typeof module !== "undefined" && module.exports ? require("./rules.js") : root.Rules;
	var M = typeof module !== "undefined" && module.exports ? require("./dmath.js") : root.DMath;
	var L = typeof module !== "undefined" && module.exports ? require("./levels.js") : root.Levels;

	// field of the game, as gameModel.js builds it: walls at the inner faces of the barriers, a bar
	// 0.2 wide and 0.03 high (a capsule), a ball of radius 0.025; the simulation runs at 120 Hz
	var FIELD = {
		walls: { left: -0.99, right: 0.99, top: 1.01 },
		barHalfWidth: 0.2, barHalfHeight: 0.03, barY: -1 + 0.03,
		ballRadius: 0.025,
		velocityBall: 0.025, velocityBar: 0.05,
		simStep: 1 / 120,
	};
	FIELD.stepScale = FIELD.simStep * 60;

	// where on the bar (-1 left end .. 1 right end) the auto-player lets the ball land, one entry per bar hit.
	// A bar always dead under the ball would send it straight up every time; a fixed cycle sweeps the
	// formation (it clears the sampled levels faster than aiming at the lowest blocks did)
	var AIM_CYCLE = [0.5, -0.35, 0.85, -0.7, 0.15, -0.9, 0.6, -0.2, 0.95, -0.55];

	// body {x, y, dx, dy, r, speed}; world {walls, blocks: [{cx, cy, hx, hy, hits}], bar}; dist: how far
	// the ball moves; guard (optional, see Physics.newGuard); dt: seconds this step covers.
	// Moves the body and returns { events, hits } where hits are the blocks hit, from the last index to
	// the first so the caller can remove them while walking the list: { index, result } with result from
	// Rules.hitBlock. Block hits are not applied: the caller owns the blocks.
	function stepBall(body, world, dist, guard, dt) {
		var events = P.moveBall(body, dist, world);
		var hits = [], progress = false, bounces = 0;
		events.forEach(function (e) {
			if (e.type === "bar") progress = true;
			else if (e.type === "wall") bounces++;
			else if (e.type === "block") {
				var b = world.blocks[e.index];
				var result = R.hitBlock(b.hits === undefined ? 1 : b.hits);
				hits.push({ index: e.index, result: result });
				if (b.hits === Infinity) bounces++; else progress = true;
			}
		});
		if (guard) P.stepGuard(guard, body, dt, bounces, progress);
		hits.sort(function (a, b) { return b.index - a.index; });
		return { events: events, hits: hits };
	}

	// the blocks of a level in the form stepBall wants
	function worldBlocks(level, grid) {
		return L.layout(level, grid).blocks.map(function (c) {
			return { cx: c.cx, cy: c.cy, hx: c.hx, hy: c.hy, hits: c.hits };
		});
	}

	// Plays a level with a bar that never misses (it follows the ball) and no power-ups. Returns
	// { cleared, time, steps, serves, bounces, kicks }: time is in simulated seconds, serves counts
	// the launches (more than 1 only if the ball got past the bar).
	// opts: angle (degrees, launch), limit (simulated seconds), blocks (replaces the level's blocks),
	// onStep(steps, body) called after every step (the cross-engine test records the trajectory with it)
	function playLevel(level, opts) {
		opts = opts || {};
		var angle = (opts.angle === undefined ? 75 : opts.angle) * Math.PI / 180;
		var limit = opts.limit || 600;
		var F = FIELD;
		var blocks = opts.blocks || worldBlocks(level);
		var breakable = blocks.filter(function (b) { return b.hits !== Infinity; }).length;
		var bar = { cx: 0, cy: F.barY, a: F.barHalfWidth - F.barHalfHeight, R: F.barHalfHeight, vx: 0 };
		var body, guard, breaks = 0, steps = 0, serves = 0, kicks = 0, aim = 0;
		function serve() {
			serves++;
			body = { x: bar.cx, y: bar.cy + F.barHalfHeight + F.ballRadius, dx: M.cos(angle), dy: M.sin(angle), r: F.ballRadius, speed: 0 };
			guard = P.newGuard();
		}
		serve();
		var maxSteps = Math.round(limit / F.simStep);
		var barMax = F.velocityBar * F.stepScale;
		while (breakable > 0 && steps < maxSteps) {
			steps++;
			// the bar follows the ball (at its own top speed, inside the walls), keeping the contact point
			// at the aim offset of the moment
			var half = bar.a + bar.R + F.ballRadius;
			var want = body.x - AIM_CYCLE[aim % AIM_CYCLE.length] * half;
			want = Math.max(-1 + F.barHalfWidth, Math.min(1 - F.barHalfWidth, want));
			var next = bar.cx + Math.max(-barMax, Math.min(barMax, want - bar.cx));
			bar.vx = (next - bar.cx) / F.simStep;
			bar.cx = next;
			var speed = F.velocityBall * R.speedFactor(breaks);
			body.speed = speed * 60;
			var world = { walls: F.walls, blocks: blocks, bar: bar };
			var before = guard.kicks;
			var out = stepBall(body, world, speed * F.stepScale, guard, F.simStep);
			if (out.events.some(function (e) { return e.type === "bar"; })) aim++;
			kicks += guard.kicks - before;
			out.hits.forEach(function (h) {
				var b = blocks[h.index];
				b.hits = h.result.hits;
				if (h.result.broken) { blocks.splice(h.index, 1); breakable--; breaks++; }
			});
			if (body.y < -1 - body.r * 3) serve();
			if (opts.onStep) opts.onStep(steps, body);
		}
		return { cleared: breakable === 0, time: steps * F.simStep, steps: steps, serves: serves, kicks: kicks, left: breakable };
	}

	var api = { FIELD: FIELD, stepBall: stepBall, worldBlocks: worldBlocks, playLevel: playLevel };
	if (typeof module !== "undefined" && module.exports) module.exports = api;
	else root.Sim = api;
})(typeof window !== "undefined" ? window : this);

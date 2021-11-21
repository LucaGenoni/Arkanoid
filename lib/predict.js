// Event-driven prediction of a ball's flight, as pure functions: no WebGL, no DOM, no globals of the game.
//
// The flight is the same sequence of simulation steps the game plays (lib/sim.js stepBall: lib/physics.js
// moveBall plus the anti-loop guard), only cheaper: one long sweep (Physics.nextImpact, the same search
// moveBall runs) tells how far the next wall or block is, the steps before it are plain straight moves (the
// same additions moveBall does on a step without contacts), and only the step that holds a contact is played
// in full by Sim.stepBall. So, up to the bar, the predicted ball is the stepped ball bit for bit, with two
// reserves: another ball can break a block on the path, and a power-up can change the speed (the times
// change, not the path). After the bar the path depends on where the bar really is and how it moves.
//
// A flight state (start()) holds the ball, its guard, the blocks still standing (hits tracked here, the
// snapshot blocks are never changed), the blocks broken so far (they drive the speed progression) and the
// steps played. toLine() plays it until the step in which the ball comes down to the bar line; throughBar()
// plays a copy of it against a bar standing at a given position.
(function (root) {
	"use strict";

	var node = typeof module !== "undefined" && module.exports;
	var P = node ? require("./physics.js") : root.Physics;
	var R = node ? require("./rules.js") : root.Rules;
	var Sim = node ? require("./sim.js") : root.Sim;

	// length of the long sweep: longer than any straight flight inside the field
	var REACH = 4;
	// a contact that far past the end of a step is still played in full (rounding of the long sweep)
	var TOL = 1e-6;
	var NONE = [];

	// ball {x, y, dx, dy, r} (unit direction); world {walls, blocks: [{cx, cy, hx, hy, hits}]};
	// opts: velocity (ball speed per 60 Hz frame before the progression, as Arkanoid.velocityBall),
	// stepScale (share of a 60 Hz frame a step covers), dt (seconds per step), breaks (blocks broken so far in
	// this life and level), guard ({idle, bounces, kicks}, copied; null: no guard), onStep(state) after every step
	function start(ball, world, opts) {
		opts = opts || {};
		var live = [];
		for (var i = 0; i < world.blocks.length; i++) {
			var b = world.blocks[i];
			if (b.hits === undefined || b.hits > 0) live.push(b);
		}
		var g = opts.guard;
		return {
			b: { x: ball.x, y: ball.y, dx: ball.dx, dy: ball.dy, r: ball.r, speed: 0 },
			guard: g ? { idle: g.idle, bounces: g.bounces, kicks: g.kicks } : null,
			walls: world.walls, live: live,
			velocity: opts.velocity, stepScale: opts.stepScale === undefined ? 0.5 : opts.stepScale,
			dt: opts.dt === undefined ? 1 / 120 : opts.dt,
			breaks: opts.breaks || 0, steps: 0,
			broken: 0, soft: 0, steel: 0, wallHits: 0,
			events: [], onStep: opts.onStep || null,
		};
	}

	// an independent copy (blocks are shared until one is hit: a hit replaces the entry, never the object)
	function clone(st) {
		var g = st.guard;
		return {
			b: { x: st.b.x, y: st.b.y, dx: st.b.dx, dy: st.b.dy, r: st.b.r, speed: st.b.speed },
			guard: g ? { idle: g.idle, bounces: g.bounces, kicks: g.kicks } : null,
			walls: st.walls, live: st.live.slice(),
			velocity: st.velocity, stepScale: st.stepScale, dt: st.dt,
			breaks: st.breaks, steps: st.steps,
			broken: st.broken, soft: st.soft, steel: st.steel, wallHits: st.wallHits,
			events: [], onStep: st.onStep,
		};
	}

	// distance the ball travels in the next step
	function stepDist(st) {
		return st.velocity * R.speedFactor(st.breaks) * st.stepScale;
	}

	// one full step (lib/sim.js stepBall, the game's ball step) against the standing blocks and, when given,
	// the bar {cx, cy, a, R, vx}; the hits are applied as the game applies them. Returns the events.
	function playStep(st, bar) {
		var speed = st.velocity * R.speedFactor(st.breaks);
		st.b.speed = speed * 60;
		var world = { walls: st.walls, blocks: st.live, bar: bar || null };
		var out = Sim.stepBall(st.b, world, speed * st.stepScale, st.guard, st.dt);
		st.steps++;
		var ev = out.events, hits = out.hits;
		for (var k = 0; k < ev.length; k++) {
			var e = ev[k];
			var rec = { type: e.type, x: e.x, y: e.y, nx: e.nx, ny: e.ny, step: st.steps, broken: false, steel: false };
			if (e.type === "block") {
				// a block is hit at most once in a step: its result is the hit with the same index
				for (var j = 0; j < hits.length; j++) {
					if (hits[j].index !== e.index) continue;
					rec.broken = hits[j].result.broken;
					rec.steel = hits[j].result.hits === Infinity;
				}
			} else if (e.type === "wall") st.wallHits++;
			st.events.push(rec);
		}
		// hits from the last index, so removing a broken block keeps the others in place
		for (var h = 0; h < hits.length; h++) {
			var res = hits[h].result, old = st.live[hits[h].index];
			if (res.broken) {
				st.live.splice(hits[h].index, 1);
				st.breaks++;
				st.broken++;
			} else if (res.hits === Infinity) st.steel++;
			else {
				st.live[hits[h].index] = { cx: old.cx, cy: old.cy, hx: old.hx, hy: old.hy, hits: res.hits };
				st.soft++;
			}
		}
		if (st.onStep) st.onStep(st);
		return ev;
	}

	// a straight step with no contact: what moveBall and the guard do on such a step, without the sweeps
	function freeStep(st, dist) {
		var b = st.b;
		b.x += b.dx * dist; b.y += b.dy * dist;
		st.steps++;
		var kicked = st.guard ? P.stepGuard(st.guard, b, st.dt, 0, false) : false;
		if (st.onStep) st.onStep(st);
		return kicked;
	}

	// Plays the flight until the step in which the ball centre comes down to yLine (the top of the bar grown
	// by the ball radius: above it the bar cannot be touched). The state is left at the start of that step.
	// Returns the arrival {x, y, dx, dy, steps} (steps: steps from the start of the flight to the crossing,
	// with the fraction of the last one), or null when maxEvents contacts or maxSteps steps came first.
	function toLine(st, yLine, maxEvents, maxSteps) {
		maxEvents = maxEvents || 64;
		maxSteps = st.steps + (maxSteps || 6000);
		var b = st.b, contacts = 0;
		var world = { walls: st.walls, blocks: st.live, bar: null };
		while (contacts < maxEvents && st.steps < maxSteps) {
			if (b.dy < 0 && b.y <= yLine) return arrival(st, 0, 0);
			world.blocks = st.live;
			var dl = b.dy < 0 ? (b.y - yLine) / -b.dy : Infinity;
			var reach = sweepLength(st, dl);
			var hit = P.nextImpact(b.x, b.y, b.r, b.dx * reach, b.dy * reach, world, NONE);
			var e = hit ? hit.t * reach : Infinity;
			var dist = stepDist(st), kicked = false;
			// whole steps before the next contact or the bar line
			while (e > dist + TOL && dl > dist && st.steps < maxSteps) {
				kicked = freeStep(st, dist);
				e -= dist; dl -= dist;
				if (kicked) break;
			}
			if (kicked) continue;
			if (dl <= dist && dl < e) return arrival(st, dl, dist);
			if (st.steps >= maxSteps) break;
			// a contact and then the bar line in the same step: the bar may be hit in this step too, so the state
			// stays at its start; the crossing comes from a copy played through it
			if (dl <= dist + TOL) {
				var c = clone(st);
				c.onStep = null;
				playStep(c, null);
				if (c.b.dy < 0 && c.b.y <= yLine) {
					var back = (yLine - c.b.y) / c.b.dy;
					return { x: c.b.x + c.b.dx * back, y: yLine, dx: c.b.dx, dy: c.b.dy, steps: st.steps + Math.min(Math.max(1 + back / dist, 0), 1) };
				}
			}
			var before = st.events.length;
			playStep(st, null);
			contacts += Math.max(st.events.length - before, 1);
		}
		return null;
	}

	// length of the long sweep: up to the first wall (or the bar line, dl) and a little more, so the segment
	// is the real straight flight and the cheap rejects of nextImpact skip most blocks
	function sweepLength(st, dl) {
		var b = st.b, w = st.walls, L = dl;
		if (b.dx < 0) L = Math.min(L, (w.left + b.r - b.x) / b.dx);
		if (b.dx > 0) L = Math.min(L, (w.right - b.r - b.x) / b.dx);
		if (b.dy > 0) L = Math.min(L, (w.top - b.r - b.y) / b.dy);
		return Math.min(Math.max(L, 0) + 0.01, REACH);
	}

	function arrival(st, dl, dist) {
		var b = st.b;
		return { x: b.x + b.dx * dl, y: b.y + b.dy * dl, dx: b.dx, dy: b.dy, steps: st.steps + (dist > 0 ? dl / dist : 0) };
	}

	// Plays a copy of the state (left by toLine at the start of the arrival step) against a bar standing at
	// bar {cx, cy, a, R} until it touches it. Returns {state, contact} (contact: steps from the start of the
	// flight to the end of the step with the bar hit) or null when the ball falls past the bar.
	function throughBar(st, bar, maxSteps) {
		var s = clone(st), b = s.b;
		var shape = { cx: bar.cx, cy: bar.cy, a: bar.a, R: bar.R, vx: bar.vx || 0 };
		var world = { walls: s.walls, blocks: s.live, bar: shape };
		var lost = -1 - 3 * b.r;
		maxSteps = s.steps + (maxSteps || 80);
		while (s.steps < maxSteps && b.y >= lost) {
			// the steps before the next contact (the bar included) are straight, as in toLine
			world.blocks = s.live;
			var hit = P.nextImpact(b.x, b.y, b.r, b.dx * REACH, b.dy * REACH, world, NONE);
			var e = hit ? hit.t * REACH : Infinity;
			var dist = stepDist(s), kicked = false;
			while (e > dist + TOL && s.steps < maxSteps && b.y >= lost) {
				kicked = freeStep(s, dist);
				e -= dist;
				if (kicked) break;
			}
			if (kicked || s.steps >= maxSteps || b.y < lost) continue;
			var ev = playStep(s, shape);
			for (var k = 0; k < ev.length; k++) if (ev[k].type === "bar") return { state: s, contact: s.steps };
		}
		return null;
	}

	// Points of the next n bounces of a ball, for the drawing: solid up to the bar (certain), dashed after it
	// (the bar standing at barCx). Returns {solid: [x, y, ...], dashed: [x, y, ...]} in field coordinates.
	// field {yLine, bar: {cx, cy, a, R}, lost (y below which the ball is gone)}
	function preview(ball, world, opts, field, n) {
		n = n || 3;
		var st = start(ball, world, opts);
		var solid = [ball.x, ball.y], dashed = [];
		var arr = toLine(st, field.yLine, n, 2400);
		st.events.slice(0, n).forEach(function (e) { solid.push(e.x, e.y); });
		var left = n - st.events.length;
		if (!arr || left <= 0) {
			if (!arr && st.events.length < n) solid.push(st.b.x, st.b.y);
			return { solid: solid, dashed: dashed };
		}
		solid.push(arr.x, arr.y);
		dashed.push(arr.x, arr.y);
		var hit = throughBar(st, field.bar, 80);
		if (!hit) {
			// past the bar: straight down to where the ball is lost
			var t = (arr.y - field.lost) / Math.max(-arr.dy, 1e-6);
			dashed.push(arr.x + arr.dx * t, arr.y + arr.dy * t);
			return { solid: solid, dashed: dashed };
		}
		var s = hit.state;
		s.events.forEach(function (e) { if (left-- > 0) dashed.push(e.x, e.y); });
		if (left > 0) {
			s.events = [];
			toLine(s, field.yLine, left, 2400);
			s.events.slice(0, left).forEach(function (e) { dashed.push(e.x, e.y); });
			if (s.events.length < left) dashed.push(s.b.x, s.b.y);
		}
		return { solid: solid, dashed: dashed };
	}

	var api = { start: start, clone: clone, stepDist: stepDist, playStep: playStep, toLine: toLine, throughBar: throughBar, preview: preview, REACH: REACH };
	if (node) module.exports = api;
	else root.Predict = api;
})(typeof window !== "undefined" ? window : this);

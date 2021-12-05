// The autopilot: a player that drives the bar, the aim, the launch and the release of caught balls, as pure
// functions on a snapshot of the game (Arkanoid.snapshot in gameModel.js): no WebGL, no DOM, no globals.
//
// It plays by the rules of a human. The bar is driven only through bar.move in -1..1, with the law of the
// "follow finger" touch control (move = (target - x) / top step, clamped), so it is never faster than the
// arrows; the aim turns at most as fast as the arrow keys; the launch and the release go through the same
// calls as Space. It decides from the predicted flights (lib/predict.js), every PLAN_EVERY simulation steps,
// with a fixed budget of predictions (never adaptive: the same snapshot gives the same decision on every
// device).
//
// The plan, while playing:
//  1. arrivals: where and when every free ball comes down to the bar, in time order;
//  2. the ball to save: the first one the bar can still reach; with several balls, the target that leaves the
//     most of the others reachable;
//  3. where the ball lands on the bar: OFFSETS along the bar, the ones the bar cannot reach with MARGIN_STEPS
//     steps to spare dropped; each is played through the bar and up to its next return;
//  4. score: broken blocks, hits on resistant ones, a return the bar can reach comfortably, other balls left
//     reachable, falling power-ups (a soft term: never at the cost of a save);
//  5. hysteresis: the offset chosen before is kept while it stays within HYSTERESIS points of the best.
(function (root) {
	"use strict";

	var node = typeof module !== "undefined" && module.exports;
	var Pr = node ? require("./predict.js") : root.Predict;
	var R = node ? require("./rules.js") : root.Rules;
	var Sim = node ? require("./sim.js") : root.Sim;

	var PLAN_EVERY = 2;
	var OFFSETS = [];
	for (var k = -8; k <= 8; k++) OFFSETS.push(k / 10);
	// steps the bar must be in place before the ball touches it (it arrives, stops, then the ball comes)
	var MARGIN_STEPS = 2;
	// the bar does not start moving for less than this
	var DEAD_ZONE = 0.002;
	// prediction budget: contacts up to the bar, contacts of the flight after it, balls considered as target
	var ARRIVAL_EVENTS = 48;
	var RETURN_EVENTS = 40;
	var MAX_TARGETS = 3;
	// another ball is a candidate target only when it arrives this close (steps) after the first one; with this
	// many balls coming down, the landing offsets are scanned coarse first, then refined around the best
	var TOGETHER_STEPS = 40;
	var MANY_BALLS = 4;
	var HYSTERESIS = 2;
	// the next return is "comfortable" when the bar needs at most this share of the time it has
	var RETURN_SHARE = 0.6;
	// aim: wait after reaching the angle (seconds), the angles tried
	var AIM_WAIT = 0.3;
	var LAUNCH_ANGLES = [];
	for (var a = 60; a <= 120; a += 4) if (Math.abs(a - 90) >= 5) LAUNCH_ANGLES.push(a);
	// caught balls: released this long before the timer would release them (seconds); a free ball arriving
	// sooner than this (steps) comes first
	var RELEASE_BEFORE = 0.3;
	var CATCH_FREE_STEPS = 90;
	// falling power-ups: value of each (good above 0), points per unit of value
	var POWER = { life: 5, "catch": 4, multiball: 3, wide: 2, slow: 1, "short": -3, fast: -3 };
	var POWER_POINTS = 2;
	// a capsule landing this many steps after the ball touched the bar still counts for that bar position
	var POWER_AFTER = 60;

	var FRESH_GUARD = { idle: 0, bounces: 0, kicks: 0, after: -1 };

	function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

	// is the autopilot available on this page (?autopilot in the address)?
	function enabledFromSearch(search) {
		return /[?&]autopilot(=[^&]*)?(&|$)/.test(search || "");
	}

	// the bar move of the "follow" touch law towards target
	function control(target, cx, step) {
		var d = target - cx;
		if (Math.abs(d) < DEAD_ZONE) return 0;
		return clamp(d / step, -1, 1);
	}

	// ---------- the world as the predictor sees it ----------
	function context(snap) {
		var bar = snap.bar, r = snap.balls.length ? snap.balls[0].r : Sim.FIELD.ballRadius;
		var w = bar.targetW === undefined ? bar.w : bar.targetW;
		return {
			snap: snap, r: r, w: w,
			half: w + r,
			yLine: bar.cy + bar.h + r,
			vstep: snap.barStep,
			world: { walls: snap.walls, blocks: snap.blocks },
			opts: { velocity: snap.velocity, stepScale: snap.stepScale, dt: snap.dt, breaks: snap.breaks },
		};
	}

	function barAt(ctx, cx) {
		var h = ctx.snap.bar.h;
		return { cx: cx, cy: ctx.snap.bar.cy, a: Math.max(ctx.w - h, 0.001), R: h, vx: 0 };
	}

	// a flight of the predictor; a ball without a guard yet gets a fresh one, as the game gives it at its first step
	function flight(ctx, b, guard) {
		var o = ctx.opts;
		return Pr.start(b, ctx.world, { velocity: o.velocity, stepScale: o.stepScale, dt: o.dt, breaks: o.breaks, guard: guard || FRESH_GUARD });
	}

	// where and when each free ball comes down to the bar, in time order
	function arrivals(ctx) {
		var out = [];
		ctx.snap.balls.forEach(function (b) {
			if (b.stuck) return;
			var st = flight(ctx, b, b.guard);
			var arr = Pr.toLine(st, ctx.yLine, ARRIVAL_EVENTS);
			if (arr) out.push({ ball: b, state: st, arr: arr });
		});
		out.sort(function (p, q) { return p.arr.steps - q.arr.steps; });
		return out;
	}

	// shortest Manhattan distance from the points of a flight to a breakable block
	function minDistToBlocks(points, live) {
		var best = 9;
		for (var p = 0; p < points.length; p += 2) {
			for (var i = 0; i < live.length; i++) {
				var k = live[i];
				if (k.hits === Infinity) continue;
				var d = Math.abs(points[p] - k.cx) + Math.abs(points[p + 1] - k.cy);
				if (d < best) best = d;
			}
		}
		return best;
	}

	// value of the falling capsules the bar collects standing at cx from step `from` to step `until`
	function powerTerm(ctx, cx, from, until) {
		var snap = ctx.snap, bar = snap.bar, sum = 0;
		(snap.powerups || []).forEach(function (p) {
			var v = POWER[p.id] || 0;
			if (!v || !(snap.fall > 0)) return;
			var land = (p.y - p.hh - bar.cy - bar.h) / snap.fall;
			if (land < from || land > until) return;
			if (Math.abs(p.x - cx) <= ctx.w + p.hw) sum += v * POWER_POINTS;
		});
		return sum;
	}

	// a flight after the bar: blocks it breaks and hits, how close it passes to the blocks, its next return
	function scoreFlight(ctx, st, from, cxFrom) {
		var arr = Pr.toLine(st, ctx.yLine, RETURN_EVENTS);
		var score = 10 * st.broken + 3 * st.soft - 0.5 * st.steel;
		if (st.broken === 0 && st.soft === 0) {
			var pts = [];
			st.events.forEach(function (e) { pts.push(e.x, e.y); });
			pts.push(st.b.x, st.b.y);
			score -= 2 * minDistToBlocks(pts, st.live);
		}
		if (arr) {
			var tnext = arr.steps - from;
			var gap = Math.abs(arr.x - cxFrom) - 0.7 * ctx.half;
			if (gap > ctx.vstep * tnext * RETURN_SHARE) score -= 40;
			score -= 0.001 * tnext;
		} else score -= 5;
		return { score: score, arr: arr };
	}

	// one landing offset u of the target ball: null when the bar cannot be there in time or the ball misses
	function evaluate(ctx, target, u, others) {
		var snap = ctx.snap, bar = snap.bar, walls = snap.walls;
		var cx = R.clampBar(target.arr.x - u * ctx.half, ctx.w);
		var need = Math.abs(cx - bar.cx);
		// cheap check first: the contact is never before the step of the arrival
		if (need > ctx.vstep * (Math.ceil(target.arr.steps) - MARGIN_STEPS)) return null;
		var hit = Pr.throughBar(Pr.clone(target.state), barAt(ctx, cx));
		if (!hit || hit.state.b.dy <= 0) return null;
		if (need > ctx.vstep * (hit.contact - MARGIN_STEPS)) return null;
		var st = hit.state;
		st.broken = 0; st.soft = 0; st.steel = 0; st.events = [];
		var f = scoreFlight(ctx, st, hit.contact, cx);
		var score = f.score, saved = 1;
		if (cx - ctx.w < walls.left + 0.02 || cx + ctx.w > walls.right - 0.02) score -= 3;
		for (var i = 0; i < others.length; i++) {
			var o = others[i], dt = o.arr.steps - hit.contact;
			var far = Math.abs(o.arr.x - cx) - 0.8 * ctx.half;
			var ok = far <= ctx.vstep * Math.abs(dt);
			// a ball arriving before the target is saved only if the bar can go there first
			if (dt < 0) ok = ok && savable(ctx, o);
			if (ok) saved++; else score -= 30;
		}
		score += powerTerm(ctx, cx, 0, hit.contact + POWER_AFTER);
		return { cx: cx, u: u, score: score, saved: saved, contact: hit.contact };
	}

	function savable(ctx, a) {
		return Math.abs(a.arr.x - ctx.snap.bar.cx) - ctx.w < ctx.vstep * a.arr.steps;
	}

	// ---------- decisions ----------
	// best landing for each candidate target; the one saving the most balls wins, the earliest on a tie
	function chooseSave(ctx, arrs, memory) {
		// the first ball the bar can reach, and the ones arriving almost with it
		var cands = [];
		for (var i = 0; i < arrs.length && cands.length < MAX_TARGETS; i++) {
			if (cands.length && arrs[i].arr.steps > arrs[cands[0]].arr.steps + TOGETHER_STEPS) break;
			if (savable(ctx, arrs[i])) cands.push(i);
		}
		if (!cands.length) cands.push(0);
		var pick = null;
		cands.forEach(function (ti) {
			// another target cannot do better than saving every ball
			if (pick && pick.c.saved === arrs.length) return;
			var target = arrs[ti], others = arrs.filter(function (a, j) { return j !== ti; });
			var best = null, keep = null, seen = {};
			var look = function (k) {
				if (k < -8 || k > 8 || seen[k]) return;
				seen[k] = true;
				var c = evaluate(ctx, target, k / 10, others);
				if (!c) return;
				if (!best || c.score > best.score) best = c;
				if (memory.key === target.ball.key && memory.u === k / 10) keep = c;
			};
			// every offset; with many balls every other one, then the two next to the best
			var step = arrs.length >= MANY_BALLS ? 2 : 1;
			for (var k = -8; k <= 8; k += step) look(k);
			if (step > 1 && best) { var b0 = Math.round(best.u * 10); look(b0 - 1); look(b0 + 1); }
			if (memory.key === target.ball.key && memory.u !== null) look(Math.round(memory.u * 10));
			if (!best) return;
			var c = keep && keep.score >= best.score - HYSTERESIS ? keep : best;
			if (!pick || c.saved > pick.c.saved) pick = { c: c, target: target };
		});
		return pick;
	}

	// a good capsule the bar can collect on the way, still reaching cx for the contact; the target meanwhile
	function detour(ctx, plan) {
		var snap = ctx.snap, bar = snap.bar, best = null;
		if (!(snap.fall > 0)) return null;
		(snap.powerups || []).forEach(function (p) {
			var v = POWER[p.id] || 0;
			if (v <= 0) return;
			var land = (p.y - p.hh - bar.cy - bar.h) / snap.fall;
			if (land < 1 || land > plan.contact - MARGIN_STEPS) return;
			// the closest bar position that collects it, a little inside
			var reach = ctx.w + p.hw - 0.02;
			var q = R.clampBar(clamp(bar.cx, p.x - reach, p.x + reach), ctx.w);
			if (Math.abs(q - p.x) > ctx.w + p.hw) return;
			if (Math.abs(q - bar.cx) > ctx.vstep * (land - 1)) return;
			if (Math.abs(plan.cx - q) > ctx.vstep * (plan.contact - land - 2 * MARGIN_STEPS)) return;
			if (!best || v > best.v || (v === best.v && land < best.land)) best = { v: v, land: land, x: q };
		});
		return best ? best.x : null;
	}

	// caught balls: where to take the bar before letting them go (their direction is fixed)
	function chooseRelease(ctx, memory) {
		var snap = ctx.snap, bar = snap.bar, walls = snap.walls;
		var stuck = snap.balls.filter(function (b) { return !!b.stuck; });
		var time = Math.max((snap.catchTime || 0) - RELEASE_BEFORE, 0) / snap.dt;
		var best = null, keep = null;
		OFFSETS.forEach(function (u) {
			var cx = R.clampBar(bar.cx + u * 0.5, ctx.w);
			if (Math.abs(cx - bar.cx) > ctx.vstep * time) return;
			var score = 0;
			stuck.forEach(function (b) {
				var s = b.stuck, x = clamp(cx + s.dx, walls.left + b.r, walls.right - b.r);
				var d = R.unitDirection(s.direction);
				var st = flight(ctx, { x: x, y: bar.cy + s.dy, dx: d[0], dy: d[1], r: b.r }, null);
				score += scoreFlight(ctx, st, 0, cx).score;
			});
			score -= 0.01 * Math.abs(cx - bar.cx) / ctx.vstep;
			var c = { cx: cx, u: u, score: score };
			if (!best || c.score > best.score) best = c;
			if (memory.key === "catch" && memory.u === u) keep = c;
		});
		if (!best) return { cx: bar.cx, u: 0 };
		return keep && keep.score >= best.score - HYSTERESIS ? keep : best;
	}

	// the launch angle that breaks the most on the first flight
	function chooseAngle(ctx) {
		var snap = ctx.snap, ball = snap.balls[0], best = null;
		if (!ball) return 75;
		LAUNCH_ANGLES.forEach(function (deg) {
			var d = R.launchDirection(deg);
			var st = flight(ctx, { x: ball.x, y: ball.y, dx: d[0], dy: d[1], r: ball.r }, null);
			var arr = Pr.toLine(st, ctx.yLine, RETURN_EVENTS);
			var sc = 10 * st.broken + 3 * st.soft - (arr ? 0 : 5);
			// a first return near the bar is easier
			if (arr) sc -= 0.5 * Math.abs(arr.x - snap.bar.cx);
			if (!best || sc > best.sc) best = { deg: deg, sc: sc };
		});
		return best.deg;
	}

	// The snapshot of a game: h is shaped like Arkanoid (state, block, balls, bar, barTargetWidth, velocityBar,
	// velocityBall, breaks, ballAngle, catchTime, powerup, powerUpVelocity); k: {walls, simStep, stepScale}.
	// Plain numbers and copies, except `key` (the ball object, to recognise it in the next plan) and the guards
	// (read only).
	function snapshotOf(h, k) {
		var bar = h.bar;
		return {
			state: h.state, walls: k.walls, dt: k.simStep, stepScale: k.stepScale,
			blocks: h.block.map(function (b) { return { cx: b.center[0], cy: b.center[1], hx: b.dimensions[0], hy: b.dimensions[1], hits: b.hits }; }),
			balls: h.balls.map(function (b) {
				var d = R.unitDirection(b.direction);
				return { key: b, x: b.center[0], y: b.center[1], dx: d[0], dy: d[1], r: b.radius, guard: b.guard || null,
					stuck: b.stuck ? { dx: b.stuck.dx, dy: b.stuck.dy, direction: b.stuck.direction } : null };
			}),
			bar: { cx: bar.center[0], cy: bar.center[1], w: bar.dimensions[0], h: bar.dimensions[1],
				targetW: h.barTargetWidth === undefined ? bar.dimensions[0] : h.barTargetWidth },
			barStep: h.velocityBar * k.stepScale,
			velocity: h.velocityBall, breaks: h.breaks,
			ballAngle: h.ballAngle, aimStep: k.stepScale,
			catchTime: h.catchTime,
			powerups: (h.powerup || []).map(function (p) { return { x: p.center[0], y: p.center[1], hw: p.dimensions[0], hh: p.dimensions[1], id: p.powerUpId }; }),
			fall: (h.powerUpVelocity || 0) * k.stepScale,
		};
	}

	// the next n bounces of every free ball for the lab drawing (Predict.preview), the bar standing at cx
	function previews(snap, cx, n) {
		var ctx = context(snap), out = [];
		var field = { yLine: ctx.yLine, bar: barAt(ctx, R.clampBar(cx, ctx.w)), lost: -1 - 3 * ctx.r };
		snap.balls.forEach(function (b) {
			if (b.stuck) return;
			var o = ctx.opts;
			out.push(Pr.preview(b, ctx.world, { velocity: o.velocity, stepScale: o.stepScale, dt: o.dt, breaks: o.breaks, guard: b.guard || FRESH_GUARD }, field, n || 3));
		});
		return out;
	}

	// ---------- the player ----------
	function create() {
		var mem = { key: null, u: null, tick: 0, target: null, release: false, angle: null, wait: 0, state: null };

		// a fresh plan from the snapshot: { target, release }
		function plan(snap) {
			var ctx = context(snap);
			if (snap.state !== "Playing") return { target: snap.bar.cx, release: false };
			var arrs = arrivals(ctx);
			var stuck = snap.balls.some(function (b) { return !!b.stuck; });
			if (stuck && (!arrs.length || arrs[0].arr.steps > CATCH_FREE_STEPS)) {
				var c = chooseRelease(ctx, mem);
				mem.key = "catch"; mem.u = c.u;
				var there = Math.abs(c.cx - snap.bar.cx) < 1e-9;
				return { target: c.cx, release: there || snap.catchTime <= RELEASE_BEFORE };
			}
			var release = stuck && snap.catchTime <= RELEASE_BEFORE;
			if (!arrs.length) { mem.key = null; return { target: snap.bar.cx, release: release }; }
			var pick = chooseSave(ctx, arrs, mem);
			if (!pick) {
				// nothing reachable: chase the first ball anyway
				mem.key = null;
				return { target: R.clampBar(arrs[0].arr.x, ctx.w), release: release };
			}
			mem.key = pick.target.ball.key; mem.u = pick.c.u;
			var q = detour(ctx, pick.c);
			return { target: q === null ? pick.c.cx : q, release: release };
		}

		// one simulation step: the inputs for it { move, aim, launch, release }
		function drive(snap) {
			if (snap.state !== mem.state) {
				mem.state = snap.state;
				mem.tick = 0; mem.target = null; mem.angle = null; mem.wait = 0; mem.key = null;
			}
			var out = { move: 0, aim: 0, launch: false, release: false };
			if (snap.state === "Starting") {
				if (mem.angle === null) mem.angle = chooseAngle(context(snap));
				var da = mem.angle - snap.ballAngle;
				if (Math.abs(da) > 1e-6) { out.aim = clamp(da / snap.aimStep, -1, 1); mem.wait = 0; }
				else if (++mem.wait >= Math.round(AIM_WAIT / snap.dt)) out.launch = true;
				return out;
			}
			if (snap.state !== "Playing") return out;
			if (mem.target === null || mem.tick % PLAN_EVERY === 0) {
				var p = plan(snap);
				mem.target = p.target; mem.release = p.release;
			}
			mem.tick++;
			out.move = control(mem.target, snap.bar.cx, snap.barStep);
			out.release = mem.release;
			if (out.release) mem.release = false;
			return out;
		}

		return { plan: plan, drive: drive, memory: mem };
	}

	var api = {
		create: create, snapshotOf: snapshotOf, previews: previews, enabledFromSearch: enabledFromSearch, control: control,
		PLAN_EVERY: PLAN_EVERY, OFFSETS: OFFSETS, LAUNCH_ANGLES: LAUNCH_ANGLES, DEAD_ZONE: DEAD_ZONE,
	};
	if (node) module.exports = api;
	else root.Autopilot = api;
})(typeof window !== "undefined" ? window : this);

// Ball physics with continuous (swept) collisions, no WebGL and no globals of the game,
// so it runs in the browser and under Node for the tests.
//
// Every obstacle is a rounded rectangle: a core box (half extents hx, hy) grown by a radius.
// Blocks are boxes grown by the ball radius; the bar is a capsule (hy = 0) grown by its own
// half height plus the ball radius. Walls are half-planes.
(function (root) {
	"use strict";

	// deterministic trigonometry (lib/dmath.js): the same bits on every engine
	var M = typeof module !== "undefined" && module.exports ? require("./dmath.js") : root.DMath;

	var EPS = 1e-9;
	// how deep a ball may start inside a surface and still bounce off it (float rounding, pushes)
	var SKIN = 1e-6;
	var MAX_ITERATIONS = 8;
	// the ball leaves the bar at most this far from the vertical
	var MAX_BAR_ANGLE = 60 * Math.PI / 180;
	// the ball never travels flatter than this
	var MIN_ANGLE = 15 * Math.PI / 180;
	// share of the bar speed added to the ball when it bounces on the bar
	var BAR_SPIN = 0.15;
	// the ball never leaves the bar closer than this to the vertical (no endless vertical bounce)
	var MIN_BAR_TILT = 3 * Math.PI / 180;

	function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

	// first time t in [0, 1] when the point p + t*m enters the circle (c, R)
	function sweepCircle(px, py, mx, my, cx, cy, R) {
		var fx = px - cx, fy = py - cy;
		var a = mx * mx + my * my;
		if (a < EPS * EPS) return null;
		var b = 2 * (fx * mx + fy * my);
		var c = fx * fx + fy * fy - R * R;
		if (c < 0) {
			// starting a hair inside (rounding, pushes) and going in: contact now, not a pass through
			var d = Math.sqrt(fx * fx + fy * fy);
			if (b < 0 && d > EPS && R - d <= SKIN) return { t: 0, nx: fx / d, ny: fy / d };
			return null;
		}
		var disc = b * b - 4 * a * c;
		if (disc < 0) return null;
		var t = (-b - Math.sqrt(disc)) / (2 * a);
		if (t < 0 || t > 1) return null;
		return { t: t, nx: (fx + mx * t) / R, ny: (fy + my * t) / R };
	}

	// first contact of the point p + t*m with a rounded rectangle; faces win ties with corners
	function sweepRoundRect(px, py, mx, my, cx, cy, hx, hy, R) {
		var best = null;
		function take(h) { if (h && (best === null || h.t < best.t - 1e-12)) best = h; }
		var t, x, y;
		// a start up to SKIN inside a face, going in, touches it now
		function skin(t, m) { return t < 0 && -t * Math.abs(m) <= SKIN ? 0 : t; }
		if (mx > 0) { t = skin((cx - hx - R - px) / mx, mx); y = py + my * t; if (t >= 0 && t <= 1 && Math.abs(y - cy) <= hy) take({ t: t, nx: -1, ny: 0 }); }
		if (mx < 0) { t = skin((cx + hx + R - px) / mx, mx); y = py + my * t; if (t >= 0 && t <= 1 && Math.abs(y - cy) <= hy) take({ t: t, nx: 1, ny: 0 }); }
		if (my > 0) { t = skin((cy - hy - R - py) / my, my); x = px + mx * t; if (t >= 0 && t <= 1 && Math.abs(x - cx) <= hx) take({ t: t, nx: 0, ny: -1 }); }
		if (my < 0) { t = skin((cy + hy + R - py) / my, my); x = px + mx * t; if (t >= 0 && t <= 1 && Math.abs(x - cx) <= hx) take({ t: t, nx: 0, ny: 1 }); }
		for (var sx = -1; sx <= 1; sx += 2) {
			for (var sy = -1; sy <= 1; sy += 2) {
				take(sweepCircle(px, py, mx, my, cx + sx * hx, cy + sy * hy, R));
			}
		}
		return best;
	}

	// overlap of the point p with a rounded rectangle: outward normal and depth, or null
	function penetration(px, py, cx, cy, hx, hy, R) {
		var qx = clamp(px, cx - hx, cx + hx), qy = clamp(py, cy - hy, cy + hy);
		var dx = px - qx, dy = py - qy;
		var d = Math.sqrt(dx * dx + dy * dy);
		if (d >= R) return null;
		if (d > EPS) return { nx: dx / d, ny: dy / d, depth: R - d };
		// centre inside the core box: leave through the nearest side
		var ox = hx - Math.abs(px - cx), oy = hy - Math.abs(py - cy);
		if (ox < oy) return { nx: px >= cx ? 1 : -1, ny: 0, depth: ox + R };
		return { nx: 0, ny: py >= cy ? 1 : -1, depth: oy + R };
	}

	function reflect(ball, nx, ny) {
		var dot = ball.dx * nx + ball.dy * ny;
		if (dot >= 0) return false;
		ball.dx -= 2 * dot * nx;
		ball.dy -= 2 * dot * ny;
		return true;
	}

	// keeps the direction unit length and at least MIN_ANGLE away from the horizontal
	function normalize(ball) {
		var len = Math.sqrt(ball.dx * ball.dx + ball.dy * ball.dy) || 1;
		ball.dx /= len; ball.dy /= len;
		var s = M.sin(MIN_ANGLE);
		if (Math.abs(ball.dy) < s) {
			var sy = ball.dy < 0 ? -1 : 1, sx = ball.dx < 0 ? -1 : 1;
			ball.dy = sy * s;
			ball.dx = sx * M.cos(MIN_ANGLE);
		}
	}

	// exit direction from the bar, decided by where the ball touches it
	function barBounce(ball, bar) {
		var incomingSide = ball.dx < 0 ? -1 : 1;
		var half = bar.a + bar.R + ball.r;
		var t = clamp((ball.x - bar.cx) / half, -1, 1);
		var angle = t * MAX_BAR_ANGLE;
		ball.dx = M.sin(angle) + BAR_SPIN * (bar.vx || 0) / (ball.speed || 1);
		ball.dy = M.cos(angle);
		var len = Math.sqrt(ball.dx * ball.dx + ball.dy * ball.dy);
		ball.dx /= len; ball.dy /= len;
		// never flatter than the steepest bar angle allows
		var minSide = M.sin(MIN_BAR_TILT);
		if (Math.abs(ball.dx) < minSide) {
			// keep the side the ball came from
			ball.dx = incomingSide * minSide;
			ball.dy = M.cos(MIN_BAR_TILT);
		}
		var maxSide = M.sin(MAX_BAR_ANGLE);
		if (Math.abs(ball.dx) > maxSide) {
			ball.dx = (ball.dx < 0 ? -1 : 1) * maxSide;
			ball.dy = M.cos(MAX_BAR_ANGLE);
		}
	}

	function resolveWalls(ball, w) {
		if (ball.x < w.left + ball.r) { ball.x = w.left + ball.r; if (ball.dx < 0) ball.dx = -ball.dx; }
		if (ball.x > w.right - ball.r) { ball.x = w.right - ball.r; if (ball.dx > 0) ball.dx = -ball.dx; }
		if (ball.y > w.top - ball.r) { ball.y = w.top - ball.r; if (ball.dy > 0) ball.dy = -ball.dy; }
	}

	// pushes the ball out of anything it overlaps (the bar can move into a resting ball)
	function resolveOverlaps(ball, world, events) {
		var bar = world.bar, w = world.walls;
		var p = bar ? penetration(ball.x, ball.y, bar.cx, bar.cy, bar.a, 0, bar.R + ball.r) : null;
		if (p) {
			ball.x += p.nx * (p.depth + 1e-6);
			ball.y += p.ny * (p.depth + 1e-6);
			// Pinched: the bar end pushed the ball into a side wall, and the wall would push it back into
			// the bar. The ball cannot go sideways, so it rides over the rounded end (under it, when it is
			// already below the bar): it sits on the bar surface right above (below) where the wall keeps it.
			var Rb = bar.R + ball.r;
			var xw = clamp(ball.x, w.left + ball.r, w.right - ball.r);
			var pinched = xw !== ball.x && penetration(xw, ball.y, bar.cx, bar.cy, bar.a, 0, Rb + SKIN);
			if (pinched) {
				var ex = xw - clamp(xw, bar.cx - bar.a, bar.cx + bar.a);
				var side = ball.y >= bar.cy ? 1 : -1;
				var ey = Math.sqrt(Math.max(Rb * Rb - ex * ex, 0));
				ball.x = xw;
				ball.y = bar.cy + side * (ey + SKIN);
				p = { nx: ex / Rb, ny: side * ey / Rb };
			}
			if (p.ny > 0.2 && ball.dy < 0) { barBounce(ball, bar); events.push({ type: "bar" }); }
			else if (reflect(ball, p.nx, p.ny)) {
				// a push by the rounded end can leave it flatter than the minimum: steepen it, away from the bar
				normalize(ball);
				if (ball.dx * p.nx + ball.dy * p.ny < 0) ball.dy = -ball.dy;
			}
			if (pinched) {
				// leave the pinch away from both the wall and the bar
				var wx = xw === w.left + ball.r ? 1 : -1;
				if (ball.dx * wx < 0 || ball.dx * p.nx + ball.dy * p.ny < 0) {
					var bx = wx + p.nx, by = p.ny, len = Math.sqrt(bx * bx + by * by);
					if (len > 1e-3) { ball.dx = bx / len; ball.dy = by / len; }
					else { ball.dx = 0; ball.dy = side; }
				}
			}
		}
		resolveWalls(ball, w);
	}

	// Acute wedges. Between the rounded bar end and a side wall (or any two surfaces meeting at a sharp
	// angle) a ball can bounce from one to the other at the same spot: the bar bounce, decided by where
	// the ball touches the bar and not by the surface, can send it into the wall and the wall back into the
	// bar for ever, and in a narrow V even mirror bounces need dozens of hits to climb out. So when a hit
	// comes less than a ball radius after a hit on another surface, and the new direction goes back into
	// that surface, the ball leaves along the bisector of the two normals, which points away from both.
	function leaveWedge(ball, prev, hit) {
		if (ball.dx * prev.nx + ball.dy * prev.ny >= 0) return;
		var bx = prev.nx + hit.nx, by = prev.ny + hit.ny, len = Math.sqrt(bx * bx + by * by);
		if (len < EPS) return;
		ball.dx = bx / len; ball.dy = by / len;
	}

	// one name per surface, so two hits on the same one are not a wedge
	function surfaceOf(hit) {
		if (hit.type === "wall") return "wall" + hit.nx + "," + hit.ny;
		return hit.type === "block" ? "block" + hit.index : "bar";
	}

	// cheap reject of a block: the box around the move misses the block grown by the ball radius and this
	// margin, or the line of the move misses it (the margin is far above rounding: a block skipped could never
	// be hit)
	var REJECT_MARGIN = 1e-6;

	// The first surface touched by a ball of radius r at (x, y) moving by (mx, my): side and top walls, the
	// blocks of world.blocks whose dead[i] is not set, the bar (world.bar, may be missing). Returns null or
	// { t (share of the move, 0..1), nx, ny (normal of the surface), type: "wall"|"block"|"bar", index }.
	// moveBall and the predictor (lib/predict.js) both use it, so they find the same hits.
	function nextImpact(x, y, r, mx, my, world, dead) {
		var best = null, hit;
		var w = world.walls;
		// a ball already a hair past a wall (pushed there by the nudge off the bar) hits it at once
		if (mx < 0) { var tl = Math.max((w.left + r - x) / mx, 0); if (tl <= 1 && (best === null || tl < best.t)) best = { t: tl, nx: 1, ny: 0, type: "wall" }; }
		if (mx > 0) { var tr = Math.max((w.right - r - x) / mx, 0); if (tr <= 1 && (best === null || tr < best.t)) best = { t: tr, nx: -1, ny: 0, type: "wall" }; }
		if (my > 0) { var tt = Math.max((w.top - r - y) / my, 0); if (tt <= 1 && (best === null || tt < best.t)) best = { t: tt, nx: 0, ny: -1, type: "wall" }; }
		var x0 = mx < 0 ? x + mx : x, x1 = mx < 0 ? x : x + mx;
		var y0 = my < 0 ? y + my : y, y1 = my < 0 ? y : y + my;
		var blocks = world.blocks, len2 = mx * mx + my * my;
		for (var i = 0; i < blocks.length; i++) {
			if (dead[i]) continue;
			var b = blocks[i];
			var gx = b.hx + r + REJECT_MARGIN, gy = b.hy + r + REJECT_MARGIN;
			if (x1 < b.cx - gx || x0 > b.cx + gx || y1 < b.cy - gy || y0 > b.cy + gy) continue;
			// and the line of the move passes farther from the centre than the corners of the grown block
			// (hx + hy bounds the half diagonal): what matters for the long sweeps of the predictor
			var cross = (b.cx - x) * my - (b.cy - y) * mx, rad = b.hx + b.hy + r + REJECT_MARGIN;
			if (cross * cross > rad * rad * len2) continue;
			hit = sweepRoundRect(x, y, mx, my, b.cx, b.cy, b.hx, b.hy, r);
			if (hit && (best === null || hit.t < best.t - 1e-12)) { best = hit; best.type = "block"; best.index = i; }
		}
		if (world.bar) {
			var bar = world.bar;
			hit = sweepRoundRect(x, y, mx, my, bar.cx, bar.cy, bar.a, 0, bar.R + r);
			if (hit && (best === null || hit.t < best.t - 1e-12)) { best = hit; best.type = "bar"; }
		}
		return best;
	}

	// moves the ball by dist along its direction, bouncing on walls, blocks and bar.
	// ball: {x, y, dx, dy, r, speed}; world: {walls: {left, right, top}, blocks: [{cx, cy, hx, hy}],
	// bar: {cx, cy, a, R, vx}}. Returns the events: {type: "wall"|"bar"|"block", index, x, y, nx, ny} (x, y:
	// where the bounce left the ball; nx, ny: normal of the surface); the list also carries `iterations`
	// (sweeps done) and `leftover` (distance not travelled: above 0 only when the MAX_ITERATIONS cap stopped
	// the step).
	function moveBall(ball, dist, world) {
		var events = [];
		var dead = {};
		resolveOverlaps(ball, world, events);
		var remaining = dist;
		var iter, prev = null;
		for (iter = 0; iter < MAX_ITERATIONS && remaining > EPS; iter++) {
			var mx = ball.dx * remaining, my = ball.dy * remaining;
			var r = ball.r;
			var best = nextImpact(ball.x, ball.y, r, mx, my, world, dead);
			if (best === null) {
				ball.x += mx; ball.y += my;
				remaining = 0;
				iter++;
				break;
			}
			ball.x += mx * best.t; ball.y += my * best.t;
			remaining *= 1 - best.t;
			if (best.type === "bar" && best.ny > 0.2) barBounce(ball, world.bar);
			else { reflect(ball, best.nx, best.ny); normalize(ball); }
			// a hair off the surface, so the next sweep does not start inside it
			ball.x += best.nx * 1e-7; ball.y += best.ny * 1e-7;
			best.surface = surfaceOf(best);
			best.x = ball.x; best.y = ball.y;
			if (prev && prev.surface !== best.surface) {
				var gx = ball.x - prev.x, gy = ball.y - prev.y;
				if (gx * gx + gy * gy < r * r) leaveWedge(ball, prev, best);
			}
			prev = best;
			if (best.type === "block") dead[best.index] = true;
			// where the bounce left the ball and the normal of the surface (the predictor's path goes through them)
			events.push({ type: best.type, index: best.index, x: ball.x, y: ball.y, nx: best.nx, ny: best.ny });
		}
		events.iterations = iter;
		events.leftover = remaining > EPS ? remaining : 0;
		return events;
	}

	// ---------- anti-loop guard ----------
	// A ball can bounce for ever between indestructible blocks and walls. The guard counts, per ball,
	// the seconds and the wall/steel bounces since the last "progress" (a bar hit, or a hit on a
	// breakable block). Past LOOP_SECONDS or LOOP_BOUNCES it marks a loop (one kick), and from the
	// LOOP_DELAY-th bounce after that every bounce turns the direction by LOOP_TURN towards the vertical:
	// |dy| only grows, so the turns add up and the 15 degree floor of normalize() never undoes them. The
	// turns stop at MIN_BAR_TILT from the vertical (a ball going straight up and down between a steel
	// block and the top wall is tilted to that angle, so it drifts sideways and gets out) and end with the
	// first progress. Normal play (some progress every few seconds) never reaches the limits.
	var LOOP_SECONDS = 15;
	var LOOP_BOUNCES = 40;
	var LOOP_DELAY = 2;
	var LOOP_TURN = 2 * Math.PI / 180;
	var TURN_COS = M.cos(LOOP_TURN), TURN_SIN = M.sin(LOOP_TURN);
	var TILT_COS = M.cos(MIN_BAR_TILT), TILT_SIN = M.sin(MIN_BAR_TILT);

	// idle: seconds without progress; bounces: wall/steel bounces without progress; kicks: loops found;
	// after: bounces since the loop was found (-1: no loop)
	function newGuard() { return { idle: 0, bounces: 0, kicks: 0, after: -1 }; }

	function copyGuard(g) { return { idle: g.idle, bounces: g.bounces, kicks: g.kicks, after: g.after }; }

	// turns the unit direction by `c, s` (cosine, sine of the angle) towards the vertical, keeping the
	// signs of dx and dy, never closer to the vertical than MIN_BAR_TILT
	function steepen(ball, c, s) {
		var sx = ball.dx < 0 ? -1 : 1, sy = ball.dy < 0 ? -1 : 1;
		var ax = Math.abs(ball.dx), ay = Math.abs(ball.dy);
		var nx = ax * c - ay * s, ny = ay * c + ax * s;
		if (ax <= TILT_SIN || nx < TILT_SIN) { nx = TILT_SIN; ny = TILT_COS; }
		ball.dx = sx * nx; ball.dy = sy * ny;
	}

	// dt seconds passed, `bounces` wall/steel bounces happened, `progress` says if the ball hit the bar
	// or a breakable block. May turn ball.dx/dy; returns true when it did.
	function stepGuard(guard, ball, dt, bounces, progress) {
		if (progress) { guard.idle = 0; guard.bounces = 0; guard.after = -1; return false; }
		if (guard.after < 0) {
			guard.idle += dt;
			guard.bounces += bounces;
			if (guard.idle < LOOP_SECONDS && guard.bounces < LOOP_BOUNCES) return false;
			guard.kicks++;
			guard.idle = 0;
			guard.bounces = 0;
			guard.after = 0;
			return false;
		}
		if (bounces === 0) return false;
		guard.after += bounces;
		if (guard.after < LOOP_DELAY) return false;
		var dx = ball.dx, dy = ball.dy;
		steepen(ball, TURN_COS, TURN_SIN);
		return ball.dx !== dx || ball.dy !== dy;
	}

	var api = {
		newGuard: newGuard, copyGuard: copyGuard, stepGuard: stepGuard, steepen: steepen,
		LOOP_SECONDS: LOOP_SECONDS, LOOP_BOUNCES: LOOP_BOUNCES, LOOP_DELAY: LOOP_DELAY, LOOP_TURN: LOOP_TURN,
		sweepCircle: sweepCircle,
		sweepRoundRect: sweepRoundRect,
		penetration: penetration,
		moveBall: moveBall,
		nextImpact: nextImpact,
		reflect: reflect, normalize: normalize, barBounce: barBounce, leaveWedge: leaveWedge,
		MAX_ITERATIONS: MAX_ITERATIONS,
		MAX_BAR_ANGLE: MAX_BAR_ANGLE,
		MIN_ANGLE: MIN_ANGLE,
		BAR_SPIN: BAR_SPIN,
		MIN_BAR_TILT: MIN_BAR_TILT,
	};
	if (typeof module !== "undefined" && module.exports) module.exports = api;
	else root.Physics = api;
})(typeof window !== "undefined" ? window : this);

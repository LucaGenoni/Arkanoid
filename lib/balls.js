// Ball and power-up rules that involve several balls, as pure functions on plain objects: no WebGL,
// no DOM, no globals of the game, so it runs in the browser and under Node for the tests.
// The "holder" is the game (or a stand-in in the tests): it owns balls (array), ball (the aim alias),
// powerup (falling capsules), mods (running effects, with clear()) and catchTime (see below).
// All balls are equal; a ball is { center, direction, radius, trail, stuck }.
(function (root) {
	"use strict";

	// Multiball: every ball in play (a caught one too, going along the direction it would leave in)
	// is split into three: the ball itself and two clones turned by +-angle degrees. Stops at max
	// balls. make(x, y, dir) builds a clone. Returns the number of balls added.
	function multiball(balls, make, max, angle, split) {
		var added = 0;
		balls.slice().forEach(function (b) {
			var dir = b.stuck ? b.stuck.direction : b.direction;
			split(dir, angle).forEach(function (d) {
				if (balls.length >= max) return;
				balls.push(make(b.center[0], b.center[1], d));
				added++;
			});
		});
		return added;
	}

	// CATCH: one timer shared by every caught ball. It starts with the first catch (when no ball is
	// held) and is not restarted by the catches that follow, so a ball caught later waits less. When
	// it runs out, or on Space / swipe / end of the effect, all the caught balls leave together.
	// holder.catchTime is the seconds left, or null when no ball is held.
	function tryCatch(holder, ball, bar, catchOn, seconds) {
		if (ball.stuck || !catchOn || ball.direction[1] <= 0) return false;
		ball.stuck = {
			dx: ball.center[0] - bar.center[0], dy: ball.center[1] - bar.center[1],
			direction: ball.direction.slice(),
		};
		if (holder.catchTime === null || holder.catchTime === undefined) holder.catchTime = seconds;
		return true;
	}

	// caught balls follow the bar at their own offset; the shared timer runs; true when it released them.
	// walls (optional, {left, right}: inner faces of the side walls) keep a caught ball inside the field
	// when the bar slides under a wall; a caught ball never sinks into the bar (a capsule as tall as the
	// bar), even where the rounded ends are lower or after the bar changed width.
	function stepCatch(holder, bar, dt, walls) {
		var any = false;
		holder.balls.forEach(function (b) {
			var s = b.stuck;
			if (!s) return;
			any = true;
			var w = bar.dimensions[0], h = bar.dimensions[1], r = b.radius || 0;
			s.dx = Math.max(-w, Math.min(w, s.dx));
			var x = bar.center[0] + s.dx;
			if (walls) {
				x = Math.max(walls.left + r, Math.min(walls.right - r, x));
				s.dx = x - bar.center[0];
			}
			// lowest centre height that keeps the ball on the bar surface at this offset
			var a = Math.max(w - h, 0.001), ex = Math.max(Math.abs(s.dx) - a, 0), Rb = h + r;
			var floor = ex < Rb ? Math.sqrt(Rb * Rb - ex * ex) + 1e-6 : 0;
			if (s.dy < floor) s.dy = floor;
			b.center[0] = x;
			b.center[1] = bar.center[1] + s.dy;
		});
		if (!any) { holder.catchTime = null; return false; }
		holder.catchTime -= dt;
		if (holder.catchTime <= 0) return releaseAll(holder);
		return false;
	}

	// every caught ball leaves in the direction it had; true when there was one
	function releaseAll(holder) {
		var any = false;
		holder.balls.forEach(function (b) {
			if (!b.stuck) return;
			any = true;
			b.direction = b.stuck.direction;
			b.stuck = null;
		});
		holder.catchTime = null;
		return any;
	}

	function hasCaught(balls) {
		return balls.some(function (b) { return !!b.stuck; });
	}

	// takes out of the list the balls for which isLost(ball) is true; returns them in list order
	function removeLost(balls, isLost) {
		var lost = [];
		for (var i = 0; i < balls.length; i++) {
			if (isLost(balls[i])) { lost.push(balls[i]); balls.splice(i, 1); i--; }
		}
		return lost;
	}

	// a life is lost only when no ball is left in the field
	function lifeLost(balls) {
		return balls.length === 0;
	}

	// last ball lost, or level cleared: one ball (holder.ball), no ball held, no timed effect, no
	// falling capsule, no trail. Score, lives and record are not touched.
	function resetField(holder) {
		holder.mods.clear();
		holder.powerup = [];
		holder.catchTime = null;
		holder.balls = [holder.ball];
		holder.ball.stuck = null;
		holder.balls.forEach(function (b) { b.trail.length = 0; });
	}

	var api = {
		multiball: multiball, tryCatch: tryCatch, stepCatch: stepCatch, releaseAll: releaseAll,
		hasCaught: hasCaught, removeLost: removeLost, lifeLost: lifeLost, resetField: resetField,
	};
	if (typeof module !== "undefined" && module.exports) module.exports = api;
	else root.Balls = api;
})(typeof window !== "undefined" ? window : this);

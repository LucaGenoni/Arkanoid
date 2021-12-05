// Quality filter of the generated levels, as pure functions: no WebGL, no DOM. The same code runs in the game's
// worker (lib/levelworker.js), in the offline analysis (tools/analyse-campaign.js) and in the tests.
//
// A generated level (Endless.generateLevel(seed, depth, attempt)) has MAX_ATTEMPTS candidate layouts. An attempt
// is accepted when every breakable block is reachable (BFS) and the auto-player of lib/sim.js clears it at every
// angle of ACCEPT.angles within ACCEPT.limit simulated seconds, without bar misses, with at most ACCEPT.maxKicks
// anti-loop kicks and a longest clear time of at most ACCEPT.maxTime s. selectAttempt keeps the first accepted
// attempt, or the best-scoring one when none is accepted. The physics uses lib/dmath.js, so the choice is the
// same on every engine and device.
(function (root) {
	"use strict";

	var node = typeof module !== "undefined" && module.exports;
	var E = node ? require("./endless.js") : root.Endless;
	var Sim = node ? require("./sim.js") : root.Sim;

	// acceptance limits (simulated seconds, guard kicks)
	var ACCEPT = { angles: [65, 90.5, 115], limit: 1200, maxKicks: 2, maxTime: 400 };
	var MAX_ATTEMPTS = 8;

	// blocks, breakable blocks, total hits and steel blocks of a layout
	function tally(rows) {
		var blocks = 0, breakable = 0, hits = 0, steel = 0;
		rows.forEach(function (r) {
			for (var i = 0; i < r.length; i++) {
				var ch = r[i];
				if (ch === "." || ch === " ") continue;
				blocks++;
				if (ch === "X") steel++;
				else { breakable++; hits += ch === "3" ? 3 : ch === "2" ? 2 : 1; }
			}
		});
		return { blocks: blocks, breakable: breakable, hits: hits, steel: steel };
	}

	// plays a level at every angle of ACCEPT and measures it: layout, clear times, kicks, bar misses, whether it
	// is accepted (ok) and a score (lower is better; a broken hard rule outweighs everything)
	function measure(level) {
		var t = tally(level.rows);
		var m = { attempt: level.attempt || 0, rows: level.rows.length, unreachable: E.unreachable(level.rows).length,
			blocks: t.blocks, breakable: t.breakable, hits: t.hits, steel: t.steel };
		var times = [], kicks = [], misses = 0, cleared = 0, steps = 0;
		ACCEPT.angles.forEach(function (angle) {
			var r = Sim.playLevel(level, { angle: angle, limit: ACCEPT.limit });
			times.push(r.time); kicks.push(r.kicks); misses += r.serves - 1; steps += r.steps;
			if (r.cleared) cleared++;
		});
		m.cleared = cleared;
		m.timeMean = times.reduce(function (a, b) { return a + b; }, 0) / times.length;
		m.timeMax = Math.max.apply(null, times);
		m.kicksMax = Math.max.apply(null, kicks);
		m.misses = misses;
		m.steps = steps;
		m.ok = m.unreachable === 0 && cleared === ACCEPT.angles.length && misses === 0 && m.kicksMax <= ACCEPT.maxKicks && m.timeMax <= ACCEPT.maxTime;
		m.score = (m.unreachable ? 1e6 : 0) + (ACCEPT.angles.length - cleared) * 1e5 + misses * 1e3 + m.kicksMax * 100 + m.timeMax;
		return m;
	}

	// The selection of selectAttempt one attempt at a time, so a caller on the page's thread can spread it over
	// frames: step() measures the next attempt and returns null, or the result once the choice is made (and then
	// the same result on every further call).
	function selector(seed, depth, attempts) {
		attempts = attempts || MAX_ATTEMPTS;
		var tried = [], k = 0, done = null;
		return {
			step: function () {
				if (done) return done;
				var lv = E.generateLevel(seed, depth, k);
				var m = measure(lv);
				tried.push(m);
				if (m.ok) done = { attempt: k, accepted: true, level: lv, tried: tried };
				else if (++k >= attempts) {
					var best = tried.reduce(function (a, b) { return b.score < a.score ? b : a; });
					done = { attempt: best.attempt, accepted: false, level: E.generateLevel(seed, depth, best.attempt), tried: tried };
				}
				return done;
			},
		};
	}

	// The attempt of the generated level (seed, depth): the first accepted one in 0..attempts-1, else the best score
	// (the lowest attempt on a tie). Returns { attempt, accepted, level, tried } with tried the measures in order.
	function selectAttempt(seed, depth, attempts) {
		var s = selector(seed, depth, attempts), r = null;
		while (!r) r = s.step();
		return r;
	}

	// seed and depth of the generated campaign level `number` (1-based) after `handMade` levels
	function campaignTarget(master, number, handMade) {
		return { seed: E.deriveSeed(master, number), depth: E.campaignDepth(number, handMade) };
	}

	var api = { ACCEPT: ACCEPT, MAX_ATTEMPTS: MAX_ATTEMPTS, tally: tally, measure: measure, selector: selector, selectAttempt: selectAttempt, campaignTarget: campaignTarget };
	if (node) module.exports = api;
	else root.LevelFilter = api;
})(typeof window !== "undefined" ? window : this);

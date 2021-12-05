// Background preparation of the generated levels (campaign after the hand-made ones, Endless).
// The game asks for level n + 1 when level n starts; a Web Worker (lib/levelworker.js) runs the quality filter
// (LevelFilter.selectAttempt: an auto-player plays every candidate layout) and sends the chosen level back, which
// is kept here. The filter uses the deterministic physics of lib/dmath.js, so the worker, the fallback on the page's
// thread (no Worker available, a broken one, or one silent for TIMEOUT_MS) and the tests all choose the same layout.
// No DOM: create() takes the worker factory and the selection function, so Node can test it with stand-ins.
(function (root) {
	"use strict";

	function key(seed, depth) { return seed + ":" + depth; }

	// a worker that has not answered a job after this long is given up (terminated) and the page does the work
	var TIMEOUT_MS = 10000;

	// opts: makeWorker() -> a Worker-like object (postMessage, onmessage, onerror, terminate) or null;
	// select(seed, depth) -> { attempt, accepted, level, tried }; selector(seed, depth) -> { step() } that does the
	// same one attempt at a time (LevelFilter.selector); now() -> milliseconds (timings and timeout); timeoutMs
	function create(opts) {
		var prep = {
			cache: {},      // key -> the chosen level
			pending: {},    // key -> time the worker got the job, while it prepares it
			slices: {},     // key -> the selection in progress on the page's thread (stepNow)
			timings: [],    // { key, ms, tries, where: "worker" | "main" }
			worker: undefined,
			failed: false,
		};
		var now = opts.now || function () { return Date.now(); };
		var timeout = opts.timeoutMs || TIMEOUT_MS;

		// the worker is given up: what it had to do is done on the main thread when the game needs it
		function dropWorker() {
			var w = prep.worker;
			prep.failed = true;
			prep.worker = null;
			prep.pending = {};
			if (w && w.terminate) { try { w.terminate(); } catch (e) { /* already gone */ } }
		}

		function getWorker() {
			if (prep.worker !== undefined) return prep.worker;
			prep.worker = null;
			try { prep.worker = opts.makeWorker ? opts.makeWorker() : null; } catch (e) { prep.worker = null; }
			if (!prep.worker) return null;
			prep.worker.onmessage = function (e) {
				var d = e.data;
				delete prep.pending[d.key];
				if (!prep.cache[d.key]) prep.cache[d.key] = d.level;
				prep.timings.push({ key: d.key, ms: d.ms, tries: d.tries, where: "worker" });
			};
			// a broken worker
			prep.worker.onerror = dropWorker;
			return prep.worker;
		}

		// gives up the worker when a job has waited longer than the timeout
		function checkTimeout() {
			if (!prep.worker) return;
			var t = now();
			for (var k in prep.pending) if (t - prep.pending[k] > timeout) { dropWorker(); return; }
		}

		// the level if it is ready, null otherwise
		prep.get = function (seed, depth) { return prep.cache[key(seed, depth)] || null; };

		// true when a worker is (still) preparing levels in the background
		prep.background = function () { checkTimeout(); return !!getWorker(); };

		// starts preparing (seed, depth) in the background; does nothing when it is ready or on its way, or without a worker
		prep.request = function (seed, depth) {
			var k = key(seed, depth);
			if (prep.cache[k] || prep.pending[k]) return;
			var w = getWorker();
			if (!w) return;
			prep.pending[k] = now();
			w.postMessage({ key: k, seed: seed, depth: depth });
		};

		// the level now, computed on this thread when it is not ready (the first level of a game, no worker)
		prep.now = function (seed, depth) {
			var k = key(seed, depth);
			if (prep.cache[k]) return prep.cache[k];
			var t0 = now();
			var sel = opts.select(seed, depth);
			prep.cache[k] = sel.level;
			prep.timings.push({ key: k, ms: now() - t0, tries: sel.tried.length, where: "main" });
			return sel.level;
		};

		// the level, chosen on this thread one attempt per call: null until the choice is made. The game calls it
		// once a frame while it waits, so the page never stops for the whole selection (seconds on a slow phone)
		prep.stepNow = function (seed, depth) {
			var k = key(seed, depth);
			if (prep.cache[k]) return prep.cache[k];
			if (!opts.selector) return prep.now(seed, depth);
			var s = prep.slices[k] || (prep.slices[k] = { sel: opts.selector(seed, depth), ms: 0 });
			var t0 = now();
			var r = s.sel.step();
			s.ms += now() - t0;
			if (!r) return null;
			delete prep.slices[k];
			prep.cache[k] = r.level;
			prep.timings.push({ key: k, ms: s.ms, tries: r.tried.length, where: "main" });
			return r.level;
		};

		return prep;
	}

	var api = { create: create, key: key, TIMEOUT_MS: TIMEOUT_MS };
	if (typeof module !== "undefined" && module.exports) module.exports = api;
	else {
		root.LevelPrep = api;
		// the page's shared instance: kept across games, so a replayed seed is ready at once
		var version = /[?&]v=([^&]*)/.exec((document.currentScript && document.currentScript.src) || "");
		root.levelPrep = create({
			makeWorker: typeof Worker !== "undefined" ? function () { return new Worker("lib/levelworker.js" + (version ? "?v=" + version[1] : "")); } : null,
			select: function (seed, depth) { return LevelFilter.selectAttempt(seed, depth); },
			selector: function (seed, depth) { return LevelFilter.selector(seed, depth); },
			now: function () { return performance.now(); },
		});
	}
})(typeof window !== "undefined" ? window : this);

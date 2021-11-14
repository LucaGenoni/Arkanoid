// Web Worker of lib/levelprep.js: prepares a generated level away from the page's thread.
// Message in: { key, seed, depth }. Message out: { key, seed, depth, attempt, accepted, tries, ms, level }, with
// level as Endless.generateLevel(seed, depth, attempt) returns it. A plain script (importScripts, no modules), so
// it works from any static host; the ?v= of this script's URL is passed on to the imports for the cache.
(function () {
	"use strict";

	var version = self.location && self.location.search ? self.location.search : "";
	importScripts.apply(null, ["dmath.js", "levels.js", "rules.js", "physics.js", "sim.js", "endless.js", "levelfilter.js"].map(function (f) { return f + version; }));

	self.onmessage = function (e) {
		var job = e.data;
		var t0 = performance.now();
		var sel = LevelFilter.selectAttempt(job.seed, job.depth);
		self.postMessage({
			key: job.key, seed: job.seed, depth: job.depth, attempt: sel.attempt, accepted: sel.accepted,
			tries: sel.tried.length, ms: performance.now() - t0, level: sel.level,
		});
	};
})();

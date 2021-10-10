// Level progress: which levels are unlocked and the best score of each one played on its own.
// Pure and DOM-free (tested in Node). The state is { unlocked: n, best: { "0": score, ... } }:
// the first n levels are open (level 1 always is) and best holds the records of single-level play.
// Only reaching a level in the campaign unlocks it; playing one level alone never does.

(function (root) {
	var KEY = "arkanoid.progress";

	function fresh() { return { unlocked: 1, best: {} }; }

	function whole(n) { return typeof n === "number" && isFinite(n) ? Math.floor(n) : NaN; }

	// storage text -> progress; null, damaged or nonsense values fall back to the defaults.
	// total (optional) is the number of levels: it caps unlocked and drops records of levels that do not exist.
	function parse(text, total) {
		var p = fresh(), data;
		try { data = JSON.parse(text); } catch (e) { return p; }
		if (!data || typeof data !== "object" || Array.isArray(data)) return p;
		var u = whole(data.unlocked);
		if (u >= 1) p.unlocked = total ? Math.min(u, total) : u;
		if (data.best && typeof data.best === "object" && !Array.isArray(data.best)) {
			Object.keys(data.best).forEach(function (k) {
				var i = Number(k), s = whole(data.best[k]);
				if (!/^\d+$/.test(k) || !(s > 0) || (total && i >= total)) return;
				p.best[String(i)] = s;
			});
		}
		return p;
	}

	function serialize(p) { return JSON.stringify({ unlocked: p.unlocked, best: p.best }); }

	function copy(p) { return { unlocked: p.unlocked, best: Object.assign({}, p.best) }; }

	// the level at index (0-based) is open
	function isUnlocked(p, index) { return index === 0 || (index >= 0 && index < p.unlocked); }

	// a campaign run reached the level at index: it opens (never closes again)
	function reach(p, index) {
		var q = copy(p);
		if (index + 1 > q.unlocked) q.unlocked = index + 1;
		return q;
	}

	function bestOf(p, index) { return p.best[String(index)] || 0; }

	// a single-level run ended with this score: { progress, beaten }. It never touches unlocked.
	function recordBest(p, index, score) {
		var q = copy(p), s = Math.floor(score);
		var beaten = s > bestOf(p, index);
		if (beaten) q.best[String(index)] = s;
		return { progress: q, beaten: beaten };
	}

	// storage is anything with getItem/setItem (localStorage); it may be missing or throw
	function load(storage, total) {
		try { return parse(storage.getItem(KEY), total); } catch (e) { return fresh(); }
	}
	function save(storage, p) {
		try { storage.setItem(KEY, serialize(p)); } catch (e) { /* storage not available */ }
	}

	// the browser's storage, or null when it is blocked (load and save accept null)
	function store() {
		try { return root.localStorage || null; } catch (e) { return null; }
	}

	var api = { store: store, KEY: KEY, fresh: fresh, parse: parse, serialize: serialize, isUnlocked: isUnlocked,
		reach: reach, bestOf: bestOf, recordBest: recordBest, load: load, save: save };
	if (typeof module !== "undefined" && module.exports) module.exports = api;
	else root.Progress = api;
})(typeof window !== "undefined" ? window : this);

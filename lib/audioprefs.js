// Audio settings as pure functions: three volumes (0..100) and a mute flag, saved as JSON in
// localStorage["arkanoid.audio"]. No Web Audio and no DOM, so Node tests it.
(function (root) {
	"use strict";

	var KEY = "arkanoid.audio";
	var DEFAULTS = { master: 80, effects: 80, music: 60, muted: false };
	var VOLUMES = ["master", "effects", "music"];

	function fresh() { return { master: DEFAULTS.master, effects: DEFAULTS.effects, music: DEFAULTS.music, muted: DEFAULTS.muted }; }

	// a volume from whatever was saved: a number or numeric text, rounded and kept in 0..100; anything else -> fallback
	function volume(v, fallback) {
		if (typeof v === "string" && v.trim() !== "") v = Number(v);
		if (typeof v !== "number" || !isFinite(v)) return fallback;
		return Math.max(0, Math.min(100, Math.round(v)));
	}

	// storage text -> settings; null, damaged or nonsense values fall back to the defaults, field by field
	function parse(text) {
		var p = fresh(), data;
		try { data = JSON.parse(text); } catch (e) { return p; }
		if (!data || typeof data !== "object" || Array.isArray(data)) return p;
		VOLUMES.forEach(function (k) { p[k] = volume(data[k], p[k]); });
		p.muted = data.muted === true;
		return p;
	}

	function serialize(p) {
		var q = parse(JSON.stringify(p));
		return JSON.stringify({ master: q.master, effects: q.effects, music: q.music, muted: q.muted });
	}

	// slider position (0..100) -> amplitude; squared, so the slider feels even to the ear
	function gainOf(v) {
		var x = Math.max(0, Math.min(100, Number(v) || 0)) / 100;
		return x * x;
	}

	// the three bus gains the engine should have: the master is 0 while muted (the volumes are kept)
	function levels(p) {
		return { master: p.muted ? 0 : gainOf(p.master), effects: gainOf(p.effects), music: gainOf(p.music) };
	}

	// the storage is whatever has getItem and setItem (it may throw or be missing: then the settings only last for the session)
	function load(store) {
		try { return parse(store.getItem(KEY)); } catch (e) { return fresh(); }
	}
	function save(store, p) {
		try { store.setItem(KEY, serialize(p)); return true; } catch (e) { return false; }
	}

	var api = { KEY: KEY, DEFAULTS: DEFAULTS, VOLUMES: VOLUMES, parse: parse, serialize: serialize, gainOf: gainOf, levels: levels, load: load, save: save };
	if (typeof module !== "undefined" && module.exports) module.exports = api;
	else root.AudioPrefs = api;
})(typeof window !== "undefined" ? window : this);

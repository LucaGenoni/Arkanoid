// The game keys: the actions and their fixed keys. The mapping is action -> KeyboardEvent.code.
// Plain data and functions, so it runs in the browser and under Node for the tests.
// The camera, light and tool keys are in lib/controls.js and work only in the lab.
(function (root) {
	"use strict";

	// id, label, key
	var ACTIONS = [
		{ id: "left", label: "Move left", def: "ArrowLeft" },
		{ id: "right", label: "Move right", def: "ArrowRight" },
		{ id: "up", label: "Aim up", def: "ArrowUp" },
		{ id: "down", label: "Aim down", def: "ArrowDown" },
		{ id: "launch", label: "Launch / release", def: "Space" },
		{ id: "menu", label: "Menu", def: "Escape" },
	];

	function defaults() {
		var m = {};
		ACTIONS.forEach(function (a) { m[a.id] = a.def; });
		return m;
	}

	// action bound to a code, or null
	function actionOf(map, code) {
		for (var i = 0; i < ACTIONS.length; i++) if (map[ACTIONS[i].id] === code) return ACTIONS[i].id;
		return null;
	}

	// readable name of a code: "ArrowLeft" -> "←", "KeyA" -> "A"
	function name(code) {
		var fixed = { ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", Space: "Space", Escape: "Esc" };
		if (fixed[code]) return fixed[code];
		if (code.indexOf("Key") === 0) return code.slice(3);
		if (code.indexOf("Digit") === 0) return code.slice(5);
		return code;
	}

	var api = { ACTIONS: ACTIONS, defaults: defaults, actionOf: actionOf, name: name };
	api.current = defaults();
	api.actionNow = function (code) { return actionOf(api.current, code); };
	api.nameOf = function (id) { return name(api.current[id]); };

	if (typeof module !== "undefined" && module.exports) module.exports = api;
	else root.Keys = api;
})(typeof window !== "undefined" ? window : globalThis);

// Rebindable game keys: the actions, the saved mapping and the rules for changing it.
// The mapping is action -> KeyboardEvent.code. Everything here is plain data and functions (no DOM
// besides localStorage, guarded), so it runs in the browser and under Node for the tests.
// The camera, light and tool keys are in lib/controls.js and are never rebindable: those codes
// are "reserved" and a game action can not take them.
(function (root) {
	"use strict";

	var STORAGE_KEY = "arkanoid.keys";

	// id, label shown to the player, default code
	var ACTIONS = [
		{ id: "left", label: "Move left", def: "ArrowLeft" },
		{ id: "right", label: "Move right", def: "ArrowRight" },
		{ id: "up", label: "Aim up", def: "ArrowUp" },
		{ id: "down", label: "Aim down", def: "ArrowDown" },
		{ id: "launch", label: "Launch / release", def: "Space" },
		{ id: "menu", label: "Menu", def: "Escape" },
	];

	// keys no action can use, besides the reserved ones
	var FORBIDDEN = /^(Shift|Control|Alt|Meta|OS)(Left|Right)$|^(CapsLock|ContextMenu|Tab|Enter|NumpadEnter|F\d+)$/;

	function defaults() {
		var m = {};
		ACTIONS.forEach(function (a) { m[a.id] = a.def; });
		return m;
	}

	function isAction(id) {
		return ACTIONS.some(function (a) { return a.id === id; });
	}

	function labelOf(id) {
		for (var i = 0; i < ACTIONS.length; i++) if (ACTIONS[i].id === id) return ACTIONS[i].label;
		return id;
	}

	// text saved in storage -> a complete, valid mapping (defaults for whatever is missing or damaged)
	// reserved: codes that belong to the camera, light and tool keys (they are never valid here)
	function parse(text, reserved) {
		var m = defaults();
		var data = null;
		try { data = JSON.parse(text); } catch (e) { return m; }
		if (!data || typeof data !== "object") return m;
		var used = {};
		var loaded = {};
		ACTIONS.forEach(function (a) {
			var c = data[a.id];
			if (typeof c === "string" && c && !FORBIDDEN.test(c) && !(reserved && reserved.indexOf(c) >= 0) && !used[c]) { loaded[a.id] = c; used[c] = true; }
		});
		// an action without a valid saved key gets its default, unless another action took it
		ACTIONS.forEach(function (a) {
			if (loaded[a.id]) return;
			if (!used[a.def]) { loaded[a.id] = a.def; used[a.def] = true; }
		});
		// whatever is still free (the default was taken): any default of the others is not needed,
		// start from scratch instead of leaving an action without a key
		var complete = ACTIONS.every(function (a) { return loaded[a.id]; });
		return complete ? loaded : defaults();
	}

	// action bound to a code, or null
	function actionOf(map, code) {
		for (var i = 0; i < ACTIONS.length; i++) if (map[ACTIONS[i].id] === code) return ACTIONS[i].id;
		return null;
	}

	// Gives `code` to `action`. reserved: codes the game keeps for itself (camera, lights...).
	// Returns { ok, map, swapped, reason }: map is the new mapping (a copy), swapped the action
	// that had the key and now has the old key of `action`; reason says why it was refused.
	function rebind(map, action, code, reserved) {
		if (!isAction(action)) return { ok: false, map: map, reason: "Unknown action." };
		if (!code || FORBIDDEN.test(code)) return { ok: false, map: map, reason: "That key can not be used." };
		if (reserved && reserved.indexOf(code) >= 0) {
			return { ok: false, map: map, reason: name(code) + " is a camera, light or tool key: pick another." };
		}
		var next = {};
		Object.keys(map).forEach(function (k) { next[k] = map[k]; });
		var other = actionOf(map, code);
		if (other === action) return { ok: true, map: next, swapped: null };
		if (other) next[other] = map[action];
		next[action] = code;
		return { ok: true, map: next, swapped: other };
	}

	// readable name of a code: "ArrowLeft" -> "←", "KeyA" -> "A"
	function name(code) {
		var fixed = {
			ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓",
			Space: "Space", Escape: "Esc", Comma: ",", Period: ".", Slash: "/", Semicolon: ";",
			Quote: "'", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Backquote: "`",
			Minus: "-", Equal: "=", Backspace: "Backspace", IntlBackslash: "<",
		};
		if (fixed[code]) return fixed[code];
		if (code.indexOf("Key") === 0) return code.slice(3);
		if (code.indexOf("Digit") === 0) return code.slice(5);
		if (code.indexOf("Numpad") === 0) return "Num " + code.slice(6);
		return code;
	}

	var api = {
		STORAGE_KEY: STORAGE_KEY, ACTIONS: ACTIONS, defaults: defaults, parse: parse, actionOf: actionOf,
		rebind: rebind, name: name, labelOf: labelOf, isAction: isAction,
	};

	// the mapping in use, loaded once and kept in sync by set()
	api.current = defaults();
	try { api.current = parse(root.localStorage ? root.localStorage.getItem(STORAGE_KEY) : null); } catch (e) { /* no storage */ }
	// the reserved codes are known only once lib/controls.js has loaded: read the saved mapping again with them
	api.reload = function (reserved) {
		try { api.current = parse(root.localStorage ? root.localStorage.getItem(STORAGE_KEY) : null, reserved); } catch (e) { api.current = defaults(); }
	};
	api.set = function (map) {
		api.current = map;
		try { root.localStorage.setItem(STORAGE_KEY, JSON.stringify(map)); } catch (e) { /* storage not available */ }
	};
	api.reset = function () {
		api.current = defaults();
		try { root.localStorage.removeItem(STORAGE_KEY); } catch (e) { /* storage not available */ }
	};
	api.actionNow = function (code) { return actionOf(api.current, code); };
	api.nameOf = function (id) { return name(api.current[id]); };

	if (typeof module !== "undefined" && module.exports) module.exports = api;
	else root.Keys = api;
})(typeof window !== "undefined" ? window : globalThis);

// Power-ups as data: the catalog, the active modifiers and the weighted drop pick.
// No WebGL, no DOM and no globals of the game, so it runs in the browser and under Node for the tests.
//
// A catalog row is: id, name (shown to the player), good (true: upgrade, false: downgrade),
// symbol (how the icon is drawn, see makePowerUpIcon in lib/ourUtils.js), duration in seconds
// (0: instant), weight (how likely it is to drop) and effects. The colour is never in the row:
// it comes only from `good` (COLORS).
// An effect is either a modifier of a parameter, { param, op: "mul" | "add", value }, or an
// action the game runs when the power-up is collected, { action } (ACTIONS).
// `opposite` names the power-up this one undoes: it must be of the other kind and use the
// opposite symbol (arrows outward / inward, down / up).
(function (root) {
	"use strict";

	// green for upgrades, the orange of the hazard stripes for downgrades (RGBA for WebGL, CSS for the interface);
	// the cubes themselves (makePowerUpIcon in lib/ourUtils.js) also differ in brightness and pattern
	var COLORS = { good: [0.15, 0.85, 0.25, 1], bad: [1, 0.416, 0.102, 1] };
	var COLORS_CSS = { good: "#26d940", bad: "#ff6a1a" };

	// parameters the modifiers can act on. A value is the base times the product of the "mul"
	// modifiers plus the sum of the "add" ones, then kept between minMul and maxMul times the base.
	var PARAMS = {
		barWidth: { minMul: 0.4, maxMul: 2.5 },
		ballSpeed: { minMul: 0.5, maxMul: 1.8 },
		// the bar catches the ball while this is above 0 (no limits)
		catch: {},
	};

	// what the game does for the effects that are not a parameter
	var ACTIONS = ["multiball", "life"];

	// symbols and the opposite of each one that has an opposite
	var SYMBOLS = ["out", "in", "down", "up", "split", "catch", "heart"];
	var OPPOSITE = { out: "in", "in": "out", down: "up", up: "down" };

	var CATALOG = [
		{ id: "wide", name: "Wide bar", good: true, symbol: "out", duration: 12, weight: 10, opposite: "short",
			effects: [{ param: "barWidth", op: "mul", value: 2 }] },
		{ id: "short", name: "Short bar", good: false, symbol: "in", duration: 12, weight: 9, opposite: "wide",
			effects: [{ param: "barWidth", op: "mul", value: 0.75 }] },
		{ id: "slow", name: "Slow ball", good: true, symbol: "down", duration: 12, weight: 8, opposite: "fast",
			effects: [{ param: "ballSpeed", op: "mul", value: 0.8 }] },
		{ id: "fast", name: "Fast ball", good: false, symbol: "up", duration: 12, weight: 9, opposite: "slow",
			effects: [{ param: "ballSpeed", op: "mul", value: 1.2 }] },
		{ id: "multiball", name: "Multiball", good: true, symbol: "split", duration: 0, weight: 5,
			effects: [{ action: "multiball" }] },
		{ id: "catch", name: "Catch", good: true, symbol: "catch", duration: 15, weight: 5,
			effects: [{ param: "catch", op: "add", value: 1 }] },
		{ id: "life", name: "Extra life", good: true, symbol: "heart", duration: 0, weight: 2,
			effects: [{ action: "life" }] },
	];

	function byId(id) {
		for (var i = 0; i < CATALOG.length; i++) if (CATALOG[i].id === id) return CATALOG[i];
		return null;
	}

	function colorOf(entry) { return entry.good ? COLORS.good : COLORS.bad; }
	function cssColorOf(entry) { return entry.good ? COLORS_CSS.good : COLORS_CSS.bad; }

	// weighted random pick of a power-up id; rand returns [0, 1)
	function pick(rand) {
		rand = rand || Math.random;
		var total = 0, i;
		for (i = 0; i < CATALOG.length; i++) total += CATALOG[i].weight;
		var u = rand() * total;
		for (i = 0; i < CATALOG.length; i++) {
			u -= CATALOG[i].weight;
			if (u < 0) return CATALOG[i].id;
		}
		return CATALOG[CATALOG.length - 1].id;
	}

	// The running timed effects. add(id) starts one (instant power-ups have nothing to keep),
	// tick(dt) moves the clock and drops what ran out, value(param, base) is the parameter now.
	// Effects stack: two "mul 2" give a factor of 4 (inside the limits of the parameter).
	function createModifiers() {
		var list = [];
		var uid = 0;
		return {
			list: list,
			// returns the number of this activation, or 0 when the power-up has no timed modifier
			add: function (id) {
				var entry = byId(id);
				if (!entry) throw new Error("unknown power-up " + id);
				if (!(entry.duration > 0)) return 0;
				var n = 0;
				entry.effects.forEach(function (e) {
					if (!e.param) return;
					if (!n) n = ++uid;
					list.push({ uid: n, id: id, param: e.param, op: e.op, value: e.value, remaining: entry.duration, duration: entry.duration });
				});
				return n;
			},
			// seconds of play; returns true when something expired
			tick: function (dt) {
				var expired = false;
				for (var i = list.length - 1; i >= 0; i--) {
					list[i].remaining -= dt;
					if (list[i].remaining <= 0) { list.splice(i, 1); expired = true; }
				}
				return expired;
			},
			value: function (param, base) {
				var mul = 1, add = 0;
				for (var i = 0; i < list.length; i++) {
					if (list[i].param !== param) continue;
					if (list[i].op === "mul") mul *= list[i].value;
					else add += list[i].value;
				}
				var v = base * mul + add;
				var p = PARAMS[param] || {};
				if (p.minMul !== undefined) v = Math.max(v, base * p.minMul);
				if (p.maxMul !== undefined) v = Math.min(v, base * p.maxMul);
				return v;
			},
			// one row per activation, for the interface
			active: function () {
				var seen = {}, out = [];
				list.forEach(function (m) {
					if (seen[m.uid]) return;
					seen[m.uid] = true;
					var e = byId(m.id);
					out.push({ id: m.id, name: e.name, good: e.good, symbol: e.symbol, remaining: m.remaining, duration: m.duration });
				});
				return out;
			},
			clear: function () { list.length = 0; },
		};
	}

	var api = {
		CATALOG: CATALOG, COLORS: COLORS, COLORS_CSS: COLORS_CSS, PARAMS: PARAMS, ACTIONS: ACTIONS,
		SYMBOLS: SYMBOLS, OPPOSITE: OPPOSITE,
		byId: byId, colorOf: colorOf, cssColorOf: cssColorOf, pick: pick, createModifiers: createModifiers,
	};
	if (typeof module !== "undefined" && module.exports) module.exports = api;
	else root.Powerups = api;
})(typeof window !== "undefined" ? window : this);

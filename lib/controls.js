// Keyboard controls for camera, lights and tools.
// Arrows, Space and touch belong to the game (gameModel.keyDown); every letter and
// number listed here is always active. Lowercase increases, Shift (uppercase) decreases.
// CONTROLS is the single source of truth: the key handler and the legend both read it.

// direction the key light comes from, as azimuth and elevation (degrees),
// plus the strength of the lights; colours stay those of the theme
var lightCtl = {
	az: 0,
	el: 0,
	key: 1,
	ambient: 1,
	lampOn: true,
	lamp: 1,
	fill: 1,
	ballOn: true,
	ball: 1,
	// strength of the sun (1 high, lower when low) and how warm it is, set by followSun while the cycle runs
	sunK: 1,
	warm: 0,
	// takes azimuth and elevation from the current light direction
	init: function () {
		var d = setup.globalsLight.l_dir;
		var len = Math.hypot(d[0], d[1], d[2]) || 1;
		// the shader lights along -l_dir: the light comes from -l_dir
		var tx = -d[0] / len, ty = -d[1] / len, tz = -d[2] / len;
		this.el = Math.asin(Math.max(-1, Math.min(1, tz))) * 180 / Math.PI;
		this.az = Math.atan2(ty, tx) * 180 / Math.PI;
	},
	// the light is moved by hand: the cycle stops and the light stays where it is, at full strength
	manual: function () {
		setup.sunAuto = false;
		this.sunK = 1;
		this.warm = 0;
	},
	// unit vector pointing towards the light
	toLight: function () {
		var az = utils.degToRad(this.az), el = utils.degToRad(this.el);
		return [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
	},
	// day/night cycle as a midnight sun (setup.angleLight, degrees): the sun never sets, it goes once
	// round the field per day (azimuth, continuous) while its height swings between LOW_EL at
	// "midnight" and HIGH_EL at "noon"; a low sun is weaker and warmer. Nothing jumps.
	// The sun stays high so the light plays on the tops of the blocks: its lowest point (about the
	// camera elevation) is behind the blocks, opposite the camera, where the specular highlights of the
	// top faces point at the player. dayLevel (0 midnight, 1 noon) also drives the sky.
	LOW_EL: 45,
	HIGH_EL: 75,
	followSun: function (angleDeg) {
		var d = this.dayLevel(angleDeg);
		// angle 90 (midnight, lowest) -> azimuth 90: the far side of the field, +y
		this.az = wrapDeg(angleDeg);
		this.el = this.LOW_EL + (this.HIGH_EL - this.LOW_EL) * d;
		this.sunK = 0.45 + 0.55 * d;
		this.warm = 1 - d;
	},
	// 0 at "midnight" (lowest sun), 1 at "noon": a smooth function of the angle, no edges
	dayLevel: function (angleDeg) {
		return (1 - Math.sin(utils.degToRad(angleDeg))) / 2;
	},
	// writes direction and strengths into the uniforms (theme colours scaled)
	apply: function () {
		var L = setup.globalsLight, t = currentTheme().light;
		var T = this.toLight();
		L.l_dir = [-T[0], -T[1], -T[2]];
		// each level turns the sun a little (Fx.levelBackdrop)
		if (typeof setup !== "undefined" && setup.backdrop && setup.backdrop.sunAz) {
			var a = utils.degToRad(this.az + setup.backdrop.sunAz), el = utils.degToRad(this.el);
			L.l_dir = [-Math.cos(el) * Math.cos(a), -Math.cos(el) * Math.sin(a), -Math.sin(el)];
		}
		var scale = function (hex, k) { var c = hexRgb(hex, 1); return [c[0] * k, c[1] * k, c[2] * k, 1]; };
		// sunlight in the theme colour, turning warm (orange) when the sun is low
		var sun = scale(t.key, this.key * this.sunK), w = 0.6 * this.warm;
		L.l_color = [sun[0], sun[1] * (1 - 0.35 * w), sun[2] * (1 - 0.7 * w), 1];
		L.l_ambient = scale(t.ambient, this.ambient);
		L.a_color = scale(t.lamp, this.lampOn ? this.lamp : 0);
		var f = hexRgb(t.fill);
		L.f_color = [f[0] * this.fill, f[1] * this.fill, f[2] * this.fill];
	},
};

var PROJECTIONS = ["Perspective 2", "Perspective 1", "Parallel"];

function clampTo(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
function wrapDeg(v) { return ((v + 180) % 360 + 360) % 360 - 180; }

// group, key code, label shown in the legend, action: (sign) => void, value: () => text
var CONTROLS = [
	{ group: "Camera", code: "KeyX", label: "Camera X", act: function (s) { space._pos_cam[0] += 0.1 * s; }, value: function () { return space._pos_cam[0].toFixed(2); } },
	{ group: "Camera", code: "KeyY", label: "Camera Y", act: function (s) { space._pos_cam[1] += 0.1 * s; }, value: function () { return space._pos_cam[1].toFixed(2); } },
	{ group: "Camera", code: "KeyZ", label: "Camera Z", act: function (s) { space._pos_cam[2] += 0.1 * s; }, value: function () { return space._pos_cam[2].toFixed(2); } },
	{ group: "Camera", code: "KeyE", label: "Elevation (deg)", act: function (s) { space._elev += s; }, value: function () { return space._elev.toFixed(0); } },
	{ group: "Camera", code: "KeyA", label: "Angle (deg)", act: function (s) { space._ang += s; }, value: function () { return space._ang.toFixed(0); } },
	{ group: "Camera", code: "KeyF", label: "Field of view (deg)", act: function (s) { space._fovy = clampTo(space._fovy + s, 5, 170); }, value: function () { return space._fovy.toFixed(0); } },
	{ group: "Camera", code: "KeyN", label: "Near plane", act: function (s) { space._n = clampTo(space._n + 0.1 * s, 0.1, space._f - 0.1); }, value: function () { return space._n.toFixed(1); } },
	{ group: "Camera", code: "KeyM", label: "Far plane", act: function (s) { space._f = Math.max(space._n + 0.1, space._f + s); }, value: function () { return space._f.toFixed(0); } },
	{ group: "Camera", code: "KeyP", label: "Projection type", once: true, act: function () {
		space._type = PROJECTIONS[(PROJECTIONS.indexOf(space._type) + 1) % PROJECTIONS.length];
		space._init = true;
	}, value: function () { return space._type; } },
	{ group: "Camera", code: "KeyC", label: "Reset camera", once: true, act: function () {
		space._type = "Perspective 2";
		space._init = true;
	}, value: function () { return ""; } },

	{ group: "Lights", code: "KeyJ", label: "Light azimuth (deg)", act: function (s) { lightCtl.manual(); lightCtl.az = wrapDeg(lightCtl.az + 15 * s); }, value: function () { return lightCtl.az.toFixed(0); } },
	{ group: "Lights", code: "KeyK", label: "Light elevation (deg)", act: function (s) { lightCtl.manual(); lightCtl.el = clampTo(lightCtl.el + 5 * s, -89, 89); }, value: function () { return lightCtl.el.toFixed(0); } },
	{ group: "Lights", code: "KeyI", label: "Light intensity", act: function (s) { lightCtl.key = clampTo(lightCtl.key + 0.1 * s, 0, 3); }, value: function () { return lightCtl.key.toFixed(1); } },
	{ group: "Lights", code: "KeyB", label: "Ambient light", act: function (s) { lightCtl.ambient = clampTo(lightCtl.ambient + 0.25 * s, 0, 4); }, value: function () { return lightCtl.ambient.toFixed(2); } },
	{ group: "Lights", code: "KeyO", label: "Arena lamp on/off", once: true, act: function () { lightCtl.lampOn = !lightCtl.lampOn; }, value: function () { return lightCtl.lampOn ? "on" : "off"; } },
	{ group: "Lights", code: "KeyU", label: "Lamp height", act: function (s) { var p = setup.globalsLight.a_pos; p[2] = clampTo(p[2] + 0.05 * s, 0.05, 3); }, value: function () { return setup.globalsLight.a_pos[2].toFixed(2); } },
	{ group: "Lights", code: "KeyG", label: "Lamp Y", act: function (s) { var p = setup.globalsLight.a_pos; p[1] = clampTo(p[1] + 0.05 * s, -1.5, 1.5); }, value: function () { return setup.globalsLight.a_pos[1].toFixed(2); } },
	{ group: "Lights", code: "KeyW", label: "Cold top light", act: function (s) { lightCtl.fill = clampTo(lightCtl.fill + 0.25 * s, 0, 3); }, value: function () { return lightCtl.fill.toFixed(2); } },
	{ group: "Lights", code: "KeyV", label: "Ball light on/off", once: true, act: function () { lightCtl.ballOn = !lightCtl.ballOn; }, value: function () { return lightCtl.ballOn ? "on" : "off"; } },
	{ group: "Lights", code: "KeyD", label: "Ball light strength", act: function (s) { lightCtl.ball = clampTo(lightCtl.ball + 0.25 * s, 0, 3); }, value: function () { return lightCtl.ball.toFixed(2); } },
	{ group: "Lights", code: "KeyT", label: "Day/night cycle (sun and sky)", once: true, act: function () { setup.sunAuto = !setup.sunAuto; if (setup.sunAuto) lightCtl.followSun(setup.angleLight); }, value: function () { return setup.sunAuto ? "on" : "off"; } },

	{ group: "Tools", code: "KeyS", label: "Bloom on/off", once: true, act: function () { setup.bloom.on = !setup.bloom.on; }, value: function () { return setup.bloom.on ? "on" : "off"; } },
	{ group: "Tools", code: "Digit0", label: "Bloom strength", act: function (s) { setup.bloom.strength = clampTo(setup.bloom.strength + 0.25 * s, 0, 3); }, value: function () { return setup.bloom.strength.toFixed(2); } },
	{ group: "Tools", code: "Digit6", label: "Shadows on/off", once: true, act: function () { setup.shadow.on = !setup.shadow.on; }, value: function () { return setup.shadow.on ? "on" : "off"; } },
	{ group: "Tools", code: "Digit7", label: "Shadow strength", act: function (s) { setup.shadow.strength = Math.round(Shadow.clampStrength(setup.shadow.strength + 0.1 * s) * 100) / 100; }, value: function () { return setup.shadow.strength.toFixed(2); } },
	{ group: "Tools", code: "Digit8", label: "Sound on/off", once: true, act: function () { if (typeof audioUi !== "undefined") audioUi.toggleMute(); }, value: function () { return typeof audioUi !== "undefined" && audioUi.isMuted() ? "off" : "on"; } },
	{ group: "Tools", code: "KeyR", label: "Arena reactions (tilt, shake)", once: true, act: function () { arenaReactions = !arenaReactions; }, value: function () { return arenaReactions ? "on" : "off"; } },
	{ group: "Tools", code: "KeyQ", label: "Lab: next scene-graph node", act: function (s) { lab.selectNext(s); }, value: function () { return lab.selectedName(); } },
	{ group: "Tools", code: "KeyL", label: "Lab mode (matrices and gizmos)", once: true, act: function () { lab.toggle(); }, value: function () { return lab.on ? "on" : "off"; } },
	{ group: "Tools", code: "KeyH", label: "Keys legend", once: true, act: function () { toggleLegend(); }, value: function () { return ""; } },
	{ group: "Tools", code: "Digit1", label: "Theme 1-5", once: true, act: function () { selectTheme(0); }, value: function () { return currentTheme().label; } },
];

// digits 2-5 choose the other themes (one legend row covers them all)
["Digit2", "Digit3", "Digit4", "Digit5"].forEach(function (code, i) {
	CONTROLS.push({ group: "Tools", code: code, hidden: true, once: true, act: function () { selectTheme(i + 1); } });
});

function selectTheme(i) {
	var names = Object.keys(THEMES);
	if (names[i]) setTheme(names[i]);
}

var controls = {
	// returns true when the key belonged to the controls
	handle: function (e) {
		if (e.ctrlKey || e.metaKey || e.altKey) return false;
		if (e.key === "?") { if (typeof help !== "undefined") help.toggle(); return true; }
		var c = CONTROLS.find(function (k) { return k.code === e.code; });
		if (!c) return false;
		if (c.once && e.repeat) return true;
		controls.run(c, e.shiftKey ? -1 : 1);
		return true;
	},
	// runs one control (from a key or from the on-screen panel) and refreshes every view
	run: function (c, sign) {
		lab.markChange();
		c.act(sign);
		lightCtl.apply();
		refreshLegend();
		if (typeof ctlPanel !== "undefined") ctlPanel.refresh();
		controls.redrawIfIdle();
	},
	// while the game loop is stopped (pause), draw one frame so the change shows
	redrawIfIdle: function () {
		if (typeof game === "undefined" || !game) return;
		if (game.state !== "Playing" && game.state !== "Starting") game.drawGame(space.getVP());
	},
};

// codes the game actions can never take: every control above, plus the help key
function reservedCodes() {
	var codes = CONTROLS.map(function (c) { return c.code; });
	codes.push("Slash");
	return codes;
}
// a mapping saved before a control took one of those codes is read again with them excluded
Keys.reload(reservedCodes());

function escapeHtml(text) {
	return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function keyName(code) {
	if (code.indexOf("Key") === 0) return code.slice(3);
	if (code.indexOf("Digit") === 0) return code.slice(5);
	return code;
}

// legend built from CONTROLS
function buildLegend() {
	var box = document.getElementById("legend");
	if (!box) return;
	var n = Keys.nameOf;
	var html = '<div class="legend-title">Keys</div>'
		+ '<div class="legend-row"><span class="legend-key">' + escapeHtml(n("left") + " " + n("right")) + '</span><span>Move the bar</span><span></span></div>'
		+ '<div class="legend-row"><span class="legend-key">' + escapeHtml(n("up") + " " + n("down")) + '</span><span>Aim the ball</span><span></span></div>'
		+ '<div class="legend-row"><span class="legend-key">' + escapeHtml(n("launch")) + '</span><span>Launch or release</span><span></span></div>'
		+ '<div class="legend-row"><span class="legend-key">' + escapeHtml(n("menu")) + '</span><span>Menu</span><span></span></div>'
		+ '<div class="legend-note">Lowercase increases, Shift decreases.</div>';
	var group = null;
	CONTROLS.forEach(function (c) {
		if (c.hidden) return;
		if (c.group !== group) {
			group = c.group;
			html += '<div class="legend-group">' + group + '</div>';
		}
		html += '<div class="legend-row"><span class="legend-key">' + keyName(c.code) + '</span><span>' + c.label
			+ '</span><span class="legend-value" data-code="' + c.code + '"></span></div>';
	});
	box.innerHTML = html;
	refreshLegend();
}

function refreshLegend() {
	document.querySelectorAll("#legend .legend-value").forEach(function (el) {
		var c = CONTROLS.find(function (k) { return k.code === el.getAttribute("data-code"); });
		el.textContent = c && c.value ? c.value() : "";
	});
}

function toggleLegend() {
	var box = document.getElementById("legend");
	if (!box) return;
	box.classList.toggle("open");
	refreshLegend();
}

// Colour themes: every colour of the scene and of the interface lives here.
// Power-ups are not themed: light green cubes for upgrades, dark cubes with orange hazard stripes for downgrades.
// light.fill is the cold light from above (its colour at strength 1). sky.fieldLift (optional, default 0.17): how much
// the sun lights the floor of the field.
// Brightness order every theme keeps: ball > bar > power-ups > blocks > walls > background.
// Blocks never use pure green or the hazard orange #ff6a1a (reserved for the power-ups).

var THEMES = {
	neon: {
		label: "Neon",
		sky: {
			topNight: "#030312", topDay: "#1a1f5c",
			bottomNight: "#140829", bottomDay: "#6b3380", dusk: "#d95940",
			floorNight: "#04030a", floorDay: "#0d091a",
			gridNight: "#26bfff", gridDay: "#f24dcc",
		},
		walls: { top: "#141b3d", bottom: "#070a1c", seam: "#1e2754", tube: "#96ebff", halo: "#28c8ff", floorLine: "#ff46be", marker: "#28c8ff" },
		blocks: { rows: ["#ff4dbf", "#a661ff", "#4d85ff", "#33d9ff", "#ffbf38"], silver: "#bfccEb", gold: "#ffcc40", special: "#ff40b3" },
		bar: { body: "#333a5c", stripe: "#73f7ff", ends: "#ff4dbf" },
		ball: { core: "#ffffff", halo: "#80ccff", trail: "#73ccff", aim: "#8cffe6" },
		light: { ambient: "#292938", key: "#d9d9e6", lamp: "#8c99bf", fill: "#2d3a78" },
		ui: { bg: "#05030f", accent: "#5ee7ff", accent2: "#ff4fc3", ink: "#e8ecff", panel: "#0a081c", font: "\"Segoe UI\", \"Trebuchet MS\", system-ui, sans-serif" },
	},
	tramonto: {
		label: "Sunset",
		sky: {
			topNight: "#0d0418", topDay: "#3a1446",
			bottomNight: "#2a0b22", bottomDay: "#c2553a", dusk: "#ff9f45",
			floorNight: "#0a0410", floorDay: "#1c0a18",
			gridNight: "#ff5e8a", gridDay: "#ffa040",
			// less sun on the field than the other themes (0.17): the warm sun made it as bright as the blocks
			fieldLift: 0.06,
		},
		walls: { top: "#2a1030", bottom: "#12061a", seam: "#3d1a44", tube: "#ffc48a", halo: "#ff7a3d", floorLine: "#c04dff", marker: "#ff7a3d" },
		blocks: { rows: ["#ff8a3d", "#ffc857", "#e8609c", "#a64dff", "#ffa38a"], silver: "#e6d2c3", gold: "#ffd166", special: "#d14dbb" },
		bar: { body: "#3a2033", stripe: "#ffd68a", ends: "#c04dff" },
		ball: { core: "#fff8ee", halo: "#ffb070", trail: "#ff9a5c", aim: "#ffd28c" },
		light: { ambient: "#2e2026", key: "#ffe2c8", lamp: "#b38a99", fill: "#3a3a78" },
		ui: { bg: "#0d0418", accent: "#ffa94d", accent2: "#c86bff", ink: "#fff0e6", panel: "#1a0a1e", font: "\"Segoe UI\", \"Trebuchet MS\", system-ui, sans-serif" },
	},
	oceano: {
		label: "Ocean",
		sky: {
			topNight: "#010814", topDay: "#0a3a5c",
			bottomNight: "#031a26", bottomDay: "#0b4a57", dusk: "#4dd9c8",
			floorNight: "#010a10", floorDay: "#031822",
			gridNight: "#2ee6d6", gridDay: "#3a7fc4",
		},
		walls: { top: "#0b2a3a", bottom: "#041420", seam: "#12405a", tube: "#9ff8ff", halo: "#1fd1e6", floorLine: "#3d7bff", marker: "#1fd1e6" },
		blocks: { rows: ["#2ee6d6", "#3db8ff", "#4d7bff", "#8c7bff", "#b3f5ff"], silver: "#c8dde6", gold: "#ffd166", special: "#7b5cff" },
		bar: { body: "#183c52", stripe: "#9ff7ff", ends: "#3d7bff" },
		ball: { core: "#ffffff", halo: "#7ff0ff", trail: "#5cdcff", aim: "#a6fff5" },
		light: { ambient: "#1a2a33", key: "#d6f0ff", lamp: "#7aa6b8", fill: "#23608a" },
		ui: { bg: "#010814", accent: "#3ee8e0", accent2: "#4d8bff", ink: "#e6fbff", panel: "#04141e", font: "\"Segoe UI\", \"Trebuchet MS\", system-ui, sans-serif" },
	},
	fosforo: {
		label: "Phosphor",
		sky: {
			topNight: "#000a03", topDay: "#02210c",
			bottomNight: "#031a08", bottomDay: "#0a4a1c", dusk: "#3a7a1a",
			floorNight: "#000802", floorDay: "#021a08",
			gridNight: "#1fcc5a", gridDay: "#4de680",
		},
		walls: { top: "#04220e", bottom: "#010d05", seam: "#0a3a18", tube: "#9dffb8", halo: "#2bff6a", floorLine: "#ffb000", marker: "#2bff6a" },
		// lime, amber and mint: no pure green, so the green power-ups stay apart
		blocks: { rows: ["#c8ff4d", "#ffd23d", "#8af7c8", "#ffa64d", "#d9ffe0"], silver: "#b8c8b8", gold: "#ffcf33", special: "#ff9a3d" },
		bar: { body: "#0c3318", stripe: "#b8ffcc", ends: "#ffb000" },
		ball: { core: "#ffffff", halo: "#9dffb8", trail: "#5cff8a", aim: "#ccffd9" },
		light: { ambient: "#1a2b1e", key: "#e0ffe6", lamp: "#7fb38c", fill: "#2a6a58" },
		ui: { bg: "#000a03", accent: "#33ff77", accent2: "#ffb000", ink: "#d9ffe0", panel: "#021208", font: "Consolas, \"Courier New\", monospace" },
	},
	arcade: {
		label: "Arcade",
		sky: {
			topNight: "#05050a", topDay: "#141432",
			bottomNight: "#0f0a1e", bottomDay: "#2a2a6e", dusk: "#ff6a00",
			floorNight: "#060608", floorDay: "#101018",
			gridNight: "#ffe600", gridDay: "#00b3ff",
		},
		walls: { top: "#1c1c2e", bottom: "#0a0a14", seam: "#2e2e4a", tube: "#fff7b3", halo: "#ffe600", floorLine: "#00b3ff", marker: "#ffe600" },
		blocks: { rows: ["#ff2d95", "#ffe600", "#00b3ff", "#ff8a00", "#b04dff"], silver: "#d0d0d8", gold: "#ffd000", special: "#ff2d95" },
		bar: { body: "#2a2a40", stripe: "#fff2a6", ends: "#00b3ff" },
		ball: { core: "#ffffff", halo: "#fff6a0", trail: "#ffe600", aim: "#ffffff" },
		light: { ambient: "#24242e", key: "#ffffff", lamp: "#9a9ab0", fill: "#303f80" },
		ui: { bg: "#05050a", accent: "#ffe600", accent2: "#ff2d95", ink: "#ffffff", panel: "#0c0c16", font: "\"Segoe UI\", \"Trebuchet MS\", system-ui, sans-serif" },
	},
};

var THEME_KEY = "arkanoid.theme";

// "#rrggbb" -> [r, g, b] in 0..1 (with alpha when asked)
function hexRgb(hex, alpha) {
	var n = parseInt(hex.slice(1), 16);
	var c = [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
	if (alpha !== undefined) c.push(alpha);
	return c;
}

// "#rrggbb" -> "r, g, b" for rgba(var(--x-rgb), a) in the CSS
function hexTriplet(hex) {
	var n = parseInt(hex.slice(1), 16);
	return (n >> 16 & 255) + ", " + (n >> 8 & 255) + ", " + (n & 255);
}

var themeName = (function () {
	try {
		var saved = localStorage.getItem(THEME_KEY);
		if (saved && THEMES[saved]) return saved;
	} catch (e) { /* storage blocked: default theme */ }
	return "neon";
})();

function currentTheme() {
	return THEMES[themeName];
}

// interface colours through CSS variables
function applyThemeCss() {
	var ui = currentTheme().ui;
	var s = document.documentElement.style;
	s.setProperty("--bg", ui.bg);
	s.setProperty("--neon-cyan", ui.accent);
	s.setProperty("--neon-pink", ui.accent2);
	s.setProperty("--ink", ui.ink);
	s.setProperty("--accent-rgb", hexTriplet(ui.accent));
	s.setProperty("--accent2-rgb", hexTriplet(ui.accent2));
	s.setProperty("--panel", "rgba(" + hexTriplet(ui.panel) + ", 0.88)");
	s.setProperty("--ui-font", ui.font);
}

// switch theme at any moment, also during a game, and remember it
function setTheme(name) {
	if (!THEMES[name]) return;
	themeName = name;
	try { localStorage.setItem(THEME_KEY, name); } catch (e) { /* not saved */ }
	applyThemeCss();
	// keep the picker in the menu in step
	document.querySelectorAll(".theme-option").forEach(function (b) {
		b.classList.toggle("active", b.getAttribute("data-theme") === name);
	});
	if (typeof setup !== "undefined" && setup.applyTheme) setup.applyTheme();
	if (typeof game !== "undefined" && game && game.applyTheme) game.applyTheme();
}

applyThemeCss();

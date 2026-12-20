// Colour themes: every colour of the scene and of the interface lives here.
// Power-ups are not themed: light green cubes for upgrades, dark cubes with orange hazard stripes for downgrades.
// light.fill is the cold light from above (its colour at strength 1). sky.fieldLift (optional, default 0.17): how much
// the sun lights the floor of the field.
// Brightness order every theme keeps: ball > bar > power-ups > blocks > walls > background.
// Blocks never use pure green or the hazard orange #ff6a1a (reserved for the power-ups).

var THEMES = {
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
	// the game as it was at the 2021 exam: black arena, sci-fi walls, striped blocks coloured by column
	// (look: "2021" swaps the textures, see setup.applyTheme and Arkanoid.applyBlockLook) and its own two levels
	// (Levels.ORIGINAL, mode "original")
	originale: {
		label: "Original",
		look: "2021",
		sky: {
			topNight: "#000000", topDay: "#000000",
			bottomNight: "#000000", bottomDay: "#000000", dusk: "#000000",
			floorNight: "#000000", floorDay: "#000000",
			gridNight: "#000000", gridDay: "#000000",
			fieldLift: 0,
		},
		walls: { top: "#0a1024", bottom: "#03050c", seam: "#141c3a", tube: "#6d7dff", halo: "#2b3cff", floorLine: "#2b3cff", marker: "#6d7dff" },
		// rows: only for the swatch of the theme picker; the blocks take a colour per column (Arkanoid.COLUMN_COLOURS_2021)
		blocks: { rows: ["#ff4000", "#ffbf00", "#0080ff", "#bf00ff", "#ff0080"], silver: "#b0b0b0", gold: "#e5e825", special: "#f01313" },
		bar: { body: "#5c2410", stripe: "#e0702e", ends: "#7a3414" },
		ball: { core: "#ffffff", halo: "#d0d0d0", trail: "#b0b0b0", aim: "#80ff00" },
		light: { ambient: "#4d4d4d", key: "#ffffff", lamp: "#808080", fill: "#1a1a1a" },
		ui: { bg: "#000000", accent: "#4d6bff", accent2: "#dc143c", ink: "#ffffff", panel: "#000000", font: "\"Courier New\", Courier, monospace" },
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
	return "oceano";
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
	// the Original theme plays only its two levels: the mode pickers change at once, and a game with the
	// other levels starts again (on the start screen Play does it, through screens.configDiffers)
	if (typeof screens !== "undefined" && screens.renderModeBoxes) screens.renderModeBoxes();
	var original = currentTheme().look === "2021";
	if (typeof game !== "undefined" && game && game.isOriginal && game.isOriginal() !== original
		&& typeof screens !== "undefined" && !screens.isStartOpen() && window.restartGame) window.restartGame();
}

// one button per theme, with a swatch of its colours: the same picker on the start screen and in the menu
function themeButtonsHtml() {
	return Object.keys(THEMES).map(function (key) {
		var t = THEMES[key];
		var stops = [t.ui.accent, t.blocks.rows[0], t.blocks.rows[2], t.ui.accent2].join(", ");
		return '<button type="button" class="theme-option' + (key === themeName ? " active" : "") + '" data-theme="' + key + '">'
			+ '<span class="theme-swatch" style="background: linear-gradient(90deg, ' + stops + ')"></span>'
			+ '<span class="theme-name">' + t.label + '</span></button>';
	}).join("");
}
document.addEventListener("click", function (e) {
	var b = e.target.closest && e.target.closest(".theme-option[data-theme]");
	if (b) setTheme(b.getAttribute("data-theme"));
});

applyThemeCss();

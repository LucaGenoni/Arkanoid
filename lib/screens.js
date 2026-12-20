// Full-screen panels: the start screen and the end screens (victory, defeat) with their summary.

var screens = {
	start: null,
	// what the next new game will be: set on the start screen and in the menu, read by restartGame()
	config: { mode: game.isOriginal() ? "campaign" : game.mode, level: game.isLevels() ? game.singleLevel : 0, seed: game.isEndless() ? game.seed : Endless.randomSeed() },

	// ---------- start screen ----------
	buildStart: function () {
		var el = document.createElement("div");
		el.id = "start-screen";
		el.className = "open";
		document.body.appendChild(el);
		screens.start = el;
		screens.renderStart();
		el.addEventListener("pointerdown", function (e) {
			if (e.target.closest("#start-play")) { e.preventDefault(); screens.closeStart(); }
		});
		screens.buildModeBoxes();
		// while it is open any key is swallowed; Enter or the launch key plays
		window.addEventListener("keydown", function (e) {
			if (!screens.isStartOpen()) return;
			var typing = e.target.tagName === "INPUT";
			if (typing && e.code !== "Enter" && e.code !== "NumpadEnter") return;   // the seed field takes its own keys
			e.preventDefault();
			e.stopImmediatePropagation();
			if (e.code === "Enter" || e.code === "NumpadEnter" || e.code === Keys.current.launch) screens.closeStart();
		}, true);
	},
	renderStart: function () {
		// title, theme, mode and Play, and the way to the project page: how to play is in the help (?)
		var html = '<div class="help-card start-card"><div class="start-title">Arkanoid</div>'
			+ '<div class="theme-list start-themes">' + themeButtonsHtml() + '</div>'
			+ '<div class="mode-box"></div>'
			+ '<button type="button" id="start-play" class="big-btn">Play</button>'
			+ '<a class="start-about" href="about.html">About this project</a></div>';
		screens.start.innerHTML = html;
		screens.renderModeBoxes();
	},

	// ---------- game mode: campaign or endless with a seed ----------
	// the same picker sits on the start screen and in the menu: every .mode-box shows screens.config
	modeHtml: function () {
		// the Original theme plays the game of 2021: no modes to choose
		if (screens.originalTheme()) {
			return '<div class="seed-note">The game as it was in 2021, with its two levels.</div>';
		}
		var c = screens.config, endless = c.mode === "endless", levels = c.mode === "levels";
		var html = '<div class="mode-buttons">'
			+ '<button type="button" class="touch-option' + (c.mode === "campaign" ? " active" : "") + '" data-mode="campaign">Campaign<span>' + Levels.LEVELS.length + ' hand-made levels, then generated ones</span></button>'
			+ '<button type="button" class="touch-option' + (levels ? " active" : "") + '" data-mode="levels">Levels<span>replay one level, with its own record</span></button>'
			+ '<button type="button" class="touch-option' + (endless ? " active" : "") + '" data-mode="endless">Endless<span>seed challenge: generated levels only</span></button></div>';
		if (levels) html += screens.levelGridHtml();
		if (endless) {
			html += '<div class="seed-row"><label>Seed <input type="text" class="seed-input" maxlength="' + Endless.SEED_LENGTH + '" value="' + c.seed
				+ '" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Seed"></label>'
				+ '<button type="button" class="touch-option seed-random">Random seed</button></div>'
				+ '<div class="seed-note">The same seed gives the same levels: type one to replay it or share it.</div>';
		}
		return html;
	},
	// the level picker: number and name, the record of the open ones, a lock on the others
	levelGridHtml: function () {
		var p = Progress.load(Progress.store(), Levels.LEVELS.length);
		if (!Progress.isUnlocked(p, screens.config.level)) screens.config.level = 0;
		var html = '<div class="level-grid">';
		Levels.LEVELS.forEach(function (lv, i) {
			var open = Progress.isUnlocked(p, i), best = Progress.bestOf(p, i);
			var head = '<b>' + (i + 1) + '</b> ' + lv.name;
			if (!open) {
				html += '<button type="button" class="touch-option level-option locked" aria-disabled="true" tabindex="-1" title="Locked: reach it in the campaign">'
					+ '<span class="level-name"><span class="material-icons level-lock" aria-hidden="true">&#xe897;</span>' + head + '</span>'
					+ '<span>Locked: reach it in the campaign</span></button>';
				return;
			}
			html += '<button type="button" class="touch-option level-option' + (screens.config.level === i ? " active" : "") + '" data-level="' + i + '">'
				+ '<span class="level-name">' + head + '</span>'
				+ '<span>' + (best ? "Record " + best : "No record yet") + '</span></button>';
		});
		return html + '</div>';
	},
	renderModeBoxes: function () {
		var html = screens.modeHtml();
		document.querySelectorAll(".mode-box").forEach(function (box) { box.innerHTML = html; });
	},
	buildModeBoxes: function () {
		document.addEventListener("click", function (e) {
			if (!e.target.closest(".mode-box")) return;
			var m = e.target.closest("[data-mode]");
			if (m) { screens.config.mode = m.dataset.mode; screens.renderModeBoxes(); return; }
			var lv = e.target.closest("[data-level]");
			if (lv) { screens.config.level = Number(lv.dataset.level); screens.renderModeBoxes(); return; }
			if (e.target.closest(".seed-random")) { screens.config.seed = Endless.randomSeed(); screens.renderModeBoxes(); }
		});
		document.addEventListener("input", function (e) {
			if (!e.target.classList || !e.target.classList.contains("seed-input")) return;
			var seed = Endless.normalizeSeed(e.target.value);
			if (seed !== e.target.value) e.target.value = seed;
			screens.config.seed = seed;
			document.querySelectorAll(".seed-input").forEach(function (el) { if (el !== e.target) el.value = seed; });
		});
		// tapping the field selects the whole seed, so typing replaces it
		document.addEventListener("focusin", function (e) {
			if (e.target.classList && e.target.classList.contains("seed-input")) e.target.select();
		});
		// typing a seed must not move the camera or drive the game
		["keydown", "keyup"].forEach(function (type) {
			document.addEventListener(type, function (e) {
				if (!e.target.classList || !e.target.classList.contains("seed-input")) return;
				e.stopPropagation();
				if (type === "keydown" && e.code === "Enter") {
					e.target.blur();
					if (screens.isStartOpen()) screens.closeStart();
				}
				if (type === "keydown" && e.code === "Escape") e.target.blur();
			}, false);
		});
	},
	// the theme of 2021 (look "2021" in lib/themes.js) chooses the game: its two levels, whatever the picker says
	originalTheme: function () { return currentTheme().look === "2021"; },
	// the options for the next game; an empty or invalid seed becomes a random one (and is shown)
	gameOptions: function () {
		if (screens.originalTheme()) return { mode: "original" };
		var c = screens.config;
		if (c.mode === "levels") return { mode: "levels", level: c.level };
		if (c.mode !== "endless") return undefined;
		c.seed = Endless.normalizeSeed(c.seed) || Endless.randomSeed();
		screens.renderModeBoxes();
		return { mode: "endless", seed: c.seed };
	},
	// the game on screen is not the one the picker describes
	configDiffers: function () {
		var c = screens.config;
		if (screens.originalTheme() !== game.isOriginal() || game.isOver()) return true;
		if (game.isOriginal()) return false;
		if (c.mode !== game.mode) return true;
		if (c.mode === "levels") return c.level !== game.singleLevel;
		return c.mode === "endless" && Endless.normalizeSeed(c.seed) !== game.seed;
	},
	isStartOpen: function () { return !!screens.start && screens.start.isConnected && screens.start.classList.contains("open"); },
	openStart: function () { screens.renderStart(); screens.start.classList.add("open"); },
	closeStart: function () {
		screens.start.classList.remove("open");
		if (screens.configDiffers()) window.restartGame();
		hud.start();
	},

	// ---------- end screens ----------
	// e: { won, score, newRecord } from the "ended" event
	showEnd: function (g, e) {
		var el = document.getElementById("end-screen");
		var title = g.isLevels() ? (e.won ? "Level cleared" : "Game over") : e.won ? "You won!" : (e.score === 0 ? "You lost!<br>Fai schifo <br>(っ＾▿＾)💨" : "Game over");
		var record = e.newRecord && e.score > 0 ? '<div class="end-record">New record!</div>'
			: '<div class="end-sub">Record: ' + g.record + '</div>';
		if (g.isLevels()) {
			record = (e.newRecord && e.score > 0 ? '<div class="end-record">New record!</div>' : '<div class="end-sub">Record ' + g.record + '</div>');
			record = '<div class="end-sub">Level <b>' + (g.singleLevel + 1) + '</b> &middot; ' + g.levelFor(g.singleLevel).name + '</div>' + record;
		}
		if (g.isOriginal()) {
			record += '<div class="end-sub">Reached level <b>' + (g.levelIndex + 1) + '</b> of ' + Levels.ORIGINAL.length + '</div>';
		}
		if (g.mode === "campaign") {
			record += '<div class="end-sub">Reached level <b>' + (g.levelIndex + 1) + '</b> &middot; best level <b>' + g.recordLevel + '</b></div>';
		}
		if (g.isEndless()) {
			record += '<div class="end-sub">Best depth: ' + g.recordDepth + '</div>'
				+ '<div class="end-sub">Reached depth <b>' + (g.levelIndex + 1) + '</b> &middot; seed <b>' + g.seed + '</b></div>';
		}
		var buttons = g.isLevels()
			? '<div class="end-buttons"><button type="button" class="big-btn" id="end-levels">Back to levels</button></div>'
			: '<div class="end-buttons"><button type="button" class="big-btn" id="end-again">Play again</button>'
				+ '<button type="button" class="big-btn alt" id="end-menu">Menu</button></div>';
		var html = '<h1 class="result-msg">' + title + '</h1>'
			+ '<div class="end-score">' + e.score + '</div>'
			+ '<div class="end-sub">' + (e.won ? "Final score" : "Score") + '</div>' + record
			+ buttons;
		el.innerHTML = html;
		el.style.display = "block";
		if (g.isLevels()) {
			document.getElementById("end-levels").addEventListener("click", function () { screens.backToLevels(); });
			return;
		}
		document.getElementById("end-again").addEventListener("click", function () { restartGame(); });
		document.getElementById("end-menu").addEventListener("click", function () {
			openMenu();
		});
	},

	// end screen of a single level -> the start screen with Levels selected (the finished game stays behind it)
	backToLevels: function () {
		document.getElementById("end-screen").style.display = "none";
		screens.config.mode = "levels";
		screens.config.level = game.singleLevel;
		screens.openStart();
	},

	menuVisible: function () {
		var m = document.getElementById("menu");
		return !!m && m.style.display === "block";
	},

	// ---------- autopilot (only with ?autopilot in the address) ----------
	// The switch exists only on such a page and starts Off at every load; it stays as set for the next games
	// of the same page (HTML Canvas/Canvas.js applies it to a new game)
	autopilotOn: false,
	buildAutopilot: function () {
		if (!Autopilot.enabledFromSearch(location.search)) return;
		var box = document.createElement("div");
		box.id = "autopilot-picker";
		box.innerHTML = '<p class="menu-text menu-small">Autopilot</p><div id="autopilot-list">'
			+ '<button type="button" class="touch-option" data-autopilot="off">Off<span>You drive the bar.</span></button>'
			+ '<button type="button" class="touch-option" data-autopilot="on">On<span>The computer drives the bar, aims and launches.</span></button></div>';
		var theme = document.getElementById("theme-picker");
		theme.parentNode.insertBefore(box, theme.nextSibling);
		box.addEventListener("click", function (e) {
			var b = e.target.closest("[data-autopilot]");
			if (b) screens.setAutopilot(b.dataset.autopilot === "on");
		});
		screens.renderAutopilot();
	},
	setAutopilot: function (on) {
		screens.autopilotOn = on;
		if (game) game.setAutopilot(on);
		screens.renderAutopilot();
	},
	renderAutopilot: function () {
		document.querySelectorAll("#autopilot-list [data-autopilot]").forEach(function (b) {
			b.classList.toggle("active", (b.dataset.autopilot === "on") === screens.autopilotOn);
		});
	},

	updateHint: function () {
		var n = Keys.nameOf;
		document.getElementById("hint").innerHTML = n("left") + " " + n("right") + " move &middot; " + n("up") + " " + n("down")
			+ " aim &middot; " + n("launch") + " launch &middot; ? help &middot; L lab &middot; " + n("menu") + " menu";
	},
};

screens.buildStart();
screens.buildAutopilot();
screens.updateHint();

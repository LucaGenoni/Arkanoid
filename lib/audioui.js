// Audio in the page: creates the engine (lib/audio.js), starts it on the first user gesture (browsers
// refuse earlier), turns the game events into sounds, picks the music for the screen on show, and builds
// the "Audio" section of the menu (three sliders) and the mute button of the toolbox.
// Settings are in localStorage["arkanoid.audio"] (lib/audioprefs.js). It reads the global `game`
// and binds again by itself when a new game replaces it, like the HUD does.

var audioUi = {
	POLL: 150,              // ms between two checks of the screen on show
	STINGER_DUCK: 2.2,      // seconds the music stays low under a stinger
	PREVIEW: 2500,          // ms the music plays in the open menu after the Music slider moved, so it can be judged
	previewUntil: 0,
	engine: null,
	prefs: null,
	bound: null,
	unbind: [],
	lastSong: "calm",       // the song kept while the game is paused
	unlockEvents: ["pointerdown", "pointerup", "keydown", "touchstart", "touchend", "click"],

	storage: function () { try { return window.localStorage; } catch (e) { return null; } },

	init: function () {
		audioUi.prefs = AudioPrefs.load(audioUi.storage() || { getItem: function () { return null; } });
		audioUi.engine = AudioEngine.createEngine();
		audioUi.applyPrefs();
		audioUi.buildSection();
		audioUi.buildMuteButton();
		audioUi.listenForGesture();
		audioUi.listenForClicks();
		document.addEventListener("visibilitychange", audioUi.watch);
		setInterval(audioUi.watch, audioUi.POLL);
		audioUi.bind(game);
		audioUi.watch();
	},

	// ---------- settings ----------
	applyPrefs: function () { audioUi.engine.setLevels(AudioPrefs.levels(audioUi.prefs)); },
	savePrefs: function () {
		var s = audioUi.storage();
		if (s) AudioPrefs.save(s, audioUi.prefs);
	},

	isMuted: function () { return !!audioUi.prefs.muted; },
	setMuted: function (on) {
		audioUi.prefs.muted = !!on;
		audioUi.applyPrefs();
		audioUi.savePrefs();
		audioUi.refreshMuteButton();
		audioUi.watch();
		if (typeof refreshLegend === "function") refreshLegend();
		if (typeof ctlPanel !== "undefined" && ctlPanel.el) ctlPanel.refresh();
	},
	toggleMute: function () { audioUi.setMuted(!audioUi.isMuted()); },

	// ---------- the first gesture ----------
	// the context can only start inside a user gesture: try on every one until it is running
	listenForGesture: function () {
		function handler() {
			audioUi.engine.unlock();
			// a muted page leaves the context asleep: unlocked all the same, it wakes when the sound comes back on
			if (audioUi.engine.isRunning() || (audioUi.engine.asleep && audioUi.engine.ctx)) {
				audioUi.unlockEvents.forEach(function (t) { window.removeEventListener(t, handler, true); });
				audioUi.watch();
			}
		}
		audioUi.unlockEvents.forEach(function (t) { window.addEventListener(t, handler, { capture: true, passive: true }); });
		// the resume is asynchronous: when it finishes the right music starts
		var timer = setInterval(function () { if (audioUi.engine.isRunning() || (audioUi.engine.asleep && audioUi.engine.ctx)) { clearInterval(timer); audioUi.watch(); } }, 250);
	},

	// ---------- menu buttons ----------
	listenForClicks: function () {
		document.addEventListener("click", function (e) {
			var t = e.target;
			if (!t || !t.closest) return;
			// the mute button has its own feedback; range sliders click when released
			if (t.closest("#mute-button") || t.closest("input")) return;
			if (t.closest("button, a, #menu-gear, #ctl-button, #help-button")) audioUi.sound("uiClick");
		}, true);
	},

	// ---------- sounds ----------
	sound: function (name, opts) {
		try {
			// the theme may have just changed: new sounds use its palette at once
			if (typeof themeName !== "undefined") audioUi.engine.setTheme(themeName); return audioUi.engine.play(name, opts); } catch (err) { console.error(err); return null; }
	},

	// stingers last a couple of seconds: the music goes down under them
	stinger: function (name, opts) {
		if (audioUi.sound(name, opts)) audioUi.engine.duck(audioUi.STINGER_DUCK);
	},

	// subscribes to the events of a game; the previous game's listeners are dropped
	bind: function (g) {
		audioUi.unbind.forEach(function (f) { f(); });
		audioUi.unbind = [];
		audioUi.bound = g;
		function on(name, fn) { audioUi.unbind.push(g.on(name, fn)); }
		var S = Sounds.EVENT_SOUNDS;
		on("barHit", function (e) { audioUi.sound(S.barHit, { x: e.x, speed: g.speedFactor }); });
		on("blockHit", function (e) { audioUi.sound(e.steel ? S.steelHit : S.blockHit, { x: e.x, row: e.row }); });
		on("blockBroken", function (e) { audioUi.sound(S.blockBroken, { x: e.x, row: e.row }); });
		on("wallBounce", function (e) { audioUi.sound(S.wallBounce, { x: e.x }); });
		on("launch", function () { audioUi.sound(S.launch); });
		on("release", function () { audioUi.sound(S.release); });
		on("catch", function () { audioUi.sound(S.catch); });
		on("collected", function (e) {
			audioUi.sound(e.id === "multiball" ? S.multiball : e.id === "life" ? S.extraLife : e.good ? S.powerGood : S.powerBad);
		});
		on("lifeLost", function (e) { if (e.lives > 0) audioUi.sound(S.lifeLost); });
		on("levelCleared", function () { audioUi.stinger(S.levelClear); });
		on("newRecord", function () { audioUi.stinger(S.newRecord, { when: audioUi.engine.ctx ? audioUi.engine.ctx.currentTime + 1.2 : undefined }); });
		on("ended", function (e) { if (!e.won) audioUi.stinger(S.gameOver); });
		// a new level: its version of the song comes in at the next bar line
		on("levelStart", function () { audioUi.watch(); });
	},

	// ---------- the music for the screen on show ----------
	// the start screen and the end screens play the calm song, a running game the main one; a paused game
	// (menu open) or a hidden tab holds the song it had, except for a moment after the Music slider moves
	wantedMusic: function () {
		var g = game, open = typeof screens !== "undefined" && screens.isStartOpen();
		var song = audioUi.lastSong, paused = false;
		if (open) song = "calm";
		else if (g.state === "Won" || g.state === "Lost") song = "calm";
		else if (g.state === "Pause") paused = Date.now() >= audioUi.previewUntil;
		else song = "main";
		audioUi.lastSong = song;
		if (document.hidden) paused = true;
		return { song: song, paused: paused };
	},

	// ---------- the intensity of the game music ----------
	// the layers of the game song follow the game (Music.intensity in lib/music.js): blocks left in the level,
	// the last life, a multiball. The block count of a level is taken when the level or the game changes.
	levelGame: null,
	levelIndex: -1,
	levelTotal: 0,
	gameIntensity: function () {
		var g = game;
		if (!g || !g.block || typeof Rules === "undefined") return 0;
		var left = Rules.breakableCount(g.block);
		if (g !== audioUi.levelGame || g.levelIndex !== audioUi.levelIndex || left > audioUi.levelTotal) {
			audioUi.levelGame = g; audioUi.levelIndex = g.levelIndex; audioUi.levelTotal = left;
		}
		return Music.intensity({ state: g.state, left: left, total: audioUi.levelTotal, lives: g.lives, balls: g.balls ? g.balls.length : 1 });
	},

	// ---------- the level the music follows ----------
	// every level plays its own version of the theme's song (lib/musicversion.js): the key of the level comes from
	// the mode, the level index and, in the endless mode, the seed of the run (the campaign uses its fixed seed)
	levelInfo: function () {
		var g = game;
		if (!g) return null;
		var info = { mode: g.mode || "campaign", index: g.levelIndex || 0, seed: g.seed || "" };
		info.key = typeof MusicVersion !== "undefined" ? MusicVersion.levelKey(info) : "level:1";
		return info;
	},

	// called every POLL ms: follows the game object being replaced and the screen on show
	watch: function () {
		if (!audioUi.engine) return;
		// muted or hidden: the audio context sleeps (no work on the audio thread)
		audioUi.engine.sleep(audioUi.isMuted() || document.hidden);
		if (game !== audioUi.bound) audioUi.bind(game);
		if (typeof themeName !== "undefined") audioUi.engine.setTheme(themeName);
		var lv = audioUi.levelInfo();
		if (lv) audioUi.engine.setLevel(lv.key);
		var w = audioUi.wantedMusic();
		// a paused game keeps the layers it had
		if (!w.paused && w.song === "main") audioUi.engine.setIntensity(audioUi.gameIntensity());
		audioUi.engine.setMusic(w.song, w.paused);
	},

	// ---------- the Audio section of the menu ----------
	ROWS: [["master", "Master"], ["effects", "Effects"], ["music", "Music"]],

	buildSection: function () {
		var box = document.getElementById("audio-list");
		if (!box) return;
		var html = "";
		audioUi.ROWS.forEach(function (r) {
			html += '<label class="audio-row"><span class="audio-name">' + r[1] + '</span>'
				+ '<input type="range" min="0" max="100" step="1" data-volume="' + r[0] + '" value="' + audioUi.prefs[r[0]] + '" aria-label="' + r[1] + ' volume">'
				+ '<span class="audio-value" data-volume="' + r[0] + '">' + audioUi.prefs[r[0]] + '</span></label>';
		});
		box.innerHTML = html;
		box.addEventListener("input", function (e) {
			var k = e.target && e.target.dataset ? e.target.dataset.volume : null;
			if (!k) return;
			audioUi.prefs[k] = AudioPrefs.parse(JSON.stringify({ [k]: e.target.value }))[k];
			box.querySelector('.audio-value[data-volume="' + k + '"]').textContent = audioUi.prefs[k];
			audioUi.applyPrefs();
			if (k === "music") { audioUi.previewUntil = Date.now() + audioUi.PREVIEW; audioUi.watch(); }
		});
		// letting go of a slider saves it, and the effects slider plays a sample at the new level
		box.addEventListener("change", function (e) {
			var k = e.target && e.target.dataset ? e.target.dataset.volume : null;
			if (!k) return;
			audioUi.savePrefs();
			if (k !== "music") audioUi.sound("blockBreak", { row: 4 });
		});
	},

	// ---------- the mute button ----------
	buildMuteButton: function () {
		var b = document.getElementById("mute-button");
		if (!b) return;
		b.addEventListener("click", function () { audioUi.toggleMute(); });
		audioUi.refreshMuteButton();
	},
	// material icons: volume_up (e050) and volume_off (e04f)
	refreshMuteButton: function () {
		var b = document.getElementById("mute-button");
		if (!b) return;
		var muted = audioUi.isMuted();
		b.innerHTML = muted ? "&#xe04f;" : "&#xe050;";
		b.classList.toggle("muted", muted);
		b.setAttribute("title", muted ? "Sound is off" : "Sound is on");
		b.setAttribute("aria-pressed", muted ? "true" : "false");
	},
};

audioUi.init();

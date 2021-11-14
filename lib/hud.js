// In-game interface: the HUD (level, score, lives, blocks left, ball speed, record, running
// power-ups) and the messages that fade in and out in the middle of the screen.
// It reads the global `game` every frame and listens to its events (game.on, see gameModel.js);
// when the game object is replaced (new game) it binds to the new one by itself.

var hud = {
	MESSAGE_SHOW: 1250,   // ms a message stays fully visible
	MESSAGE_GAP: 350,     // ms between a message fading out and the next one coming in
	MAX_QUEUE: 4,

	bound: null,
	ready: false,         // false while the start screen is open: no messages yet
	queue: [],
	busy: false,
	shown: {},            // last text written in each HUD element
	chipSig: "",
	chips: [],
	beatenRecord: false,

	build: function () {
		var el = document.getElementById("hud");
		hud.el = el;
		hud.q = function (sel) { return el.querySelector(sel); };
		hud.msg = document.getElementById("message");
		window.requestAnimationFrame(hud.frame);
	},

	// writes text only when it changed
	set: function (sel, html) {
		if (hud.shown[sel] === html) return;
		hud.shown[sel] = html;
		hud.q(sel).innerHTML = html;
	},

	frame: function () {
		try { hud.update(); } catch (err) { console.error(err); }
		window.requestAnimationFrame(hud.frame);
	},

	update: function () {
		var g = game;
		if (g !== hud.bound) hud.bind(g);
		hud.set(".hud-level", g.isEndless()
			? "Endless &middot; depth <b>" + (g.levelIndex + 1) + "</b> &middot; seed <b>" + g.seed + "</b>"
			: "Level <b>" + (g.levelIndex + 1) + "</b> &middot; " + g.levelFor(g.levelIndex).name);
		document.body.classList.toggle("endless", g.isEndless());
		// the next generated level is still being prepared (lib/levelprep.js): a quiet note until it comes down
		document.body.classList.toggle("preparing", !!g.preparing);
		hud.set(".hud-score", "Score <b>" + g.score + "</b>");
		hud.set(".hud-lives", hud.hearts(g.lives));
		hud.set(".hud-blocks", "Blocks <b>" + Rules.breakableCount(g.block) + "</b>");
		var speed = g.velocityBall * g.speedFactor / g.baseVelocityBall;
		hud.set(".hud-speed", "Speed <b>x" + speed.toFixed(2) + "</b>");
		hud.set(".hud-record", g.record > 0 ? "Record <b>" + g.record + "</b>" + (g.isEndless() && g.recordDepth ? " &middot; depth <b>" + g.recordDepth + "</b>" : "") + (g.mode === "campaign" && g.recordLevel > 1 ? " &middot; level <b>" + g.recordLevel + "</b>" : "") : "");
		hud.updatePowerUps(g.activePowerUps());
		hud.checkRecord(g);
		var label = g.isOver() ? "Back" : "Resume";
		if (hud.shown.resume !== label) { hud.shown.resume = label; document.getElementById("resume").textContent = label; }
		document.body.classList.toggle("over", g.isOver());
	},

	hearts: function (n) {
		var html = "";
		for (var i = 0; i < n; i++) html += '<span class="material-icons-outlined">&#xe87d;</span>';
		return html;
	},

	// one chip per running power-up: the icon on its good/bad colour and a bar that drains
	updatePowerUps: function (list) {
		var sig = list.map(function (p) { return p.id; }).join(",");
		var box = hud.q(".hud-powerups");
		if (sig !== hud.chipSig) {
			hud.chipSig = sig;
			box.textContent = "";
			hud.chips = list.map(function (p) {
				var chip = document.createElement("div");
				chip.className = "hud-chip " + (p.good ? "good" : "bad");
				chip.title = p.name;
				var cv = document.createElement("canvas");
				cv.width = 64; cv.height = 32;
				drawPowerUpIcon(cv.getContext("2d"), p.symbol, 64, 32);
				var bar = document.createElement("div");
				bar.className = "hud-bar";
				var fill = document.createElement("div");
				bar.appendChild(fill);
				chip.appendChild(cv);
				chip.appendChild(bar);
				box.appendChild(chip);
				return fill;
			});
		}
		list.forEach(function (p, i) {
			hud.chips[i].style.width = Math.max(0, Math.min(100, 100 * p.remaining / p.duration)).toFixed(1) + "%";
		});
	},

	// a message once the score passes the saved record (not when there is none yet)
	checkRecord: function (g) {
		if (hud.beatenRecord || g.record <= 0 || g.score <= g.record || g.isOver()) return;
		hud.beatenRecord = true;
		hud.say("New record!", "good");
	},

	bind: function (g) {
		hud.bound = g;
		hud.queue.length = 0;
		hud.beatenRecord = false;
		g.on("collected", function (e) { hud.say(e.name + "!", e.good ? "good" : "bad"); });
		g.on("levelStart", function (e) { hud.announceLevel(e.index); });
		g.on("ended", function (e) { hud.queue.length = 0; screens.showEnd(g, e); });
		g.on("ballLost", function (e) {
			// the last life does not need it: the end screen comes
			if (e.remaining === 0 && g.lives > 1) hud.say("−1 life", "bad");
		});
		if (hud.ready) hud.announceLevel(g.levelIndex);
	},

	announceLevel: function (index) {
		var g = hud.bound;
		// a generated level still being prepared is announced when it comes down (levelStart)
		if (!g.isEndless() && g.levelFor(index).preparing) return;
		hud.say(g.isEndless() ? "Depth " + (index + 1) : "Level " + (index + 1) + " · " + g.levelFor(index).name, "info", 1700);
	},

	// the start screen was closed: from now on messages show
	start: function () {
		// the game may have been replaced just now (mode chosen on the start screen)
		if (game !== hud.bound) hud.bind(game);
		hud.ready = true;
		hud.announceLevel(game.levelIndex);
	},

	// queues a message; it never overlaps another one
	say: function (text, kind, ms) {
		if (!hud.ready) return;
		var last = hud.queue[hud.queue.length - 1];
		if (last && last.text === text) return;
		hud.queue.push({ text: text, kind: kind || "info", ms: ms || hud.MESSAGE_SHOW });
		if (hud.queue.length > hud.MAX_QUEUE) hud.queue.shift();
		if (!hud.busy) hud.next();
	},

	next: function () {
		var m = hud.queue.shift();
		if (!m) { hud.busy = false; return; }
		hud.busy = true;
		var el = hud.msg;
		el.textContent = m.text;
		el.className = "show " + m.kind;
		setTimeout(function () {
			el.className = m.kind;
			setTimeout(hud.next, hud.MESSAGE_GAP + 300);
		}, m.ms);
	},
};

hud.build();

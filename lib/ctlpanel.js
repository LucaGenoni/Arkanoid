// On-screen controls (drawer), built from CONTROLS in lib/controls.js:
// the same actions as the keys, with buttons big enough for fingers.

var ctlPanel = {
	el: null,
	REPEAT_DELAY: 400,
	REPEAT_EVERY: 80,
	timer: null,

	build: function () {
		var el = document.createElement("div");
		el.id = "ctl-panel";
		var html = '<div class="ctl-head"><span>Controls</span><button type="button" class="ctl-btn ctl-x" data-close="1">&times;</button></div>';
		var group = null;
		CONTROLS.forEach(function (c, i) {
			if (c.hidden) return;
			if (c.group !== group) {
				group = c.group;
				html += '<div class="ctl-group">' + group + '</div>';
			}
			var key = '<span class="ctl-key">' + keyName(c.code) + '</span>';
			if (c.code === "Digit1") {
				html += '<div class="ctl-row ctl-row-wide"><span class="ctl-label">' + key + 'Theme</span><span class="ctl-themes">';
				Object.keys(THEMES).forEach(function (name) {
					html += '<button type="button" class="ctl-btn ctl-theme" data-theme="' + name + '">' + THEMES[name].label + '</button>';
				});
				html += '</span></div>';
			} else if (c.once) {
				html += '<div class="ctl-row"><span class="ctl-label">' + key + c.label + '</span>'
					+ '<button type="button" class="ctl-btn ctl-toggle" data-i="' + i + '" data-s="1"><span class="ctl-value" data-i="' + i + '"></span></button></div>';
			} else {
				html += '<div class="ctl-row"><span class="ctl-label">' + key + c.label + '</span><span class="ctl-value" data-i="' + i + '"></span>'
					+ '<button type="button" class="ctl-btn" data-i="' + i + '" data-s="-1">&minus;</button>'
					+ '<button type="button" class="ctl-btn" data-i="' + i + '" data-s="1">+</button></div>';
			}
		});
		el.innerHTML = html;
		document.body.appendChild(el);
		ctlPanel.el = el;
		// pointerdown instead of click: no focus is left on the button (Space keeps launching),
		// and holding a button repeats it like a held key
		el.addEventListener("pointerdown", function (e) {
			var b = e.target.closest("button");
			if (!b) return;
			e.preventDefault();
			if (b.dataset.close) { ctlPanel.close(); return; }
			if (b.dataset.theme) {
				setTheme(b.dataset.theme);
				lightCtl.apply();
				ctlPanel.refresh();
				controls.redrawIfIdle();
				return;
			}
			var c = CONTROLS[+b.dataset.i], s = +b.dataset.s;
			controls.run(c, s);
			if (!c.once) {
				ctlPanel.stop();
				ctlPanel.timer = setTimeout(function repeat() {
					controls.run(c, s);
					ctlPanel.timer = setTimeout(repeat, ctlPanel.REPEAT_EVERY);
				}, ctlPanel.REPEAT_DELAY);
			}
		});
		["pointerup", "pointercancel", "pointerleave"].forEach(function (t) { el.addEventListener(t, ctlPanel.stop); });
		ctlPanel.refresh();
	},
	stop: function () {
		if (ctlPanel.timer) { clearTimeout(ctlPanel.timer); ctlPanel.timer = null; }
	},
	refresh: function () {
		if (!ctlPanel.el) return;
		ctlPanel.el.querySelectorAll(".ctl-value").forEach(function (v) {
			var c = CONTROLS[+v.dataset.i];
			var text = c.value ? c.value() : "";
			if (text === "") text = c.label.indexOf("Reset") === 0 ? "Reset" : "Show";
			v.textContent = text;
		});
		ctlPanel.el.querySelectorAll(".ctl-theme").forEach(function (b) {
			b.classList.toggle("active", b.dataset.theme === themeName);
		});
	},
	isOpen: function () { return ctlPanel.el.classList.contains("open"); },
	open: function () { ctlPanel.refresh(); ctlPanel.el.classList.add("open"); },
	close: function () { ctlPanel.stop(); ctlPanel.el.classList.remove("open"); },
	toggle: function () { if (ctlPanel.isOpen()) ctlPanel.close(); else ctlPanel.open(); },
};

ctlPanel.build();

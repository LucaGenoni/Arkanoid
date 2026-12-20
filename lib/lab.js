// Lab mode: live matrices and world gizmos (axes, field outline, camera target,
// light direction, arena lamp). Off by default, toggled with L.
var lab = {
	on: false,
	_buffer: null,
	_prev: {},          // last values shown, per cell id
	_changeUntil: 0,    // highlight the cells changed by the last key until this time
	_changing: false,
	_selected: null,    // scene-graph node shown in the graph panel

	toggle: function () {
		this.on = !this.on;
		document.body.classList.toggle("lab", this.on);
		// the controls panel and the keys legend belong to the lab: they close with it
		if (!this.on && typeof ctlPanel !== "undefined" && ctlPanel.isOpen()) ctlPanel.close();
		if (!this.on && typeof toggleLegend === "function" && document.getElementById("legend").classList.contains("open")) toggleLegend();
		if (this.on) {
			this._buildPanel();
			// values shown before the lab was closed are not changes
			this._prev = {};
			this._changing = false;
			document.querySelectorAll("#lab-panel td, #lab-panel .lab-text").forEach(function (el) { el.dataset.changed = "0"; });
		}
	},

	// called before a control changes something: the next update highlights the differences
	markChange: function () {
		this._changing = true;
		this._changeUntil = performance.now() + 500;
	},

	// scene-graph nodes in depth-first order, with their depth
	nodeList: function () {
		var out = [];
		if (typeof game === "undefined" || !game || !game.scene) return out;
		game.scene.root.traverse(function (n, d) { out.push([n, d]); });
		return out;
	},

	selectNext: function (step) {
		var list = this.nodeList();
		if (!list.length) return;
		var i = -1;
		for (var k = 0; k < list.length; k++) if (list[k][0] === this._selected) i = k;
		this._selected = list[((i < 0 ? 0 : i + step) % list.length + list.length) % list.length][0];
	},

	selectedName: function () {
		return this._selected ? this._selected.name : "Scene";
	},

	// the selected node, falling back to the root when it left the graph (a broken block)
	_node: function () {
		var list = this.nodeList();
		if (!list.length) return null;
		var self = this;
		if (!list.some(function (e) { return e[0] === self._selected; })) this._selected = list[0][0];
		return this._selected;
	},

	_buildGraphPanel: function () {
		var box = document.getElementById("lab-graph");
		if (!box) {
			box = document.createElement("div");
			box.id = "lab-graph";
			document.body.appendChild(box);
		}
		if (box.childElementCount) return;
		var html = '<div class="lab-title">Scene graph <span class="lab-hint">(Q next, Shift+Q previous)</span></div><div id="lab-tree" class="lab-text"></div>';
		["Local", "World"].forEach(function (name, m) {
			html += '<div class="lab-title">' + name + ' matrix <span id="lab-node-' + m + '" class="lab-hint"></span></div><table class="lab-matrix">';
			for (var r = 0; r < 4; r++) {
				html += "<tr>";
				for (var c = 0; c < 4; c++) html += '<td id="lab-m' + (m + 3) + '-' + r + c + '"></td>';
				html += "</tr>";
			}
			html += "</table>";
		});
		html += '<div class="lab-title">Local transform</div><div id="lab-trs" class="lab-text"></div>';
		box.innerHTML = html;
	},

	// tree with the blocks folded into one line, except the selected one
	_updateGraphPanel: function () {
		var node = this._node();
		var tree = document.getElementById("lab-tree");
		if (!node || !tree) return;
		var now = performance.now(), lines = [], self = this;
		var formation = game.scene.formation;
		this.nodeList().forEach(function (e) {
			var n = e[0], d = e[1];
			var pad = new Array(d + 1).join("  ");
			if (n.parent === formation) {
				if (n === node) lines.push('<span class="lab-selected">' + pad + "  > " + n.name + "</span>");
				return;
			}
			var label = n === formation ? n.name + " (" + n.children.length + " blocks)" : n.name;
			lines.push(n === node ? '<span class="lab-selected">' + pad + "> " + label + "</span>" : pad + "  " + label);
		});
		tree.innerHTML = lines.join("\n");
		var L = node.getLocal(), W = node.getWorld();
		[L, W].forEach(function (M, m) {
			for (var r = 0; r < 4; r++)
				for (var c = 0; c < 4; c++) self._cell("lab-m" + (m + 3) + "-" + r + c, M[r * 4 + c].toFixed(3), now);
		});
		document.getElementById("lab-node-0").textContent = "of " + node.name;
		document.getElementById("lab-node-1").textContent = node.parent ? "= " + node.parent.name + ".world x local" : "= local (root)";
		var f = function (v) { return v.map(function (x) { return x.toFixed(2); }).join(", "); };
		this._cell("lab-trs", "T (" + f(node.t) + ")\nR (" + f(node.r) + ") deg\nS (" + f(node.s) + ")", now);
	},

	_buildPanel: function () {
		this._buildGraphPanel();
		var box = document.getElementById("lab-panel");
		if (!box || box.childElementCount) return;
		var html = "";
		["View", "Projection", "View x Projection"].forEach(function (name, m) {
			html += '<div class="lab-title">' + name + '</div><table class="lab-matrix">';
			for (var r = 0; r < 4; r++) {
				html += "<tr>";
				for (var c = 0; c < 4; c++) html += '<td id="lab-m' + m + '-' + r + c + '"></td>';
				html += "</tr>";
			}
			html += "</table>";
		});
		html += '<div class="lab-title">Camera</div><div id="lab-camera" class="lab-text"></div>';
		html += '<div class="lab-title">Light</div><div id="lab-light" class="lab-text"></div>';
		box.innerHTML = html;
	},

	// writes a cell, highlighting it when a control just changed it
	_cell: function (id, text, now) {
		var el = document.getElementById(id);
		if (!el) return;
		if (el.textContent !== text) {
			if (this._changing && this._prev[id] !== undefined) el.dataset.changed = String(this._changeUntil);
			el.textContent = text;
			this._prev[id] = text;
		}
		el.classList.toggle("lab-changed", Number(el.dataset.changed || 0) > now);
	},

	_updatePanel: function (V, P, VP) {
		var now = performance.now();
		var self = this;
		[V, P, VP].forEach(function (M, m) {
			for (var r = 0; r < 4; r++)
				for (var c = 0; c < 4; c++) self._cell("lab-m" + m + "-" + r + c, M[r * 4 + c].toFixed(3), now);
		});
		var cam = space._pos_cam;
		var target = this._target(V, cam);
		this._cell("lab-camera", "pos (" + cam.map(function (v) { return v.toFixed(2); }).join(", ") + ")  " + space._type
			+ "\nelev " + space._elev.toFixed(0) + "°  angle " + space._ang.toFixed(0) + "°  fov " + space._fovy.toFixed(0) + "°"
			+ (target ? "\nlooks at (" + target[0].toFixed(2) + ", " + target[1].toFixed(2) + ", 0)" : ""), now);
		var T = lightCtl.toLight();
		var a = setup.globalsLight.a_pos;
		this._cell("lab-light", "azimuth " + lightCtl.az.toFixed(0) + "°  elevation " + lightCtl.el.toFixed(0) + "°"
			+ "\ntowards the light (" + T.map(function (v) { return v.toFixed(2); }).join(", ") + ")"
			+ "\nlamp " + (lightCtl.lampOn ? "on" : "off") + " at (" + a.map(function (v) { return v.toFixed(2); }).join(", ") + ")", now);
		if (now > this._changeUntil) this._changing = false;
	},

	// point of the field plane (z = 0) the camera looks at, or null
	_target: function (V, cam) {
		// row-major view matrix: its third row is the camera z axis; the camera looks along -z
		var f = [-V[8], -V[9], -V[10]];
		if (f[2] >= -1e-6) return null;
		var t = -cam[2] / f[2];
		return [cam[0] + f[0] * t, cam[1] + f[1] * t];
	},

	// world-space segments, grouped by colour
	_segments: function (V) {
		var groups = [];
		var add = function (color, pts) { groups.push({ color: color, pts: pts }); };
		// axes from the origin
		add([1, 0.25, 0.25, 1], [0, 0, 0, 0.6, 0, 0]);
		add([0.3, 1, 0.3, 1], [0, 0, 0, 0, 0.6, 0]);
		add([0.35, 0.55, 1, 1], [0, 0, 0, 0, 0, 0.6]);
		// field outline
		var o = [], cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
		for (var i = 0; i < 4; i++) {
			var p = cs[i], q = cs[(i + 1) % 4];
			o.push(p[0], p[1], 0, q[0], q[1], 0);
		}
		add([0.75, 0.75, 0.8, 1], o);
		// the next bounces of every ball (game.predictedPaths): solid up to the bar, dashed after it
		this._predicted(add);
		// camera target: a cross on the field
		var tg = this._target(V, space._pos_cam);
		if (tg) add([1, 0.3, 1, 1], [tg[0] - 0.08, tg[1], 0, tg[0] + 0.08, tg[1], 0, tg[0], tg[1] - 0.08, 0, tg[0], tg[1] + 0.08, 0]);
		// light: an arrow travelling from the light towards the field centre
		var T = lightCtl.toLight(), O = [0, 0, 0.15], S = [O[0] + T[0] * 1.1, O[1] + T[1] * 1.1, O[2] + T[2] * 1.1];
		var arrow = [S[0], S[1], S[2], O[0], O[1], O[2]];
		// arrow head: two short segments around the direction
		var side = normalizeVector(Math.abs(T[2]) < 0.9 ? [-T[1], T[0], 0] : [1, 0, 0]);
		for (var k = -1; k <= 1; k += 2) {
			arrow.push(O[0], O[1], O[2],
				O[0] + T[0] * 0.15 + side[0] * 0.06 * k, O[1] + T[1] * 0.15 + side[1] * 0.06 * k, O[2] + T[2] * 0.15 + side[2] * 0.06 * k);
		}
		add([1, 0.85, 0.3, 1], arrow);
		// arena lamp: three circles (a wire sphere)
		var a = setup.globalsLight.a_pos, r = 0.05, w = [];
		for (var s = 0; s < 24; s++) {
			var t0 = s / 24 * Math.PI * 2, t1 = (s + 1) / 24 * Math.PI * 2;
			var c0 = Math.cos(t0) * r, s0 = Math.sin(t0) * r, c1 = Math.cos(t1) * r, s1 = Math.sin(t1) * r;
			w.push(a[0] + c0, a[1] + s0, a[2], a[0] + c1, a[1] + s1, a[2]);
			w.push(a[0] + c0, a[1], a[2] + s0, a[0] + c1, a[1], a[2] + s1);
			w.push(a[0], a[1] + c0, a[2] + s0, a[0], a[1] + c1, a[2] + s1);
		}
		add(lightCtl.lampOn ? [1, 1, 0.75, 1] : [0.5, 0.5, 0.5, 1], w);
		// selected scene-graph node: its own axes at its world origin (unit length, scale removed)
		var node = this._node();
		if (node) {
			var W = node.getWorld(), o0 = transformPoint(W, [0, 0, 0]);
			var cols = [[W[0], W[4], W[8]], [W[1], W[5], W[9]], [W[2], W[6], W[10]]];
			var tint = [[1, 0.5, 0.5, 1], [0.5, 1, 0.5, 1], [0.55, 0.7, 1, 1]];
			cols.forEach(function (v, i) {
				var len = Math.hypot(v[0], v[1], v[2]) || 1, k = 0.18 / len;
				add(tint[i], [o0[0], o0[1], o0[2], o0[0] + v[0] * k, o0[1] + v[1] * k, o0[2] + v[2] * k]);
			});
		}
		return groups;
	},

	_predicted: function (add) {
		if (typeof game === "undefined" || !game.predictedPaths || !game.scene) return;
		var W = game.scene.field.getWorld(), solid = [], dashed = [];
		var seg = function (out, x0, y0, x1, y1) {
			var p = transformPoint(W, [x0, y0, 0]), q = transformPoint(W, [x1, y1, 0]);
			out.push(p[0], p[1], p[2], q[0], q[1], q[2]);
		};
		// dashes of DASH with gaps of GAP along a segment
		var DASH = 0.035, GAP = 0.025;
		var dash = function (x0, y0, x1, y1) {
			var len = Math.hypot(x1 - x0, y1 - y0);
			for (var s = 0; s < len; s += DASH + GAP) {
				var e = Math.min(s + DASH, len);
				seg(dashed, x0 + (x1 - x0) * s / len, y0 + (y1 - y0) * s / len, x0 + (x1 - x0) * e / len, y0 + (y1 - y0) * e / len);
			}
		};
		game.predictedPaths().forEach(function (p) {
			var i;
			for (i = 0; i + 3 < p.solid.length; i += 2) seg(solid, p.solid[i], p.solid[i + 1], p.solid[i + 2], p.solid[i + 3]);
			for (i = 0; i + 3 < p.dashed.length; i += 2) dash(p.dashed[i], p.dashed[i + 1], p.dashed[i + 2], p.dashed[i + 3]);
		});
		if (solid.length) add([0.45, 1, 0.85, 1], solid);
		if (dashed.length) add([0.45, 1, 0.85, 1], dashed);
	},

	// world point to CSS pixels on the canvas, or null behind the camera
	_toScreen: function (VP, p) {
		var x = VP[0] * p[0] + VP[1] * p[1] + VP[2] * p[2] + VP[3];
		var y = VP[4] * p[0] + VP[5] * p[1] + VP[6] * p[2] + VP[7];
		var w = VP[12] * p[0] + VP[13] * p[1] + VP[14] * p[2] + VP[15];
		if (w <= 1e-6) return null;
		var r = gl.canvas.getBoundingClientRect();
		return [r.left + (x / w + 1) / 2 * r.width, r.top + (1 - y / w) / 2 * r.height];
	},

	_labels: function (VP) {
		var box = document.getElementById("lab-labels");
		if (!box) return;
		var a = setup.globalsLight.a_pos, T = lightCtl.toLight();
		var items = [
			["X", [0.66, 0, 0], "#ff5a5a"], ["Y", [0, 0.66, 0], "#5aff5a"], ["Z", [0, 0, 0.66], "#6a9cff"],
			["light", [T[0] * 1.2, T[1] * 1.2, 0.15 + T[2] * 1.2], "#ffd84d"], ["lamp", [a[0], a[1], a[2] + 0.09], "#ffffc0"],
		];
		var self = this, html = "";
		items.forEach(function (it) {
			var s = self._toScreen(VP, it[1]);
			if (s) html += '<span style="left:' + s[0].toFixed(0) + 'px;top:' + s[1].toFixed(0) + 'px;color:' + it[2] + '">' + it[0] + '</span>';
		});
		box.innerHTML = html;
	},

	// drawn at the end of every frame while the lab is on
	draw: function (VP) {
		if (!this.on) return;
		var V = space.getView(), P = space.getProjection();
		this._updatePanel(V, P, VP);
		this._updateGraphPanel();
		var groups = this._segments(V);
		var prog = setup.shaders.justColor;
		var pts = [];
		groups.forEach(function (g) { g.first = pts.length / 3; pts.push.apply(pts, g.pts); g.count = g.pts.length / 3; });
		if (!this._buffer) this._buffer = gl.createBuffer();
		gl.useProgram(prog.program);
		gl.bindVertexArray(null);
		gl.bindBuffer(gl.ARRAY_BUFFER, this._buffer);
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pts), gl.DYNAMIC_DRAW);
		var loc = gl.getAttribLocation(prog.program, "a_position");
		gl.enableVertexAttribArray(loc);
		gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
		gl.uniformMatrix4fv(gl.getUniformLocation(prog.program, "u_matrix"), false, utils.transposeMatrix(VP));
		var uColor = gl.getUniformLocation(prog.program, "u_color");
		// gizmos stay visible through the scene
		gl.disable(gl.DEPTH_TEST);
		groups.forEach(function (g) {
			gl.uniform4fv(uColor, g.color);
			gl.drawArrays(gl.LINES, g.first, g.count);
		});
		gl.enable(gl.DEPTH_TEST);
		gl.disableVertexAttribArray(loc);
		this._labels(VP);
	},
};

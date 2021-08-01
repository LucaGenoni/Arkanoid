// Scene graph: every node keeps a local transform relative to its parent
// (translation, rotation in degrees applied Z * Y * X, scale) and
// world = parent.world x local, row-major like utils. A node is recomputed
// only after it, or one of its ancestors, changed.
class Node {
	constructor(name) {
		this.name = name;
		this.t = [0, 0, 0];
		this.r = [0, 0, 0];
		this.s = [1, 1, 1];
		this.parent = null;
		this.children = [];
		this._local = utils.identityMatrix();
		this._world = utils.identityMatrix();
		this._dirty = true;
	}

	add(child) {
		if (child.parent) child.parent.remove(child);
		child.parent = this;
		this.children.push(child);
		child.markDirty();
		return child;
	}

	remove(child) {
		var i = this.children.indexOf(child);
		if (i >= 0) this.children.splice(i, 1);
		child.parent = null;
	}

	// replaces the children with the given list (used for blocks and power-ups,
	// which the game removes from its own arrays)
	setChildren(list) {
		var self = this;
		this.children.forEach(function (c) { if (list.indexOf(c) < 0) c.parent = null; });
		this.children = list.slice();
		list.forEach(function (c) {
			if (c.parent !== self) { c.parent = self; c.markDirty(); }
		});
	}

	setT(x, y, z) { return this._set(this.t, x, y, z); }
	setR(x, y, z) { return this._set(this.r, x, y, z); }
	setS(x, y, z) { return this._set(this.s, x, y, z); }

	_set(v, x, y, z) {
		if (v[0] !== x || v[1] !== y || v[2] !== z) {
			v[0] = x; v[1] = y; v[2] = z;
			this.markDirty();
		}
		return this;
	}

	markDirty() {
		if (this._dirty) return;
		this._dirty = true;
		for (var i = 0; i < this.children.length; i++) this.children[i].markDirty();
	}

	// T * Rz * Ry * Rx * S
	getLocal() {
		var m = utils.MakeTranslateMatrix(this.t[0], this.t[1], this.t[2]);
		if (this.r[2] !== 0) m = utils.multiplyMatrices(m, utils.MakeRotateZMatrix(this.r[2]));
		if (this.r[1] !== 0) m = utils.multiplyMatrices(m, utils.MakeRotateYMatrix(this.r[1]));
		if (this.r[0] !== 0) m = utils.multiplyMatrices(m, utils.MakeRotateXMatrix(this.r[0]));
		if (this.s[0] !== 1 || this.s[1] !== 1 || this.s[2] !== 1)
			m = utils.multiplyMatrices(m, utils.MakeScaleNuMatrix(this.s[0], this.s[1], this.s[2]));
		return m;
	}

	getWorld() {
		if (this._dirty || (this.parent && this.parent._dirty)) {
			this._local = this.getLocal();
			this._world = this.parent ? utils.multiplyMatrices(this.parent.getWorld(), this._local) : this._local;
			this._dirty = false;
		}
		return this._world;
	}

	// position of this node's origin in the space of an ancestor (or in the world)
	positionIn(ancestor) {
		var p = transformPoint(this.getWorld(), [0, 0, 0]);
		if (!ancestor) return p;
		return transformPoint(utils.invertMatrix(ancestor.getWorld()), p);
	}

	// depth-first visit: fn(node, depth)
	traverse(fn, depth) {
		depth = depth || 0;
		fn(this, depth);
		for (var i = 0; i < this.children.length; i++) this.children[i].traverse(fn, depth + 1);
	}
}

// row-major matrix times the point (x, y, z, 1)
function transformPoint(M, p) {
	return [
		M[0] * p[0] + M[1] * p[1] + M[2] * p[2] + M[3],
		M[4] * p[0] + M[5] * p[1] + M[6] * p[2] + M[7],
		M[8] * p[0] + M[9] * p[1] + M[10] * p[2] + M[11],
	];
}

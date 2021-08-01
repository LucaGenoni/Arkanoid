var space = {
	_w: window.innerWidth,
	_h: window.innerHeight,
	// aspect ratio of the canvas as it is displayed, updated every frame
	_a: window.innerWidth/window.innerHeight,
	// narrower than this, the vertical fov widens so the field stays fully in view
	_minAspect: 1.2,
	_n: 0.5,
	_f: 4,

	_fovy: 98,
	_pos_cam: [0, -1, .9],
	_elev: 36,
	_ang: 0,

	_type: "Perspective 2",
	_init:true,
	// camera keys: see lib/controls.js
	getParallel() {
		return utils.MakeParallel(this._w, this._a, this._n, this._f)
	},
	getPerspective() {
		var fovy = this._fovy;
		if (this._a < this._minAspect) {
			// keep the horizontal field of a 1.2 screen: widen the vertical one
			var halfTan = Math.tan(utils.degToRad(fovy / 2)) * this._minAspect / this._a;
			fovy = 2 * Math.atan(halfTan) * 180 / Math.PI;
		}
		return utils.MakePerspective(fovy, this._a, this._n, this._f)
	},
	// clip-space size of one world unit at unit depth, for camera-facing quads
	getProjScale() {
		if (this._type.indexOf("Perspective") !== 0) return [1, 1];
		var P = this.getPerspective();
		return [P[0], P[5]];
	},
	getView() {
		return utils.MakeView(this._pos_cam[0], this._pos_cam[1], this._pos_cam[2], this._elev, this._ang)
	},
	getVP(){
		space._resizeCanvas(gl);
		// device pixels, so the image is sharp on HiDPI screens
		twgl.resizeCanvasToDisplaySize(gl.canvas, window.devicePixelRatio || 1);
		gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
		switch (this._type) {
			case "Parallel":
				return utils.identityMatrix();
			case "Perspective 1":
				if(this._init) {
					this.setParams(0.4,4,98,[0, -1, .9],36,0);
					this._init = false;
				}
				return utils.multiplyMatrices(this.getPerspective(), this.getView());
			case "Perspective 2":
				if(this._init) {
					this.setParams(1,79,27,[0, -3, 3],44,0);
					this._init = false;
				}
				return utils.multiplyMatrices(this.getPerspective(), this.getView());
			default:
				return utils.identityMatrix();
		}
	}, 
	
	setParams(n,f,fovy,cam_pos,elev,ang){
		this._n = n;
		this._f = f;
		this._fovy = fovy;
		this._pos_cam = cam_pos;
		this._elev = elev;
		this._ang = ang;
		if (typeof refreshPanel === "function") refreshPanel();
	},

	_resizeCanvas: function(gl){
		var width, height;
		//retrieve size of canvas      
		width  = window.innerWidth;
		height = window.innerHeight;
		// the canvas is sized in CSS pixels; its drawing buffer follows in getVP
		if (this._w  !== width || this._h !== height) {
			gl.canvas.style.width = width + "px";
			gl.canvas.style.height = height + "px";
			this._w = width;
			this._h = height;
		}
		// aspect of the canvas as displayed (CSS rules may change its size)
		var cw = gl.canvas.clientWidth, ch = gl.canvas.clientHeight;
		if (cw > 0 && ch > 0) this._a = cw / ch;
	},
};
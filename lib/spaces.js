// drawing buffer pixels per CSS pixel, at most (see getVP)
var MAX_PIXEL_RATIO = 2;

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
	// half-width of the view volume of the parallel camera, in world units
	_halfW: 1.3,
	// parallel projection: the box always holds the field, whatever the window shape
	getParallel() {
		// half-height needed by the field seen from the camera elevation, plus a margin
		var needH = 1.15;
		var w = Math.max(this._halfW, needH * this._a);
		return utils.MakeParallel(w, this._a, this._n, this._f)
	},
	// projection of the current camera type
	getProjection() {
		return this.framed(this._type === "Parallel" ? this.getParallel() : this.getPerspective());
	},
	// A phone held upright sees the whole width of the field and has room to spare above and below it: the
	// image moves down (a lens shift: the projection stays the same, only its centre moves), so the field
	// sits in the lower part of the screen, the bar within reach of the thumb and the HUD over the sky.
	// Nothing changes for screens at least as wide as they are tall.
	_portraitShift: 0.34,
	framed(P) {
		var k = Math.min(Math.max((1 - this._a) / 0.55, 0), 1);
		if (k === 0) return P;
		var s = this._portraitShift * k, Q = P.slice();
		// row-major: clip y -= s * clip w
		for (var i = 0; i < 4; i++) Q[4 + i] -= s * P[12 + i];
		return Q;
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
		// same formula for both: a parallel projection keeps w = 1
		var P = this.getProjection();
		return [P[0], P[5]];
	},
	getView() {
		return utils.MakeView(this._pos_cam[0], this._pos_cam[1], this._pos_cam[2], this._elev, this._ang)
	},
	getVP(){
		space._resizeCanvas(gl);
		// device pixels, so the image is sharp on HiDPI screens, but at most 2 per CSS pixel: a phone at 3
		// would need more than twice the memory (MSAA, bloom) for a difference nobody sees
		twgl.resizeCanvasToDisplaySize(gl.canvas, Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
		gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
		switch (this._type) {
			case "Parallel":
				if(this._init) {
					// oblique view from the front, like the perspective cameras, without foreshortening
					this.setParams(0.5,7,this._fovy,[0, -1.6, 2.77],30,0);
					this._init = false;
				}
				return utils.multiplyMatrices(this.framed(this.getParallel()), this.getView());
			case "Perspective 1":
				if(this._init) {
					this.setParams(0.4,4,98,[0, -1, .9],36,0);
					this._init = false;
				}
				return utils.multiplyMatrices(this.framed(this.getPerspective()), this.getView());
			case "Perspective 2":
				if(this._init) {
					this.setParams(1,79,27,[0, -3, 3],44,0);
					this._init = false;
				}
				return utils.multiplyMatrices(this.framed(this.getPerspective()), this.getView());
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
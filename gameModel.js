// fixed simulation step (seconds) and the share of a 60 Hz frame it covers
const SIM_STEP = 1 / 120;
const STEP_SCALE = SIM_STEP * 60;
// longest frame time fed to the simulation (seconds)
const MAX_FRAME_TIME = 0.1;
// length of a day/night cycle (seconds of play)
const DAY_LENGTH = 60;
// single pending animation frame shared by every game instance
var arkanoidFrame = null;
// power-up effects last this many seconds of play
const POWERUP_SECONDS = 12;
// drawn half height of the blocks: low slabs, so their front faces do not dominate
const BLOCK_HEIGHT = 0.045;
// the gap between blocks is part of the level grid: Levels.GRID.gap in lib/levels.js
// falling power-up capsule, half extents: its own size, whatever block it came from
const POWERUP_SIZE = [0.055, 0.026, 0.026];
// new level: the formation comes down from this high in this many seconds
const TRANSITION_TIME = 1.0;
const TRANSITION_DROP = 1.4;
// arena reactions: the Scene node tilts on block hits and shakes on a lost life
// (only the drawing moves: collisions live in the Field space). Toggled with R.
var arenaReactions = true;
const TILT_MAX = 2.5;        // degrees
const TILT_KICK = 22;        // degrees per second added by a hit at base speed
const TILT_SPRING = 60;      // stiffness (1/s^2)
const TILT_DAMPING = 7;      // (1/s)
const SHAKE_TIME = 0.35;     // seconds
const SHAKE_SIZE = 0.025;    // field units
// ball trail: positions kept, one every two simulation steps
const TRAIL_LENGTH = 12;
// how fast the bar changes width (world units per second): about 0.2 s for a power-up
const BAR_RESIZE_SPEED = 1.2;
// set to true to log collisions and corrections
var DEBUG = false;
function debugLog() {
	if (DEBUG) console.log.apply(console, arguments);
}

class Arkanoid {
	constructor(levelIndex,velocityBall,velocityBar) {
		console.log("Preparing the game...");
		this.velocityBall = velocityBall ? velocityBall:0.025;
		this.velocityBar = velocityBar ? velocityBar:0.05;
		this.previousState = "Pause";
		this.state = "Starting";
		this.ballAngle = 90;

		this.totalBlocks = 0;
		this.score = 0;
		this.lives = 3;
		this.pity = 0;
		// seconds spent in "Playing": pauses and the aiming phase do not count
		this.playTime = 0;
		// running power-up effects: parameter -> simulation steps left
		this.effects = {};
		// keys held down, so releasing one direction keeps the other
		this.held = { left: false, right: false, up: false, down: false };
		// field x the finger asks the bar to reach (null: no touch), see lib/touch.js
		this.touchBarX = null;
		this.touchSteer = null;

		this.powerUpVelocity = 0.005;

	
		// CREATE SHADERS
		
		// this.programInfo = twgl.createProgramInfo(gl, [vs, fs]);
		// this.programInfoBLOCK = twgl.createProgramInfo(gl, [vsBLOCK, fsBLOCK]);
		// twgl.setAttributePrefix("a_");

		var dimensions, coordinate, uniform, newObj, name, uv, geometry;

		// CREATE BAR
		dimensions = [0.2, 0.03, 0.04];
		coordinate = [0, -1+dimensions[1], 0];
		uniform = {
			u_color: hexRgb(currentTheme().bar.body, 1), // collision shape, not drawn: barParts are
			u_world: [],
			u_diffuseTexture: {
				texture: setup.textures.diffuseBar,
				sampler: setup.samplers.nearest,
			},
			u_normalTexture: {
				texture: setup.textures.normalBar,
				sampler: setup.samplers.nearest,
			}
		};
		newObj = setup.newObject("Bar",coordinate,dimensions,uniform, setup.shaders.lightTextureNormal, setup.geometries.bar);
		newObj.move = 0;
		newObj.updateLocal = function () {
			this.uniforms.u_world = utils.multiplyMatrices(
				utils.MakeTranslateMatrix(this.center[0], this.center[1], 0),
				utils.MakeScaleNuMatrix(this.dimensions[0], this.dimensions[1], this.dimensions[2])
			)
		};
		this.bar = newObj;
		// values restored after a lost life and when a power-up expires
		this.baseVelocityBall = this.velocityBall;
		this.baseBarWidth = dimensions[0];
		this.baseBarY = coordinate[1];
		this.barTargetWidth = dimensions[0];
		this.trail = [];
		this.trailTick = 0;

		// what is drawn of the bar: a body that stretches, a glowing stripe on it and two
		// rounded ends of fixed size, so a power-up never stretches the ends
		var bar = this.bar;
		// sizes and offsets of the parts come from the scene graph (syncScene)
		var barPart = function (name, role, emissive, geometry) {
			var o = setup.newObject(name, bar.center, bar.dimensions, {
				u_color: hexRgb(currentTheme().bar[role], 1), u_world: [], u_effect: [0, 0, 0], u_emissive: emissive, u_lampWeight: 0,
				u_diffuseTexture: { texture: setup.textures.white, sampler: setup.samplers.nearest },
				u_normalTexture: { texture: setup.textures.flatNormal, sampler: setup.samplers.nearest },
			}, setup.shaders.lightTextureNormal, geometry);
			o.updateLocal = function () { this.uniforms.u_world = this.node.getWorld(); };
			o.colorRole = role;
			return o;
		};
		this.barParts = [
			barPart("Bar body", "body", 0.08, setup.geometries.cube),
			barPart("Bar stripe", "stripe", 1.2, setup.geometries.cube),
			barPart("Bar left end", "ends", 0.5, setup.geometries.halfCylinder),
			barPart("Bar right end", "ends", 0.5, setup.geometries.halfCylinder),
		];



		// CREATE EDGES
		this.sponde = [];
		for (x = 0; x < 3; x++) {
			geometry = setup.geometries.panel;
			switch (x) {
				case 0:
					name = "LEFT Barrier";
					coordinate = [-1, 0, -.1];
					dimensions = [1, 0.01, 0.5];

					//uniforms for LEFT Barrier
					uniform = {
						u_color: [1,1,1,1],
						u_world: utils.multiplyMatrices(
							utils.MakeTranslateMatrix(coordinate[0], coordinate[1], coordinate[2]),
							utils.multiplyMatrices(utils.MakeRotateZMatrix(90),
								utils.MakeScaleNuMatrix(dimensions[0], dimensions[1], dimensions[2]))
						),
						u_diffuseTexture: { texture: setup.textures.wallDiffuse, sampler: setup.samplers.nearest },
						u_normalTexture: { texture: setup.textures.flatNormal, sampler: setup.samplers.nearest },
						u_glowTexture: { texture: setup.textures.wallGlow, sampler: setup.samplers.nearest },
						u_glow: 1.0,
					};
					// create barriers
					dimensions = [dimensions[1], dimensions[0], dimensions[2]]; //updated dimensions after the transformations
					newObj = setup.newObject(name,coordinate,dimensions,uniform, setup.shaders.lightTextureNormal, geometry );
					break;
				case 1:
					name = "TOP Barrier";
					coordinate = [0, 1, -.1];
					dimensions = [1, 0.01, 0.5];
					
					//uniforms for TOP Barrier 
					uniform = {
						u_color: [1,1,1,1],
						u_world: utils.multiplyMatrices(
							utils.MakeTranslateMatrix(coordinate[0], coordinate[1], coordinate[2]),
							utils.MakeScaleNuMatrix(dimensions[0], dimensions[1], dimensions[2])
						),
						u_diffuseTexture: { texture: setup.textures.wallDiffuse, sampler: setup.samplers.nearest },
						u_normalTexture: { texture: setup.textures.flatNormal, sampler: setup.samplers.nearest },
						u_glowTexture: { texture: setup.textures.wallGlow, sampler: setup.samplers.nearest },
						u_glow: 1.0,
					};
					// create barriers; the drawn plane sits at y = 1 + 0.01,
					// so the collision box is centred one thickness higher
					newObj = setup.newObject(name,[coordinate[0], coordinate[1] + 2 * dimensions[1], coordinate[2]],dimensions,uniform, setup.shaders.lightTextureNormal, geometry );
					break;
				case 2:
					name = "RIGHT Barrier";
					coordinate = [1, 0, -.1];
					dimensions = [1, 0.01, 0.5];
					
					//uniforms for RIGHT Barrier
					uniform = {
						u_color: [1,1,1,1],
						u_world: utils.multiplyMatrices(
							utils.MakeTranslateMatrix(coordinate[0], coordinate[1], coordinate[2]),
							utils.multiplyMatrices(utils.MakeRotateZMatrix(-90),
								utils.MakeScaleNuMatrix(dimensions[0], dimensions[1], dimensions[2]))
						),
						u_diffuseTexture: { texture: setup.textures.wallDiffuse, sampler: setup.samplers.nearest },
						u_normalTexture: { texture: setup.textures.flatNormal, sampler: setup.samplers.nearest },
						u_glowTexture: { texture: setup.textures.wallGlow, sampler: setup.samplers.nearest },
						u_glow: 1.0,
					};
					// create barriers
					dimensions = [dimensions[1], dimensions[0], dimensions[2]]; //updated dimensions after the transformations
					newObj = setup.newObject(name,coordinate,dimensions,uniform, setup.shaders.lightTextureNormal, geometry );
					break;
				default:
					break;
			}
			this.sponde.push(newObj);
		}

		// CREATE BALL
		dimensions = 0.025;
		coordinate = [0.0, this.bar.center[1] + dimensions + this.bar.dimensions[1]];
		uniform = {
			u_color: hexRgb(currentTheme().ball.core, 1),
			u_world: [],
		};
		newObj = setup.newObject("Ball",coordinate,dimensions,uniform, setup.shaders.justColor, setup.geometries.sphere );
		newObj.radius = dimensions;
		newObj.direction = [Math.cos(utils.degToRad(this.ballAngle)), Math.sin(utils.degToRad(this.ballAngle)), 0];
		newObj.updateLocal = function() {
			this.uniforms.u_world = game.scene.ballMesh.getWorld();
		};
		this.ball = newObj;


		// CREATE ARROW
		coordinate = this.ball.center;
		dimensions = [0.2,0.01,0.01];
		uniform = {
			u_color: hexRgb(currentTheme().ball.aim, 1), // old aim spindle, not drawn: glows() draws the aim
			u_world: utils.multiplyMatrices(utils.multiplyMatrices(utils.multiplyMatrices(
				utils.MakeTranslateMatrix(this.ball.center[0], this.ball.center[1], 0),
				utils.MakeRotateZMatrix(this.ballAngle)),
				utils.MakeTranslateMatrix(dimensions[0], 0, 0)),
				utils.MakeScaleNuMatrix(dimensions[0], dimensions[1], dimensions[2])
			),
		};
		newObj = setup.newObject("Arrow",function () { return game.ball.center;},dimensions,uniform, setup.shaders.justColor, setup.geometries.sphere );
		newObj.updateLocal = function () {
			this.uniforms.u_world = utils.multiplyMatrices(utils.multiplyMatrices(utils.multiplyMatrices(
				utils.MakeTranslateMatrix(game.ball.center[0], game.ball.center[1], 0),
				utils.MakeRotateZMatrix(game.ballAngle)),
				utils.MakeTranslateMatrix(this.dimensions[0], 0, 0)),
				utils.MakeScaleNuMatrix(this.dimensions[0], this.dimensions[1], this.dimensions[2])
			)
		};
		this.arrow = newObj;

		// CREATE BLOCKS (from lib/levels.js) AND INITIALIZE POWERUPS LIST
		this.levelIndex = levelIndex || 0;
		this.formationOffset = 0;
		this.block = [];
		this.powerup = [];
		this.createBlocks(Levels.LEVELS[this.levelIndex]);
		this.showLevel();
		this.totalBlocks = this.block.length;
		// create attributes for collision detection
		this.updateSpigoliObject(this.bar);
		for (x = 0; x < this.block.length; x++) this.updateSpigoliObject(this.block[x]);
		for (x = 0; x < this.sponde.length; x++) this.updateSpigoliObject(this.sponde[x]);
		this.fx = { tiltX: 0, tiltY: 0, vX: 0, vY: 0, shake: 0, offX: 0, offY: 0 };
		this.buildScene();
	}

	// blocks of a level, with the fixed size given by lib/levels.js
	createBlocks(level) {
		var out = Levels.layout(level);
		var self = this;
		out.blocks.forEach(function (cell) {
			var color = Arkanoid.blockColor(cell.typeBlock, cell.colourRow);
			var dimensions = [cell.hx, cell.hy, BLOCK_HEIGHT];
			var uniform = {
				u_color: color,
				u_world: utils.multiplyMatrices(
					utils.MakeTranslateMatrix(cell.cx, cell.cy, 0),
					utils.MakeScaleNuMatrix(dimensions[0], dimensions[1], dimensions[2])
				),
				u_diffuseTexture: { texture: setup.textures.blockDiffuse, sampler: setup.samplers.nearest },
				u_normalTexture: { texture: setup.textures.blockNormal, sampler: setup.samplers.nearest },
				u_glowTexture: { texture: setup.textures.blockGlow, sampler: setup.samplers.nearest },
				u_glowColor: color,
				u_glow: 0.6,
			};
			var b = setup.newObject("Block " + self.block.length, [cell.cx, cell.cy, 0], dimensions, uniform, setup.shaders.lightTextureNormal, setup.geometries.cube);
			b.hasPowerUp = self.willHavePowerUp();
			b.typeBlock = cell.typeBlock;
			b.row = cell.colourRow;
			b.hits = cell.hits;
			b.powerUpType = Math.floor(4 * Math.random()) + 1; //identifies the upgrade (possible values: 1, 2, 3, 4)
			self.updateSpigoliObject(b);
			self.block.push(b);
		});
	}

	// one scene graph node per block, below the formation
	addBlockNodes() {
		var formation = this.scene.formation;
		this.block.forEach(function (b) {
			if (b.node) return;
			b.node = formation.add(new Node(b.name))
				.setT(b.center[0], b.center[1], 0)
				.setS(b.dimensions[0], b.dimensions[1], BLOCK_HEIGHT);
		});
	}

	showLevel() {
		var lv = Levels.LEVELS[this.levelIndex];
		$(".ui-level").text("Level " + (this.levelIndex + 1) + "/" + Levels.LEVELS.length + " · " + lv.name);
	}

	// cleared a level that is not the last: keep score and lives, bring the next one down
	startNextLevel() {
		this.levelIndex += 1;
		this.powerup = [];
		this.effects = {};
		this.velocityBall = this.baseVelocityBall;
		this.setBarWidth(this.baseBarWidth, true);
		this.trail.length = 0;
		this.ballAngle = 90;
		this.ball.center = [this.bar.center[0], this.bar.center[1] + this.ball.radius + this.bar.dimensions[1]];
		this.ball.direction = [0, 1, 0];
		this.arrow.updateLocal();
		this.createBlocks(Levels.LEVELS[this.levelIndex]);
		this.totalBlocks += this.block.length;
		this.addBlockNodes();
		this.transitionTime = 0;
		this.formationOffset = TRANSITION_DROP;
		this.showLevel();
		this.changeState("Transition");
	}

	// the new formation comes down; the bar can already move and aim
	stepTransition() {
		game.stepStarting();
		game.transitionTime += SIM_STEP;
		var k = Math.min(game.transitionTime / TRANSITION_TIME, 1);
		var ease = 1 - Math.pow(1 - k, 3);
		game.formationOffset = TRANSITION_DROP * (1 - ease);
		if (k >= 1) {
			game.formationOffset = 0;
			game.syncScene();
			game.syncCollisions();
			game.changeState("Starting");
		}
	}

	// a hit tilts the arena away from where the ball was going, stronger when faster
	kickArena(dir, strength) {
		if (!arenaReactions) return;
		var k = TILT_KICK * strength * (this.velocityBall / this.baseVelocityBall);
		this.fx.vX -= dir[1] * k;
		this.fx.vY += dir[0] * k;
	}

	shakeArena() {
		if (arenaReactions) this.fx.shake = SHAKE_TIME;
	}

	// damped spring back to rest, one simulation step
	stepArena() {
		var f = this.fx, dt = SIM_STEP;
		f.vX += (-TILT_SPRING * f.tiltX - TILT_DAMPING * f.vX) * dt;
		f.vY += (-TILT_SPRING * f.tiltY - TILT_DAMPING * f.vY) * dt;
		f.tiltX = clampTo(f.tiltX + f.vX * dt, -TILT_MAX, TILT_MAX);
		f.tiltY = clampTo(f.tiltY + f.vY * dt, -TILT_MAX, TILT_MAX);
		if (f.shake > 0) {
			f.shake = Math.max(0, f.shake - dt);
			var a = SHAKE_SIZE * f.shake / SHAKE_TIME;
			f.offX = (Math.random() * 2 - 1) * a;
			f.offY = (Math.random() * 2 - 1) * a;
		} else {
			f.offX = 0;
			f.offY = 0;
		}
		if (!arenaReactions) { f.tiltX = f.tiltY = f.vX = f.vY = f.offX = f.offY = f.shake = 0; }
	}

	// SCENE GRAPH
	// Scene -> Arena (floor, walls) and Field (formation of blocks, power-ups, bar, ball).
	// The game logic keeps positions in the space of the Field node; the graph turns them
	// into world matrices, so moving the Field or the Scene moves everything below.
	buildScene() {
		var sc = {};
		sc.root = new Node("Scene");
		sc.arena = sc.root.add(new Node("Arena"));
		sc.floor = sc.arena.add(new Node("Floor")).setT(0, 0, -0.105).setS(12, 12, 1);
		sc.walls = sc.arena.add(new Node("Walls"));
		// drawn placement of the walls (the collision boxes stay those of the game)
		var wallPose = { "LEFT Barrier": [-1, 0, 90], "TOP Barrier": [0, 1, 0], "RIGHT Barrier": [1, 0, -90] };
		this.sponde.forEach(function (w) {
			var p = wallPose[w.name];
			w.node = sc.walls.add(new Node(w.name)).setT(p[0], p[1], -0.1).setR(0, 0, p[2]).setS(1, 0.01, 0.5);
		});
		sc.field = sc.root.add(new Node("Field"));
		sc.formation = sc.field.add(new Node("Formation"));
		sc.powerups = sc.field.add(new Node("Power-ups"));
		sc.bar = sc.field.add(new Node("Bar"));
		this.barParts.forEach(function (p) { p.node = sc.bar.add(new Node(p.name)); });
		sc.ball = sc.field.add(new Node("Ball"));
		sc.ballMesh = sc.ball.add(new Node("Ball mesh"));
		sc.halo = sc.ball.add(new Node("Halo"));
		// the trail points are stored in field space: this node undoes the ball offset
		sc.trail = sc.ball.add(new Node("Trail"));
		this.scene = sc;
		this.addBlockNodes();
		this.syncScene();
		this.syncCollisions();
	}

	// collision boxes of the blocks from their position in the Field space
	syncCollisions() {
		var field = this.scene.field;
		for (var i = 0; i < this.block.length; i++) {
			var b = this.block[i];
			var p = b.node.positionIn(field);
			b.center = [p[0], p[1], 0];
			this.updateSpigoliObject(b);
		}
	}

	// copies the game state (bar, ball, power-ups, surviving blocks) into the graph
	syncScene() {
		var sc = this.scene, bar = this.bar, ball = this.ball, fx = this.fx;
		sc.root.setT(fx.offX, fx.offY, 0).setR(fx.tiltX, fx.tiltY, 0);
		sc.formation.setT(0, this.formationOffset, 0)
			.setChildren(this.block.map(function (b) { return b.node; }));
		var inner = Math.max(bar.dimensions[0] - bar.dimensions[1], 0.001);
		var h = bar.dimensions[1], d = bar.dimensions[2];
		sc.bar.setT(bar.center[0], bar.center[1], 0);
		var parts = this.barParts;
		parts[0].node.setS(inner, h, d);
		parts[1].node.setS(inner, h * 0.3, d * 1.08);
		parts[2].node.setT(-inner, 0, 0).setS(h, h, d);
		parts[3].node.setT(inner, 0, 0).setR(0, 0, 180).setS(h, h, d);
		sc.ball.setT(ball.center[0], ball.center[1], 0);
		sc.ballMesh.setS(ball.radius, ball.radius, ball.radius);
		sc.trail.setT(-ball.center[0], -ball.center[1], 0);
		// power-ups spin while falling
		var now = performance.now() / 1000;
		this.powerup.forEach(function (p) {
			if (!p.node) p.node = new Node(p.name);
			p.node.setT(p.center[0], p.center[1], 0).setR(0, 30 * Math.sin(2 * now), 0)
				.setS(p.dimensions[0], p.dimensions[1], p.dimensions[2]);
		});
		sc.powerups.setChildren(this.powerup.map(function (p) { return p.node; }));
	}

	
	 keyDown(e) {
		switch (e.code) {
			// starting position bar to right
			case "Escape":
				if (!game.isOver()) game.changeState("Pause");
				break;
			// position bar
			case "ArrowLeft":
				game.held.left = true;
				break;
			case "ArrowRight":
				game.held.right = true;
				break;
			// starting direction ball + counter-clockwise, - clockwise
			case "ArrowUp":
				game.held.up = true;
				break;
			case "ArrowDown":
				game.held.down = true;
				break;
			// start game
			case "Space":
				if (game.state === "Starting") game.changeState("Playing")
				break;
        }
		game.updateMoves();
	}
    keyUp(e) {
		switch (e.code) {
			// position bar 
			case "ArrowLeft":
				this.held.left = false;
				break;
			case "ArrowRight":
				this.held.right = false;
				break;
			case "ArrowUp":
				this.held.up = false;
				break;
			case "ArrowDown":
				this.held.down = false;
				break;
			default:
				break;
        }
		this.updateMoves();
    }

	updateMoves() {
		this.bar.move = (this.held.right ? 1 : 0) - (this.held.left ? 1 : 0);
		this.arrow.move = (this.held.up ? 1 : 0) - (this.held.down ? 1 : 0);
	}

	// touch: the bar chases the finger at the keyboard speed at most,
	// slowing down on the last step so it stops exactly under the finger
	applyTouch() {
		// hold mode: the finger gives the speed directly (-1..1)
		if (game.touchSteer !== null && game.touchSteer !== undefined) {
			game.bar.move = game.touchSteer;
			return;
		}
		if (game.touchBarX === null) return;
		var step = game.velocityBar * STEP_SCALE;
		var m = (game.touchBarX - game.bar.center[0]) / step;
		game.bar.move = Math.max(-1, Math.min(1, m));
	}

	// the window lost the focus: forget the keys held down
	releaseKeys() {
		this.held = { left: false, right: false, up: false, down: false };
		this.updateMoves();
	}

	isOver() {
		return this.state === "Won" || this.state === "Lost";
	}

	changeState(newState) {
		if (newState === "Pause" && this.state === "Pause") return;
		this.previousState = this.state;
		this.state = newState;
		// the controls hint is shown only while aiming
		$("#hint").toggle(newState === "Starting");
	}
	
	pause(){
		this.changeState("Pause");
	}

	resume() {
		// only a paused game can resume (a second click, or a finished game, does nothing)
		if (this.state !== "Pause") return;
		this.changeState(this.previousState);
		this.play();
	}

	// The game logic runs at a fixed rate, independent of the monitor refresh rate.
	// Speeds are tuned per 60 Hz frame: each step covers half of that movement,
	// two steps per 1/60 s, so the ball has fewer chances to skip through a block.
	schedule() {
		if (arkanoidFrame !== null) cancelAnimationFrame(arkanoidFrame);
		arkanoidFrame = requestAnimationFrame(function (t) {
			arkanoidFrame = null;
			game.play(t);
		});
	}

	play(time) {
		//this function must work with globals
		if (time === undefined) {
			// direct call (start, resume, new life): restart the clock and wait for the next frame
			game.lastTime = null;
			game.accumulator = 0;
			game.schedule();
			return;
		}
		if (game.lastTime === null) game.lastTime = time;
		// cap the elapsed time so a hidden tab does not fast-forward the game
		game.accumulator += Math.min((time - game.lastTime) / 1000, MAX_FRAME_TIME);
		game.lastTime = time;

		var VP;
		switch (game.state) {
			case "Starting":
				while (game.accumulator >= SIM_STEP && game.state === "Starting") {
					game.stepStarting();
					game.accumulator -= SIM_STEP;
				}
				VP = space.getVP();
				game.drawGame(VP);
				break;
			case "Playing":
				while (game.accumulator >= SIM_STEP && game.state === "Playing") {
					game.accumulator -= SIM_STEP;
					// a lost life restarts the loop by itself
					if (!game.stepPlaying()) return;
				}
				VP = space.getVP();
				game.drawGame(VP);
				break;
			case "Transition":
				while (game.accumulator >= SIM_STEP && game.state === "Transition") {
					game.stepTransition();
					game.accumulator -= SIM_STEP;
				}
				VP = space.getVP();
				game.drawGame(VP);
				break;
			default:
				debugLog("Block refresh");
				break;
		}
	}

	stepLight() {
		if (!setup.sunAuto) return;
		// one full day every DAY_LENGTH seconds of play, at constant speed
		setup.angleLight += 360 / DAY_LENGTH * SIM_STEP;
		if (setup.angleLight > 360) setup.angleLight -= 360;
	}

	stepStarting() {
		game.stepLight();
		game.stepArena();
		game.stepBarWidth();
		game.applyTouch();
		game.trail.length = 0;
		// update position of the bar
		if (game.bar.move !== 0){
			var tempChange = game.bar.center[0] + game.bar.move * game.velocityBar * STEP_SCALE;
			if (tempChange <= -1 + game.bar.dimensions[0]) tempChange = -1 + game.bar.dimensions[0];
			if (tempChange >= 1 - game.bar.dimensions[0]) tempChange = 1 - game.bar.dimensions[0];
			game.bar.center[0] = tempChange;
			game.updateSpigoliObject(game.bar);
			game.ball.center[0] = game.bar.center[0];
			game.arrow.updateLocal();
		}
		if (game.arrow.move !== 0){
			var tempChange = game.ballAngle + game.arrow.move * STEP_SCALE;
			if (20 < tempChange && tempChange < 160) game.ballAngle = tempChange;
			game.arrow.updateLocal();
			game.ball.direction = normalizeVector([Math.cos(utils.degToRad(game.ballAngle)), Math.sin(utils.degToRad(game.ballAngle)), 0]);
		}
	}

	// returns false when the ball is lost
	stepPlaying() {
		var previousBarX = game.bar.center[0];
		game.stepLight();
		game.stepArena();
		game.stepBarWidth();
		game.applyTouch();
		var velocityBall = game.velocityBall * STEP_SCALE;
		// update position of the bar
		// (the old check "bar moving into the ball" read ball0/ball1 before they were set,
		// so it never fired: removed, behaviour unchanged)
		if (game.bar.move !== 0){
			var tempChange = game.bar.center[0] + game.bar.move * game.velocityBar * STEP_SCALE;
			if (tempChange <= -1 + game.bar.dimensions[0]) tempChange = -1 + game.bar.dimensions[0];
			if (tempChange >= 1 - game.bar.dimensions[0]) tempChange = 1 - game.bar.dimensions[0];
			game.bar.center[0] = tempChange;
			game.updateSpigoliObject(game.bar);
		}

		//update position of each rendered power-up and check collisions
		//(backwards, so removing one does not skip the next)
		for (let i = game.powerup.length - 1; i >= 0; i--){
			game.powerup[i].center[1] = game.powerup[i].center[1] - game.powerUpVelocity * STEP_SCALE;
			if (game.powerUpCollision(game.powerup[i]) > 0) game.powerup.splice(i, 1);
			else if (game.powerup[i].center[1] < -1 - game.powerup[i].dimensions[1]) game.powerup.splice(i, 1);
		}

		// move the ball with continuous collisions (lib/physics.js)
		var ball = game.ball, bar = game.bar;
		bar.vx = (bar.center[0] - previousBarX) / SIM_STEP;
		var body = {
			x: ball.center[0], y: ball.center[1],
			dx: ball.direction[0], dy: ball.direction[1],
			r: ball.radius, speed: game.velocityBall * 60,
		};
		var world = {
			walls: game.wallPlanes(),
			blocks: game.block.map(function (b) {
				return { cx: b.center[0], cy: b.center[1], hx: b.dimensions[0], hy: b.dimensions[1] };
			}),
			// the bar is a capsule: a body between two half circles as tall as the bar
			bar: { cx: bar.center[0], cy: bar.center[1], a: Math.max(bar.dimensions[0] - bar.dimensions[1], 0.001), R: bar.dimensions[1], vx: bar.vx },
		};
		var events = Physics.moveBall(body, velocityBall, world);
		ball.center[0] = body.x; ball.center[1] = body.y;
		ball.direction = [body.dx, body.dy, 0];

		// broken blocks, removed from the last so the indices stay valid
		var broken = events.filter(function (e) { return e.type === "block"; })
			.map(function (e) { return e.index; }).sort(function (a, b) { return b - a; });
		broken.forEach(function (i) {
			var b = game.block[i];
			if (b.hasPowerUp) game.preparePowerUp(b.powerUpType, b.center, b.dimensions);
			game.block.splice(i, 1);
			game.updateScore();
		});
		if (broken.length > 0) game.kickArena(ball.direction, Math.min(broken.length, 2));

		// check lost condition
		if (ball.center[1] < -1 - ball.radius*3) {
			game.handleLifeLoss();
			return false;
		}
		game.playTime += SIM_STEP;
		game.stepEffects();
		if (++game.trailTick % 2 === 0) {
			game.trail.unshift([game.ball.center[0], game.ball.center[1]]);
			if (game.trail.length > TRAIL_LENGTH) game.trail.pop();
		}
		return true;
	}

	// power-up timers run only while playing
	stepEffects() {
		for (var name in game.effects) {
			game.effects[name] -= 1;
			if (game.effects[name] > 0) continue;
			delete game.effects[name];
			if (name === "barWidth") game.setBarWidth(game.baseBarWidth);
			else if (name === "ballSpeed") game.velocityBall = game.baseVelocityBall;
		}
	}

	// a new power-up on the same parameter replaces the effect and restarts the timer
	startEffect(name) {
		game.effects[name] = Math.round(POWERUP_SECONDS / SIM_STEP);
	}

	// resize the bar keeping it inside the side walls
	// the bar moves towards the new width in the simulation steps (stepBarWidth);
	// instant is for resets
	setBarWidth(width, instant) {
		game.barTargetWidth = width;
		if (instant) game.applyBarWidth(width);
	}

	applyBarWidth(width) {
		var bar = game.bar;
		bar.dimensions[0] = width;
		bar.center[0] = Math.min(Math.max(bar.center[0], -1 + width), 1 - width);
		game.updateSpigoliObject(bar);
	}

	stepBarWidth() {
		var target = game.barTargetWidth, width = game.bar.dimensions[0];
		if (target === width) return;
		var step = BAR_RESIZE_SPEED * SIM_STEP;
		game.applyBarWidth(Math.abs(target - width) <= step ? target : width + Math.sign(target - width) * step);
	}

	updateSpigoliObject(obj) {
		if (obj) {// check why i need to place it to avoid a BIG FUCKING CRASH!!!!!!!!!!!!!!ASJKFGHASKLGHASIGHAFGB 
			obj.min = [obj.center[0] - obj.dimensions[0], obj.center[1] - obj.dimensions[1], 0];
			obj.max = [obj.center[0] + obj.dimensions[0], obj.center[1] + obj.dimensions[1], 0]
		}
	}
	
	// inner faces of the three walls, from their collision boxes
	wallPlanes() {
		var w = {};
		this.sponde.forEach(function (s) {
			if (s.name === "LEFT Barrier") w.left = s.center[0] + s.dimensions[0];
			else if (s.name === "RIGHT Barrier") w.right = s.center[0] - s.dimensions[0];
			else w.top = s.center[1] - s.dimensions[1];
		});
		return w;
	}

	powerUpCollision(powerUp){
		var xDistance = Math.abs(powerUp.center[0] - game.bar.center[0]) - powerUp.dimensions[0];
		var yDistance = Math.abs(powerUp.center[1] - game.bar.center[1]) - powerUp.dimensions[1];
		
		if (yDistance <= game.bar.dimensions[1]){
			// it may be a collision
			if(xDistance <= game.bar.dimensions[0]){
				game.POWERUPS[powerUp.powerUpType].apply();
				debugLog("You grabbed an upgrade " + powerUp.powerUpType);
				return true;
			}
		}
		return false;
	}
	
	//function to add a power-up to the list of power-up to be renderized
	preparePowerUp(powerUpType, blockCenter, dimensions){
		// own size, independent of the block it came from
		dimensions = POWERUP_SIZE.slice();
		var uniform = {
			u_color: this.POWERUPS[powerUpType].color,
			u_matrix: utils.transposeMatrix(utils.multiplyMatrices(
				utils.MakeTranslateMatrix(blockCenter[0], blockCenter[1], 0),
				utils.MakeScaleNuMatrix(dimensions[0], dimensions[1], dimensions[2])
			)),
			u_diffuseTexture: game.POWERUPS[powerUpType].texture,
			u_normalTexture: game.POWERUPS[powerUpType].normaltexture,
			// white neon outline: tells the power-ups apart from blocks of similar colour in every theme
			u_glowTexture: { texture: setup.textures.blockGlow, sampler: setup.samplers.nearest },
			u_glowColor: [1, 1, 1, 1],
			u_glow: 0.9,
		};
		var newObj = setup.newObject("PowerUP " +powerUpType, blockCenter, dimensions, uniform, setup.shaders.lightTextureNormal, setup.geometries.cube );
		newObj.powerUpType = powerUpType;
		newObj.uniforms.u_effect = [1,1,1]; // decal mode, see the fragment shader
		this.powerup.push(newObj);
	}
	
	drawGame(VP) {
		// the sun turns in the simulation steps (stepLight), here it is only read
		// (only while the user has not set the direction by hand)
		if (setup.sunAuto) setup.updateDayNight();
		gl.clearColor(0, 0, 0, 1);
		gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
		game.syncScene();
		setup.drawBackground(VP, game.scene.floor.getWorld());

		game.block.forEach(e => {
			e.uniforms.u_world = e.node.getWorld();
			e.uniforms.u_matrix = utils.transposeMatrix(utils.multiplyMatrices(VP, e.uniforms.u_world));
			e.uniforms.n_matrix = utils.invertMatrix(utils.transposeMatrix(e.uniforms.u_world));
			e.uniforms.c_eyePos = space._pos_cam;
			e.uniforms = {...e.uniforms,...setup.globalsLight};
		});
		
		// power-ups spin while falling and pulse with their own light
		var now = performance.now() / 1000;
		game.powerup.forEach(p => {
			// power-ups need their own world and normal matrices and the lights,
			// otherwise they are lit with the values left by the last block drawn
			p.uniforms.u_world = p.node.getWorld();
			p.uniforms.u_emissive = 0.45 + 0.3 * Math.sin(6 * now);
			p.uniforms.c_eyePos = space._pos_cam;
			p.uniforms.u_matrix = utils.transposeMatrix(utils.multiplyMatrices(VP, p.uniforms.u_world));
			p.uniforms.n_matrix = utils.invertMatrix(utils.transposeMatrix(p.uniforms.u_world));
			p.uniforms = {...p.uniforms,...setup.globalsLight};
		});
		
		game.sponde.forEach(e => {
			e.uniforms.u_world = e.node.getWorld();
			e.uniforms.c_eyePos = space._pos_cam;
			e.uniforms.n_matrix = utils.invertMatrix(utils.transposeMatrix(e.uniforms.u_world));
			e.uniforms.u_matrix = utils.transposeMatrix(utils.multiplyMatrices(VP, e.uniforms.u_world))
			e.uniforms = {...e.uniforms,...setup.globalsLight};
		});
		
		game.barParts.forEach(p => game.drawSingleObject(VP, p));
		game.drawSingleObject(VP,game.ball);
		twgl.drawObjectList(gl, game.sponde);
		twgl.drawObjectList(gl, game.block);
		twgl.drawObjectList(gl, game.powerup);
		setup.drawGlows(VP, game.glows());
		// lab mode: live matrices and gizmos on top
		if (typeof lab !== "undefined") lab.draw(VP);
		game.schedule();
	}

	// colour of a block from the current theme: special types first, then by row
	static blockColor(typeBlock, row) {
		var b = currentTheme().blocks;
		if (typeBlock === 2) return hexRgb(b.silver, 1);
		if (typeBlock === 3) return hexRgb(b.gold, 1);
		if (typeBlock === 4) return hexRgb(b.special, 1);
		return hexRgb(b.rows[row % b.rows.length], 1);
	}

	// recolour what is already on the field after a theme change
	applyTheme() {
		var t = currentTheme();
		this.block.forEach(function (e) {
			var c = Arkanoid.blockColor(e.typeBlock, e.row);
			e.uniforms.u_color = c;
			e.uniforms.u_glowColor = c;
		});
		this.barParts.forEach(function (p) {
			p.uniforms.u_color = hexRgb(t.bar[p.colorRole], 1);
		});
		this.ball.uniforms.u_color = hexRgb(t.ball.core, 1);
	}

	// additive lights: trail and halo of the ball, dotted aim before the launch
	glows() {
		var list = [];
		var sc = game.scene, r = game.ball.radius;
		// world positions from the graph: halo on the ball, trail and aim through their frames
		var b = sc.halo.positionIn();
		var trailWorld = sc.trail.getWorld(), fieldWorld = sc.field.getWorld();
		var c = currentTheme().ball;
		var trail = hexRgb(c.trail), halo = hexRgb(c.halo), core = hexRgb(c.core), aim = hexRgb(c.aim);
		var n = game.trail.length;
		for (var i = 0; i < n; i++) {
			var k = 1 - (i + 1) / (n + 1);
			list.push({ center: transformPoint(trailWorld, [game.trail[i][0], game.trail[i][1], 0]), size: r * (0.6 + 1.4 * k), color: trail, intensity: 0.55 * k });
		}
		list.push({ center: b, size: r * 6, color: halo, intensity: 0.75 });
		list.push({ center: b, size: r * 2.2, color: core, intensity: 1.0 });
		if (game.state === "Starting") {
			var d = game.ball.direction, c0 = game.ball.center;
			for (var j = 0; j < 8; j++) {
				var t = 0.08 + j * 0.055;
				list.push({ center: transformPoint(fieldWorld, [c0[0] + d[0] * t, c0[1] + d[1] * t, 0]), size: 0.024 * (1 - j * 0.06), color: aim, intensity: 1.3 * (1 - j / 9) });
			}
		}
		return list;
	}

	drawSingleObject(VP,item) {
		item.updateLocal();
		item.uniforms.u_matrix = utils.transposeMatrix(utils.multiplyMatrices( VP, item.uniforms.u_world));
		item.uniforms.n_matrix = utils.invertMatrix(utils.transposeMatrix( item.uniforms.u_world));
		item.uniforms.c_eyePos = space._pos_cam;
		item.uniforms = {...item.uniforms,...setup.globalsLight};
		gl.useProgram(item.programInfo.program);
		twgl.setBuffersAndAttributes(gl, item.programInfo, item.bufferInfo);
		twgl.setUniforms(item.programInfo, item.uniforms);
		twgl.drawBufferInfo(gl, item.bufferInfo);
	}

	willHavePowerUp() {
		// randomically decides to add a powerup or not to the block: subsequent negative cases result in an increase 
		// of the pity, which increases the probability that the next block will have a powerup
		if (Math.random() + this.pity > 0.9) {
			this.pity = 0;
			return true;
		}

		else {
			this.pity += 0.1;
			return false;
		}
	}

	/* <----------------- Power-Up List -----------------> */
	
	POWERUPS = {
		"1": {
			"color": [0.15, 0.85, 0.25, 1], // upgrade: green
			"effect":"Bigger bar",
			apply: function(){
				game.setBarWidth(0.4);
				game.startEffect("barWidth");
			},
			texture: {
				texture:setup.textures.enlarge,
				sampler:setup.samplers.nearest,
			},
			normaltexture:{
				texture:setup.textures.normalenlarge,
				sampler:setup.samplers.nearest,
			}
		},
		"2": {
			"color": [0.9, 0.12, 0.12, 1], // downgrade: red
			"effect":"Short bar",
			apply: function(){
				game.setBarWidth(0.15);
				game.startEffect("barWidth");
			},
			texture: {
				texture:setup.textures.restrict,
				sampler:setup.samplers.nearest,
			},
			normaltexture:{
				texture:setup.textures.normalrestrict,
				sampler:setup.samplers.nearest,
			}
		},
		"3": {
			"color": [0.9, 0.12, 0.12, 1], // downgrade: red
			"effect":"Speed up",
			apply: function(){
				game.velocityBall = 0.03;
				game.startEffect("ballSpeed");
			},
			texture: {
				texture: setup.textures.fast,
				sampler: setup.samplers.nearest,
			},
			normaltexture:{
				texture:setup.textures.normalfast,
				sampler:setup.samplers.nearest,
			}
		},
		"4": {
			"color": [0.15, 0.85, 0.25, 1], // upgrade: green
			"effect":"slow down",
			apply: function(){
				game.velocityBall = 0.02;
				game.startEffect("ballSpeed");
			},
			texture: {
				texture: setup.textures.slow,
				sampler: setup.samplers.nearest,
			},
			normaltexture:{
				texture:setup.textures.normalslow,
				sampler:setup.samplers.nearest,
			}
		}
	};
	/* <----------------- Functions for UI -----------------> */

	updateScore() {
		this.score += 10;
		$(".ui-score").text("Score: " + this.score);

		//check win condition
		if (this.block.length === 0 && this.levelIndex < Levels.LEVELS.length - 1) {
			this.startNextLevel();
		} else if (this.block.length === 0) {
			var gameDuration = Math.max(this.playTime, 1);
			var finalScore= this.score + Math.round(250 * this.totalBlocks / gameDuration);
			game.changeState("Won");
			$("#victory-score").text("Your score: " + finalScore);
			document.getElementById('victory-screen').style.display = "block";
		}
	}

	handleLifeLoss() {
		debugLog("lost a life or the game");
		game.changeState("Pause");
		game.powerup = []; //delete every rendered upgrade if the player loses a life
		this.lives -= 1;
		this.shakeArena();

		//handling cases where player still has 1-2 lives left
		if (this.lives + 1 === 3 || this.lives + 1 === 2) {
			const lifeId = this.lives + 1;
			document.getElementById('life-' + lifeId).style.display = "none";
			this.ballAngle = 90;
			// back to the starting setup: position, size and speed, no running effects
			this.bar.center = [0, this.baseBarY];
			this.effects = {};
			this.velocityBall = this.baseVelocityBall;
			this.setBarWidth(this.baseBarWidth, true);
			this.trail.length = 0;
			this.ball.center = [0.0, this.bar.center[1] + this.ball.radius + this.bar.dimensions[1]];
			this.ball.direction = [Math.cos(utils.degToRad(this.ballAngle)), Math.sin(utils.degToRad(this.ballAngle)), 0];
			this.arrow.updateLocal();
			debugLog(this.ball.center,this.ball.direction);
			this.changeState("Starting");
			this.play();
		}

		//handling case where the player has no lives left: LOSS
		else if (this.lives + 1 === 1) {
			document.getElementById('life-1').style.display = "none";
			this.changeState("Lost");
			// the loop stops here: leave the arena at rest
			this.fx = { tiltX: 0, tiltY: 0, vX: 0, vY: 0, shake: 0, offX: 0, offY: 0 };
			if(this.score==0)document.getElementById('lost-screen-schifo').style.display = "block";
			else document.getElementById('lost-screen').style.display = "block";
		}
	}
}
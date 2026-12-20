// the field (walls, bar, ball, speeds, step) has one source, Sim.FIELD in lib/sim.js, shared with the tests
const FIELD = Sim.FIELD;
// fixed simulation step (seconds) and the share of a 60 Hz frame it covers
const SIM_STEP = FIELD.simStep;
const STEP_SCALE = FIELD.stepScale;
// longest frame time fed to the simulation (seconds)
const MAX_FRAME_TIME = 0.1;
// length of a day/night cycle (seconds of play)
const DAY_LENGTH = 60;
// specular highlight of the blocks (strength, shininess): see the day/night sun in lib/controls.js
const BLOCK_SPECULAR = 1.35;
const BLOCK_SHINE = 24;
// halo around every ball: size in ball radii and strength (the bloom widens it a little more)
const HALO_SIZE = 3.2;
const HALO_INTENSITY = 0.6;
// neon tubes on the side walls in the parallel view (glows()): heights of the top edge and of the foot, spacing,
// size and strength of their dots
const WALL_TOP_Z = 0.4;
const WALL_FOOT_Z = -0.08;
const WALL_TUBE_GAP = 0.025;
const WALL_TUBE_SIZE = 0.03;
const WALL_TUBE_INTENSITY = 0.45;
// share of the arena lamp that reaches the walls (1 = all of it)
const WALL_LAMP = 0.3;
// single pending animation frame shared by every game instance (Arkanoid.current is the one it serves)
var arkanoidFrame = null;
// most balls in play at once (multiball stops splitting here), the angle between the balls it makes
// (degrees), seconds a caught ball waits on the bar before it is relaunched, most lives you can hold
const MAX_BALLS = 12;
const SPLIT_ANGLE = 20;
const CATCH_SECONDS = 3;
const MAX_LIVES = 5;
// drawn half height of the blocks: low slabs, so their front faces do not dominate
const BLOCK_HEIGHT = 0.045;
// the gap between blocks is part of the level grid: Levels.GRID.gap in lib/levels.js
// falling power-up: a cube, half extent on every axis, its own size whatever block it came from
const POWERUP_HALF = 0.033;
const POWERUP_SIZE = [POWERUP_HALF, POWERUP_HALF, POWERUP_HALF];
// new level: the formation comes down from this high in this many seconds
const TRANSITION_TIME = 1.0;
const TRANSITION_DROP = 1.4;
// without a worker the next generated level is chosen on the page thread, this long after the "Preparing level" note shows
const PREPARING_PAINT_MS = 120;
// arena reactions: the Scene node tilts on block hits and shakes on a lost life
// (only the drawing moves: collisions live in the Field space). Toggled with R; off from the start when the
// system asks for reduced motion
var arenaReactions = !(typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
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
// effects: particles per broken block and their speed (field units per second), sparks on the
// bar, how fast the bar flash dies (per second), and how many sparks a 3-hit block gives per hit
const BREAK_PARTICLES = 22;
const BREAK_SPEED = 0.6;
const BAR_SPARKS = 7;
const BAR_FLASH_DECAY = 4.5;
// Original theme: as in 2021 every column of blocks takes a random colour of this wheel at the start of a game.
// The greens of the 2021 wheel are left out, because the power-ups that help are green
const COLUMN_COLOURS_2021 = [
	[1, 0.25, 0], [1, 0.5, 0], [1, 0.75, 0], [1, 1, 0], [0, 1, 1], [0, 0.75, 1], [0, 0.5, 1], [0, 0.25, 1], [0, 0, 1],
	[0.25, 0, 1], [0.5, 0, 1], [0.75, 0, 1], [1, 0, 1], [1, 0, 0.75], [1, 0, 0.5], [1, 0, 0.25], [1, 0, 0],
];

class Arkanoid {
	// opts (optional): { mode: "endless", seed } for the endless mode (lib/endless.js), { mode: "levels", level }
	// for one level played alone (lib/progress.js), { mode: "original" } for the two levels of 2021 (Original theme,
	// Levels.ORIGINAL); campaign otherwise (the same generated levels for everyone, Endless.CAMPAIGN_SEED)
	// (random when missing) that decides the generated levels after the hand-made ones
	constructor(levelIndex,velocityBall,velocityBar,opts) {
		this.mode = opts && (opts.mode === "endless" || opts.mode === "levels" || opts.mode === "original") ? opts.mode : "campaign";
		// the level a single-level game plays: an open one, level 1 otherwise
		this.singleLevel = 0;
		if (this.mode === "levels") {
			var wanted = Math.floor(Number(opts.level));
			var open = Progress.load(Progress.store(), Levels.LEVELS.length);
			if (wanted >= 0 && wanted < Levels.LEVELS.length && Progress.isUnlocked(open, wanted)) this.singleLevel = wanted;
		}
		this.seed = this.mode === "endless" ? (Endless.normalizeSeed(opts.seed) || Endless.randomSeed()) : "";
		this.masterSeed = this.mode === "campaign" ? Endless.CAMPAIGN_SEED : "";
		// generated levels of this game, by index, once chosen (lib/levelprep.js); preparing: waiting for the next one
		this.generated = {};
		this.preparing = false;
		this.velocityBall = velocityBall ? velocityBall : FIELD.velocityBall;
		this.velocityBar = velocityBar ? velocityBar : FIELD.velocityBar;
		this.previousState = "Pause";
		this.state = "Starting";
		// random launch angle, never exactly vertical (Rules.launchAngle)
		this.ballAngle = Rules.launchAngle();
		// ball speed progression: blocks broken in this life and level, and the factor they give
		this.breaks = 0;
		this.speedFactor = 1;

		this.totalBlocks = 0;
		this.score = 0;
		// best score saved in localStorage, shown on the end screens
		this.recordDepth = 0;
		this.recordLevel = 0;
		this.record = this.loadRecord();
		this.lives = 3;
		this.pity = 0;
		// seconds spent in "Playing": pauses and the aiming phase do not count
		this.playTime = 0;
		// running power-up effects, recomputed into parameters by refreshParams (lib/powerups.js)
		this.mods = Powerups.createModifiers();
		// event listeners, see on()
		this.listeners = {};
		// power-ups collected in this game, by id
		this.collected = {};
		// blocks broken in this game, for the end screen
		this.blocksBroken = 0;
		this.on("barHit", e => { this.tryCatch(e.ball); this.onBarHit(e); });
		this.on("blockBroken", function (e) { Fx.burst(setup.particles, e.x, e.y, e.color, BREAK_PARTICLES, BREAK_SPEED); });
		// effects: bar flash (1 right after a hit, then dying), debris of the old level, clock of the effects
		this.barFlash = 0;
		this.debris = [];
		this.fxTime = null;
		// keys held down, so releasing one direction keeps the other
		this.held = { left: false, right: false, up: false, down: false };
		// field x the finger asks the bar to reach (null: no touch), see lib/touch.js
		this.touchBarX = null;
		this.touchSteer = null;
		// the autopilot (lib/autopilot.js) when it plays, and its inputs for the current step
		this.autopilot = null;
		this.autoInput = null;

		this.powerUpVelocity = 0.005;
		// seconds left on the timer shared by the caught balls, null when none is held (lib/balls.js)
		this.catchTime = null;

	
		var dimensions, coordinate, uniform, newObj, name, uv, geometry;

		// CREATE BAR
		dimensions = [FIELD.barHalfWidth, FIELD.barHalfHeight, 0.04];
		coordinate = [0, FIELD.barY, 0];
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
		var self = this;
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
		// every ball keeps its own trail (ball.trail); one counter samples them all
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
			// the flash adds white-ish light through a flat glow texture
			o.baseEmissive = emissive;
			o.uniforms.u_glowTexture = { texture: setup.textures.white, sampler: setup.samplers.nearest };
			o.uniforms.u_glow = 0;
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
						u_normalTexture: { texture: setup.textures.wallNormal, sampler: setup.samplers.nearest },
						u_glowTexture: { texture: setup.textures.wallGlow, sampler: setup.samplers.nearest },
						u_glow: 1.0,
						// the fixed arena lamp lights the walls only a little, so the side that faces the
						// moving sun reads as the brighter one
						u_lampWeight: WALL_LAMP,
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
						u_normalTexture: { texture: setup.textures.wallNormal, sampler: setup.samplers.nearest },
						u_glowTexture: { texture: setup.textures.wallGlow, sampler: setup.samplers.nearest },
						u_glow: 1.0,
						// the fixed arena lamp lights the walls only a little, so the side that faces the
						// moving sun reads as the brighter one
						u_lampWeight: WALL_LAMP,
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
						u_normalTexture: { texture: setup.textures.wallNormal, sampler: setup.samplers.nearest },
						u_glowTexture: { texture: setup.textures.wallGlow, sampler: setup.samplers.nearest },
						u_glow: 1.0,
						// the fixed arena lamp lights the walls only a little, so the side that faces the
						// moving sun reads as the brighter one
						u_lampWeight: WALL_LAMP,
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
		dimensions = FIELD.ballRadius;
		coordinate = [0.0, this.bar.center[1] + dimensions + this.bar.dimensions[1]];
		uniform = {
			u_color: hexRgb(currentTheme().ball.core, 1),
			u_world: [],
		};
		newObj = setup.newObject("Ball",coordinate,dimensions,uniform, setup.shaders.justColor, setup.geometries.sphere );
		newObj.radius = dimensions;
		newObj.direction = this.launchDirection();
		newObj.updateLocal = function() {
			this.uniforms.u_world = this.meshNode.getWorld();
		};
		// every ball in play. All balls are equal; this.ball is only an alias of one of them, used for the
		// aim before the launch (nothing visual or rule-related depends on which ball it is)
		newObj.trail = [];
		this.balls = [newObj];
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
		newObj = setup.newObject("Arrow",() => this.ball.center,dimensions,uniform, setup.shaders.justColor, setup.geometries.sphere );
		newObj.updateLocal = function () {
			this.uniforms.u_world = utils.multiplyMatrices(utils.multiplyMatrices(utils.multiplyMatrices(
				utils.MakeTranslateMatrix(self.ball.center[0], self.ball.center[1], 0),
				utils.MakeRotateZMatrix(self.ballAngle)),
				utils.MakeTranslateMatrix(this.dimensions[0], 0, 0)),
				utils.MakeScaleNuMatrix(this.dimensions[0], this.dimensions[1], this.dimensions[2])
			)
		};
		this.arrow = newObj;

		// CREATE BLOCKS (from lib/levels.js) AND INITIALIZE POWERUPS LIST
		this.levelIndex = this.isLevels() ? this.singleLevel : (levelIndex || 0);
		this.formationOffset = 0;
		this.block = [];
		this.powerup = [];
		// Original theme: the colour of each column of blocks, chosen once per game (columnColour)
		this.columnColours = {};
		// the first level of a game is needed now: a generated one (Endless) is chosen on this thread
		this.createBlocks(this.levelNow(this.levelIndex));
		this.showLevel();
		this.totalBlocks = Rules.breakableCount(this.block);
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
				// glossy tops: the sun of the day/night cycle draws moving highlights on them and on the bevels
				u_specStrength: BLOCK_SPECULAR,
				u_shine: BLOCK_SHINE,
			};
			var b = setup.newObject("Block " + self.block.length, [cell.cx, cell.cy, 0], dimensions, uniform, setup.shaders.lightTextureNormal, setup.geometries.cube);
			b.typeBlock = cell.typeBlock;
			b.row = cell.colourRow;
			b.column = cell.column;
			b.hits = cell.hits;
			b.maxHits = cell.hits;
			// indestructible blocks never drop anything and do not use up the drop chance
			b.hasPowerUp = cell.hits === Infinity ? false : self.willHavePowerUp();
			b.powerUpId = Powerups.pick();   // what it drops, a catalog id
			self.updateSpigoliObject(b);
			self.applyBlockLook(b);
			self.block.push(b);
		});
	}

	// colour and neon strength of a block from the hits it has left (Rules.blockLook).
	// Indestructible blocks are a dark steel grey that no theme changes. The Original theme gives the plain
	// blocks the colour of their column and the striped textures of 2021, without neon
	applyBlockLook(b) {
		var look = Rules.blockLook(b.hits, b.maxHits);
		var old = currentTheme().look === "2021";
		var base = look.metal ? [0.3, 0.32, 0.36, 1]
			: old && b.typeBlock === 1 ? this.columnColour(b.column) : Arkanoid.blockColor(b.typeBlock, b.row);
		b.uniforms.u_color = [base[0] * look.tint, base[1] * look.tint, base[2] * look.tint, base[3]];
		b.uniforms.u_glowColor = [
			base[0] + (1 - base[0]) * look.rim, base[1] + (1 - base[1]) * look.rim,
			base[2] + (1 - base[2]) * look.rim, base[3]];
		b.uniforms.u_glow = old ? 0 : look.glow;
		b.uniforms.u_emissive = look.metal ? 0.12 : 0;
		b.uniforms.u_diffuseTexture.texture = old ? setup.textures.block2021Diffuse : setup.textures.blockDiffuse;
		b.uniforms.u_normalTexture.texture = old ? setup.textures.block2021Normal : setup.textures.blockNormal;
	}

	// Original theme: the colour of a column of blocks, picked at random the first time it is asked in this game
	columnColour(column) {
		if (!this.columnColours[column]) {
			var c = COLUMN_COLOURS_2021[Math.floor(Math.random() * COLUMN_COLOURS_2021.length)];
			this.columnColours[column] = [c[0], c[1], c[2], 1];
		}
		return this.columnColours[column];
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

	// the unit direction of the launch angle; the same deterministic trigonometry as lib/sim.js (lib/dmath.js)
	launchDirection() {
		var d = Rules.launchDirection(this.ballAngle);
		return normalizeVector([d[0], d[1], 0]);
	}

	// a new random launch angle, and the ball aimed that way
	aimRandomly() {
		this.ballAngle = Rules.launchAngle();
		this.ball.direction = this.launchDirection();
	}

	// the speed progression starts again (new life, new level)
	resetProgression() {
		this.breaks = 0;
		this.speedFactor = 1;
	}

	// only the campaign unlocks levels: the one now on screen was reached
	unlockReached() {
		if (this.mode !== "campaign") return;
		var p = Progress.load(Progress.store(), Levels.LEVELS.length);
		// the levels after the hand-made ones are not in the Levels mode: at most the last hand-made one opens
		var q = Progress.reach(p, Math.min(this.levelIndex, Levels.LEVELS.length - 1));
		if (q.unlocked !== p.unlocked) Progress.save(Progress.store(), q);
	}

	// the interface (lib/hud.js) reads the level from levelIndex; a new level also tells the listeners.
	// The next generated level starts being prepared in the background now (lib/levelprep.js)
	showLevel() {
		setup.setLevel(this.levelIndex);
		this.emit("levelStart", { index: this.levelIndex, name: this.levelFor(this.levelIndex).name });
		var next = this.generatedTarget(this.levelIndex + 1);
		if (next && !this.isLevels()) levelPrep.request(next.seed, next.depth);
	}

	isEndless() { return this.mode === "endless"; }
	// the two levels of 2021, played with the Original theme: the game is won when the second is cleared
	isOriginal() { return this.mode === "original"; }
	// the hand-made levels of this game
	handMade() { return this.isOriginal() ? Levels.ORIGINAL : Levels.LEVELS; }
	// one level of the campaign played alone: it ends when cleared or when the lives run out
	isLevels() { return this.mode === "levels"; }

	// seed and depth of the generated level at an index, null for a hand-made one: in the endless mode the
	// depth is index + 1; in the campaign the levels after the hand-made ones come from the fixed master seed
	generatedTarget(index) {
		if (this.isEndless()) return { seed: this.seed, depth: index + 1 };
		if (this.isOriginal() || index < Levels.LEVELS.length) return null;
		return LevelFilter.campaignTarget(this.masterSeed, index + 1, Levels.LEVELS.length);
	}

	// the generated level at an index with its readable name, from the level chosen by the filter
	nameLevel(index, lv) {
		if (!this.generated[index]) {
			var copy = { name: lv.name, shape: lv.shape, depth: lv.depth, seed: lv.seed, rows: lv.rows.slice(), attempt: lv.attempt };
			this.generated[index] = this.isEndless() ? copy : Endless.nameCampaignLevel(copy, this.masterSeed, index + 1);
		}
		return this.generated[index];
	}

	// is the level at an index ready to be played (hand-made, or generated and prepared)?
	levelReady(index) {
		var t = this.generatedTarget(index);
		return !t || !!this.generated[index] || !!levelPrep.get(t.seed, t.depth);
	}

	// the level at an index: a hand-made one, or the generated one chosen by the filter (LevelFilter.selectAttempt,
	// in the worker). The interface asks for it every frame: a generated level not ready yet gives a stand-in
	// with no rows, and never another layout
	levelFor(index) {
		var t = this.generatedTarget(index);
		if (!t) return this.handMade()[index];
		if (this.generated[index]) return this.generated[index];
		var lv = levelPrep.get(t.seed, t.depth);
		return lv ? this.nameLevel(index, lv) : { name: "Preparing", rows: [], preparing: true };
	}

	// the level at an index, chosen on this thread when the worker has not delivered it
	levelNow(index) {
		var t = this.generatedTarget(index);
		if (!t) return this.handMade()[index];
		return this.nameLevel(index, levelPrep.now(t.seed, t.depth));
	}

	// cleared a level that is not the last: keep score and lives, bring the next one down
	startNextLevel() {
		this.emit("levelCleared", { index: this.levelIndex });
		this.levelIndex += 1;
		this.unlockReached();
		this.powerup = [];
		this.resetEffects();
		this.resetProgression();
		this.ball.center = [this.bar.center[0], this.bar.center[1] + this.ball.radius + this.bar.dimensions[1]];
		this.aimRandomly();
		this.arrow.updateLocal();
		// indestructible blocks of the cleared level are still here: the new formation replaces them
		this.dropOldBlocks();
		this.block = [];
		this.transitionTime = 0;
		this.formationOffset = TRANSITION_DROP;
		this.changeState("Transition");
		// the next level comes down when it is ready; until then the transition waits ("Preparing level")
		this.preparing = !this.levelReady(this.levelIndex);
		this.preparingSince = Date.now();
		if (!this.preparing) this.enterLevel();
	}

	// the new formation (ready) is built above the field and starts coming down
	enterLevel() {
		this.preparing = false;
		this.createBlocks(this.levelFor(this.levelIndex));
		this.totalBlocks += Rules.breakableCount(this.block);
		this.addBlockNodes();
		this.transitionTime = 0;
		this.formationOffset = TRANSITION_DROP;
		this.showLevel();
	}

	// waiting for the next generated level: the worker delivers it; without a worker (none, broken, or silent
	// past LevelPrep.TIMEOUT_MS) it is chosen on this thread one attempt per frame, starting after
	// PREPARING_PAINT_MS so the "Preparing level" note has been drawn once
	stepPreparing() {
		if (this.levelReady(this.levelIndex)) { this.enterLevel(); return; }
		var t = this.generatedTarget(this.levelIndex);
		if (levelPrep.background()) { levelPrep.request(t.seed, t.depth); return; }
		if (Date.now() - this.preparingSince < PREPARING_PAINT_MS || this.prepFrame === this.lastTime) return;
		this.prepFrame = this.lastTime;
		if (levelPrep.stepNow(t.seed, t.depth)) this.enterLevel();
	}

	// the blocks left from the cleared level (the indestructible ones) fall and fade
	dropOldBlocks() {
		var self = this;
		this.block.forEach(function (b) {
			var d = Fx.makeDebris(b.center[0], b.center[1]);
			d.block = b;
			d.node = new Node("Debris");
			self.debris.push(d);
		});
	}

	// the bar was hit: a flash on it and a few sparks where the ball touched
	onBarHit(e) {
		this.barFlash = 1;
		Fx.burst(setup.particles, e.x, this.bar.center[1] + this.bar.dimensions[1], hexRgb(currentTheme().bar.stripe), BAR_SPARKS, 0.35);
	}

	// the new formation comes down; the bar can already move and aim
	stepTransition() {
		this.stepStarting();
		if (this.preparing) { this.stepPreparing(); return; }
		this.transitionTime += SIM_STEP;
		var k = Math.min(this.transitionTime / TRANSITION_TIME, 1);
		var u = 1 - k, ease = 1 - u * u * u;
		this.formationOffset = TRANSITION_DROP * (1 - ease);
		if (k >= 1) {
			this.formationOffset = 0;
			this.syncScene();
			this.syncCollisions();
			this.changeState("Starting");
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
		sc.floor = sc.arena.add(new Node("Floor")).setT(0, 0, -0.105).setS(30, 30, 1);   // far enough that its edge stays out of sight, also with the portrait framing (lib/spaces.js)
		sc.walls = sc.arena.add(new Node("Walls"));
		// drawn placement of the walls (the collision boxes stay those of the game)
		var wallPose = { "LEFT Barrier": [-1, 0, 90], "TOP Barrier": [0, 1, 0], "RIGHT Barrier": [1, 0, -90] };
		this.sponde.forEach(function (w) {
			var p = wallPose[w.name];
			// the panels sit 0.01 outside the field and are 2% longer than it, so they overlap at the
			// corners, and they start just below the floor (z -0.105): no seam lets the sun through and
			// the shadows stay closed (the visible top edge stays at z 0.4, collisions are separate)
			w.node = sc.walls.add(new Node(w.name)).setT(p[0], p[1], -0.115).setR(0, 0, p[2]).setS(1.02, 0.01, 0.515);
		});
		sc.field = sc.root.add(new Node("Field"));
		sc.formation = sc.field.add(new Node("Formation"));
		sc.debris = sc.field.add(new Node("Debris"));
		sc.powerups = sc.field.add(new Node("Power-ups"));
		sc.bar = sc.field.add(new Node("Bar"));
		this.barParts.forEach(function (p) { p.node = sc.bar.add(new Node(p.name)); });
		sc.balls = sc.field.add(new Node("Balls"));
		this.attachBallNodes(this.ball);
		// the trail points are stored in field space
		sc.trail = sc.field.add(new Node("Trail"));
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
		var sc = this.scene, bar = this.bar, fx = this.fx;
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
		this.balls.forEach(function (b) {
			b.node.setT(b.center[0], b.center[1], 0);
			b.meshNode.setS(b.radius, b.radius, b.radius);
		});
		sc.balls.setChildren(this.balls.map(function (b) { return b.node; }));
		// power-ups rock a little while falling (a full spin shows the faces edge-on)
		var now = performance.now() / 1000;
		this.powerup.forEach(function (p) {
			if (!p.node) p.node = new Node(p.name);
			// tilted by the camera elevation, so one face looks at the camera and the icon reads in full
			p.node.setT(p.center[0], p.center[1], 0).setR(space._elev, 0, 8 * DMath.sin(2 * now))
				.setS(p.dimensions[0], p.dimensions[1], p.dimensions[2]);
		});
		sc.powerups.setChildren(this.powerup.map(function (p) { return p.node; }));
		this.debris.forEach(function (d) {
			d.node.setT(d.x, d.y, d.z).setR(d.rx, d.ry, d.rz).setS(d.block.dimensions[0], d.block.dimensions[1], BLOCK_HEIGHT);
		});
		sc.debris.setChildren(this.debris.map(function (d) { return d.node; }));
	}

	// advances the effects by the real time since the last frame (they do not need the fixed step)
	stepEffects() {
		var now = performance.now() / 1000;
		var dt = this.fxTime === null ? 0 : Math.min(now - this.fxTime, 0.05);
		this.fxTime = now;
		Fx.step(setup.particles, dt);
		this.barFlash = Math.max(0, this.barFlash - BAR_FLASH_DECAY * dt);
		this.debris = this.debris.filter(function (d) { return Fx.stepDebris(d, dt); });
		if (setup.stepBackdrop(dt)) { lightCtl.apply(); setup.updateDayNight(); }
	}

	
	// keys come from the saved mapping (lib/keys.js): the action is what the code is bound to
	keyDown(e) {
		var action = Keys.actionNow(e.code);
		// while the autopilot plays, the bar, the aim, the launch and the release are its own: only the menu is the player's
		if (this.autopilot && action !== "menu") return;
		switch (action) {
			case "menu":
				// the menu key toggles: an open menu closes and the game resumes, as with Resume; otherwise the
				// menu opens and the game pauses together (HTML Canvas/Canvas.js). A key being captured in the
				// Keys section never gets here (lib/screens.js takes it first)
				if (typeof screens !== "undefined" && screens.menuVisible()) { closeMenu(); this.resume(); }
				else if (!this.isOver()) openMenu();
				break;
			// position bar
			case "left":
				this.held.left = true;
				break;
			case "right":
				this.held.right = true;
				break;
			// starting direction ball + counter-clockwise, - clockwise
			case "up":
				this.held.up = true;
				break;
			case "down":
				this.held.down = true;
				break;
			// start game
			case "launch":
				// holding the key must not release a ball that was just caught
				if (e.repeat) break;
				if (this.state === "Starting") this.changeState("Playing");
				else if (this.state === "Playing") this.releaseCaught();
				break;
		}
		this.updateMoves();
	}

	keyUp(e) {
		switch (Keys.actionNow(e.code)) {
			case "left":
				this.held.left = false;
				break;
			case "right":
				this.held.right = false;
				break;
			case "up":
				this.held.up = false;
				break;
			case "down":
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
		if (this.autopilot) { this.driveAutopilot(); return; }
		// hold mode: the finger gives the speed directly (-1..1)
		if (this.touchSteer !== null && this.touchSteer !== undefined) {
			this.bar.move = this.touchSteer;
			return;
		}
		if (this.touchBarX === null) return;
		var step = this.velocityBar * STEP_SCALE;
		var m = (this.touchBarX - this.bar.center[0]) / step;
		this.bar.move = Math.max(-1, Math.min(1, m));
	}

	// the autopilot's inputs for this step, through the same bar.move and arrow.move the keys and touch set
	driveAutopilot() {
		var d = this.autopilot.drive(this.snapshot());
		this.bar.move = d.move;
		this.arrow.move = d.aim;
		this.autoInput = d;
	}

	// on: the autopilot takes the bar, the aim, the launch and the release, also in the middle of a game;
	// off: the player has them back. Keys held and touch targets are forgotten both ways, so nothing jumps
	setAutopilot(on) {
		this.autopilot = on ? (this.autopilot || Autopilot.create()) : null;
		this.autoInput = null;
		this.touchBarX = null;
		this.touchSteer = null;
		this.releaseKeys();
	}

	// what the autopilot reads: the game as plain numbers (Autopilot.snapshotOf)
	snapshot() {
		return Autopilot.snapshotOf(this, { walls: this.wallPlanes(), simStep: SIM_STEP, stepScale: STEP_SCALE });
	}

	// Lab mode: the next bounces of every free ball (lib/predict.js), solid up to the bar (certain) and dashed
	// after it, with the bar where the autopilot is taking it or, without the autopilot, where it is now.
	// [{solid: [x, y, ...], dashed: [...]}] in field coordinates
	predictedPaths() {
		if (this.state !== "Playing") return [];
		var target = this.autopilot && this.autopilot.memory.target !== null ? this.autopilot.memory.target : this.bar.center[0];
		return Autopilot.previews(this.snapshot(), target);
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
		if (newState === "Playing" && this.previousState === "Starting") this.emit("launch", {});
		// the controls hint is shown only while aiming
		$("#hint").toggle(newState === "Starting" && !(typeof help !== "undefined" && help.isTouch));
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
		var self = this;
		arkanoidFrame = requestAnimationFrame(function (t) {
			arkanoidFrame = null;
			// a replaced instance never runs again: only the newest one asks for frames
			if (Arkanoid.current === self) self.play(t);
		});
	}

	play(time) {
		// the newest instance to play owns the loop; an older one stops at its next frame
		Arkanoid.current = this;
		if (time === undefined) {
			// direct call (start, resume, new life): restart the clock and wait for the next frame
			this.lastTime = null;
			this.accumulator = 0;
			this.schedule();
			return;
		}
		if (this.lastTime === null) this.lastTime = time;
		// cap the elapsed time so a hidden tab does not fast-forward the game
		this.accumulator += Math.min((time - this.lastTime) / 1000, MAX_FRAME_TIME);
		this.lastTime = time;

		var VP;
		switch (this.state) {
			case "Starting":
				while (this.accumulator >= SIM_STEP && this.state === "Starting") {
					this.stepStarting();
					this.accumulator -= SIM_STEP;
				}
				VP = space.getVP();
				this.drawGame(VP);
				break;
			case "Playing":
				while (this.accumulator >= SIM_STEP && this.state === "Playing") {
					this.accumulator -= SIM_STEP;
					// a lost life restarts the loop by itself
					if (!this.stepPlaying()) return;
				}
				VP = space.getVP();
				this.drawGame(VP);
				break;
			case "Transition":
				while (this.accumulator >= SIM_STEP && this.state === "Transition") {
					this.stepTransition();
					this.accumulator -= SIM_STEP;
				}
				VP = space.getVP();
				this.drawGame(VP);
				break;
			default:
				break;
		}
	}

	stepLight() {
		if (!setup.sunAuto) return;
		// one full day every DAY_LENGTH seconds of play, at constant speed
		setup.angleLight += 360 / DAY_LENGTH * SIM_STEP;
		if (setup.angleLight > 360) setup.angleLight -= 360;
		// the key light follows the sky: sun by day, moon by night (lib/controls.js)
		lightCtl.followSun(setup.angleLight);
		lightCtl.apply();
	}

	stepStarting() {
		this.stepLight();
		this.stepArena();
		this.stepBarWidth();
		this.applyTouch();
		this.balls.forEach(function (b) { b.trail.length = 0; });
		// update position of the bar
		if (this.bar.move !== 0){
			this.bar.center[0] = Rules.moveBar(this.bar.center[0], this.bar.move * this.velocityBar * STEP_SCALE, this.bar.dimensions[0]);
			this.updateSpigoliObject(this.bar);
			this.ball.center[0] = this.bar.center[0];
			this.arrow.updateLocal();
		}
		if (this.arrow.move !== 0){
			var tempChange = this.ballAngle + this.arrow.move * STEP_SCALE;
			if (20 < tempChange && tempChange < 160) this.ballAngle = tempChange;
			this.arrow.updateLocal();
			this.ball.direction = this.launchDirection();
		}
		// the autopilot launches through the same change as Space (never during a transition)
		if (this.autopilot && this.autoInput && this.autoInput.launch && this.state === "Starting") this.changeState("Playing");
	}

	// returns false when the last ball is lost
	stepPlaying() {
		var previousBarX = this.bar.center[0];
		this.stepLight();
		this.stepArena();
		this.stepBarWidth();
		this.applyTouch();
		// the autopilot lets the caught balls go as Space does
		if (this.autopilot && this.autoInput && this.autoInput.release) this.releaseCaught();
		// update position of the bar
		// (the old check "bar moving into the ball" read ball0/ball1 before they were set,
		// so it never fired: removed, behaviour unchanged)
		if (this.bar.move !== 0){
			this.bar.center[0] = Rules.moveBar(this.bar.center[0], this.bar.move * this.velocityBar * STEP_SCALE, this.bar.dimensions[0]);
			this.updateSpigoliObject(this.bar);
		}
		this.bar.vx = (this.bar.center[0] - previousBarX) / SIM_STEP;

		//update position of each rendered power-up and check collisions
		//(backwards, so removing one does not skip the next)
		for (let i = this.powerup.length - 1; i >= 0; i--){
			this.powerup[i].center[1] = this.powerup[i].center[1] - this.powerUpVelocity * STEP_SCALE;
			if (this.powerUpCollision(this.powerup[i]) > 0) this.powerup.splice(i, 1);
			else if (this.powerup[i].center[1] < -1 - this.powerup[i].dimensions[1]) this.powerup.splice(i, 1);
		}

		// caught balls follow the bar and share one timer (Balls.stepCatch)
		if (Balls.stepCatch(this, this.bar, SIM_STEP, this.wallPlanes())) this.emit("release", {});
		// every ball moves on its own; backwards, so removing a lost one does not skip the next
		for (let k = this.balls.length - 1; k >= 0; k--) {
			if (this.balls[k].stuck) continue;
			this.stepBall(this.balls[k]);
			// a cleared level replaced the balls
			if (this.state !== "Playing") return true;
		}
		var lost = Balls.removeLost(this.balls, function (b) { return b.center[1] < -1 - b.radius * 3; });
		lost.forEach((b, i) => { this.emit("ballLost", { ball: b, remaining: this.balls.length + lost.length - 1 - i }); });
		if (Balls.lifeLost(this.balls)) {
			this.handleLifeLoss();
			return false;
		}
		// the alias used for the aim moves to a ball still in play (no visual effect)
		if (this.balls.indexOf(this.ball) < 0) this.ball = this.balls[0];
		this.playTime += SIM_STEP;
		// timed power-ups run only while playing
		if (this.mods.tick(SIM_STEP)) this.refreshParams();
		// every ball samples its own trail
		if (++this.trailTick % 2 === 0) {
			this.balls.forEach(function (b) {
				b.trail.unshift([b.center[0], b.center[1]]);
				if (b.trail.length > TRAIL_LENGTH) b.trail.pop();
			});
		}
		return true;
	}

	// moves one ball with continuous collisions (lib/physics.js) and handles what it hit
	stepBall(ball) {
		var bar = this.bar;
		var speed = this.velocityBall * this.speedFactor;
		var dir = Rules.unitDirection(ball.direction);
		var body = {
			x: ball.center[0], y: ball.center[1],
			dx: dir[0], dy: dir[1],
			r: ball.radius, speed: speed * 60,
		};
		var world = {
			walls: this.wallPlanes(),
			blocks: this.block.map(function (b) {
				return { cx: b.center[0], cy: b.center[1], hx: b.dimensions[0], hy: b.dimensions[1], hits: b.hits };
			}),
			// the bar is a capsule: a body between two half circles as tall as the bar
			bar: { cx: bar.center[0], cy: bar.center[1], a: Math.max(bar.dimensions[0] - bar.dimensions[1], 0.001), R: bar.dimensions[1], vx: bar.vx },
		};
		// physics, block hit rules and the anti-loop guard are one pure step (lib/sim.js)
		if (!ball.guard) ball.guard = Physics.newGuard();
		var step = Sim.stepBall(body, world, speed * STEP_SCALE, ball.guard, SIM_STEP);
		var events = step.events;
		ball.center[0] = body.x; ball.center[1] = body.y;
		ball.direction = [body.dx, body.dy, 0];

		events.forEach((e) => {
			if (e.type === "wall") this.emit("wallBounce", { ball: ball, x: ball.center[0], y: ball.center[1] });
		});
		if (events.some(function (e) { return e.type === "bar"; })) {
			this.emit("barHit", { ball: ball, x: ball.center[0], y: ball.center[1], offset: ball.center[0] - bar.center[0] });
		}

		// blocks hit, from the last so the indices stay valid: a hit takes one hit off the block,
		// only a block with none left breaks (and drops its power-up); indestructible ones never do
		var hitIndex = step.hits;
		hitIndex.forEach((h) => {
			var i = h.index, r = h.result;
			var b = this.block[i];
			b.hits = r.hits;
			this.addScore(r.points);
			if (r.broken) {
				this.emit("blockBroken", { x: b.center[0], y: b.center[1], color: b.uniforms.u_color.slice(), row: b.row, type: b.typeBlock, points: r.points, ball: ball });
				if (b.hasPowerUp) this.preparePowerUp(b.powerUpId, b.center);
				this.block.splice(i, 1);
				this.breaks += 1;
				this.blocksBroken += 1;
				this.speedFactor = Rules.speedFactor(this.breaks);
			} else {
				this.emit("blockHit", { x: b.center[0], y: b.center[1], row: b.row, type: b.typeBlock, steel: r.hits === Infinity, hits: r.hits, ball: ball });
				this.applyBlockLook(b);
			}
		});
		if (hitIndex.length > 0) this.kickArena(ball.direction, Math.min(hitIndex.length, 2));
		this.checkLevelCleared();
	}

	// EVENTS
	// game.on(name, fn) calls fn(data) every time the event happens and returns a function that
	// removes the listener. Events (data):
	//   "collected"   a power-up was caught by the bar: { id, name, good, symbol }
	//   "barHit"      a ball bounced on the bar: { ball, x, y, offset } (offset from the bar centre)
	//   "blockBroken" a block broke: { x, y, color, row, type, points, ball } (field space)
	//   "ballLost"    a ball fell: { ball, remaining } (remaining 0: the life is lost)
	//   "levelStart"  a new level began: { index, name }
	//   "blockHit"    a block took a hit and stays: { x, y, row, type, steel, hits, ball } (steel: indestructible)
	//   "wallBounce"  a ball bounced on a side or top wall: { ball, x, y }
	//   "launch"      the ball was launched from the aiming phase: {}
	//   "catch"       the bar caught a ball: { ball }
	//   "release"     the caught balls were let go: {}
	//   "lifeLost"    the last ball fell and a life is gone: { lives } (lives left, 0 = the game ends)
	//   "levelCleared" the last breakable block of a level broke: { index }
	//   "newRecord"   the game ended with a new best score: { score }
	//   "ended"       the game is over: { won, score, newRecord } (score is the final one)
	// game.activePowerUps() lists the timed power-ups running now:
	//   [{ id, name, good, symbol, remaining, duration }] (seconds)
	on(name, fn) {
		var list = this.listeners[name] || (this.listeners[name] = []);
		list.push(fn);
		return function () { var i = list.indexOf(fn); if (i >= 0) list.splice(i, 1); };
	}

	emit(name, data) {
		(this.listeners[name] || []).slice().forEach(function (fn) {
			try { fn(data); } catch (err) { console.error(err); }
		});
	}

	activePowerUps() {
		return this.mods.active();
	}

	// parameters from their base value and the running modifiers
	refreshParams() {
		this.velocityBall = this.mods.value("ballSpeed", this.baseVelocityBall);
		this.setBarWidth(this.mods.value("barWidth", this.baseBarWidth));
		if (this.mods.value("catch", 0) <= 0) this.releaseCaught();
	}

	// no running effect, one ball, no falling capsule, base values (new life, new level, end of the game)
	resetEffects() {
		Balls.resetField(this);
		this.velocityBall = this.baseVelocityBall;
		this.setBarWidth(this.baseBarWidth, true);
	}

	// BALLS
	// scene nodes of a ball: one at its centre, the mesh and the halo below it
	attachBallNodes(b) {
		b.node = new Node("Ball");
		b.meshNode = b.node.add(new Node("Ball mesh"));
		b.haloNode = b.node.add(new Node("Halo"));
	}

	// a new ball (a copy of the first one) at a position, going along dir
	makeBall(x, y, dir) {
		// newObject shares the sphere buffers: a clone costs no GL buffer
		var b = setup.newObject("Ball", [x, y], this.ball.radius,
			{ u_color: hexRgb(currentTheme().ball.core, 1), u_world: [] }, setup.shaders.justColor, setup.geometries.sphere);
		b.radius = this.ball.radius;
		b.direction = [dir[0], dir[1], 0];
		b.trail = [];
		b.updateLocal = this.ball.updateLocal;
		this.attachBallNodes(b);
		return b;
	}

	// BALL RULES (all balls are equal, see also Rules.livesAfterBallLost / splitDirections):
	//  1. a life is lost only when no ball is left in the field;
	//  2. one global speed (velocityBall * speedFactor) moves every ball; directions are unit vectors,
	//     clones included, so every ball always has the same speed;
	//  3. Multiball splits every ball in play into three (the original and two clones at
	//     +-SPLIT_ANGLE), up to MAX_BALLS. A ball caught on the bar splits too: its clones leave
	//     from where it is while the original stays caught. Clones have the same radius and speed
	//     and nothing else special (they can be caught like any ball);
	//  4. Catch works for every ball that touches the bar: each caught ball keeps its own offset;
	//     Space, a swipe or the timer release all of them, and so does the end of the effect;
	//  5. when the last ball is lost, or a level is cleared: one ball on the bar, no timed effect,
	//     no falling capsule, no trail (score, lives and record are kept);
	//  6. wide and short bar stack multiplicatively within the caps; extra life stops at MAX_LIVES;
	//  7. the events barHit, blockBroken and ballLost carry their ball; particles, flash and light
	//     treat every ball the same (the ball lights are the first MAX_BALL_LIGHTS balls in the list).
	multiball() {
		var self = this;
		Balls.multiball(this.balls, function (x, y, d) { return self.makeBall(x, y, d); }, MAX_BALLS, SPLIT_ANGLE, Rules.splitDirections);
	}

	// action of the Extra life power-up: a life more, up to MAX_LIVES (then points instead)
	extraLife() {
		if (this.lives >= MAX_LIVES) { this.addScore(50); return; }
		this.lives += 1;
	}

	// CATCH (lib/balls.js): a ball that bounces on the bar while the Catch power-up runs sticks to it,
	// where it hit. One timer, started by the first catch and not restarted by the others, releases all
	// the caught balls after CATCH_SECONDS; Space / swipe up or the end of the effect do it too.
	tryCatch(ball) {
		if (Balls.tryCatch(this, ball, this.bar, this.mods.value("catch", 0) > 0, CATCH_SECONDS)) this.emit("catch", { ball: ball });
	}

	// releases every caught ball; true when there was one
	releaseCaught() {
		var any = Balls.releaseAll(this);
		if (any) this.emit("release", {});
		return any;
	}

	hasCaught() {
		return Balls.hasCaught(this.balls);
	}

	// the power-up with this catalog id was caught: events, modifiers, actions
	collect(id) {
		var e = Powerups.byId(id);
		this.collected[id] = (this.collected[id] || 0) + 1;
		this.emit("collected", { id: id, name: e.name, good: e.good, symbol: e.symbol });
		this.mods.add(id);
		var self = this;
		e.effects.forEach(function (f) {
			if (f.action === "multiball") self.multiball();
			else if (f.action === "life") self.extraLife();
		});
		this.refreshParams();
	}

	// resize the bar keeping it inside the side walls
	// the bar moves towards the new width in the simulation steps (stepBarWidth);
	// instant is for resets
	setBarWidth(width, instant) {
		this.barTargetWidth = width;
		if (instant) this.applyBarWidth(width);
	}

	applyBarWidth(width) {
		var bar = this.bar;
		bar.dimensions[0] = width;
		bar.center[0] = Rules.clampBar(bar.center[0], width);
		this.updateSpigoliObject(bar);
	}

	stepBarWidth() {
		var width = this.bar.dimensions[0];
		if (this.barTargetWidth === width) return;
		this.applyBarWidth(Rules.nextBarWidth(width, this.barTargetWidth, BAR_RESIZE_SPEED * SIM_STEP));
	}

	updateSpigoliObject(obj) {
		if (obj) {// check why i need to place it to avoid a BIG FUCKING CRASH!!!!!!!!!!!!!!ASJKFGHASKLGHASIGHAFGB 
			obj.min = [obj.center[0] - obj.dimensions[0], obj.center[1] - obj.dimensions[1], 0];
			obj.max = [obj.center[0] + obj.dimensions[0], obj.center[1] + obj.dimensions[1], 0]
		}
	}
	
	// inner faces of the three walls (the drawn barriers sit on them): Sim.FIELD.walls, a copy
	wallPlanes() {
		var w = FIELD.walls;
		return { left: w.left, right: w.right, top: w.top };
	}

	powerUpCollision(powerUp){
		var xDistance = Math.abs(powerUp.center[0] - this.bar.center[0]) - powerUp.dimensions[0];
		var yDistance = Math.abs(powerUp.center[1] - this.bar.center[1]) - powerUp.dimensions[1];
		
		if (yDistance <= this.bar.dimensions[1]){
			// it may be a collision
			if(xDistance <= this.bar.dimensions[0]){
				this.collect(powerUp.powerUpId);
				return true;
			}
		}
		return false;
	}
	
	// adds a power-up of the catalog (by id) to the list of those falling, from a position
	preparePowerUp(id, blockCenter) {
		var entry = Powerups.byId(id);
		// own size, independent of the block it came from
		var dimensions = POWERUP_SIZE.slice();
		var uniform = {
			u_color: Powerups.colorOf(entry),
			u_matrix: utils.transposeMatrix(utils.multiplyMatrices(
				utils.MakeTranslateMatrix(blockCenter[0], blockCenter[1], 0),
				utils.MakeScaleNuMatrix(dimensions[0], dimensions[1], dimensions[2])
			)),
			u_diffuseTexture: setup.iconTexture(entry.symbol),
			u_normalTexture: { texture: setup.textures.flatNormal, sampler: setup.samplers.nearest },
			// neon outline in the colour of the kind (green good, orange bad): tells the power-ups apart
			// from blocks of similar colour in every theme without washing out the icon
			u_glowTexture: { texture: setup.textures.blockGlow, sampler: setup.samplers.nearest },
			u_glowColor: entry.good ? [0.55, 1, 0.7, 1] : [1, 0.45, 0.1, 1],
			u_glow: 0.6,
		};
		var newObj = setup.newObject("PowerUP " + id, blockCenter.slice(), dimensions, uniform, setup.shaders.lightTextureNormal, setup.geometries.cube );
		newObj.powerUpId = id;
		newObj.uniforms.u_effect = [1,1,1]; // decal mode, see the fragment shader
		this.powerup.push(newObj);
	}

	drawGame(VP) {
		// the sun turns in the simulation steps (stepLight), here it is only read
		// (only while the user has not set the direction by hand)
		this.stepEffects();
		if (setup.sunAuto) setup.updateDayNight();
		this.syncScene();
		// the sun draws the depth of the arena into the shadow map first (setup.shadow)
		setup.shadow.render(this.shadowCasters());
		// the scene goes into the bloom buffer when bloom is on (setup.bloom), straight on the screen otherwise
		setup.bloom.begin();
		gl.clearColor(0, 0, 0, 1);
		gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
		setup.updateBallLights(this.balls, lightCtl.ballOn, lightCtl.ball);
		var flash = this.barFlash;
		this.barParts.forEach(function (p) {
			p.uniforms.u_emissive = p.baseEmissive + flash * (p.colorRole === "body" ? 0.9 : 1.2);
			p.uniforms.u_glow = flash * (p.colorRole === "body" ? 0.55 : 0.4);
			p.uniforms.u_glowColor = hexRgb(currentTheme().bar.stripe, 1);
		});
		setup.drawBackground(VP, this.scene.floor.getWorld());

		this.block.forEach(e => {
			e.uniforms.u_world = e.node.getWorld();
			e.uniforms.u_matrix = utils.transposeMatrix(utils.multiplyMatrices(VP, e.uniforms.u_world));
			e.uniforms.n_matrix = utils.invertMatrix(utils.transposeMatrix(e.uniforms.u_world));
			e.uniforms.c_eyePos = space._pos_cam;
			e.uniforms = {...e.uniforms,...setup.globalsLight};
		});
		
		// power-ups spin while falling and pulse with their own light
		var now = performance.now() / 1000;
		this.powerup.forEach(p => {
			// power-ups need their own world and normal matrices and the lights,
			// otherwise they are lit with the values left by the last block drawn
			p.uniforms.u_world = p.node.getWorld();
			p.uniforms.u_emissive = 0.35 + 0.15 * DMath.sin(6 * now);
			p.uniforms.c_eyePos = space._pos_cam;
			p.uniforms.u_matrix = utils.transposeMatrix(utils.multiplyMatrices(VP, p.uniforms.u_world));
			p.uniforms.n_matrix = utils.invertMatrix(utils.transposeMatrix(p.uniforms.u_world));
			p.uniforms = {...p.uniforms,...setup.globalsLight};
		});
		
		this.sponde.forEach(e => {
			e.uniforms.u_world = e.node.getWorld();
			e.uniforms.c_eyePos = space._pos_cam;
			e.uniforms.n_matrix = utils.invertMatrix(utils.transposeMatrix(e.uniforms.u_world));
			e.uniforms.u_matrix = utils.transposeMatrix(utils.multiplyMatrices(VP, e.uniforms.u_world))
			e.uniforms = {...e.uniforms,...setup.globalsLight};
		});
		
		this.barParts.forEach(p => this.drawSingleObject(VP, p));
		this.balls.forEach(b => this.drawSingleObject(VP, b));
		twgl.drawObjectList(gl, this.sponde);
		twgl.drawObjectList(gl, this.block);
		twgl.drawObjectList(gl, this.powerup);
		this.drawDebris(VP);
		setup.drawParticles(VP, this.scene.field.getWorld());
		setup.drawGlows(VP, this.glows());
		// bloom is added on the screen first, so the lab overlays are drawn sharp on top of it
		setup.bloom.end();
		// lab mode: live matrices and gizmos on top
		if (typeof lab !== "undefined") lab.draw(VP);
		setup.shadow.drawInset();
		this.schedule();
	}

	// everything that blocks the sun: world matrix and geometry of the walls, blocks, bar, balls, power-ups and
	// the fading debris (the glows and particles are light, they cast nothing)
	shadowCasters() {
		var out = [];
		var add = function (world, e) { out.push({ world: world, bufferInfo: e.bufferInfo }); };
		this.barParts.forEach(function (p) { p.updateLocal(); add(p.uniforms.u_world, p); });
		this.balls.forEach(function (b) { b.updateLocal(); add(b.uniforms.u_world, b); });
		this.sponde.forEach(function (e) { add(e.node.getWorld(), e); });
		this.block.forEach(function (e) { add(e.node.getWorld(), e); });
		this.powerup.forEach(function (p) { add(p.node.getWorld(), p); });
		this.debris.forEach(function (d) { if (Fx.debrisAlpha(d) > 0.3) add(d.node.getWorld(), d.block); });
		return out;
	}

	// the old blocks of the last level, translucent while they fade (alpha blending only here)
	drawDebris(VP) {
		if (this.debris.length === 0) return;
		var list = this.debris.map(function (d) {
			var e = d.block;
			e.uniforms.u_world = d.node.getWorld();
			e.uniforms.u_matrix = utils.transposeMatrix(utils.multiplyMatrices(VP, e.uniforms.u_world));
			e.uniforms.n_matrix = utils.invertMatrix(utils.transposeMatrix(e.uniforms.u_world));
			e.uniforms.c_eyePos = space._pos_cam;
			e.uniforms.u_alpha = Fx.debrisAlpha(d);
			e.uniforms = {...e.uniforms,...setup.globalsLight};
			return e;
		});
		gl.enable(gl.BLEND);
		gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
		gl.depthMask(false);
		twgl.drawObjectList(gl, list);
		gl.depthMask(true);
		gl.disable(gl.BLEND);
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
		this.block.forEach(e => this.applyBlockLook(e));
		this.barParts.forEach(function (p) {
			p.uniforms.u_color = hexRgb(t.bar[p.colorRole], 1);
		});
		this.balls.forEach(function (b) { b.uniforms.u_color = hexRgb(t.ball.core, 1); });
	}

	// additive lights: trail and halo of the ball, dotted aim before the launch
	glows() {
		var list = [];
		var sc = this.scene, r = this.ball.radius;
		// world positions from the graph: trail and aim through their frames, halos on the balls
		var trailWorld = sc.trail.getWorld(), fieldWorld = sc.field.getWorld();
		var c = currentTheme().ball;
		var trail = hexRgb(c.trail), halo = hexRgb(c.halo), core = hexRgb(c.core), aim = hexRgb(c.aim);
		// every ball has its own trail and halo
		this.balls.forEach(function (ball) {
			var n = ball.trail.length;
			for (var i = 0; i < n; i++) {
				var k = 1 - (i + 1) / (n + 1);
				list.push({ center: transformPoint(trailWorld, [ball.trail[i][0], ball.trail[i][1], 0]), size: r * (0.6 + 1.4 * k), color: trail, intensity: 0.55 * k });
			}
			var b = ball.haloNode.positionIn();
			list.push({ center: b, size: r * HALO_SIZE, color: halo, intensity: HALO_INTENSITY });
			list.push({ center: b, size: r * 2.2, color: core, intensity: 1.0 });
		});
		// the parallel camera looks along the side walls, which it sees edge on: a neon tube along their top
		// edge, and a fainter one where they meet the floor, mark where they are (the perspective cameras see
		// their inner faces)
		if (space._type === "Parallel") {
			var tube = hexRgb(currentTheme().walls.tube), arenaWorld = sc.arena.getWorld();
			for (var side = -1; side <= 1; side += 2) {
				for (var y = -1; y <= 1.0001; y += WALL_TUBE_GAP) {
					list.push({ center: transformPoint(arenaWorld, [side * 1.01, y, WALL_TOP_Z]), size: WALL_TUBE_SIZE, color: tube, intensity: WALL_TUBE_INTENSITY });
					list.push({ center: transformPoint(arenaWorld, [side * 1.01, y, WALL_FOOT_Z]), size: WALL_TUBE_SIZE, color: tube, intensity: WALL_TUBE_INTENSITY * 0.7 });
				}
			}
		}
		if (this.state === "Starting") {
			var d = this.ball.direction, c0 = this.ball.center;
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

	/* <----------------- Functions for UI -----------------> */

	addScore(points) {
		if (points === 0) return;
		this.score += points;
	}

	// the level is cleared when no breakable block is left (indestructible ones are ignored)
	checkLevelCleared() {
		if (Rules.breakableCount(this.block) > 0 || this.isOver()) return;
		// the campaign and the endless mode never end by winning: only a single level, or the last of 2021, can be won
		var last = this.isLevels() || (this.isOriginal() && this.levelIndex === Levels.ORIGINAL.length - 1);
		if (!last) {
			this.startNextLevel();
		} else {
			var gameDuration = Math.max(this.playTime, 1);
			var finalScore = this.score + Math.round(250 * this.totalBlocks / gameDuration);
			this.resetEffects();
			this.changeState("Won");
			this.saveRecordIfBest(finalScore);
			this.emit("levelCleared", { index: this.levelIndex });
			if (this.newRecord && finalScore > 0) this.emit("newRecord", { score: finalScore });
			this.emit("ended", { won: true, score: finalScore, newRecord: this.newRecord });
		}
	}

	// best score, kept in localStorage (it may be unavailable: then it only lasts for the session).
	// The campaign keeps the best score in arkanoid.record and the best level in arkanoid.record.level; the endless mode keeps { score, depth } in
	// arkanoid.record.endless (lib/endless.js), apart. The two levels of 2021 keep their best score in arkanoid.record.original.
	loadRecord() {
		try {
			if (this.isOriginal()) return Rules.parseRecord(localStorage.getItem("arkanoid.record.original"));
			if (this.isEndless()) {
				var r = Endless.parseRecord(localStorage.getItem("arkanoid.record.endless"));
				this.recordDepth = r.depth;
				return r.score;
			}
			if (this.isLevels()) return Progress.bestOf(Progress.load(Progress.store(), Levels.LEVELS.length), this.singleLevel);
			// campaign: the score in arkanoid.record, the best level reached in arkanoid.record.level
			this.recordLevel = Rules.parseRecord(localStorage.getItem("arkanoid.record.level"));
			return Rules.parseRecord(localStorage.getItem("arkanoid.record"));
		}
		catch (e) { return 0; }
	}

	saveRecordIfBest(score) {
		if (this.isEndless()) {
			var u = Endless.updateRecord({ score: this.record, depth: this.recordDepth }, score, this.levelIndex + 1);
			this.newRecord = u.beaten;
			this.record = u.score;
			this.recordDepth = u.depth;
			try { localStorage.setItem("arkanoid.record.endless", JSON.stringify({ score: u.score, depth: u.depth })); } catch (e) { /* storage not available */ }
			return;
		}
		if (this.isLevels()) {
			// read again so a second tab's progress is not overwritten
			var r = Progress.recordBest(Progress.load(Progress.store(), Levels.LEVELS.length), this.singleLevel, score);
			this.newRecord = r.beaten;
			if (r.beaten) { this.record = Math.floor(score); Progress.save(Progress.store(), r.progress); }
			return;
		}
		if (this.isOriginal()) {
			this.newRecord = score > this.record;
			if (!this.newRecord) return;
			this.record = score;
			try { localStorage.setItem("arkanoid.record.original", String(score)); } catch (e) { /* storage not available */ }
			return;
		}
		var reached = this.levelIndex + 1;
		if (reached > this.recordLevel) {
			this.recordLevel = reached;
			try { localStorage.setItem("arkanoid.record.level", String(reached)); } catch (e) { /* storage not available */ }
		}
		this.newRecord = score > this.record;
		if (!this.newRecord) return;
		this.record = score;
		try { localStorage.setItem("arkanoid.record", String(score)); } catch (e) { /* storage not available */ }
	}

	// the window lost the focus or the tab was hidden: open the pause menu, only while playing
	autoPause() {
		if (this.state !== "Playing") return;
		openMenu();
	}

	handleLifeLoss() {
		this.changeState("Pause");
		this.lives = Rules.livesAfterBallLost(0, this.lives);
		this.emit("lifeLost", { lives: this.lives });
		this.shakeArena();

		//handling cases where the player still has a life left
		if (this.lives > 0) {
			this.resetProgression();
			// back to the starting setup: position, size and speed, no running effects
			this.bar.center = [0, this.baseBarY];
			this.resetEffects();
			this.ball.center = [0.0, this.bar.center[1] + this.ball.radius + this.bar.dimensions[1]];
			this.aimRandomly();
			this.arrow.updateLocal();
			this.changeState("Starting");
			this.play();
		}

		//handling case where the player has no lives left: LOSS
		else {
			// no stale power-up chips or capsules behind the end screen; one ball again, so game.ball is in balls
			this.resetEffects();
			this.ball.center = [this.bar.center[0], this.bar.center[1] + this.ball.radius + this.bar.dimensions[1]];
			this.changeState("Lost");
			this.saveRecordIfBest(this.score);
			if (this.newRecord && this.score > 0) this.emit("newRecord", { score: this.score });
			// the loop stops here: leave the arena at rest
			this.fx = { tiltX: 0, tiltY: 0, vX: 0, vY: 0, shake: 0, offX: 0, offY: 0 };
			this.emit("ended", { won: false, score: this.score, newRecord: this.newRecord });
		}
	}
}
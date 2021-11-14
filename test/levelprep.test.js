// Run with: node --test test/
// Background preparation of the generated levels (lib/levelprep.js) with a stand-in worker, and the worker
// script itself (lib/levelworker.js) run in a fake worker scope.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const LP = require("../lib/levelprep.js");

// a selection stand-in: attempt = depth % 3, rows tell seed and depth apart
const fakeSelect = (seed, depth) => ({ attempt: depth % 3, accepted: true, tried: [{}, {}], level: { seed, depth, rows: [seed + depth], attempt: depth % 3 } });

function fakeWorker() {
	const w = { sent: [], onmessage: null, onerror: null };
	w.postMessage = (m) => w.sent.push(m);
	// the worker answers the oldest job
	w.answer = () => { const j = w.sent.shift(); const s = fakeSelect(j.seed, j.depth); w.onmessage({ data: { key: j.key, level: s.level, ms: 5, tries: 2 } }); };
	return w;
}

test("a requested level is prepared once in the background and kept", () => {
	const w = fakeWorker();
	const prep = LP.create({ makeWorker: () => w, select: () => assert.fail("no main-thread work with a worker") });
	assert.strictEqual(prep.get("abc", 5), null);
	prep.request("abc", 5);
	prep.request("abc", 5);
	assert.strictEqual(w.sent.length, 1, "one job for the same level");
	assert.strictEqual(prep.get("abc", 5), null, "not ready before the answer");
	w.answer();
	assert.deepStrictEqual(prep.get("abc", 5).rows, ["abc5"]);
	prep.request("abc", 5);
	assert.strictEqual(w.sent.length, 0, "a ready level is not prepared again");
	assert.strictEqual(prep.timings[0].where, "worker");
	assert.ok(prep.background());
});

test("without a worker, request does nothing and now() chooses on this thread", () => {
	let calls = 0;
	const prep = LP.create({ makeWorker: null, select: (s, d) => { calls++; return fakeSelect(s, d); } });
	assert.ok(!prep.background());
	prep.request("abc", 7);
	assert.strictEqual(calls, 0);
	assert.strictEqual(prep.now("abc", 7).attempt, 1);
	assert.strictEqual(prep.now("abc", 7).attempt, 1);
	assert.strictEqual(calls, 1, "computed once");
	assert.strictEqual(prep.timings[0].where, "main");
});

test("a worker that cannot start or breaks leaves the work to the main thread", () => {
	const broken = LP.create({ makeWorker: () => { throw new Error("no workers here"); }, select: fakeSelect });
	assert.ok(!broken.background());
	const w = fakeWorker();
	const prep = LP.create({ makeWorker: () => w, select: fakeSelect });
	prep.request("abc", 9);
	w.onerror(new Error("boom"));
	assert.ok(!prep.background());
	assert.strictEqual(prep.get("abc", 9), null);
	assert.strictEqual(prep.now("abc", 9).depth, 9);
});

test("the worker script answers with the level LevelFilter.selectAttempt chooses", () => {
	const lib = path.join(__dirname, "..", "lib");
	const out = [];
	const scope = { location: { search: "?v=1" }, performance: { now: () => Date.now() }, postMessage: (m) => out.push(m) };
	scope.self = scope;
	const ctx = vm.createContext(scope);
	const imported = [];
	scope.importScripts = function () {
		Array.prototype.forEach.call(arguments, (f) => {
			imported.push(f);
			vm.runInContext(fs.readFileSync(path.join(lib, f.replace(/\?.*$/, "")), "utf8"), ctx, { filename: f });
		});
	};
	vm.runInContext(fs.readFileSync(path.join(lib, "levelworker.js"), "utf8"), ctx);
	assert.ok(imported.every((f) => f.endsWith("?v=1")), "the version is passed on");
	scope.onmessage({ data: { key: "abc123:3", seed: "abc123", depth: 3 } });
	const F = require("../lib/levelfilter.js");
	const want = F.selectAttempt("abc123", 3);
	assert.strictEqual(out.length, 1);
	assert.strictEqual(out[0].key, "abc123:3");
	assert.strictEqual(out[0].attempt, want.attempt);
	assert.strictEqual(JSON.stringify(out[0].level.rows), JSON.stringify(want.level.rows));
	assert.strictEqual(out[0].tries, want.tried.length);
});

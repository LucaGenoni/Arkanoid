// Run with: node --test test/
const test = require("node:test");
const assert = require("node:assert");
const M = require("../lib/music.js");
const S = require("../lib/sounds.js");

function one(body, head) {
	return M.parse((head || "song t\ntempo 120\n") + body).songs.t;
}
function fails(text, re) {
	assert.throws(() => M.parse(text), re);
}

test("note to frequency: A4 440, middle C, sharps and flats, octaves", () => {
	assert.strictEqual(M.noteFreq("A4"), 440);
	assert.ok(Math.abs(M.noteFreq("C4") - 261.6256) < 1e-3);
	assert.ok(Math.abs(M.noteFreq("A5") - 880) < 1e-9);
	assert.ok(Math.abs(M.noteFreq("A3") - 220) < 1e-9);
	assert.ok(Math.abs(M.noteFreq("C#4") - M.noteFreq("Db4")) < 1e-9);
	assert.ok(M.noteFreq("Bb2") < M.noteFreq("B2"));
	assert.strictEqual(M.noteFreq("H4"), null);
	assert.strictEqual(M.noteFreq("A"), null);
	assert.strictEqual(M.noteFreq("a4"), null);
});

test("durations and times follow the tempo: 120 bpm, 4 steps a beat -> a step is 0.125 s", () => {
	const s = one("track bass\n C2:4 E2:4 G2:8 |\n");
	assert.strictEqual(s.stepDur, 0.125);
	assert.strictEqual(s.barDur, 2);
	assert.strictEqual(s.bars, 1);
	assert.strictEqual(s.loopDuration, 2);
	assert.deepStrictEqual(s.events.map((e) => e.time), [0, 0.5, 1]);
	assert.ok(Math.abs(s.events[0].duration - 0.5 * 0.98) < 1e-9);
	assert.ok(Math.abs(s.events[2].duration - 1 * 0.98) < 1e-9);
	assert.strictEqual(s.events[1].freq, M.noteFreq("E2"));
	assert.strictEqual(s.events[0].track, "bass");
});

test("rests take time but make no event; default length is one step; velocity after the length", () => {
	const s = one("track arp\n C4 . E4:2@0.5 .:4 G4:8@.25 |\n");
	assert.deepStrictEqual(s.events.map((e) => e.step), [0, 2, 8]);
	assert.deepStrictEqual(s.events.map((e) => e.velocity), [1, 0.5, 0.25]);
	assert.ok(Math.abs(s.events[0].duration - 0.125 * 0.98) < 1e-9);
});

test("a chord makes one event per note at the same time", () => {
	const s = one("track pad\n A3+C4+E4:16 |\n");
	assert.strictEqual(s.events.length, 3);
	assert.ok(s.events.every((e) => e.time === 0));
	assert.deepStrictEqual(s.events.map((e) => e.freq), ["A3", "C4", "E4"].map(M.noteFreq));
});

test("repeats unroll, nest, and the bars keep counting", () => {
	const s = one("track bass\n [ C2:8 [ D2:4 ]x2 | ]x3\n");
	assert.strictEqual(s.bars, 3);
	assert.strictEqual(s.events.length, 9);
	assert.deepStrictEqual(s.events.filter((e) => e.bar === 2).map((e) => e.step), [0, 8, 12]);
	assert.strictEqual(s.events[8].time, 2 * 2 + 12 * 0.125);
});

test("drums read letters, together with +; the voice is the kit", () => {
	const s = one("track beat drums\n k+h:2 s:2 h:4 o:8 |\n");
	assert.deepStrictEqual(s.events.map((e) => e.drum), ["kick", "hat", "snare", "hat", "open"]);
	assert.ok(s.events.every((e) => e.freq === 0 && e.voice === "drums" && e.track === "beat"));
});

test("a track may name its voice; events are sorted by time", () => {
	const s = one("track low bass\n C2:16 |\ntrack hi arp\n .:4 G4:4 E4:8 |\n");
	assert.deepStrictEqual(s.tracks, [{ name: "low", voice: "bass" }, { name: "hi", voice: "arp" }]);
	assert.deepStrictEqual(s.events.map((e) => e.time), [0, 0.5, 1]);
	assert.strictEqual(s.events[0].voice, "bass");
});

test("tempo, steps and bar change the grid", () => {
	const s = M.parse("song t\ntempo 90\nsteps 2\nbar 8\ntrack bass\n C2:8 | C2:4 D2:4 |\n").songs.t;
	assert.ok(Math.abs(s.stepDur - 60 / 90 / 2) < 1e-12);
	assert.strictEqual(s.bars, 2);
	assert.ok(Math.abs(s.loopDuration - 2 * 8 * 60 / 90 / 2) < 1e-9);
});

test("comments and blank lines are ignored, and C#4 is not a comment", () => {
	const s = one("# nothing\ntrack bass   # the low one\n\n C#4:4 # note\n E4:12 |\n");
	assert.strictEqual(s.events.length, 2);
	assert.strictEqual(s.events[0].freq, M.noteFreq("C#4"));
});

test("several songs in one text", () => {
	const r = M.parse("song a\ntempo 100\ntrack bass\n C2:16 |\nsong b\ntempo 80\ntrack bass\n D2:16 | D2:16 |\n");
	assert.deepStrictEqual(r.order, ["a", "b"]);
	assert.strictEqual(r.songs.a.bars, 1);
	assert.strictEqual(r.songs.b.bars, 2);
});

test("parse errors carry the line number", () => {
	fails("song t\ntempo 120\ntrack bass\n C2:16 |\n X9:1 |\n", /line 5: .*not a note/);
	fails("song t\ntempo 120\ntrack bass\n C2:15 |\n", /line 4: the bar has 15 steps, expected 16/);
	fails("song t\ntempo 120\ntrack bass\n C2:8 |\n", /line 4: the bar has 8 steps/);
	fails("song t\ntempo 120\ntrack bass\n C2:16\n C2:4\n", /ends in the middle of a bar/);
	fails("song t\ntempo 120\ntrack bass\n [ C2:16 |\n", /line 4: \[ without \]/);
	fails("song t\ntempo 120\ntrack bass\n C2:16 | ]x2\n", /\] without \[/);
	fails("song t\ntempo 120\ntrack bass\n [ C2:16 | ]x0\n", /repeat count/);
	fails("song t\ntempo 120\ntrack bass\n C2:0 |\n", /length/);
	fails("song t\ntempo 120\ntrack bass\n C2:16@1.5 |\n", /velocity/);
	fails("song t\ntempo 120\ntrack drums\n z:16 |\n", /not a drum letter/);
	fails("song t\ntempo 120\ntrack bass\n k:16 |\n", /not a note/);
	fails("song t\ntempo 120\ntrack bass guitar\n C2:16 |\n", /unknown voice guitar/);
	fails("song t\ntempo 20\ntrack bass\n C2:16 |\n", /tempo must be/);
	fails("song t\ntrack bass\n C2:16 |\n", /no tempo/);
	fails("song t\ntempo 120\n", /no tracks/);
	fails("tempo 120\n", /before any song/);
	fails("", /no song/);
	fails("song t\ntempo 120\ntrack bass\n C2:16 |\ntrack bass\n C2:16 |\n", /defined twice/);
	fails("song t\ntempo 120\ntrack bass\n C2:16 |\ntrack arp\n C4:16 | C4:16 |\n", /line 5: track arp has 2 bars, the others have 1/);
	fails("song t\ntempo 120\ntrack bass\n |\n", /empty bar/);
	fails("song t\ntempo 120\ntrack bass\n", /empty/);
	fails("song t\ntempo 120\nnotes here\n", /outside a track/);
	fails("song t\ntempo 120\ntrack bass\n [ C2:16 | ]x256\n [ C2:16 | ]x256\n", /longer than/);
});

// the game songs: one per colour theme, each with a calm version
const THEMES = ["neon", "tramonto", "oceano", "fosforo", "arcade"];
const pcOf = (m) => ((m % 12) + 12) % 12;

test("the game scores parse: every theme has a song and a calm song, 90 to 150 seconds long", () => {
	const r = M.scores();
	assert.deepStrictEqual(r.order, THEMES.flatMap((t) => [t, t + "-calm"]));
	assert.strictEqual(M.song("nope"), null);
	r.order.forEach((n) => {
		const s = M.song(n);
		assert.ok(s.loopDuration >= 90 && s.loopDuration <= 150, n + " lasts " + s.loopDuration.toFixed(1) + " s");
		assert.ok(s.bars >= 32 && s.bars <= 72, n + " has " + s.bars + " bars");
		assert.ok(s.key && s.key.pcs.length === 7, n + " has a key");
		assert.ok(s.events.length > 200);
		for (let i = 1; i < s.events.length; i++) assert.ok(s.events[i].time >= s.events[i - 1].time);
		s.events.forEach((e) => {
			assert.ok(e.time >= 0 && e.time < s.loopDuration, "event inside the loop");
			assert.ok(e.velocity > 0 && e.velocity <= 1);
			assert.ok(e.duration > 0);
			if (e.drum) assert.strictEqual(e.freq, 0); else assert.ok(e.freq >= 30 && e.freq <= 4000, n + " " + e.track + " " + e.freq);
		});
	});
});

test("the game songs are different songs: own key and tempo, own chords, own melody", () => {
	const songs = THEMES.map((t) => M.song(t));
	const sig = (s) => s.key.root + " " + s.key.mode + " " + s.tempo;
	assert.strictEqual(new Set(songs.map(sig)).size, THEMES.length);
	const melody = (s) => M.passEvents(s, 0).filter((e) => e.track === "melody").map((e) => pcOf(e.midi)).slice(0, 24).join(",");
	assert.strictEqual(new Set(songs.map(melody)).size, THEMES.length);
	const chords = (s) => s.plan.map((p) => (s.sections[p.section].chords || []).map((c) => c.symbol).join(" ")).join(" | ");
	assert.strictEqual(new Set(songs.map(chords)).size, THEMES.length);
	songs.forEach((s) => {
		// sections come back in the order (so the variation pass has work), and there are at least five kinds
		assert.ok(Object.keys(s.sections).length >= 5, s.name);
		assert.ok(s.plan.some((p) => p.count > 1), s.name + " repeats a section");
		const kinds = new Set(M.passEvents(s, 0).map((e) => e.drum || e.voice));
		["bass", "arp", "pad", "lead", "kick", "snare", "hat"].forEach((k) => assert.ok(kinds.has(k), s.name + " " + k));
	});
});

test("a calm song is a sparse arrangement of its theme's sections: no drums, slower, no layers", () => {
	THEMES.forEach((t) => {
		const s = M.song(t), c = M.song(t + "-calm");
		assert.ok(c.tempo < s.tempo);
		assert.strictEqual(c.layered, false);
		assert.ok(!c.tracks.some((x) => x.voice === "drums"), t + " calm has no drums");
		c.plan.forEach((p) => assert.strictEqual(c.sections[p.section], s.sections[p.section]));
		assert.strictEqual(c.tracks.find((x) => x.name === "arp").voice, "bell");
	});
});

test("every pitch of every pass belongs to the scale of the song or to the chord at its step", () => {
	M.scores().order.forEach((n) => {
		const s = M.song(n);
		for (let pass = 0; pass < 6; pass++) {
			M.passEvents(s, pass).forEach((e) => {
				if (e.midi === null) return;
				const p = pcOf(e.midi);
				assert.ok(s.key.pcs.includes(p) || (e.chord || []).includes(p), n + " pass " + pass + " " + e.section + " " + e.track + " bar " + e.bar + " step " + e.step + " midi " + e.midi);
			});
		}
	});
});

test("every bass note on the first step of a bar is the written one in every pass", () => {
	M.scores().order.forEach((n) => {
		const s = M.song(n);
		const roots = (pass) => M.passEvents(s, pass).filter((e) => e.voice === "bass" && e.step === 0).map((e) => e.bar + ":" + e.midi + ":" + e.time.toFixed(6));
		const first = roots(0);
		assert.ok(first.length >= s.bars / 2);
		for (let pass = 1; pass < 6; pass++) assert.deepStrictEqual(roots(pass), first, n + " pass " + pass);
	});
});

test("variation is deterministic for a song and a pass, and it does vary the repeats", () => {
	const a = M.parse(M.SCORE).songs, b = M.parse(M.SCORE).songs;
	const strip = (evs) => evs.map((e) => [e.track, e.time, e.midi, e.drum, e.velocity, e.duration]);
	THEMES.forEach((t) => {
		[0, 1, 4].forEach((pass) => assert.deepStrictEqual(strip(M.passEvents(a[t], pass)), strip(M.passEvents(b[t], pass)), t + " pass " + pass));
		const sig = (evs, track) => evs.filter((e) => e.track === track).map((e) => e.time.toFixed(4) + "/" + e.midi + "/" + e.drum).join(" ");
		const p0 = M.passEvents(a[t], 0), p1 = M.passEvents(a[t], 1), p2 = M.passEvents(a[t], 2);
		["melody", "arp", "drums"].forEach((track) => {
			assert.notStrictEqual(sig(p1, track), sig(p0, track), t + " " + track + " varies on the next pass");
			assert.notStrictEqual(sig(p2, track), sig(p1, track), t + " " + track + " differs between passes");
		});
		// in the first pass the first time a section plays it is as written, its return is varied
		const s = a[t], again = s.plan.findIndex((p) => p.occurrence === 1), first = s.plan.findIndex((p) => p.section === s.plan[again].section);
		const inEntry = (k) => p0.filter((e) => e.entry === k && e.track === "melody").map((e) => (e.time - s.plan[k].startBar * s.barDur).toFixed(4) + "/" + e.midi);
		const written = s.sections[s.plan[first].section].tracks.melody;
		assert.strictEqual(inEntry(first).length, written.length);
		assert.notDeepStrictEqual(inEntry(again), inEntry(first), t + " the second " + s.plan[again].section + " is varied");
	});
});

test("the last note of every section (its cadence) never changes", () => {
	THEMES.forEach((t) => {
		const s = M.song(t);
		s.plan.forEach((p, k) => {
			const written = s.sections[p.section].tracks.melody;
			if (!written || !written.length) return;
			const last = written.reduce((a, e) => (e.start >= a.start ? e : a));
			for (let pass = 0; pass < 4; pass++) {
				const evs = M.passEvents(s, pass).filter((e) => e.entry === k && e.track === "melody");
				const end = evs.reduce((a, e) => (e.time >= a.time ? e : a));
				assert.strictEqual(end.midi, last.midi, t + " " + p.section + " pass " + pass);
				assert.ok(Math.abs(end.time - (p.startBar * s.stepsPerBar + last.start) * s.stepDur) < 1e-9);
			}
		});
	});
});

test("the variation rules, one at a time, on a small track", () => {
	const base = { amount: 1, seed: 7, voice: "lead", spb: 16, spBeat: 4, steps: 32, scale: [0, 2, 4, 5, 7, 9, 11], hasChords: false, harmony: () => null };
	const ev = (start, len, midi) => ({ start, len, midi, drum: null, velocity: 1 });
	const pick = (out) => out.map((e) => [e.start, e.len, e.midi]);
	// passing: C4 then E4 -> the last part of C4 becomes D4
	let out = M.varyTrack([ev(0, 4, 60), ev(4, 4, 64), ev(8, 8, 67), ev(16, 16, 72)], Object.assign({}, base, { rules: ["passing"] }));
	assert.deepStrictEqual(pick(out).slice(0, 2), [[0, 2, 60], [2, 2, 62]]);
	// the last note is the cadence: untouched
	assert.deepStrictEqual(out[out.length - 1], ev(16, 16, 72));
	// octave: only inside the range of the track (60..72, give or take 4), never on the first note of the section,
	// never leaving a leap wider than an octave
	out = M.varyTrack([ev(0, 8, 64), ev(8, 8, 60), ev(16, 8, 72), ev(24, 8, 64)], Object.assign({}, base, { rules: ["octave"] }));
	assert.deepStrictEqual(out.map((e) => e.midi), [64, 72, 60, 64]);
	out = M.varyTrack([ev(0, 8, 50), ev(8, 8, 62), ev(16, 16, 74)], Object.assign({}, base, { rules: ["octave"] }));
	assert.deepStrictEqual(out.map((e) => e.midi), [50, 62, 74]);
	// a range given for the voice is a hard limit
	out = M.varyTrack([ev(0, 8, 64), ev(8, 8, 60), ev(16, 8, 64)], Object.assign({}, base, { rules: ["octave"], range: [55, 70] }));
	assert.deepStrictEqual(out.map((e) => e.midi), [64, 60, 64]);
	// rotate: the same rhythm, the pitches passed round inside the bar
	out = M.varyTrack([ev(0, 4, 60), ev(4, 4, 64), ev(8, 4, 67), ev(12, 4, 72), ev(16, 16, 60)], Object.assign({}, base, { rules: ["rotate"] }));
	assert.deepStrictEqual(out.map((e) => e.start), [0, 4, 8, 12, 16]);
	assert.deepStrictEqual(out.slice(0, 4).map((e) => e.midi).sort(), [60, 64, 67, 72]);
	assert.notDeepStrictEqual(out.slice(0, 4).map((e) => e.midi), [60, 64, 67, 72]);
	// anticipate: a note on a beat after a long note starts a step early
	out = M.varyTrack([ev(0, 8, 60), ev(8, 8, 64), ev(16, 16, 60)], Object.assign({}, base, { rules: ["anticipate"] }));
	assert.deepStrictEqual(out.map((e) => [e.start, e.len]), [[0, 7], [7, 9], [16, 16]]);
	// neighbour: a long note dips a scale step and comes back
	out = M.varyTrack([ev(0, 16, 64), ev(16, 16, 60)], Object.assign({}, base, { rules: ["neighbour"] }));
	assert.deepStrictEqual(out.map((e) => e.start), [0, 8, 12, 16]);
	assert.ok([62, 65].includes(out[1].midi) && out[2].midi === 64);
	// off the scale and off the chord nothing is made: no passing tone between C#4 and E4 here
	out = M.varyTrack([ev(0, 4, 61), ev(4, 4, 64), ev(8, 8, 60)], Object.assign({}, base, { rules: ["passing"], scale: [1, 4, 0] }));
	assert.deepStrictEqual(out.map((e) => e.midi), [61, 64, 60]);
	// bass: the first step of a bar never moves; approach leads into the next bar's root
	out = M.varyTrack([ev(0, 12, 48), ev(12, 4, 48), ev(16, 16, 53)], Object.assign({}, base, { voice: "bass", rules: ["approach"] }));
	assert.deepStrictEqual(out[0], ev(0, 12, 48));
	assert.ok([52, 55].includes(out[1].midi), "approach " + out[1].midi);
	assert.deepStrictEqual(out[2], ev(16, 16, 53));
	out = M.varyTrack([ev(0, 4, 48), ev(4, 4, 48), ev(8, 4, 48), ev(12, 4, 48), ev(16, 16, 48)], Object.assign({}, base, { voice: "bass", rules: ["octave", "anticipate"] }));
	assert.deepStrictEqual(out[0], ev(0, 4, 48));
	assert.deepStrictEqual(out[out.length - 1], ev(16, 16, 48));
	// drums: a fill replaces the end of the section's last bar, ghosts go on empty off-beats
	const d = (start, drum) => ({ start, len: 4, midi: null, drum, velocity: 1 });
	const drums = Object.assign({}, base, { voice: "drums", steps: 16 });
	out = M.varyTrack([d(0, "kick"), d(4, "snare"), d(8, "kick"), d(12, "snare")], Object.assign({}, drums, { rules: ["fill"] }));
	assert.ok(out.filter((e) => e.start < 8).length === 2 && out.some((e) => e.start >= 12 && e.len === 1));
	assert.ok(out.filter((e) => e.start >= 8).every((e) => e.len === 1 || e.start === 8));
	out = M.varyTrack([d(0, "hat"), d(4, "hat")], Object.assign({}, drums, { rules: ["ghost"] }));
	assert.ok(out.length > 2 && out.filter((e) => e.start % 4 !== 0).every((e) => e.drum === "hat" && e.start % 2 === 1 && e.velocity < 0.3));
});

test("sections, order and plan: a section declared once plays where the order says", () => {
	const r = M.parse([
		"song t", "tempo 120", "key C major",
		"section a", "chords C G", "track bass", " C2:16 | G1:16 |", "track lead", " E4:16 | D4:16 |",
		"section b", "chords F:8 G:8", "track bass", " F1:8 G1:8 |",
		"order a b a",
	].join("\n")).songs.t;
	assert.strictEqual(r.bars, 5);
	assert.deepStrictEqual(r.plan.map((p) => [p.section, p.startBar, p.bars, p.occurrence, p.count]), [["a", 0, 2, 0, 2], ["b", 2, 1, 0, 1], ["a", 3, 2, 1, 2]]);
	assert.strictEqual(r.loopDuration, 10);
	assert.deepStrictEqual(r.tracks, [{ name: "bass", voice: "bass" }, { name: "lead", voice: "lead" }]);
	// lead is silent in b
	assert.deepStrictEqual(r.events.filter((e) => e.track === "lead").map((e) => e.bar), [0, 1, 3, 4]);
	assert.deepStrictEqual(r.events.filter((e) => e.track === "bass" && e.bar === 2).map((e) => e.chord), [M.chordPcs("F"), M.chordPcs("G")]);
	assert.deepStrictEqual(r.key, { root: "C", mode: "major", pcs: [0, 2, 4, 5, 7, 9, 11] });
	assert.strictEqual(M.entryAt(r, 3), 2);
	assert.strictEqual(M.entryAt(r, 2), 1);
	// without an order the sections play as declared
	const d = M.parse("song t\ntempo 120\nsection x\ntrack bass\n C2:16 |\nsection y\ntrack bass\n D2:16 | D2:16 |\n").songs.t;
	assert.deepStrictEqual(d.plan.map((p) => p.section), ["x", "y"]);
	assert.strictEqual(d.bars, 3);
});

test("from, keep, voice, gain: a song made from another one", () => {
	const r = M.parse([
		"song big", "tempo 120", "key A minor", "layer lead 3", "vary lead 0.5 octave",
		"section a", "track bass", " A1:16 |", "track lead", " A4:8 C5:8 |", "track beat drums", " k:16 |",
		"section b", "track bass", " F1:16 |",
		"order a b a",
		"song small", "from big", "tempo 60", "keep bass lead", "voice lead bell", "gain bass 0.5", "order a b",
	].join("\n")).songs;
	const s = r.small;
	assert.strictEqual(s.tempo, 60);
	assert.deepStrictEqual(s.tracks, [{ name: "bass", voice: "bass" }, { name: "lead", voice: "bell" }]);
	assert.strictEqual(s.layered, false);
	assert.deepStrictEqual(s.vary, r.big.vary);
	assert.deepStrictEqual(s.plan.map((p) => p.section), ["a", "b"]);
	assert.strictEqual(s.sections.a, r.big.sections.a);
	assert.ok(s.events.filter((e) => e.track === "bass").every((e) => e.velocity === 0.5));
	assert.ok(!s.events.some((e) => e.drum));
	assert.strictEqual(s.key.mode, "minor");
	assert.deepStrictEqual(M.tracksAt(r.big, 0), ["bass", "beat"]);
	assert.deepStrictEqual(M.tracksAt(r.big, 3), ["bass", "lead", "beat"]);
	assert.deepStrictEqual(M.tracksAt(s, 0), ["bass", "lead"]);
});

test("chord symbols: qualities, extensions and a bass note", () => {
	assert.deepStrictEqual(M.chordPcs("C"), [0, 4, 7]);
	assert.deepStrictEqual(M.chordPcs("Am"), [9, 0, 4]);
	assert.deepStrictEqual(M.chordPcs("Bbmaj7"), [10, 2, 5, 9]);
	assert.deepStrictEqual(M.chordPcs("F#m7"), [6, 9, 1, 4]);
	assert.deepStrictEqual(M.chordPcs("C7sus4"), [0, 5, 7, 10]);
	assert.deepStrictEqual(M.chordPcs("Em9"), [4, 7, 11, 2, 6]);
	assert.deepStrictEqual(M.chordPcs("A/G"), [9, 1, 4, 7]);
	assert.strictEqual(M.chordPcs("Cmaj13"), null);
	assert.strictEqual(M.chordPcs("H"), null);
});

test("errors of the song language carry the line number", () => {
	const head = "song t\ntempo 120\n";
	fails(head + "key C blues\n", /line 3: key needs a root and a mode/);
	fails(head + "section a\nchords C Xm\ntrack bass\n C2:16 | C2:16 |\n", /line 4: "Xm" is not a chord/);
	fails(head + "section a\nchords C\ntrack bass\n C2:16 | C2:16 |\n", /line 4: the chords of a have 1 bars, the tracks have 2/);
	fails(head + "section a\ntrack bass\n C2:16 |\nsection a\ntrack bass\n C2:16 |\n", /line 6: section a is defined twice/);
	fails(head + "section a\ntrack bass\n C2:16 |\norder a b\n", /line 6: no section b/);
	fails(head + "section a\ntrack bass\n C2:16 |\nlayer lead 2\n", /line 6: no track lead/);
	fails(head + "section a\ntrack bass\n C2:16 |\nlayer bass 4\n", /layer needs a track and a level 0..3/);
	fails(head + "section a\ntrack bass\n C2:16 |\nvary bass 0.5 wobble\n", /unknown rule wobble/);
	fails(head + "section a\ntrack bass\n C2:16 |\nvary bass 0.5 fill\n", /line 6: rule fill does not apply to track bass/);
	fails(head + "section a\ntrack bass\n C2:16 |\nvary bass 2 octave\n", /vary needs a track, an amount 0..1/);
	fails(head + "section a\ntrack bass\n C2:16 |\nsection b\ntrack bass drums\n k:16 |\n", /line 7: track bass plays bass in another section/);
	fails(head + "section e\n", /line 3: section e has no tracks/);
	fails("song a\ntempo 100\ntrack bass\n C2:16 |\nsong b\nfrom c\n", /line 6: from needs a song defined above/);
	fails("song a\ntempo 100\ntrack bass\n C2:16 |\nsong b\ntempo 90\nfrom a\n", /line 7: from must come right after song/);
	fails("song a\ntempo 100\ntrack bass\n C2:16 |\nsong b\nfrom a\nbar 12\n", /keeps its grid/);
	fails("song a\ntempo 100\ntrack bass\n C2:16 |\nsong b\nfrom a\nvoice bass drums\n", /cannot play drums/);
	fails("song a\ntempo 100\ntrack bass\n C2:16 |\nsong b\nfrom a\ngain bass 0\n", /gain needs a track and a factor/);
});

test("game intensity: the ball waiting is 0, then blocks left, multiball and the last life push it up", () => {
	const g = (o) => Object.assign({ state: "Playing", left: 60, total: 60, lives: 3, balls: 1 }, o);
	assert.strictEqual(M.intensity(g({ state: "Starting" })), 0);
	assert.strictEqual(M.intensity(g({ state: "Transition" })), 0);
	assert.strictEqual(M.intensity(null), 0);
	assert.strictEqual(M.intensity(g()), 1);
	assert.strictEqual(M.intensity(g({ left: 41 })), 1);
	assert.strictEqual(M.intensity(g({ left: 39 })), 2);
	assert.strictEqual(M.intensity(g({ left: 10 })), 2);
	assert.strictEqual(M.intensity(g({ left: 6 })), 3);
	assert.strictEqual(M.intensity(g({ left: 2, total: 8 })), 3);
	assert.strictEqual(M.intensity(g({ balls: 3 })), 2);
	assert.strictEqual(M.intensity(g({ lives: 1 })), 2);
	assert.strictEqual(M.intensity(g({ lives: 1, balls: 2 })), 3);
	assert.strictEqual(M.intensity(g({ left: 20, lives: 1, balls: 5 })), 3);
});

test("the layers of every game song: pad, bass and hats always, the melody from 1, arpeggio and drums from 2", () => {
	THEMES.forEach((t) => {
		const s = M.song(t);
		assert.ok(s.layered);
		assert.deepStrictEqual(M.tracksAt(s, 0), ["pad", "bass", "hats"]);
		assert.deepStrictEqual(M.tracksAt(s, 1), ["pad", "bass", "hats", "melody"]);
		assert.deepStrictEqual(M.tracksAt(s, 2), ["pad", "bass", "hats", "arp", "drums", "melody"]);
		assert.deepStrictEqual(M.tracksAt(s, 3), ["pad", "bass", "hats", "arp", "drums", "melody"]);
		assert.ok(s.bright[3] > s.bright[0]);
		M.passEvents(s, 0).forEach((e) => assert.strictEqual(e.layer, s.layers[e.track]));
	});
});

test("a theme change finds the same entry of the order in the other song", () => {
	const neon = M.song("neon"), arcade = M.song("arcade"), oceano = M.song("oceano");
	// neon bar 6 is in entry 1 (a, bars 4-11): arcade entry 1 is also a, bars 4-11
	assert.strictEqual(M.matchBar(neon, 6, arcade), 6);
	assert.strictEqual(M.matchBar(neon, 11, oceano), 11);
	// neon entry 6 (b) -> arcade entry 6 (a), the same bar inside it
	assert.strictEqual(M.matchBar(neon, neon.plan[6].startBar + 2, arcade), arcade.plan[6].startBar + 2);
	// past the end of a shorter order: the start of the song
	assert.strictEqual(M.matchBar(arcade, arcade.plan[8].startBar, oceano), 0);
	// an offset longer than the other entry: the start of that entry (fosforo a has 16 bars, neon a 8)
	assert.strictEqual(M.matchBar(M.song("fosforo"), 20, neon), neon.plan[1].startBar);
});

test("voices turn notes and drum hits into layers in the sounds format", () => {
	const wrap = (l) => ({ volume: 1, gap: 0, priority: 1, pitch: null, layers: [l] });
	["bass", "arp", "bell", "pad", "lead"].forEach((v) => {
		const layers = M.noteLayers(v, 220, 0.5, 0.8);
		assert.ok(layers.length >= 2);
		layers.forEach((l) => assert.deepStrictEqual(S.check(v, wrap(l)), []));
	});
	Object.keys(M.DRUMS).forEach((d) => {
		const layers = M.drumLayers(d, 0.6);
		assert.ok(layers.length >= 1);
		layers.forEach((l) => assert.deepStrictEqual(S.check(d, wrap(l)), []));
	});
	assert.deepStrictEqual(M.noteLayers("nope", 220, 1, 1), []);
	assert.ok(M.noteLayers("bass", 100, 1, 1.0)[0].hold > 0.8);
	assert.ok(M.drumLayers("kick", 0.5)[0].gain < M.drumLayers("kick", 1)[0].gain);
});

'use strict';
// Music that loops: loopable FLAC and game music played by vgmstream.
// With "Loop forever" on in vgmstream's preferences, foobar2000's clock just counts on, and the
// length it gives is the start, a few rounds of the loop and a fade that never comes. Here the
// clock goes back to the start of the loop when the music does, and the length is one pass.
// Without "Loop forever" the music plays for the length it says, so nothing is changed then.
// Nothing tells a skin whether that is on. It shows when a track plays on past its length, and
// that is remembered ('loops.forever') until one ends at its length again.

const Loops = {
	TF: fb.TitleFormat('$info(loop_start)|$info(loop_end)|$info(samplerate)'), // only vgmstream fills these in
	now: null, L: 0, last: -1,

	// where a track's loop starts and ends, in seconds; null when it has none
	of(h) {
		const m = h ? /^(\d+)\|(\d+)\|(\d+)$/.exec(this.TF.EvalWithMetadb(h)) : null, a = m ? +m[1] / +m[3] : 0, b = m ? +m[2] / +m[3] : 0;
		return b - a > 0.05 && b < Infinity ? { a, b } : null;
	},
	get on() { return Settings.get('loops.forever'); },
	// how long a track is as it is shown
	span(h) { const o = this.on ? this.of(h) : null; return o ? o.b : h.Length; },

	// the playing track
	get len() { return this.now && this.on ? this.now.b : fb.PlaybackLength; },
	get at() { return this.fold(fb.PlaybackTime); },
	fold(t) { const o = this.now; return o && t >= o.b && this.on ? o.a + (t - o.b) % (o.b - o.a) : t; },

	read() { this.over(); this.now = fb.IsPlaying ? this.of(fb.GetNowPlaying()) : null; this.L = fb.PlaybackLength; this.last = -1; },
	// every second; true when "Loop forever" turns out to be on
	second() {
		if (!this.now || !(this.L > 0)) return false;
		this.last = fb.PlaybackTime;
		if (this.on || this.last < this.L + 0.5) return false;
		Settings.set('loops.forever', true);
		return true;
	},
	// a track is over; true when it ended by itself, so "Loop forever" is off
	over() {
		const ended = !!this.now && this.on && this.last >= this.L - 1.5 && this.last <= this.L + 0.1;
		this.now = null; this.last = -1;
		if (ended) Settings.set('loops.forever', false);
		return ended;
	},
};
try { Loops.read(); } catch (e) { /* nothing playing */ }

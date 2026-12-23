'use strict';
// Flip the record: at the end of a side the music stops until you play the other one, as on a
// turntable (or for ten seconds). Off unless chosen ('flip.mode': off, pause, wait).
//
// When the last track of a side starts, foobar2000's own "Stop after current" is switched on;
// when the music then stops, `waiting` says which side comes next. Only for sides (A1, B2 …)
// of one release that follow each other in the playlist, played in order and with nothing in
// the queue. A second copy of the record, a CD or a file carries on as usual.

const Flip = {
	PAUSE: 10,
	armed: null,    // the side that comes next, while its "Stop after current" is on
	waiting: null,  // the same once the side has ended: { pl, i, h, last, name, tracks, len, turn, done, until }
	TF: fb.TitleFormat(TAG.POS + '$char(1)%album artist%|%album%|%discogs_release_id%$char(1)[%title%]$char(1)$if2(%discogs_format%,%media%)'),
	timer: 0, soon: 0,

	read(h) { const [pos, rel, title, fmt] = this.TF.EvalWithMetadb(h).split('\u0001'); return { h, pos, rel, title, fmt, side: sideOf(pos), len: h.Length }; },
	// A, B are one record, C, D the next; AA is the other side of A (many singles)
	place(side) { return side.charCodeAt(0) - 65 + (side.length > 1 ? 26 : 0); },
	id(h) { return h.RawPath + '#' + h.SubSong; },

	// the side after the playing track, or null when something else (or nothing) comes next
	next() {
		if (Settings.get('flip.mode') === 'off' || !fb.IsPlaying || plman.PlaybackOrder > 1) return null;
		const q = plman.GetPlaybackQueueHandles();
		if (q && q.Count) return null;
		const loc = plman.GetPlayingItemLocation(), now = fb.GetNowPlaying();
		if (!now || !loc || !loc.IsValid) return null;
		const hs = plman.GetPlaylistItems(loc.PlaylistIndex), at = loc.PlaylistItemIndex;
		if (at + 1 >= hs.Count || this.id(hs[at]) !== this.id(now)) return null;
		const a = this.read(hs[at]), b = this.read(hs[at + 1]);
		if (!a.side || !b.side || a.rel !== b.rel || a.side === b.side) return null;
		const single = a.side === 'A' && b.side === 'AA', pa = this.place(a.side), pb = this.place(b.side);
		if (!single && pb <= pa) return null; // side A again: another copy
		const other = !single && (pa >> 1) !== (pb >> 1); // on another record
		if (other && !Settings.get('flip.discs')) return null;
		const tracks = [];
		for (let i = at + 1; i < hs.Count && tracks.length < 60; i++) { const t = this.read(hs[i]); if (t.rel !== b.rel || t.side !== b.side) break; tracks.push(t); }
		const kind = Media.kindOf(a.fmt), thing = kind === 'cassette' || kind === 'reel' ? 'tape' : 'record';
		return { pl: loc.PlaylistIndex, i: at + 1, h: hs[at + 1], last: now, name: 'side ' + b.side, tracks, len: tracks.reduce((s, t) => s + Math.max(0, t.len), 0),
			done: `Side ${a.side} has finished`, turn: other ? `Put on ${thing} ${(pb >> 1) + 1}` : `Turn the ${thing} over` };
	},
	// a track started, or what follows it may have changed
	check() {
		const n = this.next();
		if (n) {
			if (!this.armed && fb.StopAfterCurrent) return; // switched on by you: left alone
			this.armed = n;
			if (!fb.StopAfterCurrent) fb.StopAfterCurrent = true;
		} else this.disarm();
	},
	checkSoon() { if (this.soon) clearTimeout(this.soon); this.soon = setTimeout(() => { this.soon = 0; this.stale(); this.check(); }, 250); },
	disarm() { if (!this.armed) return; this.armed = null; if (fb.StopAfterCurrent) fb.StopAfterCurrent = false; },
	started() { this.armed = null; this.clear(); this.check(); },
	// reason: 0 stopped by you, 1 the end of the track, 2 another one starts, 3 foobar2000 closes
	stopped(reason) {
		const n = this.armed;
		if (reason === 2) return;
		this.disarm();
		if (reason !== 1 || !n) { this.clear(); return; }
		this.waiting = n;
		log('flip: ' + n.done.toLowerCase());
		if (Settings.get('flip.mode') === 'pause') {
			n.until = Date.now() + this.PAUSE * 1000;
			this.timer = window.SetInterval(() => { if (!this.waiting) return; if (Date.now() >= this.waiting.until) this.play(); else App.np.flipChanged(); }, 500);
		}
	},
	clear() { if (this.timer) { window.ClearInterval(this.timer); this.timer = 0; } const was = this.waiting; this.waiting = null; return !!was; },
	// the playlist changed while waiting: is the side still there?
	stale() {
		const w = this.waiting;
		if (!w) return;
		if (w.pl < plman.PlaylistCount) {
			const hs = plman.GetPlaylistItems(w.pl);
			if (w.i < hs.Count && this.id(hs[w.i]) === this.id(w.h)) return;
			for (let i = 0; i < hs.Count; i++) if (this.id(hs[i]) === this.id(w.h)) { w.i = i; return; } // moved
		}
		this.clear(); App.bars(b => b.refresh()); App.repaint();
	},
	secs() { const w = this.waiting; return w && w.until ? Math.max(0, Math.ceil((w.until - Date.now()) / 1000)) : 0; },
	play() {
		this.stale();
		const w = this.waiting;
		if (!w) { fb.Play(); return; }
		this.clear();
		plman.ExecutePlaylistDefaultAction(w.pl, w.i);
	},
	// play / pause, from any button or key of the skin
	toggle() { if (this.waiting && !fb.IsPlaying) this.play(); else if (fb.IsPlaying) fb.PlayOrPause(); else fb.Play(); },
	// the stop button while waiting: enough for tonight
	stop() { if (this.clear()) { App.bars(b => b.refresh()); if (App.small) App.mini.refresh(); App.repaint(); } fb.Stop(); },
	set(mode) { Settings.set('flip.mode', mode); this.check(); },
};

'use strict';
// Waveforms for the player bar: how loud each moment of a track is, read once by
// foobar2000's own decoder and kept in the skin's database, so the next time is
// instant. Music files are only read. One track is read at a time, the playing one
// first; a track no longer wanted is dropped at once.
//   Waveforms.want(handles)   what the bar shows now, most urgent first
//   Waveforms.peek(handle)    { v: loudness 0..1 per point, n: points ready, done } or null
//                             (failed: true when the track cannot be read)

const Waveforms = {
	POINTS: 1200, KEEP: 10000, // about 1.3 KB a track in the database
	CODE: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',
	TF: fb.TitleFormat('%length_samples%|%samplerate%|%__md5%'), // new audio under the same name is read again
	mem: new Map(), keys: new Map(), first: '', quiet: 0, timer: 0, queue: [], now: '', added: 0, ready: false, onChange: null, lastTell: 0,

	// (looked up on every redraw, so kept until the bar asks for other tracks)
	key(h) {
		const id = h.RawPath + '|' + h.SubSong;
		let k = this.keys.get(id);
		if (!k) this.keys.set(id, k = id + '|' + this.TF.EvalWithMetadb(h));
		return k;
	},
	// a jump was asked for: the drive serves that first. Tracks other than the playing one
	// stop being read for two seconds.
	pause() {
		this.quiet = Date.now() + 2000;
		if (!this.timer) this.timer = setTimeout(() => { this.timer = 0; if (Date.now() < this.quiet - 50) this.pause2(); else this.next(); }, 2000);
	},
	pause2() { this.timer = setTimeout(() => { this.timer = 0; if (Date.now() < this.quiet - 50) this.pause2(); else this.next(); }, 500); },
	// streams have no fixed length, so there is nothing to draw
	can(h) { return !!h && h.Length > 0 && !/^(https?|mms|rtsp|icy):/i.test(h.RawPath); },

	init() {
		if (this.ready) return;
		this.ready = true;
		Db.exec('CREATE TABLE IF NOT EXISTS waveform (key TEXT PRIMARY KEY, data TEXT NOT NULL, used INTEGER NOT NULL)');
	},
	encode(v) { let s = ''; for (let i = 0; i < v.length; i++) s += this.CODE[Math.max(0, Math.min(63, Math.round(v[i] * 63)))]; return s; },
	decode(s) { const v = new Float32Array(s.length); for (let i = 0; i < v.length; i++) v[i] = Math.max(0, this.CODE.indexOf(s[i])) / 63; return v; },

	peek(h) { return h ? this.mem.get(this.key(h)) || null : null; },
	want(list) {
		this.queue = []; this.keys.clear();
		this.first = list.length && this.can(list[0]) ? this.key(list[0]) : '';
		for (const h of list) {
			if (!this.can(h)) continue;
			const k = this.key(h);
			if (this.mem.has(k)) { const m = this.mem.get(k); this.mem.delete(k); this.mem.set(k, m); if (m.done || m.failed || this.now === k) { if (this.now === k) this.queue.push([k, h]); continue; } }
			else { const m = this.saved(k); if (m) { this.mem.set(k, m); continue; } }
			this.queue.push([k, h]);
		}
		for (const k of this.mem.keys()) { if (this.mem.size <= 200) break; if (k !== this.now) this.mem.delete(k); }
		this.next();
	},
	saved(k) {
		try {
			this.init();
			const r = Db.query('SELECT data FROM waveform WHERE key = ?', [k]);
			if (!r.length || r[0].data.length !== this.POINTS) return null;
			Db.exec('UPDATE waveform SET used = ? WHERE key = ?', [Date.now(), k]);
			return { v: this.decode(r[0].data), n: this.POINTS, done: true };
		} catch (e) { log('waveform not read back:', e.message); return null; }
	},
	async next() {
		if (this.now || !this.queue.length) return;
		if (this.queue[0][0] !== this.first && Date.now() < this.quiet - 50) return; // (pause() comes back)
		const [k, h] = this.queue[0], m = { v: new Float32Array(this.POINTS), n: 0, done: false }, t0 = Date.now();
		this.now = k; this.mem.set(k, m);
		try {
			const all = await utils.GetWaveformAsync(h, this.POINTS, 0, 0, (part, at) => {
				if (!this.queue.length || this.queue[0][0] !== k) return false; // something else is playing now
				if (k !== this.first && Date.now() < this.quiet) return false;
				m.v.set(part, at); m.n = Math.max(m.n, at + part.length);
				this.tell(false);
				return true;
			});
			m.v = all; m.n = this.POINTS; m.done = true;
			this.save(k, all);
			if (!this.told) { this.told = true; log(`waveform: first one read in ${Date.now() - t0} ms`); }
		} catch (e) {
			if (!this.queue.length || this.queue[0][0] !== k || (k !== this.first && Date.now() < this.quiet)) this.mem.delete(k); // dropped on purpose: read again when wanted
			else { m.failed = true; log('waveform: this track cannot be read:', (e && e.message) || String(e)); }
		}
		this.now = '';
		this.queue = this.queue.filter(q => q[0] !== k || !(m.done || m.failed));
		this.tell(true);
		this.next();
	},
	save(k, v) {
		try {
			this.init();
			Db.exec('INSERT OR REPLACE INTO waveform(key, data, used) VALUES (?, ?, ?)', [k, this.encode(v), Date.now()]);
			// now and then, the ones not played for longest go
			if (this.added++ % 50 === 0) Db.exec('DELETE FROM waveform WHERE key IN (SELECT key FROM waveform ORDER BY used DESC LIMIT -1 OFFSET ?)', [this.KEEP]);
		} catch (e) { log('waveform not saved:', e.message); }
	},
	// while a track is being read, at most a dozen redraws a second
	tell(force) {
		const t = Date.now();
		if (!this.onChange || (!force && t - this.lastTell < 80)) return;
		this.lastTell = t;
		this.onChange();
	},
};

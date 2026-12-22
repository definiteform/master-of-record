'use strict';
// Lyrics from LRCLIB (lrclib.net), a free and open lyrics database, for tracks that
// have none of their own. Only the Lyrics screen asks, one track at a time, and what
// it finds is kept in the skin's database, so a track is looked up once. Music files
// are never written to.
//
// What is sent: the track's title, artist, album and length.
// What counts as a match: the same title and artist. Synced lyrics must also be for a
// recording of the same length (within 3 seconds), or the lines would drift.

const LRCLIB = 'https://lrclib.net/api/';
const LRCLIB_UA = 'MasterOfRecord/' + MOR.version + ' (foobar2000 skin; looks up lyrics)';
const LYRICS_MISS_DAYS = 14; // LRCLIB grows: a track it did not have is asked for again after this

const OnlineLyrics = {
	chain: Promise.resolve(), lastCall: 0,

	// ------------------------------------------------------------ comparing names
	norm(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); },
	// "Song (2011 Remaster)", "Song - Mono Version", "Song (feat. X)" -> "Song"
	cleanTitle(s) {
		const extra = '(?:[^()\\[\\]]*\\b(?:remaster(?:ed)?|re-?master|mono|stereo|bonus track|(?:album|single|lp|original|radio) (?:version|edit|mix))\\b[^()\\[\\]]*|(?:feat\\.?|ft\\.?|featuring)\\s[^()\\[\\]]*)';
		const out = String(s || '').replace(new RegExp(`\\s*[(\\[]${extra}[)\\]]`, 'gi'), '').replace(new RegExp(`\\s+[-\u2013]\\s+${extra}$`, 'i'), '').replace(/\s+(?:feat\.?|ft\.?|featuring)\s.*$/i, '').trim();
		return out || String(s || '');
	},
	mainArtist(s) { return String(s || '').split(/\s*(?:[,;\/]|\s&\s|\s\+\s|\bfeat\.?\s|\bft\.?\s|\bfeaturing\s|\bwith\s|\bvs\.?\s)\s*/i)[0].trim() || String(s || ''); },
	sameArtist(a, b) {
		const x = this.norm(a).replace(/^the /, ''), y = this.norm(b).replace(/^the /, '');
		if (!x || !y) return false;
		const p = this.norm(this.mainArtist(a)).replace(/^the /, ''), r = this.norm(this.mainArtist(b)).replace(/^the /, '');
		return x === y || p === y || x === r || p === r; // "A & B" is also found under "A"
	},
	matches(q, r) { return this.norm(this.cleanTitle(q.title)) === this.norm(this.cleanTitle(r.trackName || r.name)) && this.sameArtist(q.artist, r.artistName); },

	// ------------------------------------------------------------ what was found before
	key(q) { return 'lyrics|' + [q.artist, q.title, q.album].map(s => this.norm(s)).join('|') + '|' + Math.round(q.secs || 0); },
	saved(q) {
		const s = Db.getCache(this.key(q));
		if (!s || (s.status === 'none' && Date.now() - s.at > LYRICS_MISS_DAYS * 86400000)) return null;
		return s;
	},
	save(q, s) { s.at = Date.now(); Db.setCache(this.key(q), s); return s; },
	count() { const r = Db.query("SELECT COUNT(*) AS n FROM cache WHERE key LIKE 'lyrics|%' AND json LIKE '%\"status\":\"ok\"%'"); return r.length ? r[0].n : 0; },
	forget() { Db.exec("DELETE FROM cache WHERE key LIKE 'lyrics|%'"); },

	// ------------------------------------------------------------ asking LRCLIB
	// one request at a time, at least 300 ms apart, as LRCLIB asks; null = it has no such track
	async get(path, params) {
		const qs = Object.entries(params).filter(p => p[1]).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
		for (let attempt = 0; attempt < 2; attempt++) {
			const wait = this.lastCall + 300 - Date.now();
			if (wait > 0) await new Promise(r => setTimeout(r, wait));
			this.lastCall = Date.now();
			const r = await http.RequestAsync(LRCLIB + path + '?' + qs, { Headers: { 'User-Agent': LRCLIB_UA }, Timeout: 20000 }).Result;
			if (r.Status === 200) return JSON.parse(r.Body);
			if (r.Status === 404 || r.Status === 400) return null;
			if (attempt || (r.Status !== 429 && r.Status !== 503)) throw new Error('LRCLIB answered ' + r.Status);
			await new Promise(res => setTimeout(res, 5000));
		}
		return null;
	},

	// the best of LRCLIB's answers: synced for this very recording, else the words alone
	best(q, list, not) {
		const ok = (list || []).filter(r => r && !not.includes(r.id) && this.matches(q, r));
		const off = r => (q.secs > 0 && r.duration > 0 ? Math.abs(r.duration - q.secs) : 1e6);
		ok.sort((a, b) => off(a) - off(b));
		const synced = ok.find(r => r.syncedLyrics && off(r) <= 3);
		if (synced) return { status: 'ok', synced: true, id: synced.id, text: synced.syncedLyrics };
		if (ok.length && ok[0].instrumental && off(ok[0]) <= 3) return { status: 'instrumental', id: ok[0].id };
		const plain = ok.find(r => r.plainLyrics || r.syncedLyrics);
		if (plain) return { status: 'ok', synced: false, id: plain.id, text: plain.plainLyrics || plain.syncedLyrics.replace(/\[[\d:.]+\]\s?/g, '') };
		return null;
	},

	async lookup(q, not) {
		const secs = Math.round(q.secs || 0), all = [];
		if (secs >= 1 && secs <= 3600) {
			const r = await this.get('get', { track_name: q.title, artist_name: q.artist, album_name: q.album, duration: secs });
			if (r) all.push(r);
			const b = this.best(q, all, not);
			if (b && (b.synced || b.status === 'instrumental')) return b;
		}
		const tries = [[q.title, q.artist]], t = this.cleanTitle(q.title), a = this.mainArtist(q.artist);
		if (t !== q.title || a !== q.artist) tries.push([t, a]);
		for (const [title, artist] of tries) {
			const list = await this.get('search', { track_name: title, artist_name: artist });
			if (Array.isArray(list)) all.push(...list);
			const b = this.best(q, all, not);
			if (b) return b;
		}
		return this.best(q, all, not);
	},

	// q: { title, artist, album, secs }. wanted() is asked just before a request goes out, so
	// skipping through a playlist does not look up every track on the way.
	find(q, wanted) {
		const job = this.chain.then(async () => {
			if (!wanted()) return null;
			const old = Db.getCache(this.key(q)), not = (old && old.not) || [], t0 = Date.now();
			const s = (await this.lookup(q, not)) || { status: 'none' };
			if (not.length) s.not = not;
			log(`lyrics: LRCLIB ${s.status === 'ok' ? (s.synced ? 'had synced lyrics' : 'had plain lyrics') : s.status === 'instrumental' ? 'says it is an instrumental' : 'had none'} (${Date.now() - t0} ms)`);
			return this.save(q, s);
		});
		this.chain = job.catch(() => {});
		return job;
	},

	// "Wrong lyrics": never offer these for this track again
	reject(q) {
		const s = Db.getCache(this.key(q));
		if (s && s.id) this.save(q, { status: 'rejected', not: [...(s.not || []), s.id] });
	},
};

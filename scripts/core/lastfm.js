'use strict';
// Last.fm play counts from a file. Since December 2026 Last.fm answers play-count
// questions only for paid API keys, so the skin does not ask Last.fm: you import an
// export of your listening once in a while, and the counts come from that.
//
// Import accepts:
//   - Georgia-ReBORN's lastfm-import.json  { "artist|title": count }
//   - a CSV of your scrobbles (one row per play: artist, album, track, date; with or
//     without a header row naming the columns)
//   - a JSON export of your scrobbles (a list of plays with artist and track/name)
// It is turned into master-of-record\lastfm-counts.json; the file you pick is only read.
// Counts are matched on artist and title, ignoring case (as Last.fm's own track pages).
// Shown counts are the larger of this and any Last.fm count in your tags.

const LASTFM_FILE = MOR.dataDir + 'lastfm-counts.json';
const LASTFM_MAX_BYTES = 200 * 1024 * 1024;

function lastfmKey(artist, title) { return `${String(artist || '').trim().toLowerCase()}|${String(title || '').trim().toLowerCase()}`; }

const LastfmCounts = {
	map: null,   // Map(key -> count)
	info: null,  // { made, source, kind, tracks, scrobbles }

	load() {
		if (this.map) return;
		this.map = new Map(); this.info = null;
		if (!utils.IsFile(LASTFM_FILE)) return;
		try {
			const t0 = Date.now(), j = JSON.parse(utils.ReadTextFile(LASTFM_FILE, 65001));
			for (const [k, v] of Object.entries(j.counts || {})) { const n = Math.floor(Number(v)); if (n > 0) this.map.set(k, n); }
			this.info = { made: j.made || '', source: j.source || '', kind: j.kind || '', tracks: this.map.size, scrobbles: j.scrobbles || 0 };
			log(`Last.fm counts: ${this.map.size} tracks read in ${Date.now() - t0} ms`);
		} catch (e) { log('Last.fm counts file unreadable:', e.message); }
	},
	has() { this.load(); return this.map.size > 0; },
	get(artist, title) { this.load(); return this.map.size ? this.map.get(lastfmKey(artist, title)) || 0 : 0; },
	// the count to show: the larger of the tag's and the imported one
	best(tagValue, artist, title) { return Math.max(parseInt(tagValue, 10) || 0, this.get(artist, title)); },

	// ------------------------------------------------------------ import
	importFrom(path) {
		path = String(path || '').trim().replace(/^"(.*)"$/, '$1');
		if (!path) throw new Error('no file given');
		if (!utils.IsFile(path)) throw new Error('there is no file at that place');
		if (utils.GetFileSize && utils.GetFileSize(path) > LASTFM_MAX_BYTES) throw new Error('the file is too large');
		const t0 = Date.now(), text = utils.ReadTextFile(path, 65001).replace(/^\uFEFF/, '');
		const counts = new Map();
		let kind = '', scrobbles = 0;
		const addPlay = (artist, title, n = 1) => {
			if (!artist || !title || typeof artist !== 'string' || typeof title !== 'string') return;
			const k = lastfmKey(artist, title);
			if (k.length > 600) return;
			counts.set(k, (counts.get(k) || 0) + n); scrobbles += n;
		};
		const first = text.trimStart()[0];
		if (first === '{' || first === '[') {
			let j;
			try { j = JSON.parse(text); } catch (e) { throw new Error('the file looks like JSON but does not read as JSON'); }
			const vals = j && !Array.isArray(j) ? Object.values(j) : [];
			if (vals.length && vals.every(v => typeof v === 'number') && Object.keys(j).every(k => k.includes('|'))) {
				kind = 'counts (artist|title)';
				for (const [k, v] of Object.entries(j)) { const n = Math.floor(v); const p = k.indexOf('|'); if (n > 0) addPlay(k.slice(0, p), k.slice(p + 1), n); }
			} else if (j && j.counts && typeof j.counts === 'object' && !Array.isArray(j.counts)) {
				kind = 'counts (Master of Record)';
				for (const [k, v] of Object.entries(j.counts)) { const n = Math.floor(Number(v)); const p = k.indexOf('|'); if (n > 0 && p > 0) addPlay(k.slice(0, p), k.slice(p + 1), n); }
			} else {
				kind = 'scrobbles (JSON)';
				const text1 = v => typeof v === 'string' ? v : v && typeof v === 'object' ? (v['#text'] || v.name || v.text || '') : '';
				const walk = (v, depth) => {
					if (depth > 6 || !v || typeof v !== 'object') return;
					if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return; }
					const artist = text1(v.artist || v.artistName || v.Artist), title = text1(v.name || v.track || v.title || v.trackName || v.Track || v.Title);
					if (artist && title && typeof (v.name || v.track || v.title || v.trackName || v.Track || v.Title) !== 'object') { addPlay(artist, title); return; }
					for (const x of Object.values(v)) if (x && typeof x === 'object') walk(x, depth + 1);
				};
				walk(j, 0);
			}
		} else {
			kind = 'scrobbles (CSV)';
			const rows = this.csv(text);
			if (!rows.length) throw new Error('the file is empty');
			const head = rows[0].map(c => c.trim().toLowerCase());
			let ai = head.findIndex(c => /^(artist|artist ?name|artist_name)$/.test(c));
			let ti = head.findIndex(c => /^(track|title|song|name|track ?name|track_name|song ?title)$/.test(c));
			let start = 1;
			if (ai < 0 || ti < 0) { ai = 0; ti = 2; start = 0; } // no header: artist, album, track, date
			for (let i = start; i < rows.length; i++) { const r = rows[i]; if (r.length > Math.max(ai, ti)) addPlay(r[ai], r[ti]); }
		}
		if (!counts.size) throw new Error('no plays were found in it (it needs an artist and a track title for each)');
		const out = { version: 1, made: new Date().toISOString(), source: path.slice(path.lastIndexOf('\\') + 1), kind, scrobbles, counts: Object.fromEntries(counts) };
		if (!utils.WriteTextFile(LASTFM_FILE, JSON.stringify(out), false, 65001)) throw new Error('could not save ' + LASTFM_FILE);
		this.map = null; this.load();
		log(`Last.fm counts: imported ${counts.size} tracks (${scrobbles} plays) from a ${kind} file in ${Date.now() - t0} ms`);
		return { tracks: counts.size, scrobbles, kind };
	},

	// a small CSV reader: commas, quoted fields with "" inside, any line ending
	csv(text) {
		const rows = [];
		let row = [], cell = '', q = false;
		for (let i = 0; i < text.length; i++) {
			const ch = text[i];
			if (q) {
				if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
				else cell += ch;
			} else if (ch === '"') q = true;
			else if (ch === ',') { row.push(cell); cell = ''; }
			else if (ch === '\n' || ch === '\r') {
				if (ch === '\r' && text[i + 1] === '\n') i++;
				row.push(cell); cell = '';
				if (row.length > 1 || row[0] !== '') rows.push(row);
				row = [];
			} else cell += ch;
		}
		row.push(cell);
		if (row.length > 1 || row[0] !== '') rows.push(row);
		return rows;
	},

	remove() {
		try { if (utils.IsFile(LASTFM_FILE)) utils.RemovePath(LASTFM_FILE); } catch (e) { log('Last.fm counts: could not remove:', e.message); }
		this.map = null; this.info = null;
	},
};

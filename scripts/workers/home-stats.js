'use strict';
// Runs in a background Worker (Worker.RunAsync): reads the whole library in
// ONE title-format batch, groups tracks into albums, and returns only the small
// result the Home screen needs. It also copies the Discogs tags it sees into
// the skin's database in a single transaction, so the Discogs record grows
// without ever writing to music files.
//
// It must be self-contained: RunAsync recreates it from source in the Worker.

function homeStatsJob(fields, limits, dbPath) {
	const t0 = Date.now();
	const lib = fb.GetLibraryItems();
	lib.OrderByPath(); // foobar2000 gives the library in another order at every start; an album's cover and tags come from its first track
	const tSort = Date.now() - t0;
	const fmt = [
		'%album artist%', '%album%', '%date%', fields.playCount, fields.lastPlayed, fields.lastfmCount,
		'%discogs_format%', '%discogs_country%', '%discogs_label%', '%discogs_catalog%',
		'%discogs_release_id%', '%discogs_master_release_id%', '$if2(%discogs_genre%,%genre%)', '$if2(%discogs_style%,%style%)',
		'%discogs_rating%', '%discogs_votes%', '$if2(%discogs_released_raw%,%discogs_released%)', '%length_seconds%', '%added%',
		'$if2(%artist%,%album artist%)', '%title%',
		'[%played_times_js%]', '[%lastfm_played_times_js%]', // every play here and on Last.fm (Enhanced Playback Statistics)
		'$directory_path(%path%)',
		'[%original release date%]', '[%originaldate%]', '[%discogs_released_raw%]', // 24-26: when it came out
	].join('$char(1)');
	// play times to milliseconds (see core/plays.js; repeated here because the worker stands alone)
	const FIRST = Date.UTC(1990, 0, 1), LAST = Date.now() + 86400000; // outside this, a broken value, not a play
	const msOf = v => { const t = typeof v === 'number' ? (v < 1e11 ? v * 1000 : v) : typeof v === 'string' && v && v.length < 40 ? Date.parse(v.replace(' ', 'T')) : 0; return t >= FIRST && t <= LAST ? t : 0; };
	const timesOf = js => { if (!js || js.length < 3 || js.length > 2000000) return []; try { const a = JSON.parse(js); return Array.isArray(a) ? a.map(msOf).filter(Boolean) : []; } catch (e) { return []; } };
	// listening history: plays per year and per month, On this day, the latest plays.
	// Year, month and "this date in an earlier year" come from boundaries worked out once,
	// not a Date for every play (three times faster on millions of plays).
	const now = new Date(fields.day || Date.now()), today = { m: now.getMonth(), d: now.getDate(), y: now.getFullYear() };
	const yStart = [], dayOf = [];
	for (let y = 1990; y <= today.y + 1; y++) { yStart.push(new Date(y, 0, 1).getTime()); const s = new Date(y, today.m, today.d).getTime(); dayOf.push([s, s + 86400000]); }
	const mStart = [];
	for (let k = 0; k <= 12; k++) mStart.push(new Date(today.y, today.m - 11 + k, 1).getTime());
	const monthStart = mStart[0];
	const yearIdx = t => { let lo = 0, hi = yStart.length - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (yStart[m] <= t) lo = m; else hi = m - 1; } return lo; };
	const years = {}, months = {}, onday = new Map();
	let latest = [], playsHere = 0, playsLfm = 0, firstPlay = 0;
	const keepLatest = () => { latest.sort((x, y) => y.t - x.t); latest = latest.slice(0, limits.history || 20); };
	// imported Last.fm counts (core/lastfm.js writes this file; read here in the worker)
	let lfmCounts = null;
	try {
		if (fields.lastfmFile && utils.IsFile(fields.lastfmFile)) {
			const c = JSON.parse(utils.ReadTextFile(fields.lastfmFile, 65001)).counts;
			if (c && typeof c === 'object') lfmCounts = c;
		}
	} catch (e) { lfmCounts = null; }
	// albums that came out on this date: a full date only. The first of January outside Discogs is
	// mostly a year written as a date, so it does not count. In a year without a 29 February,
	// albums of that day show on the 28th.
	const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], two = n => String(n).padStart(2, '0');
	const fullDate = (s, discogs) => {
		let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s), d = null;
		if (m) d = [m[1], m[2], m[3]];
		else if ((m = /^(\d{1,2}) ([a-z]{3})[a-z]* (\d{4})$/i.exec(s))) { const k = MON.indexOf(m[2].toLowerCase()); if (k >= 0) d = [m[3], two(k + 1), two(+m[1])]; }
		if (!d || +d[0] < 1877 || +d[1] < 1 || +d[1] > 12 || +d[2] < 1 || +d[2] > 31 || (!discogs && d[1] === '01' && d[2] === '01')) return '';
		return d.join('-');
	};
	// (1 January in a tag mostly means that only the year is known, so nothing is said to have come out on it)
	const leap = new Date(today.y, 1, 29).getMonth() === 1, isToday = d => { if (today.m === 0 && today.d === 1) return false; const md = d.slice(5); return md === two(today.m + 1) + '-' + two(today.d) || (!leap && today.m === 1 && today.d === 28 && md === '02-29'); };
	const lfmOf = (tag, artist, title) => {
		const n = parseInt(tag, 10) || 0;
		if (!lfmCounts) return n;
		const k = String(artist || '').trim().toLowerCase() + '|' + String(title || '').trim().toLowerCase();
		return Math.max(n, Number(lfmCounts[k]) || 0);
	};
	const rows = fb.TitleFormat(fmt).EvalWithMetadbs(lib);
	const val = s => (s === '?' ? '' : s); // foobar2000 writes ? for a tag that is not there
	const t1 = Date.now();

	// one song, however its copies spell it, and how its copies add up: core/plays.js
	const rules = new Function(fields.rules)(), alias = fields.sameSong || {}, artistKeys = new Map();
	const songOf = (artist, title) => {
		let a = artistKeys.get(artist);
		if (a === undefined) artistKeys.set(artist, a = rules.songArtist(artist) + '|');
		const k = a + rules.songTitle(title);
		return alias[k] || k;
	};
	const known = new Map(); // more Last.fm totals (Plays.totalDbs)
	for (const file of fields.totalDbs || []) {
		try {
			if (!utils.IsFile(file)) continue;
			const db = utils.OpenDatabase(file);
			try { for (const r of db.Query('SELECT key, COUNT(*) AS n FROM play GROUP BY key', [])) known.set(r.key, (known.get(r.key) || 0) + Number(r.n)); } finally { db.Close(); }
		} catch (e) { console.log('[MoR] Last.fm totals: ' + e.message); }
	}

	const albums = new Map();
	// Copies of one album (another pressing, another rip) are one album in the lists of what
	// you play. Copies belong together when they share the artist and title with the same year,
	// or the artist and title where one has no master release, or a Discogs master release and
	// most of their songs (or the title, but for a disc number). The number alone is not enough:
	// files tagged with another album's release would tie two different albums together, and so on.
	const copies = new Map(), names = new Array(rows.length);
	const plain = s => s.toLowerCase().replace(/[\s,:([-]*\b(?:disc|disk|cd)\s*\d+\b.*$/, '').trim();
	for (let i = 0; i < rows.length; i++) {
		const p = rows[i].split('\u0001', 21).map(val), key = p[0] + '\u0002' + p[1] + '\u0002' + p[10];
		names[i] = songOf(p[19], p[20]);
		const year = (/\d{4}/.exec(p[2]) || [''])[0], mid = parseInt(p[11], 10) || 0;
		let o = copies.get(key);
		if (!o) copies.set(key, o = { key, name: (p[0].trim() + '\u0002' + p[1].trim()).toLowerCase(), artist: p[0], album: p[1], year, mid, up: null, songs: new Set() });
		else { // tracks that disagree: the earliest year and the lowest number, whichever is read first
			if (year && (!o.year || year < o.year)) o.year = year;
			if (mid && (!o.mid || mid < o.mid)) o.mid = mid;
		}
		o.songs.add(names[i].slice(names[i].indexOf('|') + 1));
	}
	const sharesSongs = (x, y, named) => { // named: the artist and title are the same already
		const [a, b] = x.songs.size <= y.songs.size ? [x.songs, y.songs] : [y.songs, x.songs];
		let n = 0; for (const t of a) if (b.has(t)) n++;
		return n >= a.size / 2 && (named || n >= b.size / 4) && (n >= 3 || rules.songArtist(x.artist) === rules.songArtist(y.artist)); // a stray track or two proves nothing
	};
	const sameAlbum = (x, y) => x.name === y.name || sharesSongs(x, y)
		|| (rules.songArtist(x.artist) === rules.songArtist(y.artist) && plain(x.album) === plain(y.album));
	const top = o => { while (o.up) o = o.up; return o; };
	const join = (x, y) => { x = top(x); y = top(y); if (x !== y) y.up = x; };
	const same = new Map(), byName = new Map();
	for (const o of copies.values()) {
		if (o.mid) { // the albums found under this master release so far that it is a copy of
			const l = same.get('m' + o.mid);
			if (!l) same.set('m' + o.mid, [o]);
			else { for (const q of l) if (top(q) !== top(o) && sameAlbum(q, o)) join(q, o); l.push(o); }
		}
		if (o.year) { const k = 'y' + o.year + '\u0002' + o.name, l = same.get(k); if (l) l.push(o); else same.set(k, [o]); }
		const l = byName.get(o.name); if (l) l.push(o); else byName.set(o.name, [o]);
	}
	// the same artist, title and year: one album, unless Discogs has them as different ones and
	// they share no songs (a series, a title many albums have)
	for (const [k, l] of same) {
		if (k[0] !== 'y' || l.length < 2) continue;
		const known = l.filter(o => o.mid), rest = l.filter(o => !o.mid);
		known.forEach((x, i) => { for (let j = 0; j < i; j++) if (top(x) !== top(known[j]) && sharesSongs(x, known[j], true)) join(known[j], x); });
		const one = new Set(known.map(top)).size === 1;
		for (const o of rest) { const q = known.find(x => sharesSongs(x, o, true)) || (one ? known[0] : rest[0]); if (q !== o) join(q, o); }
	}
	// every decision is made from the groups as they are now, before joining more, and nothing
	// below depends on the order of the library (it is not the same at every start)
	const joins = [];
	for (const l of byName.values()) {
		if (l.length < 2) continue;
		const masters = new Set(l.filter(o => o.mid).map(top)), loose = l.filter(o => !o.mid && !masters.has(top(o)));
		// different master releases of one name (two self-titled albums) stay apart
		const to = masters.size === 1 ? [...masters][0] : loose[0];
		for (const o of loose) joins.push([to, o]);
	}
	for (const [x, y] of joins) join(x, y);
	const groups = new Map(), groupOf = new Map();
	for (const o of copies.values()) {
		const t = top(o); let g = groups.get(t);
		if (!g) groups.set(t, g = { id: o.key, copies: [], plays: 0, lfm: 0, last: '', added: '', songs: new Map() });
		if (o.key < g.id) g.id = o.key;
		g.copies.push(o.key); groupOf.set(o.key, g);
	}
	let tracks = 0, playedTracks = 0, seconds = 0;
	for (let i = 0; i < rows.length; i++) {
		const p = rows[i].split('\u0001').map(val);
		const key = p[0] + '\u0002' + p[1] + '\u0002' + p[10];
		let a = albums.get(key);
		if (!a) {
			a = { key, artist: p[0], album: p[1], date: p[2], plays: 0, lfm: 0, last: '', tracks: 0, first: i,
				format: p[6], country: p[7], label: p[8], catno: p[9], rid: p[10], mid: p[11],
				genre: p[12], style: p[13], rating: p[14], votes: p[15], released: p[16], added: p[18], out: [] };
			albums.set(key, a);
		}
		for (const [v, dg] of [[p[26], 1], [p[16], 1], [p[24], 0], [p[25], 0], [p[2], 0]]) {
			if (!v) continue;
			const y = (/\d{4}/.exec(v) || [''])[0], d = fullDate(v, dg);
			if (y && (!a.first4 || y < a.first4)) a.first4 = y; // the earliest year any of its tags gives
			if (d && !a.out.includes(d)) a.out.push(d);
		}
		const here = timesOf(p[21]), there = timesOf(p[22]);
		const plays = Math.max(parseInt(p[3], 10) || 0, here.length);
		const lfm = Math.max(lfmOf(p[5], p[19], p[20]), there.length);
		a.plays += plays; a.lfm += lfm; a.tracks++;
		// the copies of a song (other editions, other folders) add up: rules.songTotal, below
		const g = groupOf.get(key), name = names[i], dir = key + '\u0002' + p[23];
		let s = g.songs.get(name);
		const again = !!s;
		if (!s) g.songs.set(name, s = { recs: new Map(), lfm: 0, lists: here.length || there.length ? [here, there] : null, seen: null });
		else if (!s.seen) s.seen = { here: new Set(s.lists ? s.lists[0] : []), lfm: new Set(s.lists ? s.lists[1] : []) };
		// copies with the same tags share one play record: it counts as often as the folder that has it most
		if (plays) {
			const k = plays + '\u0002' + p[4] + '\u0002' + p[21];
			let r = s.recs.get(k); if (!r) s.recs.set(k, r = { c: plays, u: plays - here.length, by: new Map() });
			r.by.set(dir, (r.by.get(dir) || 0) + 1);
		}
		if (lfm > s.lfm) { g.lfm += lfm - s.lfm; s.lfm = lfm; }
		if (p[4] && p[4] > g.last) g.last = p[4];
		if (p[18] && p[18] > g.added) g.added = p[18];
		for (const [list, src] of [[here, 'here'], [there, 'lfm']]) {
			for (const t of list) {
				if (again) { if (s.seen[src].has(t)) continue; s.seen[src].add(t); } // the same play, seen in another copy
				const yi = yearIdx(t), y = 1990 + yi;
				const Y = years[y] || (years[y] = { here: 0, lfm: 0 }); Y[src]++;
				if (t >= monthStart) {
					let m = 11; while (m > 0 && t < mStart[m]) m--;
					const dt = new Date(today.y, today.m - 11 + m, 1), k = dt.getFullYear() * 12 + dt.getMonth();
					const M = months[k] || (months[k] = { here: 0, lfm: 0 }); M[src]++;
				}
				if (y < today.y && t >= dayOf[yi][0] && t < dayOf[yi][1]) {
					let o = onday.get(g.id); if (!o) onday.set(g.id, o = { g, years: new Set(), n: 0 });
					o.years.add(y); o.n++;
				}
				if (src === 'here') playsHere++; else playsLfm++;
				if (!firstPlay || t < firstPlay) firstPlay = t;
				if (latest.length < 2 * (limits.history || 20) || t > latest[latest.length - 1].t) { latest.push({ t, src, i, title: p[20], artist: p[19], key }); if (latest.length > 4 * (limits.history || 20)) keepLatest(); }
			}
		}
		if (p[4] && p[4] > a.last) a.last = p[4];
		if (plays > 0) playedTracks++;
		const len = parseFloat(p[17]) || 0; if (len <= 86400) seconds += len; // longer than a day: a broken length in the file
		tracks++;
	}
	const all = [...albums.values()];
	const editions = {}; // albums you have more than one edition of: [plays of all of them, editions]
	for (const g of groups.values()) {
		for (const [name, s] of g.songs) {
			const recs = [];
			for (const r of s.recs.values()) { const m = Math.max(...r.by.values()); recs.push({ c: r.c * m, u: r.u * m }); }
			g.plays += recs.length === 1 ? recs[0].c : rules.songTotal(recs, Math.max(s.lfm, known.get(name) || 0));
		}
		if (g.copies.length > 1) { // a few stray files are not an edition: it has half the songs of the fullest copy of that title, or six
			const cs = g.copies.map(k => copies.get(k)), most = {};
			for (const o of cs) most[o.name] = Math.max(most[o.name] || 0, o.songs.size);
			const of = cs.filter(o => o.songs.size >= Math.min(6, most[o.name] / 2)).length;
			for (const k of g.copies) editions[k] = [g.plays, of];
		}
	}
	// one entry for each album, shown as the copy that has the most of `by`
	const one = (g, by) => {
		let r = null;
		for (const k of g.copies) { const a = albums.get(k); if (!r || a[by] > r[by] || (a[by] === r[by] && (a.tracks > r.tracks || (a.tracks === r.tracks && k < r.key)))) r = a; }
		return Object.assign({}, r, { gid: g.id, plays: g.plays, lfm: g.lfm, last: g.last, added: g.added });
	};
	const every = [...groups.values()];
	const most1st = by => (x, y) => (x[by] < y[by] ? 1 : x[by] > y[by] ? -1 : x.id < y.id ? -1 : 1);
	const pick = (list, by) => list.map(g => one(g, by));
	const recent = pick(every.filter(a => a.last).sort(most1st('last')).slice(0, limits.recent), 'last');
	const most = pick(every.filter(a => a.plays > 0).sort(most1st('plays')).slice(0, limits.most), 'plays');
	// more choices for Jump back in: newest in the library, never played, played a lot but not for a
	// year or more, and a random handful (a new handful each time Home is read)
	const n2 = limits.recent;
	const added = pick(every.filter(a => a.added).sort(most1st('added')).slice(0, n2), 'added');
	const unplayed = pick(every.filter(a => a.plays === 0).sort(most1st('added')).slice(0, n2), 'added');
	const yearAgo = new Date(Date.now() - 365 * 86400000), pad = v => String(v).padStart(2, '0');
	const cutoff = yearAgo.getFullYear() + '-' + pad(yearAgo.getMonth() + 1) + '-' + pad(yearAgo.getDate());
	const rediscover = pick(every.filter(a => a.plays >= 3 && a.last && a.last < cutoff).sort(most1st('plays')).slice(0, n2), 'plays');
	const random = [];
	for (let k = 0, pool = every.slice(); k < n2 && pool.length; k++) random.push(one(pool.splice(Math.floor(Math.random() * pool.length), 1)[0], 'plays'));

	// Discogs shelf: formats and countries
	const formats = {}, countries = {}, media = {};
	// what each album was issued on, as ui/media.js names it (the same rules, here in the worker)
	const mediaKind = s => { s = String(s || '').toLowerCase().split('+')[0]; return !s ? '' : /reel/.test(s) ? 'reel' : /cass|8-track|cartridge/.test(s) ? 'cassette' : /shellac/.test(s) ? 'shellac' : /vinyl|lathe|flexi|acetate/.test(s) ? 'vinyl' : /sacd/.test(s) ? 'sacd' : /blu-?ray|dvd/.test(s) ? 'video' : /\bcd|hdcd|minidisc|disc/.test(s) ? 'cd' : /file|digital|web/.test(s) ? 'file' : ''; };
	let withDiscogs = 0, unplayedVinyl = 0;
	for (const a of all) {
		const f = a.format.toLowerCase();
		const kind = !a.rid ? 'No Discogs data' : !f ? 'No format' : f.includes('vinyl') ? 'Vinyl' : f.includes('cd') ? 'CD' : f.includes('cass') ? 'Cassette' : f.includes('file') ? 'File' : 'Other';
		formats[kind] = (formats[kind] || 0) + 1;
		const mk = mediaKind(a.format); if (mk) media[mk] = (media[mk] || 0) + 1;
		if (a.rid) { withDiscogs++; if (a.country) countries[a.country] = (countries[a.country] || 0) + 1; }
		if (kind === 'Vinyl' && a.plays === 0) unplayedVinyl++;
	}

	// Copy Discogs tags into the skin database (one transaction).
	let dbMs = 0;
	if (dbPath) {
		const d0 = Date.now();
		const db = utils.OpenDatabase(dbPath);
		if (db) {
			try {
				db.Exec('PRAGMA busy_timeout = 5000');
				db.Begin();
				const st = db.Prepare(`INSERT INTO discogs_release(release_id, master_id, artist, title, year, released, label, catno, country, format, genre, style, rating, votes, tracks, source, updated)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'tags', ?)
					ON CONFLICT(release_id) DO UPDATE SET master_id=excluded.master_id, artist=excluded.artist, title=excluded.title,
					year=excluded.year, released=excluded.released, label=excluded.label, catno=excluded.catno, country=excluded.country,
					format=excluded.format, genre=excluded.genre, style=excluded.style, rating=excluded.rating, votes=excluded.votes,
					tracks=excluded.tracks, updated=excluded.updated WHERE discogs_release.source = 'tags'`);
				const now = Date.now();
				for (const a of all) {
					const rid = parseInt(a.rid, 10);
					if (!rid) continue;
					st.Run([rid, parseInt(a.mid, 10) || null, a.artist, a.album, a.date, a.released, a.label, a.catno, a.country,
						a.format, a.genre, a.style, parseFloat(a.rating) || null, parseInt(a.votes, 10) || null, a.tracks, now]);
				}
				db.Commit();
			} catch (e) {
				try { db.Rollback(); } catch (e2) { /* ignore */ }
				console.log('[MoR] Discogs import failed: ' + e.message);
			} finally { db.Close(); }
		}
		dbMs = Date.now() - d0;
	}

	keepLatest();
	const ondayList = [...onday.values()].sort((x, y) => y.n - x.n).slice(0, limits.onday || 20)
		.map(o => Object.assign(one(o.g, 'plays'), { years: [...o.years].sort((x, y) => y - x), dayPlays: o.n }));
	// each album once, with the date it first came out if that is today, else the date of a copy you have
	const born = [];
	for (const g of groups.values()) {
		const cs = g.copies.map(k => albums.get(k)), year = cs.reduce((m, a) => (a.first4 && (!m || a.first4 < m) ? a.first4 : m), '');
		let best = null;
		for (const a of cs) for (const d of a.out) if (isToday(d) && +d.slice(0, 4) < today.y && (!best || d < best.d || (d === best.d && a.tracks > best.a.tracks))) best = { a, d };
		if (!best) continue;
		const n = today.y - +best.d.slice(0, 4), re = year && year < best.d.slice(0, 4) ? year : '';
		born.push(Object.assign({}, best.a, { gid: g.id, plays: g.plays, lfm: g.lfm, last: g.last, added: g.added, out: best.d, ago: n, reissue: re, rank: (re ? 0 : 4) + (n % 25 === 0 ? 2 : n % 10 === 0 ? 1 : 0) }));
	}
	born.sort((x, y) => y.rank - x.rank || y.plays - x.plays || (x.out < y.out ? -1 : x.out > y.out ? 1 : 0) || (x.key < y.key ? -1 : 1));
	const bornAll = born.length;
	born.splice(limits.born || 60);
	const history = latest.map(l => Object.assign({}, albums.get(l.key), { gid: groupOf.get(l.key).id, t: l.t, src: l.src, track: l.title, trackArtist: l.artist, i: l.i }));
	const yearList = Object.keys(years).map(Number).sort((x, y) => x - y).map(y => ({ y, here: years[y].here, lfm: years[y].lfm }));
	const monthList = [];
	for (let k = 0; k < 12; k++) { const dt = new Date(today.y, today.m - 11 + k, 1), m = months[dt.getFullYear() * 12 + dt.getMonth()] || { here: 0, lfm: 0 }; monthList.push({ y: dt.getFullYear(), m: dt.getMonth(), here: m.here, lfm: m.lfm }); }

	const handles = fb.CreateHandleList();
	for (const a of recent) handles.Add(lib[a.first]);
	for (const a of most) handles.Add(lib[a.first]);
	for (const a of ondayList) handles.Add(lib[a.first]);
	for (const a of history) handles.Add(lib[a.i]);
	for (const list of [added, unplayed, rediscover, random, born]) for (const a of list) handles.Add(lib[a.first]);
	const strip = a => ({ key: a.key, gid: a.gid, artist: a.artist, album: a.album, date: a.date, plays: a.plays, lfm: a.lfm, last: a.last,
		tracks: a.tracks, rid: a.rid, format: a.format, country: a.country, label: a.label, catno: a.catno,
		years: a.years, dayPlays: a.dayPlays, t: a.t, src: a.src, track: a.track, trackArtist: a.trackArtist, added: a.added });
	const birth = a => Object.assign(strip(a), { out: a.out, ago: a.ago, reissue: a.reissue, genre: a.genre, style: a.style });

	return {
		recent: recent.map(strip), most: most.map(strip), onday: ondayList.map(strip), history: history.map(strip),
		added: added.map(strip), unplayed: unplayed.map(strip), rediscover: rediscover.map(strip), random: random.map(strip), born: born.map(birth), bornAll, handles,
		editions,
		listening: { years: yearList, months: monthList, playsHere, playsLfm, firstPlay, day: today },
		totals: { tracks, albums: all.length, playedTracks, seconds, withDiscogs, unplayedVinyl },
		formats, countries, media,
		timing: { sortMs: tSort, evalMs: t1 - t0, totalMs: Date.now() - t0, dbMs },
	};
}

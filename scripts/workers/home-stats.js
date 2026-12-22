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
	].join('$char(1)');
	// play times to milliseconds (see core/plays.js; repeated here because the worker stands alone)
	const FIRST = Date.UTC(1990, 0, 1), LAST = Date.now() + 86400000; // outside this, a broken value, not a play
	const msOf = v => { const t = typeof v === 'number' ? (v < 1e11 ? v * 1000 : v) : typeof v === 'string' && v && v.length < 40 ? Date.parse(v.replace(' ', 'T')) : 0; return t >= FIRST && t <= LAST ? t : 0; };
	const timesOf = js => { if (!js || js.length < 3 || js.length > 2000000) return []; try { const a = JSON.parse(js); return Array.isArray(a) ? a.map(msOf).filter(Boolean) : []; } catch (e) { return []; } };
	// listening history: plays per year and per month, On this day, the latest plays.
	// Year, month and "this date in an earlier year" come from boundaries worked out once,
	// not a Date for every play (three times faster on millions of plays).
	const now = new Date(), today = { m: now.getMonth(), d: now.getDate(), y: now.getFullYear() };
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
	const lfmOf = (tag, artist, title) => {
		const n = parseInt(tag, 10) || 0;
		if (!lfmCounts) return n;
		const k = String(artist || '').trim().toLowerCase() + '|' + String(title || '').trim().toLowerCase();
		return Math.max(n, Number(lfmCounts[k]) || 0);
	};
	const rows = fb.TitleFormat(fmt).EvalWithMetadbs(lib);
	const val = s => (s === '?' ? '' : s); // foobar2000 writes ? for a tag that is not there
	const t1 = Date.now();

	const albums = new Map();
	// Copies of one album (another pressing, another rip) are one album in the lists of what
	// you play. Copies belong together when they share a Discogs master release, or the artist
	// and title with the same year, or the artist and title where one has no master release.
	const copies = new Map();
	for (let i = 0; i < rows.length; i++) {
		const p = rows[i].split('\u0001', 12).map(val), key = p[0] + '\u0002' + p[1] + '\u0002' + p[10];
		const year = (/\d{4}/.exec(p[2]) || [''])[0], mid = parseInt(p[11], 10) || 0, o = copies.get(key);
		if (!o) copies.set(key, { key, name: (p[0].trim() + '\u0002' + p[1].trim()).toLowerCase(), year, mid, up: null });
		else { // tracks that disagree: the earliest year and the lowest number, whichever is read first
			if (year && (!o.year || year < o.year)) o.year = year;
			if (mid && (!o.mid || mid < o.mid)) o.mid = mid;
		}
	}
	const top = o => { while (o.up) o = o.up; return o; };
	const join = (x, y) => { x = top(x); y = top(y); if (x !== y) y.up = x; };
	const same = new Map(), byName = new Map();
	for (const o of copies.values()) {
		for (const k of [o.mid ? 'm' + o.mid : '', o.year ? 'y' + o.year + '\u0002' + o.name : '']) if (k) { const q = same.get(k); if (q) join(q, o); else same.set(k, o); }
		const l = byName.get(o.name); if (l) l.push(o); else byName.set(o.name, [o]);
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
		if (!g) groups.set(t, g = { id: o.key, copies: [], plays: 0, lfm: 0, last: '', added: '', records: new Map(), lfmBy: new Map(), times: new Set() });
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
				genre: p[12], style: p[13], rating: p[14], votes: p[15], released: p[16], added: p[18] };
			albums.set(key, a);
		}
		const here = timesOf(p[21]), there = timesOf(p[22]);
		const plays = Math.max(parseInt(p[3], 10) || 0, here.length);
		const lfm = Math.max(lfmOf(p[5], p[19], p[20]), there.length);
		a.plays += plays; a.lfm += lfm; a.tracks++;
		const g = groupOf.get(key), many = g.copies.length > 1, name = many ? p[20].trim().toLowerCase() : '';
		if (!many) { g.plays += plays; g.lfm += lfm; }
		else {
			// copies with the same tags share one play record: it counts as often as the copy that has it most
			if (plays) { const k = name + '\u0002' + plays + '\u0002' + p[4] + '\u0002' + p[21], q = g.records.get(k) || new Map(); g.records.set(k, q); q.set(key, (q.get(key) || 0) + plays); }
			const was = g.lfmBy.get(name) || 0; if (lfm > was) { g.lfm += lfm - was; g.lfmBy.set(name, lfm); }
		}
		if (p[4] && p[4] > g.last) g.last = p[4];
		if (p[18] && p[18] > g.added) g.added = p[18];
		for (const [list, src] of [[here, 'here'], [there, 'lfm']]) {
			for (const t of list) {
				if (many) { const k = src + t + name; if (g.times.has(k)) continue; g.times.add(k); } // the same play, seen in another copy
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
	for (const g of groups.values()) for (const q of g.records.values()) g.plays += Math.max(...q.values());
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
	const history = latest.map(l => Object.assign({}, albums.get(l.key), { gid: groupOf.get(l.key).id, t: l.t, src: l.src, track: l.title, trackArtist: l.artist, i: l.i }));
	const yearList = Object.keys(years).map(Number).sort((x, y) => x - y).map(y => ({ y, here: years[y].here, lfm: years[y].lfm }));
	const monthList = [];
	for (let k = 0; k < 12; k++) { const dt = new Date(today.y, today.m - 11 + k, 1), m = months[dt.getFullYear() * 12 + dt.getMonth()] || { here: 0, lfm: 0 }; monthList.push({ y: dt.getFullYear(), m: dt.getMonth(), here: m.here, lfm: m.lfm }); }

	const handles = fb.CreateHandleList();
	for (const a of recent) handles.Add(lib[a.first]);
	for (const a of most) handles.Add(lib[a.first]);
	for (const a of ondayList) handles.Add(lib[a.first]);
	for (const a of history) handles.Add(lib[a.i]);
	for (const list of [added, unplayed, rediscover, random]) for (const a of list) handles.Add(lib[a.first]);
	const strip = a => ({ key: a.key, gid: a.gid, artist: a.artist, album: a.album, date: a.date, plays: a.plays, lfm: a.lfm, last: a.last,
		tracks: a.tracks, rid: a.rid, format: a.format, country: a.country, label: a.label, catno: a.catno,
		years: a.years, dayPlays: a.dayPlays, t: a.t, src: a.src, track: a.track, trackArtist: a.trackArtist, added: a.added });

	return {
		recent: recent.map(strip), most: most.map(strip), onday: ondayList.map(strip), history: history.map(strip),
		added: added.map(strip), unplayed: unplayed.map(strip), rediscover: rediscover.map(strip), random: random.map(strip), handles,
		listening: { years: yearList, months: monthList, playsHere, playsLfm, firstPlay, day: today },
		totals: { tracks, albums: all.length, playedTracks, seconds, withDiscogs, unplayedVinyl },
		formats, countries, media,
		timing: { sortMs: tSort, evalMs: t1 - t0, totalMs: Date.now() - t0, dbMs },
	};
}

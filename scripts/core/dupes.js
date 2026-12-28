'use strict';
// Duplicates: one Discogs release that is in your library twice, in different folders, with
// nothing to choose between them. Two copies are duplicates when they have
// - the same number of tracks, each as long as the other's give or take a few seconds, and
// - the same quality (bits and sample rate; for lossy files the codec and bitrate).
// When the fingerprints of the sound match too (FLAC has one), they are the same bit for bit.
// A hi-res copy beside a CD one, FLAC beside MP3 or a copy that lacks a track is no duplicate, nor are the folders of a set (core/discs.js). It only points them out: nothing is
// deleted. 'check.hidden' holds the ones you want to keep both of, as in core/ripcheck.js.

// Background job: which releases are in more than one folder, and the tracks of those.
function dupesJob(p) {
	const t0 = Date.now(), lib = fb.GetLibraryItems(), dirs = new Map(), twice = new Set();
	const rows = fb.TitleFormat('[%discogs_release_id%]$char(1)$directory_path(%path%)').EvalWithMetadbs(lib).map(s => s.split('\u0001'));
	for (const [rid, dir] of rows) {
		if (!rid || rid === '0') continue;
		const d = dirs.get(rid);
		if (d === undefined) dirs.set(rid, dir); else if (d !== dir) twice.add(rid);
	}
	const some = fb.CreateHandleList();
	rows.forEach((r, i) => { if (twice.has(r[0])) some.Add(lib[i]); });
	return { rows: some.Count ? fb.TitleFormat(p.fmt).EvalWithMetadbs(some) : [], tracks: rows.length, ms: Date.now() - t0 };
}

const Dupes = {
	map: null, more: new Set(), busy: false, again: false, timer: 0,

	fields: () => ['[%discogs_release_id%]', '$directory_path(%path%)', '[%discnumber%]', TAG.POS, '[%title%]', '[%album%]', TAG.POS_SORT, '%length_seconds_fp%', '$info(encoding)', '$info(codec)',
		'$info(bitspersample)', '$info(samplerate)', '$info(bitrate)', '[$info(md5)]', '[%album artist%]$char(2)[%album%]$char(2)[%discogs_release_id%]', '[%discogs_catalog%]', '[%discogs_master_release_id%]', TAG.YEAR, '[%discogs_format%]', '%path%|%subsong%'].join('$char(1)'),

	copyOf(q) { return { home: this.top([...q.dirs]), dirs: [...q.dirs], file: q.t[0].r[19].split('|')[0] }; },

	// text rows as fields() gives them -> Map: release -> Map: folder -> copy, for releases with more than one copy
	copies(texts) {
		const seen = new Set(), v = texts.map(s => s.split('\u0001').map(x => (x === '?' ? '' : x))).filter(r => r[0] && r[0] !== '0' && !seen.has(r[19]) && seen.add(r[19])), rels = new Map();
		const at = Discs.join(v.map(r => [r[0], r[1], r[2], r[3], r[4], r[5]])), cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
		v.forEach((r, i) => {
			if (!(at[i].copies > 1)) return;
			let c = rels.get(r[0]); if (!c) rels.set(r[0], c = new Map());
			let q = c.get(at[i].home); if (!q) c.set(at[i].home, q = { home: at[i].home, dirs: new Set(), t: [] });
			q.dirs.add(r[1]); q.t.push({ r, disc: at[i].disc });
		});
		for (const c of rels.values()) for (const q of c.values()) q.t.sort((a, b) => a.disc - b.disc || cmp(a.r[6], b.r[6]) || cmp(a.r[19], b.r[19]));
		return rels;
	},

	// -> Map: release -> sets of duplicates, each { dirs, all, exact, key … }
	// not: counts why other copies were not the same
	find(texts, not = {}) {
		const out = new Map();
		for (const [rid, copies] of this.copies(texts)) {
			this.more.add(rid);
			const sets = [];
			for (const q of [...copies.values()].sort((a, b) => Discs.natural(a.home, b.home))) {
				let got = null, kind = '';
				const s = sets.find(x => { const c = this.compare(x.of[0], q); if (c.ok) got = c; else kind = c.kind; return c.ok; });
				if (s) { s.of.push(q); s.exact = s.exact && got.exact; } else { if (kind) not[kind] = (not[kind] || 0) + 1; sets.push({ of: [q], exact: true }); }
			}
			const found = sets.filter(s => s.of.length > 1);
			if (!found.length) continue;
			out.set(rid, found.map(s => { const r = s.of[0].t[0].r, [artist, album] = r[14].split('\u0002'); return { key: r[14], artist, album, rid, mid: r[16], year: r[17], catno: r[15], format: r[18], n: s.of[0].t.length, exact: s.exact, copies: s.of.map(q => this.copyOf(q)) }; }));
		}
		return out;
	},
	// the folder that holds all of a copy: of CD1 and CD2, the one they are in
	top(dirs) {
		const p = dirs.map(d => d.split('\\')); let n = 0;
		while (p.every(x => n < x.length && x[n].toLowerCase() === p[0][n].toLowerCase())) n++;
		return n ? p[0].slice(0, n).join('\\') : dirs[0];
	},
	// the same as find, a little at a time, so that nothing on screen waits for it
	async findSlowly(texts) {
		const by = new Map(), out = new Map(), not = {}; let part = [], most = 0;
		for (const s of texts) { const rid = s.slice(0, s.indexOf('\u0001')), l = by.get(rid); if (l) l.push(s); else by.set(rid, [s]); }
		const look = async () => { const t = Date.now(); for (const [k, v] of this.find(part, not)) out.set(k, v); part = []; most = Math.max(most, Date.now() - t); await new Promise(r => window.SetTimeout(r, 15)); };
		for (const l of by.values()) { for (const s of l) part.push(s); if (part.length >= 600) await look(); }
		if (part.length) await look();
		return { map: out, most, not };
	},
	// Is q as good as p? { ok, exact: the same sound bit for bit, kind and why: what is different about q }.
	// Two rips of one disc can differ a little in length, and in fingerprint: another drive or
	// program starts a few samples earlier. So a fingerprint can only confirm.
	SLACK: 3, // seconds
	compare(p, q) {
		const n = p.t.length, no = (kind, why) => ({ ok: false, exact: false, kind, why });
		if (n !== q.t.length) return no('tracks', `${q.t.length} track${q.t.length === 1 ? '' : 's'}, not ${n}`);
		const len = x => parseFloat(x.r[7]) || 0, off = (a, b) => a.reduce((m, x, i) => Math.max(m, Math.abs(len(x) - len(b[i]))), 0);
		let a = p.t, b = q.t, gap = off(a, b);
		if (gap > this.SLACK) { // numbered another way, perhaps: longest beside longest
			const by = l => [...l].sort((x, y) => len(y) - len(x)), a2 = by(a), b2 = by(b), g2 = off(a2, b2);
			if (g2 <= this.SLACK) { a = a2; b = b2; gap = g2; }
		}
		const q1 = this.quality(p), q2 = this.quality(q);
		let exact = true;
		for (let i = 0; i < n; i++) {
			const x = a[i].r, y = b[i].r;
			if (x[8] !== y[8] || x[11] !== y[11] || (x[8] === 'lossless' ? x[10] !== y[10] : x[9] !== y[9] || Math.abs(x[12] - y[12]) > Math.max(2, x[12] * 0.03))) return no('quality', q1 === q2 ? 'not the same quality on every track' : `${q2}, not ${q1}`);
			if (!x[13] || x[13] !== y[13]) exact = false;
		}
		if (gap > this.SLACK) return no('length', `a track is ${gap < 60 ? Math.round(gap) + ' seconds' : 'over a minute'} longer or shorter`);
		return { ok: true, exact, kind: '', why: '' };
	},
	quality(q) {
		const of = r => (r[8] === 'lossless' ? (r[10] || '?') + '/' + Math.round(r[11] / 100) / 10 : r[9] + ' ' + r[12] + ' kbps'), l = [...new Set(q.t.map(x => of(x.r)))];
		return l.length === 1 ? l[0] : 'mixed quality';
	},
	// why the other copies of a release are not flagged: [{ copy, why }], read when asked for
	why(rid, dir, more) {
		if (!this.more.has(rid)) return [];
		const l = fb.GetQueryItems(fb.GetLibraryItems(), `%discogs_release_id% IS ${rid}`);
		for (const h of more) l.Add(h);
		const texts = fb.TitleFormat(this.fields()).EvalWithMetadbs(l), list = [...(this.copies(texts).get(rid) || new Map()).values()], me = list.find(q => q.dirs.has(dir));
		return me ? list.filter(q => q !== me).map(q => ({ copy: this.copyOf(q), why: this.compare(me, q).why })).filter(o => o.why) : [];
	},

	// the list from last time at once; read again once the library is ready, and when it changes
	init() { try { const c = Db.getCache('dupes'); if (Array.isArray(c)) this.map = new Map(c); } catch (e) { log('duplicates: could not read the saved list:', e.message); } },
	soon(ms = 4000) { if (this.timer) window.ClearTimeout(this.timer); this.timer = window.SetTimeout(() => { this.timer = 0; this.run(); }, ms); },
	run() {
		if (this.busy) { this.again = true; return; }
		if (!fb.IsLibraryInitialised || !fb.IsLibraryInitialised() || typeof Worker === 'undefined' || !Worker.RunAsync) return;
		this.busy = true;
		Worker.RunAsync(dupesJob, { fmt: this.fields() }).then(async res => {
			const { map, most, not } = await this.findSlowly(res.rows), was = this.map ? JSON.stringify([...this.map]) : '', now = JSON.stringify([...map]);
			this.map = map;
			log(`duplicates: ${map.size} releases, from ${res.rows.length} of ${res.tracks} tracks in ${res.ms} ms, compared in steps of at most ${most} ms; other copies left alone: ${['tracks', 'quality', 'length'].map(k => (not[k] || 0) + ' ' + k).join(', ')}`);
			if (now !== was) { Db.setCache('dupes', [...map]); this.changed(); }
		}).catch(e => log('duplicates failed:', (e && e.message) || String(e))).finally(() => { this.busy = false; if (this.again) { this.again = false; this.soon(); } });
	},
	changed() { RipCheck.changed(); const p = App.screens.playlist; if (p) p.changed(); },

	list() { return this.map ? [...this.map.values()].flat() : []; },
	// the duplicates of the copy in this folder: { d: what is known, others: [copies] }, or null.
	// here: more of them, found in a playlist of files that are not in the library
	of(rid, dir, here) {
		for (const m of [this.map, here]) for (const d of (m && m.get(rid)) || []) {
			const me = d.copies.find(c => c.dirs.includes(dir));
			if (me) return RipCheck.hidden().has('dupe|' + d.key) ? null : { d, me, others: d.copies.filter(c => c !== me) };
		}
		return null;
	},
	how: d => (d.exact ? 'the same sound, bit for bit' : 'the same tracks, length and quality'),
	open(copy) {
		if (utils.IsFile(copy.file)) utils.Run('explorer.exe', `/select,"${copy.file}"`);
		else if (utils.IsDirectory(copy.home + '\\')) utils.Run('explorer.exe', `"${copy.home}\\"`);
	},
	// what can be done about it, for a menu: act takes a function and gives the item's number
	menu(m, act, d, me) {
		d.copies.forEach(c => m.AppendMenuItem(0, act(() => this.open(c)), (c === me ? 'Open this copy: ' : d.copies.length > 2 || !me ? 'Open: ' : 'Open the other: ') + this.short(c.home, d.copies)));
		m.AppendMenuItem(0, act(() => this.show(d)), 'Show the copies one after the other');
		m.AppendMenuItem(0, act(() => RipCheck.hide(d, ['dupe'], true)), 'I want to keep them: don\u2019t flag this');
	},
	// a folder's name, with as much of the path in front as tells the copies apart
	short(home, copies) {
		const cut = (s, n) => s.split('\\').slice(-n).join('\\');
		let n = 1; while (n < 12 && new Set(copies.map(c => cut(c.home, n).toLowerCase())).size < copies.length) n++;
		const s = cut(home, n);
		return s.length > 90 ? '\u2026' + s.slice(-89) : s;
	},
	show(d) {
		const dirs = new Set(d.copies.flatMap(c => c.dirs)), out = fb.CreateHandleList();
		const from = l => fb.TitleFormat('[%discogs_release_id%]$char(1)$directory_path(%path%)').EvalWithMetadbs(l).forEach((s, i) => { const [rid, dir] = s.split('\u0001'); if (rid === String(d.rid) && dirs.has(dir)) out.Add(l[i]); });
		from(fb.GetQueryItems(fb.GetLibraryItems(), `%discogs_release_id% IS ${d.rid}`));
		if (!out.Count && plman.ActivePlaylist >= 0) from(plman.GetPlaylistItems(plman.ActivePlaylist)); // not in the library
		if (!out.Count) return;
		out.OrderByPath();
		const pl = plman.FindOrCreatePlaylist('Rip check', true);
		plman.ClearPlaylist(pl); plman.InsertPlaylistItems(pl, 0, out); plman.ActivePlaylist = pl;
		App.show('playlist');
	},
};

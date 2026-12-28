'use strict';
// Rip check: albums worth a second look, worst first. It only points things out: no file or tag
// is changed. The work is done in the background (workers/rip-check.js): the tags first, then
// whether the files are there and have a cover. What Discogs says about a release (its track
// names, whether it has a picture) is asked only for the rows you are looking at.
//
// 'check.hidden' holds what you have dismissed, as "kind|album key": a new problem with the same
// album still shows.

inc('workers/rip-check.js');

const CHECKS = [
	{ id: 'gone',   name: 'Files not found', bad: true },
	{ id: 'miss',   name: 'Missing tracks',  bad: true },
	{ id: 'mixed',  name: 'Mixed quality',   bad: true },
	{ id: 'dupe',   name: 'Duplicates' }, // (core/dupes.js)
	{ id: 'lossy',  name: 'Lossy files' },
	{ id: 'bare',   name: 'No cover' },
	{ id: 'nodata', name: 'No Discogs data' },
];
const CHECK_MENU = ['miss', 'dupe', 'lossy', 'mixed', 'bare', 'gone', 'nodata']; // the order in the left column

const RipCheck = {
	list: null, at: 0, busy: '', away: [], stale: true, handles: null, idx: new Map(), onChange: null,

	load() {
		if (this.list) return;
		const c = Db.getCache('ripcheck');
		if (c && Array.isArray(c.list)) { this.list = c.list; this.at = c.at || 0; this.away = c.away || []; }
	},
	changed() { this.groups = null; if (this.onChange) this.onChange(); },

	run() {
		if (this.busy) return;
		if (!fb.IsLibraryInitialised || !fb.IsLibraryInitialised()) return;
		this.busy = 'Reading the tags'; this.stale = false; this.changed();
		const known = (Db.getCache('ripcheck.covers') || {}).keys || [];
		(async () => {
			const a = await Worker.RunAsync(ripCheckJob, { fmt: ripCheckFormat({ pos: TAG.POS, year: TAG.YEAR }) });
			const by = new Map(a.list.map(r => [r.key, r])), H = new Map(a.list.map((r, i) => [r.key, a.handles[i]]));
			for (const r of this.list || []) { const n = by.get(r.key); if (n) { if (r.gone) n.gone = r.gone; if (r.bare) n.bare = 1; } } // as last time, until looked at again
			this.set(a.list, H); this.busy = 'Looking for files and covers'; this.changed();
			log(`rip check: ${a.list.length} of ${a.albums} albums to look at, tags read in ${a.timing.totalMs} ms (${a.timing.evalMs} ms in one go)`);
			const lib = App.screens.library, info = new Map(((lib && lib.albums) || []).map(x => [x.key, x]));
			const b = await Worker.RunAsync(ripFilesJob, { key: '[%album artist%]$char(2)[%album%]$char(2)[%discogs_release_id%]', pos: TAG.POS, covers: CoverDisk.dir, known });
			for (const r of a.list) { delete r.gone; delete r.bare; }
			b.keys.forEach((k, i) => H.set(k, b.handles[i]));
			const get = k => {
				let r = by.get(k);
				if (!r) { const x = info.get(k) || {}, [artist, album, rid] = k.split('\u0002'); r = { key: k, artist, album: album || x.album || '', rid, mid: x.mid || '', year: x.year || '', catno: x.catno || '', format: x.format || '', n: x.tracks || 0 }; by.set(k, r); a.list.push(r); }
				return r;
			};
			for (const [k, pos, n, of] of b.gone) { const r = get(k); r.gone = { pos: pos.filter(Boolean), n, of }; r.n = of; }
			for (const k of b.bare) get(k).bare = 1;
			this.away = b.away; this.at = Date.now(); this.set(a.list, H);
			Db.setCache('ripcheck', { list: a.list, at: this.at, away: this.away });
			Db.setCache('ripcheck.covers', { keys: [...known.filter(k => !by.has(k) || !by.get(k).bare), ...b.found].slice(-60000) });
			log(`rip check: ${b.files} files looked for in ${b.timing.filesMs} ms, ${b.timing.asked} covers asked for; all in ${b.timing.totalMs} ms${b.away.length ? '; ' + b.away.length + ' drive(s) away' : ''}`);
		})().catch(e => log('rip check failed:', (e && e.message) || String(e))).finally(() => { this.busy = ''; this.changed(); });
	},
	set(list, H) { this.list = list; this.H = H; },
	handle(r) { return (this.H && this.H.get(r.key)) || null; },

	hidden() { const v = Settings.get('check.hidden'); return new Set(Array.isArray(v) ? v : []); },
	hide(r, kinds, on) { const s = this.hidden(); for (const k of kinds) if (on) s.add(k + '|' + r.key); else s.delete(k + '|' + r.key); Settings.set('check.hidden', [...s]); this.changed(); const p = App.screens.playlist; if (p && kinds.includes('dupe')) p.changed(); },

	kinds(r) { return CHECKS.filter(c => r[c.id]).map(c => c.id); },
	// all = what is wrong with a rip; albums that only lack Discogs data have their own list and are not counted.
	// { all, gone, miss … : rows; hidden }; a row is { r, show: [kinds not hidden], off: [kinds hidden] }
	read() {
		if (this.groups) return this.groups;
		const g = { all: [], hidden: [] }, off = this.hidden(), rank = Object.fromEntries(CHECKS.map((c, i) => [c.id, i]));
		for (const c of CHECKS) g[c.id] = [];
		// duplicates have a list of their own; an album can be in both
		const twice = new Map(), rows = [];
		for (const d of Dupes.list()) { if (!twice.has(d.key)) twice.set(d.key, []); twice.get(d.key).push(d); }
		for (const r of this.list || []) { const t = twice.get(r.key); if (t) twice.delete(r.key); rows.push(t ? { ...r, dupe: t } : r); }
		for (const t of twice.values()) { const { key, artist, album, rid, mid, year, catno, format, n } = t[0]; rows.push({ key, artist, album, rid, mid, year, catno, format, n, dupe: t }); }
		for (const r of rows) {
			const ks = this.kinds(r), row = { r, show: ks.filter(k => !off.has(k + '|' + r.key)), off: ks.filter(k => off.has(k + '|' + r.key)), q: [r.artist, r.album, r.year, r.catno].join(' ').toLowerCase() };
			if (row.show.length) { if (row.show.some(k => k !== 'nodata')) g.all.push(row); for (const k of row.show) g[k].push(row); }
			if (row.off.length) g.hidden.push(row);
		}
		const share = r => (r.of ? (r.of - r.n) / r.of : 0.5), cmp = (a, b) => rank[a.show[0]] - rank[b.show[0]] || b.show.length - a.show.length || (a.show[0] === 'miss' ? share(b.r) - share(a.r) : 0) ||
			libCmp(libArtistKey(a.r.artist || '~'), libArtistKey(b.r.artist || '~')) || libCmp(a.r.album, b.r.album);
		for (const k in g) if (k !== 'hidden') g[k].sort(cmp);
		return (this.groups = g);
	},
	count() { return this.list ? this.read().all.length : null; },

	// the two lines that explain a row: [what is wrong, more about it]
	words(r, kind) {
		if (kind === 'gone') return [r.gone.n === r.gone.of ? 'None of its ' + r.gone.of + ' files are there' : `${r.gone.n} of ${r.gone.of} files are gone`, r.gone.pos.slice(0, 12).join(', ')];
		if (kind === 'miss') {
			const T = DiscogsTracks.peek(r.rid), names = T && T.t ? new Map(T.t.map(([p, n]) => [p.toUpperCase(), n])) : null;
			const end = r.miss.find(s => s[0] === '+'), list = r.miss.filter(s => s[0] !== '+').map(p => (names && names.get(p.toUpperCase()) ? p + ' ' + names.get(p.toUpperCase()) : p));
			if (end) list.push((list.length ? 'and ' : '') + (end === '+1' ? 'one track' : end.slice(1) + ' tracks') + (list.length ? ' more' : ' by the total in the tags'));
			return [r.of ? `${r.n} of ${r.of} tracks` : `${r.n} tracks`, 'Missing: ' + list.slice(0, 12).join(', ') + (list.length > 12 ? ` and ${list.length - 12} more` : '')];
		}
		if (kind === 'mixed') return [r.mixed, 'Probably two different rips'];
		if (kind === 'dupe') { const d = r.dupe[0], c = r.dupe.flatMap(x => x.copies); return [`${c.length} copies, ${Dupes.how(d)}`, c.map(x => Dupes.short(x.home, c)).join('  \u00B7  ')]; }
		if (kind === 'lossy') {
			const own = DiscogsCollection.owned(r.rid) || (r.mid && DiscogsCollection.data && DiscogsCollection.data.ownedMasters.get(String(r.mid))) || null, e = own && own.find(x => ToRip.kind(x.format) !== 'file');
			return [r.lossy, e ? 'You own this on ' + (ToRip.shortFormat(e.format) || 'disc') : DiscogsCollection.data ? 'Not in your collection' : ''];
		}
		if (kind === 'bare') { const T = DiscogsTracks.peek(r.rid); return ['No picture in the files or folder', T && T.t ? (T.pics ? 'Discogs has one' : 'Discogs has none either') : '']; }
		return [`${r.n} track${r.n === 1 ? '' : 's'}`, 'Without a Discogs release number'];
	},
};

// A release's track list as Discogs has it, kept in the skin's database for good:
// { t: [[position, title]], pics: how many pictures }. One question every 1.1 seconds.
const DiscogsTracks = {
	mem: new Map(), queue: [], busy: false, notBefore: 0, onChange: null,
	table() { if (!this.made) { this.made = true; Db.exec('CREATE TABLE IF NOT EXISTS release_tracks (release_id INTEGER PRIMARY KEY, json TEXT NOT NULL, updated INTEGER NOT NULL)'); } },
	peek(rid) {
		rid = String(rid || '');
		if (!/^\d+$/.test(rid)) return null;
		if (this.mem.has(rid)) return this.mem.get(rid);
		this.table();
		let v = null;
		try { const r = Db.query('SELECT json FROM release_tracks WHERE release_id = ?', [parseInt(rid, 10)]); if (r.length) v = JSON.parse(r[0].json); } catch (e) { v = null; }
		this.mem.set(rid, v);
		return v;
	},
	// the releases on screen; what is no longer on screen is dropped
	want(rids) {
		if (!Settings.get('discogs.pressing') || !DiscogsCollection.token()) return;
		this.queue = rids.map(String).filter(r => /^\d+$/.test(r) && !this.peek(r));
		this.pump();
	},
	async pump() {
		if (this.busy || !this.queue.length || Date.now() < this.notBefore) return;
		this.busy = true;
		const C = DiscogsCollection, rid = this.queue.shift();
		try {
			for (let wait; (wait = C.lastCall + 1100 - Date.now()) > 0;) await new Promise(r => setTimeout(r, wait));
			C.lastCall = Date.now();
			const r = await http.RequestAsync(DISCOGS_API + 'releases/' + rid, { Headers: { 'User-Agent': DISCOGS_UA, Authorization: 'Discogs token=' + C.token() }, Timeout: 15000, FollowRedirects: false }).Result;
			if (r.Status !== 200 && r.Status !== 404) throw new Error('Discogs answered ' + r.Status);
			const v = this.read(r.Status === 200 ? JSON.parse(r.Body) : {});
			this.mem.set(rid, v); this.table();
			Db.exec('INSERT OR REPLACE INTO release_tracks(release_id, json, updated) VALUES (?, ?, ?)', [parseInt(rid, 10), JSON.stringify(v), Date.now()]);
		} catch (e) { this.notBefore = Date.now() + 5 * 60 * 1000; log('Discogs track list failed, trying again in 5 minutes:', (e && e.message) || String(e)); }
		this.busy = false;
		if (this.onChange) this.onChange();
		this.pump();
	},
	read(j) {
		const t = [], add = l => { for (const x of Array.isArray(l) ? l : []) { if (x && x.position && x.type_ !== 'heading') t.push([String(x.position).slice(0, 12), String(x.title || '').slice(0, 120)]); if (x && x.sub_tracks) add(x.sub_tracks); } };
		add(j.tracklist);
		return { t: t.slice(0, 600), pics: Array.isArray(j.images) ? j.images.length : 0 };
	},
};

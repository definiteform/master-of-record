'use strict';
// Left to rip: your Discogs collection held against your library. A record counts as ripped when
// its release id is in the library, or when you matched it to an album yourself. Only its master
// there = another pressing is ripped. Digital files in the collection are left out, and so are
// folders you do not count as yours (Settings, Discogs).
//
// What you decide is kept in the settings: 'rip.hidden' (release ids), 'rip.now' (being ripped),
// 'rip.again' (in the library, to be ripped again), 'rip.match' (release id -> album in the library).

const RIP_VIEWS = [
	{ id: 'none',   name: 'Nothing ripped',         note: 'You own these, and no pressing of them is in your library' },
	{ id: 'other',  name: 'Other pressing ripped',  note: 'You own these, and your library has a different pressing' },
	{ id: 'extra',  name: 'Ripped, not in collection', note: 'In your library with Discogs data, but no pressing is in your collection' },
	{ id: 'hidden', name: 'Hidden by you',          note: 'Right-click one to put it back' },
];

const ToRip = {
	res: null, stamp: '',

	list(k) { const v = Settings.get('rip.' + k); return Array.isArray(v) ? v.map(String) : []; },
	has(k, rid) { return this.list(k).includes(String(rid)); },
	mark(k, rid, on) {
		const s = new Set(this.list(k));
		if (on) s.add(String(rid)); else s.delete(String(rid));
		Settings.set('rip.' + k, [...s]); this.forget();
	},
	matches() { const m = Settings.get('rip.match'); return m && typeof m === 'object' ? m : {}; },
	match(rid, key) { const m = { ...this.matches() }; if (key) m[rid] = key; else delete m[rid]; Settings.set('rip.match', m); this.forget(); },
	forget() { this.stamp = ''; },

	// "Box Set, Limited Edition + Vinyl, LP" -> "LP box"; "Vinyl, LP, Album, Reissue" -> "LP"
	shortFormat(fmt, qty) {
		const parts = String(fmt || '').split(' + '), box = /^box set/i.test(parts[0]) && parts.length > 1, main = (box ? parts[1] : parts[0]) || '';
		const w = main.split(',').map(s => s.trim()), kind = Media.kindOf(main);
		const size = w.find(s => /^(LP|EP|10"|12"|7"|Mini-Album)$/i.test(s));
		const name = kind === 'vinyl' ? (/^ep$/i.test(size || '') ? 'Vinyl EP' : size && !/mini/i.test(size) ? size : 'Vinyl') : kind === 'reel' ? 'Reel-to-reel' : kind === 'shellac' ? '78' : w[0] || '';
		return (qty > 1 ? qty + ' \u00D7 ' : '') + name + (box ? ' box' : parts.length > 1 ? ' + ' + parts[1].split(',')[0] : '');
	},
	kind(fmt) { const p = String(fmt || '').split(' + '); return Media.kindOf(/^box set/i.test(p[0]) && p.length > 1 ? p[1] : p[0]); },

	// { none, other, extra, hidden } lists of { rid, mid, title, artist, year, catno, label, fmt, kind, folder, added, now, again, q, e or a }
	// albums: the Library screen's list
	read(albums) {
		const C = DiscogsCollection.data;
		if (!C || !albums) return null;
		const stamp = [C.updated, C.collection.length, albums.length].join('|');
		if (this.res && this.stamp === stamp && this.from === albums && this.fromC === C) return this.res;
		const t0 = Date.now(), rids = new Map(), mids = new Map(), keys = new Set();
		for (const a of albums) {
			keys.add(a.key);
			if (a.rid && !rids.has(String(a.rid))) rids.set(String(a.rid), a);
			if (a.mid && !mids.has(String(a.mid))) mids.set(String(a.mid), a);
		}
		const res = { none: [], other: [], extra: [], hidden: [], owned: 0 }, seen = new Set(), match = this.matches();
		const hidden = new Set(this.list('hidden')), now = new Set(this.list('now')), again = new Set(this.list('again')), used = new Set(Object.values(match));
		for (const e of C.collection) {
			const rid = String(e.id);
			if (seen.has(rid)) { const it = seen.has(rid) && res.byId && res.byId.get(rid); if (it) it.copies++; continue; }
			seen.add(rid);
			const kind = this.kind(e.format);
			if (kind === 'file') continue; // bought as files: nothing to rip
			res.owned++;
			const redo = again.has(rid);
			if (!redo && (rids.has(rid) || (match[rid] && keys.has(match[rid])))) continue;
			const it = { rid, mid: e.master ? String(e.master) : '', title: Names.strip(e.title || '') || 'Untitled', artist: Names.strip(e.artist || ''), year: e.year ? String(e.year) : '',
				catno: /^none$/i.test(e.catno || '') ? '' : e.catno || '', label: Names.strip(e.label || ''), fmt: this.shortFormat(e.format, e.qty), kind, folder: e.folder, added: e.added || '', now: now.has(rid), again: redo, copies: 1, e };
			it.other = it.mid ? mids.get(it.mid) || null : null;
			(res.byId || (res.byId = new Map())).set(rid, it);
			(hidden.has(rid) ? res.hidden : it.other && !redo ? res.other : res.none).push(it);
		}
		for (const a of albums) {
			if (!a.rid || a.kind === 'File' || C.owned.has(String(a.rid)) || (a.mid && C.ownedMasters.has(String(a.mid))) || used.has(a.key)) continue;
			const it = { rid: String(a.rid), mid: a.mid || '', title: a.album || 'Untitled', artist: a.artist, year: a.year, catno: a.catno, label: a.labels[0] || '', fmt: this.shortFormat(a.format), kind: this.kind(a.format), added: a.added || '', a };
			(hidden.has(it.rid) ? res.hidden : res.extra).push(it);
		}
		for (const k in res) if (Array.isArray(res[k])) for (const it of res[k]) it.q = [it.title, it.artist, it.year, it.catno, it.label, it.fmt].join(' ').toLowerCase();
		this.res = res; this.stamp = stamp; this.from = albums; this.fromC = C;
		log(`left to rip: ${res.none.length} of ${res.owned} records, ${res.other.length} as another pressing, in ${Date.now() - t0} ms`);
		if (App.screens.library && App.screens.library.handles && !(this.saved === res.none.length)) { this.saved = res.none.length; Db.setCache('rip.count', { n: this.saved }); } // for Home
		return res;
	},
	// the number on the tab and on Home; null when there is no collection to compare
	count() { const L = App.screens.library, r = L && L.albums.length ? this.read(L.albums) : null; return r ? r.none.length : null; },
};

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const RIP_SORTS = [
	{ id: 'added',  name: 'Newest in collection', cmp: (a, b) => byText(b.added, a.added) },
	{ id: 'oldest', name: 'Longest in collection', cmp: (a, b) => byText(a.added || '9', b.added || '9') },
	{ id: 'artist', name: 'Artist', cmp: (a, b) => libCmp(libArtistKey(a.artist || '~'), libArtistKey(b.artist || '~')) || byText(a.year || '9', b.year || '9') },
	{ id: 'year',   name: 'Year', cmp: (a, b) => byText(a.year || '9', b.year || '9') || libCmp(a.artist, b.artist) },
	{ id: 'label',  name: 'Label and catalogue number', cmp: (a, b) => libCmp(a.label || '~', b.label || '~') || libCmp(a.catno || '~', b.catno || '~') },
];

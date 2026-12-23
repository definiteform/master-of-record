'use strict';
// A release kept with a folder for each disc ("Disc 1 of 3", "Disc 2 of 3") is one release;
// the same release twice in different folders (a needle drop and a CD rip) is two copies.
//
// Folders of one release belong together when they stand side by side, or one inside the
// other, and hold different discs:
// - their tags say so: no disc (or vinyl side) is in both, or
// - their names do: "Album CD1" and "Album CD2", unless they hold the same songs.
// Everything else is a copy of its own. A joined release goes by its first folder's path.

const Discs = {
	MARK: /(?:^|[^\p{L}\p{N}])(?:(?:disc|disk|cd|dvd|lp|vinyl|record|tape|cassette|side)[\s._#-]*(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten)|side[\s._-]*([a-z]))(?![\p{L}\p{N}])/iu,
	WORDS: ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'],
	SIDE: /^([A-Z]{1,2})\d*$/i,
	MAX: 400, // more folders than this under one name is no release
	// groupings that are about the folder, the disc or the file itself keep to the folders
	byFolder: g => ['folder', 'albumdisc', 'quality', 'custom'].includes(g.id),

	plain: s => { const p = s.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase(); return /^\d{0,3}$/.test(p) ? '' : p; },
	// a folder's (or an album's) name: which disc it says it is, and the text before and after that
	name(s) {
		if (/^\s*\d{1,2}\s*$/.test(s)) return { no: parseInt(s, 10), stem: '', tail: '', text: '' };
		const m = this.MARK.exec(s);
		if (!m) return { no: 0, stem: this.plain(s), tail: '', text: s };
		const v = (m[1] || m[2]).toLowerCase(), no = /^\d/.test(v) ? parseInt(v, 10) : m[2] ? v.charCodeAt(0) - 96 : this.WORDS.indexOf(v) + 1;
		const stem = this.plain(s.slice(0, m.index));
		return { no, stem, tail: this.plain(s.slice(m.index + m[0].length)), text: stem ? s.slice(0, m.index).replace(/[\s\-_.,:;([{\u00B7\u2013]+$/, '') : '' };
	},
	leaf: d => d.slice(d.lastIndexOf('\\') + 1),
	parent: d => d.slice(0, Math.max(0, d.lastIndexOf('\\'))),
	natural: (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }) || (a < b ? -1 : a > b ? 1 : 0),
	// the disc a track is on: its tag, else a position like 2-05
	discOf(disc, pos) { const m = parseInt(disc, 10) || 0; if (m) return m; const p = /^(\d{1,3})[-.]\d/.exec(pos || ''); return p ? parseInt(p[1], 10) : 1; },

	// rows: [release (Discogs number, else artist and album; '' = not known), folder, disc, position, title]
	// -> for each { home: folder its copy goes by, name: to tell copies apart, disc, joined, copies }
	join(rows) {
		const rels = new Map(), out = new Array(rows.length);
		rows.forEach((r, i) => {
			let e = rels.get(r[0]);
			if (!e) rels.set(r[0], e = { dir: r[1], dirs: null, at: [] });
			e.at.push(i);
			if (!e.dirs && r[1] !== e.dir) e.dirs = new Set([e.dir]);
			if (e.dirs) e.dirs.add(r[1]);
		});
		for (const [rel, e] of rels) {
			if (!e.dirs || !rel || e.dirs.size > this.MAX) { const copies = e.dirs ? e.dirs.size : 1; for (const i of e.at) out[i] = { home: rows[i][1], name: this.leaf(rows[i][1]), disc: this.discOf(rows[i][2], rows[i][3]), joined: false, copies }; continue; }
			const D = new Map();
			for (const d of e.dirs) D.set(d, { d, n: this.name(this.leaf(d)), whole: new Set(), sided: new Set(), sides: new Set(), songs: new Set() });
			for (const i of e.at) {
				const f = D.get(rows[i][1]), s = this.SIDE.exec(rows[i][3] || ''), no = this.discOf(rows[i][2], rows[i][3]);
				if (s) { f.sides.add(no + s[1].toUpperCase()); f.sided.add(no); } else f.whole.add(no);
				if (rows[i][4] && rows[i][4] !== '?') f.songs.add(rows[i][4].toLowerCase());
			}
			const ups = new Set([...D.keys()].map(this.parent)), beds = new Map(); // folders side by side, with the one around them if it holds tracks too
			for (const f of D.values()) {
				f.root = ups.has(f.d);
				f.bed = f.root ? f.d : this.parent(f.d);
				if (f.root) f.n = { no: 1, stem: '', tail: '\\', text: '' };
				if (!beds.has(f.bed)) beds.set(f.bed, []);
				beds.get(f.bed).push(f);
			}
			const copies = [];
			for (const [bed, list] of beds) {
				list.sort((a, b) => b.root - a.root || this.natural(a.d, b.d));
				const here = [];
				for (const f of list) {
					const fits = here.filter(c => c.every(x => this.apart(x, f) || this.numbered(x, f)));
					const c = fits.find(q => q.some(x => x.n.stem === f.n.stem && x.n.tail === f.n.tail)) || fits[0];
					if (c) c.push(f); else here.push([f]);
				}
				for (const c of here) {
					const tags = c.every((x, i) => c.every((y, k) => k <= i || this.apart(x, y))); // the tags tell the discs apart
					copies.push({ c, tags, name: c.some(f => f.root) || (c[0].n.no && !c[0].n.text) ? this.leaf(bed) || this.leaf(c[0].d) : c.length > 1 ? c.some(f => f.n.no) && c.every(f => f.n.stem === c[0].n.stem) ? c[0].n.text : this.leaf(bed) : this.leaf(c[0].d) });
				}
			}
			const seen = new Map();
			for (const q of copies) seen.set(q.name, (seen.get(q.name) || 0) + 1);
			const of = new Map();
			for (const q of copies) for (const f of q.c) of.set(f.d, { home: q.c[0].d, name: seen.get(q.name) > 1 ? this.leaf(q.c[0].d) : q.name, no: q.tags ? 0 : f.n.no, joined: q.c.length > 1 });
			for (const i of e.at) { const q = of.get(rows[i][1]); out[i] = { home: q.home, name: q.name, disc: q.no || this.discOf(rows[i][2], rows[i][3]), joined: q.joined, copies: copies.length }; }
		}
		return out;
	},
	// no disc and no side in both; a side and a plain number of the same disc may be the same track
	apart(a, b) {
		for (const n of a.whole) if (b.whole.has(n) || b.sided.has(n)) return false;
		for (const n of b.whole) if (a.sided.has(n)) return false;
		for (const s of a.sides) if (b.sides.has(s)) return false;
		return true;
	},
	// the names count the discs ("Album" itself is the first when the other is "Album CD2")
	numbered(a, b) {
		if (a.n.stem !== b.n.stem || !(a.n.no || b.n.no)) return false;
		if ((!a.n.no || !b.n.no) && !a.n.stem) return false;
		if ((a.n.no || 1) === (b.n.no || 1)) return false;
		let same = 0; for (const s of a.songs) if (b.songs.has(s)) same++;
		return same * 2 <= Math.min(a.songs.size, b.songs.size);
	},

	// the same for tracks in a list of files
	TF: null,
	rel: (rid, artist, album) => (rid && rid !== '?' ? rid : album && album !== '?' ? artist + '\u0002' + album : ''),
	read(items) {
		if (!this.TF) this.TF = fb.TitleFormat(['%discogs_release_id%', '%album artist%', '%album%', '$directory_path(%path%)', '%discnumber%', TAG.POS, '%title%', TAG.POS_SORT].join('$char(1)'));
		const v = this.TF.EvalWithMetadbs(items).map(s => s.split('\u0001'));
		const rows = v.map(r => [this.rel(r[0], r[1], r[2]), r[3], r[4], r[5], r[6]]);
		return { rows, pos: v.map(r => r[7]), at: this.join(rows) };
	},
	// tracks sorted by release: each release's copies one after the other, their discs in order.
	// The new order as old places, or null when it is right already (folders: by folder only)
	order(items, folders) {
		const { rows, pos, at } = this.read(items), home = i => (folders ? rows[i][1] : at[i].home), order = rows.map((r, i) => i);
		let moved = false;
		for (let a = 0; a < rows.length;) {
			let b = a, dirs = false;
			while (b + 1 < rows.length && rows[b + 1][0] === rows[a][0]) { b++; if (rows[b][1] !== rows[a][1]) dirs = true; }
			if (dirs && rows[a][0]) {
				const run = order.slice(a, b + 1).sort((x, y) => (home(x) !== home(y) ? this.natural(home(x), home(y)) : at[x].disc - at[y].disc || (pos[x] < pos[y] ? -1 : pos[x] > pos[y] ? 1 : 0)) || x - y);
				run.forEach((v, k) => { if (v !== a + k) moved = true; order[a + k] = v; });
			}
			a = b + 1;
		}
		return moved ? order : null;
	},
};

'use strict';
// "Artist, release order" and "Label, release order": a playlist's releases from the earliest
// to the latest, under a heading for each year (screens/playlist.js draws them).
//
// - The date is when the record first came out (a 1979 pressing of a 1968 album stands under
//   1968) or this pressing's own.
// - When only the year is known (1 January in a tag means the same), the record goes where its Discogs number puts it among the
//   others of that year (new records are listed as they come out; before 2005 that says little,
//   and it goes after those with a date).
// - Pressings of one Discogs master stay together, the earliest pressing first. One without a
//   master belongs to the record of the same artist and title.
// - Compilations can go to the end of each artist or label. Releases without a date go last.
// - A release by two artists, or on two labels, stands under the one the playlist has most of.

const Chron = {
	MODES: { artist: 'chron.artistDate', label: 'chron.labelDate' },
	TF: null,
	fields() {
		return ['%discogs_artist_id%', '$if2($meta_sep(album artist,$char(3)),%album artist%)', '$meta_sep(discogs_label_id,$char(3))',
			'$if2($meta_sep(discogs_label,$char(3)),$meta_sep(label,$char(3)))', '$if2(%discogs_format%,%media%)', '%compilation%', '%releasetype%',
			'$if3(%original release date%,%originaldate%,%date%,)', '[%discogs_released_raw%]$char(4)[%discogs_released%]$char(4)$if(%discogs_released_raw%%discogs_released%,,$if3(%original release date%,%originaldate%,%date%,))', '%discogs_master_release_id%', '%discogs_release_id%', '%album%',
			'$directory_path(%path%)', '$num($if2(%discnumber%,1),4)', TAG.POS_SORT].join('$char(1)');
	},
	opts(mode) { return { mode, date: Settings.get(this.MODES[mode]), last: Settings.get('chron.compsLast') }; },
	// at: which folders are discs of one release (core/discs.js), when it has been worked out
	read(items, mode, at) {
		if (!this.TF) this.TF = fb.TitleFormat(this.fields());
		if (!at) at = Discs.read(items).at;
		return this.arrange(this.TF.EvalWithMetadbs(items).map((s, i) => { const r = s.split('\u0001').map(v => (v === '?' ? '' : v)); r[12] = at[i].home; r[13] = String(at[i].disc).padStart(4, '0'); return r; }), this.opts(mode));
	},

	// a date that sorts: 1968-05-03; an unknown month or day is 99 (1 January too: it stands in
	// for a date nobody knows). '' when there is no year
	day(s) {
		s = String(s || '');
		const w = /(?:(\d{1,2})(?:st|nd|rd|th)?\s+)?\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(?:(\d{1,2}),?\s+)?(\d{4})\s*$/i.exec(s); // 29 Jun 2009, Jun 2009, June 29, 2009
		if (w) return this.day(`${w[4]}-${this.MONTHS.indexOf(w[2].toLowerCase()) + 1}-${w[1] || w[3] || 0}`);
		const m = /^(\d{4})(?:[-\/.](\d{1,2}))?(?:[-\/.](\d{1,2}))?/.exec(s) || /(?:^|\D)(\d{4})(?!\d)/.exec(s);
		if (!m || m[1] === '9999' || m[1] < '1000') return '';
		const p = v => (parseInt(v, 10) > 0 ? String(parseInt(v, 10)).padStart(2, '0') : '99');
		const mo = p(m[2]), d = p(m[2] ? m[3] : '');
		return mo === '01' && d === '01' ? `${m[1]}-99-99` : `${m[1]}-${mo}-${d}`;
	},
	MONTHS: ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'],
	// of several notes of one date the one that says most; the first one's year holds
	finest(list) { const d = list.map(s => this.day(s)).filter(Boolean); return d.filter(s => s.slice(0, 4) === d[0].slice(0, 4)).sort()[0] || ''; },
	VARIOUS: /^various( artists)?$/i,

	// rows (one per track, as fields() gives them) -> { order: old places in the new order,
	// sorted: already so, info: per track in the OLD order { who, name, id, comp, year, note, rel } }
	arrange(rows, o) {
		const artist = o.mode === 'artist', norm = artist ? s => LovedLabels.normArtist(s) : s => LovedLabels.norm(s);
		const rels = new Map(), of = [];
		for (const r of rows) {
			const k = `${r[10] || r[1] + '\u0002' + r[11]}\u0002${r[12]}`;
			let e = rels.get(k);
			if (!e) {
				const names = artist ? r[1].split('\u0003').map(s => s.trim()).filter(Boolean) : splitLabels(r[3]), ids = Names.ids(artist ? r[0] : r[2]);
				rels.set(k, e = { k, r, names, ids: ids.length === names.length ? ids : names.length === 1 ? ids.slice(0, 1) : [], n: 0 });
				e.ids = e.names.map((s, i) => (artist ? Names.sure(s, e.ids[i] ? (e.names.length > 1 ? [e.ids[i]] : ids) : []) : e.ids[i]) || Names.idOf(o.mode, s, '')); // two of one name in the library: which one it is
				e.comp = /compilation/i.test(r[4]) || /^(1|yes|true)$/i.test(r[5]) || /compilation/i.test(r[6]) || this.VARIOUS.test(r[1]);
				e.own = this.finest(r[8].split('\u0004')); e.first = this.day(r[7]);
				if (!e.first || (e.own && e.own.slice(0, 4) < e.first.slice(0, 4))) e.first = e.own || e.first;
				else if (e.own.slice(0, 4) === e.first.slice(0, 4)) e.own = e.first = this.finest([e.own, e.first]);
				e.name = norm(r[1]) + '\u0002' + r[11].toLowerCase().trim();
				e.master = r[9] && r[9] !== '0' ? r[9] : '';
				e.num = parseInt(r[10], 10) || Infinity;
			}
			e.n++; of.push(e);
		}
		const all = [...rels.values()];
		// one name with one ID anywhere in the playlist: the releases without the ID are theirs too
		const idsOf = new Map();
		for (const e of all) e.names.forEach((n, i) => { if (e.ids[i]) { const k = norm(n); if (!idsOf.has(k)) idsOf.set(k, new Set()); idsOf.get(k).add(e.ids[i]); } });
		const count = new Map(), spelled = new Map();
		for (const e of all) {
			e.keys = e.names.map((n, i) => { const s = idsOf.get(norm(n)); return e.ids[i] || (s && s.size === 1 ? [...s][0] : norm(n)); });
			e.keys.forEach((k, i) => {
				count.set(k, (count.get(k) || 0) + 1);
				if (!spelled.has(k)) spelled.set(k, new Map());
				const m = spelled.get(k); m.set(e.names[i], (m.get(e.names[i]) || 0) + 1);
			});
		}
		// a pressing without a master: the one other record of that artist and title, if there is just one
		const named = new Map();
		for (const e of all) if (e.master) { if (!named.has(e.name)) named.set(e.name, new Set()); named.get(e.name).add(e.master); }
		for (const e of all) if (!e.master) { const s = named.get(e.name); e.master = s && s.size === 1 ? [...s][0] : e.name; }
		// the earliest date any pressing of the same record gives, and its lowest Discogs number
		const early = new Map(), low = new Map();
		for (const e of all) low.set(e.master, Math.min(e.num, low.has(e.master) ? low.get(e.master) : Infinity));
		for (const e of all) if (e.first && (!early.has(e.master) || e.first < early.get(e.master))) early.set(e.master, e.first);
		const names = new Map();
		for (const e of all) {
			let best = 0;
			for (let i = 1; i < e.keys.length; i++) if (count.get(e.keys[i]) > count.get(e.keys[best])) best = i;
			e.who = e.keys[best] || '';
			if (!names.has(e.who)) {
				const s = spelled.get(e.who), raw = s ? [...s].sort((a, b) => b[1] - a[1])[0][0] : '', id = /^\d+$/.test(e.who) ? e.who : '';
				names.set(e.who, { id, raw, name: raw ? Names.show(o.mode, raw, id) : artist ? 'Unknown artist' : 'No label', end: !raw ? 2 : artist && this.VARIOUS.test(raw) ? 1 : 0 });
			}
			e.first = early.get(e.master) || '';
			e.date = o.date === 'pressing' ? e.own || e.first : e.first;
			e.year = e.date.slice(0, 4);
			const oy = e.own.slice(0, 4), fy = e.first.slice(0, 4);
			e.note = !oy || !fy || oy <= fy ? '' : o.date === 'pressing' ? `first out in ${fy}` : `${oy} reissue`;
		}
		const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0), txtCmp = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
		const plain = s => s.replace(/^the\s+/i, '');
		this.place(all, low, o);
		all.sort((a, b) => {
			if (a.who !== b.who) { const x = names.get(a.who), y = names.get(b.who); return x.end - y.end || txtCmp(plain(x.name), plain(y.name)) || cmp(a.who, b.who); }
			return (o.last ? a.comp - b.comp : 0) || cmp(a.spot || '~', b.spot || '~') || cmp(low.get(a.master), low.get(b.master)) || cmp(a.master, b.master) || cmp(a.own || a.date || '~', b.own || b.date || '~')
				|| cmp(a.num, b.num) || txtCmp(a.r[11], b.r[11]) || cmp(a.r[12], b.r[12]);
		});
		all.forEach((e, i) => { e.at = i; });
		const order = rows.map((r, i) => i).sort((a, b) => of[a].at - of[b].at || cmp(rows[a][13], rows[b][13]) || cmp(rows[a][14], rows[b][14]) || a - b);
		const info = of.map(e => ({ rel: e.k, who: e.who, name: names.get(e.who).name, id: names.get(e.who).id, raw: names.get(e.who).raw, comp: o.last && e.comp, year: e.year, note: e.note, both: e.names.length > 1 }));
		const sum = new Map(); // per artist or label: how many releases, from when to when
		for (const e of all) {
			const s = sum.get(e.who) || { n: 0, from: '', to: '' }; s.n++;
			if (e.year) { if (!s.from || e.year < s.from) s.from = e.year; if (e.year > s.to) s.to = e.year; }
			sum.set(e.who, s);
		}
		return { mode: o.mode, order, sorted: order.every((v, i) => v === i), info, sum };
	},
	// where each stands in its year (spot): its date, and for a year alone the place among the
	// dated records that fits the Discogs numbers best
	place(all, low, o) {
		const years = new Map();
		for (const e of all) {
			e.spot = e.date;
			if (!(e.year >= '2005')) continue;
			const k = e.who + '\u0002' + (o.last && e.comp ? 1 : 0) + '\u0002' + e.year;
			if (!years.has(k)) years.set(k, []);
			years.get(k).push(e);
		}
		const num = e => (o.date === 'pressing' ? e.num : low.get(e.master));
		for (const list of years.values()) {
			const known = list.filter(e => e.date.slice(5, 7) !== '99' && num(e) < Infinity).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : num(a) - num(b)));
			if (!known.length || known.length === list.length) continue;
			for (const e of list) {
				const n = num(e);
				if (e.date.slice(5, 7) !== '99' || n === Infinity) continue;
				let wrong = known.filter(q => num(q) < n).length, best = wrong, at = 0; // before all of them
				known.forEach((q, i) => { wrong += num(q) < n ? -1 : 1; if (wrong <= best) { best = wrong; at = i + 1; } });
				e.spot = at ? known[at - 1].date + '+' : e.year + '-00';
			}
		}
	},
	span(s) { return !s.from ? '' : s.from === s.to ? s.from : `${s.from}\u2013${s.to}`; },
	// puts the playlist in this order; false when it is so already, or may not be changed
	locked(pl) {
		if (plman.IsAutoPlaylist(pl)) return true;
		const l = typeof plman.GetPlaylistLockedActions === 'function' ? plman.GetPlaylistLockedActions(pl) || [] : [];
		return l.includes('ReorderItems');
	},
	sort(pl, res) {
		if (res.sorted || this.locked(pl)) return false;
		const t0 = Date.now(), ok = plman.ReorderPlaylistItems(pl, res.order);
		log(`playlist put in release order: ${res.order.length} tracks in ${Date.now() - t0} ms`);
		return ok !== false;
	},
};

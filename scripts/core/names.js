'use strict';
// Discogs adds a number to names it already has: "Warp (2)", "John Smith (14)".
// The number is never shown. Whether two names are the same artist or label is
// decided by the Discogs IDs in the tags:
//   - same ID, or a copy with no ID (tagged by hand, or not from Discogs):
//     the same one, so merged ("Rhino Records" and "Rhino Records (2)" with
//     the same label ID are one label);
//   - different IDs: different artists or labels that share a name, so kept
//     apart, each with a short hint after the name (its country, years or ID).
// The registry is one pass over the library, made when first needed and again
// after the library changes.

const Names = {
	reg: null,

	// the name without Discogs' number
	strip(s) { return s ? String(s).replace(NAME_NUM, '') : s; },

	// after the library changes, read the names again a little later; when that
	// changes how a name shows, onChange lets the screens redraw
	libraryChanged() {
		this.reg = null;
		if (this.timer) window.ClearTimeout(this.timer);
		this.timer = window.SetTimeout(() => { this.timer = 0; if (!this.reg) this.build(); }, 2000);
	},
	onChange: null,

	ids(s) { return String(s || '').split(/\u0003|[,;]\s*|\s+/).map(v => v.trim()).filter(v => /^\d+$/.test(v)); },

	build() {
		const t0 = Date.now(), reg = { label: new Map(), artist: new Map() };
		let rows = [];
		try {
			rows = fb.TitleFormat('$meta_sep(discogs_label,$char(3))$char(1)$meta_sep(discogs_label_id,$char(3))$char(1)%album artist%$char(1)%discogs_artist_id%$char(1)%discogs_country%$char(1)' + TAG.YEAR)
				.EvalWithMetadbs(fb.GetLibraryItems());
		} catch (e) { log('names: could not read the library:', e.message); }
		const add = (kind, raw, id, country, year, other) => {
			raw = String(raw || '').trim();
			if (!raw || raw === '?') return;
			const name = this.strip(raw), base = name.toLowerCase();
			let e = reg[kind].get(base);
			if (!e) reg[kind].set(base, (e = { forms: new Map(), byId: new Map(), rawId: new Map(), raws: new Map() }));
			e.forms.set(name, (e.forms.get(name) || 0) + 1);
			e.raws.set(raw, id || e.raws.get(raw) || '');
			if (!id) return;
			let x = e.byId.get(id);
			if (!x) e.byId.set(id, (x = { countries: new Map(), others: new Map(), min: 9999, max: 0 }));
			if (country && country !== '?') x.countries.set(country, (x.countries.get(country) || 0) + 1);
			if (other && other !== '?') { other = this.strip(other); x.others.set(other, (x.others.get(other) || 0) + 1); }
			const y = parseInt(year, 10);
			if (y > 1000) { x.min = Math.min(x.min, y); x.max = Math.max(x.max, y); }
			if (!e.rawId.has(raw)) e.rawId.set(raw, id);
		};
		for (const row of rows) {
			const v = row.split('\u0001');
			const labels = v[0] && v[0] !== '?' ? v[0].split('\u0003').flatMap(splitLabels) : [], lids = this.ids(v[1]);
			labels.forEach((l, i) => add('label', l, labels.length === lids.length ? lids[i] : labels.length === 1 ? lids[0] : '', v[4], v[5], v[2]));
			add('artist', v[2], this.ids(v[3])[0] || '', v[4], v[5], labels[0]);
		}
		this.reg = reg;
		let apart = 0, sig = '';
		for (const k of ['label', 'artist']) for (const [base, e] of reg[k]) if (e.byId.size > 1) { apart++; sig += k + base + [...e.byId.keys()].map(id => id + this.hint(e, id)).join() + '|'; }
		if (this.sig !== undefined && sig !== this.sig && this.onChange) window.SetTimeout(() => this.onChange(), 0);
		this.sig = sig;
		log(`names: ${reg.label.size} labels, ${reg.artist.size} artists, ${apart} names shared by different Discogs entries, in ${Date.now() - t0} ms`);
	},

	entry(kind, raw) {
		if (!this.reg) this.build();
		return this.reg[kind].get(this.strip(String(raw || '').trim()).toLowerCase()) || null;
	},

	// the Discogs ID a name stands for, when it can be told
	idOf(kind, raw, id) {
		const e = this.entry(kind, raw);
		if (!e || e.byId.size < 2) return '';
		if (id && e.byId.has(id)) return id;
		return e.rawId.get(String(raw).trim()) || '';
	},

	// how the name is written most often, without the number
	form(e, raw) {
		let best = this.strip(String(raw).trim()), n = -1;
		if (e) for (const [f, c] of e.forms) if (c > n) { best = f; n = c; }
		return best;
	},

	// what tells this one apart: its country, else a name it goes with (an
	// artist on the label, the artist's label), else its years, else its ID
	hint(e, id) {
		const top = (x, k = 'countries') => [...x[k].entries()].sort((a, b) => b[1] - a[1]).map(c => c[0])[0] || '';
		const mine = e.byId.get(id), others = [...e.byId.entries()].filter(([k]) => k !== id).map(([, x]) => x);
		const c = top(mine);
		if (c && others.every(o => top(o) !== c)) return c;
		const w = top(mine, 'others');
		if (w && others.every(o => !o.others.has(w))) return w;
		const yrs = mine.min <= mine.max ? (mine.min === mine.max ? String(mine.min) : `${mine.min}\u2013${mine.max}`) : '';
		if (yrs && others.every(o => !(o.min <= mine.max && mine.min <= o.max))) return yrs;
		return 'Discogs ' + id;
	},

	// the name as shown; also a key: the same for merged names, different for
	// names kept apart
	show(kind, raw, id) {
		if (!raw) return raw;
		const e = this.entry(kind, raw), name = this.form(e, raw);
		const who = e && e.byId.size > 1 ? this.idOf(kind, raw, id) : '';
		return who ? `${name} \u00B7 ${this.hint(e, who)}` : name;
	},

	// every name written in the tags for the same artist or label, for searches
	variants(kind, raw, id) {
		const e = this.entry(kind, raw);
		if (!e) return [String(raw)];
		const who = e.byId.size > 1 ? this.idOf(kind, raw, id) : '';
		const out = new Set([String(raw)]);
		for (const [r, rid] of e.raws) if (who ? rid === who : !rid || e.byId.size < 2) out.add(r);
		return [...out];
	},

	// a list of labels ("A, B") as shown
	showLabels(s, ids) {
		const ls = splitLabels(s), lids = this.ids(ids);
		return ls.map((l, i) => this.show('label', l, ls.length === lids.length ? lids[i] : ls.length === 1 ? lids[0] : '')).join(', ');
	},
};

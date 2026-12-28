'use strict';
// Discogs adds a number to names it already has: "Warp (2)", "John Smith (14)".
// The number is never shown. Whether two names are the same artist or label is
// decided by the Discogs IDs in the tags:
//   - same ID, or a copy with no ID (tagged by hand, or not from Discogs):
//     the same one, so merged ("Rhino Records" and "Rhino Records (2)" with
//     the same label ID are one label);
//   - different IDs: different artists or labels that share a name, so kept
//     apart, each with a short hint after the name (its country, years or ID). One
//     that most of the tracks belong to keeps the plain name.
// An artist's ID tag can name more people than the album artist: a duet lists both, and
// a track by someone else on the album lists them instead. Such an ID says nothing about
// the album artist when other tracks tell which ID is really theirs.
// The registry is one pass over the library. It is read in a background Worker
// (no freeze), kept in the skin database so the next start has it at once, and
// read again only when changed tracks bring a name or an ID it doesn't know yet
// (a play count changing doesn't).

const NAMES_TF = () => '$meta_sep(discogs_label,$char(3))$char(1)$meta_sep(discogs_label_id,$char(3))$char(1)%album artist%$char(1)%discogs_artist_id%$char(1)%discogs_country%$char(1)' + TAG.YEAR + '$char(1)[%artist%]';

// Runs in a Worker (Worker.RunAsync), so it must be self-contained: the pattern
// and the name-number rule come in as text. Returns the registry as plain arrays.
function namesJob(tf, numSrc, numFlags) {
	const t0 = Date.now(), NUM = new RegExp(numSrc, numFlags);
	const strip = s => (s ? String(s).replace(NUM, '') : s);
	const ids = s => String(s || '').split(/\u0003|[,;]\s*|\s+/).map(v => v.trim()).filter(v => /^\d+$/.test(v));
	const split = s => (s ? [...new Set(String(s).split(/\u0003|\r?\n|,\s+/).map(v => v.trim()).filter(Boolean))] : []);
	const reg = { label: new Map(), artist: new Map() };
	const rows = fb.TitleFormat(tf).EvalWithMetadbs(fb.GetLibraryItems());
	const t1 = Date.now();
	const add = (kind, raw, id, country, year, other) => {
		raw = String(raw || '').trim();
		if (!raw || raw === '?') return;
		const name = strip(raw), base = name.toLowerCase();
		let e = reg[kind].get(base);
		if (!e) reg[kind].set(base, (e = { forms: new Map(), byId: new Map(), rawId: new Map(), raws: new Map(), strays: new Set() }));
		e.forms.set(name, (e.forms.get(name) || 0) + 1);
		e.raws.set(raw, id || e.raws.get(raw) || '');
		if (!id) return;
		let x = e.byId.get(id);
		if (!x) e.byId.set(id, (x = { countries: new Map(), others: new Map(), min: 9999, max: 0, n: 0 }));
		x.n++;
		if (country && country !== '?') x.countries.set(country, (x.countries.get(country) || 0) + 1);
		if (other && other !== '?') { other = strip(other); x.others.set(other, (x.others.get(other) || 0) + 1); }
		const y = parseInt(year, 10);
		if (y > 1000) { x.min = Math.min(x.min, y); x.max = Math.max(x.max, y); }
		if (!e.rawId.has(raw)) e.rawId.set(raw, id);
	};
	// whose ID is it: sure when a track has one ID and is by the album artist alone
	const text = s => String(s || '').trim(), sure = new Map(), home = new Map(), seen = new Map(), others = new Map();
	const note = (m, k, id) => { let x = m.get(k); if (!x) m.set(k, (x = new Map())); x.set(id, (x.get(id) || 0) + 1); };
	const own = (v, l) => l.length === 1 && (!v[6] || strip(text(v[6])).toLowerCase() === strip(text(v[2])).toLowerCase());
	const most = m => { let best = '', n = 0; if (m) for (const [k, c] of m) if (c > n) { best = k; n = c; } return best; };
	const words = s => new Set(s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 2 && w !== 'the' && w !== 'and'));
	for (const row of rows) {
		const v = row.split('\u0001'), raw = text(v[2]), l = ids(v[3]);
		if (!raw || raw === '?' || !l.length) continue;
		if (own(v, l)) { note(sure, raw, l[0]); note(home, l[0], strip(raw).toLowerCase()); }
		else { others.set(raw, (others.get(raw) || 0) + 1); for (const id of new Set(l)) note(seen, raw, id); }
	}
	const memo = new Map();
	const artistId = v => {
		const raw = text(v[2]), l = ids(v[3]);
		if (!raw || !l.length) return '';
		const mine = own(v, l), k = raw + '\u0001' + mine + l.join();
		let id = memo.get(k);
		if (id !== undefined) return id;
		const s = sure.get(raw), base = strip(raw).toLowerCase(), at = x => most(home.get(x));
		if (mine) {
			// one ID, but it is someone else's (their name has it far more), and this name has its own
			id = l[0];
			const h = at(id), w = words(base);
			if (h !== base && [...s.keys()].some(x => x !== id && at(x) === base) && ![...words(h)].some(x => w.has(x))) id = '';
		} else if (s) id = l.find(x => s.has(x)) || '';
		else { const c = seen.get(raw); id = l.reduce((a, b) => (c.get(b) > c.get(a) ? b : a)); if (c.get(id) * 2 < others.get(raw)) id = ''; } // ("Various", with the IDs of each track's artist)
		memo.set(k, id);
		return id;
	};
	for (const row of rows) {
		const v = row.split('\u0001');
		const labels = v[0] && v[0] !== '?' ? v[0].split('\u0003').flatMap(split) : [], lids = ids(v[1]);
		labels.forEach((l, i) => add('label', l, labels.length === lids.length ? lids[i] : labels.length === 1 ? lids[0] : '', v[4], v[5], v[2]));
		const aid = artistId(v), first = ids(v[3])[0] || '';
		add('artist', v[2], aid, v[4], v[5], labels[0]);
		if (first && first !== aid) { const e = reg.artist.get(strip(text(v[2])).toLowerCase()); if (e) e.strays.add(first); }
	}
	const out = {};
	for (const k of ['label', 'artist']) out[k] = [...reg[k]].map(([base, e]) => [base, [...e.forms], [...e.byId].map(([id, x]) => [id, [...x.countries], [...x.others], x.min, x.max, x.n]), [...e.rawId], [...e.raws], [...e.strays]]);
	return { reg: out, evalMs: t1 - t0, totalMs: Date.now() - t0 };
}

const Names = {
	reg: null,

	// plain arrays (from the Worker or the skin database) back into Maps
	revive(o) {
		const reg = { label: new Map(), artist: new Map() };
		for (const k of ['label', 'artist']) for (const [base, forms, byId, rawId, raws, strays] of o[k] || []) {
			reg[k].set(base, { label: k === 'label', forms: new Map(forms), byId: new Map(byId.map(([id, c, ot, min, max, n]) => [id, { countries: new Map(c), others: new Map(ot), min, max, n: n || 0 }])), rawId: new Map(rawId), raws: new Map(raws), strays: new Set(strays || []) });
		}
		return reg;
	},
	// the registry kept from last time, so nothing waits for the library at start
	init() {
		if (this.reg || this.triedCache) return;
		this.triedCache = true;
		try { const c = Db.getCache('names'); if (c && c.label) { this.reg = this.revive(c); this.sig = this.sigOf(this.reg); this.fromCache = true; } } catch (e) { log('names: could not read the saved list:', e.message); }
	},

	// the name without Discogs' number
	strip(s) { return s ? String(s).replace(NAME_NUM, '') : s; },

	// after the library changes, read the names again a little later, in the
	// background, and only when the changed tracks bring a name or ID not seen yet
	// (handles: the changed tracks; none = anything may have changed); the old list
	// stays in use meanwhile. When names show differently, onChange redraws.
	libraryChanged(handles) {
		if (this.reg && handles && !this.newNames(handles)) return;
		if (this.timer) window.ClearTimeout(this.timer);
		this.timer = window.SetTimeout(() => { this.timer = 0; this.buildAsync(); }, 2000);
	},
	// do these tracks carry a label or artist (with its ID) the list hasn't got?
	newNames(handles) {
		if (!handles || handles.Count > 5000) return true;
		let rows;
		try { rows = fb.TitleFormat(NAMES_TF()).EvalWithMetadbs(handles); } catch (e) { return true; }
		const known = (kind, raw, id) => {
			raw = String(raw || '').trim();
			if (!raw || raw === '?') return true;
			const e = this.reg[kind].get(this.strip(raw).toLowerCase());
			return !!e && e.raws.has(raw) && (!id || e.byId.has(id) || e.strays.has(id));
		};
		for (const row of rows) {
			const v = row.split('\u0001');
			const labels = v[0] && v[0] !== '?' ? v[0].split('\u0003').flatMap(splitLabels) : [], lids = this.ids(v[1]);
			if (!labels.every((l, i) => known('label', l, labels.length === lids.length ? lids[i] : labels.length === 1 ? lids[0] : ''))) return true;
			if (!known('artist', v[2], this.ids(v[3])[0] || '')) return true;
		}
		return false;
	},
	buildAsync() {
		if (this.building) { this.again = true; return; }
		this.builtAt = Date.now();
		if (typeof Worker === 'undefined' || !Worker.RunAsync) { this.build(); return; }
		this.building = true;
		Worker.RunAsync(namesJob, NAMES_TF(), NAME_NUM.source, NAME_NUM.flags).then(res => {
			this.building = false;
			this.use(this.revive(res.reg), `in ${res.totalMs} ms, in the background`);
			try { Db.setCache('names', res.reg); } catch (e) {}
			if (this.again) { this.again = false; this.buildAsync(); }
		}, e => { this.building = false; log('names: background read failed, reading here:', e && e.message); this.build(); });
	},
	sigOf(reg) {
		let sig = '';
		for (const k of ['label', 'artist']) for (const [base, e] of reg[k]) if (e.byId.size > 1) sig += k + base + [...e.byId.keys()].map(id => id + this.hint(e, id)).join() + '|';
		return sig;
	},
	use(reg, how) {
		this.reg = reg;
		const sig = this.sigOf(reg), apart = sig ? sig.split('|').length - 1 : 0;
		if (this.sig !== undefined && sig !== this.sig && this.onChange) window.SetTimeout(() => this.onChange(), 0);
		this.sig = sig;
		log(`names: ${reg.label.size} labels, ${reg.artist.size} artists, ${apart} names shared by different Discogs entries, ${how}`);
	},
	onChange: null,

	ids(s) { return String(s || '').split(/\u0003|[,;]\s*|\s+/).map(v => v.trim()).filter(v => /^\d+$/.test(v)); },

	// read here and now (only when there is no Worker, or no list at all yet)
	build() {
		try {
			const res = namesJob(NAMES_TF(), NAME_NUM.source, NAME_NUM.flags);
			this.use(this.revive(res.reg), `in ${res.totalMs} ms`);
			try { Db.setCache('names', res.reg); } catch (e) {}
		} catch (e) { log('names: could not read the library:', e.message); if (!this.reg) this.reg = { label: new Map(), artist: new Map() }; }
	},

	entry(kind, raw) {
		if (!this.reg) this.init();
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

	// which of a track's artist IDs (a list) stands for this name; '' when none is known to
	sure(raw, ids) {
		const e = this.entry('artist', raw);
		if (!e) return ids[0] || '';
		if (!e.byId.size) return e.strays.size ? '' : ids[0] || '';
		return ids.find(id => e.byId.has(id)) || e.rawId.get(String(raw).trim()) || (e.byId.size === 1 ? [...e.byId.keys()][0] : '');
	},

	// how the name is written most often, without the number
	form(e, raw) {
		let best = this.strip(String(raw).trim()), n = -1;
		if (e) for (const [f, c] of e.forms) if (c > n) { best = f; n = c; }
		return best;
	},

	// what tells this one apart: its country, else (for an artist) the label they are
	// on, else its years, else its ID. Never an artist for a label: "Warner Bros.
	// Records · Some Band" reads as if the band were part of the label's name.
	// Worked out once per entry and kept: a name like "Not On Label" can have
	// hundreds of Discogs IDs, and comparing each with all the others every time
	// took seconds.
	hint(e, id) {
		if (!e.hints) e.hints = new Map();
		let h = e.hints.get(id);
		if (h !== undefined) return h;
		if (!e.tops) {
			const top = m => { let best = '', n = -1; for (const [k, c] of m) if (c > n) { best = k; n = c; } return best; };
			e.tops = new Map(); e.topCount = new Map(); e.withOther = new Map();
			for (const [i, x] of e.byId) {
				const c = top(x.countries);
				e.tops.set(i, { c, w: top(x.others) });
				if (c) e.topCount.set(c, (e.topCount.get(c) || 0) + 1);
				for (const o of x.others.keys()) e.withOther.set(o, (e.withOther.get(o) || 0) + 1);
			}
		}
		const mine = e.byId.get(id); let rest = 0;
		for (const [i, x] of e.byId) if (i !== id) rest += x.n;
		if (mine && mine.n >= rest * 4 && mine.n) { e.hints.set(id, ''); return ''; } // the one you'd mean by that name
		const t = e.tops.get(id) || { c: '', w: '' };
		if (t.c && e.topCount.get(t.c) === 1) h = t.c;
		else if (!e.label && t.w && e.withOther.get(t.w) === 1) h = t.w;
		else {
			const yrs = mine && mine.min <= mine.max ? (mine.min === mine.max ? String(mine.min) : `${mine.min}\u2013${mine.max}`) : '';
			let apart = !!yrs;
			if (apart) for (const [i, o] of e.byId) if (i !== id && o.min <= mine.max && mine.min <= o.max) { apart = false; break; }
			h = apart ? yrs : 'Discogs ' + id;
		}
		e.hints.set(id, h);
		return h;
	},

	// the name as shown; also a key: the same for merged names, different for
	// names kept apart
	show(kind, raw, id) {
		if (!raw) return raw;
		const e = this.entry(kind, raw), name = this.form(e, raw);
		const who = e && e.byId.size > 1 ? this.idOf(kind, raw, id) : '';
		const hint = who ? this.hint(e, who) : '';
		return hint ? `${name} \u00B7 ${hint}` : name;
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

	// the labels of one release, on its own page or panel: only the names, as there is
	// nothing beside them to tell apart
	plainLabels(s) { return [...new Set(splitLabels(s).map(l => this.form(this.entry('label', l), l)))].join(', '); },

	// a list of labels ("A, B") as shown in lists, where two of one name can meet
	showLabels(s, ids) {
		const ls = splitLabels(s), lids = this.ids(ids);
		return ls.map((l, i) => this.show('label', l, ls.length === lids.length ? lids[i] : ls.length === 1 ? lids[0] : '')).join(', ');
	},
};

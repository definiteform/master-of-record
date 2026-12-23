'use strict';
// Price watch: records on your wantlist with the most you would pay. The skin asks Discogs
// for the cheapest copy of each a few times a day and shows the ones that are under it on
// Home. Needs the access token; at most 30 records, asked 1.1 seconds apart.

const PriceWatch = {
	MAX: 30, EVERY: 6 * 3600 * 1000,
	busy: false, listeners: [],

	list() { const l = Settings.get('discogs.watch'); return Array.isArray(l) ? l.filter(w => w && /^\d+$/.test(w.id) && w.max > 0).slice(0, this.MAX) : []; },
	get(rid) { rid = String(rid || ''); return this.list().find(w => w.id === rid) || null; },
	can() { return !!(Settings.get('discogs.prices') && DiscogsCollection.token()); },
	// e: the wantlist entry. False when 30 are watched already
	set(rid, max, e) {
		rid = String(rid);
		const l = this.list(), old = l.find(w => w.id === rid);
		if (!(max > 0)) { if (old) this.save(l.filter(w => w !== old)); return true; }
		if (!old && l.length >= this.MAX) return false;
		const s = (v, n) => String(v || '').slice(0, n), p = DiscogsMarket.last(rid);
		const w = Object.assign(old || { id: rid }, { max, cur: (p && p.currency) || DiscogsMarket.currency() });
		if (e) Object.assign(w, { title: s(e.title, 160), artist: s(Names.strip(e.artist || ''), 120), catno: s(e.catno, 40), thumb: s(e.thumb, 400) });
		if (!old) { l.push(w); if (l.length === 1) this.block(); }
		this.save(l);
		this.refresh();
		return true;
	},
	save(l) { Settings.set('discogs.watch', l.length ? l : null); this.changed(); },
	changed() { for (const fn of this.listeners) try { fn(); } catch (e) { log('price watch listener:', e.message); } },
	// a Home you arranged yourself gets the block when you watch your first record
	block() {
		const h = Settings.get('home.layout');
		if (!Array.isArray(h) || h.some(b => b.id === 'watch')) return;
		let at = 0, w = 0; // after the first full row
		while (at < h.length && w < 0.99) w += h[at++].width || 1;
		Settings.set('home.layout', [...h.slice(0, at), { id: 'watch', width: 1, detail: 1 }, ...h.slice(at)]);
	},

	// 'under', 'over', 'none' (no copies), 'other' (Discogs answers in another currency now) or '' (not asked yet)
	state(w) {
		const p = DiscogsMarket.last(w.id);
		if (!p) return '';
		if (!p.n || !p.price) return 'none';
		if (w.cur && p.currency && w.cur !== p.currency) return 'other';
		return p.price <= w.max ? 'under' : 'over';
	},
	// under your price first, the best bargain at the top; then the nearest to it
	sorted() {
		const rank = { under: 0, over: 1, other: 2, none: 3, '': 4 };
		return this.list().map(w => ({ w, s: this.state(w), p: DiscogsMarket.last(w.id) }))
			.sort((a, b) => rank[a.s] - rank[b.s] || (a.p && b.p ? a.p.price / a.w.max - b.p.price / b.w.max : 0) || String(a.w.title).localeCompare(String(b.w.title)));
	},
	at() { return this.list().reduce((m, w) => { const p = DiscogsMarket.last(w.id); return p ? Math.max(m, p.at) : m; }, 0); },
	// bargains you have not seen on Home yet: a dot on the Home button
	key(o) { return o.w.id + ':' + o.p.price; },
	fresh() { const seen = Settings.get('discogs.watchSeen') || []; return this.sorted().filter(o => o.s === 'under' && !seen.includes(this.key(o))).length; },
	markSeen() { if (this.fresh()) { Settings.set('discogs.watchSeen', this.sorted().filter(o => o.s === 'under').map(o => this.key(o))); this.changed(); } },

	start() {
		window.SetTimeout(() => this.refresh(), 60000);
		window.SetInterval(() => this.refresh(), 30 * 60000);
	},
	async refresh() {
		if (this.busy || !this.can() || Date.now() < DiscogsMarket.notBefore) return;
		this.busy = true;
		let n = 0;
		try {
			for (let w; (w = this.list().find(k => { const p = DiscogsMarket.last(k.id); return !p || Date.now() - p.at > this.EVERY; }));) {
				await DiscogsMarket.query(w.id);
				const p = DiscogsMarket.last(w.id), l = this.list(), k = l.find(q => q.id === w.id);
				if (k && !k.cur && p && p.currency) { k.cur = p.currency; Settings.set('discogs.watch', l); }
				n++; this.changed();
			}
		} catch (e) { DiscogsMarket.failed(e); }
		this.busy = false;
		if (n) { log(`Price watch: ${n} asked`); this.changed(); }
	},
	see(rid) { Actions.openDiscogs('sell/release', rid); },
};

'use strict';
// Price watch: your wantlist, with a box for the most you would pay beside each record.
// Watched ones first. An empty box stops watching.

PANELS.watch = class WatchPanel extends Panel {
	// rid: the record to type a price for at once
	show(rid) {
		this.text = { find: '' }; this.full = false; this.focus = 'find';
		const C = DiscogsCollection.data, by = new Map();
		for (const e of (C && C.wants) || []) by.set(String(e.id), e);
		const watched = PriceWatch.sorted().map(o => by.get(o.w.id) || Object.assign({ gone: true }, o.w));
		for (const w of PriceWatch.list()) this.text['p' + w.id] = this.plain(w.max);
		const ids = new Set(watched.map(e => String(e.id)));
		this.all = [...watched, ...[...by.values()].filter(e => !ids.has(String(e.id)))].map(e => ({ e, hay: [e.title, e.artist, e.label, e.catno, e.year, e.format].join(' ').toLowerCase() }));
		if (rid) { rid = String(rid); const i = this.all.findIndex(o => String(o.e.id) === rid); if (i > 0) this.all.unshift(this.all.splice(i, 1)[0]); if (i >= 0) this.focus = 'p' + rid; }
		this.rows = this.all;
		super.show();
	}
	plain(v) { return v % 1 ? v.toFixed(2) : String(v); }
	clean(id, s) {
		if (id === 'find') return s.slice(0, 60);
		const m = /^\d{0,6}(?:\.\d{0,2})?/.exec(s.replace(/[^\d.,]/g, '').replace(',', '.'));
		return m ? m[0] : '';
	}
	changed(id) {
		if (id !== 'find') { this.full = false; return; }
		const words = this.text.find.toLowerCase().split(/\s+/).filter(Boolean);
		this.rows = words.length ? this.all.filter(o => words.every(w => o.hay.includes(w))) : this.all;
		this.scroll = 0;
	}
	// a price is kept when you leave its box
	commit(id = this.focus) {
		if (!id || id === 'find') return;
		const rid = id.slice(1), max = parseFloat(this.text[id]) || 0, old = PriceWatch.get(rid), o = this.all.find(k => String(k.e.id) === rid);
		if (!o || (old ? old.max : 0) === max) return;
		if (!PriceWatch.set(rid, max, o.e.gone ? null : o.e)) { this.text[id] = ''; this.full = true; }
	}
	enter(id) { this.commit(id); this.focus = ''; this.app.repaint(); }

	paint(gr) {
		const c = Theme.c, f = Theme.f, n = PriceWatch.list().length;
		const I = this.frame(gr, gu(104), gu(90), 'Price watch', this.full ? `${PriceWatch.MAX} records is the most the skin can watch. Empty one first.` : `${n} of ${PriceWatch.MAX} watched  \u00B7  the cheapest copy in any condition, before postage`);
		const say = !DiscogsCollection.data ? 'Shows your wantlist once it is saved: Settings, Discogs and scrobbling, Update now.' : !DiscogsCollection.token() ? 'Prices need a Discogs access token: Settings, Discogs and scrobbling.'
			: !Settings.get('discogs.prices') ? 'Prices are switched off: Settings, Discogs and scrobbling.' : !this.all.length ? 'Nothing on your wantlist.' : '';
		if (say) { this.listR = null; gr.GdiDrawText(say, f.body, c.dim, I.x, I.y + gu(4), I.w, gu(8), 0x10 | DT.center | DT.noprefix); return; }
		this.field(gr, 'find', I.x, I.y, I.w, gu(4.5), { hint: 'Search your wantlist' });
		const top = I.y + gu(6), R = this.listR = { x: I.x, y: top, w: I.w, h: I.end - gu(2) - top }, rh = gu(7), sign = DiscogsMarket.sign();
		this.contentH = this.rows.length * rh; this.scroll = this.clamp(this.scroll);
		if (!this.rows.length) txt(gr, 'Nothing on your wantlist matches.', f.body, c.dim, R.x, R.y + gu(3), R.w, gu(3), DT.center | DT_LINE);
		gr.PushClip(R.x, R.y, R.w, R.h);
		for (let i = Math.floor(this.scroll / rh); i < this.rows.length && i * rh - this.scroll < R.h; i++) {
			const e = this.rows[i].e, id = 'p' + e.id, y = Math.round(R.y + i * rh - this.scroll), w = PriceWatch.get(e.id), p = DiscogsMarket.last(e.id), h = rh - gu(1), rw = R.w - gu(1.5);
			const under = w && PriceWatch.state(w) === 'under';
			roundRect(gr, R.x, y, rw, h, px(8), under ? c.accentSoft : c.raised);
			this.cover(gr, e, R.x + gu(0.75), y + gu(0.75), h - gu(1.5));
			const fw = gu(12), tx = R.x + h + gu(1), px0 = R.x + rw - fw - gu(1), mid = Math.min(gu(16), Math.floor(rw * 0.2)), tw = px0 - mid - gu(1) - tx;
			txt(gr, e.title || '?', f.bodyBold, c.text, tx, y + gu(0.6), tw, gu(2.6));
			txt(gr, [Names.strip(e.artist || ''), e.catno, ToRip.shortFormat(e.format || ''), e.year || ''].filter(Boolean).join('  \u00B7  '), f.small, c.dim, tx, y + gu(3.1), tw, gu(2.3));
			txt(gr, p ? (p.n && p.price ? DiscogsMarket.money(p.price, p.currency) : 'None for sale') : w ? 'Asking\u2026' : '', p && p.price ? f.bodyBold : f.small, under ? c.accent : p && p.price ? c.text : c.faint, px0 - mid - gu(1), y, mid, h, DT.right | DT_LINE);
			this.field(gr, id, px0, y + Math.floor((h - gu(3.75)) / 2), fw, gu(3.75), { prefix: (w && DiscogsMarket.sign(w.cur)) || sign, hint: 'top price', hintFont: f.small, list: true, tip: 'The most you would pay. Leave it empty to stop watching' });
		}
		gr.PopClip();
		this.sb.paint(gr, R, this.scroll, this.contentH);
	}
};

'use strict';
// Which pressing do I have? Type what is etched in your record, or printed on your CD or
// tape; the pressings on Discogs are put in order of how well they fit (core/pressings.js).

// the boxes to fill in: [what it says, how it is said when it matches]
const PRESS_BOXES = {
	record: null, // by side
	disc: [['Printed around the hole, on the shiny side', 'The ring'], ['IFPI codes or barcode', 'The codes']],
	tape: [['Printed on the tape itself', 'The print'], ['Barcode', 'The barcode']],
};

PANELS.pressing = class PressingPanel extends Panel {
	show(o) {
		const same = this.o && this.o.rid === o.rid;
		this.o = o; this.run = {}; // a new run ends the old one
		if (!same) { this.format = Pressings.major(o.format); this.text = { a: '', b: '' }; this.sides = ['A', 'B']; this.all = null; this.country = ''; this.rest = false; }
		this.kind = Pressings.kind(this.format);
		this.said = ''; this.told = ''; this.focus = 'a'; this.order = null;
		super.show();
		this.load(this.run);
	}
	hide() { this.run = null; super.hide(); }
	changed() { this.order = null; this.scroll = 0; }

	async load(run) {
		const o = this.o, go = () => this.run === run;
		if (!o.rid || !this.kind || !DiscogsCollection.token()) return;
		try {
			if (!this.all) {
				let r = /^\d+$/.test(o.mid) && o.mid !== '0' ? await Pressings.versions(o.mid, this.format, go) : { list: [], total: 0 };
				if (!go() || !r) return;
				const list = r.list.slice();
				if (this.format === Pressings.major(o.format) && !list.some(v => v.id === o.rid)) list.unshift({ id: o.rid, label: '', catno: '', country: o.country || '', year: '', format: o.format || '', title: o.title, thumb: '' });
				this.all = list; this.total = Math.max(r.total, list.length);
				// hundreds of versions: the ones from the country in your tags first
				if (list.length > 40 && o.country && list.filter(v => v.country === o.country).length > 1) this.country = o.country;
				this.order = null; this.app.repaint();
			}
			for (let v; go() && (v = this.next());) { await Pressings.read(v.id); if (go()) { this.order = null; this.app.repaint(); } }
		} catch (e) {
			log('Which pressing failed:', (e && e.message) || String(e));
			if (go()) { this.said = 'Discogs did not answer. Close this and open it again to carry on.'; this.app.repaint(); }
		}
	}
	shown() { return (this.all || []).filter(v => !this.country || v.country === this.country); }
	// the next one to read: yours, the one in your tags, then the rest
	next() {
		const l = this.shown().filter(v => Pressings.peek(v.id) === undefined);
		return l.find(v => v.id === this.o.rid) || l.find(v => DiscogsCollection.owned(v.id)) || l[0] || null;
	}
	typed() { return !!(Pressings.fold(this.text.a || '').t || Pressings.fold(this.text.b || '').t); }
	rank() {
		if (this.order) return this.order;
		const typed = { a: this.text.a || '', b: this.text.b || '' }, on = this.typed(), all = this.shown();
		const rec = this.kind === 'record', sides = rec ? this.sides : ['M', 'C'];
		let read = 0, listed = 0; this.pairs = 1;
		const rows = all.map((v, i) => {
			const kept = Pressings.peek(v.id), lines = kept && Pressings.forKind(kept, this.kind), own = !!DiscogsCollection.owned(v.id), tags = v.id === this.o.rid;
			if (lines) { read++; if (lines.length) listed++; if (rec) for (const l of lines) if (/^[A-Z]$/.test(l[1])) this.pairs = Math.max(this.pairs, Math.floor((l[1].charCodeAt(0) - 65) / 2) + 1); }
			const m = lines && lines.length ? Pressings.match(lines, typed, sides) : null;
			return { v, i, lines, own, tags, m, score: m ? m.score : 0 };
		});
		const extra = r => (r.own ? 2 : 0) + (r.tags ? 1 : 0);
		rows.sort((a, b) => (on ? b.score - a.score : 0) || extra(b) - extra(a) || (b.m ? 1 : 0) - (a.m ? 1 : 0) || a.i - b.i);
		const fits = on ? rows.filter(r => r.score >= 0.35) : rows;
		return (this.order = { on, fits, rest: on ? rows.filter(r => r.score < 0.35) : [], read, listed, n: all.length });
	}
	say(r) {
		if (!r.lines) return 'Not read yet';
		if (!r.lines.length) return this.kind === 'record' ? 'No runouts listed' : 'Nothing listed';
		if (!r.m || !this.typed()) return '';
		const full = r.m.per.filter(p => p.score >= 0.999), n = r.m.per.length;
		if (n === 2 && full.length === 2) return this.kind === 'record' ? 'Both sides match' : 'Both match';
		if (full.length) return this.kind !== 'record' ? PRESS_BOXES[this.kind][r.m.per[0] === full[0] && r.m.sides[0] === 'M' ? 0 : 1][1] + (r.m.sides[r.m.per.indexOf(full[0])] === 'C' && this.kind === 'disc' ? ' match' : ' matches') : `Side ${r.m.sides[r.m.per.indexOf(full[0])]} matches`;
		return r.score >= 0.7 ? 'Close' : r.score >= 0.35 ? 'Partly' : 'No match';
	}

	countryMenu(x, y) {
		const by = new Map(), m = new SkinMenu();
		for (const v of this.all || []) by.set(v.country, (by.get(v.country) || 0) + 1);
		const l = [...by].filter(([k]) => k).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 40);
		m.AppendMenuItem(this.country ? 0 : 0x8, 1, `Every country\t${this.all.length}`);
		m.AppendMenuSeparator();
		l.forEach(([k, n], i) => m.AppendMenuItem(k === this.country ? 0x8 : 0, i + 2, `${k}\t${n}`));
		m.Track(x, y, id => { if (!id) return; this.country = id === 1 ? '' : l[id - 2][0]; this.changed(); const run = this.run = {}; this.app.repaint(); this.load(run); });
	}
	// your rip can be tagged as another format than the copy in your hand
	formatMenu(x, y) {
		const m = new SkinMenu(), l = ['Vinyl', 'CD', 'CDr', 'SACD', 'Cassette', 'DVD', 'Blu-ray'];
		if (this.format && !l.includes(this.format)) l.unshift(this.format);
		l.forEach((k, i) => m.AppendMenuItem(k === this.format ? 0x8 : 0, i + 1, k));
		m.Track(x, y, id => {
			if (!(id > 0) || l[id - 1] === this.format) return;
			this.format = l[id - 1]; this.kind = Pressings.kind(this.format); this.text = { a: '', b: '' }; this.all = null; this.country = ''; this.rest = false; this.said = ''; this.focus = 'a';
			this.changed(); const run = this.run = {}; this.app.repaint(); this.load(run);
		});
	}
	sideMenu(x, y) {
		const m = new SkinMenu(), at = k => String.fromCharCode(65 + k);
		for (let k = 0; k < this.pairs; k++) m.AppendMenuItem(this.sides[0] === at(k * 2) ? 0x8 : 0, k + 1, `Sides ${at(k * 2)} and ${at(k * 2 + 1)}`);
		m.Track(x, y, id => { if (id > 0) { this.sides = [at(id * 2 - 2), at(id * 2 - 1)]; this.changed(); this.app.repaint(); } });
	}
	// The files keep their tags until you save in the tagger. It asks which release: the number is ready to paste.
	retag(r) {
		try { utils.SetClipboardText(r.v.id); } catch (e) { log('copy failed:', e.message); }
		this.told = `Release number ${r.v.id} is copied: paste it in the tagger's Release box (Back takes you there).`;
		this.app.repaint();
		const items = this.o.items;
		window.SetTimeout(() => Discogger.tag(items), 50);
	}

	paint(gr) {
		const c = Theme.c, f = Theme.f, o = this.o, rec = this.kind === 'record', K = this.rank(), mono = this.mono && this.mono.h === px(14) ? this.mono.f : (this.mono = { h: px(14), f: gdi.Font('Consolas', px(14), 0) }).f;
		const major = this.format, n = this.total, what = { record: major === 'Vinyl' ? 'vinyl' : major, disc: major, tape: major }[this.kind];
		const I = this.frame(gr, gu(125), gu(101), 'Which pressing do I have?', [o.title + (o.artist ? ' by ' + o.artist : ''), this.all ? `${n.toLocaleString()} ${what} ${this.kind === 'record' ? 'pressing' : 'version'}${n === 1 ? '' : 's'} on Discogs` : ''].filter(Boolean).join('  \u00B7  '));
		const stop = !o.rid ? 'This release has no Discogs number yet. Tag it with Discogs first.' : !this.kind ? 'There is nothing to read on a file: this is for records, discs and tapes.' : !DiscogsCollection.token() ? 'This needs a Discogs access token: Settings, Discogs and scrobbling.' : '';
		if (stop) { this.listR = null; gr.GdiDrawText(stop, f.body, c.dim, I.x, I.y + gu(4), I.w, gu(8), 0x10 | DT.center | DT.noprefix); return; }
		// what you can read
		const gap = gu(3), fw = Math.floor((I.w - gap) / 2), fh = gu(5);
		[['a', this.sides[0]], ['b', this.sides[1]]].forEach(([id, side], k) => {
			const x = I.x + k * (fw + gap);
			txt(gr, rec ? `Etched on side ${side}` : PRESS_BOXES[this.kind][k][0], f.small, c.dim, x, I.y, fw, gu(2.3));
			this.field(gr, id, x, I.y + gu(2.7), fw, fh, { font: mono });
		});
		if (rec && this.pairs > 1) { const s = 'Another side  \u25BE', w = textW(gr, s, f.small) + px(4), r = { x: I.x + I.w - w, y: I.y, w, h: gu(2.3) }; txt(gr, s, f.small, c.accent, r.x, r.y, r.w, r.h, DT.right | DT_LINE); this.hit('sides', r, { run: (x, y) => this.sideMenu(x, y), tip: 'This release has more than one record' }); }
		let y = I.y + gu(8.2);
		txt(gr, this.told || 'Type what you can read. Spaces and dashes don\u2019t matter; use ? for a letter you can\u2019t make out.', f.small, this.told ? c.accent : c.faint, I.x, y, I.w, gu(2.4));
		y += gu(4);
		// the heading: how many are read, and from which country
		const left = K.n - K.read, min = Math.ceil(left * 1.3 / 60);
		const note = this.said || (!this.all ? 'Asking Discogs\u2026' : left ? `Read ${K.read} of ${K.n}` + (left > 20 ? `, about ${min} minute${min === 1 ? '' : 's'} to go` : '') : `${K.listed} of ${K.n} have ${rec ? 'runouts' : 'something'} listed`);
		let rx = I.x + I.w;
		if (/^\d+$/.test(o.mid) && o.mid !== '0') rx -= this.button(gr, 'format', this.format + '  \u25BE', rx, y - gu(0.4), { right: true, run: (x, yy) => this.formatMenu(x, yy), tip: 'The copy in your hand: vinyl, CD, cassette\u2026' }) + gu(1);
		if (this.all && new Set(this.all.map(v => v.country)).size > 1) rx -= this.button(gr, 'country', (this.country || 'Every country') + '  \u25BE', rx, y - gu(0.4), { right: true, run: (x, yy) => this.countryMenu(x, yy), tip: 'Which country\u2019s pressings to look through' }) + gu(1.5);
		const hw = textW(gr, 'Best matches', f.bodyBold) + gu(2);
		txt(gr, K.on ? 'Best matches' : 'Pressings', f.bodyBold, c.text, I.x, y, hw, gu(2.8));
		txt(gr, note, f.small, c.faint, I.x + hw, y, rx - I.x - hw, gu(2.8), DT.right | DT_LINE);
		y += gu(4);

		const R = this.listR = { x: I.x, y, w: I.w, h: I.end - gu(2) - y }, rows = K.fits.concat(this.rest ? K.rest : []), rh = gu(12.5), foot = K.rest.length ? gu(4) : 0, footAt = K.fits.length * rh;
		this.contentH = rows.length * rh + foot; this.scroll = this.clamp(this.scroll);
		gr.PushClip(R.x, R.y, R.w, R.h);
		if (this.all && !this.all.length) txt(gr, `Discogs lists no ${this.format} of this one.`, f.body, c.dim, R.x, R.y + gu(5), R.w, gu(3), DT.center | DT_LINE);
		else if (this.all && K.on && !K.fits.length) txt(gr, left ? 'Nothing fits yet, still reading\u2026' : 'None of them fits what you typed.', f.body, c.dim, R.x, R.y + gu(5), R.w, gu(3), DT.center | DT_LINE);
		const yOf = i => Math.round(R.y + i * rh + (i >= K.fits.length ? foot : 0) - this.scroll);
		for (let i = 0; i < rows.length; i++) {
			const ry = yOf(i);
			if (ry + rh < R.y) continue;
			if (ry > R.y + R.h) break;
			this.row(gr, rows[i], i, R.x, ry, R.w - gu(1.5), rh - gu(1.25), K, mono, i >= K.fits.length);
		}
		if (foot) {
			const fy = Math.round(R.y + footAt - this.scroll), s = `${K.rest.length.toLocaleString()} ${K.fits.length ? 'more ' : ''}that ${K.rest.length === 1 ? 'doesn\u2019t' : 'don\u2019t'} match  ${this.rest ? '\u25B4' : '\u25BE'}`, w = textW(gr, s, f.small) + gu(1);
			if (fy > R.y - foot && fy < R.y + R.h) { txt(gr, s, f.small, this.hot === 'rest' ? c.text : c.accent, R.x, fy, w, gu(3), DT_LINE); this.hit('rest', { x: R.x, y: fy, w, h: gu(3) }, { list: true, run: () => { this.rest = !this.rest; this.app.repaint(); } }); }
		}
		gr.PopClip();
		this.sb.paint(gr, R, this.scroll, this.contentH);
	}

	row(gr, r, i, x, y, w, h, K, mono, dim) {
		const c = Theme.c, f = Theme.f, v = r.v, best = K.on && i === 0 && r.score >= 0.7, fill = best ? c.accentSoft : c.raised;
		roundRect(gr, x, y, w, h, px(9), fill);
		if (best) gr.DrawRoundRect(x, y, w - 1, h - 1, px(9), px(9), Math.max(1, px(1)), c.accent);
		const s = h - gu(2), tx = x + gu(1) + s + gu(1.5), narrow = w < gu(80), mw = narrow ? 0 : Math.floor(w * 0.36), sayW = gu(20), tw = (narrow ? w - sayW - gu(1) : Math.floor(w * 0.36)) - (tx - x);
		this.cover(gr, v, x + gu(1), y + gu(1), s);
		const ink = dim ? c.dim : c.text;
		txt(gr, [v.country, v.year, v.catno].filter(Boolean).join('  \u00B7  ') || 'Release ' + v.id, f.bodyBold, ink, tx, y + gu(0.9), tw, gu(2.8));
		txt(gr, [v.label, v.format].filter(Boolean).join('  \u00B7  '), f.small, c.dim, tx, y + gu(3.7), tw, gu(2.4));
		let bx = tx;
		for (const t of [r.own ? 'You own this one' : '', r.tags ? 'Your tags say this one' : ''].filter(Boolean)) {
			const bw = textW(gr, t, f.small) + gu(2); if (bx + bw > x + w - gu(20)) break;
			roundRect(gr, bx, y + h - gu(3.7), bw, gu(2.7), px(6), best ? mix(c.accentSoft, c.text, 0.1) : c.accentSoft); txt(gr, t, f.small, c.text, bx, y + h - gu(3.7), bw, gu(2.7), DT.center | DT_LINE); bx += bw + gu(0.75);
		}
		if (mw) this.lines(gr, r, x + Math.floor(w * 0.375), y + gu(0.9), mw, h - gu(1.5), mono, ink);
		const say = this.say(r), good = /match(es)?$/i.test(say) && say !== 'No match';
		txt(gr, say, good ? f.bodyBold : f.small, good ? c.accent : c.dim, x + w - sayW - gu(1.25), y + gu(0.9), sayW, gu(2.8), DT.right | DT_LINE);
		let ex = x + w - gu(1.25);
		const by = y + h - gu(4.4);
		if (best && !r.tags && Discogger.installed()) ex -= this.button(gr, 'retag' + v.id, 'Retag my rip', ex, by, { right: true, primary: true, list: true, run: () => this.retag(r), tip: 'Opens the tagger for your files; nothing is written until you save there' }) + gu(1);
		this.button(gr, 'open' + v.id, 'Open \u2197', ex, by, { right: true, list: true, fill: c.hover, run: () => Actions.openDiscogs('release', v.id), tip: 'This pressing on discogs.com' });
	}
	// the runouts, what matches marked; the sides you typed first
	lines(gr, r, x, y, w, h, mono, ink) {
		const c = Theme.c, f = Theme.f;
		if (!r.lines || !r.lines.length) return;
		const list = [], per = r.m.per;
		per.forEach((p, k) => { if (p.line) list.push([p.line, p.spans, r.m.sides[k]]); });
		for (const l of r.m.set) if (list.length < 3 && !list.some(k => k[0] === l || (k[0][1] === l[1] && k[0][3] === l[3] && k[0][2] === l[2]))) list.push([l, [], l[1]]);
		const rec = this.kind === 'record', NAME = { s: 'IFPI', b: 'Barcode' }, rh = gu(3), sw = rec ? gu(2.5) : textW(gr, 'Barcode', f.small) + gu(1.25), cw = Math.max(1, textW(gr, '0'.repeat(50), mono) / 50), room = Math.max(4, Math.floor((w - sw) / cw));
		list.slice(0, Math.floor(h / rh)).forEach(([l, spans, side], i) => {
			const ly = y + i * rh, first = spans.length ? Math.min(...spans.map(s => s[0])) : 0, last = spans.length ? Math.max(...spans.map(s => s[1])) : 0;
			// a long one starts at the part that matches
			const from = l[3].length > room && last > room ? Math.max(0, Math.min(first, l[3].length - room)) : 0, s = l[3].slice(from, from + room);
			const tag = rec ? (/^[A-Z]{1,2}$/.test(l[1] || side) ? l[1] || side : '') : NAME[l[4]] || (l[2] ? 'Disc ' + l[2] : this.kind === 'disc' ? 'Ring' : 'Print');
			if (tag) txt(gr, tag, f.small, c.faint, x, ly, sw, rh, DT_LINE);
			txt(gr, s, mono, spans.length ? c.dim : ink === c.dim ? c.faint : c.dim, x + sw, ly, Math.ceil(cw * (s.length + 2)), rh, DT_LINE);
			for (const [a, b] of spans) {
				const p = Math.max(0, a - from), q = Math.min(s.length, b - from);
				if (q <= p) continue;
				const X = x + sw + Math.round(p * cw), W = Math.round((q - p) * cw);
				txt(gr, s.slice(p, q), mono, c.text, X, ly, W + px(4), rh, DT.left | DT.vcenter | DT.single | DT.noprefix);
				gr.FillSolidRect(X, ly + Math.floor(rh / 2) + px(9), W, Math.max(1, px(2)), c.accent);
			}
		});
	}
};

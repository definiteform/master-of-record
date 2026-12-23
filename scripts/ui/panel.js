'use strict';
// A panel over the screens: a box with a title, text fields, buttons and a list that
// scrolls. Price watch and Which pressing are made from it. Esc or a click outside closes it.

if (typeof ToRip === 'undefined') inc('core/torip.js'); // its short format names
const PANELS = {};
class Panel {
	constructor(app) {
		this.app = app; this.open = false; this.hits = []; this.hot = ''; this.scroll = 0; this.contentH = 0;
		this.box = null; this.listR = null; this.sb = new SkinScroll(); this.text = {}; this.focus = '';
		this.thumbs = new ImageCache(12); this.asked = new Set(); this.queue = []; this.busy = 0; this.seen = new Set();
	}
	show() { this.open = true; this.scroll = 0; this.hot = ''; this.app.repaint(); }
	hide() { this.commit(); this.open = false; this.queue.length = 0; this.asked.clear(); this.app.tooltip(''); this.app.repaint(); }
	commit() {}
	changed() {}

	hit(id, r, o) { this.hits.push(Object.assign({ id, r }, o)); }
	frame(gr, w, h, title, sub) {
		const c = Theme.c, f = Theme.f, W = this.app.w, H = this.app.h, pw = Math.min(W - gu(4), w), ph = Math.min(H - gu(4), h);
		this.hits = []; this.seen.clear();
		gr.FillSolidRect(0, 0, W, H, rgb(0, 0, 0, 120));
		const P = this.box = { x: Math.floor((W - pw) / 2), y: Math.floor((H - ph) / 2), w: pw, h: ph };
		roundRect(gr, P.x - 1, P.y - 1, P.w + 2, P.h + 2, px(14), c.line);
		roundRect(gr, P.x, P.y, P.w, P.h, px(13), c.bg);
		gr.SetTextRenderingHint(5);
		const I = { x: P.x + gu(3), y: P.y + gu(2), w: P.w - gu(6), end: P.y + P.h };
		txt(gr, title, f.title, c.text, I.x, I.y, I.w - gu(5), gu(4));
		txt(gr, sub, f.small, c.dim, I.x, I.y + gu(4), I.w - gu(5), gu(2.5));
		const xr = { x: P.x + P.w - gu(6), y: P.y + gu(2), w: gu(4), h: gu(4) };
		if (this.hot === 'close') roundRect(gr, xr.x, xr.y, xr.w, xr.h, px(8), c.hover);
		txt(gr, '\uE711', f.icon, c.text, xr.x, xr.y, xr.w, xr.h, DT.center | DT_LINE);
		this.hit('close', xr, { run: () => this.hide(), tip: 'Close (Esc)' });
		I.y += gu(8);
		return I;
	}
	button(gr, id, label, x, y, o = {}) {
		const c = Theme.c, f = Theme.f, w = textW(gr, label, f.small) + gu(3), h = gu(3.5), bx = o.right ? x - w : x, hot = this.hot === id;
		roundRect(gr, bx, y, w, h, px(9), o.primary ? (hot ? mix(c.accent, c.text, 0.15) : c.accent) : hot ? c.hover : o.fill || c.raised);
		txt(gr, label, f.small, o.primary ? c.onAccent : c.text, bx, y, w, h, DT.center | DT_LINE);
		this.hit(id, { x: bx, y, w, h }, { run: o.run, tip: o.tip, list: o.list });
		return w;
	}
	// a box to type in; the caret stays at the end
	field(gr, id, x, y, w, h, o = {}) {
		const c = Theme.c, f = Theme.f, on = this.focus === id, s = this.text[id] || '', font = o.font || f.body, pre = o.prefix || '';
		roundRect(gr, x, y, w, h, px(8), on ? c.accent : this.hot === id ? c.dim : c.line);
		roundRect(gr, x + 1, y + 1, w - 2, h - 2, px(7), c.dark ? mix(c.bg, rgb(0, 0, 0), 0.35) : c.bg);
		const pad = gu(1.25), pw = pre ? textW(gr, pre, font) + px(3) : 0, room = w - pad * 2 - pw - px(4);
		if (pre) txt(gr, pre, font, s || on ? c.text : c.faint, x + pad, y, pw, h, DT_LINE);
		let v = s;
		while (v && textW(gr, v, font) > room) v = v.slice(1); // the end, where you type
		if (s) txt(gr, v, font, c.text, x + pad + pw, y, room + px(4), h, DT.left | DT.vcenter | DT.single | DT.noprefix);
		else if (o.hint) txt(gr, o.hint, on ? font : o.hintFont || font, c.faint, x + pad + pw + (on ? px(5) : 0), y, room, h, DT_LINE);
		if (on) gr.FillSolidRect(x + pad + pw + (v ? textW(gr, v, font) + px(1) : 0), y + Math.floor(h * 0.22), Math.max(1, px(2)), Math.floor(h * 0.56), c.accent);
		this.hit(id, { x, y, w, h }, { field: true, tip: o.tip, list: o.list });
	}
	type(id) { if (id === this.focus) return; this.commit(this.focus); this.focus = id; this.app.repaint(); }

	// Discogs' small picture of a record on show, two at a time
	cover(gr, e, x, y, s) {
		const k = String(e.id), v = this.thumbs.get(k);
		this.seen.add(k);
		if (v) { gr.DrawImage(v, x, y, s, s, 0, 0, v.Width, v.Height); return; }
		roundRect(gr, x, y, s, s, px(4), Theme.c.hover);
		txt(gr, ICON.vinyl || '\uE958', Theme.f.icon, Theme.c.faint, x, y, s, s, DT.center | DT_LINE);
		if (v === undefined && e.thumb && !this.asked.has(k)) { this.asked.add(k); this.queue.push([k, e, s]); window.SetTimeout(() => this.pump(), 30); }
	}
	pump() {
		while (this.busy < 2 && this.queue.length) {
			const [k, e, s] = this.queue.pop();
			if (!this.seen.has(k)) { this.asked.delete(k); continue; }
			this.busy++;
			DiscogsCollection.thumb(e).then(img => { this.thumbs.set(k, img ? makeThumb(img, s) : null); }, () => { this.thumbs.set(k, null); })
				.finally(() => { this.busy--; this.asked.delete(k); if (this.open) this.app.repaint(); this.pump(); });
		}
	}

	clamp(v) { return Math.max(0, Math.min(Math.max(0, this.contentH - (this.listR ? this.listR.h : 0)), v)); }
	// things in the list count only where the list shows
	hitAt(x, y) { for (let i = this.hits.length - 1; i >= 0; i--) { const k = this.hits[i]; if (inRect(x, y, k.r) && (!k.list || inRect(x, y, this.listR))) return k; } return null; }
	down(x, y) {
		if (!this.sb.down(x, y, this.scroll)) return false;
		if (this.sb.dragging.page) this.scroll = this.clamp(this.sb.pageValue(this.scroll));
		this.app.repaint(); return true;
	}
	move(x, y) {
		if (this.sb.dragging) { const v = this.sb.drag(y); if (v !== null && v !== this.scroll) { this.scroll = v; this.app.repaint(); } return; }
		if (this.sb.hover(x, y)) this.app.repaint();
		const k = this.hitAt(x, y), id = k ? k.id : '';
		this.app.tooltip(k && k.tip ? k.tip : '');
		if (id !== this.hot) { this.hot = id; this.app.repaint(); }
	}
	leave() { if (this.hot) { this.hot = ''; this.app.repaint(); } }
	up(x, y) {
		if (this.sb.up()) { this.app.repaint(); return; }
		if (this.box && !inRect(x, y, this.box)) { this.hide(); return; }
		const k = this.hitAt(x, y);
		if (k && k.field) { this.type(k.id); return; }
		if (k && k.run) k.run(k.r.x, k.r.y + k.r.h);
	}
	rup() { return true; }
	wheel(step) { Glide.by(this, 'scroll', -step * gu(10), v => this.clamp(v), () => this.app.repaint()); }

	put(id, s) { const v = this.clean(id, s); if (v === (this.text[id] || '')) return; this.text[id] = v; this.changed(id); this.app.repaint(); }
	clean(id, s) { return s.slice(0, 80); }
	key(vkey) {
		const ctrl = utils.IsKeyPressed(0x11), id = this.focus, s = this.text[id] || '';
		if (vkey === 0x1B) { this.hide(); return true; }
		if (vkey === 0x21 || vkey === 0x22) { this.wheel(vkey === 0x21 ? 4 : -4); return true; }
		if (vkey === 0x09) { const l = this.hits.filter(k => k.field), i = l.findIndex(k => k.id === id); if (l.length) this.type(l[(i + (utils.IsKeyPressed(0x10) ? l.length - 1 : 1)) % l.length].id); return true; }
		if (vkey === 0x0D) { this.enter(id); return true; }
		if (id && vkey === 0x08) this.put(id, ctrl ? '' : s.slice(0, -1));
		else if (id && ctrl && vkey === 0x56) this.put(id, s + String(utils.GetClipboardText() || '').replace(/\s+/g, ' '));
		return true;
	}
	enter() {}
	char(code) { if (code >= 32 && code !== 127 && this.focus && !utils.IsKeyPressed(0x11)) this.put(this.focus, (this.text[this.focus] || '') + String.fromCharCode(code)); }
}

'use strict';
// Menus drawn by the skin, in the skin's colours and type, instead of Windows
// menus. The calls match foobar2000's own menu object, so a menu is built the
// same way:
//   const m = new SkinMenu();
//   m.AppendMenuItem(flags, id, 'Text\tHint');  // flags: 1 greyed, 8 ticked
//   m.AppendMenuSeparator();
//   sub.AppendTo(m, 0, 'Submenu');
//   m.AppendNative('foobar2000 commands', (x, y) => { ... });  // opens a Windows menu
//   m.Track(x, y, id => { ... });   // called with the chosen id, not when dismissed
// foobar2000's own command menus (File, Edit, the track commands) can only be
// shown as Windows menus, so they open from a skin menu item.

class SkinMenu {
	constructor() { this.items = []; }
	AppendMenuItem(flags, id, text) { this.items.push({ id, text: String(text), disabled: !!(flags & 3), checked: !!(flags & 8) }); }
	AppendMenuSeparator() { if (this.items.length && !this.items[this.items.length - 1].sep) this.items.push({ sep: true }); }
	AppendTo(parent, flags, text) { parent.items.push({ text: String(text), sub: this, disabled: !!(flags & 3) || !this.items.length, checked: !!(flags & 8) }); }
	AppendNative(text, open) { this.items.push({ text: String(text), native: open }); }
	CheckMenuItem(id, on) { const it = this.items.find(i => i.id === id); if (it) it.checked = !!on; }
	Track(x, y, done) { MenuHost.show(this, x, y, done); }
}

const MenuHost = {
	active: false, panels: [], done: null, mouse: { x: -1, y: -1 },

	show(menu, x, y, done) {
		if (typeof App !== 'undefined') App.tooltip('');
		this.active = true; this.done = done || null; this.panels = [];
		this.openPanel(menu, x, y, null);
		window.Repaint();
	},
	hide() { this.active = false; this.panels = []; this.done = null; this.stillAt = null; window.Repaint(); },

	// ---------------------------------------------------------- layout
	rowH() { return gu(4); },
	sepH() { return gu(1.5); },
	pad() { return px(6); },

	openPanel(menu, x, y, from) {
		const f = Theme.f, gr = this.measureG(), rh = this.rowH(), sh = this.sepH(), pad = this.pad();
		let lw = 0, hw = 0, end = gu(4);
		for (const it of menu.items) {
			if (it.sep) continue;
			const [label, hint] = it.text.split('\t');
			lw = Math.max(lw, textW(gr, label, f.body));
			if (hint) hw = Math.max(hw, textW(gr, hint, f.small));
			if (it.sub || it.native) end = gu(5.5); // room for the arrow
		}
		this.releaseG();
		const W = App.w, H = App.h, margin = gu(1);
		const w = Math.min(W - 2 * margin, Math.max(gu(22), gu(4) + lw + (hw ? hw + gu(4) : 0) + end));
		const full = menu.items.reduce((s, it) => s + (it.sep ? sh : rh), 0) + 2 * pad;
		const h = Math.min(full, H - 2 * margin);
		// place: below and right of the point; flip up / left when there is no room
		let px0 = x, py0 = y;
		if (from) { px0 = from.x + from.w - px(2); py0 = y - pad; if (px0 + w > W - margin) px0 = from.x - w + px(2); }
		else if (px0 + w > W - margin) px0 = x - w;
		if (py0 + h > H - margin) py0 = from ? H - margin - h : (y - h >= margin ? y - h : H - margin - h);
		px0 = Math.max(margin, Math.min(px0, W - margin - w)); py0 = Math.max(margin, py0);
		this.panels.push({ menu, x: px0, y: py0, w, h, full, scroll: 0, hot: -1 });
	},
	measureG() { this._img = gdi.CreateImage(1, 1); this._g = this._img.GetGraphics(); return this._g; },
	releaseG() { this._img.ReleaseGraphics(this._g); this._img = null; this._g = null; },

	rows(p) { // item rectangles of a panel, in window space
		const out = [], rh = this.rowH(), sh = this.sepH(), pad = this.pad();
		let y = p.y + pad - p.scroll;
		p.menu.items.forEach((it, i) => { const h = it.sep ? sh : rh; out.push({ it, i, r: { x: p.x + pad, y, w: p.w - 2 * pad, h } }); y += h; });
		return out;
	},

	// ---------------------------------------------------------- paint
	paint(gr) {
		const c = Theme.c, f = Theme.f, rad = px(8);
		const surface = c.dark ? mix(c.bg, c.text, 0.11) : mix(c.bg, rgb(255, 255, 255), 0.7), edge = mix(c.bg, c.text, c.dark ? 0.2 : 0.16);
		for (const p of this.panels) {
			for (let i = 4; i >= 1; i--) roundRect(gr, p.x - i + px(2), p.y - i + px(4), p.w + 2 * i - px(4), p.h + 2 * i - px(2), rad + i, rgb(0, 0, 0, c.dark ? 22 : 10));
			roundRect(gr, p.x - 1, p.y - 1, p.w + 2, p.h + 2, rad + 1, edge);
			roundRect(gr, p.x, p.y, p.w, p.h, rad, surface);
			gr.PushClip(p.x, p.y + px(2), p.w, p.h - px(4));
			const openSub = this.panels[this.panels.indexOf(p) + 1];
			for (const { it, i, r } of this.rows(p)) {
				if (r.y + r.h < p.y || r.y > p.y + p.h) continue;
				if (it.sep) { gr.FillSolidRect(r.x + gu(1), r.y + Math.floor(r.h / 2), r.w - gu(2), 1, edge); continue; }
				const hot = i === p.hot && !it.disabled, open = openSub && openSub.menu === it.sub;
				if (hot || open) roundRect(gr, r.x, r.y + px(1), r.w, r.h - px(2), px(6), hot ? c.accentSoft : mix(surface, c.text, 0.06));
				const col = it.disabled ? c.faint : c.text;
				if (it.checked) txt(gr, '\uE73E', f.icon, c.accent, r.x, r.y, gu(4), r.h, DT.center | DT_LINE);
				const [label, hint] = it.text.split('\t');
				const right = it.sub || it.native ? gu(3.5) : gu(1.5);
				if (hint) txt(gr, hint, f.small, c.faint, r.x, r.y, r.w - right, r.h, DT.right | DT_LINE);
				txt(gr, label, f.body, col, r.x + gu(4), r.y, r.w - gu(4) - right - (hint ? textW(gr, hint, f.small) + gu(2) : 0), r.h);
				if (it.sub || it.native) txt(gr, '\uE76C', this.arrowFont(), it.disabled ? c.faint : c.dim, r.x, r.y, r.w - gu(1), r.h, DT.right | DT_LINE);
			}
			gr.PopClip();
			if (p.full > p.h) { // scroll hint
				const th = Math.max(gu(3), Math.floor(p.h * p.h / p.full)), ty = p.y + Math.floor((p.h - th) * p.scroll / (p.full - p.h));
				roundRect(gr, p.x + p.w - px(5), ty, px(3), th, px(2), c.line);
			}
		}
	},

	arrowFont() {
		if (!this._arrow) this._arrow = gdi.Font(Theme.f.icon.Name, px(10), 0);
		return this._arrow;
	},

	// ---------------------------------------------------------- input
	at(x, y) {
		for (let k = this.panels.length - 1; k >= 0; k--) {
			const p = this.panels[k];
			if (!inRect(x, y, p)) continue;
			const row = this.rows(p).find(o => inRect(x, y, o.r));
			return { k, p, row: row || null };
		}
		return null;
	},
	setHot(k, i) {
		const p = this.panels[k];
		this.panels.length = k + 1; // close deeper submenus
		p.hot = i;
		const it = i >= 0 ? p.menu.items[i] : null;
		if (it && it.sub && !it.disabled) { const r = this.rows(p)[i].r; this.openPanel(it.sub, r.x, r.y, p); }
	},
	move(x, y) {
		if (this.stillAt) { if (x === this.stillAt.x && y === this.stillAt.y) return; this.stillAt = null; }
		this.mouse = { x, y };
		const a = this.at(x, y);
		if (!a) return;
		const i = a.row && !a.row.it.sep ? a.row.i : -1;
		if (a.p.hot === i && this.panels.length === a.k + 1 + (i >= 0 && a.row.it.sub ? 1 : 0)) return;
		if (i < 0 && this.panels.length > a.k + 1) return; // keep an open submenu while crossing a gap
		this.setHot(a.k, i);
		window.Repaint();
	},
	leave() {},
	activate(p, i) {
		const it = p.menu.items[i];
		if (!it || it.sep || it.disabled) return;
		if (it.sub) { this.setHot(this.panels.indexOf(p), i); window.Repaint(); return; }
		// foobar2000's own menu opens beside its line, as a submenu does; this one stays up with it
		if (it.native) {
			const mine = this.panels, r = this.rows(p)[i].r;
			p.hot = i; this.beside = { left: p.x, bottom: r.y + r.h };
			try { it.native(p.x + p.w - px(2), r.y - px(4)); } finally { this.beside = null; if (this.active && this.panels === mine) this.hide(); }
			return;
		}
		const done = this.done;
		this.hide();
		if (done) done(it.id);
	},
	// shows a Windows menu and gives back what was chosen; the skin's menu it came from is gone by then
	popNative(menu, x, y) {
		const b = this.beside;
		let flags = 2; // the right button chooses too
		// Near the right edge of the desktop it opens on the left of the skin's menu, and near
		// the bottom it ends level with its line: Windows would lay it over the menu or above it.
		if (b) try {
			const W = fb.Window, m = i => utils.GetSystemMetrics(i);
			if (m(76) + m(78) - (W.X + Math.round((W.Width - window.Width) / 2) + x) < gu(38)) { flags |= 8; x = b.left + px(2); }
			if (m(77) + m(79) - (W.Y + y) < gu(60)) { flags |= 0x20; y = b.bottom + px(4); }
		} catch (e) { /* no window position: Windows decides */ }
		const id = menu.TrackPopupMenu(x, y, flags);
		if (b) this.hide();
		return id;
	},
	up(x, y) {
		const a = this.at(x, y);
		if (!a) { this.hide(); return; }
		if (a.row) this.activate(a.p, a.row.i);
	},
	rup(x, y) { this.up(x, y); },
	wheel(step) {
		const a = this.at(this.mouse.x, this.mouse.y), p = a ? a.p : this.panels[this.panels.length - 1];
		if (!p || p.full <= p.h) return;
		p.scroll = Math.max(0, Math.min(p.full - p.h, p.scroll - step * this.rowH() * 3));
		this.panels.length = this.panels.indexOf(p) + 1;
		window.Repaint();
	},
	key(vkey) {
		const k = this.panels.length - 1, p = this.panels[k];
		if (!p) return;
		const items = p.menu.items, ok = i => items[i] && !items[i].sep && !items[i].disabled;
		const step = d => { let i = p.hot; for (let n = 0; n < items.length; n++) { i = (i + d + items.length) % items.length; if (ok(i)) return i; } return -1; };
		if (vkey === 0x1B || vkey === 0x25) { // Esc, Left: close a level
			// a closed submenu stays closed until the mouse really moves (the pointer may still rest on its item)
			if (k > 0) { this.panels.length = k; this.stillAt = { x: this.mouse.x, y: this.mouse.y }; } else if (vkey === 0x1B) { this.hide(); return; }
		}
		else if (vkey === 0x28 || vkey === 0x26) { p.hot = step(vkey === 0x28 ? 1 : -1); this.keepVisible(p); }
		else if (vkey === 0x27 && ok(p.hot) && items[p.hot].sub) { this.setHot(k, p.hot); this.firstHot(); }
		else if (vkey === 0x0D && ok(p.hot)) { this.activate(p, p.hot); if (items[p.hot] && items[p.hot].sub) this.firstHot(); return; }
		window.Repaint();
	},
	firstHot() {
		const q = this.panels[this.panels.length - 1];
		if (q) q.hot = q.menu.items.findIndex(it => !it.sep && !it.disabled);
	},
	keepVisible(p) {
		const row = this.rows(p)[p.hot];
		if (!row) return;
		if (row.r.y < p.y) p.scroll -= p.y - row.r.y + this.pad();
		else if (row.r.y + row.r.h > p.y + p.h) p.scroll += row.r.y + row.r.h - (p.y + p.h) + this.pad();
		p.scroll = Math.max(0, Math.min(p.full - p.h, p.scroll));
	},
	char() {},
};

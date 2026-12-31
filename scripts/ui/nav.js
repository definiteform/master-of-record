'use strict';
// Left icon navigation bar. The active screen has an accent bar and a raised
// background; each icon has a short label under it. Keys H N P D L B Y V also switch.
// Now playing opens its own view beside the rail (ui/stage.js), without the player bar.

const NAV_ITEMS = [
	{ id: 'home',      label: 'Home',      icon: ICON.home,      key: 'H' },
	{ id: 'now',       label: 'Now playing', icon: ICON.disc,    key: 'N', run: () => App.nowPlaying() },
	{ id: 'playlist',  label: 'Playlist',  icon: ICON.playlist,  key: 'P' },
	{ id: 'details',   label: 'Details',   icon: ICON.details,   key: 'D' },
	{ id: 'library',   label: 'Library',   icon: ICON.library,   key: 'L' },
	{ id: 'biography', label: 'Biography', icon: ICON.biography, key: 'B' },
	{ id: 'lyrics',    label: 'Lyrics',    icon: ICON.lyrics,    key: 'Y' },
	{ id: 'video',     label: 'Video',     icon: ICON.video,     key: 'V' },
];

class NavBar {
	constructor(app) { this.app = app; this.rect = null; this.hover = -1; this.items = []; }

	// tail: how far the rail runs on below its last button
	layout(x, y, w, h, tail = 0) {
		this.rect = { x, y, w, h: h + tail };
		const style = Theme.c && Theme.c.style;
		const edge = style === 'console' ? gu(6) : gu(1); // room for the console elbows
		const top = style === 'signal' && Theme.hasMark() ? gu(9) : style === 'console' ? edge - px(3) : edge; // room for the theme's logo; console: both elbows equally high
		// in a low window the buttons move closer together, and then the names go
		const full = gu(7), ih = Math.max(px(20), Math.min(full, Math.floor((h - top - edge) / (NAV_ITEMS.length + 2))));
		this.names = ih >= px(48); this.iconY = this.names ? px(10) - Math.floor((full - ih) / 2) : Math.floor((ih - px(26)) / 2);
		this.markR = style === 'signal' && top !== edge ? { x: x + gu(1.5), y: y + gu(1.5), w: w - gu(3), h: gu(6.5) } : null;
		this.items = NAV_ITEMS.map((it, i) => ({ ...it, r: { x, y: y + top + i * ih, w, h: ih } }));
		this.items.push({ id: 'search', label: 'Search', icon: ICON.search, key: 'Ctrl+K', r: { x, y: y + h - ih * 2 - edge, w, h: ih } });
		this.items.push({ id: 'settings', label: 'Settings', icon: ICON.settings, r: { x, y: y + h - ih - edge, w, h: ih } });
	}

	// the small font, or a size or two less for a name that would be cut off
	fit(gr, s, w) {
		const f = Theme.f.small;
		if (textW(gr, s, f) <= w - px(4)) return f;
		if (!this.less || this.less.of !== f) this.less = { of: f, fonts: [1, 2].map(n => gdi.Font(f.Name, f.Size - n, f.Style)) };
		return this.less.fonts.find(q => textW(gr, s, q) <= w - px(4)) || this.less.fonts[1];
	}
	// something new on Home: a record you watch is for sale under your price
	dot(gr) { const it = this.items[0], s = px(8); if (it && this.app.place !== 'home') { const x = it.r.x + Math.floor(it.r.w / 2) + px(11), y = it.r.y + this.iconY - px(1), c = Theme.c, sig = c.style === 'signal'; roundRect(gr, x, y, s, s, s / 2, sig ? rgb(255, 255, 255) : c.accent); } }
	paint(gr) {
		if (Theme.c.style === 'console') { this.paintConsole(gr); return; }
		if (Theme.c.style === 'signal') { this.paintSignal(gr); return; }
		const c = Theme.c, r = this.rect;
		gr.FillSolidRect(r.x, r.y, r.w, r.h, c.side);
		gr.FillSolidRect(r.x + r.w - 1, r.y, 1, r.h, c.line);
		this.items.forEach((it, i) => {
			const active = it.id === this.app.place;
			const b = it.r, pad = px(6);
			if (active || i === this.hover) roundRect(gr, b.x + pad, b.y + px(4), b.w - pad * 2, b.h - px(8), px(8), active ? c.raised : c.hover);
			if (active && c.style === 'gate') {
				// a chevron at the edge, pointing at the active screen
				const cy = b.y + Math.floor(b.h / 2), w = px(7), hh = px(9);
				gr.SetSmoothingMode(4);
				gr.FillPolygon(c.accent, 0, [b.x, cy - hh, b.x + w, cy - hh + px(3), b.x + w, cy + hh - px(3), b.x, cy + hh]);
				gr.SetSmoothingMode(0);
			} else if (active) roundRect(gr, b.x + px(2), b.y + gu(2), px(3), b.h - gu(4), px(2), c.accent);
			const col = active ? c.text : c.dim;
			txt(gr, it.icon, Theme.f.iconBig, active ? c.accent : col, b.x, b.y + this.iconY, b.w, px(26), DT.center | DT_LINE);
			if (this.names) txt(gr, it.label, this.fit(gr, it.label, b.w - px(8)), col, b.x, b.y + this.iconY + px(26), b.w, px(16), DT.center | DT_LINE);
		});
	}

	// Signal style: a solid violet band with white capitals; the active screen is a
	// square block in the page colour, as if cut out of the band.
	paintSignal(gr) {
		const c = Theme.c, r = this.rect, f = Theme.f, white = rgb(255, 255, 255);
		gr.FillSolidRect(r.x, r.y, r.w, r.h, c.band);
		const entry = Theme.markEntry(), img = !entry && Theme.markImage();
		if (entry && this.markR) LovedLabels.draw(gr, entry, this.markR.x, this.markR.y, this.markR.w, this.markR.h, white, 'center');
		else if (img && this.markR) {
			const m = this.markR, k = Math.min(m.w / img.Width, m.h / img.Height), w = Math.round(img.Width * k), h = Math.round(img.Height * k);
			gr.DrawImage(img, m.x + Math.floor((m.w - w) / 2), m.y + Math.floor((m.h - h) / 2), w, h, 0, 0, img.Width, img.Height);
		}
		this.items.forEach((it, i) => {
			const active = it.id === this.app.place, b = it.r;
			if (active) gr.FillSolidRect(b.x, b.y + px(2), b.w, b.h - px(4), c.bg);
			else if (i === this.hover) gr.FillSolidRect(b.x, b.y + px(2), b.w, b.h - px(4), mix(c.band, white, 0.14));
			const col = active ? (c.dark ? c.text : c.band) : white;
			txt(gr, it.icon, f.iconBig, col, b.x, b.y + this.iconY, b.w, px(26), DT.center | DT_LINE);
			if (this.names) txt(gr, it.label.toUpperCase(), this.fit(gr, it.label.toUpperCase(), b.w), col, b.x, b.y + this.iconY + px(26), b.w, px(16), DT.center | DT_LINE);
		});
	}

	// Console style: the rail is a column of coloured blocks with the screen names
	// in narrow capitals, joined by rounded elbows to thin bars along the top and
	// bottom of the screen.
	paintConsole(gr) {
		const c = Theme.c, r = this.rect, f = Theme.f, bl = c.blocks.length ? c.blocks : [c.accent2];
		const gap = px(3), bar = px(10), rad = gu(4), cr = this.app.contentR;
		gr.FillSolidRect(r.x, r.y, r.w, r.h, c.bg);
		const left = px(4), railW = r.w - left; // a thin dark margin at the window's edge
		const tops = this.items.filter(it => it.id !== 'search' && it.id !== 'settings');
		const top = r.y + px(2), firstItem = tops[0].r.y + gap;
		// top elbow: a block with a big round outer corner that turns into a bar along the top
		// one smooth outline: outer curve, the bar, and the small inner curve where
		// column and bar meet, filled in one go so no seams or outlines show
		const elbow = (y, h, down, col) => {
			const x0 = r.x + left, W = railW, end = (cr ? cr.x + cr.w : r.x + r.w) - gu(2);
			const ro = Math.min(rad, h, W), ri = Math.max(0, Math.min(gu(2), h - bar));
			const pts = [], arc = (cx, cy, rr, a0, a1) => {
				for (let k = 0; k <= 16; k++) { const a = a0 + (a1 - a0) * k / 16; pts.push(cx + rr * Math.cos(a), cy + rr * Math.sin(a)); }
			};
			const P = Math.PI;
			// drawn as a top elbow; a bottom one is the same shape flipped
			pts.push(x0, y + h);
			arc(x0 + ro, y + ro, ro, P, 1.5 * P);
			pts.push(end, y, end, y + bar);
			if (ri > 0) arc(x0 + W + ri, y + bar + ri, ri, 1.5 * P, P);
			else pts.push(x0 + W, y + bar);
			pts.push(x0 + W, y + h);
			if (down) for (let k = 1; k < pts.length; k += 2) pts[k] = 2 * y + h - pts[k];
			gr.SetSmoothingMode(4);
			gr.FillPolygon(col, 0, pts);
			gr.SetSmoothingMode(0);
		};
		// the end of the bar gets a rounded cap
		const cap = (y, col) => { if (!cr) return; roundRect(gr, cr.x + cr.w - gu(2) + px(2), y, gu(2) - px(4), bar, bar / 2, col); };
		elbow(top, Math.max(gu(3), firstItem - top - gap), false, bl[0]);
		cap(top, c.accent2);
		this.items.forEach((it, i) => {
			const active = it.id === this.app.place, hov = i === this.hover;
			const b = it.r, y = b.y + gap, h = b.h - gap;
			let col = bl[(i + 1) % bl.length];
			if (active) col = c.accent; else if (hov) col = mix(col, rgb(255, 255, 255), 0.25);
			gr.FillSolidRect(r.x + left, y, railW, h, col);
			this.blockLabel(gr, it.label.toUpperCase(), r.x + left + px(4), y + h - px(28), railW - px(9), px(24));
		});
		// filler between the screens and Search: one tall block, then the bottom elbow
		const lastTop = tops[tops.length - 1].r, fy = lastTop.y + lastTop.h + gap, sy = this.items[this.items.length - 2].r.y + gap;
		const bottom = r.y + r.h - px(2);
		if (sy - fy - gap > gu(2)) gr.FillSolidRect(r.x + left, fy, railW, sy - fy - gap, bl[(tops.length + 1) % bl.length]);
		const ly = this.items[this.items.length - 1].r;
		if (bottom - (ly.y + ly.h) > px(4)) elbow(ly.y + ly.h + gap, bottom - (ly.y + ly.h + gap), true, bl[2 % bl.length]);
		else elbow(bottom - gu(3), gu(3), true, bl[2 % bl.length]);
		cap(bottom - bar, c.accent);
	}

	// A name in capitals on a console block. One too long for the block keeps its height and
	// is drawn a little narrower: large first, then scaled down, so it stays clean.
	blockLabel(gr, label, x, y, w, h) {
		const black = rgb(0, 0, 0), line = (1 << 24) | 0x1000; // middle, one line
		const width = f => gr.MeasureString(label, f, 0, 0, 10000, 1000, line).Width;
		let font = Theme.f.block, tw = width(font);
		if (tw <= w) { txt(gr, label, font, black, x - px(4), y, w + px(4), h, DT.right | DT_LINE); return; }
		if (tw * 0.75 > w) { font = Theme.f.blockSmall; tw = width(font); } // never squeezed by more than a quarter
		const key = [label, font.Name, font.Size, w, h].join('|');
		if (!this.squeezed) this.squeezed = new Map();
		let img = this.squeezed.get(key);
		if (!img) {
			const k = 4, big = gdi.Font(font.Name, font.Size * k, 0), bw = Math.ceil(width(big)) + 2;
			const sheet = gdi.CreateImage(bw, h * k), g = sheet.GetGraphics();
			g.SetTextRenderingHint(4);
			g.DrawString(label, big, black, 0, 0, bw * 2, h * k, line);
			sheet.ReleaseGraphics(g);
			img = sheet.Resize(Math.min(w, Math.round(tw)), h, 7);
			if (this.squeezed.size > 40) this.squeezed.clear();
			this.squeezed.set(key, img);
		}
		gr.DrawImage(img, x + w - img.Width, y, img.Width, img.Height, 0, 0, img.Width, img.Height);
	}

	hit(x, y) { return this.items.findIndex(it => inRect(x, y, it.r)); }

	move(x, y) {
		const h = this.hit(x, y);
		if (h !== this.hover) { this.hover = h; window.RepaintRect(this.rect.x, this.rect.y, this.rect.w, this.rect.h); }
		const it = this.items[h];
		this.app.tooltip(it ? it.label + (it.key ? '   (' + it.key + ')' : '') : '');
	}

	leave() { if (this.hover !== -1) { this.hover = -1; window.RepaintRect(this.rect.x, this.rect.y, this.rect.w, this.rect.h); } }

	up(x, y) {
		const it = this.items[this.hit(x, y)];
		if (!it) return;
		if (it.id === 'search') this.app.search();
		else if (it.run) it.run();
		else this.app.show(it.id);
	}
}

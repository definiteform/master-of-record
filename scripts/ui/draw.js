'use strict';
// Drawing helpers and icon glyphs (Windows' own icon font, nothing bundled).

const ICON = {
	home: '\uE80F', playlist: '\uE8FD', library: '\uE8F1', details: '\uE946',
	biography: '\uE77B', lyrics: '\uE7F0', settings: '\uE713', search: '\uE721',
	prev: '\uE892', play: '\uE768', pause: '\uE769', next: '\uE893', stop: '\uE71A',
	volume: '\uE767', mute: '\uE74F', shuffle: '\uE8B1', add: '\uE710', folder: '\uE8B7',
	filter: '\uE71C', album: '\uE93C', random: '\uE8B1', disc: '\uE958',
};

function txt(gr, s, font, col, x, y, w, h, flags = DT_LINE) {
	if (s === '' || s === null || s === undefined || w <= 0) return; // nothing to draw: skip the GDI call
	// thin display fonts (the console style's light capitals) look jagged through
	// classic GDI text, so they are drawn smoothed through GDI+ instead
	if (Theme.upper && Theme.upper.has(font)) s = String(s).toUpperCase(); // signal style: capitals for titles
	if (Theme.smooth && Theme.smooth.has(font)) {
		const ha = flags & DT.right ? 2 : flags & DT.center ? 1 : 0, va = flags & DT.vcenter ? 1 : 0;
		const fmt = (ha << 28) | (va << 24) | (3 << 20) | 0x1000; // align, ellipsis, one line
		gr.SetTextRenderingHint(4);
		gr.DrawString(String(s), font, col, x, y, Math.max(0, w), h, fmt);
		gr.SetTextRenderingHint(5);
		return;
	}
	gr.GdiDrawText(String(s), font, col, x, y, Math.max(0, w), h, flags);
}

function textW(gr, s, font) {
	if (Theme.upper && Theme.upper.has(font)) s = String(s).toUpperCase(); // measured as drawn
	return Math.ceil(gr.CalcTextWidth(String(s), font));
}

function roundRect(gr, x, y, w, h, r, col) {
	if (w <= 0 || h <= 0) return;
	r = Theme.c && Theme.c.square ? 0 : Math.min(r, Math.floor(w / 2), Math.floor(h / 2)); // signal style: square corners
	gr.SetSmoothingMode(4);
	if (r > 0) gr.FillRoundRect(x, y, w, h, r, r, col); else gr.FillSolidRect(x, y, w, h, col);
	gr.SetSmoothingMode(0);
}

// Draw an image to fill a square, cropping the longer side (covers are not distorted).
function drawCover(gr, img, x, y, size, alpha = 255, live = false) {
	// an animated cover (core/motion.js): left out of the remembered picture of
	// the window and drawn fresh on every paint (main.js, Paint), at the frame for now
	if (img && img.isMotion) {
		if (Paint.building && !live) { Paint.motion.push({ img, x, y, size, alpha }); roundRect(gr, x, y, size, size, px(4), Theme.c.raised); return; }
		img = Motion.frame(img, { x, y, w: size, h: size });
	}
	if (!img) {
		roundRect(gr, x, y, size, size, px(4), Theme.c.raised);
		txt(gr, ICON.album, Theme.f.iconBig, Theme.c.faint, x, y, size, size, DT.center | DT_LINE);
		return;
	}
	// Fast path: the cover scaled to this size once, with good scaling (kept with the
	// image), then copied 1:1 on every paint: no re-scaling of a large picture each time.
	// Faded and animated covers take the ordinary path below.
	if (alpha === 255 && !live && size > 0) {
		const fit = scaledCover(img, size);
		if (fit) { gr.SetInterpolationMode(5); gr.DrawImage(fit, x, y, size, size, 0, 0, size, size); gr.SetInterpolationMode(0); return; }
	}
	const s = Math.min(img.Width, img.Height);
	gr.DrawImage(img, x, y, size, size, (img.Width - s) / 2, (img.Height - s) / 2, s, s, 0, alpha);
}

// Scaled copies of covers at the sizes they are shown at (up to three per cover), made
// with good-quality scaling. Weakly held: the copies go when their cover goes.
const CoverFit = { map: new WeakMap(), off: false };
function scaledCover(img, size) {
	if (CoverFit.off || !img || img.isMotion) return null;
	if (img.Width === size && img.Height === size) return img; // already the right size
	let sizes = CoverFit.map.get(img);
	if (sizes && sizes.has(size)) return sizes.get(size);
	try {
		const s = Math.min(img.Width, img.Height), bmp = gdi.CreateImage(size, size), g = bmp.GetGraphics();
		g.SetInterpolationMode(7);
		g.DrawImage(img, 0, 0, size, size, (img.Width - s) / 2, (img.Height - s) / 2, s, s);
		bmp.ReleaseGraphics(g);
		if (!sizes) CoverFit.map.set(img, sizes = new Map());
		if (sizes.size >= 3) sizes.delete(sizes.keys().next().value); // a few sizes per cover (e.g. bar, list, Details)
		sizes.set(size, bmp);
		return bmp;
	} catch (e2) { return null; }
}

// A memory cache of scaled images, capped by total pixel size (not item count),
// so it can never grow without limit.
// Small cover thumbnails kept on disk, so screens can show covers the moment
// the skin starts, before foobar2000 has finished loading the library.
// Fresh art is still fetched in the background and the thumbnail replaced.
const CoverDisk = {
	dir: MOR.dataDir + 'covers\\',
	MAX_FILES: 4000,
	init() {
		if (this.ready) return;
		this.ready = true;
		if (!utils.IsDirectory(this.dir)) { utils.CreateFolder(this.dir); return; }
		try { // keep the folder bounded: start over if it grows past the cap
			const n = utils.Glob(this.dir + '*.png').length;
			if (n > this.MAX_FILES) { utils.RemovePath(this.dir); utils.CreateFolder(this.dir); log(`cover cache: ${n} thumbnails, cleared`); }
		} catch (e) {}
	},
	file(key, size) {
		let h = 0x811c9dc5; // FNV-1a hash of the album key
		for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
		return this.dir + h.toString(16).padStart(8, '0') + '_' + size + '.png';
	},
	// Read at once: these are small files, and background loading waits
	// behind foobar2000's own start-up work.
	loadNow(key, size) {
		this.init();
		const p = this.file(key, size);
		if (!utils.IsFile(p)) return null;
		try { return gdi.Image(p); } catch (e) { return null; }
	},
	save(key, size, img) {
		this.init();
		if (img) try { img.SaveAs(this.file(key, size), 'image/png'); } catch (e) {}
	},
};

class ImageCache {
	constructor(maxMegaPixels = 24) { this.max = maxMegaPixels * 1e6; this.map = new Map(); this.used = 0; ImageCache.all.push(this); }
	get(k) {
		const v = this.map.get(k);
		if (v) { this.map.delete(k); this.map.set(k, v); }
		return v;
	}
	set(k, img) {
		if (this.map.has(k)) this.drop(k);
		this.map.set(k, img);
		this.used += img ? img.Width * img.Height : 0;
		for (const key of this.map.keys()) {
			if (this.used <= this.max) break;
			this.drop(key);
		}
	}
	drop(k) { const v = this.map.get(k); if (v) this.used -= v.Width * v.Height; this.map.delete(k); }
	clear() { this.map.clear(); this.used = 0; }
}
ImageCache.all = []; // every cache, so they can all be cleared at once

// Scale an image to a square thumbnail (crops to centre).
function makeThumb(img, size) {
	if (!img) return null;
	const s = Math.min(img.Width, img.Height);
	const out = gdi.CreateImage(size, size);
	const g = out.GetGraphics();
	g.SetInterpolationMode(7);
	g.DrawImage(img, 0, 0, size, size, (img.Width - s) / 2, (img.Height - s) / 2, s, s);
	out.ReleaseGraphics(g);
	return out;
}

// The skin's scroll bar: a thin rounded thumb that widens under the mouse and
// can be dragged; clicking the track pages up or down. Shown only when a page
// is longer than its area. One per scrolling area:
//   paint(gr, area, scroll, contentH)   in the screen's paint
//   down(x, y) -> true when it took the click (then the screen captures the mouse)
//   drag(y)    -> new scroll value while dragging, else null
//   up()       ends a drag;  hover(x, y) -> true when the look changed
class SkinScroll {
	constructor() { this.geo = null; this.hot = false; this.dragging = null; }
	paint(gr, area, scroll, contentH) {
		this.geo = null;
		if (!area || contentH <= area.h + 1) return;
		const c = Theme.c, wide = this.hot || this.dragging, w = wide ? px(8) : px(4);
		const tx = area.x + area.w - px(10) - Math.floor(w / 2) + px(2);
		const th = Math.max(gu(4), Math.round(area.h * area.h / contentH));
		const ty = area.y + Math.round((area.h - th) * scroll / (contentH - area.h));
		if (wide) roundRect(gr, tx, area.y + px(2), w, area.h - px(4), Math.floor(w / 2), withAlpha(c.text, c.dark ? 14 : 18));
		roundRect(gr, tx, ty, w, th, Math.floor(w / 2), this.dragging ? c.accent : wide ? c.dim : mix(c.text, c.bg, c.dark ? 0.7 : 0.65));
		this.geo = { area, th, ty, contentH, zone: { x: area.x + area.w - px(16), y: area.y, w: px(16), h: area.h } };
	}
	over(x, y) { return !!this.geo && inRect(x, y, this.geo.zone); }
	hover(x, y) { const h = this.over(x, y); if (h === this.hot) return false; this.hot = h; return true; }
	down(x, y, scroll) {
		if (!this.over(x, y)) return false;
		const g = this.geo;
		if (y >= g.ty && y <= g.ty + g.th) this.dragging = { y, start: scroll };
		else this.dragging = { y, start: scroll, page: y < g.ty ? -1 : 1 };
		return true;
	}
	// page clicks move by one screen; thumb drags follow the mouse
	pageValue(scroll) { const g = this.geo; return g ? scroll + this.dragging.page * (g.area.h - gu(4)) : scroll; }
	drag(y) {
		const d = this.dragging, g = this.geo;
		if (!d || !g || d.page) return null;
		const range = Math.max(1, g.area.h - g.th);
		return Math.max(0, Math.min(g.contentH - g.area.h, d.start + (y - d.y) * (g.contentH - g.area.h) / range));
	}
	up() { const was = !!this.dragging; this.dragging = null; return was; }
}

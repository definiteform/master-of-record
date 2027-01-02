'use strict';
// Drawing helpers and icon glyphs (Windows' own icon font, nothing bundled).

const ICON = {
	home: '\uE80F', playlist: '\uE8FD', library: '\uE8F1', details: '\uE946',
	biography: '\uE77B', lyrics: '\uE7F0', settings: '\uE713', search: '\uE721',
	prev: '\uE892', play: '\uE768', pause: '\uE769', next: '\uE893', stop: '\uE71A',
	volume: '\uE767', mute: '\uE74F', shuffle: '\uE8B1', add: '\uE710', folder: '\uE8B7',
	filter: '\uE71C', album: '\uE93C', random: '\uE8B1', disc: '\uE958', video: '\uE714',
};

function txt(gr, s, font, col, x, y, w, h, flags = DT_LINE) {
	if (s === '' || s === null || s === undefined || w <= 0) return; // nothing to draw: skip the GDI call
	if (Paint.clip && Paint.outside(gr, x, y, w, h)) return; // not in the part being redrawn
	if (Theme.upper && Theme.upper.has(font)) s = String(s).toUpperCase(); // signal style: capitals for titles
	txtDirect(gr, s, font, col, x, y, w, h, flags);
}
const TXT = txt; // for screens that name their own text helper txt
function txtDirect(gr, s, font, col, x, y, w, h, flags = DT_LINE) {
	// thin display fonts (the console style's light capitals) look jagged through
	// classic GDI text, so they are drawn smoothed through GDI+ instead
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
	s = String(s);
	const k = fontId(font) + '\u0001' + s;
	let v = TEXT_W.get(k);
	if (v === undefined) {
		v = Math.ceil(gr.CalcTextWidth(s, font));
		if (TEXT_W.size > 20000) TEXT_W.clear();
		TEXT_W.set(k, v);
	}
	return v;
}
// words wrapped to a width; a word longer than the line stays whole (it is cut with dots)
function wrapWords(gr, s, font, w) {
	const out = []; let line = '';
	for (const word of String(s).split(/\s+/)) { const t = line ? line + ' ' + word : word; if (line && textW(gr, t, font) > w) { out.push(line); line = word; } else line = t; }
	if (line) out.push(line);
	return out;
}

// A title that may be too long for its place: { font, lines, lh, cut }. A little smaller if that
// keeps it on one line, else on two lines, or three, as large as fits; only then is the end cut off.
function fitTitle(gr, s, font, w) {
	s = String(s).trim();
	const full = font.Size, at = k => Theme.sized(font, Math.round(full * k)), give = (f, lines, cut) => ({ font: f, lines, lh: Math.round(f.Size * 1.4), cut: !!cut });
	for (const k of [1, 0.94, 0.88, 0.82]) { const f = at(k); if (textW(gr, s, f) <= w) return give(f, [s]); }
	for (const [k, most] of [[1, 2], [0.94, 2], [0.88, 2], [0.82, 2], [0.76, 2], [0.82, 3], [0.76, 3], [0.7, 3], [0.65, 3]]) { const f = at(k), L = wrapWords(gr, s, f, w); if (L.length <= most && L.every(l => textW(gr, l, f) <= w)) return give(f, L); }
	const f = at(0.65), L = wrapWords(gr, s, f, w);
	return give(f, L.length > 3 ? [L[0], L[1], L.slice(2).join(' ')] : L, true);
}
const TEXT_W = new Map(); // text widths already measured, by font and text
// a number for each font object (fonts are made afresh when the theme changes)
const FONT_IDS = new WeakMap();
let fontSeq = 0;
function fontId(font) { let id = FONT_IDS.get(font); if (!id) { id = ++fontSeq; FONT_IDS.set(font, id); } return id; }

// Text on a known solid background, drawn once and then copied.
// Drawing text is the slowest thing the skin does (about 0.07 ms a line, a few
// hundred lines a screen); copying a picture of it is about 14 times faster. The
// pictures live on a few large sheets: Windows limits how many pictures a program
// may hold, so there is no picture per line. A line seen for the first time is
// drawn the ordinary way and put on a sheet, ready for the next frame; when the
// sheets are full the oldest is emptied. Only for the window itself, and only on an
// opaque background, so the copy looks exactly like the text drawn in place.
const TextSprites = {
	W: 1024, H: 512, MAX_SHEETS: 12, // small sheets: making one copyable after new text is quick
	map: new Map(), sheets: [], on: true, queue: [], blends: new Map(), ink: null, scratch: {},
	clear() { this.map.clear(); this.sheets = []; this.queue = []; },
	newSheet() {
		const bytes = new Uint8Array(this.W * this.H * 4);
		const s = { bytes, px: new Uint32Array(bytes.buffer), raw: null, dirty: false, shelves: [], y: 0, keys: [] };
		this.sheets.push(s);
		while (this.sheets.length > this.MAX_SHEETS) for (const k of this.sheets.shift().keys) this.map.delete(k);
		return s;
	},
	// room for a w x h picture: on a shelf of that height, else a new shelf, else a new sheet
	place(w, h) {
		let s = this.sheets[this.sheets.length - 1] || this.newSheet();
		for (let tries = 0; tries < 2; tries++) {
			let shelf = s.shelves.find(k => k.h === h && k.x + w <= this.W);
			if (!shelf && s.y + h <= this.H) { shelf = { y: s.y, h, x: 0 }; s.shelves.push(shelf); s.y += h; }
			if (shelf) { const at = { s, x: shelf.x, y: shelf.y }; shelf.x += w; return at; }
			s = this.newSheet();
		}
		return null;
	},
	// lines: [text, font, colour, dx, dy, w, h, flags], placed inside the w x h box at x, y
	draw(gr, lines, bg, x, y, w, h) {
		x = Math.round(x); y = Math.round(y); w = Math.ceil(w); h = Math.ceil(h);
		let k = bg + '\u0001' + w + '\u0001' + h;
		for (const l of lines) k += '\u0002' + fontId(l[1]) + '\u0001' + l[2] + '\u0001' + Math.round(l[3]) + '\u0001' + Math.round(l[4]) + '\u0001' + Math.ceil(l[5]) + '\u0001' + Math.ceil(l[6]) + '\u0001' + (l[7] && typeof l[7] === 'object' ? 'S' + l[7].gdip : l[7]) + '\u0001' + l[0];
		const e = this.map.get(k);
		if (e && e.ready) { gr.GdiDrawBitmap(e.s.raw, x, y, w, h, e.x, e.y, w, h); return; }
		for (const l of lines) this.line(gr, l, x, y);
		if (e || w > this.W || h > 256 || lines.some(l => Math.ceil(l[5]) > this.W || Math.ceil(l[6]) > this.H)) return;
		const at = this.place(w, h);
		if (!at) return;
		at.s.keys.push(k);
		const entry = { s: at.s, x: at.x, y: at.y, w, h, bg, lines, ready: false };
		this.map.set(k, entry);
		this.queue.push(entry);
	},
	smoothed(l) { return (l[7] && typeof l[7] === 'object') || !!(Theme.smooth && Theme.smooth.has(l[1])); }, // drawn through GDI+
	// one line (or wrapped paragraph) of a picture; flags { gdip: format } draws it through GDI+
	line(g, l, x, y, col = l[2]) {
		const lx = x + Math.round(l[3]), ly = y + Math.round(l[4]), lw = Math.ceil(l[5]), lh = Math.ceil(l[6]);
		if (l[7] && typeof l[7] === 'object') g.DrawString(l[0], l[1], col, lx, ly, lw, lh, l[7].gdip);
		else txtDirect(g, l[0], l[1], col, lx, ly, lw, lh, l[7]);
	},
	// Windows cannot draw its text cleanly on a picture: it blends the edges of the
	// letters with a near-black of its own (SENTINEL) instead of the background, which
	// looks rough on light themes. So each line is drawn in white, which shows how much
	// ink every pixel has, and the ink is then blended with the real background by the
	// same rule Windows uses: in a gamma set by the text contrast of this PC.
	SENTINEL: [12, 11, 13], // blue, green, red
	inkTables(gamma) {
		const top = Math.pow(255, gamma);
		return this.SENTINEL.map(n => {
			const low = Math.pow(n, gamma), t = new Float64Array(256);
			for (let v = 0; v < 256; v++) t[v] = v <= n ? 0 : (Math.pow(v, gamma) - low) / (top - low);
			return t;
		});
	},
	// finds the gamma by drawing one line in white and in grey; false when no rule fits
	learn(font) {
		const W = 400, H = 40, img = gdi.CreateImage(W, H), g = img.GetGraphics();
		g.FillSolidRect(0, 0, W, H, 0xff000000);
		for (const [y, col] of [[0, 0xffffffff], [20, 0xff808080]]) g.GdiDrawText('Sample 0123 RagWord', font, col, 0, y, W, 20, 0);
		img.ReleaseGraphics(g);
		const d = img.GetPixelData('bgr24'), seen = new Map();
		for (let i = 0; i < W * 20 * 3; i++) if (d[i]) seen.set((i % 3) * 65536 + d[i] * 256 + d[i + W * 20 * 3], 1);
		let best = 1e9;
		for (let gamma = 0.8; gamma < 2.8; gamma += 0.02) {
			const ink = this.inkTables(gamma), c = Math.pow(128, gamma);
			let worst = 0;
			for (const k of seen.keys()) {
				const ch = k >> 16, a = ink[ch][(k >> 8) & 255];
				worst = Math.max(worst, Math.abs(Math.pow(c * a + Math.pow(this.SENTINEL[ch], gamma) * (1 - a), 1 / gamma) - (k & 255)));
			}
			if (worst < best) { best = worst; this.gamma = gamma; this.ink = ink; }
		}
		this.fit = best;
		return seen.size > 0 && best <= 4;
	},
	// what each amount of ink looks like for one text colour on one background
	blend(col, bg) {
		const k = col + '\u0001' + bg;
		let t = this.blends.get(k);
		if (t) return t;
		t = [0, 8, 16].map((sh, ch) => {
			const c = Math.pow((col >>> sh) & 255, this.gamma), b = Math.pow((bg >>> sh) & 255, this.gamma), out = new Uint32Array(256);
			for (let v = 0; v < 256; v++) { const a = this.ink[ch][v]; out[v] = Math.round(Math.pow(c * a + b * (1 - a), 1 / this.gamma)) << sh; }
			return out;
		});
		if (this.blends.size > 400) this.blends.clear();
		this.blends.set(k, t);
		return t;
	},
	// draws the waiting lines on a scratch picture, then puts them on their sheets
	copy(jobs, H) {
		const W = this.W, img = this.scratch[H] || (this.scratch[H] = gdi.CreateImage(W, H)), g = img.GetGraphics();
		g.FillSolidRect(0, 0, W, H, 0xff000000);
		g.SetTextRenderingHint(5);
		for (const j of jobs) {
			const l = j.l;
			if (j.smooth) g.FillSolidRect(j.x, 0, j.w, j.h, j.e.bg);
			this.line(g, l, j.x - Math.round(l[3]), -Math.round(l[4]), j.smooth ? l[2] : 0xffffffff);
		}
		img.ReleaseGraphics(g);
		const bytes = img.GetPixelData('bgra32'), src = new Uint32Array(bytes.buffer, bytes.byteOffset, W * H);
		for (const j of jobs) this.lay(src, j);
	},
	// one line from the scratch picture to its place on the sheet
	lay(src, j) {
		const W = this.W, e = j.e, l = j.l, px = e.s.px, dx = Math.round(l[3]), dy = Math.round(l[4]);
		const x0 = Math.max(0, -dx), x1 = Math.min(j.w, e.w - dx), y1 = Math.min(j.h, e.h - dy);
		const t = j.smooth ? null : this.blend(l[2], e.bg), tb = t && t[0], tg = t && t[1], tr = t && t[2];
		for (let r = Math.max(0, -dy); r < y1; r++) {
			let i = r * W + j.x + x0, o = (e.y + dy + r) * W + e.x + dx + x0;
			const end = i + x1 - x0;
			if (!t) { px.set(src.subarray(i, end), o); continue; }
			for (; i < end; i++, o++) {
				const v = src[i];
				if ((v & 0xffffff) !== 0) px[o] = (0xff000000 | tb[v & 255] | tg[(v >>> 8) & 255] | tr[(v >>> 16) & 255]) >>> 0;
			}
		}
	},
	// after each paint: the lines seen for the first time are made ready for the next one
	afterPaint() {
		if (!this.queue.length) return;
		const queue = this.queue;
		this.queue = [];
		try {
			if (!this.ink) {
				const l = queue[0].lines[0];
				if (!this.learn(l[1])) { this.on = false; this.clear(); log('text is drawn directly on this PC (no blending rule fits)'); return; }
			}
			const W = this.W;
			// one row of lines at a time, on a scratch picture just tall enough: Windows goes
			// through the whole picture for every line it draws on it, so small is quick
			const rows = {};
			for (const e of queue) {
				const px = e.s.px;
				for (let q = 0, o = e.y * W + e.x; q < e.h; q++, o += W) px.fill(e.bg >>> 0, o, o + e.w);
				for (const l of e.lines) {
					const w = Math.ceil(l[5]), h = Math.ceil(l[6]);
					if (w <= 0 || h <= 0) continue;
					const H = [20, 28, 40, 64, 128, 256].find(n => n >= h) || this.H;
					let row = rows[H] || (rows[H] = { x: 0, jobs: [] });
					if (row.x + w > W) { this.copy(row.jobs, H); row = rows[H] = { x: 0, jobs: [] }; }
					row.jobs.push({ e, l, x: row.x, w, h, smooth: this.smoothed(l) });
					row.x += w;
				}
				e.s.dirty = true;
			}
			for (const H in rows) this.copy(rows[H].jobs, +H);
			for (const s of this.sheets) if (s.dirty) { s.raw = gdi.CreateImageFromPixelData(s.bytes, W, this.H, 'bgra32').CreateRawBitmap(); s.dirty = false; }
			for (const e of queue) { e.ready = !!e.s.raw; e.lines = null; }
		} catch (e) { this.on = false; this.clear(); log('text copies are off:', e.message); }
	},
};

// text on a background of one known colour (bg, opaque): copied from TextSprites
// when it is the window being painted, else drawn the ordinary way
function txtOn(gr, bg, s, font, col, x, y, w, h, flags = DT_LINE) {
	if (s === '' || s === null || s === undefined || w <= 0 || h <= 0) return;
	if (Paint.clip && Paint.outside(gr, x, y, w, h)) return;
	if (!TextSprites.on || gr !== Paint.windowGr || (bg >>> 24) !== 255) { txt(gr, s, font, col, x, y, w, h, flags); return; }
	if (Theme.upper && Theme.upper.has(font)) s = String(s).toUpperCase();
	TextSprites.draw(gr, [[String(s), font, col, 0, 0, w, h, flags]], bg, x, y, w, h);
}

// several lines of text as one picture, for lines whose boxes overlap a little
// (a title and the artist under it): lines are [text, font, colour, x, y, w, h, flags?]
// in window coordinates; the box is the area they share
function txtBlockOn(gr, bg, box, lines) {
	lines = lines.filter(l => l[0] !== '' && l[0] !== null && l[0] !== undefined && l[5] > 0);
	if (!lines.length || box.w <= 0 || box.h <= 0) return;
	if (Paint.clip && Paint.outside(gr, box.x, box.y, box.w, box.h)) return;
	if (!TextSprites.on || gr !== Paint.windowGr || (bg >>> 24) !== 255) { for (const l of lines) txt(gr, l[0], l[1], l[2], l[3], l[4], l[5], l[6], l[7] === undefined ? DT_LINE : l[7]); return; }
	const bx = Math.round(box.x), by = Math.round(box.y);
	TextSprites.draw(gr, lines.map(l => [Theme.upper && Theme.upper.has(l[1]) ? String(l[0]).toUpperCase() : String(l[0]), l[1], l[2], l[3] - bx, l[4] - by, l[5], l[6], l[7] === undefined ? DT_LINE : l[7]]), bg, bx, by, box.w, box.h);
}

// A longer text broken into lines that fit `w`, kept so it is only worked out once.
// (GDI+ DrawString would wrap it too, but it picks a heavier cut of Inter, so text looks bold.)
const BLOCKS = new Map();
function textBlock(gr, s, font, w) {
	const key = [font.Name, font.Size, font.Style, Math.floor(w), s].join('|');
	let b = BLOCKS.get(key);
	if (!b) {
		const lines = [];
		for (const p of String(s).split(/\r?\n/)) {
			if (!p.trim()) { lines.push(''); continue; }
			const e = gr.EstimateLineWrap(p, font, Math.floor(w));
			for (let i = 0; i < e.length; i += 2) lines.push(String(e[i]).trim());
		}
		b = { lines, lineH: gr.CalcTextHeight('Ag', font) };
		if (BLOCKS.size > 60) BLOCKS.clear();
		BLOCKS.set(key, b);
	}
	return b;
}

// draws the first n lines of it; the last one ends in ... when there is more. Returns the height.
function drawTextBlock(gr, b, font, col, x, y, w, n = b.lines.length) {
	n = Math.min(n, b.lines.length);
	const more = n < b.lines.length;
	for (let i = 0; i < n; i++) txt(gr, more && i === n - 1 ? b.lines.slice(i).filter(Boolean).slice(0, 2).join(' ') : b.lines[i], font, col, x, y + i * b.lineH, w + px(4), b.lineH);
	return n * b.lineH;
}

// Where the ink of a sign really is inside a line `h` high (fonts leave uneven space
// above and below their letters): drawn once on a small picture and measured.
const INK = new WeakMap();
function inkOf(s, font, h) {
	let m = INK.get(font);
	if (!m) INK.set(font, m = new Map());
	const k = s + h;
	if (m.has(k)) return m.get(k);
	const W = h * 2, img = gdi.CreateImage(W, h), g = img.GetGraphics();
	g.FillSolidRect(0, 0, W, h, rgb(255, 255, 255));
	g.SetTextRenderingHint(5);
	txtDirect(g, s, font, rgb(0, 0, 0), Math.floor(h / 4), 0, W, h);
	img.ReleaseGraphics(g);
	const p = img.GetPixelData('bgra32');
	let top = h, bottom = -1, left = W, right = -1;
	for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) {
		if (p[(y * W + x) * 4 + 1] > 128) continue;
		if (y < top) top = y; if (y > bottom) bottom = y; if (x < left) left = x; if (x > right) right = x;
	}
	const v = bottom < 0 ? { top: 0, h, left: 0, w: h } : { top, h: bottom - top + 1, left: left - Math.floor(h / 4), w: right - left + 1 };
	m.set(k, v);
	return v;
}

// A heart beside a name set in `font` on the line (y, h): as high as the capitals (at most
// maxH) and centred on them. x: its left edge. Returns { x, y, w, h } of the heart itself.
const HEARTS = new Map();
function drawHeart(gr, font, x, y, h, col, maxH = px(20), sign = '\uEB52') {
	const cap = inkOf('H', font, h), want = Math.min(cap.h, maxH), name = Theme.f.icon.Name;
	// the icon size whose heart comes out that high
	const key = name + '|' + want + '|' + h;
	let hf = HEARTS.get(key);
	if (!hf) {
		for (let s = want; ; s++) { hf = gdi.Font(name, s, 0); if (inkOf('\uEB52', hf, h).h >= want || s > want * 1.6) break; }
		if (HEARTS.size > 60) HEARTS.clear();
		HEARTS.set(key, hf);
	}
	const ink = inkOf(sign, hf, h);
	// a heart is heavier at the top, so its true middle sits a touch above its box's middle
	const top = Math.round(y + cap.top + (cap.h - ink.h) / 2 + ink.h * 0.04);
	txt(gr, sign, hf, col, x - ink.left, top - ink.top, h * 2, h);
	return { x, y: top, w: ink.w, h: ink.h };
}

function roundRect(gr, x, y, w, h, r, col) {
	if (w <= 0 || h <= 0) return;
	r = Theme.c && Theme.c.square ? 0 : Math.min(r, Math.floor(w / 2), Math.floor(h / 2)); // signal style: square corners
	// a large opaque panel: smoothing every pixel of it is slow (about 1 ms for a card),
	// so the middle is filled plainly and only the four corners are smoothed, each by a
	// small rounded square with the same corner, so it looks exactly the same
	if (r > 0 && w * h > 20000 && (col >>> 24) === 255 && w > 4 * r + 4 && h > 4 * r + 4 && x === Math.round(x) && y === Math.round(y)) {
		// GDI+ draws the shape from x + 0.5 to x + w + 0.5: half-covered pixels along the
		// four sides (reproduced with half-strength lines), each region drawn exactly once
		const q = r + 1, d = 2 * r + 2, half = withAlpha(col, 128); // (a rounded square exactly 2r wide comes out square)
		gr.FillSolidRect(x + 1, y + q, w - 1, h - 2 * q, col);
		gr.FillSolidRect(x + q, y + 1, w - 2 * q, q - 1, col);
		gr.FillSolidRect(x + q, y + h - q, w - 2 * q, q, col);
		gr.FillSolidRect(x, y + q, 1, h - 2 * q, half); gr.FillSolidRect(x + w, y + q, 1, h - 2 * q, half);
		gr.FillSolidRect(x + q, y, w - 2 * q, 1, half); gr.FillSolidRect(x + q, y + h, w - 2 * q, 1, half);
		gr.SetSmoothingMode(4);
		// corners: left and top ones q wide, right and bottom ones q + 1 (the half pixel at x + w)
		for (const [cx, cy, cw, ch, sx, sy] of [[x, y, q, q, x, y], [x + w - q, y, q + 1, q, x + w - d, y], [x, y + h - q, q, q + 1, x, y + h - d], [x + w - q, y + h - q, q + 1, q + 1, x + w - d, y + h - d]]) {
			gr.PushClip(cx, cy, cw, ch);
			gr.FillRoundRect(sx, sy, d, d, r, r, col);
			gr.PopClip();
		}
		gr.SetSmoothingMode(0);
		return;
	}
	if (r <= 0) { gr.FillSolidRect(x, y, w, h, col); return; } // square: no smoothing (25 times faster)
	gr.SetSmoothingMode(4);
	gr.FillRoundRect(x, y, w, h, r, r, col);
	gr.SetSmoothingMode(0);
}

// a line around a box, inside it, with the theme's corners
function outline(gr, x, y, w, h, r, col) {
	const t = Math.max(1, px(1.5));
	if (Theme.c && Theme.c.square) { gr.FillSolidRect(x, y, w, t, col); gr.FillSolidRect(x, y + h - t, w, t, col); gr.FillSolidRect(x, y + t, t, h - 2 * t, col); gr.FillSolidRect(x + w - t, y + t, t, h - 2 * t, col); return; }
	if (w < 4 || h < 4) return;
	r = Math.max(0, Math.min(r, Math.floor(w / 2) - 1, Math.floor(h / 2) - 1)); // rounder than the box itself is an error
	gr.SetSmoothingMode(4);
	gr.DrawRoundRect(x + 1, y + 1, w - 2, h - 2, r, r, t, col);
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
	if (Paint.clip && Paint.outside(gr, x, y, size, size)) return; // not in the part being redrawn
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
		if (fit) {
			// in the window, an opaque cover is copied as a plain bitmap: many times
			// faster than drawing it through GDI+ (a cover with see-through parts isn't)
			if (gr === Paint.windowGr) {
				let raw = COVER_RAW.get(fit);
				if (raw === undefined) {
					try { raw = img.HasTransparency && img.HasTransparency() ? null : fit.CreateRawBitmap(); } catch (e) { raw = null; }
					COVER_RAW.set(fit, raw);
				}
				if (raw) { gr.GdiDrawBitmap(raw, Math.round(x), Math.round(y), size, size, 0, 0, size, size); return; }
			}
			gr.SetInterpolationMode(5); gr.DrawImage(fit, x, y, size, size, 0, 0, size, size); gr.SetInterpolationMode(0); return;
		}
	}
	const s = Math.min(img.Width, img.Height);
	gr.DrawImage(img, x, y, size, size, (img.Width - s) / 2, (img.Height - s) / 2, s, s, 0, alpha);
}

// Scaled copies of covers at the sizes they are shown at (up to three per cover), made
// with good-quality scaling. Weakly held: the copies go when their cover goes.
const CoverFit = { map: new WeakMap(), off: false };
const COVER_RAW = new WeakMap(); // scaled cover -> its plain bitmap for copying (null: has see-through parts)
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
// Small cover thumbnails kept on disk (JPEG), so screens can show covers the
// moment the skin starts, before foobar2000 has finished loading the library.
// A thumbnail stays until its album's tags change (Covers.forget), or until the
// cache is cleared in Settings; the folder is kept under MAX_FILES.
const CoverDisk = {
	dir: MOR.dataDir + 'covers\\',
	MAX_FILES: 40000,
	init() {
		if (this.ready) return;
		this.ready = true;
		if (!utils.IsDirectory(this.dir)) utils.CreateFolder(this.dir);
	},
	hash(key) {
		let h = 0x811c9dc5; // FNV-1a hash of the album key
		for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
		return h.toString(16).padStart(8, '0');
	},
	file(key, size) { return this.dir + this.hash(key) + '_' + size + '.jpg'; },
	// Read at once: small files (Home's few covers at start, before the background
	// loader is going). Screens with many covers use Covers.get instead.
	loadNow(key, size) {
		this.init();
		const p = this.file(key, size);
		if (!utils.IsFile(p)) return null;
		try { return gdi.Image(p); } catch (e) { return null; }
	},
	save(key, size, img) {
		this.init();
		if (img) try { img.SaveAs(this.file(key, size), 'image/jpeg'); } catch (e) {}
	},
};

// Runs in the cover Worker (its source is sent as text, so it must be
// self-contained). A request: the thumbnail file on disk, else the art from the
// music file, cropped to a square and shrunk here, off the panel's thread, and
// saved as the thumbnail. Newest requests first (what you scrolled to); requests
// for covers no longer on screen are dropped.
function coverWorkerMain() {
	const queue = [];
	let active = 0;
	const square = (img, size) => {
		const w = img.Width, h = img.Height, s = Math.min(w, h);
		const sq = w === h ? img : img.Clone(Math.floor((w - s) / 2), Math.floor((h - s) / 2), s, s);
		return s === size ? sq : sq.Resize(size, size, 7);
	};
	const one = async m => {
		let img = null, src = 'none';
		if (m.file) { try { if (utils.IsFile(m.file)) { img = gdi.Image(m.file); src = 'disk'; } } catch (e) { img = null; } }
		if (!img && m.handle) {
			try {
				const r = await utils.GetAlbumArtAsyncV2(0, m.handle, 0, false, false, false);
				if (r && r.image) { img = square(r.image, m.size); src = 'music'; if (m.file) try { img.SaveAs(m.file, 'image/jpeg'); } catch (e) {} }
			} catch (e) { img = null; }
		}
		if (img) postMessage({ t: 'cover', id: m.id, src, image: img }, [img]);
		else postMessage({ t: 'cover', id: m.id, src, image: null });
	};
	const pump = () => {
		while (active < 6 && queue.length) {
			const m = queue.pop();
			active++;
			one(m).then(() => { active--; pump(); }, () => { active--; pump(); });
		}
	};
	const tidy = (dir, max) => {
		let removed = 0, n = 0;
		try { for (const f of utils.Glob(dir + '*.png')) { utils.RemovePath(f); removed++; } } catch (e) {}
		try {
			n = utils.Glob(dir + '*.jpg').length;
			if (n > max) { utils.RemovePath(dir); utils.CreateFolder(dir); }
		} catch (e) {}
		postMessage({ t: 'tidy', removed, n, cleared: n > max });
	};
	onmessage = e => {
		const m = e.data;
		if (m.t === 'get') { queue.push(m); pump(); }
		else if (m.t === 'keep') {
			const keep = new Set(m.ids);
			for (let i = queue.length - 1; i >= 0; i--) if (queue[i].id.startsWith(m.prefix) && !keep.has(queue[i].id)) { postMessage({ t: 'cover', id: queue[i].id, src: 'dropped', image: null }); queue.splice(i, 1); }
		}
		else if (m.t === 'forget') {
			try {
				if (m.hashes.length < 10) { for (const h of m.hashes) for (const f of utils.Glob(m.dir + h + '_*.jpg')) utils.RemovePath(f); }
				else { const gone = new Set(m.hashes); for (const f of utils.Glob(m.dir + '*.jpg')) if (gone.has(f.slice(f.lastIndexOf('\\') + 1).split('_')[0])) try { utils.RemovePath(f); } catch (e) {} } // one look at the folder
			} catch (e) {}
			if (m.id) postMessage({ t: 'cover', id: m.id, src: 'forgotten', image: null });
		}
		else if (m.t === 'tidy') tidy(m.dir, m.max);
	};
}

// The panel side of the cover Worker. get() calls back with (image or null, source):
// source 'disk' or 'music'; 'none' = no art; 'dropped' = no longer wanted, ask again later.
// Without Worker support it reads on the panel's thread, as before.
const Covers = {
	worker: undefined, waiting: new Map(), listeners: new Set(),
	start() {
		if (this.worker !== undefined) return this.worker;
		this.worker = null;
		try {
			if (typeof Worker === 'undefined') throw new Error('no Worker');
			const w = new Worker('(' + coverWorkerMain.toString() + ')();', 'mor-covers');
			w.onmessage = e => {
				const m = e.data;
				if (m.t === 'tidy') { if (m.removed || m.cleared) log(`cover cache: ${m.removed} old thumbnails removed${m.cleared ? `, ${m.n} over the limit, cleared` : ''}`); return; }
				const cb = this.waiting.get(m.id);
				this.waiting.delete(m.id);
				if (cb) try { cb(m.image || null, m.src); } catch (err) { log('cover:', err.message); }
			};
			w.onerror = ev => log('cover worker:', ev && ev.message);
			this.worker = w;
			CoverDisk.init();
			window.SetTimeout(() => w.postMessage({ t: 'tidy', dir: CoverDisk.dir, max: CoverDisk.MAX_FILES }), 20000);
		} catch (e) { log('cover worker unavailable, covers load on the panel thread:', e.message); }
		return this.worker;
	},
	get(id, key, size, handle, cb) {
		const w = this.start();
		if (w) {
			this.waiting.set(id, cb);
			try { w.postMessage({ t: 'get', id, file: CoverDisk.file(key, size), size, handle: handle || null }); return; }
			catch (e) { this.waiting.delete(id); log('cover request failed:', e.message); }
		}
		// fallback: the old way, on this thread
		const disk = CoverDisk.loadNow(key, size);
		if (disk || !handle) { cb(disk, disk ? 'disk' : 'none'); return; }
		utils.GetAlbumArtAsyncV2(window.ID, handle, 0, false).then(res => {
			const thumb = res && res.image ? makeThumb(res.image, size) : null;
			if (thumb) CoverDisk.save(key, size, thumb);
			cb(thumb, thumb ? 'music' : 'none');
		}, () => cb(null, 'none'));
	},
	// of the requests whose id starts with prefix, only these still matter (the covers on screen)
	keep(prefix, ids) { if (this.worker) this.worker.postMessage({ t: 'keep', prefix, ids }); },
	KEY: '[%album artist%]$char(2)[%album%]$char(2)[%discogs_release_id%]',
	// the thumbnails of these albums are thrown away; then() once they are gone
	remake(keys, then) {
		if (this.start()) { this.waiting.set('forget', then); this.worker.postMessage({ t: 'forget', id: 'forget', dir: CoverDisk.dir, hashes: keys.map(k => CoverDisk.hash(k)) }); return; }
		for (const k of keys) try { for (const f of utils.Glob(CoverDisk.dir + CoverDisk.hash(k) + '_*.jpg')) utils.RemovePath(f); } catch (e) { /* made again later */ }
		then();
	},
	// tags of these tracks changed: their albums' thumbnails are made again
	forget(handles) {
		if (!handles || !handles.Count || handles.Count > 2000) return;
		let keys = [];
		try { keys = [...new Set(fb.TitleFormat(this.KEY).EvalWithMetadbs(handles))]; } catch (e) { return; }
		if (this.start()) this.worker.postMessage({ t: 'forget', dir: CoverDisk.dir, hashes: keys.map(k => CoverDisk.hash(k)) });
		for (const l of this.listeners) try { l(keys); } catch (e) {}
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

// Smooth scrolling: a wheel notch glides to its place over a few frames instead of
// jumping there in one go. Several notches in a row add up. Anything else that moves
// the same scroll value (a drag, a jump to the playing track) takes over at once.
// With "Reduce motion" on, scrolling jumps as before.
const Glide = {
	jobs: [], timer: 0, last: 0,
	TAU: 45, // ms: how quickly it settles (about 200 ms for a notch)
	// obj[key] += delta, kept in range by clamp(v); paint() asks for the frame
	by(obj, key, delta, clamp, paint) {
		let j = this.jobs.find(k => k.obj === obj && k.key === key);
		if (j && obj[key] !== j.at) { this.jobs.splice(this.jobs.indexOf(j), 1); j = null; }
		const target = Math.round(clamp((j ? j.target : obj[key]) + delta));
		if (Settings.get('motion.reduce')) { if (target !== obj[key]) { obj[key] = target; paint(); } return; }
		if (!j) {
			if (target === obj[key]) return;
			j = { obj, key, at: obj[key] };
			this.jobs.push(j);
		}
		j.target = target; j.paint = paint;
		if (!this.timer) { this.last = Date.now(); this.timer = window.SetInterval(() => this.step(), 15); this.step(16); }
	},
	// where a scroll value is heading (its current value when it isn't gliding)
	target(obj, key) { const j = this.jobs.find(k => k.obj === obj && k.key === key); return j && obj[key] === j.at ? j.target : obj[key]; },
	stop(obj) { this.jobs = this.jobs.filter(j => j.obj !== obj); },
	step(dtFirst) {
		const now = Date.now(), dt = dtFirst || Math.min(64, Math.max(1, now - this.last));
		this.last = now;
		const k = 1 - Math.exp(-dt / this.TAU);
		for (const j of this.jobs.slice()) {
			if (j.obj[j.key] !== j.at) { this.jobs.splice(this.jobs.indexOf(j), 1); continue; } // moved by something else
			const d = j.target - j.at;
			let v = Math.abs(d) <= 1 ? j.target : Math.round(j.at + d * k);
			if (v === j.at) v += Math.sign(d);
			j.at = v; j.obj[j.key] = v;
			if (v === j.target) this.jobs.splice(this.jobs.indexOf(j), 1);
			try { j.paint(); } catch (e) { this.stop(j.obj); }
		}
		if (!this.jobs.length) { window.ClearInterval(this.timer); this.timer = 0; }
	},
};

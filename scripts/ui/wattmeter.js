'use strict';
// The lit level meter of the now playing view: blue glass on a panel in the theme's colour, a broken scale with
// watts above it and decibels below, green lettering. The scale is a true one: every 10 dB down
// is a tenth of the power, with 300 watts at the loudest a file can hold (0 dB).
// Everything is measured in a drawing 716 x 304 large and drawn at three times its size, then
// made smaller, once for each size of the window. The lettering is drawn with a pen as well.

const WattMeter = {
	W: 716, H: 304,
	MIN: -60, MAX: 3, // decibels at the two ends of the needle's way
	GLASS: [2, 160, 238], EDGE: [0, 118, 212], INK: [6, 22, 86],
	get panel() { return Theme.c.raised; },
	// green lettering that can be read on the theme's panel
	get green() { const v = this.panel, l = (0.3 * (v >> 16 & 255) + 0.59 * (v >> 8 & 255) + 0.11 * (v & 255)) / 255; return l > 0.45 ? rgb(0, 112, 52) : rgb(104, 232, 128); },
	// where the needle points (degrees) at a number of decibels
	WAY: [[-60, -44.3], [-50, -33.7], [-40, -21], [-30, -7.6], [-20, 7.2], [-10, 23], [0, 40], [3, 45]],
	PIVOT: [363, 436], NEEDLE: 430,
	ARC: { cx: 363, top: 107, r: 1258 },

	// letters as pen strokes in a square of 1 x 1; a third number 0 leaves that corner sharp
	PEN: (() => {
		const box = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]], P = [[0, 1], [0, 0, 0], [1, 0], [1, 0.56], [0, 0.56]];
		return {
			'0': [0.86, box], O: [0.88, box], '1': [0.34, [[0, 0.24], [1, 0, 0], [1, 1]]],
			'2': [0.84, [[0, 0.26], [0, 0], [1, 0], [1, 0.52], [0, 0.52], [0, 1, 0], [1, 1]]],
			'3': [0.84, [[0, 0.24], [0, 0], [1, 0], [1, 0.48], [0.3, 0.48]], [[0.3, 0.48], [1, 0.48], [1, 1], [0, 1], [0, 0.76]]],
			'4': [0.9, [[0.76, 1], [0.76, 0, 0], [0, 0.74, 0], [1, 0.74]]],
			'5': [0.84, [[0.95, 0], [0.04, 0, 0], [0, 0.42, 0], [1, 0.42], [1, 1], [0, 1], [0, 0.78]]],
			'6': [0.84, [[0.96, 0.2], [0.96, 0], [0, 0], [0, 1], [1, 1], [1, 0.42], [0, 0.42]]],
			m: [1.25, [[0, 1], [0, 0], [0.5, 0], [0.5, 1]], [[0.4, 0], [1, 0], [1, 1]]],
			'-': [0.42, [[0, 0.55], [1, 0.55]]], '.': [0.05, [[0, 0.97], [1, 0.97]]],
			A: [0.95, [[0, 1], [0.5, 0, 0], [1, 1]], [[0.18, 0.66], [0.82, 0.66]]],
			B: [0.84, [[0, 0.47], [0, 0, 0], [0.94, 0], [0.94, 0.47], [0, 0.47]], [[0, 0.47], [1, 0.47], [1, 1], [0, 1, 0], [0, 0.47]]],
			C: [0.86, [[1, 0.28], [1, 0], [0, 0], [0, 1], [1, 1], [1, 0.72]]],
			D: [0.86, [[0, 0.5], [0, 0, 0], [1, 0], [1, 1], [0, 1, 0], [0, 0.5]]],
			E: [0.78, [[1, 0], [0, 0, 0], [0, 1, 0], [1, 1]], [[0, 0.49], [0.92, 0.49]]],
			F: [0.76, [[1, 0], [0, 0, 0], [0, 1]], [[0, 0.5], [0.9, 0.5]]],
			G: [0.88, [[1, 0.26], [1, 0], [0, 0], [0, 1], [1, 1], [1, 0.52, 0], [0.56, 0.52]]],
			H: [0.84, [[0, 0], [0, 1]], [[1, 0], [1, 1]], [[0, 0.49], [1, 0.49]]],
			I: [0.02, [[0, 0], [0, 1]]], L: [0.74, [[0, 0], [0, 1, 0], [1, 1]]],
			M: [1, [[0, 1], [0, 0, 0], [0.5, 0.8, 0], [1, 0, 0], [1, 1]]], N: [0.86, [[0, 1], [0, 0, 0], [1, 1, 0], [1, 0]]],
			P: [0.82, P], R: [0.84, P, [[0.55, 0.56], [1, 1]]],
			S: [0.84, [[1, 0.24], [1, 0], [0, 0], [0, 0.48], [1, 0.48], [1, 1], [0, 1], [0, 0.76]]],
			T: [0.84, [[0, 0], [1, 0]], [[0.5, 0], [0.5, 1]]], U: [0.86, [[0, 0], [0, 1], [1, 1], [1, 0]]],
			W: [1.25, [[0, 0], [0.25, 1, 0], [0.5, 0.08, 0], [0.75, 1, 0], [1, 0]]],
		};
	})(),

	// corners of a stroke made round
	soften(pts, r) {
		const out = [pts[0]], len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]), closed = pts.length > 3 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1];
		const round = (a, p, b) => {
			const la = len(a, p), lb = len(p, b), q = Math.min(p[2] === 0 ? 0 : r, la / 2, lb / 2);
			if (q <= 0) return [p];
			const s = [p[0] + (a[0] - p[0]) * q / la, p[1] + (a[1] - p[1]) * q / la], e = [p[0] + (b[0] - p[0]) * q / lb, p[1] + (b[1] - p[1]) * q / lb], arc = [];
			for (let i = 0; i <= 8; i++) { const t = i / 8, u = 1 - t; arc.push([u * u * s[0] + 2 * u * t * p[0] + t * t * e[0], u * u * s[1] + 2 * u * t * p[1] + t * t * e[1]]); }
			return arc;
		};
		for (let i = 1; i < pts.length - 1; i++) out.push(...round(pts[i - 1], pts[i], pts[i + 1]));
		if (closed) { const c = round(pts[pts.length - 2], pts[0], pts[1]); out[0] = c[c.length - 1]; out.push(...c); } else out.push(pts[pts.length - 1]);
		return out;
	},
	line(g, pts, t, col) {
		for (let i = 1; i < pts.length; i++) g.DrawLine(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], t, col);
		for (const p of pts) g.FillEllipse(p[0] - t / 2, p[1] - t / 2, t, t, col); // no notches where two pieces meet
	},
	// words centred on x, y; h = height of the capitals, pen = thickness, gap between letters, turn in degrees
	words(g, s, x, y, h, pen, col, k, { gap = 0.24, turn = 0, small = 0 } = {}) {
		const size = ch => ch === 'm' ? small || h : h, space = h * 0.62;
		let w = 0; for (const ch of s) w += ch === ' ' ? space : this.PEN[ch][0] * size(ch) + h * gap;
		w -= h * gap;
		const a = turn * Math.PI / 180, sn = Math.sin(a), cs = Math.cos(a);
		let at = -w / 2;
		for (const ch of s) {
			if (ch === ' ') { at += space; continue; }
			const [gw, ...strokes] = this.PEN[ch], z = size(ch);
			for (const st of strokes) {
				const pts = this.soften(st.map(p => [at + p[0] * gw * z, h / 2 - z + p[1] * z, p[2]]), z * 0.27);
				this.line(g, pts.map(([px0, py0]) => [(x + px0 * cs - py0 * sn) * k, (y + px0 * sn + py0 * cs) * k]), pen * k, col);
			}
			at += gw * z + h * gap;
		}
	},

	angle(db) {
		const A = this.WAY;
		if (!(db > A[0][0])) return A[0][1];
		for (let i = 1; i < A.length; i++) if (db <= A[i][0]) return A[i - 1][1] + (A[i][1] - A[i - 1][1]) * (db - A[i - 1][0]) / (A[i][0] - A[i - 1][0]);
		return A[A.length - 1][1];
	},
	arcY(x) { const { cx, top, r } = this.ARC; return top + r - Math.sqrt(r * r - (x - cx) * (x - cx)); },
	// where the needle at this angle crosses the scale
	cross(deg) { const t = Math.tan(deg * Math.PI / 180); let y = this.ARC.top; for (let i = 0; i < 6; i++) y = this.arcY(this.PIVOT[0] + (this.PIVOT[1] - y) * t); return [this.PIVOT[0] + (this.PIVOT[1] - y) * t, y]; },

	// the glass with its scale, w x h
	face(w, h) {
		const key = [w, h, this.panel].join('|');
		if (this.pic && this.pic.key === key) return this.pic.img;
		const Z = 3, BW = w * Z, BH = h * Z, k = BW / this.W, big = gdi.CreateImage(BW, BH), g = big.GetGraphics(), ink = rgb(...this.INK), mixc = (a, b, t) => rgb(...a.map((v, i) => Math.round(v + (b[i] - v) * t)));
		g.FillSolidRect(0, 0, BW, BH, this.panel);
		// the light: even in the middle, darker to both sides and a little at the top, corners rounded
		const r = 9 * k, half = BW / 2;
		for (let x = 0; x < BW; x += 2) {
			const u = Math.max(0, (Math.abs(x + 1 - half) / half - 0.58) / 0.42), d = Math.min(x + 1, BW - x - 1), cut = d < r ? r - Math.sqrt(r * r - (r - d) * (r - d)) : 0;
			g.FillSolidRect(x, cut, 2, BH - 2 * cut, mixc(this.GLASS, this.EDGE, u * u * (3 - 2 * u)));
		}
		const deep = BH * 0.16;
		for (let y = 0; y < deep; y += 2) { const cut = y < r ? r - Math.sqrt(r * r - (r - y) * (r - y)) : 0; g.FillSolidRect(cut, y, BW - 2 * cut, 2, rgb(0, 60, 150, Math.round(46 * Math.pow(1 - y / deep, 2)))); }
		g.SetSmoothingMode(4);
		// the scale: a thick line, open at every ten decibels
		const ends = [this.cross(this.WAY[0][1])[0], this.cross(45)[0]], gaps = this.WAY.slice(1, -1).map(a => this.cross(a[1])[0]);
		let from = ends[0];
		for (const to of [...gaps, ends[1]]) {
			const a = from === ends[0] ? from : from + 3.5, b = to === ends[1] ? to : to - 3.5, pts = [];
			for (let i = 0; i <= 14; i++) { const x = a + (b - a) * i / 14; pts.push([x * k, this.arcY(x) * k]); }
			for (let i = 1; i < pts.length; i++) g.DrawLine(pts[i - 1][0], pts[i - 1][1], pts[i][0] + (i < pts.length - 1 ? 3 : 0), pts[i][1] + (i < pts.length - 1 ? 3 * (pts[i][1] - pts[i - 1][1]) / (pts[i][0] - pts[i - 1][0]) : 0), 7 * k, ink); // (each piece a little over the next: no seams)
			from = to;
		}
		for (const [deg, by] of [[this.WAY[0][1], 21], [45, 17]]) { const [x, y] = this.cross(deg), a = deg * Math.PI / 180; g.DrawLine(x * k, y * k, (x + by * Math.sin(a)) * k, (y - by * Math.cos(a)) * k, 3 * k, ink); }
		const T = (...a) => this.words(g, a[0], a[1], a[2], a[3], a[4], ink, k, a[5]), full = w >= 300; // in a small window only what can be read
		for (const [s, x, y] of [['3.0m', 127, 96], ['30m', 229, 82], ['.30', 319, 77], ['3.0', 415, 79], ['30', 516, 86], ['300', 619, 100]]) T(s, x, y, 27, 3.2, { gap: 0.2, small: 11 });
		T('600', 690, 109, 12.5, 1.8, { turn: -45, gap: 0.2 });
		if (full) for (const [s, x, y] of [['-50', 161, 153], ['-40', 234, 142], ['-30', 315, 137], ['-20', 404, 138], ['-10', 486, 145], ['0', 598, 160]]) T(s, x, y, 17, 2.2);
		if (full) { T('WATTS', 364, 33, 12, 1.8); T('DECIBELS', 364, 184, 11.5, 1.8); }
		T('POWER OUTPUT', 367, 251, 21.5, 2.7, { gap: 0.3 });
		big.ReleaseGraphics(g);
		const img = big.Resize(w, h, 7);
		this.pic = { key, img };
		return img;
	},
	draw(gr, x, y, w, h, level) {
		gr.DrawImage(this.face(w, h), x, y, w, h, 0, 0, w, h);
		const k = w / this.W, a = this.angle(this.MIN + (this.MAX - this.MIN) * level) * Math.PI / 180, [px0, py0] = this.PIVOT, foot = this.H - 1, t = Math.tan(a);
		gr.SetSmoothingMode(4);
		gr.DrawLine(x + (px0 + (py0 - foot) * t) * k, y + foot * k, x + (px0 + this.NEEDLE * Math.sin(a)) * k, y + (py0 - this.NEEDLE * Math.cos(a)) * k, Math.max(1.4, 3 * k), rgb(...this.INK));
		gr.SetSmoothingMode(0);
	},

	// the panel: n meters beside each other, their names in green underneath
	plan(R, n) {
		const pad = px(12), gap = px(18), cap = px(24);
		let w = Math.floor((R.w - 2 * pad - gap * (n - 1)) / n), h = Math.round(w * this.H / this.W);
		if (h > R.h - pad - cap) { h = R.h - pad - cap; w = Math.round(h * this.W / this.H); }
		return { w, h, gap, pad, cap, W: 2 * pad + n * w + gap * (n - 1), H: pad + h + cap };
	},
	front(P, names) {
		const key = [P.W, P.H, names.join(), Theme.c.bg, Theme.c.line, this.panel].join('|');
		if (this.back && this.back.key === key) return this.back.img;
		const Z = 3, img = gdi.CreateImage(P.W, P.H), g = img.GetGraphics(), line = gdi.CreateImage(P.W * Z, P.cap * Z), l = line.GetGraphics(), k = Z * px(100) / 100;
		l.FillSolidRect(0, 0, P.W * Z, P.cap * Z, this.panel); l.SetSmoothingMode(4);
		names.forEach((s, i) => this.words(l, s, (P.pad + i * (P.w + P.gap) + P.w / 2) * Z / k, P.cap * Z / 2 / k, 9, 1.3, this.green, k, { gap: 0.34 }));
		line.ReleaseGraphics(l);
		g.FillSolidRect(0, 0, P.W, P.H, Theme.c.bg); g.SetSmoothingMode(4);
		g.FillRoundRect(0, 0, P.W - 1, P.H - 1, px(8), px(8), this.panel); g.DrawRoundRect(0, 0, P.W - 1, P.H - 1, px(8), px(8), 1, Theme.c.line);
		g.SetSmoothingMode(0);
		const cut = px(9); g.DrawImage(line.Resize(P.W, P.cap, 7), cut, P.pad + P.h, P.W - 2 * cut, P.cap - 2, cut, 0, P.W - 2 * cut, P.cap - 2);
		img.ReleaseGraphics(g);
		this.back = { key: key, img };
		return img;
	},
};

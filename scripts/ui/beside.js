'use strict';
// What stands beside the cover in the now playing view when it is not a record: a CD, a
// cassette or a reel of tape. A CD turns whole, with its rainbow, from positions drawn
// beforehand (ui/turntable.js). Of a tape only what moves is drawn again: hubs and packs. The tape winds from the
// left hub to the right one as the side plays, each at the speed its pack gives it.

const Beside = (() => {
	const P2 = Math.PI * 2, METAL = rgb(205, 208, 213), FAR = rgb(122, 126, 132), TAPE = rgb(64, 43, 34), TAPE_EDGE = rgb(112, 78, 60), DARK = rgb(18, 18, 21);
	const load = (xml, s) => { try { return gdi.LoadSVG(xml, s); } catch (e) { log('picture beside the cover failed:', e.message); return null; } };
	const svg = (body, defs = '', w = 64, h = 64) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><defs>${defs}</defs>${body}</svg>`;
	const css = v => { const [r, g, b] = toRGB(v); return `rgb(${r},${g},${b})`; };
	const put = (gr, im, x, y, w, h, deg = 0) => { if (im) gr.DrawImage(im, x, y, w, h, 0, 0, im.Width, im.Height, deg); };
	const back = rad => (360 - (rad * 360 / P2) % 360) % 360; // tape hubs turn anticlockwise

	// How far a pack has turned, for a tape running at v units a second. The pack grows (or
	// shrinks) evenly in area, so the angle follows from its size. from, to: radii at the
	// start and the end of a side of T seconds.
	const pack = (from, to, t, T) => Math.sqrt(Math.max(0, from * from + (to * to - from * from) * Math.max(0, Math.min(1, t / T))));
	const turned = (from, to, t, T, v) => 2 * v * T / (to * to - from * from) * (pack(from, to, t, T) - from);

	// ---------------------------------------------------------------- CD
	function makeCd(st, s) {
		const d = Math.round(s * 0.43), im = gdi.CreateImage(d, d), g = im.GetGraphics(), c = d / 2, u = s / 64, r = 12.35 * u, fs = Math.max(6, Math.round(1.5 * u)), f = gdi.Font('Segoe UI Semibold', fs), ink = rgb(58, 62, 70);
		g.SetSmoothingMode(4); g.SetTextRenderingHint(4); g.SetInterpolationMode(7);
		const at = (rr, a) => [c + rr * Math.cos(a), c + rr * Math.sin(a)];
		// the label and catalogue number round the ring, then a barcode opposite
		let a = -Math.PI * 0.95; const end = a + Math.PI * 1.15, say = [st.d && st.d.label, st.d && st.d.catno].filter(Boolean).join('   ').toUpperCase() || (st.d && st.d.album || '').toUpperCase(), box = fs * 2;
		for (const ch of say) {
			const w = (ch === ' ' ? fs * 0.3 : g.CalcTextWidth(ch, f)) + fs * 0.12, m = a + w / 2 / r;
			if (m > end) break;
			if (ch !== ' ') { const one = gdi.CreateImage(box, box), k = one.GetGraphics(); k.SetTextRenderingHint(4); k.DrawString(ch, f, ink, 0, 0, box, box, 0x11000000); one.ReleaseGraphics(k); const [x, y] = at(r, m); g.DrawImage(one, x - box / 2, y - box / 2, box, box, 0, 0, box, box, m * 360 / P2 + 90); }
			a += w / r;
		}
		const bits = '1011001110100101100011010111001'; for (let i = 0; i < bits.length; i++) if (bits[i] === '1') { const q = Math.PI * (0.36 + i * 0.011), [x0, y0] = at(r - 0.75 * u, q), [x1, y1] = at(r + 0.75 * u, q); g.DrawLine(x0, y0, x1, y1, Math.max(1, 0.2 * u), ink); }
		im.ReleaseGraphics(g);
		// the rainbow, twice: the same after half a turn
		const wedge = (r0, r1, from, to) => { const q = (rr, deg) => `${(32 + rr * Math.cos(deg * Math.PI / 180)).toFixed(2)} ${(32 + rr * Math.sin(deg * Math.PI / 180)).toFixed(2)}`; return `M${q(r1, from)}A${r1} ${r1} 0 0 1 ${q(r1, to)}L${q(r0, to)}A${r0} ${r0} 0 0 0 ${q(r0, from)}Z`; };
		const BOW = ['#ff6f91', '#ffb86b', '#ffe066', '#7dffb2', '#5ee7ff', '#6f9bff', '#b77bff'], one = BOW.map((col, i) => [2.2, 1.2, 0].map(m => `<path d="${wedge(13.6, 30.4, -28 + i * 8 - m * 2, -20 + i * 8 + m * 2)}" fill="${col}" fill-opacity="0.15"/>`).join('')).join('') + `<path d="${wedge(13.6, 30.4, -2, 5)}" fill="#fff" fill-opacity="0.35"/><path d="${wedge(13.6, 30.4, 74, 92)}" fill="#fff" fill-opacity="0.22"/>`;
		return { body: load(Media.bare(st.media), s), bow: load(svg(`<g>${one}</g><g transform="rotate(180 32 32)">${one}</g>`), s), ring: im, d };
	}
	function cd(gr, st, x, y, s, p, key) {
		const R = st.moveR, left = R.x - x, o = Math.round((s - p.d) / 2), T = Turntable.at(50, 2, R.w, s, p.d), bg = Theme.c.bg;
		const pic = Turntable.pic('disc', [key, R.w, bg].join('|'), T.i, R.w, s, bg, g => { put(g, p.body, -left, 0, s, s); put(g, p.bow, -left, 0, s, s, T.i * T.step); });
		const ring = Turntable.pic('label', key, T.at, p.d, p.d, undefined, g => put(g, p.ring, 0, 0, p.d, p.d, T.deg));
		put(gr, pic, R.x, y, R.w, s); put(gr, ring, x + o, y + o, p.d, p.d);
	}
	const cdMoves = (x, y, s) => ({ x, y, w: s, h: s });
	// the part of a picture inside r, one to one
	const blit = (gr, im, x, y, s, r) => { if (!im) return; const k = im.Width / s; gr.DrawImage(im, r.x, r.y, r.w, r.h, (r.x - x) * k, (r.y - y) * k, r.w * k, r.h * k); };

	// ---------------------------------------------------------------- reel
	// flange and rim stand still (they look the same all the way round); the pack, the three
	// arms between the windows and the hub are drawn over them
	const ARMS = [30, 150, 270], ARM = 33;
	function makeReel(st, s) {
		const ring = (r, col, w, o = 1) => `<circle cx="32" cy="32" r="${r}" fill="none" stroke="${col}" stroke-width="${w}" stroke-opacity="${o}"/>`;
		const body = svg(`<circle cx="32" cy="32" r="31.4" fill="${css(METAL)}" stroke="#7f838a" stroke-width="0.3"/><circle cx="32" cy="32" r="27" fill="${css(FAR)}"/>${ring(30.4, '#fff', 0.35, 0.55)}${ring(27.1, '#6d7178', 0.3)}`);
		let screws = '', slots = '';
		for (let k = 0; k < 6; k++) { const q = (k * 60 + 30) * Math.PI / 180; screws += `<circle cx="${32 + 11.2 * Math.cos(q)}" cy="${32 + 11.2 * Math.sin(q)}" r="0.7" fill="#eceef0" stroke="#7f838a" stroke-width="0.25"/>`; }
		for (let k = 0; k < 3; k++) slots += `<rect x="31" y="22.9" width="2" height="4.2" rx="0.6" fill="#5a5d64" transform="rotate(${k * 120} 32 32)"/>`;
		const hub = load(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="19 19 26 26"><circle cx="32" cy="32" r="12.8" fill="${css(METAL)}"/><circle cx="32" cy="32" r="9.4" fill="#17171a"/>${slots}<circle cx="32" cy="32" r="4.6" fill="#2c2d33"/><circle cx="32" cy="32" r="1.6" fill="#9a9ea5"/>${screws}</svg>`, Math.round(s * 26 / 64));
		return { body: load(body, s), hub, d: Math.round(s * 26 / 64) };
	}
	function reel(gr, st, x, y, s, p) {
		const u = s / 64, cx = x + s / 2, cy = y + s / 2, T = st.T, R = pack(23.6, 14.5, st.t, T) * u, a = turned(23.6, 14.5, st.t, T, 44) , deg = back(a);
		if (st.turning) blit(gr, p.body, x, y, s, st.moveR); else put(gr, p.body, x, y, s, s);
		gr.SetSmoothingMode(4);
		gr.FillEllipse(cx - R, cy - R, R * 2, R * 2, TAPE); gr.DrawEllipse(cx - R, cy - R, R * 2, R * 2, Math.max(1, 0.25 * u), TAPE_EDGE);
		const at = (r, q) => { const w = (q + deg) * Math.PI / 180; return [cx + r * u * Math.cos(w), cy + r * u * Math.sin(w)]; };
		ARMS.forEach((m, i) => {
			const pts = []; for (let k = 0; k <= 8; k++) pts.push(...at(27.3, m - ARM + ARM * k / 4)); pts.push(...at(11, m + ARM), ...at(11, m - ARM));
			gr.FillPolygon(METAL, 0, pts);
			for (const e of [-ARM, ARM]) { const [x0, y0] = at(12.6, m + e), [x1, y1] = at(27, m + e); gr.DrawLine(x0, y0, x1, y1, Math.max(1, 0.3 * u), rgb(120, 124, 131)); }
			if (!i) gr.FillPolygon(Theme.c.accent, 0, [...at(17.6, m - 15), ...at(23.4, m - 11.4), ...at(23.4, m + 11.4), ...at(17.6, m + 15)]);
		});
		gr.SetSmoothingMode(0); gr.SetInterpolationMode(st.turning ? 3 : 7); put(gr, p.hub, Math.round(cx - p.d / 2), Math.round(cy - p.d / 2), p.d, p.d, deg); gr.SetInterpolationMode(0);
	}
	const reelMoves = (x, y, s) => { const o = Math.floor(s * 4.4 / 64); return { x: x + o, y: y + o, w: s - o * 2, h: s - o * 2 }; };

	// ---------------------------------------------------------------- cassette (60 x 38)
	const HX = [17, 43], HY = 20.2, WIN = [10.4, 13.4, 39.2, 13.6], EMPTY = 5.6, FULL = 13.4;
	function makeTape(st, w) {
		const h = Math.round(w * 38 / 60), c = Theme.c, u = w / 60, ink = css(c.onAccent), acc = css(c.accent);
		let screws = ''; for (const [x, y] of [[2.6, 2.8], [57.4, 2.8], [2.6, 35.2], [57.4, 35.2]]) screws += `<circle cx="${x}" cy="${y}" r="0.8" fill="#8a8a94"/><path d="M${x - 0.5} ${y}h1" stroke="#33333a" stroke-width="0.25"/>`;
		const im = load(svg(`<rect x="0.3" y="0.3" width="59.4" height="37.4" rx="2.4" fill="url(#sh)" stroke="#5c5c68" stroke-width="0.4"/>
			<rect x="4.6" y="2.6" width="50.8" height="26.6" rx="1.3" fill="#f1ece0"/>
			<path d="M4.6 10.6H55.4V3.9A1.3 1.3 0 0 0 54.1 2.6H5.9A1.3 1.3 0 0 0 4.6 3.9Z" fill="${acc}"/><rect x="4.6" y="11.2" width="50.8" height="0.5" fill="${acc}"/>
			<rect x="${WIN[0]}" y="${WIN[1]}" width="${WIN[2]}" height="${WIN[3]}" rx="0.9" fill="#101013"/>
			<path d="M11.6 37.7L14.4 30.6H45.6L48.4 37.7Z" fill="#292930" stroke="#5c5c68" stroke-width="0.35"/>
			<circle cx="17.4" cy="34.6" r="1.1" fill="#0a0a0c"/><circle cx="42.6" cy="34.6" r="1.1" fill="#0a0a0c"/><rect x="21.6" y="33.2" width="3" height="2.8" fill="#0a0a0c"/><rect x="35.4" y="33.2" width="3" height="2.8" fill="#0a0a0c"/><circle cx="30" cy="33.6" r="0.8" fill="#8a8a94"/>${screws}`,
			`<linearGradient id="sh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#383840"/><stop offset="1" stop-color="#1c1c21"/></linearGradient>`, 60, 60), w);
		// what is on it, written on the label: the side, the album and the catalogue number
		const pic = gdi.CreateImage(w, h), g = pic.GetGraphics(), side = st.side && /side\s+(\w{1,2})$/i.exec(st.side.name || ''), tf = st.fontOf(Math.max(7, Math.round(3.6 * u))), sf = st.fontOf(Math.max(6, Math.round(2.5 * u)), false);
		put(g, im, 0, 0, w, w); g.SetTextRenderingHint(4);
		const lx = 9.6 * u, cat = (st.d && st.d.catno) || '', cw = cat ? Math.min(20 * u, g.CalcTextWidth(cat, sf) * 1.08 + 2 * u) : 0, sw = side ? g.CalcTextWidth(side[1].toUpperCase(), tf) + 2 * u : 0;
		if (side) g.DrawString(side[1].toUpperCase(), tf, c.onAccent, lx, 2.6 * u, sw, 8 * u, 0x01000000 | 0x1000);
		// one line, cut short with dots
		g.DrawString((st.d && st.d.album) || '', sf, c.onAccent, lx + sw, 2.6 * u, 43.4 * u - sw - cw, 8 * u, 0x01301000);
		if (cat) g.DrawString(cat, sf, c.onAccent, 54 * u - cw, 2.6 * u, cw, 8 * u, 0x21301000);
		pic.ReleaseGraphics(g);
		let teeth = ''; for (let k = 0; k < 6; k++) teeth += `<rect x="7.45" y="4.7" width="1.1" height="1.5" fill="#f4f4f6" transform="rotate(${k * 60} 8 8)"/>`;
		const hub = load(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7.6" fill="#f4f4f6"/><circle cx="8" cy="8" r="4" fill="#0c0c0e"/>${teeth}<rect x="7.3" y="0.6" width="1.4" height="1.9" rx="0.4" fill="#a9a9b2"/></svg>`, Math.round(9 * u));
		return { pic, hub, h, hd: Math.round(9 * u), w };
	}
	function tape(gr, st, x, y, w, p) {
		const u = w / 60, T = st.T, W = tapeMoves(x, y, w), v = 28.5; // 4.76 cm a second
		if (st.turning) gr.DrawImage(p.pic, W.x, W.y, W.w, W.h, W.x - x, W.y - y, W.w, W.h); else put(gr, p.pic, x, y, w, p.h);
		const packs = [[EMPTY + (FULL - EMPTY), EMPTY], [EMPTY, FULL]], q = Math.round(0.35 * u);
		gr.PushClip(W.x + q, W.y + q, W.w - q * 2, W.h - q * 2); gr.SetSmoothingMode(4);
		packs.forEach(([from, to], i) => { const r = pack(from, to, st.t, T) * u, cx = x + HX[i] * u, cy = y + HY * u; gr.FillEllipse(cx - r, cy - r, r * 2, r * 2, TAPE); gr.DrawEllipse(cx - r, cy - r, r * 2, r * 2, Math.max(1, 0.25 * u), TAPE_EDGE); });
		gr.SetSmoothingMode(0); gr.SetInterpolationMode(st.turning ? 3 : 7);
		packs.forEach(([from, to], i) => put(gr, p.hub, Math.round(x + HX[i] * u - p.hd / 2), Math.round(y + HY * u - p.hd / 2), p.hd, p.hd, back(turned(from, to, st.t, T, v))));
		gr.SetInterpolationMode(0); gr.PopClip();
	}
	const tapeMoves = (x, y, w) => { const u = w / 60; return { x: x + Math.round(WIN[0] * u), y: y + Math.round(WIN[1] * u), w: Math.round(WIN[2] * u), h: Math.round(WIN[3] * u) }; };

	const KIND = { cd: [makeCd, cd, cdMoves], sacd: [makeCd, cd, cdMoves], video: [makeCd, cd, cdMoves], reel: [makeReel, reel, reelMoves], cassette: [makeTape, tape, tapeMoves] };
	let made = null;
	return {
		has: kind => !!KIND[kind], pack, turned,
		// st: what is on (media, d, side, playing, t and T: seconds into the side, and its length), turning: only the part that moves.
		// Returns the rectangle that moves.
		draw(gr, st, a, peek, turning) {
			const K = KIND[st.media], flat = st.media === 'cassette', s = Math.round(a.w * (flat ? 0.75 : 0.968)), h = flat ? Math.round(s * 38 / 60) : s, x = a.x + a.w + peek - s, y = a.y + Math.round((a.h - h) / 2);
			const key = [st.media, s, st.d && st.d.album, st.d && st.d.label, st.d && st.d.catno, st.side && st.side.name, Theme.c.accent, Theme.c.onAccent].join('|');
			if (!made || made.key !== key) made = { key, p: K[0](st, s) };
			const m = K[2](x, y, s), left = Math.max(m.x, a.x + a.w), move = { x: left, y: m.y, w: Math.max(1, m.x + m.w - left), h: m.h }, all = { x: a.x + a.w, y: a.y, w: peek + 1, h: a.h }, clip = turning ? move : all;
			st.turning = turning; st.moveR = move;
			gr.PushClip(clip.x, clip.y, clip.w, clip.h);
			if (turning && K[0] !== makeCd) gr.FillSolidRect(clip.x, clip.y, clip.w, clip.h, Theme.c.bg);
			K[1](gr, st, x, y, s, made.p, key);
			gr.PopClip();
			return move;
		},
	};
})();

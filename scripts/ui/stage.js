'use strict';
// The now playing view: everything beside the rail for what is playing. The cover with its record beside
// it (or its CD, cassette or reel: ui/beside.js), level meters, what comes next, and the waveform of the whole side. Opened from the player
// bar, the rail, N or Ctrl+J; another screen on the rail takes its place. It is a player bar of its own (ui/nowplaying.js) that is only
// drawn larger, so seeking, the side and the end of a side work the same.
// Movement follows Settings, Look. Each moving thing redraws only its own square.

const STAGE_METERS = [['vu', 'VU'], ['peak', 'Peak'], ['spectrum', 'Spectrum'], ['off', 'Off']];
// line, record, meters (ms). Windows rounds a timer up to its own ticks of 15.6 ms: 30 gives 32 steps a second, 33 only 21
const STAGE_PACE = { fluid: [30, 30, 30], balanced: [90, 60, 60], light: [0, 0, 90] };
const TF_STAGE = fb.TitleFormat('[%title%]$char(1)[%artist%]$char(1)[%album%]$char(1)[%date%]$char(1)[$if2(%discogs_label%,%label%)]$char(1)[$if2(%discogs_catalog%,%catalognumber%)]$char(1)' + TAG.POS + '$char(1)[%totaltracks%]$char(1)$if2(%discogs_format%,%media%)');
// where the needle stands for a level in VU: evenly by voltage, as on a real meter
const vuPlace = vu => (Math.pow(10, vu / 20) / 1.4125 - 0.0708) / (1 - 0.0708);

class Stage extends NowPlayingBar {
	constructor(app) { super(app); this.open = false; this.d = null; this.big = null; this.bigKey = ''; this.fonts = new Map(); this.meters = null; this.parts = {}; }

	get ground() { return Theme.c.bg; }
	get wholeSide() { return !!(this.waveR && this.side); } // here always the whole side, when there is one
	wantWaves(h) { const s = this.side; Waveforms.want(!h ? [] : s ? [h, ...s.tracks.slice(s.me + 1).map(t => t.h), ...s.tracks.slice(0, s.me).map(t => t.h)] : [h]); }

	show() { this.open = true; this.hover = ''; this.app.tooltip(''); this.app.np.motion(); this.app.rail(); this.place(); this.refresh(); this.app.repaint(); }
	hide() {
		if (!this.open) return;
		this.open = false; this.drag = ''; this.meters = null; this.motion(); this.app.tooltip(''); Turntable.clear();
		this.app.rail(); this.app.np.refresh(); this.app.np.motion(); this.app.repaint();
	}
	// beside the rail, under the title bar; console style: between the bars at the top and bottom
	place() { const a = this.app, x = gu(10), e = Theme.c.style === 'console' ? px(14) : 0, y = (a.title.visible() ? gu(4) : 0) + e; this.layout(x, y, Math.max(1, a.w - x), Math.max(1, a.h - y - e)); }
	font(size, bold = true) { const n = (bold ? Theme.f.title : Theme.f.body).Name, k = n + size + bold; if (!this.fonts.has(k)) this.fonts.set(k, gdi.Font(n, size, bold ? Theme.f.title.Style : 0)); return this.fonts.get(k); }

	refresh() {
		if (!this.open) return;
		const now = fb.GetNowPlaying(), flip = !now && Flip.waiting, h = now || (flip && flip.last);
		if (h) {
			const [title, artist, album, year, label, catno, pos, total, fmt] = (now ? TF_STAGE.Eval() : TF_STAGE.EvalWithMetadb(h)).split('\x01');
			this.d = { title: title || h.Path.split('\\').pop(), artist: Names.strip(artist), album, year, label: splitLabels(Names.plainLabels(label))[0] || '', catno: splitLabels(catno)[0] || '', pos: pos === '?' ? '' : pos, total: parseInt(total, 10) || 0 };
			this.format = fmt === '?' ? '' : fmt; this.media = Media.kindOf(this.format);
		} else { this.d = null; this.media = ''; }
		this.title = this.d ? this.d.title : '';
		this.readSide(now);
		this.next = this.coming();
		const key = h ? h.Path + '|' + h.SubSong : '';
		if (key !== this.bigKey) {
			this.bigKey = key;
			if (!h) this.big = null;
			else utils.GetAlbumArtAsyncV2(window.ID, h, 0, false).then(res => { if (this.bigKey !== key) return; this.big = (res && res.image) || null; this.fit = null; this.app.repaint(); }).catch(() => {});
		}
		this.layout(this.rect.x, this.rect.y, this.rect.w, this.rect.h);
		this.motion();
		this.app.repaint();
	}
	// the two tracks after this one: the queue first, then the playlist in order
	coming() {
		try {
			const out = [], q = plman.GetPlaybackQueueHandles(), loc = plman.GetPlayingItemLocation(), say = h => { const [pos, , title] = TF_NP_SIDE.EvalWithMetadb(h).split('\x01'); return { pos: sideOf(pos) ? pos : '', title }; };
			for (let i = 0; q && i < q.Count && out.length < 2; i++) out.push(say(q[i]));
			const order = plman.PlaybackOrder;
			if (order > 1 || !loc || !loc.IsValid) return out;
			const hs = plman.GetPlaylistItems(loc.PlaylistIndex);
			for (let i = loc.PlaylistItemIndex + 1; out.length < 2 && i < hs.Count; i++) out.push({ i, ...say(hs[i]) });
			return out;
		} catch (e) { return []; }
	}

	layout(x, y, w, h) {
		this.rect = { x, y, w, h };
		const m = w > gu(120) ? gu(5) : gu(3), tight = h < gu(70);
		this.meterR = { x: x + w - m - gu(17), y: y + gu(2), w: gu(17), h: gu(4) };
		// controls along the bottom, the waveform above them
		const cy = y + h - gu(tight ? 8 : 8.5), bs = gu(7), mid = x + Math.floor(w / 2);
		this.btn = {
			prev: { x: mid - gu(3.5) - gu(8), y: cy + gu(1), w: gu(5), h: gu(5), icon: ICON.prev, tip: 'Previous' },
			play: { x: mid - gu(3.5), y: cy, w: bs, h: bs, icon: null, tip: 'Play / pause' },
			next: { x: mid + gu(3.5) + gu(3), y: cy + gu(1), w: gu(5), h: gu(5), icon: ICON.next, tip: 'Next' },
		};
		this.timeL = { x: x + m, y: cy + gu(1.5), w: gu(20), h: gu(3) }; this.timeR = { x: x + w - m - gu(20), y: cy + gu(1.5), w: gu(20), h: gu(3) };
		const wh = Math.max(gu(6), Math.min(gu(20), Math.round(h * 0.155))) + px(15);
		this.waveR = this.seek = { x: x + m, y: cy - gu(1.5) - wh, w: Math.max(px(100), w - m * 2), h: wh };
		// the cover and its record on the left, the words on the right
		const top = y + gu(tight ? 7 : 9), room = this.waveR.y - gu(tight ? 2 : 4) - top, gap = gu(w > gu(150) ? 8 : 4);
		const round = /^(vinyl|shellac)$/.test(this.media || '') || Beside.has(this.media), words = Math.min(gu(100), Math.max(gu(30), Math.floor(w * 0.4)));
		const peekOf = s => (round ? Math.round(s * 0.645) : 0);
		let cs = Math.max(gu(8), Math.min(room, gu(78)));
		while (cs > gu(8) && m * 2 + cs + peekOf(cs) * (w > gu(150) ? 1 : 0.4) + gap + words > w) cs -= gu(1);
		const peek = Math.min(peekOf(cs), Math.max(0, w - m * 2 - cs - gap - words)), all = cs + peek + gap + words, x0 = x + m + Math.max(0, Math.floor((w - m * 2 - all) / 2));
		this.artR = { x: x0, y: top + Math.floor((room - cs) / 2), w: cs, h: cs };
		this.peek = peek; this.round = round && peek > cs * 0.2;
		this.wordsR = { x: x0 + cs + peek + gap, y: top, w: words, h: room };
		this.coverR = this.artR; this.vol = { x: -1000, y: -1000, w: 1, h: 1 }; this.volIcon = this.mediaR = this.textR = { x: -1000, y: -1000, w: 1, h: 1 };
	}

	// ------------------------------------------------------------ the record
	// What turns: the label, and the glints the music leaves in the grooves (they lie in curved
	// spokes, as a steady beat leaves them on a real record). The grooves look the same all the way round and the light
	// stays where it is, so those stand still. The bands lie where the side's tracks end.
	disc(size) {
		const S = this.side, key = [this.media, size, S ? S.name + S.len + S.tracks.length : '', Theme.c.accent, Theme.c.onAccent].join('|');
		if (this.discKey === key) return this.pic;
		this.discKey = key;
		const svg = (body, defs = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs>${defs}</defs>${body}</svg>`, load = (xml, s) => { try { return gdi.LoadSVG(xml, s); } catch (e) { log('record picture failed:', e.message); return null; } };
		const lr = this.media === 'shellac' ? 39 : 36, rgbOf = v => { const [r, g, b] = toRGB(v); return `rgb(${r},${g},${b})`; }, ink = rgbOf(Theme.c.onAccent), paper = rgbOf(Theme.c.accent);
		let g = '';
		for (let r = 95; r > lr + 5; r -= 1.6) g += `<circle cx="100" cy="100" r="${r.toFixed(1)}" fill="none" stroke="#fff" stroke-opacity="0.045" stroke-width="0.5"/>`;
		const bands = S && S.tracks.length > 1 ? S.tracks.slice(1).map(t => t.from / S.len) : [0.27, 0.52, 0.77];
		for (const b of bands) g += `<circle cx="100" cy="100" r="${(95 - b * (95 - lr - 7)).toFixed(1)}" fill="none" stroke="#000" stroke-width="1.5"/><circle cx="100" cy="100" r="${(95 - b * (95 - lr - 7)).toFixed(1)}" fill="none" stroke="#fff" stroke-opacity="0.17" stroke-width="0.7"/>`;
		const wedge = (a, b, o) => { const p = (r, d) => `${(100 + r * Math.cos(d * Math.PI / 180)).toFixed(2)} ${(100 + r * Math.sin(d * Math.PI / 180)).toFixed(2)}`; return `<path d="M${p(lr, a)} L${p(96, a)} A96 96 0 0 1 ${p(96, b)} L${p(lr, b)} A${lr} ${lr} 0 0 0 ${p(lr, a)}Z" fill="#fff" fill-opacity="${o}"/>`; };
		const body = svg(`<circle cx="100" cy="100" r="98.5" fill="#0c0c0e" stroke="#45454d" stroke-width="0.8"/>${g}${wedge(-62, -26, 0.05)}${wedge(-54, -34, 0.05)}${wedge(118, 154, 0.04)}`);
		const lb = Math.round(size * lr / 100), label = svg(`<circle cx="100" cy="100" r="98" fill="${paper}"/><circle cx="100" cy="100" r="90" fill="none" stroke="${ink}" stroke-opacity="0.35" stroke-width="1.5"/>
			<rect x="62" y="34" width="76" height="13" rx="2" fill="${ink}" fill-opacity="0.8"/><rect x="28" y="92" width="34" height="5" fill="${ink}" fill-opacity="0.5"/><rect x="28" y="102" width="24" height="5" fill="${ink}" fill-opacity="0.35"/>
			<rect x="138" y="92" width="34" height="5" fill="${ink}" fill-opacity="0.5"/><rect x="50" y="138" width="100" height="5" fill="${ink}" fill-opacity="0.55"/><rect x="62" y="149" width="76" height="5" fill="${ink}" fill-opacity="0.4"/>
			<circle cx="100" cy="100" r="11" fill="#0c0c0e"/>`);
		// the glints: thin arcs that fade at both ends, a quarter of the way round and then the same again
		let seed = 7, arcs = ''; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
		const arc = (r, a, b, w, o) => { const p = d => `${(100 + r * Math.cos(d * Math.PI / 180)).toFixed(2)} ${(100 + r * Math.sin(d * Math.PI / 180)).toFixed(2)}`; arcs += `<path d="M${p(a)}A${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${p(b)}" fill="none" stroke="#fff" stroke-opacity="${o.toFixed(3)}" stroke-width="${w.toFixed(2)}"/>`; };
		for (const [at, wide, o] of [[8, 13, 0.2], [52, 8, 0.12]]) for (let r = lr + 6; r < 94.5; r += 1.15) { const mid = at + (r - lr) * 0.42 + rnd() * 6, half = wide * (0.6 + rnd() * 0.8), v = o * (0.4 + rnd()); for (const k of [1, 0.8, 0.6, 0.4, 0.2]) arc(r, mid - half * k, mid + half * k, 0.75, v / 5); }
		const glint = svg([0, 90, 180, 270].map(q => `<g transform="rotate(${q} 100 100)">${arcs}</g>`).join(''));
		return (this.pic = { key, body: load(body, size), label: load(label, lb), glint: load(glint, size), lb });
	}
	rpm() { return this.media === 'shellac' ? 78 : /45 ?rpm/i.test(this.format) ? 45 : 33.333; }
	// what shows of the record beside the cover, which is also what moves (labelR)
	paintDisc(gr, turning = false) {
		if (!this.round) return;
		const a = this.artR;
		if (Beside.has(this.media)) { this.labelR = Beside.draw(gr, { media: this.media, d: this.d, side: this.side, playing: fb.IsPlaying, fontOf: (size, bold) => this.font(size, bold), ...this.winding() }, a, this.peek, turning); return; }
		const s = Math.round(a.w * 0.968), w = this.peek, y = a.y + Math.round((a.h - s) / 2), left = s - w; // left: how much of the disc is behind the cover
		const p = this.disc(s), o = Math.round((s - p.lb) / 2), T = Turntable.at(this.rpm(), 4, w, s, p.lb);
		const pic = Turntable.pic('disc', [p.key, w, Theme.c.bg].join('|'), T.i, w, s, Theme.c.bg, g => { if (p.body) g.DrawImage(p.body, -left, 0, s, s, 0, 0, p.body.Width, p.body.Height); if (p.glint) g.DrawImage(p.glint, -left, 0, s, s, 0, 0, p.glint.Width, p.glint.Height, T.i * T.step); });
		const label = p.label && Turntable.pic('label', p.key, T.at, p.lb, p.lb, undefined, g => g.DrawImage(p.label, 0, 0, p.lb, p.lb, 0, 0, p.label.Width, p.label.Height, T.deg));
		this.labelR = { x: a.x + a.w, y, w, h: s };
		gr.PushClip(a.x + a.w, y, w, s);
		gr.DrawImage(pic, a.x + a.w, y, w, s, 0, 0, w, s);
		if (label) gr.DrawImage(label, a.x + a.w - left + o, y + o, p.lb, p.lb, 0, 0, p.lb, p.lb);
		gr.PopClip();
	}
	// seconds into the side and its length: the side when its tracks are known, else the whole
	// release by track number, else this track
	winding() {
		const S = this.side, len = fb.IsPlaying ? fb.PlaybackLength : 0, t = fb.IsPlaying ? this.smooth : 0, n = this.d ? parseInt(this.d.pos, 10) || 0 : 0, total = this.d ? this.d.total : 0;
		if (S && S.len > 0) return { t: fb.IsPlaying ? S.tracks[S.me].from + t : 0, T: S.len };
		if (len > 0 && n > 0 && n <= total) return { t: (n - 1) * len + t, T: total * len };
		return { t, T: len > 0 ? len : 2700 };
	}

	// ------------------------------------------------------------ meters
	get meter() { const v = Settings.get('stage.meters'); return STAGE_METERS.some(([k]) => k === v) ? v : 'vu'; }
	pace() { return Settings.get('motion.reduce') ? [0, 0, 0] : STAGE_PACE[Settings.get('motion.level')] || STAGE_PACE.fluid; }
	get lit() { return Settings.get('stage.vuStyle') === 'watts'; } // the lit blue meters (ui/wattmeter.js)
	makeMeters() {
		const c = Theme.c, mono = vis.AudioFormat && vis.AudioFormat.ChannelCount === 1, key = [this.meter, mono, this.lit, c.accent, c.bg, c.style].join('|');
		if (this.meters && this.meters.key === key) return this.meters;
		const lit = this.lit, names = mono ? [['mix', 'Mono']] : [['left', 'Left'], ['right', 'Right']], argb = v => v >>> 0, ranges = to => [{ to: to - 3, color: argb(c.accent) }, { to, color: argb(rgb(231, 92, 72)) }], list = [];
		try {
			if (this.meter === 'vu') for (const [ch, name] of names) { const m = { name, at: 0 }; m.v = vis.Create(3, lit ? { channel: ch, referenceDbfs: 0, minVu: WattMeter.MIN, maxVu: WattMeter.MAX } : { channel: ch, referenceDbfs: -14, minVu: -20, maxVu: 3 }, (gr, x, y, w, h, data) => { m.at = data.levels[0]; if (lit) WattMeter.draw(gr, x, y, w, h, m.at); else this.needle(gr, x, y, w, h, m.at); }); list.push(m); }
			if (this.meter === 'peak') for (const [ch, name] of names) list.push({ name, v: vis.Create(2, { channel: ch, minDb: -60, maxDb: 0, releaseMs: 200, peakHoldMs: 700 }, { ranges: ranges(0), segmentSize: Math.max(2, px(6)), segmentGap: Math.max(1, px(2)), colorMode: 'discrete', peakColor: argb(c.text), showPeak: true, showClip: false }) });
			if (this.meter === 'spectrum') list.push({ name: '', v: vis.Create(1, null, { ranges: [{ to: 0, color: argb(c.accent) }], colorMode: 'discrete', peakColor: argb(c.dim) }) });
		} catch (e) { log('meters unavailable:', e.message); }
		return (this.meters = { key, list });
	}
	// a meter's face: the scale and its marks, drawn once
	face(w, h) {
		const c = Theme.c, key = [w, h, c.raised, c.text, c.accent, c.bg].join('|');
		if (this.facePic && this.facePic.key === key) return this.facePic;
		const img = gdi.CreateImage(w, h), g = img.GetGraphics(), G = this.dial(w, h), hot = rgb(231, 92, 72), f = this.font(Math.max(px(10), Math.round(h * 0.075)), false);
		g.FillSolidRect(0, 0, w, h, c.bg); g.SetSmoothingMode(4);
		g.FillRoundRect(0, 0, w - 1, h - 1, px(9), px(9), c.raised);
		g.DrawRoundRect(0, 0, w - 1, h - 1, px(9), px(9), 1, c.line);
		const pt = (p, r) => { const a = (p - 0.5) * 2 * G.span; return [G.cx + r * Math.sin(a), G.cy - r * Math.cos(a)]; };
		const arc = (from, to, t, col) => { let [x0, y0] = pt(from, G.r); for (let i = 1; i <= 24; i++) { const [x1, y1] = pt(from + (to - from) * i / 24, G.r); g.DrawLine(x0, y0, x1, y1, t, col); x0 = x1; y0 = y1; } };
		arc(0, vuPlace(0), px(2), c.accent); arc(vuPlace(0), 1, px(4), hot);
		g.SetTextRenderingHint(4);
		for (const vu of [-20, -10, -7, -5, -3, 0, 3]) {
			const p = vuPlace(vu), [x0, y0] = pt(p, G.r), [x1, y1] = pt(p, G.r + h * 0.05), [tx, ty] = pt(p, G.r + h * 0.115), s = String(Math.abs(vu));
			g.DrawLine(x0, y0, x1, y1, px(2), vu < 0 ? c.accent : hot);
			g.DrawString(s, f, vu < 0 ? c.dim : hot, tx - gu(3), ty - gu(1.5), gu(6), gu(3), 0x11000000);
		}
		g.DrawString('VU', f, c.faint, G.cx - gu(3), h * 0.66 - gu(1.5), gu(6), gu(3), 0x11000000);
		img.ReleaseGraphics(g);
		return (this.facePic = { key, img });
	}
	dial(w, h) { const r = Math.min(h * 0.68, w * 0.62); return { cx: w / 2, cy: h * 0.27 + r, r, span: Math.min(0.82, Math.asin(Math.min(0.95, w * 0.39 / r))) }; }
	needle(gr, x, y, w, h, level) {
		const pic = this.face(w, h), G = this.dial(w, h), a = (Math.max(0, Math.min(1, vuPlace(-20 + 23 * level))) - 0.5) * 2 * G.span, foot = h * 0.90;
		gr.DrawImage(pic.img, x, y, w, h, 0, 0, w, h);
		const len = G.r * 1.03, k = (G.cy - foot) / Math.cos(a); // the needle starts at the line under the scale
		gr.SetSmoothingMode(4);
		gr.DrawLine(x + G.cx + k * Math.sin(a), y + foot, x + G.cx + len * Math.sin(a), y + G.cy - len * Math.cos(a), Math.max(1.5, px(2)), Theme.c.text);
		gr.SetSmoothingMode(0);
	}
	paintMeters(gr) {
		const c = Theme.c, f = Theme.f, R = this.metersR;
		if (!R) return;
		const M = this.makeMeters().list, n = M.length, still = !fb.IsPlaying;
		gr.FillSolidRect(R.x, R.y, R.w, R.h, c.bg);
		if (!n) return;
		if (this.meter === 'vu' && this.lit) {
			const P = WattMeter.plan(R, n);
			gr.DrawImage(WattMeter.front(P, M.map(m => m.name.toUpperCase())), R.x, R.y, P.W, P.H, 0, 0, P.W, P.H);
			M.forEach((m, i) => { const x = R.x + P.pad + i * (P.w + P.gap), y = R.y + P.pad; m.at = -1; if (!still) m.v.Draw(gr, x, y, P.w, P.h); if (m.at === -1) WattMeter.draw(gr, x, y, P.w, P.h, 0); });
		} else if (this.meter === 'vu') {
			const gap = gu(2.5), w = Math.min(Math.floor((R.w - gap * (n - 1)) / n), Math.round(R.h * 1.8)), h = Math.min(R.h, Math.round(w * 0.56));
			M.forEach((m, i) => { const x = R.x + i * (w + gap); if (still) this.needle(gr, x, R.y, w, h, 0); else { m.at = -1; m.v.Draw(gr, x, R.y, w, h); if (m.at === -1) this.needle(gr, x, R.y, w, h, 0); } txt(gr, m.name, f.small, c.faint, x + gu(1.5), R.y + h - gu(3), gu(10), gu(2.5)); });
		} else {
			if (this.meter === 'peak') { const bh = Math.min(gu(3), Math.floor(R.h / (n * 2))); M.forEach((m, i) => { const y = R.y + i * (bh + gu(2.5)); txt(gr, m.name, f.small, c.faint, R.x, y, gu(6), bh); gr.FillSolidRect(R.x + gu(6), y, R.w - gu(6), bh, c.raised); if (!still) m.v.Draw(gr, R.x + gu(6), y, R.w - gu(6), bh); }); }
			else if (!still) M[0].v.Draw(gr, R.x, R.y, R.w, R.h);
		}
	}
	meterMenu() {
		const m = new SkinMenu(), now = this.meter;
		STAGE_METERS.forEach(([v, name], i) => m.AppendMenuItem(v === now ? 0x8 : 0, i + 1, name));
		const pace = Settings.get('motion.reduce') ? 'still' : Settings.get('motion.level'), MOVE = [['fluid', 'Fluid'], ['balanced', 'Balanced'], ['light', 'Light'], ['still', 'Still']], sub = new SkinMenu();
		MOVE.forEach(([v, name], i) => sub.AppendMenuItem(v === pace ? 0x8 : 0, 101 + i, name));
		const LOOKS = [['theme', 'Theme'], ['watts', 'Blue glass, watts']], look = new SkinMenu();
		LOOKS.forEach(([v, name], i) => look.AppendMenuItem((v === 'watts') === this.lit ? 0x8 : 0, 201 + i, name));
		m.AppendMenuSeparator(); if (now === 'vu') look.AppendTo(m, 0, 'VU style'); sub.AppendTo(m, 0, 'Movement');
		m.Track(this.meterR.x, this.meterR.y + this.meterR.h, id => { if (id > 200) { Settings.set('stage.vuStyle', LOOKS[id - 201][0]); this.meters = null; this.app.repaint(); } else if (id > 100) this.setMove(MOVE[id - 101][0]); else if (id > 0) { Settings.set('stage.meters', STAGE_METERS[id - 1][0]); this.meters = null; this.motion(); this.app.repaint(); } });
	}

	// ------------------------------------------------------------ movement
	// One clock for all of it. What is due is asked for together, and paint() then draws only those.
	motion() {
		const [line, spin, met] = this.pace(), on = this.open && fb.IsPlaying && !fb.IsPaused && !this.app.small, ms = on ? Math.min(...[line, spin, met].filter(Boolean), 1000) : 0;
		if (this.clock && (this.clock.ms !== ms)) { window.ClearInterval(this.clock.id); this.clock = null; }
		if (on && ms < 1000 && !this.clock) { this.last = { line: 0, spin: 0, met: 0 }; this.clock = { ms, id: window.SetInterval(() => this.step(), ms) }; }
		if (!on) this.beat = null;
	}
	// once a second: the time, and the line when it does not glide
	second() { this.app.repaintRect(this.timeL); if (!this.pace()[0]) this.app.repaintRect(this.waveR); }
	step() {
		if (!this.open || Paint.overlay() || this.drag) return;
		const [line, spin, met] = this.pace(), now = Date.now(), L = this.last, due = (k, ms) => ms && now - L[k] >= ms - 8 && (L[k] = now), R = [];
		const only = {};
		if (due('line', line) && fb.PlaybackLength > 0) {
			const s = this.waveR, at = this.cutAt(this.pieces(), fb.PlaybackLength, this.smooth), was = this.cut === undefined ? at : this.cut;
			if (Math.abs(at - was) >= 0.1) { const a = Math.floor(Math.min(at, was)), b = Math.ceil(Math.max(at, was)); if (b - a < px(60)) { only.line = 1; R.push({ x: s.x + a - 1, y: s.y, w: b - a + px(2) + 2, h: s.h }); } else { this.app.repaintRect(this.rect); return; } }
		}
		if (due('spin', spin) && this.round && this.labelR) { only.spin = 1; Turntable.step(); R.push(this.labelR); }
		if (due('met', met) && this.metersR && this.meter !== 'off') { only.met = 1; R.push(this.metersR); }
		if (!R.length) return;
		const fresh = !Paint.area; // nothing else is waiting to be drawn
		for (const r of R) window.RepaintRect(r.x, r.y, r.w, r.h);
		this.only = fresh ? { ...only, area: { ...Paint.area } } : null;
	}

	// ------------------------------------------------------------ paint
	paint(gr) {
		const c = Theme.c, o = this.only, k = Paint.clip; this.only = null;
		gr.SetTextRenderingHint(5);
		if (o && k && gr === Paint.clipGr && k.x === o.area.x && k.y === o.area.y && k.w === o.area.w && k.h === o.area.h) {
			Paint.clip = null; // several small squares, not the one large area around them
			if (o.spin) this.paintDisc(gr, true);
			if (o.met) this.paintMeters(gr);
			if (o.line) { const s = this.waveR, a = Math.floor(this.cut) - px(80); Paint.clip = { x: s.x + a, y: s.y, w: px(160), h: s.h }; gr.FillSolidRect(s.x + a, s.y, px(160), s.h, c.bg); this.paintWave(gr, fb.PlaybackLength, this.smooth); }
			Paint.clip = k;
			return true; // only those: nothing else needs drawing
		}
		const f = Theme.f, r = this.rect, playing = fb.IsPlaying, flip = playing ? null : Flip.waiting, d = this.d, W = this.wordsR;
		gr.FillSolidRect(r.x, 0, r.w, this.app.h, c.bg);
		const say = [d && d.album, this.side ? this.side.name : ''].filter(Boolean).join('  \u00B7  ');
		txt(gr, say, f.small, c.dim, this.waveR.x, this.meterR.y, this.meterR.x - this.waveR.x - gu(2), gu(4));
		const pill = (id, b, s) => { roundRect(gr, b.x, b.y, b.w, b.h, px(8), this.hover === id ? c.hover : c.raised); txt(gr, s, f.small, c.text, b.x, b.y, b.w, b.h, DT.center | DT_LINE); };
		pill('meters', this.meterR, 'Meters: ' + STAGE_METERS.find(([v]) => v === this.meter)[1] + '  \u25BE');
		// cover and record
		const a = this.artR;
		if (d) this.paintDisc(gr);
		if (this.big) {
			if (!this.fit || this.fit.s !== a.w) { // whole, whatever its shape; against the record when it is not square
				const q = Math.min(a.w / this.big.Width, a.h / this.big.Height), w = Math.max(1, Math.round(this.big.Width * q)), h = Math.max(1, Math.round(this.big.Height * q)), img = gdi.CreateImage(w, h), g = img.GetGraphics();
				g.SetInterpolationMode(7); g.DrawImage(this.big, 0, 0, w, h, 0, 0, this.big.Width, this.big.Height); img.ReleaseGraphics(g);
				this.fit = { s: a.w, img, w, h };
			}
			const p = this.fit; gr.DrawImage(p.img, a.x + a.w - p.w, a.y + Math.round((a.h - p.h) / 2), p.w, p.h, 0, 0, p.w, p.h);
		} else {
			roundRect(gr, a.x, a.y, a.w, a.h, px(4), c.raised);
			if (d && this.media && !this.round) { const s = Math.round(a.w * 0.5); Media.draw(gr, this.media, a.x + Math.round((a.w - s) / 2), a.y + Math.round((a.h - s) / 2), s, 0); }
			else txt(gr, ICON.album, f.iconBig, c.faint, a.x, a.y, a.w, a.h, DT.center | DT_LINE);
		}
		this.paintWords(gr, W, d, flip);
		// waveform, times and buttons
		this.flipR = null;
		if (flip) this.paintFlip(gr, flip);
		else {
			const len = playing ? fb.PlaybackLength : 0, pos = playing ? this.at : 0, from = this.wholeSide ? this.side.tracks[this.side.me].from : 0;
			this.paintWave(gr, len, playing ? this.smooth : 0);
			if (playing) { txt(gr, fmtTime(from + pos), this.font(px(16), false), c.text, this.timeL.x, this.timeL.y, this.timeL.w, this.timeL.h); if (len > 0) txt(gr, fmtTime(this.wholeSide ? this.side.len : len), this.font(px(16), false), c.dim, this.timeR.x, this.timeR.y, this.timeR.w, this.timeR.h, DT.right | DT_LINE); }
		}
		for (const id in this.btn) {
			const b = this.btn[id], hot = this.hover === id;
			gr.SetSmoothingMode(4);
			if (id === 'play') { if (c.square) gr.FillSolidRect(b.x, b.y, b.w, b.h, hot ? mix(c.accent, c.text, 0.15) : c.accent); else gr.FillEllipse(b.x, b.y, b.w, b.h, hot ? mix(c.accent, c.text, 0.15) : c.accent); gr.SetSmoothingMode(0); drawPlayPause(gr, b, playing && !fb.IsPaused, c.onAccent); }
			else { if (hot) gr.FillEllipse(b.x, b.y, b.w, b.h, c.hover); gr.SetSmoothingMode(0); txt(gr, b.icon, f.iconBig, hot ? c.text : c.dim, b.x, b.y, b.w, b.h, DT.center | DT_LINE); }
		}
	}
	// lines of a text that fits, the size going down until it does: { font, lines }
	fitted(gr, s, w, sizes, max) {
		for (const size of sizes) { const font = this.font(px(size)), lines = wrapWords(gr, s, font, w); if (lines.length <= max && lines.every(l => textW(gr, l, font) <= w)) return { font, lines, lh: Math.round(px(size) * 1.2) }; }
		const size = sizes[sizes.length - 1], font = this.font(px(size)), lines = wrapWords(gr, s, font, w);
		return { font, lines: lines.length > max ? [...lines.slice(0, max - 1), lines.slice(max - 1).join(' ')] : lines, lh: Math.round(px(size) * 1.2) };
	}
	paintWords(gr, W, d, flip) {
		const c = Theme.c, f = Theme.f, plain = this.font(px(16), false);
		this.metersR = null;
		if (!d) { const y = W.y + Math.floor((W.h - gu(9)) / 2); txt(gr, 'Nothing playing', this.font(px(30)), c.text, W.x, y, W.w, gu(6)); txt(gr, 'Press play to carry on with your playlist', plain, c.dim, W.x, y + gu(6), W.w, gu(3)); return; }
		const S = this.side, last = S ? S.tracks[S.tracks.length - 1].pos : '', where = S ? `${d.pos}  of  ${last}` : sideOf(d.pos) ? d.pos : d.pos && d.total > 1 ? `Track ${parseInt(d.pos, 10) || d.pos} of ${d.total}` : '';
		const T = this.fitted(gr, d.title, W.w, W.w > gu(60) ? [58, 50, 42, 34, 28] : [34, 28, 24, 20], 2), A = this.fitted(gr, d.artist || 'Unknown artist', W.w, [26, 22, 18], 1);
		const facts = [d.album, d.year, d.label, d.catno].filter(Boolean).join('  \u00B7  '), next = flip ? [] : this.next || [];
		const head = (where ? gu(4) : 0) + T.lines.length * T.lh + gu(1) + A.lh + gu(0.5) + gu(3), nh = next.length * gu(4) + (next.length ? gu(1) : 0);
		const wantM = !Settings.get('motion.reduce') && this.meter !== 'off', left = W.h - head - nh - gu(4), mh = wantM && left > gu(10) ? Math.min(left, this.meter === 'vu' ? Math.round(((W.w - gu(2.5)) / 2) * 0.56) : gu(this.meter === 'peak' ? 9 : 20)) : 0;
		const total = head + (mh ? gu(4) + mh : 0) + (nh && W.h - head - (mh ? gu(4) + mh : 0) >= nh ? nh + gu(1) : 0);
		let y = W.y + Math.max(0, Math.floor((W.h - total) / 2));
		if (where) { txt(gr, where, plain, c.accent, W.x, y, W.w, gu(3)); y += gu(4); }
		for (const l of T.lines) { txt(gr, l, T.font, c.text, W.x, y, W.w, T.lh); y += T.lh; }
		y += gu(1);
		for (const l of A.lines) txt(gr, l, A.font, c.text, W.x, y, W.w, A.lh);
		y += A.lh + gu(0.5);
		txt(gr, facts, plain, c.dim, W.x, y, W.w, gu(3)); y += gu(3);
		if (mh) { y += gu(4); this.metersR = { x: W.x, y, w: W.w, h: mh }; this.paintMeters(gr); y += mh; }
		if (nh && W.y + W.h - y >= nh) {
			y += gu(1.5);
			const turns = this.side && this.side.me + next.length >= this.side.tracks.length - 1 && Settings.get('flip.mode') !== 'off';
			next.forEach((n, i) => {
				const lead = i ? 'Then' : 'Next', lw = textW(gr, 'Then', plain) + gu(1.5), pw = n.pos ? textW(gr, n.pos, plain) + gu(1.2) : 0;
				txt(gr, lead, plain, c.dim, W.x, y, lw, gu(3)); if (n.pos) txt(gr, n.pos, plain, c.text, W.x + lw, y, pw, gu(3));
				const ends = turns && this.side.tracks[this.side.tracks.length - 1].i === n.i ? (this.media === 'cassette' || this.media === 'reel' ? ', and the tape turns over' : ', and the record turns over') : '';
				txt(gr, n.title + ends, plain, c.text, W.x + lw + pw, y, W.w - lw - pw, gu(3)); y += gu(4);
			});
		}
	}

	// ------------------------------------------------------------ mouse and keys
	hit(x, y) {
		if (inRect(x, y, this.meterR)) return 'meters';
		for (const k in this.btn) if (inRect(x, y, this.btn[k])) return k;
		if (this.flipR && inRect(x, y, this.flipR)) return 'flip';
		if (!this.flipR && inRect(x, y, this.waveR)) return 'seek';
		return '';
	}
	up(x, y) {
		if (this.drag) { super.up(x, y); return; }
		const h = this.hit(x, y);
		if (h === 'meters') this.meterMenu(); else super.up(x, y);
	}
	rup(x, y) { return true; }
	dblclk() { }
	wheel(step) { if (this.hover === 'seek') super.wheel(step); else this.setVolFrac(this.volFrac() + step * 0.03); }
	key(vkey) {
		if (vkey === 0x20) Flip.toggle();
		else if ((vkey === 0x25 || vkey === 0x27) && fb.IsPlaying && fb.PlaybackLength > 0) this.goTo(this.at + (vkey === 0x25 ? -5 : 5), 150);
		else return false;
		return true;
	}
	started() { super.started(); this.meters = null; }
}

// words wrapped to a width; a word longer than the line stays whole (it is cut with dots)
function wrapWords(gr, s, font, w) {
	const out = []; let line = '';
	for (const word of String(s).split(/\s+/)) { const t = line ? line + ' ' + word : word; if (line && textW(gr, t, font) > w) { out.push(line); line = word; } else line = t; }
	if (line) out.push(line);
	return out;
}

'use strict';
// One now-playing bar, shown on every screen:
// cover thumbnail, title and artist, controls, seekbar with times, volume.
// The seekbar is one of three ('player.bar'):
//   track   a waveform of the playing track across the bar, buttons on the right
//   side    the same for the whole side of a record (A1, A2 ...), when the playlist holds it
//   line    a thin line under the buttons (also used when the window is too narrow)

const TF_NP_TITLE = fb.TitleFormat('[%title%]');
const TF_NP_SUB = fb.TitleFormat('[%artist%][  ·  %album%][  ·  %date%]');

const TF_NP_LINES = fb.TitleFormat('[%artist%]$char(1)[%album%][  ·  %date%]$char(1)[%bpm%]$char(1)[$if2(%initialkey%,%key%)]');
const TF_NP_SIDE = fb.TitleFormat(TAG.POS + '$char(1)%album artist%|%album%|%discogs_release_id%|%discnumber%|$directory_path(%path%)$char(1)[%title%]');
// the side a position is on: A1, B2, AA1, or a side with one track (A); '' for plain numbers
const sideOf = pos => { const m = /^([A-Z])(\1?)[-. ]?\d{0,2}[a-z]?$/i.exec(String(pos).trim()); return m ? (m[1] + m[2]).toUpperCase() : ''; };

// how often things move, in milliseconds: the line on the waveform, the turning record (0: the
// line once a second with the clock, the record still). 'motion.reduce' stops everything.
const MOTION_LEVELS = { fluid: [30, 30], balanced: [90, 90], light: [0, 0] };

// what happens at the end of a side of a record (core/flip.js)
const FLIP_MODES = [['off', 'Carry on', 'Carry on with the next side'], ['pause', 'Pause 10 s', 'Pause for ten seconds'], ['wait', 'Wait for me', 'Wait until I press play']];

const ORDER_NAMES = ['Default', 'Repeat playlist', 'Repeat track', 'Random', 'Shuffle tracks', 'Shuffle albums', 'Shuffle folders'];
// Segoe Fluent / MDL2: list, repeat all, repeat one, shuffle
const ORDER_ICON = ['\uE8FD', '\uE8EE', '\uE8ED', '\uE8B1', '\uE8B1', '\uE8B1', '\uE8B1'];

// Play and pause drawn as shapes, centred by eye: the triangle's centre of
// mass (a third of the way in from its flat side) sits on the circle's centre.
function drawPlayPause(gr, b, pause, colour) {
	const cx = b.x + b.w / 2, cy = b.y + b.h / 2, s = Math.round(b.h * 0.36);
	gr.SetSmoothingMode(4);
	if (pause) {
		const bw = Math.max(2, Math.round(s * 0.3)), gap = Math.round(s * 0.28), x0 = cx - bw - gap / 2;
		gr.FillRoundRect(x0, cy - s / 2, bw, s, px(1), px(1), colour);
		gr.FillRoundRect(x0 + bw + gap, cy - s / 2, bw, s, px(1), px(1), colour);
	} else {
		const w = s * 0.9, left = cx - w / 3;
		gr.FillPolygon(colour, 0, [left, cy - s / 2, left + w, cy, left, cy + s / 2]);
	}
	gr.SetSmoothingMode(0);
}

class NowPlayingBar {
	constructor(app) {
		this.app = app; this.rect = null;
		this.title = ''; this.sub = ''; this.cover = null; this.coverKey = '';
		this.hover = ''; this.drag = '';
		this.btn = {}; this.seek = null; this.vol = null; this.coverR = null;
	}

	layout(x, y, w, h) {
		this.rect = { x, y, w, h };
		const cs = h - gu(2);
		this.waveR = null; this.sideR = null;
		this.coverR = { x: x + gu(1), y: y + gu(1), w: cs, h: cs }; // the same space on every side, centred under the navigation bar
		// centre column: buttons above seekbar
		const cw = Math.min(px(560), Math.max(px(280), w - px(640)));
		const cx = x + Math.floor((w - cw) / 2);
		const bs = gu(4), by = y + gu(1);
		const mid = cx + Math.floor(cw / 2);
		// one evenly spaced row, centred on the play button
		const row = [['stop', ICON.stop, 'Stop'], ['prev', ICON.prev, 'Previous'], ['play', null, 'Play / pause'],
			['next', ICON.next, 'Next'], ['order', null, 'Playback order']];
		const gap = gu(1), x0 = mid - Math.floor((row.length * bs + (row.length - 1) * gap) / 2);
		this.btn = {};
		row.forEach(([k, icon, tip], i) => { this.btn[k] = { x: x0 + i * (bs + gap), y: by, w: bs, h: bs, icon, tip }; });
		const tw = px(44);
		this.seek = { x: cx + tw, y: y + gu(6), w: cw - tw * 2, h: gu(2) };
		this.timeL = { x: cx, y: this.seek.y, w: tw - gu(1), h: this.seek.h };
		this.timeR = { x: cx + cw - tw + gu(1), y: this.seek.y, w: tw - gu(1), h: this.seek.h };
		const vw = px(100);
		this.stageR = { x: x + w - gu(2) - gu(4), y: y + Math.floor((h - gu(4)) / 2), w: gu(4), h: gu(4) }; // the now playing view
		this.vol = { x: x + w - vw - gu(8), y: y + Math.floor(h / 2) - gu(1), w: vw, h: gu(2) };
		this.volIcon = { x: this.vol.x - gu(4), y: this.vol.y - gu(1), w: gu(4), h: gu(4), tip: 'Mute' };
		// what the release was issued on, as a picture of it (ui/media.js), between the cover and the title
		const ms = gu(5.5);
		this.mediaR = { x: this.coverR.x + cs + gu(2), y: y + Math.floor((h - ms) / 2), w: ms, h: ms };
		this.textR = { x: this.coverR.x + cs + gu(2), y, w: Math.max(0, cx - (this.coverR.x + cs + gu(4))), h };
		if (Settings.get('player.bar') !== 'line') this.layoutWave(x, y, w, h, bs, gap);
	}

	// the waveform bar: cover, names, time, waveform, buttons, volume. Left as it was
	// (the thin line) when the window is too narrow for a waveform worth looking at.
	layoutWave(x, y, w, h, bs, gap) {
		const slim = w < px(1080), n = Object.keys(this.btn).length, bw = n * bs + (n - 1) * gap;
		const volX = slim ? this.stageR.x - gu(4) : this.volIcon.x, bx = volX - gu(2) - bw;
		const tx = this.textR.x, tw = Math.max(px(150), Math.min(px(420), Math.floor(w * 0.2))), iw = px(112);
		const wx = tx + tw + gu(1) + iw + gu(2), ww = bx - gu(3) - wx;
		if (ww < px(200)) return;
		Object.values(this.btn).forEach((b, i) => { b.x = bx + i * (bs + gap); b.y = y + Math.floor((h - bs) / 2); });
		this.volIcon.x = volX;
		if (slim) this.vol = { x: x + w + px(99), y: this.vol.y, w: 1, h: 1 }; // no room for the slider: the wheel over the speaker still works
		this.textR = { x: tx, y, w: tw, h };
		this.infoR = { x: tx + tw + gu(1), y, w: iw, h };
		this.waveR = this.seek = { x: wx, y: y + gu(1), w: ww, h: h - gu(2) };
	}

	orderMenu(x, y) {
		const m = new SkinMenu();
		ORDER_NAMES.forEach((n, i) => m.AppendMenuItem(i === plman.PlaybackOrder ? 0x8 : 0, i + 1, n));
		m.Track(x, y, id => { if (id > 0) { plman.PlaybackOrder = id - 1; this.app.repaintRect(this.rect); } });
	}

	refresh() {
		// at the end of a side (core/flip.js) the record that was playing stays on show
		const now = fb.GetNowPlaying(), flip = !now && Flip.waiting, h = now || (flip && flip.last);
		this.title = now ? TF_NP_TITLE.Eval() : flip ? TF_NP_TITLE.EvalWithMetadb(h) : '';
		this.sub = Names.strip(now ? TF_NP_SUB.Eval() : flip ? TF_NP_SUB.EvalWithMetadb(h) : '');
		this.format = h ? fb.TitleFormat('$if2(%discogs_format%,%media%)').EvalWithMetadb(h) : '';
		this.media = Media.kindOf(this.format);
		this.lines = h ? TF_NP_LINES.EvalWithMetadb(h).split('\x01') : null;
		this.readSide(now);
		this.motion();
		const key = h ? h.Path + '|' + h.SubSong : '';
		if (key === this.coverKey) return;
		this.coverKey = key;
		this.cover = null;
		if (!h) { if (Theme.fromImage(null)) this.app.repaint(); else this.app.repaintRect(this.rect); return; }
		utils.GetAlbumArtAsyncV2(window.ID, h, 0, false).then(res => {
			if (this.coverKey !== key) return;
			const img = res && res.image;
			this.cover = img ? makeThumb(img, this.coverR.w) : null;
			if (Theme.fromImage(img)) this.app.repaint(); else this.app.repaintRect(this.rect);
		}).catch(() => {});
	}

	// ------------------------------------------------------------- seeking
	// Dragging moves only the line on screen; the music jumps once, when the button is let go.
	// (A jump for every mouse movement made big files stutter: dozens of them in one drag.)
	// Where the line is drawn: under the mouse, on its way to a jump, or where the music is.
	get at() {
		if (this.drag === 'seek' && this.aim && !(this.wholeSide && this.aim.i !== this.side.me)) return this.aim.at;
		if (this.going && Date.now() < this.going.by) return this.going.at;
		return Loops.at;
	}
	// the same for the gliding line: foobar2000's clock, evened out between its own steps
	get smooth() {
		if (this.drag === 'seek' || this.going || fb.IsPaused) { this.beat = null; return this.at; }
		const real = Loops.at, now = performance.now(), b = this.beat, t = b ? b.t + (now - b.now) / 1000 : real, off = real - t;
		this.beat = { t: Math.abs(off) > 0.3 ? real : t + off * 0.05, now };
		return this.beat.t;
	}
	// jump to a time; several close together (the wheel) become one
	goTo(at, wait) {
		at = Math.max(0, Math.min(Loops.len - 0.5, at));
		this.going = { at, by: Date.now() + (wait || 0) + 1500 };
		if (this.goTimer) { clearTimeout(this.goTimer); this.goTimer = 0; }
		const go = () => { this.goTimer = 0; if (fb.IsPlaying && Loops.len > 0) { Waveforms.pause(); fb.PlaybackTime = at; } };
		if (wait) this.goTimer = setTimeout(go, wait); else go();
		this.app.repaintRect(this.rect);
	}
	// the music has arrived
	arrived() { this.beat = null; if (!this.goTimer) this.going = null; }

	// ------------------------------------------------------------- waveform
	// The side of the record that is playing: the tracks around it in the playlist, from
	// the same release and side. None for CDs and files, or when the rest is not there.
	readSide(h) {
		this.side = null;
		this.wantWaves(h);
		const letter = h ? sideOf(TF_NP_SIDE.EvalWithMetadb(h).split('\x01')[0]) : '';
		if (!letter) return;
		const loc = plman.GetPlayingItemLocation();
		if (!loc || !loc.IsValid) return;
		const pl = loc.PlaylistIndex, at = loc.PlaylistItemIndex, hs = plman.GetPlaylistItems(pl);
		if (at >= hs.Count || hs[at].RawPath !== h.RawPath || hs[at].SubSong !== h.SubSong) return;
		const read = i => { const [pos, rel, title] = TF_NP_SIDE.EvalWithMetadb(hs[i]).split('\x01'); return { i, h: hs[i], pos, rel, title, len: Loops.span(hs[i]) }; };
		const me = read(at), same = t => t.rel === me.rel && sideOf(t.pos) === letter && t.len > 0, tracks = [me], seen = new Set([me.pos]);
		// (a position met twice means a second copy of the side starts there)
		for (let i = at - 1; i >= 0 && tracks.length < 60; i--) { const t = read(i); if (!same(t) || seen.has(t.pos)) break; seen.add(t.pos); tracks.unshift(t); }
		for (let i = at + 1; i < hs.Count && tracks.length < 60; i++) { const t = read(i); if (!same(t) || seen.has(t.pos)) break; seen.add(t.pos); tracks.push(t); }
		if (tracks.length < 2 || !(me.len > 0)) return;
		let from = 0;
		for (const t of tracks) { t.from = from; from += t.len; }
		this.side = { name: 'Side ' + letter, tracks, me: tracks.indexOf(me), len: from, pl };
		this.wantWaves(h);
	}
	get ground() { return Theme.c.side; } // the colour behind the waveform
	get wholeSide() { return !!(this.waveR && this.side && Settings.get('player.bar') === 'side'); }
	// the playing track first, then the rest of the side from here on
	wantWaves(h) {
		if (this.app.big) return; // the now playing view asks for its own
		if (!h || Settings.get('player.bar') === 'line') { Waveforms.want([]); return; }
		const s = Settings.get('player.bar') === 'side' ? this.side : null;
		Waveforms.want(s ? [h, ...s.tracks.slice(s.me + 1).map(t => t.h), ...s.tracks.slice(0, s.me).map(t => t.h)] : [h]);
	}
	setBar(v) { Settings.set('player.bar', v); this.app.layout(); this.readSide(fb.GetNowPlaying()); this.app.repaint(); }

	// what the waveform is made of, left to right: { x, w, h (handle), from, len, t (side track) }
	pieces() {
		const s = this.waveR;
		if (!this.wholeSide) { const h = fb.GetNowPlaying(); return [{ x: s.x, w: s.w, h, from: 0, len: Loops.len }]; }
		const T = this.side.tracks, gap = T.length > 20 ? px(2) : px(6), room = s.w - gap * (T.length - 1), out = [];
		let x = s.x, used = 0;
		T.forEach((t, i) => {
			used += t.len;
			const end = s.x + Math.round(room * used / this.side.len) + gap * i, w = Math.max(1, end - x);
			out.push({ x, w, h: t.h, from: t.from, len: t.len, t, i }); x = end + gap;
		});
		return out;
	}
	// the place in the music under the mouse: { p: piece, fr: 0..1 through it }
	placeAt(x) {
		const P = this.pieces();
		let p = P[0];
		for (const q of P) if (x >= q.x) p = q;
		return { p, fr: Math.max(0, Math.min(1, (x - p.x) / p.w)) };
	}
	// Pictures of the waveform, played and still to come; made again only when it changes.
	// Bars, or squares in rows for the dot-matrix themes, or rounded bars for the console.
	wavePictures(P, w, h) {
		const c = Theme.c, ground = this.ground, off = mix(ground, c.accent, 0.32), waves = P.map(p => Waveforms.peek(p.h));
		const key = [w, h, ground, c.accent, c.style, Settings.get('player.bar'), ...P.map((p, i) => p.x + ':' + p.w + ':' + Math.round(p.len) + ':' + (waves[i] ? waves[i].n + (waves[i].failed ? 'x' : '') : '-') + ':' + this.waveId(p.h))].join('|');
		if (this.pics && this.pics.key === key) return this.pics;
		const st = c.style === 'signal' ? [px(4), px(3)] : c.style === 'console' ? [px(5), px(3)] : c.style === 'gate' ? [px(3), px(2)] : [Math.max(2, px(2)), Math.max(1, px(1))];
		const [bw, gap] = st, step = bw + gap, mid = Math.floor(h / 2), half = mid - 1, x0 = this.waveR.x;
		// one scale for everything shown, so a quiet track looks quiet beside a loud one; near silence stays small
		let top = 0.12;
		for (const m of waves) if (m) for (let i = 0; i < m.n; i++) if (m.v[i] > top) top = m.v[i];
		const bars = []; // [x, half height]
		P.forEach((p, k) => {
			const m = waves[k], N = Math.max(1, Math.floor((p.w + gap) / step)), all = m ? m.v.length * Math.min(1, p.len / (p.h.Length || p.len)) : 0; // a loop: only the part shown
			for (let i = 0; i < N; i++) {
				let v = 0;
				if (m && !m.failed) {
					const a = Math.floor(i / N * all), b = Math.max(a + 1, Math.floor((i + 1) / N * all));
					if (b <= m.n) { let sum = 0, max = 0; for (let j = a; j < b; j++) { sum += m.v[j]; if (m.v[j] > max) max = m.v[j]; } v = (sum / (b - a) + max) / 2 / top; }
				}
				bars.push([p.x - x0 + i * step, Math.min(1, v)]);
			}
		});
		const draw = col => {
			const img = gdi.CreateImage(Math.max(1, w), Math.max(1, h)), g = img.GetGraphics();
			g.FillSolidRect(0, 0, w, h, ground);
			if (c.style === 'signal') {
				const rows = Math.max(1, Math.floor((half - bw / 2) / step)), y0 = mid - Math.floor(bw / 2);
				for (const [x, v] of bars) { const r = Math.round(v * rows); for (let i = -r; i <= r; i++) g.FillSolidRect(x, y0 + i * step, bw, bw, col); }
			} else if (c.style === 'console') {
				g.SetSmoothingMode(4);
				for (const [x, v] of bars) { const a = Math.max(Math.ceil(bw / 2), Math.round(v * half)); g.FillRoundRect(x, mid - a, bw - 1, a * 2, (bw - 1) / 2, (bw - 1) / 2, col); }
			} else for (const [x, v] of bars) { const a = Math.max(1, Math.round(v * half)); g.FillSolidRect(x, mid - a, bw, a * 2, col); }
			img.ReleaseGraphics(g);
			return img;
		};
		return (this.pics = { key, on: draw(c.accent), off: draw(off) });
	}
	waveId(h) { return h ? h.RawPath + '#' + h.SubSong : ''; }

	// how far across the waveform a time is
	cutAt(P, len, pos) {
		const s = this.waveR, p = this.wholeSide ? P[this.side.me] : P[0];
		return Math.max(0, Math.min(s.w - px(2) - 1, p.x - s.x + p.w * Math.min(1, pos / len)));
	}
	// The line glides: 30 times a second at most, in steps smaller than a pixel, and only
	// the thin strip it moves through is redrawn.
	glide() {
		if (Paint.overlay() || !this.waveR || !(Loops.len > 0) || this.drag) return;
		const s = this.waveR, now = this.cutAt(this.pieces(), Loops.len, this.smooth), was = this.cut;
		if (was === undefined || Math.abs(now - was) < 0.1) return;
		const a = Math.floor(Math.min(now, was)), b = Math.ceil(Math.max(now, was));
		if (b - a > px(40)) this.app.repaintRect(this.rect); else Paint.motionRect({ x: s.x + a - 1, y: s.y, w: b - a + px(2) + 2, h: s.h });
	}

	paintWave(gr, len, pos) {
		if (Paint.outside(gr, this.waveR.x, this.waveR.y, this.waveR.w, this.waveR.h)) return; // (the record beside it turns 20 times a second)
		const c = Theme.c, f = Theme.f, s = this.waveR, whole = this.wholeSide, labels = whole ? px(15) : 0;
		if (!fb.IsPlaying || !(len > 0) || !Waveforms.can(fb.GetNowPlaying())) { // nothing playing, or a stream: a plain line
			const th = px(4), ty = s.y + Math.floor((s.h - th) / 2);
			roundRect(gr, s.x, ty, s.w, th, px(2), c.line);
			if (fb.IsPlaying && len > 0) roundRect(gr, s.x, ty, Math.round(s.w * Math.min(1, pos / len)), th, px(2), c.accent);
			return;
		}
		const P = this.pieces(), h = s.h - labels, pic = this.wavePictures(P, s.w, h);
		const p = whole ? P[this.side.me] : P[0], at = this.cut = this.cutAt(P, len, pos), cut = Math.floor(at);
		if (cut > 0) gr.DrawImage(pic.on, s.x, s.y, cut, h, 0, 0, cut, h);
		if (cut < s.w) gr.DrawImage(pic.off, s.x + cut, s.y, s.w - cut, h, cut, 0, s.w - cut, h);
		// the line, between two pixels: its edges are as strong as the part of the pixel they cover
		const part = at - cut, lw = px(2);
		gr.FillSolidRect(s.x + cut, s.y, 1, h, withAlpha(c.text, Math.round(255 * (1 - part))));
		if (lw > 1) gr.FillSolidRect(s.x + cut + 1, s.y, lw - 1, h, c.text);
		gr.FillSolidRect(s.x + cut + lw, s.y, 1, h, withAlpha(c.text, Math.round(255 * part)));
		if ((this.hover === 'seek' || (this.drag === 'seek' && whole && this.aim && this.aim.i !== this.side.me)) && this.mx >= s.x && this.mx < s.x + s.w) gr.FillSolidRect(this.mx, s.y, 1, h, c.dim);
		if (whole) for (const q of P) if (q.w >= textW(gr, q.t.pos, f.small)) txt(gr, q.t.pos, f.small, q === p ? c.text : c.dim, q.x, s.y + h, q.w, labels);
	}

	// beside the waveform: the time, BPM and key when the file has them, and the switch between track and side
	paintInfo(gr, len, pos) {
		const c = Theme.c, f = Theme.f, r = this.infoR, L = this.lines || [], whole = this.wholeSide, T = whole ? this.side.tracks[this.side.me] : null;
		this.sideR = null;
		if (!fb.IsPlaying) return;
		const rows = [], all = whole ? this.side.len : len;
		rows.push([fmtTime(whole ? T.from + pos : pos), all > 0 ? ' / ' + fmtTime(all) : '']);
		if (whole) rows.push(['', T.pos + '  \u00B7  ' + fmtTime(pos)]);
		else if (L[2] || L[3]) {
			const both = key => [L[2] ? (parseFloat(L[2]) ? Math.round(parseFloat(L[2])) : L[2]) + ' bpm' : '', key].filter(Boolean).join('  \u00B7  ');
			// "F# minor" becomes "F#m" where the whole word does not fit
			rows.push(['', textW(gr, both(L[3] || ''), f.small) <= r.w ? both(L[3] || '') : both((L[3] || '').replace(/\s*min(or)?$/i, 'm').replace(/\s*maj(or)?$/i, ''))]);
		}
		const h = px(18), n = rows.length + (this.side ? 1 : 0);
		let y = r.y + Math.floor((r.h - n * h) / 2);
		for (const [strong, rest] of rows) {
			const rw = Math.min(r.w, textW(gr, rest, f.small)), sw = strong ? textW(gr, strong, f.small) : 0;
			if (strong) txt(gr, strong, f.small, c.text, r.x + r.w - rw - sw - px(2), y, sw + px(2), h);
			txt(gr, rest, f.small, c.dim, r.x + r.w - rw, y, rw, h, DT.right | DT_LINE);
			y += h;
		}
		if (this.side) {
			const w = textW(gr, this.side.name, f.small) + px(12), b = this.sideR = { x: r.x + r.w - w, y: y + px(1), w, h: h - px(1) };
			roundRect(gr, b.x, b.y, b.w, b.h, px(8), whole ? c.accent : this.hover === 'side' ? c.hover : c.raised);
			txt(gr, this.side.name, f.small, whole ? c.onAccent : c.text, b.x, b.y, b.w, b.h, DT.center | DT_LINE);
		}
	}

	// the side has ended: what to do, and what comes next
	paintFlip(gr, w) {
		const c = Theme.c, f = Theme.f, wide = !!this.waveR, r = wide ? this.waveR : this.seek, secs = Flip.secs();
		const label = 'Play ' + w.name + (secs ? '  ' + secs : ''), font = wide ? f.bodyBold : f.small, pad = wide ? gu(2) : gu(1), bw = Math.min(r.w, textW(gr, label, font) + pad * 2), bh = wide ? gu(4.5) : r.h + px(4);
		const b = this.flipR = { x: r.x, y: r.y + Math.floor((r.h - bh) / 2), w: bw, h: bh }, hot = this.hover === 'flip';
		roundRect(gr, b.x, b.y, b.w, b.h, c.square ? 0 : px(8), hot ? mix(c.accent, c.text, 0.15) : c.accent);
		txt(gr, label, font, c.onAccent, b.x, b.y, b.w, b.h, DT.center | DT_LINE);
		let x = b.x + b.w + gu(wide ? 2 : 1); const end = r.x + r.w;
		const say = wide ? w.done + '. ' + w.turn : w.turn, sw = Math.min(end - x, textW(gr, say, wide ? f.body : f.small) + px(2));
		txt(gr, say, wide ? f.body : f.small, c.text, x, r.y, sw, r.h); x += sw + gu(2);
		if (wide && end - x > gu(12)) txt(gr, fmtTime(w.len) + '  \u00B7  ' + w.tracks.map(t => t.pos + ' ' + t.title).join(', '), f.small, c.dim, x, r.y, end - x, r.h);
		if (this.infoR && wide) txt(gr, w.done.replace(' has finished', ' done'), f.small, c.dim, this.infoR.x, this.infoR.y, this.infoR.w, this.infoR.h, DT.right | DT_LINE);
	}
	flipChanged() { this.app.repaintRect(this.rect); }

	barMenu(x, y) {
		const m = new SkinMenu(), now = Settings.get('player.bar'), all = [['track', 'Waveform'], ['side', 'Waveform of the whole side'], ['line', 'Plain line']];
		all.forEach(([v, name], i) => m.AppendMenuItem(v === now ? 0x8 : 0, i + 1, name));
		m.AppendMenuSeparator();
		const flip = Settings.get('flip.mode'), ends = FLIP_MODES;
		const sub = new SkinMenu();
		ends.forEach(([v, , name], i) => sub.AppendMenuItem(v === flip ? 0x8 : 0, i + 11, name));
		sub.AppendTo(m, 0, 'At the end of a side');
		m.Track(x, y, id => { if (id > 10) Flip.set(ends[id - 11][0]); else if (id > 0) this.setBar(all[id - 1][0]); });
	}

	paint(gr) {
		const c = Theme.c, f = Theme.f, r = this.rect;
		gr.FillSolidRect(r.x, r.y, r.w, r.h, c.side);
		gr.FillSolidRect(r.x, r.y, r.w, 1, c.line);
		const playing = fb.IsPlaying, flip = playing ? null : Flip.waiting;
		drawCover(gr, playing || flip ? this.cover : null, this.coverR.x, this.coverR.y, this.coverR.w);
		let t = this.textR;
		if ((playing || flip) && this.media) {
			const m = this.mediaR, draw = g => Media.draw(g, this.media, m.x, m.y, m.w, this.timer ? Loops.at : 0);
			if (Paint.building && this.timer) Paint.motion.push({ draw }); else draw(gr);
			t = { x: t.x + m.w + gu(1.5), y: t.y, w: t.w - m.w - gu(1.5), h: t.h };
		}
		if (playing || flip) {
			const L = this.waveR && this.lines ? [Names.strip(this.lines[0]), Names.strip(this.lines[1])].filter(Boolean) : [this.sub];
			const ty = t.y + (L.length > 1 ? Math.floor((t.h - px(56)) / 2) : gu(2));
			txt(gr, this.title, f.bodyBold, c.text, t.x, ty, t.w, px(20));
			L.forEach((line, i) => txt(gr, line, f.small, c.dim, t.x, ty + (L.length > 1 ? px(20) : px(22)) + i * px(18), t.w, px(18)));
		} else {
			txt(gr, 'Nothing playing', f.body, c.dim, t.x, t.y, t.w, t.h);
		}
		// buttons
		for (const k in this.btn) {
			const b = this.btn[k];
			const order = plman.PlaybackOrder;
			const icon = k === 'play' ? (playing && !fb.IsPaused ? ICON.pause : ICON.play)
				: k === 'order' ? (ORDER_ICON[order] || ORDER_ICON[0]) : b.icon;
			if (k === 'play') {
				gr.SetSmoothingMode(4);
				if (c.square) gr.FillSolidRect(b.x, b.y, b.w, b.h, this.hover === k ? mix(c.accent, c.text, 0.15) : c.accent); // signal style
				else gr.FillEllipse(b.x, b.y, b.w, b.h, this.hover === k ? mix(c.accent, c.text, 0.15) : c.accent);
				gr.SetSmoothingMode(0);
				drawPlayPause(gr, b, playing && !fb.IsPaused, c.onAccent);
			} else {
				if (this.hover === k) { gr.SetSmoothingMode(4); gr.FillEllipse(b.x, b.y, b.w, b.h, c.hover); gr.SetSmoothingMode(0); }
				const on = k === 'order' && plman.PlaybackOrder !== 0;
				txt(gr, icon, f.icon, on ? c.accent : (this.hover === k ? c.text : c.dim), b.x, b.y, b.w, b.h, DT.center | DT_LINE);
			}
		}
		// seekbar
		const len = playing ? Loops.len : 0, pos = playing ? this.at : 0;
		const s = this.seek, th = px(4), ty = s.y + Math.floor((s.h - th) / 2);
		this.flipR = null;
		if (flip) this.paintFlip(gr, flip);
		else if (this.waveR) {
			this.paintWave(gr, len, playing ? this.smooth : 0);
			this.paintInfo(gr, len, pos);
		} else if (c.style === 'gate') {
			// nine chevrons that light up in turn as the song plays
			const n = 9, gap = px(5), cw = (s.w - gap * (n - 1)) / n, ch = px(9), cy = s.y + Math.floor((s.h - ch) / 2);
			const lit = len > 0 ? Math.min(n, Math.floor(n * pos / len + 1e-6) + (pos > 0 ? 1 : 0)) : 0;
			gr.SetSmoothingMode(4);
			for (let i = 0; i < n; i++) {
				const x0 = s.x + i * (cw + gap), in_ = cw * 0.22;
				gr.FillPolygon(i < lit ? c.accent : c.line, 0, [x0, cy, x0 + cw, cy, x0 + cw - in_, cy + ch, x0 + in_, cy + ch]);
			}
			gr.SetSmoothingMode(0);
		} else if (c.style === 'signal') {
			// a row of square dots, like dot-matrix type: played dots in the accent
			const d = px(4), gap = px(3), n = Math.max(1, Math.floor((s.w + gap) / (d + gap))), dy = s.y + Math.floor((s.h - d) / 2);
			const lit = len > 0 ? Math.round(n * Math.min(1, pos / len)) : 0;
			for (let i = 0; i < n; i++) gr.FillSolidRect(s.x + i * (d + gap), dy, d, d, i < lit ? c.accent : c.line);
		} else if (c.style === 'console') {
			// a pill-shaped bar
			const ph = px(10), py = s.y + Math.floor((s.h - ph) / 2);
			roundRect(gr, s.x, py, s.w, ph, ph / 2, c.line);
			if (len > 0) roundRect(gr, s.x, py, Math.max(ph, Math.round(s.w * Math.min(1, pos / len))), ph, ph / 2, c.accent);
		} else {
		roundRect(gr, s.x, ty, s.w, th, px(2), c.line);
		if (len > 0) {
			const fw = Math.round(s.w * Math.min(1, pos / len));
			roundRect(gr, s.x, ty, fw, th, px(2), c.accent);
			if (this.hover === 'seek' || this.drag === 'seek') {
				gr.SetSmoothingMode(4); gr.FillEllipse(s.x + fw - px(6), ty + th / 2 - px(6), px(12), px(12), c.accent); gr.SetSmoothingMode(0);
			}
		}
		}
		if (!this.waveR && !flip) {
		txt(gr, playing ? fmtTime(pos) : '', f.small, c.dim, this.timeL.x, this.timeL.y, this.timeL.w, this.timeL.h, DT.right | DT_LINE);
		txt(gr, playing && len > 0 ? fmtTime(len) : '', f.small, c.dim, this.timeR.x, this.timeR.y, this.timeR.w, this.timeR.h, DT.left | DT_LINE);
		}
		txt(gr, '\uE740', f.icon, this.hover === 'stage' ? c.text : c.dim, this.stageR.x, this.stageR.y, this.stageR.w, this.stageR.h, DT.center | DT_LINE);
		// volume (fb.Volume is in dB: -100 .. 0); draw on a perceptual scale
		const v = this.vol, vf = this.volFrac();
		txt(gr, fb.Volume <= -100 ? ICON.mute : ICON.volume, f.icon, this.hover === 'mute' ? c.text : c.dim, this.volIcon.x, this.volIcon.y, this.volIcon.w, this.volIcon.h, DT.center | DT_LINE);
		const vy = v.y + Math.floor((v.h - th) / 2);
		roundRect(gr, v.x, vy, v.w, th, px(2), c.line);
		roundRect(gr, v.x, vy, Math.round(v.w * vf), th, px(2), this.hover === 'vol' || this.drag === 'vol' ? c.accent : c.dim);
	}

	// the Movement setting, for the bar and the now playing view together
	setMove(v) {
		Settings.set('motion.reduce', v === 'still'); if (v !== 'still') Settings.set('motion.level', v);
		this.app.np.motion(); if (this.app.stage) this.app.stage.motion(); this.app.repaint();
	}
	// the record, reel or cassette hubs turn while the music plays: only their square is redrawn
	motion() {
		const [lineMs, spinMs] = Settings.get('motion.reduce') ? [0, 0] : MOTION_LEVELS[Settings.get('motion.level')] || MOTION_LEVELS.fluid, going = fb.IsPlaying && !fb.IsPaused && !this.app.big;
		const run = (name, ms, fn) => { // (started again when the pace changes)
			const t = this[name];
			if (t && t.ms === ms) return false;
			if (t) window.ClearInterval(t.id);
			this[name] = ms ? { ms, id: window.SetInterval(fn, ms) } : null;
			return !!t && !ms;
		};
		run('glideTimer', going && Settings.get('player.bar') !== 'line' ? lineMs : 0, () => this.glide());
		if (run('timer', going && this.media && Media.moves(this.media) ? spinMs : 0, () => {
			if (Paint.overlay() || !this.mediaR) return;
			const m = this.mediaR;
			Paint.motionRect({ x: m.x, y: m.y, w: m.w, h: m.h });
		}) && this.mediaR) this.app.repaintRect(this.mediaR);
	}

	volFrac() { return fb.Volume <= -100 ? 0 : Math.pow(10, fb.Volume / 50); }
	setVolFrac(fr) { fr = Math.max(0, Math.min(1, fr)); fb.Volume = fr <= 0.001 ? -100 : 50 * Math.log10(fr); }

	hit(x, y) {
		for (const k in this.btn) if (inRect(x, y, this.btn[k])) return k;
		const grow = r => ({ x: r.x - px(4), y: r.y - px(6), w: r.w + px(8), h: r.h + px(12) });
		if (this.stageR && inRect(x, y, this.stageR)) return 'stage';
		if (this.flipR && inRect(x, y, this.flipR)) return 'flip';
		if (this.sideR && inRect(x, y, this.sideR)) return 'side';
		if (!this.flipR && inRect(x, y, this.waveR ? this.waveR : grow(this.seek))) return 'seek';
		if (inRect(x, y, grow(this.vol))) return 'vol';
		if (inRect(x, y, this.volIcon)) return 'mute';
		if (fb.IsPlaying && this.media && inRect(x, y, this.mediaR)) return 'media';
		if (inRect(x, y, this.coverR) || inRect(x, y, this.textR)) return 'info';
		return '';
	}

	move(x, y) {
		this.mx = x;
		if (this.drag) { this.dragTo(x); return; }
		const h = this.hit(x, y);
		if (h === 'seek' && this.waveR && fb.IsPlaying && Loops.len > 0) {
			this.app.repaintRect(this.hover === h ? this.waveR : this.rect); this.hover = h; // only the line under the mouse moves
			const { p, fr } = this.placeAt(x);
			this.app.tooltip((p.t ? p.t.pos + '  ' + p.t.title + '\n' : '') + fmtTime(p.len * fr));
			return;
		}
		if (h !== this.hover) { this.hover = h; this.app.repaintRect(this.rect); }
		if (h === 'media') { this.app.tooltip(Media.name(this.media) + (this.format ? '\n' + this.format : '')); return; }
		const tips = { seek: 'Seek', flip: 'Or press Space', stage: 'Now playing  (N)', side: this.wholeSide ? 'Show just this track' : 'Show the whole side', vol: 'Volume ' + Math.round(this.volFrac() * 100) + '%', info: 'Show what is playing in Details' };
		this.app.tooltip(h === 'order' ? 'Playback order: ' + ORDER_NAMES[plman.PlaybackOrder] : this.btn[h] ? this.btn[h].tip : (h === 'mute' ? 'Mute' : (tips[h] || '')));
	}

	leave() { if (this.hover) { this.hover = ''; this.app.repaintRect(this.rect); } }

	down(x, y) {
		const h = this.hit(x, y);
		this.mx = x;
		if (h === 'seek' || h === 'vol') { this.drag = h; this.dragTo(x); return true; }
		return false;
	}

	dragTo(x) {
		if (this.drag === 'seek') {
			this.aim = null;
			if (!fb.IsPlaying || !(Loops.len > 0)) return;
			const { p, fr } = this.wholeSide ? this.placeAt(x) : { p: {}, fr: Math.max(0, Math.min(1, (x - this.seek.x) / this.seek.w)) };
			this.aim = { t: p.t, i: p.i, fr, at: Loops.len * fr };
		} else if (this.drag === 'vol') {
			this.setVolFrac((x - this.vol.x) / this.vol.w);
		}
		this.app.repaintRect(this.rect);
	}

	up(x, y) {
		if (this.drag) {
			const a = this.drag === 'seek' ? this.aim : null;
			this.drag = ''; this.aim = null;
			if (a && fb.IsPlaying) { if (a.t && this.side && a.i !== this.side.me) this.playAt(a.t, a.fr); else this.goTo(a.at); }
			this.app.repaintRect(this.rect);
			return;
		}
		switch (this.hit(x, y)) {
			case 'play': Flip.toggle(); break;
			case 'flip': Flip.play(); break;
			case 'stage': this.app.nowPlaying(); break;
			case 'prev': fb.Prev(); break;
			case 'next': fb.Next(); break;
			case 'stop': Flip.stop(); break;
			case 'order': this.orderMenu(this.btn.order.x, this.btn.order.y); break;
			case 'mute': fb.VolumeMute(); break;
			case 'side': this.setBar(this.wholeSide ? 'track' : 'side'); break;
			case 'media': case 'info': if (fb.IsPlaying) this.app.show('details'); break;
		}
	}

	// tracks were added, removed or moved: the side may have more or fewer of them
	playlistChanged() {
		if (!this.waveR || !fb.IsPlaying) return;
		if (this.sideTimer) clearTimeout(this.sideTimer);
		this.sideTimer = setTimeout(() => { this.sideTimer = 0; if (this.open) this.refresh(); else { this.readSide(fb.GetNowPlaying()); this.app.repaintRect(this.rect); } }, 300);
	}
	// another track of the side, from where it was clicked
	playAt(t, fr) {
		const hs = plman.GetPlaylistItems(this.side.pl);
		if (t.i >= hs.Count || hs[t.i].RawPath !== t.h.RawPath || hs[t.i].SubSong !== t.h.SubSong) { this.readSide(fb.GetNowPlaying()); return; } // the playlist changed meanwhile
		this.jump = { id: this.waveId(t.h), at: t.len * fr, by: Date.now() + 5000 };
		plman.ExecutePlaylistDefaultAction(this.side.pl, t.i);
	}
	// called when a track starts
	started() {
		const j = this.jump; this.jump = null; this.going = null; this.aim = null; this.beat = null;
		if (this.goTimer) { clearTimeout(this.goTimer); this.goTimer = 0; }
		if (j && Date.now() < j.by && j.id === this.waveId(fb.GetNowPlaying()) && j.at > 1) fb.PlaybackTime = j.at;
	}

	rup(x, y) {
		if (!inRect(x, y, this.seek)) return false;
		this.barMenu(x, y);
		return true;
	}

	wheel(step) {
		if (this.hover === 'vol' || this.hover === 'mute') this.setVolFrac(this.volFrac() + step * 0.05);
		else if (this.hover === 'seek' && fb.IsPlaying && Loops.len > 0) this.goTo(this.at + step * 5, 150);
	}
}

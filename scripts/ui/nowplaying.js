'use strict';
// One now-playing bar, shown on every screen:
// cover thumbnail, title and artist, controls, seekbar with times, volume.

const TF_NP_TITLE = fb.TitleFormat('[%title%]');
const TF_NP_SUB = fb.TitleFormat('[%artist%][  ·  %album%][  ·  %date%]');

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
		this.vol = { x: x + w - vw - gu(3), y: y + Math.floor(h / 2) - gu(1), w: vw, h: gu(2) };
		this.volIcon = { x: this.vol.x - gu(4), y: this.vol.y - gu(1), w: gu(4), h: gu(4), tip: 'Mute' };
		// what the release was issued on, as a picture of it (ui/media.js), between the cover and the title
		const ms = gu(5.5);
		this.mediaR = { x: this.coverR.x + cs + gu(2), y: y + Math.floor((h - ms) / 2), w: ms, h: ms };
		this.textR = { x: this.coverR.x + cs + gu(2), y, w: Math.max(0, cx - (this.coverR.x + cs + gu(4))), h };
	}

	orderMenu(x, y) {
		const m = new SkinMenu();
		ORDER_NAMES.forEach((n, i) => m.AppendMenuItem(i === plman.PlaybackOrder ? 0x8 : 0, i + 1, n));
		m.Track(x, y, id => { if (id > 0) { plman.PlaybackOrder = id - 1; this.app.repaintRect(this.rect); } });
	}

	refresh() {
		const h = fb.GetNowPlaying();
		this.title = h ? TF_NP_TITLE.Eval() : '';
		this.sub = h ? Names.strip(TF_NP_SUB.Eval()) : '';
		this.q = h ? audioQuality(fb.TitleFormat(TF_QUALITY).EvalWithMetadb(h)) : '';
		this.format = h ? fb.TitleFormat('$if2(%discogs_format%,%media%)').EvalWithMetadb(h) : '';
		this.media = Media.kindOf(this.format);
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

	paint(gr) {
		const c = Theme.c, f = Theme.f, r = this.rect;
		gr.FillSolidRect(r.x, r.y, r.w, r.h, c.side);
		gr.FillSolidRect(r.x, r.y, r.w, 1, c.line);
		const playing = fb.IsPlaying;
		drawCover(gr, playing ? this.cover : null, this.coverR.x, this.coverR.y, this.coverR.w);
		let t = this.textR;
		if (playing && this.media) {
			const m = this.mediaR, draw = g => Media.draw(g, this.media, m.x, m.y, m.w, fb.IsPlaying && !fb.IsPaused && !Settings.get('motion.reduce') ? fb.PlaybackTime : 0);
			if (Paint.building && this.timer) Paint.motion.push({ draw }); else draw(gr);
			t = { x: t.x + m.w + gu(1.5), y: t.y, w: t.w - m.w - gu(1.5), h: t.h };
		}
		if (playing) {
			const bw = badgeWidth(gr, this.q), tw = Math.min(textW(gr, this.title, f.bodyBold), t.w - (bw ? bw + gu(1) : 0));
			txt(gr, this.title, f.bodyBold, c.text, t.x, t.y + gu(2), tw + px(2), px(20));
			if (bw && tw > 0) drawQualityBadge(gr, this.q, t.x + tw + gu(1), t.y + gu(2), BADGE_H());
			txt(gr, this.sub, f.small, c.dim, t.x, t.y + gu(2) + px(22), t.w, px(18));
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
		const len = playing ? fb.PlaybackLength : 0, pos = playing ? fb.PlaybackTime : 0;
		const s = this.seek, th = px(4), ty = s.y + Math.floor((s.h - th) / 2);
		if (c.style === 'gate') {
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
		txt(gr, playing ? fmtTime(pos) : '', f.small, c.dim, this.timeL.x, this.timeL.y, this.timeL.w, this.timeL.h, DT.right | DT_LINE);
		txt(gr, playing && len > 0 ? fmtTime(len) : '', f.small, c.dim, this.timeR.x, this.timeR.y, this.timeR.w, this.timeR.h, DT.left | DT_LINE);
		// volume (fb.Volume is in dB: -100 .. 0); draw on a perceptual scale
		const v = this.vol, vf = this.volFrac();
		txt(gr, fb.Volume <= -100 ? ICON.mute : ICON.volume, f.icon, this.hover === 'mute' ? c.text : c.dim, this.volIcon.x, this.volIcon.y, this.volIcon.w, this.volIcon.h, DT.center | DT_LINE);
		const vy = v.y + Math.floor((v.h - th) / 2);
		roundRect(gr, v.x, vy, v.w, th, px(2), c.line);
		roundRect(gr, v.x, vy, Math.round(v.w * vf), th, px(2), this.hover === 'vol' || this.drag === 'vol' ? c.accent : c.dim);
	}

	// the record, reel or cassette hubs turn while the music plays: only their square is redrawn
	motion() {
		const on = fb.IsPlaying && !fb.IsPaused && this.media && Media.moves(this.media) && !Settings.get('motion.reduce');
		if (on && !this.timer) {
			this.timer = window.SetInterval(() => {
				if (Paint.overlay() || !this.mediaR) return;
				const m = this.mediaR;
				Paint.motionRect({ x: m.x, y: m.y, w: m.w, h: m.h });
			}, 50);
		} else if (!on && this.timer) {
			window.ClearInterval(this.timer); this.timer = 0;
			if (this.mediaR) this.app.repaintRect(this.mediaR);
		}
	}

	volFrac() { return fb.Volume <= -100 ? 0 : Math.pow(10, fb.Volume / 50); }
	setVolFrac(fr) { fr = Math.max(0, Math.min(1, fr)); fb.Volume = fr <= 0.001 ? -100 : 50 * Math.log10(fr); }

	hit(x, y) {
		for (const k in this.btn) if (inRect(x, y, this.btn[k])) return k;
		const grow = r => ({ x: r.x - px(4), y: r.y - px(6), w: r.w + px(8), h: r.h + px(12) });
		if (inRect(x, y, grow(this.seek))) return 'seek';
		if (inRect(x, y, grow(this.vol))) return 'vol';
		if (inRect(x, y, this.volIcon)) return 'mute';
		if (fb.IsPlaying && this.media && inRect(x, y, this.mediaR)) return 'media';
		if (inRect(x, y, this.coverR) || inRect(x, y, this.textR)) return 'info';
		return '';
	}

	move(x, y) {
		if (this.drag) { this.dragTo(x); return; }
		const h = this.hit(x, y);
		if (h !== this.hover) { this.hover = h; this.app.repaintRect(this.rect); }
		if (h === 'media') { this.app.tooltip(Media.name(this.media) + (this.format ? '\n' + this.format : '')); return; }
		const tips = { seek: 'Seek', vol: 'Volume ' + Math.round(this.volFrac() * 100) + '%', info: 'Show what is playing in Details' };
		this.app.tooltip(h === 'order' ? 'Playback order: ' + ORDER_NAMES[plman.PlaybackOrder] : this.btn[h] ? this.btn[h].tip : (h === 'mute' ? 'Mute' : (tips[h] || '')));
	}

	leave() { if (this.hover) { this.hover = ''; this.app.repaintRect(this.rect); } }

	down(x, y) {
		const h = this.hit(x, y);
		if (h === 'seek' || h === 'vol') { this.drag = h; this.dragTo(x); return true; }
		return false;
	}

	dragTo(x) {
		if (this.drag === 'seek' && fb.IsPlaying && fb.PlaybackLength > 0) {
			fb.PlaybackTime = fb.PlaybackLength * Math.max(0, Math.min(1, (x - this.seek.x) / this.seek.w));
		} else if (this.drag === 'vol') {
			this.setVolFrac((x - this.vol.x) / this.vol.w);
		}
		this.app.repaintRect(this.rect);
	}

	up(x, y) {
		if (this.drag) { this.drag = ''; this.app.repaintRect(this.rect); return; }
		switch (this.hit(x, y)) {
			case 'play': fb.IsPlaying ? fb.PlayOrPause() : fb.Play(); break;
			case 'prev': fb.Prev(); break;
			case 'next': fb.Next(); break;
			case 'stop': fb.Stop(); break;
			case 'order': this.orderMenu(this.btn.order.x, this.btn.order.y); break;
			case 'mute': fb.VolumeMute(); break;
			case 'media': case 'info': if (fb.IsPlaying) this.app.show('details'); break;
		}
	}

	wheel(step) {
		if (this.hover === 'vol' || this.hover === 'mute') this.setVolFrac(this.volFrac() + step * 0.05);
		else if (this.hover === 'seek' && fb.IsPlaying) fb.PlaybackTime = Math.max(0, fb.PlaybackTime + step * 5);
	}
}

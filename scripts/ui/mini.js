'use strict';
// The mini player: the same window, shrunk to one of three shapes.
//   bar     cover, title, artist, catalogue number; controls under the mouse
//   card    a large cover with the release under it, controls always there
//   sleeve  only the cover; controls under the mouse
// Loaded the first time it is used. While it is on, App (main.js) hands it every
// paint, click and key, and the full window's screens wait underneath, untouched.
//
// Where the full window was is saved in the settings (mini.back) before it shrinks,
// so it comes back right even when foobar2000 is closed while small (Mini.recover).

const MINI_SHAPES = [['bar', 'Bar'], ['card', 'Record card'], ['sleeve', 'Sleeve']];
const MINI_SIZES = ['Small', 'Medium', 'Large'];
const TF_MINI = fb.TitleFormat(['[%title%]', '$if2(%artist%,%album artist%)', '[%album%]', '$if2(%discogs_catalog%,[%catalognumber%])', '$if2(%discogs_label%,[%label%])',
	TAG.YEAR, TAG.POS, '$if2(%discogs_format%,[%media%])', '$meta(discogs_artist_id)', '$meta(discogs_label_id)'].join('$char(1)'));
const TF_MINI_NEXT = fb.TitleFormat('[' + TAG.POS + '  ][%title%]$char(1)[%length%]');

class MiniPlayer {
	constructor(app) {
		this.app = app; this.on = false; this.w = 0; this.h = 0;
		this.over = false; this.hot = ''; this.drag = ''; this.press = null; this.btn = {}; this.d = null;
		this.cover = null; this.coverKey = ''; this.flash = '';
	}

	get shape() { const s = Settings.get('mini.shape'); return MINI_SHAPES.some(m => m[0] === s) ? s : 'bar'; }

	// ------------------------------------------------------------ the window
	// the size of the drawn area for a shape, by the chosen size and the theme's text
	size(shape = this.shape) {
		const k = [0.85, 1, 1.25][Settings.get('mini.size')] || 1, rail = this.rail(shape);
		if (shape === 'bar') { const h = Math.max(px(84 * k), gu(1.5) + this.lineH('bodyBold') + this.lineH('small') * 2 + gu(1.5)); return { w: rail + h + Math.max(px(316 * k), px(280)), h: h + px(6) }; }
		const s = px(280 * k);
		return shape === 'sleeve' ? { w: s, h: s + px(4) } : { w: rail + s, h: s + this.infoH() };
	}
	lineH(f) { return Math.round(Theme.f[f].Height * 1.12); }
	infoH() { return gu(2) + this.lineH('bodyBold') + this.lineH('small') + gu(1) + gu(2.75) + gu(1) + gu(4.5) + gu(1) + gu(3.5); }
	// themes with their own shapes keep a strip of them along the left
	rail(shape = this.shape) { const st = Theme.c.style; return shape === 'sleeve' ? 0 : st === 'console' ? px(18) : st === 'signal' ? px(12) : 0; }

	// the main screen without the taskbar (Windows' own size for a maximised window, less its borders)
	workArea() {
		const m = i => utils.GetSystemMetrics(i), b = 2 * (m(33) + m(92));
		return { x: 0, y: 0, w: Math.min(m(0), m(61) - b), h: Math.min(m(1), m(62) - b) };
	}
	// all screens together
	desktop() { const m = i => utils.GetSystemMetrics(i); return { x: m(76), y: m(77), w: m(78), h: m(79) }; }

	enter() {
		const W = fb.Window;
		if (this.on || this.busy) return;
		if (!W || !W.Move) { fb.ShowPopupMessage('The mini player needs JSplitter 4.4.8 or newer.', MOR.name); return; }
		if (W.IsMinimized) return;
		if (W.Fullscreen) W.Fullscreen = false;
		const max = !!W.IsMaximized;
		if (!max) { this.shrink(false); return; }
		// a maximised window goes back to its normal size first; Windows does that in its own time
		this.busy = true;
		W.Restore();
		let n = 0;
		const wait = () => {
			if (W.IsMaximized && ++n < 40) { setTimeout(wait, 25); return; }
			this.busy = false;
			if (!W.IsMaximized) this.shrink(true);
		};
		setTimeout(wait, 25);
	}

	shrink(max) {
		const W = fb.Window, app = this.app, back = { x: W.X, y: W.Y, w: W.Width, h: W.Height, max, top: !!fb.AlwaysOnTop };
		Settings.set('mini.back', back);
		this.on = true; this.over = false; this.hot = ''; this.drag = ''; this.press = null;
		app.capture = null; app.over = null; app.tooltip('');
		if (MenuHost.active) MenuHost.hide();
		for (const p of [app.palette, app.gallery, app.labelsPanel, app.panel]) if (p && p.open) p.hide();
		if (!Settings.get('window.frameless')) Frame.apply(true);
		try { W.ClearMaximizeButtonArea(); } catch (e) { /* older JSplitter */ }
		app.np.motion();
		this.refresh();
		this.fit(Settings.get('mini.pos'), back);
		this.setTop(Settings.get('mini.pin'));
	}

	// The frame Windows keeps around the drawn area (the part you can't see, and the shadow).
	// The drawn area can follow the window a moment late, and then the difference is far too
	// large: only a believable one counts, otherwise the last good one, or Windows' own sizes.
	frame() {
		const W = fb.Window, w = W.Width - window.Width, h = W.Height - window.Height, most = px(48), m = i => utils.GetSystemMetrics(i);
		if (!W.IsMaximized && w >= 0 && h >= 0 && w <= most && h <= most) this.frameSize = { w, h };
		return this.frameSize || { w: 2 * (m(32) + m(92)), h: m(33) + m(92) + 1 };
	}

	// size the window for the shape. `pos` is where its corner was; null: bottom right of the screen
	fit(pos, near) {
		const W = fb.Window, s = this.size();
		W.MinSize = false; W.MaxSize = false;
		const { w: fw, h: fh } = this.frame(), w = s.w + fw, h = s.h + fh;
		let x, y;
		if (pos) {
			// the corner nearest the edge of the screen stays put when the shape changes
			x = pos.right ? pos.x - w : pos.x; y = pos.bottom ? pos.y - h : pos.y;
		} else {
			const a = this.workArea(), cx = near.x + near.w / 2, cy = near.y + near.h / 2;
			const r = inRect(cx, cy, a) ? a : near; // on another screen: the corner of the window you came from
			x = r.x + r.w - w - gu(2) + Math.floor(fw / 2); y = r.y + r.h - h - gu(2) + Math.floor(fw / 2);
		}
		const d = this.desktop(); // a screen that is no longer there
		x = Math.round(Math.max(d.x, Math.min(x, d.x + d.w - w))); y = Math.round(Math.max(d.y, Math.min(y, d.y + d.h - h)));
		W.Move(x, y, w, h);
		W.MinWidth = w; W.MinHeight = h; W.MaxWidth = w; W.MaxHeight = h;
		W.MinSize = true; W.MaxSize = true;
		// The top edge is Windows' resize handle, and a double-click on it throws the window to
		// the top of the screen. Here it moves the window instead (a double-click reaches dblclk).
		try { W.SetPseudoCaption(0, 0, w, utils.GetSystemMetrics(33) + utils.GetSystemMetrics(92)); } catch (e) { /* older JSplitter */ }
		this.keepPos(); this.watch();
		this.app.layout(); this.app.repaint();
	}
	where() {
		const W = fb.Window, d = this.desktop(), right = W.X + W.Width / 2 > d.x + d.w / 2, bottom = W.Y + W.Height / 2 > d.y + d.h / 2;
		return { x: right ? W.X + W.Width : W.X, y: bottom ? W.Y + W.Height : W.Y, right, bottom };
	}
	// While small: anything else that stretches, maximises or throws the window (a double-click
	// on its bottom edge, Win + arrow keys) is put right, once the mouse button is up.
	watch() {
		const W = fb.Window;
		this.seen = { x: W.X, y: W.Y }; this.odd = 0;
		if (this.watchTimer) return;
		this.watchTimer = window.SetInterval(() => {
			if (!this.on) { window.ClearInterval(this.watchTimer); this.watchTimer = 0; return; }
			if (W.IsMinimized) return;
			if (this.moveTimer || utils.IsKeyPressed(0x01)) { this.held = true; return; } // you are moving it
			const s = this.size(), f = this.frame(), held = this.held; this.held = false;
			const maxed = W.IsMaximized, wrong = maxed || W.Width !== s.w + f.w || W.Height !== s.h + f.h || window.Width !== s.w || window.Height !== s.h;
			// thrown to the top or bottom of the screen: straight up or down, with no button held
			const thrown = !held && W.X === this.seen.x && W.Y !== this.seen.y && (W.Y <= 0 || W.Y + W.Height >= this.workArea().h);
			if (!wrong && !thrown) { this.odd = this.tries = 0; if (W.X !== this.seen.x || W.Y !== this.seen.y) { this.seen = { x: W.X, y: W.Y }; this.keepPos(); } return; }
			if (++this.odd < 2) return; // it may be on its way
			this.odd = 0;
			if ((this.tries = (this.tries || 0) + 1) > 4) return; // something else insists: leave it
			// (also after a throw: Windows would otherwise keep this small size as the normal one,
			// and open foobar2000 with it next time)
			if (maxed || thrown) W.Restore();
			log('mini player: the window was ' + (maxed ? 'maximised' : wrong ? 'the wrong size' : 'thrown to the edge of the screen') + ', put right');
			setTimeout(() => { if (this.on) this.fit(Settings.get('mini.pos')); }, maxed || thrown ? 200 : 0);
		}, 200);
	}
	keepPos() {
		if (!this.on || fb.Window.IsMinimized) return;
		const p = this.where();
		if (JSON.stringify(p) !== JSON.stringify(Settings.get('mini.pos'))) Settings.set('mini.pos', p);
	}

	leaveMini() {
		const back = Settings.get('mini.back');
		if (!this.on) return;
		this.keepPos();
		this.on = false; this.over = false;
		window.ClearTimeout(this.clickTimer || 0); this.clickTimer = 0;
		window.ClearInterval(this.watchTimer || 0); this.watchTimer = 0;
		this.app.capture = null; this.app.over = null; this.app.tooltip('');
		MiniPlayer.restore(back);
		if (!Settings.get('window.frameless')) Frame.apply();
		this.app.layout(); this.app.np.motion(); this.app.repaint();
		if (this.app.backToNow) { this.app.backToNow = false; this.app.nowPlaying(); }
	}
	// the full window as it was
	static restore(back) {
		const W = fb.Window;
		W.MinSize = false; W.MaxSize = false; W.MinWidth = 0; W.MinHeight = 0; W.MaxWidth = 0; W.MaxHeight = 0;
		try { W.ClearPseudoCaption(); } catch (e) { /* older JSplitter */ }
		if (back && back.w > 0) {
			W.Move(back.x, back.y, back.w, back.h);
			fb.AlwaysOnTop = !!back.top;
			if (back.max) W.Maximize();
		}
		Settings.set('mini.back', null);
	}
	// at start, after foobar2000 was closed while small
	static recover() {
		const back = Settings.get('mini.back');
		log('mini player: foobar2000 was closed while small, so the full window is put back (it was ' + fb.Window.Width + 'x' + fb.Window.Height + ')');
		this.restore(back);
		// a window that isn't on the screen yet can't be maximised: as soon as it is
		if (!back || !back.max) return;
		let n = 0;
		const wait = window.SetInterval(() => {
			const W = fb.Window;
			if (W.IsMaximized || ++n > 40) { window.ClearInterval(wait); return; }
			if (window.Width > 0 && W.Width > 0 && !W.IsMinimized) W.Maximize();
		}, 150);
	}
	// foobar2000 is closing, or the skin is reloading: the full window goes back now if it can
	// (mini.back stays saved, so the next start does it again and nobody is left with a small window)
	unload() {
		const back = Settings.get('mini.back');
		try { this.keepPos(); MiniPlayer.restore(back); Settings.set('mini.back', back); } catch (e) { /* the window is already gone */ }
	}

	setTop(on) { try { fb.AlwaysOnTop = !!on; } catch (e) { log('mini player: always on top failed:', e.message); } }
	setShape(id) {
		if (!this.on) return;
		const p = this.where();
		Settings.set('mini.shape', id);
		this.hot = ''; this.app.tooltip('');
		this.refresh();
		this.fit(p);
	}
	nextShape() { const i = MINI_SHAPES.findIndex(m => m[0] === this.shape); return MINI_SHAPES[(i + 1) % MINI_SHAPES.length]; }

	// ------------------------------------------------------------ what is playing
	refresh() {
		if (!this.on) return;
		const flip = fb.IsPlaying ? null : Flip.waiting, h = fb.GetNowPlaying() || (flip && flip.last);
		if (!h) { this.d = null; this.cover = null; this.coverKey = ''; return; }
		const v = TF_MINI.EvalWithMetadb(h).split('\u0001').map(s => (s === '?' ? '' : s));
		const [title, artist, album, catno, label, year, pos, format, artistId, labelId] = v;
		this.d = { title: fb.PlaybackLength > 0 ? title : (App.np.title || title), rawArtist: artist, artist: Names.strip(artist), album, catno: splitLabels(catno)[0] || '',
			label: splitLabels(Names.plainLabels(label))[0] || '', year, pos, kind: Media.kindOf(format), artistId };
		if (flip) { this.d.title = flip.turn; this.d.artist = 'Play for ' + flip.name; }
		this.d.love = !flip && !!artist && !/^various( artists)?$/i.test(artist);
		this.d.next = this.shape === 'card' ? this.nextTrack() : null;
		const s = this.size(), size = this.shape === 'bar' ? s.h - px(6) : s.w - this.rail(), key = h.Path + '|' + h.SubSong + '|' + size;
		if (key === this.coverKey) return;
		if (!this.coverKey.startsWith(h.Path + '|' + h.SubSong + '|')) this.cover = null;
		this.coverKey = key;
		utils.GetAlbumArtAsyncV2(window.ID, h, 0, false).then(res => {
			if (this.coverKey !== key) return;
			this.cover = res && res.image ? makeThumb(res.image, size) : null;
			if (this.on) this.app.repaint();
		}).catch(() => {});
	}
	// the next track, when it can be known: the queue, then the playlist in order
	nextTrack() {
		try {
			let n = null;
			const q = plman.GetPlaybackQueueHandles();
			if (q && q.Count) n = q[0];
			else {
				const loc = plman.GetPlayingItemLocation(), order = plman.PlaybackOrder;
				if (!loc || !loc.IsValid || order > 1) return null;
				const count = plman.PlaylistItemCount(loc.PlaylistIndex);
				let i = loc.PlaylistItemIndex + 1;
				if (i >= count) { if (order !== 1) return null; i = 0; }
				const items = plman.GetPlaylistItems(loc.PlaylistIndex);
				n = items && i < items.Count ? items[i] : null;
			}
			if (!n) return null;
			const [text, len] = TF_MINI_NEXT.EvalWithMetadb(n).split('\u0001');
			return { text, len };
		} catch (e) { return null; }
	}

	// ------------------------------------------------------------ layout
	layout(w, h) {
		this.w = w; this.h = h;
		const shape = this.shape, rail = this.rail(), b = {}, bs = gu(4), ws = gu(3);
		const winRow = (right, y) => ['close', 'full', 'pin', 'shape'].forEach((k, i) => { b[k] = { x: right - (i + 1) * ws, y, w: ws, h: ws }; });
		if (shape === 'bar') {
			const cs = h - px(6), big = gu(4.5);
			this.coverR = { x: rail, y: 0, w: cs, h: cs };
			this.seek = { x: rail, y: cs, w: w - rail, h: px(6) };
			b.play = { x: w - big - gu(1.5), y: Math.floor((cs - big) / 2), w: big, h: big };
			const x = rail + cs + gu(1.5), right = b.play.x - gu(1.5);
			this.textR = { x, y: 0, w: right - x, h: cs };
			const top = Math.max(px(6), Math.floor((cs - ws - bs - gu(0.75)) / 2));
			winRow(right + px(4), top);
			this.timeR = { x, y: top, w: b.shape.x - x, h: ws };
			// love, volume, previous, next: next ends up beside play
			const y = top + ws + gu(0.75), gap = Math.floor((right - x - 4 * bs) / 3);
			['love', 'mute', 'prev', 'next'].forEach((k, i) => { b[k] = { x: i === 3 ? right - bs : x + i * (bs + gap) - (i === 0 ? px(6) : 0), y, w: bs, h: bs }; });
		} else {
			const cs = w - rail;
			this.coverR = { x: rail, y: 0, w: cs, h: cs };
			winRow(w - gu(1), gu(1));
			if (shape === 'card') {
				this.seek = { x: rail, y: cs, w: cs, h: px(5) };
				const big = gu(4.5), x = rail + gu(1.75), iw = cs - gu(3.5);
				this.textR = { x, y: cs + gu(1.5), w: iw, h: h - cs - gu(1.5) };
				const y = this.textR.y + this.lineH('bodyBold') + this.lineH('small') + gu(1) + gu(2.75) + gu(1);
				b.play = { x: x + Math.floor((iw - big) / 2), y, w: big, h: big };
				const oy = y + Math.floor((big - bs) / 2), step = Math.floor((iw - bs) / 4);
				[['love', 0], ['prev', 1], ['next', 3], ['mute', 4]].forEach(([k, i]) => { b[k] = { x: i === 4 ? x + iw - bs + px(6) : x + i * step - (i === 0 ? px(6) : 0), y: oy, w: bs, h: bs }; });
				this.nextR = { x, y: y + big + gu(1), w: iw, h: gu(3.5) };
			} else {
				this.seek = { x: 0, y: cs, w, h: px(4) };
				const big = gu(4.5), ph = gu(1.25) + this.lineH('small') * 2 + gu(0.5) + big + gu(1.25);
				this.plate = { x: 0, y: cs - ph, w, h: ph };
				const y = cs - gu(1.25) - big, mid = Math.floor(w / 2), oy = y + Math.floor((big - bs) / 2), step = Math.floor((w - gu(3) - bs) / 4), x = gu(1.5);
				b.play = { x: mid - Math.floor(big / 2), y, w: big, h: big };
				[['love', 0], ['prev', 1], ['next', 3], ['mute', 4]].forEach(([k, i]) => { b[k] = { x: x + i * step, y: oy, w: bs, h: bs }; });
			}
		}
		this.btn = b;
	}

	// ------------------------------------------------------------ painting
	paint(gr) {
		const c = Theme.c, shape = this.shape, rail = this.rail();
		gr.FillSolidRect(0, 0, this.w, this.h, c.side);
		if (rail) this.paintRail(gr, rail);
		drawCover(gr, fb.IsPlaying ? this.cover || this.app.np.cover : null, this.coverR.x, this.coverR.y, this.coverR.w);
		if (shape === 'bar') this.paintBar(gr); else if (shape === 'card') this.paintCard(gr); else this.paintSleeve(gr);
		this.paintSeek(gr);
		// over the cover: the window buttons on a dark plate, and the volume while it changes
		if (shape !== 'bar' && this.over) {
			const a = this.btn.shape, z = this.btn.close;
			roundRect(gr, a.x - px(3), a.y - px(3), z.x + z.w - a.x + px(6), a.h + px(6), px(6), rgb(0, 0, 0, 165));
			this.windowButtons(gr, rgb(225, 225, 225), rgb(255, 255, 255));
		}
		if (this.flash && shape !== 'bar') {
			const f = Theme.f.bodyBold, tw = textW(gr, this.flash, f) + gu(3);
			roundRect(gr, this.coverR.x + gu(1), gu(1), tw, gu(3.75), px(6), rgb(0, 0, 0, 175));
			txt(gr, this.flash, f, rgb(255, 255, 255), this.coverR.x + gu(1), gu(1), tw, gu(3.75), DT.center | DT_LINE);
		}
	}

	paintRail(gr, w) {
		const c = Theme.c;
		if (c.style === 'signal') { gr.FillSolidRect(0, 0, w, this.h, c.band); return; }
		// console: a short column of blocks, the outer corners rounded
		const bl = c.blocks.length ? c.blocks : [c.accent2], gap = px(3), n = this.shape === 'bar' ? 3 : 6, bw = w - px(5), h = (this.h - gap * (n + 1)) / n;
		gr.FillSolidRect(0, 0, w, this.h, c.bg);
		for (let i = 0; i < n; i++) {
			const y = Math.round(gap + i * (h + gap)), bh = Math.round(gap + (i + 1) * (h + gap)) - gap - y, col = bl[i % bl.length];
			if (i === 0 || i === n - 1) {
				const r = Math.min(px(6), Math.floor(bw / 2), bh);
				roundRect(gr, px(2), y, bw, bh, r, col);
				gr.FillSolidRect(px(2) + r, y, bw - r, bh, col);
				gr.FillSolidRect(px(2), i === 0 ? y + r : y, bw, bh - r, col);
			} else gr.FillSolidRect(px(2), y, bw, bh, col);
		}
	}

	// the catalogue number in an outline, then the rest of the line; returns nothing
	paintCat(gr, x, y, w, h, rest) {
		const c = Theme.c, f = Theme.f, d = this.d;
		let left = x;
		if (d.catno) {
			const cw = Math.min(textW(gr, d.catno, f.small) + gu(1.5), Math.floor(w * 0.6));
			if (c.square) gr.DrawRect(x, y, cw, h - 1, 1, c.accent);
			else { gr.SetSmoothingMode(4); gr.DrawRoundRect(x, y, cw, h - 1, px(4), px(4), 1, c.accent); gr.SetSmoothingMode(0); }
			txt(gr, d.catno, f.small, c.accent, x + px(4), y, cw - px(8), h, DT.center | DT_LINE);
			left += cw + gu(1);
		}
		txt(gr, rest.filter(Boolean).join('  ·  '), f.small, c.dim, left, y, x + w - left, h);
	}

	paintBar(gr) {
		const c = Theme.c, f = Theme.f, t = this.textR, d = this.d;
		if (this.over || this.drag) {
			txt(gr, this.flash || this.timeText(), f.small, c.dim, this.timeR.x, this.timeR.y, this.timeR.w, this.timeR.h);
			this.windowButtons(gr, c.dim, c.text);
			this.controls(gr, c.dim, c.text, ['love', 'mute', 'prev', 'next', 'play']);
			return;
		}
		if (d && fb.IsPlaying) {
			const a = this.lineH('bodyBold'), b = this.lineH('small'), chip = Math.max(b, gu(2.5)), y = Math.floor((t.h - a - b - chip - gu(0.75)) / 2);
			txt(gr, d.title, f.bodyBold, c.text, t.x, y, t.w, a);
			txt(gr, d.artist, f.small, c.dim, t.x, y + a, t.w, b);
			this.paintCat(gr, t.x, y + a + b + gu(0.75), t.w, chip, [d.year, d.pos]);
		} else txt(gr, 'Nothing playing', f.body, c.dim, t.x, t.y, t.w, t.h);
		this.controls(gr, c.dim, c.text, ['play']);
	}

	paintCard(gr) {
		const c = Theme.c, f = Theme.f, t = this.textR, d = this.d;
		const a = this.lineH('bodyBold'), b = this.lineH('small');
		if (d && fb.IsPlaying) {
			const ms = d.kind ? gu(2.75) : 0;
			txt(gr, d.title, f.bodyBold, c.text, t.x, t.y, t.w, a);
			txt(gr, [d.artist, d.album].filter(Boolean).join('  ·  '), f.small, c.dim, t.x, t.y + a, t.w, b);
			this.paintCat(gr, t.x, t.y + a + b + gu(1), t.w - (ms ? ms + gu(1) : 0), gu(2.75), [d.label, d.year]);
			if (ms) Media.draw(gr, d.kind, t.x + t.w - ms, t.y + a + b + gu(1), ms);
		} else txt(gr, 'Nothing playing', f.body, c.dim, t.x, t.y, t.w, a + b);
		this.controls(gr, c.dim, c.text, ['love', 'prev', 'play', 'next', 'mute']);
		const n = this.nextR;
		gr.FillSolidRect(n.x, n.y, n.w, 1, c.line);
		if (!fb.IsPlaying) return;
		// under the mouse: the time; otherwise what comes next
		const time = this.timeText(), right = this.over || !d || !d.next ? time : d.next.len;
		const rw = textW(gr, right, f.small) + px(4);
		txt(gr, !this.over && d && d.next ? 'Next:  ' + d.next.text : d && d.pos ? 'Track ' + d.pos : '', f.small, c.dim, n.x, n.y + 1, n.w - rw - gu(1), n.h);
		txt(gr, right, f.small, c.dim, n.x + n.w - rw, n.y + 1, rw, n.h, DT.right | DT_LINE);
	}

	paintSleeve(gr) {
		if (!this.over && !this.drag) return;
		const f = Theme.f, p = this.plate, d = this.d, white = rgb(255, 255, 255), soft = rgb(215, 215, 215), h = this.lineH('small');
		gr.FillSolidRect(p.x, p.y, p.w, p.h, rgb(0, 0, 0, 175));
		if (d && fb.IsPlaying) {
			txt(gr, d.title, f.small, white, p.x + gu(1.5), p.y + gu(1.25), p.w - gu(3), h, DT.center | DT_LINE);
			txt(gr, [d.artist, d.catno].filter(Boolean).join('  ·  '), f.small, soft, p.x + gu(1.5), p.y + gu(1.25) + h, p.w - gu(3), h, DT.center | DT_LINE);
		} else txt(gr, 'Nothing playing', f.small, soft, p.x, p.y + gu(1.25), p.w, h * 2, DT.center | DT_LINE);
		this.controls(gr, soft, white, ['love', 'prev', 'play', 'next', 'mute'], true);
	}

	timeText() { if (!fb.IsPlaying) return ''; const l = fb.PlaybackLength; return fmtTime(fb.PlaybackTime) + (l > 0 ? ' / ' + fmtTime(l) : ''); }

	controls(gr, col, hot, keys, onImage) {
		const c = Theme.c, f = Theme.f;
		for (const k of keys) {
			const b = this.btn[k], h = this.hot === k;
			if (k === 'play') {
				const fill = h ? mix(c.accent, c.text, 0.15) : c.accent;
				if (c.square) gr.FillSolidRect(b.x, b.y, b.w, b.h, fill);
				else { gr.SetSmoothingMode(4); gr.FillEllipse(b.x, b.y, b.w - 1, b.h - 1, fill); gr.SetSmoothingMode(0); }
				drawPlayPause(gr, b, fb.IsPlaying && !fb.IsPaused, c.onAccent);
				continue;
			}
			if (h) roundRect(gr, b.x, b.y, b.w, b.h, px(6), onImage ? rgb(255, 255, 255, 45) : c.hover);
			if (k === 'love') {
				if (!this.d || !this.d.love) continue;
				const on = !!LovedLabels.artist(this.d.rawArtist, this.d.artistId);
				txt(gr, on ? '\uEB52' : '\uEB51', f.icon, on ? (onImage ? hot : c.accent) : h ? hot : col, b.x, b.y, b.w, b.h, DT.center | DT_LINE);
			} else txt(gr, k === 'mute' ? (fb.Volume <= -100 ? ICON.mute : ICON.volume) : ICON[k], f.icon, h ? hot : col, b.x, b.y, b.w, b.h, DT.center | DT_LINE);
		}
	}

	windowButtons(gr, col, hot) {
		const icons = Theme.f.icon.Name;
		if (!this.small || this.small.Name !== icons) this.small = gdi.Font(icons, px(12), 0);
		for (const k of ['shape', 'pin', 'full', 'close']) {
			const b = this.btn[k], h = this.hot === k, pinned = k === 'pin' && fb.AlwaysOnTop;
			if (h) roundRect(gr, b.x, b.y, b.w, b.h, px(4), k === 'close' ? rgb(196, 43, 28) : this.shape === 'bar' ? Theme.c.hover : rgb(255, 255, 255, 50));
			const ink = h ? (k === 'close' ? rgb(255, 255, 255) : hot) : pinned && this.shape === 'bar' ? Theme.c.accent : pinned ? hot : col;
			if (k === 'shape') { this.shapeIcon(gr, b, ink); continue; }
			txt(gr, k === 'pin' ? (pinned ? '\uE840' : '\uE718') : k === 'full' ? '\uE740' : '\uE8BB', this.small, ink, b.x, b.y, b.w, b.h, DT.center | DT_LINE);
		}
	}
	// a small picture of the shape you get next
	shapeIcon(gr, b, col) {
		const next = this.nextShape()[0], u = px(1), cx = b.x + Math.floor(b.w / 2), cy = b.y + Math.floor(b.h / 2);
		if (next === 'bar') { gr.DrawRect(cx - 7 * u, cy - 3 * u, 13 * u, 6 * u, u, col); gr.FillSolidRect(cx - 7 * u, cy - 3 * u, 6 * u, 6 * u, col); }
		else if (next === 'card') { gr.DrawRect(cx - 5 * u, cy - 7 * u, 9 * u, 13 * u, u, col); gr.FillSolidRect(cx - 5 * u, cy - 7 * u, 9 * u, 8 * u, col); }
		else gr.FillSolidRect(cx - 5 * u, cy - 5 * u, 11 * u, 11 * u, col);
	}

	// how far the song is, along the edge, in the theme's own manner (as in ui/nowplaying.js)
	paintSeek(gr) {
		const c = Theme.c, s = this.seek, len = fb.IsPlaying ? fb.PlaybackLength : 0, fr = len > 0 ? Math.max(0, Math.min(1, this.drag === 'seek' && this.aim !== null ? this.aim : this.app.np.at / len)) : 0;
		const thick = this.hot === 'seek' || this.drag === 'seek' ? s.h : Math.min(s.h, px(3)), y = s.y + s.h - thick;
		gr.FillSolidRect(s.x, s.y, s.w, s.h, c.style === 'console' ? c.bg : c.side);
		if (c.style === 'gate') {
			const n = 9, gap = px(3), w = (s.w - gap * (n - 1)) / n, lit = len > 0 ? Math.min(n, Math.floor(n * fr + 1e-6) + (fr > 0 ? 1 : 0)) : 0;
			for (let i = 0; i < n; i++) { const x0 = Math.round(s.x + i * (w + gap)); gr.FillSolidRect(x0, y, Math.round(s.x + i * (w + gap) + w) - x0, thick, i < lit ? c.accent : c.line); }
		} else if (c.style === 'signal') {
			const d = px(3), n = Math.floor((s.w + d) / (2 * d)), lit = Math.round(n * fr);
			for (let i = 0; i < n; i++) gr.FillSolidRect(s.x + i * 2 * d, y, d, thick, i < lit ? c.accent : c.line);
		} else {
			gr.FillSolidRect(s.x, y, s.w, thick, c.line);
			gr.FillSolidRect(s.x, y, Math.round(s.w * fr), thick, c.accent);
		}
	}

	// ------------------------------------------------------------ mouse and keys
	hit(x, y) {
		const s = this.seek;
		if (fb.IsPlaying && inRect(x, y, { x: s.x, y: s.y - px(3), w: s.w, h: s.h + px(6) })) return 'seek';
		for (const k in this.btn) if (inRect(x, y, this.btn[k]) && !(k === 'love' && !(this.d && this.d.love))) return k;
		return inRect(x, y, this.coverR) ? 'cover' : '';
	}
	tip(k) {
		const d = this.d;
		switch (k) {
			case 'love': return LovedLabels.artist(d.rawArtist, d.artistId) ? `${d.artist}: an artist you love` : `Love ${d.artist}`;
			case 'mute': return this.volText() + '\nScroll to change it, click to mute';
			case 'prev': return 'Previous'; case 'next': return 'Next'; case 'play': return 'Play / pause';
			case 'shape': return 'Change to: ' + this.nextShape()[1];
			case 'pin': return fb.AlwaysOnTop ? 'Stays on top of other windows. Click to turn that off' : 'Keep on top of other windows';
			case 'full': return 'Back to the full window (Esc)';
			case 'close': return 'Close foobar2000';
			default: return '';
		}
	}
	volText() { return 'Volume ' + Math.round(this.app.np.volFrac() * 100) + '%'; }

	move(x, y) {
		if (this.drag === 'seek') { this.seekTo(x); return; }
		if (this.press) {
			// dragging anything but the controls moves the window
			if (Math.abs(x - this.press.x) + Math.abs(y - this.press.y) > px(4)) { this.press = null; this.app.capture = null; this.startMove(); }
			return;
		}
		const h = this.hit(x, y);
		if (h !== this.hot || !this.over) { this.hot = h; this.over = true; this.app.repaint(); }
		this.app.tooltip(this.tip(h));
	}
	leave() { if (this.over || this.hot) { this.over = false; this.hot = ''; this.app.repaint(); } }

	startMove() {
		this.app.tooltip('');
		fb.Window.MoveStart();
		// Windows moves the window from here on; when the button is let go, remember the place
		if (this.moveTimer) return;
		this.moveTimer = window.SetInterval(() => {
			if (utils.IsKeyPressed(0x01)) return;
			window.ClearInterval(this.moveTimer); this.moveTimer = 0;
			if (!this.on) return;
			const W = fb.Window, s = this.size();
			if (W.IsMaximized) { W.Restore(); setTimeout(() => { if (this.on) this.fit(Settings.get('mini.pos')); }, 200); return; } // dropped on the top edge
			if (window.Width !== s.w || window.Height !== s.h) this.fit(this.where()); // dropped on a side
			else this.keepPos();
		}, 150);
	}

	down(x, y) {
		const h = this.hit(x, y);
		if (h === 'seek') { this.drag = 'seek'; this.seekTo(x); return true; }
		this.press = { x, y, h };
		return true;
	}
	seekTo(x) {
		this.aim = fb.IsPlaying && fb.PlaybackLength > 0 ? Math.max(0, Math.min(1, (x - this.seek.x) / this.seek.w)) : null; // the music jumps when the button is let go
		this.app.repaint();
	}
	up(x, y) {
		if (this.drag) { const a = this.aim; this.drag = ''; this.aim = null; if (a !== null && fb.IsPlaying) this.app.np.goTo(a * fb.PlaybackLength); this.app.repaint(); return; }
		const p = this.press, h = this.hit(x, y);
		this.press = null;
		if (!p || p.h !== h) return;
		switch (h) {
			case 'play': Flip.toggle(); break;
			case 'prev': fb.Prev(); break;
			case 'next': fb.Next(); break;
			case 'mute': fb.VolumeMute(); break;
			case 'love': LovedLabels.toggleArtist(this.d.rawArtist, this.d.artistId); this.app.repaint(); break;
			case 'pin': Settings.set('mini.pin', !fb.AlwaysOnTop); this.setTop(!fb.AlwaysOnTop); this.app.repaint(); break;
			case 'shape': this.setShape(this.nextShape()[0]); break;
			case 'full': this.leaveMini(); break;
			case 'close': this.keepPos(); fb.Window.Close(); break;
			// a click on the cover changes the shape, unless it turns out to be a double-click
			case 'cover': window.ClearTimeout(this.clickTimer || 0); this.clickTimer = window.SetTimeout(() => { this.clickTimer = 0; if (this.on) this.setShape(this.nextShape()[0]); }, 280); break;
		}
	}
	dblclk(x, y) {
		const h = this.hit(x, y);
		window.ClearTimeout(this.clickTimer || 0); this.clickTimer = 0;
		if (h === 'cover' || h === '') { this.app.capture = null; this.app.skipUp = true; this.leaveMini(); }
		else this.down(x, y); // quick clicks on a button are two clicks
	}
	rup(x, y) {
		if (utils.IsKeyPressed(0x10)) return false; // Shift: JSplitter's own menu
		// Windows menus here: they can be larger than the window
		const m = window.CreatePopupMenu(), size = window.CreatePopupMenu(), h = fb.GetNowPlaying();
		MINI_SHAPES.forEach(([id, name], i) => m.AppendMenuItem(id === this.shape ? 0x8 : 0, 1 + i, name));
		MINI_SIZES.forEach((n, i) => size.AppendMenuItem(i === Settings.get('mini.size') ? 0x8 : 0, 10 + i, n));
		size.AppendTo(m, 0x10, 'Size');
		m.AppendMenuItem(fb.AlwaysOnTop ? 0x8 : 0, 20, 'Keep on top');
		m.AppendMenuSeparator();
		if (h) {
			const cmds = window.CreatePopupMenu(), cm = fb.CreateContextMenuManager(), l = fb.CreateHandleList(); l.Add(h);
			cm.InitContext(l); cm.BuildMenu(cmds, 1000, 6000); cmds.AppendTo(m, 0x10, 'This track'); this.cm = cm;
		}
		m.AppendMenuItem(0, 30, 'Back to the full window\tEsc');
		const id = m.TrackPopupMenu(x, y);
		if (id >= 1000) this.cm.ExecuteByID(id - 1000);
		else if (id >= 1 && id <= 3) this.setShape(MINI_SHAPES[id - 1][0]);
		else if (id >= 10 && id <= 12) { const p = this.where(); Settings.set('mini.size', id - 10); this.refresh(); this.fit(p); }
		else if (id === 20) { Settings.set('mini.pin', !fb.AlwaysOnTop); this.setTop(!fb.AlwaysOnTop); this.app.repaint(); }
		else if (id === 30) this.leaveMini();
		this.cm = null;
		return true;
	}
	wheel(step) {
		const np = this.app.np;
		np.setVolFrac(np.volFrac() + step * 0.05);
		this.flash = this.volText();
		window.ClearTimeout(this.flashTimer || 0);
		this.flashTimer = window.SetTimeout(() => { this.flash = ''; if (this.on) this.app.repaint(); }, 1200);
		this.app.repaint();
	}
	key(vkey) {
		if (vkey === 0x1B) this.leaveMini();
		else if (vkey === 0x20) Flip.toggle();
		else if ((vkey === 0x25 || vkey === 0x27) && fb.IsPlaying) fb.PlaybackTime = Math.max(0, fb.PlaybackTime + (vkey === 0x27 ? 5 : -5));
		else if (vkey === 0x26 || vkey === 0x28) this.wheel(vkey === 0x26 ? 1 : -1);
	}
}

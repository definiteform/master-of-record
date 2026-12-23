'use strict';
// Lyrics screen: the lyrics of the playing track (or the selected one when
// nothing plays).
//
// Where lyrics come from, first found wins:
//   tags      SYNCEDLYRICS, LYRICS, UNSYNCEDLYRICS, UNSYNCED LYRICS
//   files     "<track name>.lrc", then "<track name>.txt", next to the track
//   LRCLIB    looked up online while this screen is open, then kept (core/onlinelyrics.js);
//             Settings, Lyrics turns it off
// Lyrics with [mm:ss.xx] times are synced: the line being sung is lit and kept
// in view, and clicking a line jumps there. Plain lyrics simply scroll.
// The header shows who wrote them, from the Discogs credits.

const LYRIC_TAGS = ['SYNCEDLYRICS', 'LYRICS', 'UNSYNCEDLYRICS', 'UNSYNCED LYRICS'];
const LYRIC_SIZES = [18, 22, 28];
const LYRIC_SIZE_NAMES = ['Small', 'Medium', 'Large'];
const WRITER_RE = /lyrics|words|written|writer|composed|music by|songwriter/i;
const TF_LYRIC_HEAD = fb.TitleFormat('%title%\u0001%artist%\u0001%album%\u0001' + TAG.YEAR + '\u0001%discogs_track_credits%\u0001%discogs_release_credits%');

// "[01:02.50]" -> 62.5 ; several times on one line are allowed
function parseLrc(text) {
	const lines = [], meta = {};
	let offset = 0;
	for (const raw of text.split(/\r?\n/)) {
		const times = [];
		let rest = raw, m;
		while ((m = /^\s*\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/.exec(rest))) {
			times.push(+m[1] * 60 + +m[2] + (m[3] ? +('0.' + m[3]) : 0));
			rest = rest.slice(m[0].length);
		}
		if (times.length) { for (const t of times) lines.push({ t, text: rest.replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>\s?/g, '').trim() }); continue; } // <times> are per word
		const tag = /^\s*\[([a-z]+):(.*)\]\s*$/i.exec(raw);
		if (tag) { meta[tag[1].toLowerCase()] = tag[2].trim(); if (tag[1].toLowerCase() === 'offset') offset = (parseInt(tag[2], 10) || 0) / 1000; }
	}
	lines.forEach(l => { l.t = Math.max(0, l.t - offset); });
	lines.sort((a, b) => a.t - b.t);
	return { lines, meta };
}

class LyricsScreen {
	constructor(app) {
		this.app = app; this.rect = null; this.h = null; this.key = '';
		this.lines = []; this.synced = false; this.source = ''; this.head = null; this.writers = [];
		this.scroll = 0; this.target = 0; this.contentH = 0; this.sb = new SkinScroll();
		this.hits = []; this.hot = ''; this.cur = -1; this.userAt = 0; this.timer = 0;
		this.cover = null; this.coverKey = ''; this.fonts = {}; this.geo = null;
		this.q = null; this.net = ''; this.online = false; this.netTimer = 0; // the online look-up: '' | looking | none | instrumental | error | off
	}

	layout(x, y, w, h) {
		this.rect = { x, y, w, h };
		this.headR = { x: x + gu(4), y: y + gu(3), w: w - gu(8), h: gu(11) };
		this.areaR = { x, y: y + gu(15), w, h: h - gu(15) };
		this.geo = null;
	}

	onShow() { this.pick(); this.lookOnline(); this.startTimer(); }

	// ------------------------------------------------------------ which track
	pick() {
		let h = fb.GetNowPlaying();
		if (!h && plman.ActivePlaylist >= 0) {
			const i = plman.GetPlaylistFocusItemIndex(plman.ActivePlaylist);
			if (i >= 0) h = plman.GetPlaylistItems(plman.ActivePlaylist)[i];
		}
		const key = h ? h.Path + '|' + h.SubSong : '';
		if (key === this.key) return;
		this.key = key; this.h = h;
		this.load(h);
		this.lookOnline();
		this.app.repaintRect(this.rect);
	}

	// ------------------------------------------------------------ data
	load(h) {
		const t0 = Date.now();
		this.lines = []; this.synced = false; this.source = ''; this.head = null; this.writers = [];
		this.scroll = this.target = 0; this.cur = -1; this.userAt = 0; this.geo = null;
		this.q = null; this.net = ''; this.online = false;
		if (!h) return;
		const v = TF_LYRIC_HEAD.EvalWithMetadb(h).split('\u0001').map(s => (s === '?' ? '' : s));
		this.head = { title: v[0], artist: Names.strip(v[1]), album: v[2], year: v[3] };
		// who wrote it, from the Discogs credits (track credits first)
		const seen = new Set();
		for (const s of [v[4], v[5]]) for (const [role, names] of parseCredits(s)) {
			if (!WRITER_RE.test(role)) continue;
			const k = role + names.join(); if (seen.has(k)) continue; seen.add(k);
			this.writers.push([role, names.join(', ')]);
		}
		let text = '', from = '';
		try {
			const fi = h.GetFileInfo();
			for (const tag of LYRIC_TAGS) {
				const i = fi.MetaFind(tag);
				if (i >= 0) { const val = fi.MetaValue(i, 0); if (val && val.trim()) { text = val; from = `the ${tag} tag`; break; } }
			}
		} catch (e) { log('lyrics: tags not readable:', e.message); }
		if (!text && /^[a-z]:\\|^\\\\/i.test(h.Path)) {
			const base = h.Path.replace(/\.[^.\\]+$/, '');
			for (const ext of ['.lrc', '.txt']) {
				if (utils.IsFile(base + ext)) {
					try { text = utils.ReadTextFile(base + ext, 65001); } catch (e) { text = ''; }
					if (text && text.trim()) { from = base.split('\\').pop() + ext; break; }
				}
			}
		}
		if (!text) {
			log(`lyrics: none with the track (${Date.now() - t0} ms)`);
			if (v[0] && v[1]) this.q = { title: v[0], artist: Names.strip(v[1]), album: v[2], secs: h.Length > 0 ? h.Length : 0 };
			return;
		}
		this.setText(text, from);
		log(`lyrics: ${this.lines.length} lines, ${this.synced ? 'synced' : 'plain'}, from ${from} in ${Date.now() - t0} ms`);
	}

	setText(text, from) {
		const lrc = parseLrc(text);
		if (lrc.lines.length >= 2) { this.lines = lrc.lines; this.synced = true; }
		else this.lines = cleanDiscogsMarkup(text).replace(/\r/g, '').trim().split('\n').map(s => ({ t: null, text: s.trim() }));
		this.source = (this.synced ? 'Synced lyrics' : 'Lyrics') + ' from ' + from;
		this.geo = null; this.cur = -1;
	}

	// ------------------------------------------------------------ online
	// Lyrics found earlier show at once. Otherwise LRCLIB is asked, only while this screen
	// is open and half a second after the track changed. `force`: you pressed the button.
	lookOnline(force) {
		const q = this.q;
		if (this.net === 'looking' && !force) return;
		if (this.netTimer) { window.ClearTimeout(this.netTimer); this.netTimer = 0; }
		if (!q || this.lines.length || this.app.screenId !== 'lyrics') return;
		const s = OnlineLyrics.saved(q);
		if (s && s.status !== 'rejected' && !(force && s.status === 'none')) { this.useOnline(s); return; }
		if (!force && !Settings.get('lyrics.online')) { this.net = 'off'; return; }
		this.net = 'looking';
		this.netTimer = window.SetTimeout(() => {
			this.netTimer = 0;
			OnlineLyrics.find(q, () => this.q === q && this.app.screenId === 'lyrics')
				.then(r => { if (this.q !== q) return; if (r) this.useOnline(r); else this.net = ''; })
				.catch(e => { log('lyrics: LRCLIB could not be reached:', e && e.message); if (this.q === q) this.net = 'error'; })
				.finally(() => { if (this.app.screenId === 'lyrics') { if (this.q === q && !this.net && !this.lines.length) this.lookOnline(); this.app.repaintRect(this.rect); } });
		}, force ? 0 : 500);
	}
	useOnline(s) {
		this.net = s.status === 'ok' ? '' : s.status;
		if (s.status !== 'ok') return;
		this.setText(s.text, 'LRCLIB');
		this.online = true;
	}
	wrongLyrics() {
		const q = this.q;
		OnlineLyrics.reject(q);
		this.lines = []; this.synced = false; this.source = ''; this.online = false; this.net = '';
		this.scroll = this.target = 0;
		this.lookOnline(true);
		this.app.repaintRect(this.rect);
	}

	// ------------------------------------------------------------ timing
	isPlayingThis() { const np = fb.GetNowPlaying(); return !!np && !!this.h && np.Path === this.h.Path && np.SubSong === this.h.SubSong; }
	lineAt(t) { let i = -1; for (let k = 0; k < this.lines.length; k++) { if (this.lines[k].t <= t + 0.15) i = k; else break; } return i; }

	startTimer() {
		if (this.timer) return;
		this.timer = window.SetInterval(() => this.tick(), 40);
	}
	stopTimer() { if (this.timer) { window.ClearInterval(this.timer); this.timer = 0; } }

	tick() {
		if (this.app.screenId !== 'lyrics') { this.stopTimer(); return; }
		let changed = false;
		if (this.synced && this.isPlayingThis()) {
			const i = this.lineAt(fb.PlaybackTime);
			if (i !== this.cur) { this.cur = i; changed = true; }
			if (this.geo && Date.now() - this.userAt > 4000) { // follow the sung line unless the reader scrolled
				const g = this.geo.rows[Math.max(0, this.cur)];
				if (g) this.target = Math.max(0, Math.min(this.maxScroll(), (this.padTop || 0) + g.y + g.h / 2 - this.areaR.h * 0.42));
			}
		}
		if (Math.abs(this.target - this.scroll) > 0.5) {
			this.scroll += Settings.get('motion.reduce') ? this.target - this.scroll : (this.target - this.scroll) * 0.22; // reduced motion: jump, no glide
			if (Math.abs(this.target - this.scroll) < 1) this.scroll = this.target;
			changed = true;
		}
		if (changed) this.app.repaintRect(this.areaR);
	}
	maxScroll() { return Math.max(0, this.contentH - this.areaR.h); }

	// ------------------------------------------------------------ paint
	font(size, bold) {
		const k = size + (bold ? 'b' : '');
		if (!this.fonts[k] || this.fonts.base !== Theme.f.body.Name) {
			if (this.fonts.base !== Theme.f.body.Name) this.fonts = { base: Theme.f.body.Name };
			const semi = utils.CheckFont(Theme.f.body.Name + ' SemiBold') ? Theme.f.body.Name + ' SemiBold' : '';
			this.fonts[k] = bold ? (semi ? gdi.Font(semi, px(size), 0) : gdi.Font(Theme.f.body.Name, px(size), 1)) : gdi.Font(Theme.f.body.Name, px(size), 0);
		}
		return this.fonts[k];
	}

	// line positions inside the lyrics column, cached until the size or width changes
	measure(gr, colW) {
		const size = LYRIC_SIZES[Settings.get('lyrics.size')] || LYRIC_SIZES[1];
		const sig = colW + '|' + size + '|' + this.key + '|' + this.lines.length + '|' + Theme.f.body.Name;
		if (this.geo && this.geo.sig === sig) return this.geo;
		const fb0 = this.font(size, true), gap = Math.round(px(size) * 0.55);
		let y = 0;
		const rows = this.lines.map(l => {
			const h = l.text ? Math.ceil(gr.MeasureString(l.text, fb0, 0, 0, colW, 10000, 0).Height) : Math.round(px(size) * 0.6);
			const r = { y, h };
			y += h + gap;
			return r;
		});
		this.geo = { sig, rows, size, total: y };
		return this.geo;
	}

	paint(gr) {
		const c = Theme.c, f = Theme.f, r = this.rect;
		this.hits = [];
		gr.SetTextRenderingHint(5);
		this.paintHead(gr);
		const A = this.areaR;
		if (!this.h) { this.empty(gr, 'Nothing is playing', 'Play something, or select a track in a playlist, and its lyrics show here.'); return; }
		if (!this.lines.length) { this.noLyrics(gr); return; }

		const colW = Math.min(A.w - gu(12), gu(90)), colX = A.x + Math.floor((A.w - colW) / 2);
		const g = this.measure(gr, colW), size = g.size;
		const align = this.synced ? DT.center : 0;
		// synced lyrics start near the middle, so the sung line can sit there from the first line on
		const pad = this.synced ? Math.floor(A.h * 0.38) : gu(2);
		this.padTop = pad;
		this.contentH = pad + g.total + Math.floor(A.h * 0.5);
		if (this.scroll > this.maxScroll()) this.scroll = this.target = this.maxScroll();
		const playing = this.isPlayingThis();
		if (this.synced && playing && this.cur < 0) this.cur = this.lineAt(fb.PlaybackTime);
		const top = A.y + pad - Math.round(this.scroll);
		gr.PushClip(A.x, A.y, A.w, A.h);
		this.lines.forEach((l, i) => {
			const row = g.rows[i], y = top + row.y;
			if (y + row.h < A.y || y > A.y + A.h) return;
			if (!l.text) return;
			let col = c.text, bold = false;
			if (this.synced) {
				const upcoming = mix(c.text, c.bg, 0.45), sung = mix(c.text, c.bg, 0.68);
				if (!playing) col = upcoming;
				else if (i === this.cur) { col = c.accent; bold = true; }
				else col = i < this.cur ? sung : upcoming;
				if (this.hot === 'l' + i && i !== this.cur) col = c.text;
				if (playing) this.hits.push({ id: 'l' + i, r: { x: colX, y, w: colW, h: row.h }, run: () => this.seek(l.t), tip: `Jump to ${utils.FormatDuration(l.t)}` });
			}
			gr.GdiDrawText(l.text, this.font(size, bold), col, colX, y, colW, row.h + px(4), align | 0x10 | DT.noprefix);
		});
		gr.PopClip();
		// soft fade at the top and bottom edges
		for (let k = 0; k < 8; k++) {
			const a = Math.round(200 * (1 - k / 8)), hh = gu(0.6);
			gr.FillSolidRect(A.x, A.y + k * hh, A.w - px(16), hh, withAlpha(c.bg, a));
			gr.FillSolidRect(A.x, A.y + A.h - (k + 1) * hh, A.w - px(16), hh, withAlpha(c.bg, a));
		}
		this.sb.paint(gr, A, this.scroll, this.contentH);
	}

	paintHead(gr) {
		const c = Theme.c, f = Theme.f, R = this.headR, d = this.head;
		const cs = R.h;
		this.loadCover();
		drawCover(gr, this.cover, R.x, R.y, cs);
		const x = R.x + cs + gu(2.5), bw = this.paintButtons(gr), w = R.w - cs - gu(2.5) - bw - gu(2);
		if (!d) { txt(gr, 'Lyrics', f.title, c.text, x, R.y + gu(1), w, gu(4)); return; }
		txt(gr, d.title, f.title, c.text, x, R.y, w, gu(4));
		txt(gr, [d.artist, d.album, d.year].filter(Boolean).join('  ·  '), f.body, c.dim, x, R.y + gu(4), w, gu(3));
		const who = this.writers.map(([role, names]) => `${role.replace(/\s+By$/i, ' by')} ${names}`).join('   ·   ');
		if (who) txt(gr, who, f.small, c.text, x, R.y + gu(7), w, gu(2.5));
		if (this.source) txt(gr, this.source, f.small, c.faint, x, R.y + (who ? gu(9.2) : gu(7)), w, gu(2.5));
	}

	paintButtons(gr) {
		const c = Theme.c, f = Theme.f, R = this.headR;
		const cur = Settings.get('lyrics.size');
		let x = R.x + R.w;
		const btn = (id, label, run, tip, on) => {
			const w = textW(gr, label, f.small) + gu(3), r = { x: x - w, y: R.y + gu(0.5), w, h: gu(3.5) };
			roundRect(gr, r.x, r.y, r.w, r.h, px(8), on ? c.accentSoft : this.hot === id ? c.hover : c.raised);
			txt(gr, label, f.small, on ? c.accent : c.text, r.x, r.y, r.w, r.h, DT.center | DT_LINE);
			this.hits.push({ id, r, run, tip });
			x -= w + gu(1);
		};
		for (let i = LYRIC_SIZES.length - 1; i >= 0; i--) btn('size' + i, LYRIC_SIZE_NAMES[i], () => { Settings.set('lyrics.size', i); this.geo = null; this.app.repaintRect(this.rect); }, 'Lyrics text size', i === cur);
		if (this.online) btn('wrong', 'Wrong lyrics', () => this.wrongLyrics(), 'Not this song? Looks for another match and does not show these again');
		return R.x + R.w - x;
	}

	empty(gr, title, line) {
		const c = Theme.c, f = Theme.f, A = this.areaR, cy = A.y + Math.floor(A.h * 0.3);
		txt(gr, ICON.lyrics, gdi.Font(f.iconBig.Name, px(36)), c.faint, A.x, cy - gu(6), A.w, gu(5), DT.center | DT_LINE);
		txt(gr, title, f.bodyBold, c.text, A.x, cy, A.w, gu(3), DT.center | DT_LINE);
		gr.GdiDrawText(line, f.small, c.dim, A.x + Math.floor(A.w / 2) - gu(30), cy + gu(3.5), gu(60), gu(6), DT.center | 0x10 | DT.noprefix);
		return cy + gu(10);
	}

	noLyrics(gr) {
		const c = Theme.c, f = Theme.f, A = this.areaR;
		if (this.net === 'looking') { this.empty(gr, 'Looking for lyrics\u2026', 'Asking LRCLIB, a free lyrics database.'); return; }
		if (this.net === 'instrumental') { this.empty(gr, 'Instrumental', 'LRCLIB lists this track as having no words.'); return; }
		const y = this.net === 'error' ? this.empty(gr, 'Could not reach LRCLIB', 'The lyrics database did not answer. Check your internet connection, or try again in a moment.')
			: this.net === 'none' ? this.empty(gr, 'No lyrics found', 'There are none in the track\'s tags, in an .lrc or .txt file next to it, or on LRCLIB.')
			: this.empty(gr, 'No lyrics for this track', 'Lyrics are read from the LYRICS, SYNCEDLYRICS or UNSYNCEDLYRICS tag, or from an .lrc or .txt file with the same name next to the track.');
		const d = this.head || {}, buttons = [];
		if (this.q) buttons.push({ id: 'online', label: this.net === 'none' || this.net === 'error' ? 'Try again' : 'Find them online', tip: 'Looks on LRCLIB, a free lyrics database', run: () => { this.lookOnline(true); this.app.repaintRect(this.rect); } });
		buttons.push({ id: 'web', label: 'Search the web for these lyrics  \u2197', tip: 'Opens a web search in your browser', run: () => {
			const q = encodeURIComponent([d.artist, d.title, 'lyrics'].filter(Boolean).join(' '));
			try { utils.Run('https://duckduckgo.com/?q=' + q); } catch (e) { log('could not open the web search:', e.message); }
		} });
		buttons.forEach(b => { b.w = textW(gr, b.label, f.small) + gu(4); });
		let x = A.x + Math.floor((A.w - buttons.reduce((s, b) => s + b.w, gu(1) * (buttons.length - 1))) / 2);
		for (const b of buttons) {
			const r = { x, y, w: b.w, h: gu(4) };
			roundRect(gr, r.x, r.y, r.w, r.h, px(10), this.hot === b.id ? c.hover : c.raised);
			txt(gr, b.label, f.small, c.accent, r.x, r.y, r.w, r.h, DT.center | DT_LINE);
			this.hits.push({ id: b.id, r, tip: b.tip, run: b.run });
			x += b.w + gu(1);
		}
	}

	loadCover() {
		if (!this.h || this.coverKey === this.key) return;
		const ck = this.coverKey = this.key;
		this.cover = null;
		utils.GetAlbumArtAsyncV2(window.ID, this.h, 0, false).then(res => {
			if (this.coverKey !== ck) return;
			this.cover = res && res.image ? makeThumb(res.image, this.headR.h) : null;
			this.app.repaintRect(this.headR);
		}).catch(() => {});
	}

	// ------------------------------------------------------------ actions
	seek(t) {
		if (t === null || t === undefined) return;
		if (!this.isPlayingThis()) return; // lines are only clickable while this track plays
		fb.PlaybackTime = t;
		this.userAt = 0;
		this.cur = this.lineAt(t);
		this.app.repaintRect(this.areaR);
	}

	// ------------------------------------------------------------ callbacks
	nowPlayingChanged() {
		this.pick();
		this.startTimer();
	}
	focusChanged() { if (!fb.IsPlaying) this.pick(); }
	seeked() { this.userAt = 0; this.cur = -1; this.app.repaintRect(this.areaR); }

	// ------------------------------------------------------------ input
	hitAt(x, y) { for (let i = this.hits.length - 1; i >= 0; i--) if (inRect(x, y, this.hits[i].r)) return this.hits[i]; return null; }
	clampScroll() { this.scroll = this.target = Math.max(0, Math.min(this.scroll, this.maxScroll())); }

	down(x, y) {
		if (!this.sb.down(x, y, this.scroll)) return false;
		if (this.sb.dragging.page) { this.scroll = this.sb.pageValue(this.scroll); this.clampScroll(); }
		this.userAt = Date.now();
		this.app.repaintRect(this.rect);
		return true;
	}
	move(x, y) {
		if (this.sb.dragging) { const v = this.sb.drag(y); if (v !== null) { this.scroll = this.target = v; this.userAt = Date.now(); this.app.repaintRect(this.rect); } return; }
		if (this.sb.hover(x, y)) this.app.repaintRect(this.rect);
		const k = this.hitAt(x, y), id = k ? k.id : '';
		if (id !== this.hot) { this.hot = id; this.app.repaintRect(this.rect); }
		this.app.tooltip(k && k.tip ? k.tip : '');
	}
	leave() { if (this.hot) { this.hot = ''; this.app.repaintRect(this.rect); } }
	up(x, y) {
		if (this.sb.up()) { this.app.repaintRect(this.rect); return; }
		const k = this.hitAt(x, y);
		if (k && k.run) k.run();
	}
	// one page (less a little, to keep your place) in turns of the wheel
	pageSteps() { return this.areaR ? Math.max(1, (this.areaR.h - gu(5)) / gu(8)) : 1; }
	wheel(step) {
		const v = Math.max(0, Math.min(this.maxScroll(), this.target - step * gu(8)));
		this.userAt = Date.now();
		if (v === this.target) return;
		this.target = v;
		this.startTimer();
	}
}

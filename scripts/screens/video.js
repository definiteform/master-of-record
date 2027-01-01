'use strict';
// Video screen: a YouTube video of the track that plays (or of the selected one when nothing
// does), or the closest thing to it. Which one is worked out in core/videos.js; the player is
// a panel of its own (ui/webvideo.js). It starts without sound while your music plays; with
// the sound on, the music is paused, and goes on when you turn it off or leave. A video of the very song,
// as long as it is, keeps time with it: it starts where the song is, and pauses and moves with it.

const VIDEO_KINDS = { official: 'Official video', track: 'This track', version: 'Another version', part: 'Part of this track', release: 'Also on this release', dj: '', artist: '' };

class VideoScreen {
	constructor(app) {
		this.app = app; this.rect = null; this.h = null; this.key = ''; this.q = null; this.head = null;
		this.id = ''; this.sound = false; this.paused = false; this.open = false; this.offline = false;
		this.hits = []; this.hot = ''; this.scroll = 0; this.contentH = 0; this.sb = new SkinScroll();
		this.clk = null; this.go = 0; this.with = false; this.pics = new Map(); this.slot = 0; this.videoR = null; this.listR = null;
		Videos.listeners.push(() => { if (this.app.screenId === 'video') { this.choose(); this.app.repaintRect(this.rect); } });
		WebVideo.on = o => this.heard(o);
	}
	layout(x, y, w, h) { this.rect = { x, y, w, h }; this.headH = gu(11.5); }
	onShow() { this.open = true; this.offline = false; this.clk = null; this.with = false; this.pick(true); }

	// ------------------------------------------------------------ which track, which video
	pick(force) {
		let h = fb.GetNowPlaying();
		if (!h && plman.ActivePlaylist >= 0) {
			const i = plman.GetPlaylistFocusItemIndex(plman.ActivePlaylist);
			if (i >= 0) h = plman.GetPlaylistItems(plman.ActivePlaylist)[i];
		}
		const key = h ? h.RawPath + '|' + h.SubSong : '';
		if (key === this.key && !force) return;
		if (key !== this.key) this.scroll = 0;
		this.key = key; this.h = h; this.asked = true;
		const v = h ? fb.TitleFormat('%title%\u0001[%artist%]\u0001[%album%]').EvalWithMetadb(h).split('\u0001') : null;
		this.head = v && { title: v[0], sub: [Names.strip(v[1]), v[2]].filter(s => s && s !== '?').join('  \u00b7  ') };
		this.q = Videos.query(h);
		Videos.want(this.q, 300);
		this.choose();
		this.app.repaintRect(this.rect);
	}
	get got() { return Videos.get(this.q); }
	// yours, or else the best one
	choose() {
		const g = this.got, was = this.id;
		// what is on stays on while the others are still being looked at
		const v = !this.asked && g.list.find(x => x.id === was) || g.list[g.at];
		this.asked = false;
		this.id = v ? v.id : '';
		if (g.list.length || g.state === 'looking') Videos.checkRest(this.q);
		if (this.id !== was && this.id && this.sound && !this.paused) this.sound = false;
		this.tell();
	}
	get now() { return this.got.list.find(v => v.id === this.id) || null; }
	tell() {
		if (!this.open || !WebVideo.panel()) return;
		const v = this.now;
		WebVideo.play(v ? { id: v.id, sound: this.sound, clock: this.clock(v) } : null);
	}
	// where the song is, for a video of this very track that is equally long (the page checks its
	// real length again); null for any other. The same clock is kept for as long as it is right.
	clock(v) {
		const h = fb.IsPlaying && fb.GetNowPlaying(), len = h ? h.Length : 0, run = !!h && !fb.IsPaused;
		if (run && !this.sound) this.with = true; // one opened while the music is paused just plays
		if (!Settings.get('video.sync') || !this.with || this.sound || !this.q || !['official', 'track'].includes(v.kind) || !(len > 0) || (v.secs && Math.abs(v.secs - len) > 5.5) || h.RawPath + '|' + h.SubSong !== this.key) return this.clk = null;
		const at = fb.PlaybackTime, wall = Date.now(), c = this.clk;
		if (c && c.id === v.id && c.run === run && c.go === this.go && Math.abs(c.at + (run ? (wall - c.wall) / 1000 : 0) - at) < 0.12) return c;
		return this.clk = { id: v.id, at: Math.round(at * 1000) / 1000, wall, run, len, sure: v.secs > 0, go: this.go };
	}
	// every second: is the clock still right?
	second() { if (this.open && this.clk) this.tell(); }
	seeked() { this.go++; if (this.open) this.tell(); }

	// ------------------------------------------------------------ sound
	setSound(on) {
		if (on === this.sound) return;
		this.sound = on;
		if (on) { if (fb.IsPlaying && !fb.IsPaused) { this.paused = true; fb.Pause(); } }
		else this.resume();
		this.tell();
		this.app.repaintRect(this.rect);
	}
	resume() { const p = this.paused; this.paused = false; if (p && fb.IsPlaying && fb.IsPaused) fb.PlayOrPause(); }
	// the music goes on by itself (Play, another track): the video goes silent
	musicChanged() {
		if (this.sound && fb.IsPlaying && !fb.IsPaused) { this.sound = false; this.paused = false; this.tell(); }
		if (!fb.IsPlaying) this.paused = false;
		if (this.open) this.tell();
		if (this.app.screenId === 'video') this.app.repaintRect(this.rect);
	}

	// ------------------------------------------------------------ the player
	// after every paint: the player is on top of what the skin draws, so it makes way for menus
	// and panels, and stops when the screen is left
	cover() {
		const a = this.app, here = a.screenId === 'video' && !a.big && !a.small;
		const r = here && !a.modal && this.id && !this.offline && WebVideo.panel() ? this.videoR : null, state = [here, r && [r.x, r.y, r.w, r.h].join()].join('|');
		if (state === this.covered) return;
		this.covered = state;
		window.SetTimeout(() => { // not in the middle of a paint
			if (this.covered !== state) return;
			if (!here) { if (this.open) this.close(); return; }
			if (!this.open) { this.open = true; this.tell(); }
			WebVideo.show(r);
		}, 0);
	}
	close() {
		this.open = false;
		WebVideo.show(null); WebVideo.play(null);
		if (this.sound) { this.sound = false; this.resume(); }
	}
	heard(o) {
		if (o.intime !== undefined) { log(`video: in time with the song, ${o.intime} ms off`); return; }
		if (o.offline) { this.offline = true; WebVideo.play(null); }
		else if (o.id && o.id !== this.id) return; // about one that is gone already
		else if (o.error !== undefined) {
			log('video: YouTube refuses this one here (' + o.error + '), left out');
			Videos.mark(o.id, 0); this.choose();
		}
		else if (o.sound !== undefined) { this.setSound(!!o.sound); return; }
		else if (o.state === 0 && this.sound) { this.setSound(false); return; } // it ended: back to the music
		else return;
		this.app.repaintRect(this.rect);
	}

	// ------------------------------------------------------------ actions
	play(id) { Videos.pick(this.q, id); this.offline = false; this.asked = true; this.choose(); this.app.repaintRect(this.rect); }
	wrong() { if (this.id) { Videos.wrong(this.q, this.id); this.choose(); this.app.repaintRect(this.rect); } }
	browse(url) { try { utils.Run(url); if (this.sound) this.setSound(false); } catch (e) { log('could not open the browser:', e.message); } }
	youtube() { if (/^[\w-]{11}$/.test(this.id)) this.browse('https://www.youtube.com/watch?v=' + this.id); }
	searchYoutube() { const q = this.q; if (q) this.browse('https://www.youtube.com/results?search_query=' + encodeURIComponent(`${q.artist} ${q.title}`.trim())); }

	// ------------------------------------------------------------ paint
	say(v) { return v.kind === 'from' ? 'From ' + v.who : v.kind === 'dj' || v.kind === 'artist' ? 'By ' + v.who : VIDEO_KINDS[v.kind]; }
	why(v) {
		return v.kind === 'from' ? `By the same artist, from ${v.who}` : v.kind === 'dj' ? `By ${v.who}, whose release this is` : v.kind === 'artist' ? `Also by ${v.who}` : v.kind === 'release' ? 'Also on this release' : v.kind === 'part' ? 'One of the songs mixed into it' : v.kind === 'version' ? 'The same track in another mix' : 'Listed for this track on Discogs';
	}
	pill(gr, id, label, x, y, o = {}) {
		const c = Theme.c, f = Theme.f.body, h = gu(4.5), tw = textW(gr, label, f), w = tw + gu(3.5) + (o.icon ? gu(2.75) : 0), r = { x: o.right ? x - w : x, y, w, h };
		const bg = o.on ? c.accent : this.hot === id ? c.hover : c.raised, col = o.on ? (luminance(c.accent) > 0.4 ? rgb(16, 16, 16) : rgb(255, 255, 255)) : c.text;
		roundRect(gr, r.x, r.y, w, h, Math.floor(h / 2), bg);
		if (o.icon) txt(gr, o.icon, Theme.f.icon, col, r.x + gu(1.25), y, gu(2.75), h, DT.center | DT_LINE);
		txt(gr, label, f, col, r.x + gu(1.75) + (o.icon ? gu(2.75) : 0), y, tw + px(4), h);
		if (o.run) this.hits.push({ id, r, run: o.run, tip: o.tip });
		return w;
	}
	link(gr, id, label, right, y, run, tip) {
		const f = Theme.f.body, w = textW(gr, label, f), r = { x: right - w, y, w, h: gu(4) };
		txt(gr, label, f, this.hot === id ? Theme.c.text : Theme.c.accent, r.x, y, w + px(4), r.h);
		this.hits.push({ id, r, run, tip });
		return w;
	}
	paint(gr) {
		const c = Theme.c, f = Theme.f, R = this.rect, x = R.x + gu(4), W = R.w - gu(8), g = this.got;
		this.hits = []; this.videoR = null; this.listR = null;
		gr.SetTextRenderingHint(5);
		if (!this.now && g.list.length) window.SetTimeout(() => { if (!this.now && this.got.list.length) { this.choose(); this.app.repaintRect(this.rect); } }, 0); // one came in just now
		const v = this.now, music = fb.IsPlaying && !fb.IsPaused;
		let soundW = 0;
		const long = W > gu(75), label = this.sound ? (long && this.paused ? 'Sound on, music paused' : 'Sound on') : long && music ? 'Sound off, music playing' : 'Sound off';
		if (v && WebVideo.panel() && !this.offline) soundW = this.pill(gr, 'sound', label, x + W, R.y + gu(3.25), { right: true, on: this.sound, icon: this.sound ? '\uE767' : '\uE74F', run: () => this.setSound(!this.sound), tip: this.sound ? 'Back to your music' : 'Hear the video; your music pauses' });
		if (this.head) {
			txt(gr, this.head.title, f.title, c.text, x, R.y + gu(2.5), W - soundW - gu(3), gu(4));
			txt(gr, this.head.sub, f.body, c.dim, x, R.y + gu(6.5), W - soundW - gu(3), gu(3));
		}
		const top = R.y + this.headH, room = R.y + R.h - top;
		if (!v) { this.nothing(gr, { x, y: top, w: W, h: room - gu(4) }, g); return; }

		const low = gu(7.5), spare = W - Math.floor((room - low) * 16 / 9) - gu(3); // beside a player as high as there is room for
		const side = g.list.length < 2 || W < gu(60) ? 0 : Math.max(spare >= gu(26) ? Math.min(spare, gu(60)) : 0, W > gu(75) ? Math.max(gu(32), Math.floor(W * 0.26)) : 0);
		let vw = W - (side ? side + gu(3) : 0), vh = Math.floor(vw * 9 / 16);
		if (vh > room - low) { vh = Math.max(gu(8), room - low); vw = Math.floor(vh * 16 / 9); }
		const r = this.videoR = { x, y: top, w: vw, h: vh };
		// under the player (seen until it is there, and behind a menu): the video's own picture
		gr.FillSolidRect(r.x, r.y, r.w, r.h, rgb(0, 0, 0));
		const pic = this.pic(v.id);
		if (pic) gr.DrawImage(pic, r.x, r.y, r.w, r.h, 0, 0, pic.Width, pic.Height, 0, 150);
		if (!WebVideo.panel() || this.offline) {
			const y = r.y + Math.floor(r.h / 2) - gu(5);
			gr.FillSolidRect(r.x, r.y, r.w, r.h, rgb(0, 0, 0, 130));
			txt(gr, this.offline ? 'YouTube could not be reached' : 'Videos play here with the WebView2 component', f.title, rgb(255, 255, 255), r.x, y, r.w, gu(4), DT.center | DT_LINE);
			txt(gr, this.offline ? 'Check your internet connection.' : 'The Master of Record installer adds it. Until then, videos open in your browser.', f.body, rgb(200, 200, 200), r.x, y + gu(4), r.w, gu(3), DT.center | DT_LINE);
			const label = this.offline ? 'Try again' : 'Open on YouTube', w = textW(gr, label, f.body) + gu(6.25);
			this.pill(gr, 'big', label, r.x + Math.floor((r.w - w) / 2), y + gu(8.5), { icon: this.offline ? '\uE72C' : '\uE768', run: () => { if (this.offline) { this.offline = false; this.choose(); this.app.repaintRect(this.rect); } else this.youtube(); } });
		}
		// what it is, and why
		const by = r.y + r.h + gu(1.5), mine = ['official', 'track', 'version', 'part'].includes(v.kind), name = mine ? VIDEO_KINDS[v.kind] : 'Closest match', nw = textW(gr, name, f.body) + gu(6);
		roundRect(gr, r.x, by, nw, gu(4), gu(2), mine ? c.accentSoft : c.raised);
		txt(gr, mine ? '\uE73E' : '\uE71B', f.icon, c.text, r.x + gu(1), by, gu(2.75), gu(4), DT.center | DT_LINE);
		txt(gr, name, f.body, c.text, r.x + gu(4), by, nw - gu(4), gu(4));
		const end = side ? r.x + r.w : x + W, roomy = end - r.x > gu(60);
		let right = end;
		right -= this.link(gr, 'yt', roomy ? 'Open on YouTube' : 'YouTube', right, by, () => this.youtube(), 'In your browser') + gu(3);
		right -= this.link(gr, 'no', roomy ? 'Not the right one' : 'Wrong', right, by, () => this.wrong(), 'Shows the next one, and remembers it for this track') + gu(2);
		const why = this.why(v), wx = r.x + nw + gu(2);
		if (right - wx > gu(8)) { txt(gr, why, f.body, c.dim, wx, by, right - wx, gu(4)); if (textW(gr, why, f.body) > right - wx) this.hits.push({ id: 'why', r: { x: wx, y: by, w: right - wx, h: gu(4) }, tip: why }); }
		if (side) this.paintList(gr, { x: r.x + r.w + gu(3), y: top, w: x + W - r.x - r.w - gu(3), h: room - gu(1) }, g);
	}
	paintList(gr, r, g) {
		const c = Theme.c, f = Theme.f, rowH = gu(8.5), th = gu(6.75), tw = Math.floor(th * 16 / 9);
		txt(gr, 'More videos', f.bodyBold, c.text, r.x, r.y - px(4), r.w, gu(3));
		const A = this.listR = { x: r.x - gu(1), y: r.y + gu(3.5), w: r.w + gu(1), h: r.h - gu(3.5) };
		this.contentH = g.list.length * rowH;
		this.scroll = Math.max(0, Math.min(this.scroll, this.contentH - A.h));
		gr.PushClip(A.x, A.y, A.w, A.h);
		g.list.forEach((v, i) => {
			const y = A.y + i * rowH - this.scroll;
			if (y + rowH < A.y || y > A.y + A.h) return;
			const on = v.id === this.id, id = 'v' + v.id, pic = this.pic(v.id), row = { x: A.x, y, w: A.w - gu(1.5), h: rowH }, tx = r.x + tw + gu(1.5), w = row.x + row.w - tx - gu(1);
			if (on || this.hot === id) roundRect(gr, row.x, y + px(2), row.w, rowH - px(4), px(8), on ? c.raised : c.hover);
			const py = y + Math.floor((rowH - th) / 2);
			gr.FillSolidRect(r.x, py, tw, th, c.raised);
			if (pic) gr.DrawImage(pic, r.x, py, tw, th, 0, 0, pic.Width, pic.Height);
			txt(gr, v.title || 'Untitled', f.body, on ? c.accent : c.text, tx, y + gu(1.25), w, gu(3));
			const m = Math.floor(v.secs / 60), len = v.secs ? '  \u00b7  ' + (m >= 60 ? Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') : m) + ':' + String(v.secs % 60).padStart(2, '0') : '';
			txt(gr, this.say(v) + len, f.small, c.dim, tx, y + gu(4.25), w, gu(2.5));
			const top = Math.max(y, A.y);
			this.hits.push({ id, r: { ...row, y: top, h: Math.min(y + rowH, A.y + A.h) - top }, tip: textW(gr, v.title, f.body) > w ? v.title : '', run: () => this.play(v.id) });
		});
		gr.PopClip();
		this.sb.paint(gr, A, this.scroll, this.contentH);
	}
	nothing(gr, r, g) {
		const c = Theme.c, f = Theme.f, y = r.y + Math.floor(r.h / 2) - gu(6);
		roundRect(gr, r.x, r.y, r.w, r.h, px(10), c.raised);
		const st = !this.h ? 'idle' : !this.q ? 'tag' : g.state === 'ok' ? 'looking' : g.state;
		const [head, line] = {
			idle: ['Nothing is playing', 'Play something, or select a track in a playlist, and its video shows here.'],
			tag: ['This track has no title', 'A video is looked up by its artist and title.'],
			token: ['Videos are found through Discogs', 'Put your access token in Settings, Discogs and scrobbling, and they show here.'],
			looking: ['Looking for a video\u2026', 'On this release first, then on others with this track.'],
			error: ['Discogs could not be reached', 'It is asked again in a few minutes.'],
			none: ['No video found for this one', 'Nothing on Discogs for the track, the artist or the release that can be shown here.'],
		}[st];
		txt(gr, '\uE714', f.iconBig, c.dim, r.x, y - gu(1), r.w, gu(4), DT.center | DT_LINE);
		txt(gr, head, f.title, c.text, r.x + gu(1), y + gu(3.5), r.w - gu(2), gu(4), DT.center | DT_LINE);
		txt(gr, line, f.body, c.dim, r.x + gu(1), y + gu(7.5), r.w - gu(2), gu(3), DT.center | DT_LINE);
		const b = [];
		if (this.q && st !== 'looking') b.push(['find', 'Search YouTube', '\uE721', () => this.searchYoutube(), 'In your browser']);
		if (st === 'token') b.push(['set', 'Open Settings', ICON.settings, () => this.app.show('settings')]);
		if (st === 'none' || st === 'error') b.push(['again', 'Look again', '\uE72C', () => { Videos.again(this.q); this.choose(); this.app.repaintRect(this.rect); }]);
		const ws = b.map(k => textW(gr, k[1], f.body) + gu(6.25));
		let x = r.x + Math.floor((r.w - ws.reduce((s, w) => s + w + gu(1.5), -gu(1.5))) / 2);
		b.forEach((k, i) => { const h = this.hits.length; this.pill(gr, k[0], k[1], x, y + gu(12), { icon: k[2], run: k[3], tip: k[4] }); outline(gr, this.hits[h].r.x, this.hits[h].r.y, this.hits[h].r.w, this.hits[h].r.h, Math.floor(this.hits[h].r.h / 2), c.line); x += ws[i] + gu(1.5); });
	}
	// a video's small picture from YouTube, asked for when it comes in sight. A few files are used again and again.
	pic(id) {
		const p = this.pics.get(id);
		if (p !== undefined) return p;
		if (!/^[\w-]{11}$/.test(id)) return null;
		this.pics.set(id, null);
		if (this.pics.size > 120) this.pics.delete(this.pics.keys().next().value);
		const dir = DiscogsCollection.DIR + 'videos\\', file = `${dir}${this.slot = (this.slot + 1) % 40}.jpg`;
		(async () => {
			for (const d of [DiscogsCollection.DIR, dir]) if (!utils.IsDirectory(d)) utils.CreateFolder(d);
			await http.DownloadAsync(`https://i.ytimg.com/vi/${id}/mqdefault.jpg`, file, { Timeout: 15000, FollowRedirects: false }).Result;
			const img = await gdi.LoadImageAsyncV2(0, file);
			if (img) { this.pics.set(id, img); if (this.app.screenId === 'video') this.app.repaintRect(this.rect); }
		})().catch(() => {});
		return null;
	}

	// ------------------------------------------------------------ callbacks and input
	nowPlayingChanged() { this.go++; this.musicChanged(); if (this.app.screenId === 'video') this.pick(); }
	focusChanged() { if (!fb.IsPlaying && this.app.screenId === 'video') this.pick(); }
	hitAt(x, y) { for (let i = this.hits.length - 1; i >= 0; i--) if (inRect(x, y, this.hits[i].r)) return this.hits[i]; return null; }
	down(x, y) {
		if (!this.listR || !this.sb.down(x, y, this.scroll)) return false;
		if (this.sb.dragging.page) this.scroll = this.sb.pageValue(this.scroll);
		this.app.repaintRect(this.rect);
		return true;
	}
	move(x, y) {
		if (this.sb.dragging) { const v = this.sb.drag(y); if (v !== null) { this.scroll = v; this.app.repaintRect(this.rect); } return; }
		if (this.listR && this.sb.hover(x, y)) this.app.repaintRect(this.rect);
		const k = this.hitAt(x, y), id = k && k.run ? k.id : '';
		if (id !== this.hot) { this.hot = id; this.app.repaintRect(this.rect); }
		this.app.tooltip(k && k.tip ? k.tip : '');
	}
	leave() { if (this.hot) { this.hot = ''; this.app.repaintRect(this.rect); } }
	up(x, y) { if (this.sb.up()) { this.app.repaintRect(this.rect); return; } const k = this.hitAt(x, y); if (k && k.run) k.run(); }
	pageSteps() { return this.listR ? Math.max(1, (this.listR.h - gu(5)) / gu(8.5)) : 1; }
	wheel(step) { if (!this.listR) return; const v = Math.max(0, Math.min(this.contentH - this.listR.h, this.scroll - step * gu(8.5))); if (v !== this.scroll) { this.scroll = v; this.app.repaintRect(this.rect); } }
}

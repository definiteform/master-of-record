'use strict';
// The YouTube player on the Video screen. It is a panel of its own, WebView2
// (foo_webview2), that sits in the skin's layout under the name "MoR video" and is only
// shown while the Video screen is open. The page it shows is scripts\web\video.html.
//   to the page:   webview\master-of-record\now.json, which the page reads
//   from the page: lines in foobar2000's console that start with "MoRvideo"
// The page gets none of the panel's file, folder or program rights; it needs none.

const WebVideo = {
	NAME: 'MoR video', DIR: fb.ProfilePath + 'webview\\master-of-record\\',
	shown: false, wholeUntil: 0, sent: '', n: 0, session: 0, heard: 0, on: null, place: '',

	// the panel, or null when the layout has none
	panel() {
		if (this.p !== undefined && this.p) return this.p;
		try { this.p = window.GetPanel(this.NAME) || null; } catch (e) { this.p = null; }
		if (this.p) this.page();
		return this.p;
	},
	// when the skin starts: out of sight and silent, also when foobar2000 was closed on the Video screen
	quiet() {
		const p = this.panel();
		if (!p) return;
		try { utils.WriteTextFile(this.DIR + 'now.json', JSON.stringify({ n: 0, on: false }), false, 65001); p.Show(false); p.Hidden = true; } catch (e) { log('video panel not hidden:', e.message); }
	},
	// the page is this version's
	page() {
		try {
			const from = ROOT + 'web\\video.html', to = this.DIR + 'index.html', text = utils.ReadTextFile(from, 65001);
			for (const d of [fb.ProfilePath + 'webview\\', this.DIR]) if (!utils.IsDirectory(d)) utils.CreateFolder(d);
			if (!utils.IsFile(to) || utils.ReadTextFile(to, 65001) !== text) utils.WriteTextFile(to, text, false, 65001);
		} catch (e) { log('video page not written:', e.message); }
	},
	// { id, sound, clock } to play, or null to stop. clock: where the song is, for a video that keeps time with it
	play(v) {
		if (!v && !this.sent) return;
		const text = v ? JSON.stringify([v.id, v.sound, v.clock]) : '';
		if (text === this.sent) return;
		this.sent = text;
		try { utils.WriteTextFile(this.DIR + 'now.json', JSON.stringify(v ? { n: ++this.n, on: true, id: v.id, sound: !!v.sound, clock: v.clock || null } : { n: ++this.n, on: false }), false, 65001); } catch (e) { log('video: could not tell the page:', e.message); }
		if (v) this.listen(); else this.deaf();
	},
	// where it is shown, or null to hide it (what plays goes on)
	show(r) {
		const p = this.panel();
		if (!p) return;
		if (!r) { if (this.shown) { this.shown = false; this.wholeUntil = Date.now() + 500; this.place = ''; p.Show(false); p.Hidden = true; } return; }
		const at = [r.x, r.y, r.w, r.h].join();
		if (at !== this.place) { this.place = at; p.Move(r.x, r.y, r.w, r.h); }
		if (!this.shown) { this.shown = true; p.Hidden = false; p.Show(true); }
	},
	// the console is only read while a video is on
	listen() {
		if (this.listening) return;
		this.listening = true;
		globalThis.on_console_refresh = () => { if (!this.wait) this.wait = window.SetTimeout(() => { this.wait = 0; this.read(); }, 0); };
	},
	deaf() { this.listening = false; delete globalThis.on_console_refresh; },
	read() {
		let lines;
		try { lines = Array.from(console.GetLines(false)); } catch (e) { return; }
		for (const l of lines.slice(-60)) {
			const i = String(l).indexOf('MoRvideo {');
			if (i < 0) continue;
			let o; try { o = JSON.parse(String(l).slice(i + 9)); } catch (e) { continue; }
			if (!o || !(o.s >= this.session)) continue;
			if (o.s > this.session) { this.session = o.s; this.heard = 0; }
			if (o.k <= this.heard) continue;
			this.heard = o.k;
			if (this.on) try { this.on(o); } catch (e) { log('video: ' + e.message); }
		}
	},
};

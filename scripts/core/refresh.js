'use strict';
// Refresh (the title bar button, F5): after you change a cover, look at the files again.
// The small copies on disk of what you have in front of you are thrown away: the covers on
// the screens you have seen, the albums of the open playlist, and what is playing. Then
// every screen asks for its covers again. (Settings can throw away all of the copies.)

const Refresh = {
	at: 0, done: 0, MAX_TRACKS: 20000,

	now() {
		if (Date.now() - this.at < 400) return; // a double-click is one refresh
		this.at = Date.now();
		const keys = this.keys(), t0 = Date.now();
		Covers.remake(keys, () => {
			this.again();
			this.done = Date.now();
			log(`refresh: covers of ${keys.length} albums are read again (copies removed in ${Date.now() - t0} ms)`);
			const bar = App.title;
			window.SetTimeout(() => { if (bar.rect) App.repaintRect(bar.rect); }, 1300); // the tick goes
		});
	},
	get ticked() { return Date.now() - this.done < 1200; },

	// the albums in front of you, as the covers' file names know them: artist, album, release
	keys() {
		const keys = new Set();
		for (const c of ImageCache.all) for (const k of c.map.keys()) if (typeof k === 'string' && k.split('\u0002').length === 3 && !k.includes('\u0003')) keys.add(k.replace(/\|\d+$/, ''));
		const list = fb.CreateHandleList(), pl = plman.ActivePlaylist, playing = fb.GetNowPlaying(), det = App.screens.details && App.screens.details.h;
		if (pl >= 0 && plman.PlaylistItemCount(pl) <= this.MAX_TRACKS) list.AddRange(plman.GetPlaylistItems(pl));
		for (const h of [playing, det]) if (h) list.Add(h);
		if (list.Count) for (const k of new Set(fb.TitleFormat(Covers.KEY).EvalWithMetadbs(list))) keys.add(k);
		return [...keys];
	},

	// nothing is remembered any more: each screen asks for its covers again
	again() {
		ImageCache.all.forEach(c => c.clear());
		CoverFit.map = new WeakMap();
		Discs.pics.clear(); Motion.folders.clear(); Motion.anims.clear();
		const s = App.screens;
		for (const x of Object.values(s)) for (const k of ['pending', 'askedCovers', 'noHandle']) if (x && x[k] && x[k].clear) x[k].clear();
		const step = (name, f) => { try { f(); } catch (e) { log('refresh:', name, 'failed:', e.message); } };
		step('playing bar', () => { App.np.coverKey = ''; App.np.refresh(); });
		step('now playing', () => { if (App.stage) { App.stage.bigKey = ''; App.stage.refresh(); } });
		step('mini player', () => { if (App.mini) { App.mini.coverKey = ''; if (App.small) App.mini.refresh(); } });
		step('home', () => { if (s.home) s.home.loadCovers(); });
		step('playlist', () => { if (s.playlist) { s.playlist.sideKey = ''; s.playlist.changed(); } });
		step('details', () => { if (s.details) s.details.loadCover(true); });
		step('biography', () => { if (s.biography && s.biography.d) s.biography.loadImage(); });
		step('lyrics', () => { if (s.lyrics) { s.lyrics.coverKey = ''; if (s.lyrics.headR) s.lyrics.loadCover(); } });
		App.repaint();
	},
};

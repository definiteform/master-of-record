'use strict';
// Speed check (Settings › About): times the skin's real work, each step several
// times, and compares the typical (median) time with a target. Only made-up data
// is added: a 10,000-track playlist (removed again) and a made-up Discogs
// collection file (deleted again); your own playlists and files are left as they are.
// Results are logged and kept in master-of-record\speed-results.json for comparison.

const SpeedCheck = {
	RUNS: 5,
	results: [],

	time(fn, runs = this.RUNS) {
		const t = [];
		for (let i = 0; i < runs; i++) { const t0 = Date.now(); fn(i); t.push(Date.now() - t0); }
		const s = t.slice().sort((a, b) => a - b);
		return { first: t[0], median: s[Math.floor(s.length / 2)], max: s[s.length - 1] };
	},
	add(name, r, target, note = '') {
		const row = Object.assign({ name, target, note, ok: r.median <= target }, r);
		this.results.push(row);
		log(`speed: ${name}: median ${r.median} ms, first ${r.first} ms, max ${r.max} ms (target ${target} ms)${note ? ' — ' + note : ''}`);
	},

	// a short break between steps, so foobar2000 stays responsive (no "script busy" warning)
	pause(ms = 40) { return new Promise(r => window.SetTimeout(r, ms)); },

	// real window paints: ask for a full repaint, wait for it, read how long it took
	async paintTime(id, runs = this.RUNS) {
		App.show(id);
		await this.pause(120); // let the screen settle (covers, first layout)
		const t = [];
		for (let i = 0; i < runs; i++) {
			const n = Paint.count || 0;
			window.Repaint(true);
			for (let k = 0; k < 50 && (Paint.count || 0) === n; k++) await this.pause(10);
			if ((Paint.count || 0) !== n) t.push(Paint.lastMs);
			await this.pause(30);
		}
		if (!t.length) return null;
		const s = t.slice().sort((a, b) => a - b);
		return { first: t[0], median: s[Math.floor(s.length / 2)], max: s[s.length - 1] };
	},

	async run() {
		this.results = [];
		const was = App.screenId, wasPlName = plman.ActivePlaylist >= 0 ? plman.GetPlaylistName(plman.ActivePlaylist) : null, t0 = Date.now();
		const lib = fb.GetLibraryItems();
		log(`speed: check started, ${lib.Count} tracks in the library`);

		// start-up, as measured when the skin started
		if (App.readyMs) this.add('Start-up (skin ready)', { first: App.readyMs, median: App.readyMs, max: App.readyMs }, 1000);

		// screens: build, then draw in the window (a full window paint; 33 ms = 30 frames a second)
		for (const id of ['home', 'playlist', 'library', 'details', 'settings']) { App.show(id); await this.pause(); }
		const L = App.screens.library;
		if (L) {
			this.add('Library: filter, sort and browse columns', this.time(() => L.recompute()), 50, `${(L.shown || []).length} releases`);
			const p = await this.paintTime('library'); if (p) this.add('Library: draw (cover grid)', p, 33);
		}
		await this.pause();
		const P = App.screens.playlist;
		if (P) {
			App.show('playlist');
			this.add('Playlist: read and group the current playlist', this.time(() => P.load()), 100, `${P.tracks.length} tracks`);
			const p = await this.paintTime('playlist'); if (p) this.add('Playlist: draw', p, 33);
		}
		await this.pause();
		const D = App.screens.details;
		if (D && lib.Count) {
			App.show('details');
			this.add('Details: read one release', this.time(i => { D.showItem(lib[(i * 37) % lib.Count]); D.load && D.load(); }), 40);
			const p = await this.paintTime('details'); if (p) this.add('Details: draw', p, 33);
		}
		for (const id of ['home', 'settings']) {
			await this.pause();
			const p = await this.paintTime(id); if (p) this.add(id[0].toUpperCase() + id.slice(1) + ': draw', p, 33);
		}
		await this.pause();

		// a big playlist: the library repeated up to 10,000 tracks
		if (lib.Count && P) {
			const big = new FbMetadbHandleList();
			while (big.Count < 10000) big.AddRange(lib);
			const name = 'Speed check (made-up, removed after)';
			const pl = plman.CreatePlaylist(plman.PlaylistCount, name);
			try {
				plman.InsertPlaylistItems(pl, 0, big);
				plman.ActivePlaylist = pl;
				App.show('playlist');
				await this.pause();
				this.add('Playlist: 10,000 tracks, read and group', this.time(() => P.load(), 3), 400, `${big.Count} tracks`);
				const p = await this.paintTime('playlist'); if (p) this.add('Playlist: 10,000 tracks, draw', p, 33);
				await this.pause();
				this.add('Release order: 10,000 tracks, work out the order', this.time(() => Chron.read(big, 'artist'), 3), 150);
			} finally {
				// remove it by name, checked, in case playlists moved while the check ran
				const at = plman.FindPlaylist(name);
				if (at >= 0 && plman.GetPlaylistName(at) === name) plman.RemovePlaylist(at);
				const back = wasPlName === null ? -1 : plman.FindPlaylist(wasPlName);
				if (back >= 0) plman.ActivePlaylist = back;
				P.load();
			}
		}

		await this.pause();
		// media pictures: first drawing (made from SVG) and every drawing after
		{
			const kinds = ['vinyl', 'cd', 'cassette', 'reel', 'file'], img = gdi.CreateImage(200, 200);
			const size = 61 + (Date.now() % 7); // a size not drawn before, so the first one is made fresh
			const g = img.GetGraphics();
			try {
				const cold = Date.now(); for (const k of kinds) Media.draw(g, k, 0, 0, size); const c = Date.now() - cold;
				this.add('Media pictures: first drawing of all five', { first: c, median: c, max: c }, 150);
				this.add('Media pictures: drawing all five again', this.time(() => { for (const k of kinds) Media.draw(g, k, 0, 0, size, 1.3); }, 20), 4);
			} finally { img.ReleaseGraphics(g); }
		}

		await this.pause();
		// Discogs collection: read a made-up 10,000-release file the way yours is read
		{
			const C = DiscogsCollection, dir = MOR.dataDir + 'speed\\';
			const user = Settings.get('account.discogs');
			const saved = { DIR: C.DIR, DIRS: C.DIRS, data: C.data, raw: C.raw, status: C.status, statusText: C.statusText };
			try {
				if (!utils.IsDirectory(dir)) utils.CreateFolder(dir);
				const coll = [], wants = [];
				for (let i = 0; i < 10000; i++) coll.push({ id: 100000 + i, instance: i, folder: 1 + (i % 5), rating: i % 6, added: '2020-01-01T10:00:00-08:00', master: 5000 + (i >> 1), title: 'Made-up release ' + i, year: 1960 + (i % 60), artist: 'Made-up Artist ' + (i % 900), label: 'Made-up Label ' + (i % 300), catno: 'MU-' + i, format: 'Vinyl, LP, Album' });
				for (let i = 0; i < 2000; i++) wants.push({ id: 300000 + i, added: '2021-01-01T10:00:00-08:00', title: 'Wanted ' + i, artist: 'Made-up Artist', format: 'CD, Album' });
				const now = new Date().toISOString();
				utils.WriteTextFile(dir + 'mor-collection.json', JSON.stringify({ version: 1, user: 'made-up', updated: now, folders: [{ id: 1, name: 'A' }], collection: coll, wants }), false, 65001);
				C.DIR = dir; C.DIRS = [dir];
				this.add('Discogs collection: read 10,000 releases', this.time(i => {
					utils.WriteTextFile(dir + 'mor-collection-status.json', JSON.stringify({ ok: true, at: now, n: i }), false, 65001);
					C.load();
				}, 3), 150, `${C.data ? C.data.owned.size : 0} releases`);
				await this.pause();
				if (L && L.albums && L.albums.length) { this.add('Left to rip: 10,000 releases against the library', this.time(() => { ToRip.forget(); ToRip.read(L.albums); }, 3), 150, `${L.albums.length} albums in the library`); ToRip.forget(); }
				this.add('Discogs collection: look up one release', this.time(() => { for (let i = 0; i < 10000; i++) C.owned(100000 + i); }, 5), 10, '10,000 lookups');
			} finally {
				Object.assign(C, saved);
				if (Settings.get('account.discogs') !== user) Settings.set('account.discogs', user); // reading the made-up file fills in its name
				try { utils.RemovePath(dir); } catch (e) {}
			}
		}

		await this.pause();
		// Which pressing: 1,000 made-up pressings against what you typed
		{
			const all = Array.from({ length: 1000 }, (_, i) => [[0, 'A', 0, `SMR 114 A-${i}U ORLAKE and a line etched by hand`, ''], [0, 'B', 0, `SMR 114 B-${i % 9}U ORLAKE`, ''], [-1, '', 0, '7 31456 01142 5', 'b']]);
			this.add('Which pressing: 1,000 pressings put in order', this.time(i => { const t = { a: 'SMR 114 A-' + i, b: 'SMR114 B' }; all.map(l => Pressings.match(Pressings.forKind(l, 'record'), t, ['A', 'B']).score).sort((a, b) => b - a); }), 100);
		}
		// the now playing view, as it is (nothing is started or stopped)
		if (!App.big) {
			App.nowPlaying(); await this.pause(400);
			const t = [];
			for (let i = 0; i < this.RUNS && App.big; i++) { const n = Paint.count || 0; App.stage.only = null; window.Repaint(true); for (let k = 0; k < 50 && (Paint.count || 0) === n; k++) await this.pause(10); t.push(Paint.lastMs); await this.pause(30); }
			if (App.stage && App.stage.open) App.stage.hide();
			if (t.length) { const s = t.slice().sort((a, b) => a - b); this.add('Now playing view: draw', { first: t[0], median: s[Math.floor(s.length / 2)], max: s[s.length - 1] }, 33, fb.IsPlaying ? '' : 'nothing playing'); }
		}

		App.show(was || 'home');
		const out = { at: new Date().toISOString(), version: MOR.version, tracks: lib.Count, ms: Date.now() - t0, results: this.results };
		try {
			const file = MOR.dataDir + 'speed-results.json';
			let hist = [];
			try { if (utils.IsFile(file)) hist = JSON.parse(utils.ReadTextFile(file, 65001)); } catch (e) { hist = []; }
			hist.push(out);
			utils.WriteTextFile(file, JSON.stringify(hist.slice(-50), null, 1), false, 65001);
		} catch (e) { log('speed: could not save results:', e.message); }
		log(`speed: check done in ${out.ms} ms`);
		return out;
	},

	report(out) {
		const slow = out.results.filter(r => !r.ok);
		const lines = out.results.map(r => `${r.ok ? '  ' : '! '}${r.name}: ${r.median} ms (target ${r.target} ms)${r.note ? '  · ' + r.note : ''}`);
		return (slow.length ? `${slow.length} of ${out.results.length} slower than their target (marked !).` : `All ${out.results.length} within their targets.`) +
			`\nLibrary: ${out.tracks} tracks. Typical (median) times:\n\n` + lines.join('\n');
	},
};

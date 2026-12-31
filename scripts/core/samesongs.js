'use strict';
// "Also on 4 other releases": which songs you have on more than one release. The whole
// library is read once in the background, the first time a playlist shows it, and again
// when albums are added, removed or tagged. A song is told by its artist and title, spelled
// alike (songArtist and songTitle in core/plays.js), so a live or remixed version with its
// own title is another song. Copies of one release in several folders are one release.

// The release a track is on: the Discogs number, else album artist and album.
// (Also sent to the background job as text, so it uses nothing from outside itself.)
function songRelease(rid, artist, album) {
	return /^\d+$/.test(rid) && rid !== '0' ? rid : album && album !== '?' ? artist.toLowerCase() + '|' + album.toLowerCase() : '';
}
// titles many different tracks have: they say nothing about being the same song
const SONG_NO_NAME = /^(?:(?:intro(?:duction)?|outro|interlude|untitled(?:track)?|notitle|skit|prelude|reprise|silence|blank|hiddentrack|bonustrack|unknown)\d{0,2}|(?:track|part|pt|side)\d{0,3}[a-d]?)$/;

function sameSongsJob(p) {
	const t0 = Date.now(), lib = fb.GetLibraryItems(), rows = fb.TitleFormat(p.fmt).EvalWithMetadbs(lib);
	const rules = new Function(p.rules)(), num = new RegExp(p.num, 'g'), none = new RegExp(p.none), artists = new Map(), at = new Map(), rels = [], songs = new Map();
	const clean = s => (s === '?' ? '' : s.replace(num, ''));
	for (const s of rows) {
		const v = s.split('\u0001'), rel = rules.songRelease(v[4], clean(v[2]), v[3]);
		if (!rel || v[0] === '?' || v[1] === '?') continue;
		let a = artists.get(v[0]);
		if (a === undefined) artists.set(v[0], a = rules.songArtist(clean(v[0])));
		const t = rules.songTitle(v[1]);
		if (!a || !t || none.test(t)) continue;
		let r = at.get(rel);
		if (r === undefined) { at.set(rel, r = rels.length); rels.push([rel, clean(v[2]), v[3], v[4], v[5], v[6]]); }
		let k = a + '|' + t; k = p.same[k] || k;
		const l = songs.get(k);
		if (l === undefined) songs.set(k, [r]); else if (!l.includes(r)) l.push(r);
	}
	// only what is on two or more, with the releases that takes
	const out = [], used = new Map(), list = [];
	for (const [k, l] of songs) {
		if (l.length < 2) continue;
		out.push([k, l.map(r => { let n = used.get(r); if (n === undefined) { used.set(r, n = list.length); list.push(rels[r]); } return n; })]);
	}
	return { songs: out, rels: list, tracks: rows.length, ms: Date.now() - t0 };
}

const SameSongs = {
	songs: null, rels: [], version: 0, wanted: false, busy: false, again: false, timer: 0,

	fields: () => ['%artist%', '%title%', '%album artist%', '%album%', '[%discogs_release_id%]', TAG.YEAR, '[$if2(%discogs_catalog%,%catalognumber%)]'].join('$char(1)'),
	// asked for by a playlist that shows it: read the library, once it is ready
	want() { if (this.wanted) return; this.wanted = true; this.soon(1500); },
	soon(ms = 8000) {
		if (!this.wanted) return;
		if (this.timer) window.ClearTimeout(this.timer);
		this.timer = window.SetTimeout(() => { this.timer = 0; this.run(); }, ms);
	},
	run() {
		if (this.busy) { this.again = true; return; }
		if (typeof Worker === 'undefined' || !Worker.RunAsync) return;
		if (!fb.IsLibraryInitialised || !fb.IsLibraryInitialised()) { this.soon(3000); return; }
		if (!Settings.get('rows.also')) { this.wanted = false; return; } // switched off: read when it is switched on again
		this.busy = true;
		const rules = `${songArtist}\n${songTitle}\n${songRelease}\nreturn { songArtist, songTitle, songRelease };`;
		Worker.RunAsync(sameSongsJob, { fmt: this.fields(), rules, num: NAME_NUM.source, none: SONG_NO_NAME.source, same: Plays.sameSong }).then(res => {
			const t = Date.now();
			this.songs = new Map(res.songs); this.rels = res.rels; this.version++;
			log(`songs on several releases: ${res.songs.length}, on ${res.rels.length} releases, from ${res.tracks} tracks in ${res.ms} ms, taken over in ${Date.now() - t} ms`);
			const p = App.screens.playlist; if (p && App.screenId === 'playlist') p.app.repaintRect(p.rect);
		}).catch(e => log('songs on several releases failed:', (e && e.message) || String(e))).finally(() => { this.busy = false; if (this.again) { this.again = false; this.soon(); } });
	},
	// the other releases a song is on, oldest first: [{ artist, album, rid, year, catno }]
	others(artist, title, rid, albumArtist, album) {
		if (!this.songs || !artist || artist === '?' || !title || title === '?') return [];
		const l = this.songs.get(Plays.song(artist, title));
		if (!l) return [];
		const me = songRelease(rid, Names.strip(albumArtist), album);
		return l.map(n => this.rels[n]).filter(r => r[0] !== me).map(r => ({ artist: r[1], album: r[2], rid: r[3], year: r[4] === '?' ? '' : r[4], catno: r[5] }))
			.sort((a, b) => (a.year || '9999').localeCompare(b.year || '9999') || a.album.localeCompare(b.album));
	},
	name(r, artist) { return [r.album + (songArtist(r.artist) !== songArtist(artist) && r.artist ? ` (${r.artist})` : ''), r.year, r.catno].filter(Boolean).join('  \u00B7  '); },
	// the tracks of one of those releases, and which of them is the song
	find(r, artist, title) {
		const items = Actions.albumItems(r); if (!items || !items.Count) return null;
		const k = Plays.song(artist, title), at = fb.TitleFormat('%artist%$char(1)%title%').EvalWithMetadbs(items).findIndex(s => { const v = s.split('\u0001'); return Plays.song(Names.strip(v[0]), v[1]) === k; });
		return at < 0 ? null : { items, at };
	},
	MOST: 30, // lines in the menu
	menu(x, y, list, artist, title, after) {
		const m = new SkinMenu(), acts = [], act = run => { acts.push(run); return acts.length; };
		const find = (r, run) => { const f = this.find(r, artist, title); if (f) run(f); else fb.ShowPopupMessage('That release is no longer in your library, or its tags have changed.', MOR.name); };
		for (const r of list.slice(0, this.MOST)) {
			const sub = new SkinMenu();
			sub.AppendMenuItem(0, act(() => find(r, f => Actions.playItems(f.items, undefined, f.at))), 'Play it, then the rest of that release');
			sub.AppendMenuItem(0, act(() => find(r, f => { const l = fb.CreateHandleList(); l.Add(f.items[f.at]); after(l); })), 'Add it here, under this one');
			if (/^\d+$/.test(r.rid)) sub.AppendMenuItem(0, act(() => Actions.openDiscogs('release', r.rid)), 'Open the release on Discogs');
			sub.AppendTo(m, 0, this.name(r, artist));
		}
		if (list.length > this.MOST) m.AppendMenuItem(1, 0, `and ${list.length - this.MOST} more`);
		m.Track(x, y, id => { if (id > 0 && acts[id - 1]) acts[id - 1](); });
	},
};

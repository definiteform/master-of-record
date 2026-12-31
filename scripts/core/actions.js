'use strict';
// Actions shared by Home, the Playlist sidebar and the Ctrl+K search.

// foobar2000's own track commands (tagging, converters, foo_discogger...) as a
// Windows menu; null = the playlist selection.
function nativeTrackMenu(items, x, y) {
	const m = window.CreatePopupMenu(), cm = fb.CreateContextMenuManager();
	if (items) cm.InitContext(items); else cm.InitContextPlaylist();
	cm.BuildMenu(m, 1, 5000);
	const id = MenuHost.popNative(m, x, y);
	if (id > 0) cm.ExecuteByID(id - 1);
}

// The last line of an album's or track's menu: foobar2000's own right-click menu for it.
// `get` gives the tracks, asked only when the line is chosen.
function appendNativeCommands(m, get) {
	m.AppendMenuSeparator();
	m.AppendNative('foobar2000 commands', (x, y) => { const items = get(); if (items && items.Count) nativeTrackMenu(items, x, y); });
}

const Actions = {
	// Sort a handle list by a title-format pattern, keys read in one batch.
	// Stable: tracks with equal keys keep their order.
	sortHandles(list, pattern) {
		if (!list || list.Count < 2) return list;
		const keys = fb.TitleFormat(pattern).EvalWithMetadbs(list);
		const idx = keys.map((k, i) => i).sort((a, b) => (keys[a] < keys[b] ? -1 : keys[a] > keys[b] ? 1 : a - b));
		const out = fb.CreateHandleList();
		for (const i of idx) out.Add(list[i]);
		const discs = pattern === Grouping.ALBUM_ORDER ? Discs.order(out) : null; // discs in folders of their own: 2 before 10
		if (!discs) return out;
		const put = fb.CreateHandleList();
		for (const i of discs) put.Add(out[i]);
		return put;
	},

	q(v) { return '"' + String(v).replace(/"/g, '') + '"'; },

	// All library tracks of an album: by Discogs release id when known (exact),
	// otherwise by album artist + album.
	albumItems(a, h) {
		let items = null;
		try {
			const query = /^\d+$/.test(a.rid || '') ? `discogs_release_id IS ${this.q(a.rid)}` : `"album artist" IS ${this.q(a.artist)} AND album IS ${this.q(a.album)}`;
			items = fb.GetQueryItems(fb.GetLibraryItems(), query);
		} catch (e) { log('album query failed:', e.message); }
		if ((!items || !items.Count) && h) { items = fb.CreateHandleList(); items.Add(h); }
		return items ? this.sortHandles(items, Grouping.ALBUM_ORDER) : items;
	},

	playItems(items, name = 'Now playing', at = 0) {
		if (!items || !items.Count) return;
		const pl = plman.FindOrCreatePlaylist(name, true);
		plman.ClearPlaylist(pl);
		plman.InsertPlaylistItems(pl, 0, items);
		plman.ActivePlaylist = pl;
		plman.ExecutePlaylistDefaultAction(pl, at);
	},

	playAlbum(a, h) { this.playItems(this.albumItems(a, h)); },

	queueAlbum(a, h) {
		const items = this.albumItems(a, h);
		if (items && items.Count && plman.ActivePlaylist >= 0) plman.InsertPlaylistItems(plman.ActivePlaylist, plman.PlaylistItemCount(plman.ActivePlaylist), items);
	},

	openDiscogs(kind, id) {
		if (!id) return;
		try { utils.Run(`https://www.discogs.com/${kind}/${parseInt(id, 10)}`); } catch (e) { log('could not open Discogs page:', e.message); }
	},
};

// foo_discogger, driven through its own right-click commands: the skin never
// talks to Discogs itself and never sees your Discogs sign-in.
const Discogger = {
	// ships with the skin, next to its scripts folder (".." folded away for Explorer)
	SETUP_FILE: (ROOT + '..\\setup\\Master of Record tags.tm').split('\\').reduce((a, p) => (p === '..' ? a.slice(0, -1) : p === '.' ? a : [...a, p]), []).join('\\'),
	installed() {
		if (this.on === undefined) { try { this.on = utils.CheckComponent('foo_discogger', true); } catch (e) { this.on = false; } }
		return this.on;
	},
	// a handle list from a handle, a list, or null (= the playlist selection)
	list(items) {
		if (!items) return plman.ActivePlaylist >= 0 ? plman.GetPlaylistSelectedItems(plman.ActivePlaylist) : null;
		if (items.Count !== undefined) return items;
		const l = fb.CreateHandleList(); l.Add(items); return l;
	},
	// its commands sit under Discogger in the right-click menu (inside Tagging when
	// foobar2000 groups them); 8 = run it even if hidden from the menu
	run(command, items) {
		const l = this.list(items);
		if (!l || !l.Count) return false;
		for (const path of [`Discogger/${command}`, `Tagging/Discogger/${command}`]) {
			try { if (fb.RunContextCommandWithMetadb(path, l, 8)) return true; } catch (e) { log('foo_discogger command failed:', path, e.message); }
		}
		return false;
	},
	tag(items) {
		if (!this.installed()) { fb.ShowPopupMessage('Tagging with Discogs needs the foo_discogger component. Settings, Discogs and scrobbling, says how to add it.', MOR.name); return; }
		if (!this.run('Write tags...', items)) fb.ShowPopupMessage('foo_discogger did not start: it may still have a window open for another release. Finish or close that window, then try again.', MOR.name);
	},
	// its Tag mappings window; the command needs a track, any track
	openTagSetup() {
		let h = null;
		try { h = fb.GetFocusItem() || fb.GetNowPlaying(); if (!h) { const lib = fb.GetLibraryItems(); if (lib.Count) h = lib[0]; } } catch (e) { /* none */ }
		if (!h || !this.run('Edit tag mappings...', h)) fb.ShowPopupMessage('Could not open foo_discogger\'s Tag mappings. Add at least one track to foobar2000 first, or right-click any track and choose Discogger, Edit tag mappings.', MOR.name);
	},
	// Which albums carry every field the skin reads. Format and the community counts
	// are written for every release once the skin's tag setup is in use, so an album
	// with a release id but without them was tagged before it.
	check: null, checking: false,
	fieldCheck(onDone) {
		if (this.check && Date.now() - this.check.at < 30000) return this.check;
		if (!this.checking) {
			this.checking = true;
			setTimeout(() => {
				try { this.check = this.runCheck(); } catch (e) { log('Discogs field check failed:', e.message); this.check = { error: true, at: Date.now() }; }
				this.checking = false;
				if (onDone) onDone();
			}, 50);
		}
		return this.check; // the last result (or null) until the new one is in
	},
	runCheck() {
		const t0 = Date.now(), lib = fb.GetLibraryItems();
		const rows = fb.TitleFormat('%album artist%|%album%$char(1)$if(%discogs_release_id%,1,0)$if(%discogs_format%,1,0)$if(%discogs_members_have%,1,0)').EvalWithMetadbs(lib);
		const albums = new Map();
		rows.forEach((r, i) => {
			const [k, f] = r.split('\u0001');
			let a = albums.get(k);
			if (!a) albums.set(k, (a = { rid: false, thin: false, idx: [] }));
			a.idx.push(i);
			if (f[0] === '1') { a.rid = true; if (f[1] !== '1' || f[2] !== '1') a.thin = true; }
		});
		const res = { at: Date.now(), lib, albums: albums.size, full: 0, thin: [], off: [] };
		for (const a of albums.values()) { if (!a.rid) res.off.push(a.idx); else if (a.thin) res.thin.push(a.idx); else res.full++; }
		log(`Discogs field check: ${res.albums} albums, ${res.full} full, ${res.thin.length} fewer fields, ${res.off.length} not on Discogs, in ${Date.now() - t0} ms`);
		return res;
	},
	// a playlist of the albums from the check, ready to select and tag
	checkPlaylist(kind) {
		const c = this.check;
		if (!c || !c[kind] || !c[kind].length) return;
		const l = fb.CreateHandleList();
		for (const idx of c[kind]) for (const i of idx) l.Add(c.lib[i]);
		const name = kind === 'off' ? 'Not on Discogs yet' : 'Tagged with fewer Discogs fields';
		let pl = plman.FindPlaylist(name);
		if (pl < 0) pl = plman.CreatePlaylist(plman.PlaylistCount, name); else plman.ClearPlaylist(pl);
		plman.InsertPlaylistItems(pl, 0, Actions.sortHandles(l, Grouping.ALBUM_ORDER));
		plman.ActivePlaylist = pl;
		App.show('playlist');
	},
	showSetupFile() {
		if (utils.IsFile(this.SETUP_FILE)) utils.Run('explorer.exe', `/select,"${this.SETUP_FILE}"`);
		else fb.ShowPopupMessage(`The setup file is missing. It belongs here:\n${this.SETUP_FILE}`, MOR.name);
	},
};

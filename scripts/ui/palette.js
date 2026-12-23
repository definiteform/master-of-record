'use strict';
// Ctrl+K search: one box for settings, commands, playlists and the library
// (albums, tracks, artists, labels, catalogue numbers). The full foobar2000
// menu is included, so nothing is out of reach. Built on first open only.

const KIND_LABEL = { setting: 'Setting', command: 'Command', menu: 'Menu', playlist: 'Playlist', album: 'Album', track: 'Track' };
const TF_PAL_TRACK = fb.TitleFormat('%album artist%$char(1)%album%$char(1)%discogs_release_id%$char(1)%title%$char(1)%artist%$char(1)%date%$char(1)%discogs_catalog%$char(1)%discogs_label%');

class Palette {
	constructor(app) {
		this.app = app; this.open = false; this.query = ''; this.results = []; this.sel = 0; this.top = 0;
		this.static = null; this.lib = null; this.libResults = []; this.libNote = '';
		this.searchSoon = debounce(() => this.searchLibrary(), 160);
		this.rect = null; this.rowsR = [];
	}

	// ---------------------------------------------------------- index
	buildStatic() {
		const t0 = Date.now(), out = [];
		const add = (kind, title, detail, run, keys = '') => out.push({ kind, title, detail, run, hay: (title + ' ' + detail + ' ' + keys).toLowerCase() });
		NAV_ITEMS.filter(n => !n.run).forEach(n => add('command', 'Go to ' + n.label, 'Key ' + n.key, () => this.app.show(n.id), 'screen open show'));
		add('command', 'Play or pause', 'Space', () => Flip.toggle(), 'resume');
		add('command', 'Next track', 'Ctrl+Right', () => fb.Next(), 'skip');
		add('command', 'Previous track', 'Ctrl+Left', () => fb.Prev(), 'back');
		add('command', 'Stop', '', () => Flip.stop());
		add('command', 'Play a random album', 'Home', () => { this.app.show('home'); this.app.screens.home && this.app.screens.home.action('random'); }, 'shuffle');
		add('command', 'Refresh Home', '', () => { this.app.show('home'); this.app.screens.home.refresh(); }, 'reload update');
		add('command', 'Now playing view', 'Key N or Ctrl+J', () => this.app.nowPlaying(), 'full screen window big cover vu meter vinyl record spinning visualisation');
		add('command', 'Refresh covers', 'F5', () => Refresh.now(), 'reload artwork picture changed folder.jpg update');
		add('command', 'Mini player', 'Ctrl+M', () => this.app.toggleMini(), 'small compact miniature window bar card sleeve shrink');
		add('command', 'Keyboard shortcuts', 'F1', () => this.app.openPanel('keys'), 'keys hotkeys help list');
		add('command', 'foobar2000 preferences', '', () => fb.ShowPreferences(), 'options settings');
		add('command', 'Settings', 'Every skin setting', () => this.app.show('settings'), 'options preferences setup configure');
		add('command', 'Themes, day and night, text size', 'Gallery', () => this.app.themes(), 'theme colour color look dark light night');
		add('command', YOU_LOVE, 'Your list', () => this.app.labels(), 'artist artists band group heart label labels logo logos favourite favorite series love');
		TEXT_SIZE_NAMES.forEach((n, i) => add('setting', 'Text size: ' + n, 'Themes', () => { Settings.set('textSize', i); Theme.fonts(); this.app.layout(); this.app.repaint(); }, 'font bigger smaller'));
		Theme.all().forEach(t => add('setting', 'Theme: ' + t.name, t.dark ? 'Dark' : 'Light', () => { Settings.set('theme', t.id); Theme.build(); this.app.repaint(); }, 'colour color look'));
		GROUPINGS.forEach(g => add('setting', 'Group playlist by: ' + g.name, 'Playlist grouping', () => {
			Grouping.set(plman.ActivePlaylist >= 0 ? plman.GetPlaylistName(plman.ActivePlaylist) : '', g.id);
			if (g.autoSort && Settings.get('grouping.autoSort')) Grouping.sortPlaylist(g);
			if (this.app.screens.playlist) this.app.screens.playlist.changed();
			this.app.show('playlist');
		}, 'grouping groups ' + (g.find || '')));
		[['artist', 'album artist'], ['label', 'label'], ['genre', 'genre'], ['style', 'style'], ['decade', 'decade'], ['year', 'year'], ['format', 'format'], ['country', 'country']]
			.forEach(([id, name]) => add('command', 'Browse library by ' + name, 'Library', () => { this.app.show('library'); this.app.screens.library.browse(id); }, 'library browse discogs'));
		[['rip', 'Left to rip', 'records own collection not ripped discogs todo'], ['check', 'Rip check', 'missing tracks lossy mp3 no cover quality files problems']].forEach(([id, name, keys]) => add('command', name, 'Library', () => { this.app.show('library'); this.app.screens.library.setMode(id); }, keys));
		add('command', 'Price watch', 'Discogs', () => this.app.openPanel('watch'), 'wantlist prices cheapest copy for sale discogs market');
		add('command', 'Which pressing do I have?', 'Discogs', () => { this.app.show('details'); this.app.screens.details.whichPressing(); }, 'runout matrix etched dead wax identify version discogs');
		[['grid', 'covers'], ['list', 'a list']].forEach(([v, name]) => add('setting', 'Show the library as ' + name, 'Library', () => { Settings.set('library.view', v); this.app.show('library'); this.app.screens.library.changed(false); }, 'library view grid list'));
		for (const k in SETTING_DEFS) {
			const d = SETTING_DEFS[k];
			if (d.hidden || typeof d.def !== 'boolean') continue;
			add('setting', d.label, d.group, () => {
				Settings.set(k, !Settings.get(k));
				if (k === 'window.frameless') Frame.apply();
				if (k === 'motion.reduce') this.app.np.setMove(Settings.get(k) ? 'still' : Settings.get('motion.level'));
				Theme.build(); this.app.layout();
				if (this.app.screens.playlist) this.app.screens.playlist.changed();
				this.app.repaint();
			}, 'toggle on off');
			out[out.length - 1].setting = k;
		}
		try {
			for (const c of JSON.parse(fb.EnumerateMainMenuCommands())) {
				if (!c.Visible || c.Type !== 'Fixed') continue;
				const parts = c.FullPath.split('/');
				add('menu', parts[parts.length - 1], parts.slice(0, -1).join(' › '), () => fb.RunMainMenuCommand(c.FullPath));
			}
		} catch (e) { log('menu index failed:', e.message); }
		this.static = out;
		log(`search index: ${out.length} items in ${Date.now() - t0} ms`);
	}

	playlistItems() {
		const out = [];
		for (let i = 0; i < plman.PlaylistCount; i++) {
			const name = plman.GetPlaylistName(i);
			out.push({ kind: 'playlist', title: name, detail: plman.PlaylistItemCount(i) + ' tracks', run: () => { plman.ActivePlaylist = i; this.app.show('playlist'); }, hay: name.toLowerCase() + ' playlist' });
		}
		return out;
	}

	// ---------------------------------------------------------- search
	// anchor: a search box on a screen (Home) to type into in place; the results
	// then drop down under it. Without one, the box opens in the middle (Ctrl+K).
	show(anchor) {
		this.anchor = anchor || null;
		if (!this.static) this.buildStatic();
		this.lib = fb.GetLibraryItems();
		this.open = true; this.query = ''; this.libResults = []; this.libNote = ''; this.sel = 0; this.top = 0;
		this.filter();
		this.app.repaint();
	}
	hide() { this.open = false; this.lib = null; this.app.tooltip(''); this.app.repaint(); }

	filter() {
		const words = this.query.toLowerCase().split(/\s+/).filter(Boolean);
		const pool = this.static.concat(this.playlistItems());
		let res;
		if (!words.length) res = pool.filter(p => p.kind === 'command' || p.kind === 'playlist').slice(0, 12);
		else {
			res = pool.filter(p => words.every(w => p.hay.includes(w)))
				.map(p => ({ p, s: (p.title.toLowerCase().startsWith(words[0]) ? 0 : 1) + (p.kind === 'menu' ? 1 : 0) }))
				.sort((a, b) => a.s - b.s).map(x => x.p).slice(0, 30);
		}
		this.results = this.libResults.concat(res);
		this.sel = Math.min(this.sel, Math.max(0, this.results.length - 1));
		this.top = 0;
	}

	searchLibrary() {
		const words = this.query.trim().split(/\s+/).filter(w => w.length > 0);
		this.libResults = []; this.libNote = '';
		if (!this.open || !this.lib || this.query.trim().length < 3) { this.filter(); this.app.repaint(); return; }
		const t0 = Date.now();
		const fields = ['artist', '"album artist"', 'album', 'title', 'discogs_label', 'discogs_catalog', 'date'];
		const q = words.map(w => '(' + fields.map(f => `${f} HAS "${w.replace(/"/g, '')}"`).join(' OR ') + ')').join(' AND ');
		let found = null;
		try { found = fb.GetQueryItems(this.lib, q); } catch (e) { log('library search failed:', e.message); }
		if (found && found.Count) {
			if (found.Count > 20000) this.libNote = `${found.Count.toLocaleString()} matches: type more to narrow it down`;
			else {
				const rows = TF_PAL_TRACK.EvalWithMetadbs(found).map(s => s.split('\u0001').map(v => (v === '?' ? '' : v)));
				const albums = new Map(), tracks = [];
				const lw = words.map(w => w.toLowerCase());
				rows.forEach((r, i) => {
					const key = r[0] + '\u0002' + r[1] + '\u0002' + r[2];
					if (!albums.has(key)) albums.set(key, { r, i, n: 0 });
					albums.get(key).n++;
					if (tracks.length < 6 && lw.every(w => (r[3] + ' ' + r[4]).toLowerCase().includes(w))) tracks.push({ r, i });
				});
				if (albums.size > 1) {
					const all = found.Clone ? found.Clone() : found;
					this.libResults.push({ kind: 'album', title: `Play all ${albums.size.toLocaleString()} albums matching “${this.query.trim()}”`, detail: `${found.Count.toLocaleString()} tracks, oldest release first`,
						run: () => Actions.playItems(Actions.sortHandles(all, Grouping.ALBUM_ORDER)),
						items: () => Actions.sortHandles(all, Grouping.ALBUM_ORDER), name: this.query.trim(),
						alt: () => { if (plman.ActivePlaylist >= 0) plman.InsertPlaylistItems(plman.ActivePlaylist, plman.PlaylistItemCount(plman.ActivePlaylist), Actions.sortHandles(all, Grouping.ALBUM_ORDER)); } });
				}
				for (const { r, i, n } of [...albums.values()].slice(0, 8)) {
					const h = found[i], a = { artist: r[0], album: r[1], rid: r[2] };
					this.libResults.push({ kind: 'album', title: r[1] || '(no album)', detail: [Names.strip(r[0]), r[5], r[6], Names.strip(r[7])].filter(Boolean).join('  ·  '), run: () => Actions.playAlbum(a, h), alt: () => Actions.queueAlbum(a, h), items: () => Actions.albumItems(a, h), name: r[1] || 'Album', handle: h, rid: r[2] });
				}
				for (const { r, i } of tracks) {
					const h = found[i];
					this.libResults.push({ kind: 'track', title: r[3], detail: [Names.strip(r[4]), r[1]].filter(Boolean).join('  ·  '), run: () => { const l = fb.CreateHandleList(); l.Add(h); Actions.playItems(l); }, items: () => { const l = fb.CreateHandleList(); l.Add(h); return l; }, name: r[3] || 'Track', handle: h });
				}
			}
		}
		log(`library search: ${found ? found.Count : 0} matches in ${Date.now() - t0} ms`);
		this.filter();
		this.app.repaint();
	}

	// ---------------------------------------------------------- paint
	layout(w, h) {
		const a = this.anchor;
		if (a) { this.rect = { x: a.x, y: a.y, w: a.w, h: 0 }; return; }
		const bw = Math.min(px(680), w - gu(10));
		this.rect = { x: Math.floor((w - bw) / 2), y: gu(10), w: bw, h: 0 };
	}

	paint(gr) {
		const c = Theme.c, f = Theme.f, W = this.app.w, H = this.app.h;
		this.layout(W, H);
		const a = this.anchor;
		if (!a) gr.FillSolidRect(0, 0, W, H, rgb(0, 0, 0, c.dark ? 140 : 90));
		const r = this.rect, rowH = gu(5), inH = a ? a.h : gu(7), qf = a ? f.body : f.title;
		const maxRows = Math.max(3, Math.min(10, Math.floor((H - r.y - inH - gu(12)) / rowH)));
		const n = Math.min(maxRows, this.results.length);
		r.h = inH + (n ? n * rowH + gu(2) : 0) + (this.libNote || !n ? gu(4) : 0) + gu(4);
		const rad = a ? px(10) : px(12);
		roundRect(gr, r.x, r.y, r.w, r.h, rad, c.bg);
		if (a) roundRect(gr, r.x, r.y, r.w, inH, rad, c.raised); // the Home box itself, now typed into
		gr.SetSmoothingMode(4); gr.DrawRoundRect(r.x, r.y, r.w - 1, r.h - 1, rad, rad, 1, a ? c.accent : c.line); gr.SetSmoothingMode(0);
		// input
		txt(gr, ICON.search, f.icon, c.dim, r.x + (a ? gu(1.5) : gu(2)), r.y, gu(3), inH, DT.center | DT_LINE);
		const tx = r.x + (a ? gu(5.5) : gu(6));
		if (this.query) {
			txt(gr, this.query, qf, c.text, tx, r.y, r.w - gu(8), inH);
			const cw = Math.min(textW(gr, this.query, qf), r.w - gu(8));
			gr.FillSolidRect(tx + cw + px(2), r.y + Math.round(inH * 0.28), px(2), inH - 2 * Math.round(inH * 0.28), c.accent);
		} else {
			// in the Home box the words stay exactly where they were before the click;
			// the cursor sits just in front of them
			const cx = a ? tx - px(4) : tx, px0 = a ? tx : tx + px(8);
			gr.FillSolidRect(cx, r.y + Math.round(inH * 0.28), px(2), inH - 2 * Math.round(inH * 0.28), c.accent);
			txt(gr, a ? 'Search releases, artists, labels, catalogue numbers, settings…   just start typing' : 'Search settings, commands, playlists, albums, labels…', f.body, c.faint, px0, r.y, a ? r.w - gu(16) - (px0 - r.x - gu(5.5)) : r.w - gu(8), inH);
		}
		gr.FillSolidRect(r.x, r.y + inH, r.w, 1, c.line);
		// results
		if (this.sel < this.top) this.top = this.sel;
		if (this.sel >= this.top + maxRows) this.top = this.sel - maxRows + 1;
		this.rowsR = [];
		let y = r.y + inH + gu(1);
		for (let k = 0; k < n; k++) {
			const i = this.top + k, it = this.results[i], rr = { x: r.x + gu(1), y, w: r.w - gu(2), h: rowH };
			if (i === this.sel) roundRect(gr, rr.x, rr.y, rr.w, rr.h, px(8), c.accentSoft);
			const tagW = gu(10);
			let title = it.title;
			if (it.setting) title += Settings.get(it.setting) ? '   (on)' : '   (off)';
			txt(gr, title, f.body, c.text, rr.x + gu(2), rr.y + px(4), rr.w - tagW - gu(4), gu(3));
			txt(gr, it.detail, f.small, c.dim, rr.x + gu(2), rr.y + gu(3), rr.w - tagW - gu(4), gu(2));
			txt(gr, KIND_LABEL[it.kind], f.small, it.kind === 'album' || it.kind === 'track' ? c.accent : c.faint, rr.x + rr.w - tagW - gu(1), rr.y, tagW, rr.h, DT.right | DT_LINE);
			this.rowsR.push({ r: rr, i });
			y += rowH;
		}
		const note = this.libNote || (!n ? (this.query ? 'Nothing found' : '') : '');
		if (note) { txt(gr, note, f.small, c.dim, r.x + gu(3), y + gu(1), r.w - gu(6), gu(3)); y += gu(4); }
		txt(gr, '\u2191 \u2193 to move   ·   Enter to run   ·   Shift+Enter or right-click to add to a playlist   ·   Esc to close', f.small, c.faint, r.x + gu(3), r.y + r.h - gu(4), r.w - gu(6), gu(3));
	}

	// ---------------------------------------------------------- input
	run(i, alt) {
		const it = this.results[i];
		if (!it) return;
		this.hide();
		try { (alt && it.alt ? it.alt : it.run)(); } catch (e) { log('command failed:', e.message); }
	}

	key(vkey) {
		const shift = utils.IsKeyPressed(0x10), ctrl = utils.IsKeyPressed(0x11);
		switch (vkey) {
			case 0x1B: this.hide(); return true;
			case 0x0D: this.run(this.sel, shift); return true;
			case 0x26: this.sel = Math.max(0, this.sel - 1); this.app.repaint(); return true;
			case 0x28: this.sel = Math.min(this.results.length - 1, this.sel + 1); this.app.repaint(); return true;
			case 0x21: this.sel = Math.max(0, this.sel - 8); this.app.repaint(); return true;
			case 0x22: this.sel = Math.min(this.results.length - 1, this.sel + 8); this.app.repaint(); return true;
			case 0x08: this.setQuery(ctrl ? '' : this.query.slice(0, -1)); return true;
			case 0x56: if (ctrl) { this.setQuery(this.query + (utils.GetClipboardText() || '').replace(/[\r\n]+/g, ' ')); return true; } break;
		}
		return true; // swallow other keys while open
	}

	char(code) {
		if (code < 32 || utils.IsKeyPressed(0x11)) return;
		this.setQuery(this.query + String.fromCharCode(code));
	}

	setQuery(q) {
		this.query = q.slice(0, 200); this.sel = 0;
		this.libResults = []; this.libNote = '';
		this.filter(); this.app.repaint();
		this.searchSoon();
	}

	move(x, y) {
		const hit = this.rowsR.find(k => inRect(x, y, k.r));
		if (hit && hit.i !== this.sel) { this.sel = hit.i; this.app.repaint(); }
	}
	up(x, y) {
		if (!inRect(x, y, this.rect)) { this.hide(); return; }
		const hit = this.rowsR.find(k => inRect(x, y, k.r));
		if (hit) this.run(hit.i, utils.IsKeyPressed(0x10));
	}
	// right-click an album or track: the same choices as on Home
	rup(x, y) {
		if (!inRect(x, y, this.rect)) { this.hide(); return; }
		const hit = this.rowsR.find(k => inRect(x, y, k.r)), it = hit && this.results[hit.i];
		if (!it) return;
		if (!it.items) { this.run(hit.i); return; }
		this.sel = hit.i; this.app.repaint();
		const m = new SkinMenu(), what = it.kind === 'track' ? 'track' : 'album';
		m.AppendMenuItem(0, 1, 'Play\tEnter');
		m.AppendMenuItem(0, 2, 'Play next (add to the playback queue)');
		m.AppendMenuItem(plman.ActivePlaylist >= 0 ? 0 : 1, 3, 'Add to the current playlist\tShift+Enter');
		m.AppendMenuItem(0, 4, 'Open in a new playlist');
		if (it.handle) { m.AppendMenuSeparator(); m.AppendMenuItem(0, 5, `Show this ${what} in Details`); }
		if (it.rid) m.AppendMenuItem(0, 6, 'Release on Discogs \u2197');
		appendNativeCommands(m, () => { this.hide(); return it.items(); });
		m.Track(x, y, id => {
			if (!id) return;
			this.hide();
			try {
				const items = id <= 4 ? it.items() : null;
				if (id === 1) Actions.playItems(items);
				else if (id === 2) { if (items) for (let i = 0; i < items.Count; i++) plman.AddItemToPlaybackQueue(items[i]); }
				else if (id === 3) { if (items && items.Count && plman.ActivePlaylist >= 0) plman.InsertPlaylistItems(plman.ActivePlaylist, plman.PlaylistItemCount(plman.ActivePlaylist), items); }
				else if (id === 4) { if (items && items.Count) { const pl = plman.CreatePlaylist(plman.PlaylistCount, it.name); plman.InsertPlaylistItems(pl, 0, items); plman.ActivePlaylist = pl; this.app.show('playlist'); } }
				else if (id === 5) { this.app.show('details'); const d = this.app.screens.details; if (d && d.showItem) d.showItem(it.handle); }
				else if (id === 6) Actions.openDiscogs('release', it.rid);
			} catch (e) { log('search menu:', e.message); }
		});
	}
	wheel(step) { this.sel = Math.max(0, Math.min(this.results.length - 1, this.sel - step)); this.app.repaint(); }
}

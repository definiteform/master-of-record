'use strict';
// The Library's other two lists: Left to rip (core/torip.js) and Rip check (core/ripcheck.js).
// The Library screen owns the header, the scroll positions and the mouse; this draws the left
// column, the line above the list and the list, and says what a click does.

const LIB_TABS = [['releases', 'Releases'], ['rip', 'Left to rip'], ['check', 'Rip check']];

class LibViews {
	constructor(lib) {
		this.lib = lib; this.app = lib.app;
		this.view = 'none'; this.kind = ''; this.folder = ''; this.check = 'all'; this.pick = '';
		this.thumbs = new ImageCache(24); this.asked = new Set(); this.queue = []; this.busy = 0;
		RipCheck.load();
		RipCheck.onChange = DiscogsTracks.onChange = () => { if (lib.mode !== 'releases' && this.app.screenId === 'library') this.app.repaintRect(lib.rect); };
	}
	get rip() { return this.lib.mode === 'rip'; }
	opened() { if (!this.rip && RipCheck.stale) RipCheck.run(); }

	// ------------------------------------------------------------ what is listed
	words() { return this.lib.text.toLowerCase().split(/\s+/).filter(Boolean); }
	get sort() { return RIP_SORTS.find(s => s.id === Settings.get('rip.sort')) || RIP_SORTS[0]; }
	// Left to rip: the chosen list, then text, format and folder; counts for the left column
	ripList() {
		const res = ToRip.read(this.lib.albums);
		if (!res) return null;
		const key = [this.view, this.kind, this.folder, this.lib.text, this.sort.id].join('|');
		if (this.made && this.made.key === key && this.made.res === res) return this.made;
		const w = this.words(), all = w.length ? res[this.view].filter(it => w.every(s => it.q.includes(s))) : res[this.view];
		const kinds = new Map(), folders = new Map(), names = DiscogsCollection.data.folders;
		const fitsKind = it => !this.kind || (it.kind || 'other') === this.kind, fitsFolder = it => !this.folder || String(it.folder) === this.folder;
		for (const it of all) {
			if (fitsFolder(it)) kinds.set(it.kind || 'other', (kinds.get(it.kind || 'other') || 0) + 1);
			if (it.folder !== undefined && fitsKind(it)) folders.set(String(it.folder), (folders.get(String(it.folder)) || 0) + 1);
		}
		const list = all.filter(it => fitsKind(it) && fitsFolder(it)).sort((a, b) => (b.now ? 1 : 0) - (a.now ? 1 : 0) || this.sort.cmp(a, b));
		return (this.made = { key, res, list, all: all.length, kinds: [...kinds].sort((a, b) => b[1] - a[1]), folders: [...folders].map(([id, n]) => [id, names.get(parseInt(id, 10)) || 'Folder ' + id, n]).sort((a, b) => libCmp(a[1], b[1])) });
	}
	checkList() { const w = this.words(), l = RipCheck.read()[this.check] || []; return w.length ? l.filter(o => w.every(s => o.q.includes(s))) : l; }
	go(o) { Object.assign(this, o); this.lib.scroll = 0; this.app.repaintRect(this.lib.rect); }

	// ------------------------------------------------------------ left column
	sections() {
		if (this.rip) {
			const m = this.ripList();
			if (!m) return [];
			const out = [['Your Discogs collection', RIP_VIEWS.filter(v => v.id !== 'hidden' || m.res.hidden.length).map(v => ({ name: v.name, n: m.res[v.id].length, on: this.view === v.id, run: () => this.go({ view: v.id, kind: '', folder: '' }) }))]];
			if (m.kinds.length > 1 || this.kind) out.push(['By format', m.kinds.map(([k, n]) => ({ name: Media.name(k) || 'Other', n, on: this.kind === k, run: () => this.go({ kind: this.kind === k ? '' : k }) }))]);
			if (m.folders.length > 1 || this.folder) out.push(['By Discogs folder', m.folders.map(([id, name, n]) => ({ name, n, on: this.folder === id, run: () => this.go({ folder: this.folder === id ? '' : id }) }))]);
			return out;
		}
		const g = RipCheck.read(), row = (id, name) => ({ name, n: g[id].length, on: this.check === id, run: () => this.go({ check: id }) });
		const out = [['What to look at', [row('all', 'All rip problems')]], ['', CHECK_MENU.map(id => row(id, CHECKS.find(c => c.id === id).name))]];
		if (g.hidden.length) out.push(['', [row('hidden', 'Hidden by you')]]);
		return out;
	}
	paintSide(gr) {
		const c = Theme.c, f = Theme.f, L = this.lib, s = L.sideR, rh = gu(3.75);
		gr.FillSolidRect(s.x, s.y, s.w, s.h, c.side);
		L.facetArea = s;
		const S = this.sections();
		L.fContentH = S.reduce((h, [t, rows]) => h + (t ? gu(3.5) : gu(1.5)) + rows.length * rh + gu(1.5), gu(1));
		L.fScroll = Math.max(0, Math.min(L.fScroll, L.fContentH - s.h));
		gr.PushClip(s.x, s.y, s.w, s.h);
		let y = s.y + gu(1) - L.fScroll, k = 0;
		for (const [title, rows] of S) {
			if (title) txt(gr, title, f.small, c.faint, s.x + gu(2), y, s.w - gu(4), gu(3));
			y += title ? gu(3.5) : gu(1.5);
			for (const r of rows) {
				const id = 'v:' + k++, R = { x: s.x + gu(1), y, w: s.w - gu(2), h: rh }, n = r.n.toLocaleString(), nw = textW(gr, n, f.small) + gu(1);
				if (y + rh > s.y && y < s.y + s.h) {
					if (r.on || L.isHot(id)) roundRect(gr, R.x, R.y + px(1), R.w, R.h - px(2), px(6), r.on ? c.accentSoft : c.hover);
					txt(gr, r.name, r.on ? f.bodyBold : f.body, r.on ? c.text : c.dim, R.x + gu(1), y, R.w - nw - gu(2), rh);
					txt(gr, n, f.small, c.faint, R.x + R.w - nw - gu(1), y, nw, rh, DT.right | DT_LINE);
					L.hit(id, L.clip(R, s), { run: r.run });
				}
				y += rh;
			}
			y += gu(1.5);
		}
		gr.PopClip();
		L.paintScrollbar(gr, 'facet', s, L.fScroll, L.fContentH);
	}
	// without room for the column its choices are a menu
	viewMenu(x, y) {
		const m = new SkinMenu(), runs = [];
		this.sections().forEach(([, rows], i) => { if (i) m.AppendMenuSeparator(); for (const r of rows) { runs.push(r.run); m.AppendMenuItem(r.on ? 0x8 : 0, runs.length, `${r.name}\t${r.n.toLocaleString()}`); } });
		m.Track(x, y, id => { if (id > 0) runs[id - 1](); });
	}

	// ------------------------------------------------------------ the line above the list
	paintSub(gr) {
		const c = Theme.c, f = Theme.f, L = this.lib, r = L.subR;
		let rx = r.x + r.w, title, note;
		const add = (id, label, run, tip) => { const w = textW(gr, label, f.small) + gu(3.5); if (rx - w < r.x + gu(20)) return; rx -= w; const x = rx; L.button(gr, id, label, x, r.y + gu(1.5), w, () => run(x, r.y + gu(5.5)), { tip }); rx -= gu(1); };
		if (this.rip) {
			const m = this.ripList(), v = RIP_VIEWS.find(x => x.id === this.view);
			title = v.name; note = v.note;
			if (m && m.list.length) {
				add('copy', this.copied ? 'Copied' : 'Copy as a list', () => this.copy(m.list), 'Artist, title, year, label, catalogue number and format of each one, to paste anywhere');
				if (this.view === 'none' || this.view === 'other') add('one', 'Pick one for me', () => this.pickOne(m.list), 'Chooses one of these for tonight');
				add('ripsort', 'Sort: ' + this.sort.name + '  \u25BE', (x, y) => this.sortMenu(x, y));
			}
			const p = m && this.pick && m.list.find(it => it.rid === this.pick);
			if (p) note = `Tonight: ${p.title}, ${p.artist}`;
			else if (m && (this.kind || this.folder || L.text)) note = `${m.list.length.toLocaleString()} of ${m.res[this.view].length.toLocaleString()}`;
		} else {
			title = this.check === 'all' ? 'All rip problems' : this.check === 'hidden' ? 'Hidden by you' : CHECKS.find(x => x.id === this.check).name;
			note = RipCheck.busy ? RipCheck.busy + '\u2026' : RipCheck.away.length ? `Files on ${RipCheck.away.join(', ')} were not looked for: the drive is not connected` : 'Worst first. Nothing is changed: this only points things out';
			if (!RipCheck.busy) add('again', 'Check again', () => RipCheck.run(), 'Reads the tags again and looks for every file and cover');
		}
		const tw = L.sideR ? rx - r.x - gu(1) : Math.min(rx - r.x - gu(1), textW(gr, title + '  \u25BE', f.bodyBold) + gu(1));
		txt(gr, title + (L.sideR ? '' : '  \u25BE'), f.bodyBold, !L.sideR && L.isHot('views') ? c.accent : c.text, r.x, r.y + gu(1), tw, gu(3));
		if (!L.sideR) L.hit('views', { x: r.x, y: r.y + gu(1), w: tw, h: gu(3) }, { run: () => this.viewMenu(r.x, r.y + gu(4)) });
		txt(gr, note, f.small, c.dim, r.x, r.y + gu(3.8), rx - r.x - gu(1), gu(2.5));
	}
	summary() {
		if (this.rip) { const m = ToRip.read(this.lib.albums); return m ? (m.none.length ? `${m.none.length.toLocaleString()} record${m.none.length === 1 ? '' : 's'} you own ${m.none.length === 1 ? 'isn\u2019t' : 'aren\u2019t'} in your library yet` : 'Every record you own is in your library') : 'Your Discogs collection against your library'; }
		const n = RipCheck.count(), d = new Date(RipCheck.at), today = new Date().toDateString() === d.toDateString();
		if (n === null) return RipCheck.busy ? 'Checking your library for the first time\u2026' : '';
		return `${n.toLocaleString()} rip${n === 1 ? ' needs' : 's need'} a look` + (RipCheck.at ? `  \u00B7  checked ${today ? 'today' : LIB_MONTHS[d.getMonth()] + ' ' + d.getDate()}, ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` : '');
	}
	sortMenu(x, y) { const m = new SkinMenu(); RIP_SORTS.forEach((s, i) => m.AppendMenuItem(s === this.sort ? 0x8 : 0, i + 1, s.name)); m.Track(x, y, id => { if (id > 0) { Settings.set('rip.sort', RIP_SORTS[id - 1].id); this.go({}); } }); }
	copy(list) {
		const lines = list.map(it => [[it.artist, it.title].filter(Boolean).join(' - ') + (it.year && it.year !== '0' ? ` (${it.year})` : ''), [it.label, it.catno].filter(Boolean).join(' '), it.fmt].filter(Boolean).join(', '));
		try { utils.SetClipboardText(lines.join('\r\n')); } catch (e) { log('copy failed:', e.message); return; }
		this.copied = true; this.app.repaintRect(this.lib.subR);
		window.SetTimeout(() => { this.copied = false; this.app.repaintRect(this.lib.subR); }, 1500);
	}
	pickOne(list) {
		const others = list.filter(it => it.rid !== this.pick), it = (others.length ? others : list)[Math.floor(Math.random() * (others.length || 1))];
		this.pick = it.rid;
		const L = this.lib, i = list.indexOf(it), g = L.geo;
		if (g) L.scroll = L.clampValue(Math.floor(i / g.cols) * g.rh - Math.max(0, (L.listR.h - g.rh) / 2));
		this.app.repaintRect(L.rect);
	}

	// ------------------------------------------------------------ Left to rip: covers
	paintRip(gr) {
		const c = Theme.c, f = Theme.f, L = this.lib, R = L.listR, m = this.ripList();
		if (!m || !m.list.length) { this.paintEmpty(gr, m); return; }
		const list = m.list, cs = L.coverSize, minGap = gu(2), cols = Math.max(1, Math.floor((R.w - gu(1) + minGap) / (cs + minGap)));
		const gapX = cols > 1 ? Math.min(gu(5), Math.floor((R.w - gu(1) - cols * cs) / (cols - 1))) : 0, rh = cs + gu(12.5), rows = Math.ceil(list.length / cols);
		L.geo = { cols, rh, top: R.y + gu(1) }; L.scrollArea = R; L.contentH = rows * rh + gu(2); L.clamp();
		this.seen = new Set();
		for (let row = Math.floor(L.scroll / rh); row <= Math.min(rows - 1, Math.floor((L.scroll + R.h) / rh)); row++) for (let col = 0; col < cols; col++) {
			const it = list[row * cols + col];
			if (!it) break;
			const x = R.x + col * (cs + gapX), y = L.geo.top + row * rh - L.scroll, id = 'r:' + it.rid + (it.a ? it.a.key : ''), on = this.pick === it.rid;
			if (on || L.isHot(id)) roundRect(gr, x - gu(1), y - gu(1), cs + gu(2), rh - gu(1), px(10), on ? c.accentSoft : c.hover);
			drawCover(gr, it.a ? L.cover(it.a, cs) : this.thumb(it, cs), x, y, cs);
			let ty = y + cs + gu(1);
			txt(gr, it.title, f.bodyBold, c.text, x, ty, cs, gu(2.6)); ty += gu(2.6);
			txt(gr, it.artist, f.small, c.dim, x, ty, cs, gu(2.3)); ty += gu(2.3);
			txt(gr, [it.year === '0' ? '' : it.year, it.catno].filter(Boolean).join(' \u00B7 '), f.small, c.faint, x, ty, cs, gu(2.3)); ty += gu(2.3);
			const say = it.now ? 'Ripping now' : it.again ? 'Rip again' : '', sw = say ? textW(gr, say, f.small) + gu(1.5) : 0;
			if (say) { roundRect(gr, x, ty, sw, gu(2.3), px(5), c.accent); txt(gr, say, f.small, c.onAccent, x, ty, sw, gu(2.3), DT.center | DT_LINE); }
			txt(gr, it.fmt + (it.copies > 1 ? `  \u00B7  ${it.copies} copies` : ''), f.small, mix(c.text, c.bg, 0.12), x + (sw ? sw + gu(0.75) : 0), ty, cs - (sw ? sw + gu(0.75) : 0), gu(2.3));
			L.hit(id, L.clip({ x, y, w: cs, h: rh - gu(2) }, R), { menu: (mx, my) => this.ripMenu(it, mx, my), run: () => this.ripMenu(it, this.app.mouseX, this.app.mouseY), open: () => Actions.openDiscogs('release', it.rid),
				tip: [it.title, it.artist, [it.year === '0' ? '' : it.year, it.label, it.catno].filter(Boolean).join(' \u00B7 '), it.e ? it.e.format : it.a.format, it.e && it.added ? 'In your collection since ' + DiscogsCollection.date(it.added) : '',
					it.other ? 'In your library: ' + [it.other.year, it.other.labels[0], it.other.catno].filter(Boolean).join(' \u00B7 ') : ''].filter(Boolean).join('\n') });
		}
		L.paintScrollbar(gr, 'list', R, L.scroll, L.contentH);
	}
	paintEmpty(gr, m) {
		const c = Theme.c, f = Theme.f, L = this.lib, R = L.listR;
		L.contentH = 0; L.scroll = 0;
		let say, btn = null;
		if (!L.albums.length) say = 'Reading your library\u2026';
		else if (!m && DiscogsCollection.syncing) say = 'Reading your collection from Discogs\u2026';
		else if (!m) { say = 'This compares the records in your Discogs collection with your library. Add your Discogs username first.'; btn = ['Open Settings', () => { this.app.show('settings'); const s = this.app.screens.settings; if (s) { s.sec = 'accounts'; this.app.repaint(); } }]; }
		else if (L.text || this.kind || this.folder) { say = 'Nothing matches.'; btn = ['Show all', () => { L.text = ''; this.go({ kind: '', folder: '' }); }]; }
		else say = { none: 'Every record you own is in your library.', other: 'No other pressings: what you own is what you ripped.', extra: 'Everything in your library with Discogs data is in your collection.', hidden: 'Nothing is hidden.' }[this.view];
		txt(gr, say, f.body, c.dim, R.x, R.y + gu(2), R.w, gu(3));
		if (btn) L.button(gr, 'empty', btn[0], R.x, R.y + gu(6), textW(gr, btn[0], f.small) + gu(3), btn[1]);
	}

	// Discogs' small picture of a record, fetched when it is on screen, two at a time
	thumb(it, size) {
		const k = it.rid + '|' + size; this.seen.add(k);
		const v = this.thumbs.get(k);
		if (v !== undefined) return v;
		if (!this.asked.has(k)) { this.asked.add(k); this.queue.push([k, it, size]); if (!this.busy) window.SetTimeout(() => this.pump(), 30); }
		return null;
	}
	pump() {
		while (this.busy < 2 && this.queue.length) {
			const [k, it, size] = this.queue.pop();
			if (!this.seen.has(k)) { this.asked.delete(k); continue; } // scrolled past
			this.busy++;
			DiscogsCollection.thumb(it.e).then(img => { this.thumbs.set(k, img ? makeThumb(img, size) : null); }, () => { this.thumbs.set(k, null); }).finally(() => { this.busy--; this.asked.delete(k); this.lib.coverArrived(); this.pump(); });
		}
	}

	ripMenu(it, x, y) {
		const m = new SkinMenu(), hidden = ToRip.has('hidden', it.rid), matched = this.lib.albums.length;
		m.AppendMenuItem(0, 1, 'Open on Discogs \u2197');
		if (it.other) m.AppendMenuItem(0, 2, 'Show the pressing I have');
		if (it.a) m.AppendMenuItem(0, 3, 'Play');
		if (it.e) m.AppendMenuItem(1, 90, 'In folder: ' + (DiscogsCollection.folderName(it.folder) || 'Uncategorized'));
		m.AppendMenuSeparator();
		if (it.e && !hidden) {
			m.AppendMenuItem(it.now ? 0x8 : 0, 4, 'Ripping now');
			if (it.again) m.AppendMenuItem(0, 7, 'Take off the list: my rip is fine');
			else if (matched) m.AppendMenuItem(0, 5, 'Match to a rip in my library\u2026');
		}
		if (!it.again) m.AppendMenuItem(0, 6, hidden ? 'Put it back on the list' : it.e ? 'Hide, I won\u2019t rip this' : 'Hide');
		m.Track(x, y, id => {
			if (id === 1) Actions.openDiscogs('release', it.rid);
			else if (id === 2) { const h = this.lib.handleOf(it.other); if (h) this.lib.showDetails(h); }
			else if (id === 3) this.lib.playList([it.a]);
			else if (id === 4) ToRip.mark('now', it.rid, !it.now);
			else if (id === 5) { this.lib.startMatch(it); return; }
			else if (id === 6) { ToRip.mark('hidden', it.rid, !hidden); if (!hidden) ToRip.mark('now', it.rid, false); }
			else if (id === 7) ToRip.mark('again', it.rid, false);
			this.app.repaintRect(this.lib.rect);
		});
	}

	// ------------------------------------------------------------ Rip check: rows
	items(r) {
		const h = RipCheck.handle(r) || this.lib.handleOf(r);
		if (r.rid || (r.artist && r.key.split('\u0002')[1])) return Actions.albumItems({ artist: r.artist, album: r.album, rid: r.rid }, h);
		const lib = fb.GetLibraryItems(), out = fb.CreateHandleList(); // no tags to ask for: by the same key
		fb.TitleFormat(LIB_KEY_TF).EvalWithMetadbs(lib).forEach((k, i) => { if (k === r.key) out.Add(lib[i]); });
		return out;
	}
	showTracks(r) {
		const items = this.items(r);
		if (!items || !items.Count) return;
		const pl = plman.FindOrCreatePlaylist('Rip check', true);
		plman.ClearPlaylist(pl); plman.InsertPlaylistItems(pl, 0, items); plman.ActivePlaylist = pl;
		this.app.show('playlist');
	}
	showFolder(r) {
		const h = RipCheck.handle(r) || this.lib.handleOf(r), path = h ? h.Path.split('|')[0] : '';
		if (utils.IsFile(path)) { utils.Run('explorer.exe', `/select,"${path}"`); return; }
		let dir = path; // gone: the nearest folder that is still there
		while (dir.includes('\\')) { dir = dir.slice(0, dir.lastIndexOf('\\')); if (utils.IsDirectory(dir + '\\')) { utils.Run('explorer.exe', `"${dir}\\"`); return; } }
	}
	act(r, kind) {
		if (kind === 'dupe') return [r.dupe[0].copies.length > 2 ? 'Show them all' : 'Show both', () => Dupes.show({ rid: r.rid, copies: r.dupe.flatMap(d => d.copies) }), 'Puts the copies one after the other in a playlist called Rip check'];
		if (kind === 'miss' || kind === 'mixed') return ['Show tracks', () => this.showTracks(r), 'Puts the album in a playlist called Rip check'];
		if (kind === 'lossy' && r.rid && DiscogsCollection.owned(r.rid)) {
			const on = ToRip.has('again', r.rid);
			return [on ? 'On Left to rip' : 'Add to Left to rip', () => { ToRip.mark('again', r.rid, !on); this.app.repaintRect(this.lib.rect); }, on ? 'Click to take it off again' : 'You own it: put it on the list to be ripped again'];
		}
		if (kind === 'bare' && r.rid && Discogger.installed()) return ['Get cover', () => Discogger.tag(this.items(r)), 'Opens foo_discogger for this release, which can save its cover'];
		if (kind === 'nodata' && Discogger.installed()) return ['Tag with Discogs', () => Discogger.tag(this.items(r)), 'Opens foo_discogger to find the release'];
		return ['Show in folder', () => this.showFolder(r), 'Opens the folder in Explorer'];
	}
	paintCheck(gr) {
		const c = Theme.c, f = Theme.f, L = this.lib, R = L.listR, list = this.checkList(), rh = gu(9.5), cs = gu(7);
		if (!list.length) {
			L.contentH = 0; L.scroll = 0;
			txt(gr, L.text ? 'Nothing matches.' : !RipCheck.list ? 'Checking your library\u2026' : this.check === 'hidden' ? 'Nothing is hidden.' : 'Nothing to look at here.', f.body, c.dim, R.x, R.y + gu(2), R.w, gu(3));
			return;
		}
		L.geo = { cols: 1, rh, top: R.y }; L.scrollArea = R; L.contentH = list.length * rh + gu(2); L.clamp();
		const w = R.w - gu(2), chips = w > gu(110), tx = R.x + cs + gu(2.25), tw = Math.round(w * (chips ? 0.27 : 0.4)) - cs, cx = tx + tw + gu(2), cw = chips ? gu(17) : 0, dx = cx + (chips ? cw + gu(2) : 0);
		const warn = rgb(226, 116, 78), onScreen = [];
		for (let i = Math.max(0, Math.floor(L.scroll / rh)); i <= Math.min(list.length - 1, Math.floor((L.scroll + R.h) / rh)); i++) {
			const o = list[i], r = o.r, y = R.y + i * rh - L.scroll, id = 'k:' + r.key, hiddenView = this.check === 'hidden';
			const kinds = hiddenView ? o.off : o.show, kind = kinds.includes(this.check) ? this.check : kinds[0], [a, b] = RipCheck.words(r, kind);
			if (r.rid && (kind === 'miss' || kind === 'bare')) onScreen.push(r.rid);
			if (L.isHot(id)) roundRect(gr, R.x - gu(1), y + px(2), w + gu(2), rh - px(4), px(8), c.hover);
			drawCover(gr, L.cover({ key: r.key }, cs), R.x, y + Math.round((rh - cs) / 2), cs);
			const y1 = y + gu(2), y2 = y1 + gu(2.6);
			txt(gr, r.album || 'Untitled', f.bodyBold, c.text, tx, y1, tw, gu(2.6));
			txt(gr, [Names.strip(r.artist), r.year, r.catno].filter(Boolean).join(' \u00B7 ') || 'No artist', f.small, c.dim, tx, y2, tw, gu(2.4));
			const [label, run, tip] = hiddenView ? ['Show again', () => RipCheck.hide(r, o.off, false), ''] : this.act(r, kind), bw = textW(gr, label, f.small) + gu(3), bx = R.x + w - bw;
			if (chips) {
				const show = [kind, ...kinds.filter(k => k !== kind)].slice(0, 2), ch = gu(2.75);
				show.forEach((k, j) => {
					const d = CHECKS.find(x => x.id === k), s = d.name + (j === 1 && kinds.length > 2 ? ` +${kinds.length - 2}` : ''), pw = Math.min(cw, textW(gr, s, f.small) + gu(2)), py = y + Math.round(rh / 2 + (show.length === 1 ? -ch / 2 : j ? px(2) : -ch - px(2)));
					roundRect(gr, cx, py, pw, ch, px(5), d.bad ? mix(c.bg, warn, 0.28) : c.accentSoft);
					txt(gr, s, f.small, d.bad ? mix(warn, c.text, c.dark ? 0.55 : 0.35) : c.text, cx, py, pw, ch, DT.center | DT_LINE);
				});
			}
			const dw = bx - dx - gu(2);
			txt(gr, a, f.body, c.text, dx, b ? y1 : y + Math.round((rh - gu(2.6)) / 2), dw, gu(2.6));
			if (b) txt(gr, b, f.small, c.dim, dx, y2, dw, gu(2.4));
			gr.FillSolidRect(R.x, y + rh - 1, w, 1, c.line);
			L.hit(id, L.clip({ x: R.x, y, w, h: rh }, R), { menu: (mx, my) => this.checkMenu(o, mx, my), open: () => { const h = RipCheck.handle(r) || L.handleOf(r); if (h) L.showDetails(h); }, tip: kinds.length > 1 || textW(gr, b, f.small) > dw ? kinds.map(k => CHECKS.find(x => x.id === k).name + ': ' + RipCheck.words(r, k).filter(Boolean).join('. ')).join('\n') : '' });
			L.button(gr, 'b:' + r.key, label, bx, y + Math.round((rh - gu(4)) / 2), bw, run, { tip });
			const last = L.hits[L.hits.length - 1]; last.r = L.clip(last.r, R);
		}
		L.paintScrollbar(gr, 'list', R, L.scroll, L.contentH);
		DiscogsTracks.want(onScreen);
	}
	checkMenu(o, x, y) {
		const r = o.r, m = new SkinMenu(), h = RipCheck.handle(r) || this.lib.handleOf(r), kinds = [...o.show, ...o.off];
		m.AppendMenuItem(0, 1, 'Play'); m.AppendMenuItem(0, 2, 'Show tracks'); m.AppendMenuItem(h ? 0 : 1, 3, 'Show in Details'); m.AppendMenuItem(h ? 0 : 1, 4, 'Show in folder');
		const copies = r.dupe ? r.dupe.flatMap(d => d.copies) : [];
		copies.forEach((q, i) => m.AppendMenuItem(0, 100 + i, 'Open: ' + Dupes.short(q.home, copies)));
		m.AppendMenuSeparator();
		if (r.rid) m.AppendMenuItem(0, 5, 'Release on Discogs \u2197');
		if (Discogger.installed()) m.AppendMenuItem(0, 6, r.rid ? 'Tag with Discogs\u2026' : 'Find on Discogs and tag\u2026');
		if (r.rid && DiscogsCollection.owned(r.rid)) m.AppendMenuItem(ToRip.has('again', r.rid) ? 0x8 : 0, 7, 'On Left to rip');
		m.AppendMenuSeparator();
		kinds.forEach((k, i) => m.AppendMenuItem(0, 20 + i, (o.off.includes(k) ? 'Show again: ' : 'This is fine, hide it: ') + CHECKS.find(c => c.id === k).name.toLowerCase()));
		appendNativeCommands(m, () => this.items(r));
		m.Track(x, y, id => {
			if (id === 1) Actions.playItems(this.items(r));
			else if (id === 2) this.showTracks(r);
			else if (id === 3) this.lib.showDetails(h);
			else if (id === 4) this.showFolder(r);
			else if (id === 5) Actions.openDiscogs('release', r.rid);
			else if (id === 6) Discogger.tag(this.items(r));
			else if (id === 7) { ToRip.mark('again', r.rid, !ToRip.has('again', r.rid)); this.app.repaintRect(this.lib.rect); }
			else if (id >= 100) Dupes.open(copies[id - 100]);
			else if (id >= 20) { const k = kinds[id - 20]; RipCheck.hide(r, [k], !o.off.includes(k)); }
		});
	}
}

'use strict';
// Library screen: browse every release in the library.
//
//  - Left: a browse column (album artist, label, genre, style, decade, year,
//    format, country) with counts. Click to pick, Ctrl+click to pick several.
//  - Right: covers or a dense list, filtered by the browse column and by the
//    filter box, sorted by release date, label and catalogue number, plays…
//
// The album index is built in a background Worker in one batch and kept in
// the skin database, so the screen shows at once on the next start. Covers
// come from memory, then the disk thumbnail cache, then the music files.

inc('workers/library-index.js');
if (typeof ToRip === 'undefined') inc('core/torip.js');
inc('core/ripcheck.js');
inc('screens/libviews.js');

const LIB_FACETS = [
	{ id: 'artist',  name: 'Album artist', all: 'All artists', values: a => [a.artist || 'Unknown artist'] },
	{ id: 'label',   name: 'Label',        all: 'All labels', values: a => (a.labels.length ? a.labels : ['No label']) },
	{ id: 'genre',   name: 'Genre',        all: 'All genres', values: a => (a.genres.length ? a.genres : ['No genre']) },
	{ id: 'style',   name: 'Style',        all: 'All styles', values: a => (a.styles.length ? a.styles : ['No style']) },
	{ id: 'decade',  name: 'Decade',       all: 'All decades', values: a => [/^\d{4}$/.test(a.year) ? a.year.slice(0, 3) + '0s' : 'No year'] },
	{ id: 'year',    name: 'Year',         all: 'All years', values: a => [/^\d{4}$/.test(a.year) ? a.year : 'No year'] },
	{ id: 'format',  name: 'Format',       all: 'All formats', values: a => [!a.rid ? 'No Discogs data' : a.kind || 'No format'] }, // as Home's Discogs shelf counts them
	{ id: 'country', name: 'Country',      all: 'All countries', values: a => [a.country || 'Unknown country'] },
];

let libCollator = null;
try { libCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }); } catch (e) { /* fall back */ }
const libCmp = (a, b) => (libCollator ? libCollator.compare(a, b) : a < b ? -1 : a > b ? 1 : 0);
const libArtistKey = s => s.replace(/^the\s+/i, '');
const byRelease = (a, b) => libCmp(a.sort || '9999', b.sort || '9999') || libCmp(a.sortArtist, b.sortArtist) || libCmp(a.album, b.album);

const LIB_SORTS = [
	{ id: 'released',     name: 'Release date, oldest first', cmp: byRelease },
	{ id: 'releasedDesc', name: 'Release date, newest first', cmp: (a, b) => byRelease(b, a) },
	{ id: 'added',        name: 'Recently added',             cmp: (a, b) => libCmp(b.added || '', a.added || '') || byRelease(a, b) },
	{ id: 'artist',       name: 'Album artist',               cmp: (a, b) => libCmp(a.sortArtist, b.sortArtist) || byRelease(a, b) },
	{ id: 'album',        name: 'Title',                      cmp: (a, b) => libCmp(a.album, b.album) || byRelease(a, b) },
	{ id: 'label',        name: 'Label and catalogue number', cmp: (a, b) => libCmp(a.labels[0] || '~', b.labels[0] || '~') || libCmp(a.catno || '~', b.catno || '~') || byRelease(a, b) },
	{ id: 'plays',        name: 'Most played',                cmp: (a, b) => b.plays - a.plays || byRelease(a, b) },
	{ id: 'rating',       name: 'Discogs rating',             cmp: (a, b) => b.rating - a.rating || byRelease(a, b) },
];

// list view columns; fixed widths in grid units, or a share of what is left
// (shared columns stop growing at max; the Style column takes what is left)
const LIB_COLS = [
	{ id: 'title',   name: 'Album',    share: 2,   min: 22, max: 40, sort: 'album' },
	{ id: 'year',    name: 'Released', w: 12,      sort: 'released' },
	{ id: 'label',   name: 'Label',    share: 1.2, min: 14, max: 26, sort: 'label' },
	{ id: 'catno',   name: 'Cat. no.', w: 13,      sort: 'label' },
	{ id: 'format',  name: 'Format',   share: 1.2, min: 14, max: 30 },
	{ id: 'country', name: 'Country',  w: 11 },
	{ id: 'styles',  name: 'Genre and style', share: 1.5, min: 16 },
	{ id: 'tracks',  name: 'Tracks',   w: 7 },
	{ id: 'plays',   name: 'Plays',    w: 12,      sort: 'plays' },
];
const LIB_DROP = ['styles', 'country', 'format', 'tracks', 'catno', 'plays', 'label', 'year']; // dropped first when narrow
const LIB_COVER = [9, 11, 13, 15, 17.5, 20, 23, 26, 30]; // zoom steps: cover sizes in grid units
const LIB_COMPACT = 13; // at this size and below the third line under a cover is left out, so more rows fit
const LIB_KEY_TF = '[%album artist%]$char(2)[%album%]$char(2)[%discogs_release_id%]';
const LIB_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function libDuration(sec) {
	const h = Math.floor(sec / 3600), m = Math.round(sec / 60) % 60;
	return h ? `${h} h ${m} min` : `${Math.max(1, m)} min`;
}

function libReleased(a) {
	const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(a.sort || '');
	if (!m) return a.year || '';
	const mon = LIB_MONTHS[parseInt(m[2], 10) - 1];
	if (!mon) return m[1];
	return (m[3] && m[3] !== '00' ? parseInt(m[3], 10) + ' ' : '') + mon + ' ' + m[1];
}

class LibraryScreen {
	constructor(app) {
		this.app = app; this.rect = null;
		this.albums = []; this.shown = []; this.facetRows = []; this.textCount = 0; this.handles = null; this.idx = new Map();
		this.loading = false; this.stale = true; this.tracks = 0;
		this.text = ''; this.typing = false; this.skipChar = false;
		this.mode = 'releases'; this.matching = null; this.views = new LibViews(this); // releases, rip (Left to rip), check (Rip check)
		this.picked = new Set(); this.sel = ''; this.anchor = -1;
		this.scroll = 0; this.fScroll = 0; this.contentH = 0; this.fContentH = 0;
		this.hits = []; this.hot = ''; this.drag = null; this.geo = null;
		this.covers = new ImageCache(48); this.pending = new Set(); this.noHandle = new Set(); this.visible = new Set();
		Covers.listeners.add(keys => { for (const k of keys) for (const c of [...this.covers.map.keys()]) if (c.startsWith(k + '|')) this.covers.drop(c); this.app.repaintRect(this.listR); });
		this.refreshSoon = debounce(() => this.refresh(), 2500);

		const cached = Db.getCache('library');
		if (cached && cached.albums) { this.setAlbums(cached.albums, null); this.tracks = cached.tracks || 0; }
		this.waitTimer = window.SetInterval(() => {
			if (fb.IsLibraryInitialised && fb.IsLibraryInitialised()) { window.ClearInterval(this.waitTimer); this.waitTimer = 0; if (!this.handles && !this.loading) this.refresh(); }
		}, 100);
	}

	get facet() { return LIB_FACETS.find(f => f.id === Settings.get('library.browse')) || LIB_FACETS[0]; }
	get sortDef() { return LIB_SORTS.find(s => s.id === Settings.get('library.sort')) || LIB_SORTS[0]; }
	get grid() { return Settings.get('library.view') !== 'list'; }
	// zoom step 0 .. 8; before there were three sizes (library.coverSize 0, 1, 2)
	get zoom() {
		const z = Settings.get('library.zoom');
		return z === null || z === undefined ? [3, 5, 7][Math.max(0, Math.min(2, Settings.get('library.coverSize')))] : Math.max(0, Math.min(LIB_COVER.length - 1, z));
	}
	setZoom(z) {
		z = Math.max(0, Math.min(LIB_COVER.length - 1, z));
		if (z === this.zoom) return;
		Settings.set('library.zoom', z);
		this.app.repaintRect(this.rect);
	}
	get coverSize() { return gu(LIB_COVER[this.zoom]); }

	layout(x, y, w, h) {
		this.rect = { x, y, w, h };
		this.headR = { x, y, w, h: gu(9) };
		const sideW = w > px(720) ? Math.max(gu(26), Math.min(gu(36), Math.floor(w * 0.22))) : 0;
		this.sideR = sideW ? { x, y: y + gu(9), w: sideW, h: h - gu(9) } : null;
		const bx = x + sideW + (sideW ? gu(3) : gu(4));
		this.subR = { x: bx, y: y + gu(9), w: x + w - bx - gu(3), h: gu(7) };
		this.listR = { x: bx, y: y + gu(16), w: x + w - bx - gu(2), h: h - gu(16) };
		this.clamp();
	}

	// play counts changed while away: read again on opening, at most every ten minutes
	onShow() { this.views.opened(); if ((this.stale || (this.playsStale && Date.now() - (this.lastRead || 0) > 600000)) && !this.loading && this.handles) this.refresh(); }

	// ------------------------------------------------------------ data
	refresh() {
		if (this.loading) { this.stale = true; return; }
		if (!fb.IsLibraryInitialised || !fb.IsLibraryInitialised()) { this.stale = true; return; }
		this.loading = true; this.stale = false;
		const params = { year: TAG.YEAR, dateSort: TAG.DATE_SORT, playCount: Settings.get('stats.playCount') };
		params.fmt = this.fmt = libraryIndexFormat(params);
		const done = res => {
			this.loading = false; this.playsStale = false; this.lastRead = Date.now();
			this.tracks = res.tracks;
			Db.setCache('library', { albums: res.albums, tracks: res.tracks });
			this.setAlbums(res.albums, res.handles);
			log(`Library: ${res.albums.length} albums from ${res.tracks} tracks in ${res.timing.totalMs} ms (one batch ${res.timing.evalMs} ms)`);
			if (this.mode === 'check') this.views.opened();
			this.app.repaintRect(this.rect);
			if (this.stale) this.refreshSoon();
		};
		const fail = e => {
			log('Library worker failed, using panel thread:', e && e.message);
			try { done(libraryIndexJob(params)); } catch (e2) { this.loading = false; log('Library failed:', e2.message); }
		};
		try {
			if (typeof Worker !== 'undefined' && Worker.RunAsync) Worker.RunAsync(libraryIndexJob, params).then(done, fail);
			else fail(new Error('no Worker'));
		} catch (e) { fail(e); }
	}

	setAlbums(list, handles) {
		for (const a of list) {
			// names without Discogs' (2): the same label or artist merges, different
			// ones that share a name stay apart with a hint (core/names.js)
			const ls = [...new Set(a.labels.flatMap(splitLabels))], lids = Names.ids(a.labelId);
			a.rawLabels = ls;
			a.labels = [...new Set(ls.map((l, i) => Names.show('label', l, ls.length === lids.length ? lids[i] : ls.length === 1 ? lids[0] : '')))];
			a.rawArtist = a.artist;
			a.artist = Names.show('artist', a.artist, Names.ids(a.artistId)[0] || '');
			a.sortArtist = libArtistKey(a.artist || '');
			a.q = [a.rawArtist, a.rawLabels.join(' '), a.artist, a.album, a.labels.join(' '), a.catno, a.year, a.genres.join(' '), a.styles.join(' '), a.country, a.format].join(' ').toLowerCase();
		}
		this.albums = list;
		this.handles = handles;
		if (handles) this.noHandle.clear();
		this.idx = new Map(list.map((a, i) => [a.key, i]));
		this.recompute();
		if (this.wantLabel && list.length) this.browseLabel(this.wantLabel);
	}

	// text filter -> browse column values -> picked values -> sort
	recompute() {
		const words = this.text.toLowerCase().split(/\s+/).filter(Boolean);
		const textHit = words.length ? this.albums.filter(a => words.every(w => a.q.includes(w))) : this.albums;
		const fc = this.facet, counts = new Map();
		for (const a of textHit) for (const v of fc.values(a)) counts.set(v, (counts.get(v) || 0) + 1);
		const byCount = Settings.get('library.facetOrder') === 'count';
		const rows = [...counts].map(([value, count]) => ({ value, count }));
		const special = v => /^(No |Unknown )/.test(v) ? 1 : 0;
		rows.sort((a, b) => special(a.value) - special(b.value) || (byCount ? b.count - a.count : 0) ||
			(fc.id === 'artist' ? libCmp(libArtistKey(a.value), libArtistKey(b.value)) : libCmp(a.value, b.value)));
		this.facetRows = rows;
		for (const v of this.picked) if (!counts.has(v)) rows.push({ value: v, count: 0 }); // keep what was picked visible
		const shown = this.picked.size ? textHit.filter(a => fc.values(a).some(v => this.picked.has(v))) : textHit.slice();
		shown.sort(this.sortDef.cmp);
		this.shown = shown;
		this.textCount = textHit.length;
		this.clamp();
	}

	setMode(mode) {
		if (mode === this.mode) return;
		this.mode = mode; this.matching = null; this.text = ''; this.typing = false; this.scroll = 0; this.fScroll = 0; this.geo = null; this.facetArea = null;
		this.recompute(); this.views.opened();
		this.app.repaintRect(this.rect);
	}
	// "Match to a rip in my library": the releases, for one click on the right one
	startMatch(it) {
		this.setMode('releases');
		this.matching = it; this.picked.clear();
		const has = s => s && this.albums.some(a => a.q.includes(s.toLowerCase()));
		this.text = has(it.artist) ? it.artist : has(it.title) ? it.title : '';
		this.changed();
	}
	endMatch(a) {
		const it = this.matching;
		if (a) { ToRip.match(it.rid, a.key); ToRip.mark('now', it.rid, false); }
		this.setMode('rip');
	}

	changed(resetScroll = true) { if (resetScroll) this.scroll = 0; this.recompute(); this.app.repaintRect(this.rect); }

	handleOf(a) { const i = this.idx.get(a.key); return this.handles && i !== undefined && i < this.handles.Count ? this.handles[i] : null; }

	// all library tracks of several albums, album by album in the shown order
	itemsFor(list) {
		if (!list.length) return null;
		if (list.length === 1) return Actions.albumItems(list[0], this.handleOf(list[0]));
		const t0 = Date.now(), order = new Map(list.map((a, i) => [a.key, i]));
		const lib = fb.GetLibraryItems(), keys = fb.TitleFormat(LIB_KEY_TF).EvalWithMetadbs(lib);
		const keep = fb.CreateHandleList(), albumOf = [];
		keys.forEach((k, i) => { const o = order.get(k); if (o !== undefined) { keep.Add(lib[i]); albumOf.push(o); } });
		const pos = fb.TitleFormat('$num($if2(%discnumber%,1),2) ' + TAG.POS_SORT).EvalWithMetadbs(keep);
		const idx = albumOf.map((o, i) => i).sort((x, y) => albumOf[x] - albumOf[y] || (pos[x] < pos[y] ? -1 : pos[x] > pos[y] ? 1 : x - y));
		const out = fb.CreateHandleList();
		for (const i of idx) out.Add(keep[i]);
		log(`Library: ${out.Count} tracks of ${list.length} albums gathered in ${Date.now() - t0} ms`);
		return out;
	}
	playList(list) { const items = this.itemsFor(list); if (items) Actions.playItems(items); }
	addList(list) {
		const items = this.itemsFor(list);
		if (items && items.Count && plman.ActivePlaylist >= 0) plman.InsertPlaylistItems(plman.ActivePlaylist, plman.PlaylistItemCount(plman.ActivePlaylist), items);
	}

	// ------------------------------------------------------------ covers
	cover(a, size) {
		const k = a.key + '|' + size;
		this.visible.add(k);
		const v = this.covers.get(k);
		if (v !== undefined) return v;
		if (this.pending.has(k)) return null;
		const h = this.handleOf(a);
		if (!h && this.noHandle.has(k)) return null; // not on disk; waits for the library to load
		this.pending.add(k);
		// read and shrunk in the background (ui/draw.js, Covers): scrolling never waits for a cover
		Covers.get('lib|' + k, a.key, size, h, (img, src) => {
			this.pending.delete(k);
			if (src === 'dropped') return;
			if (img || h) this.covers.set(k, img); else this.noHandle.add(k);
			if (img) this.coverArrived();
		});
		return null;
	}
	// covers arrive one by one: repaint for them at most every 60 ms
	coverArrived() {
		if (this.coverTimer) return;
		this.coverTimer = window.SetTimeout(() => { this.coverTimer = 0; this.app.repaintRect(this.listR); }, 60);
	}

	// ------------------------------------------------------------ paint
	hit(id, r, o) { this.hits.push(Object.assign({ id, r }, o)); }
	clip(r, area) {
		const y0 = Math.max(r.y, area.y), y1 = Math.min(r.y + r.h, area.y + area.h);
		return { x: r.x, y: y0, w: r.w, h: Math.max(0, y1 - y0) };
	}
	isHot(id) { return this.hot === id; }

	button(gr, id, label, x, y, w, run, o = {}) {
		const c = Theme.c, h = gu(4);
		roundRect(gr, x, y, w, h, px(8), o.on ? c.accentSoft : this.isHot(id) ? c.hover : c.raised);
		if (o.icon) {
			txt(gr, o.icon, Theme.f.icon, o.on ? c.accent : c.text, x + (label ? gu(1.5) : 0), y, label ? gu(2.5) : w, h, (label ? 0 : DT.center) | DT_LINE);
			if (label) txt(gr, label, Theme.f.small, c.text, x + gu(4.5), y, w - gu(5.5), h);
		} else txt(gr, label, Theme.f.small, c.text, x + gu(1.5), y, w - gu(3), h, (o.center ? DT.center : 0) | DT_LINE);
		this.hit(id, { x, y, w, h }, { run, tip: o.tip || '' });
	}

	paint(gr) {
		const c = Theme.c, f = Theme.f, r = this.rect;
		this.hits = []; this.visible = new Set();
		gr.SetTextRenderingHint(5);
		this.paintHeader(gr);
		if (this.mode !== 'releases') {
			const rip = this.mode === 'rip';
			if (this.sideR) this.views.paintSide(gr);
			this.views.paintSub(gr);
			gr.PushClip(this.listR.x - gu(1), this.listR.y, this.listR.w + gu(2), this.listR.h);
			if (rip) this.views.paintRip(gr); else this.views.paintCheck(gr);
			gr.PopClip();
			if (this.pending.size) Covers.keep('lib|', [...this.visible].map(k => 'lib|' + k));
			return;
		}
		if (this.sideR) this.paintFacets(gr);
		this.paintSub(gr);
		gr.PushClip(this.listR.x - gu(1), this.listR.y, this.listR.w + gu(2), this.listR.h);
		if (!this.albums.length) {
			const msg = this.loading || !this.handles ? 'Reading your library…' : 'Your library is empty. Add a music folder in Preferences › Media Library.';
			txt(gr, msg, f.body, c.dim, this.listR.x, this.listR.y + gu(2), this.listR.w, gu(3));
			this.contentH = 0;
		} else if (!this.shown.length) {
			txt(gr, 'Nothing matches. Press Esc to clear the filter.', f.body, c.dim, this.listR.x, this.listR.y + gu(2), this.listR.w, gu(3));
			this.contentH = 0;
		} else if (this.grid) this.paintGrid(gr); else this.paintList(gr);
		gr.PopClip();
		if (this.shown.length) this.paintScrollbar(gr, 'list', this.scrollArea || this.listR, this.scroll, this.contentH);
		if (this.pending.size) Covers.keep('lib|', [...this.visible].map(k => 'lib|' + k)); // scrolled past: stop fetching those
	}

	paintHeader(gr) {
		const c = Theme.c, f = Theme.f, r = this.headR, y = r.y + gu(3);
		const x = r.x + gu(4);
		txt(gr, 'Library', f.title, c.text, x, r.y + gu(2), gu(14), gu(4));
		const withD = this.albums.filter(a => a.rid).length;
		const facts = this.mode !== 'releases' ? [this.views.summary()] : !this.albums.length ? [] : [`${this.albums.length.toLocaleString()} releases`, `${(this.tracks || this.albums.reduce((s, a) => s + a.tracks, 0)).toLocaleString()} tracks`, `${withD.toLocaleString()} with Discogs data`, ...(this.loading ? ['updating…'] : [])];

		// right side: filter box, sort, view
		let rx = r.x + r.w - gu(3);
		const vw = gu(4), releases = this.mode === 'releases', full = r.w > gu(150);
		// the three lists; their numbers, and then the zoom buttons, go first when there is little room
		const num = { releases: '', rip: ToRip.count(), check: RipCheck.count() }, tabs = LIB_TABS.map(([id, name]) => [id, name, full && num[id] ? num[id].toLocaleString() : '']);
		const tws = tabs.map(([, name, n]) => textW(gr, name, f.small) + (n ? textW(gr, n, f.small) + gu(1) : 0) + gu(3)), tabW = tws.reduce((a, b) => a + b, px(4));
		let tx = x + Math.max(gu(12), textW(gr, 'Library', f.title) + gu(2.5));
		const ty = r.y + gu(2.1), th = gu(3.6); // beside the title; the line under it has the whole width to itself
		roundRect(gr, tx, ty, tabW, th, px(9), c.raised);
		tx += px(2);
		tabs.forEach(([id, name, n], i) => {
			const b = { x: tx, y: ty + px(2), w: tws[i], h: th - px(4) }, on = this.mode === id;
			if (on || this.isHot('tab-' + id)) roundRect(gr, b.x, b.y, b.w, b.h, px(7), on ? c.accent : c.hover);
			const nw = textW(gr, name, f.small);
			txt(gr, name, f.small, on ? c.onAccent : c.text, b.x + gu(1.5), b.y, nw + px(2), b.h);
			if (n) txt(gr, n, f.small, on ? c.onAccent : c.dim, b.x + gu(2.5) + nw, b.y, b.w - nw - gu(3), b.h);
			this.hit('tab-' + id, b, { run: () => this.setMode(id) });
			tx += tws[i];
		});
		const room = rx - tx;
		if (releases) {
		rx -= vw; this.button(gr, 'view-list', '', rx, y, vw, () => { Settings.set('library.view', 'list'); this.changed(false); }, { icon: '\uE8FD', on: !this.grid, tip: 'List' });
		rx -= vw + gu(0.5); this.button(gr, 'view-grid', '', rx, y, vw, () => { Settings.set('library.view', 'grid'); this.changed(false); }, { icon: '\uE80A', on: this.grid, tip: 'Covers' });
		}
		if ((releases ? this.grid : this.mode === 'rip') && room > gu(62)) { // zoom: bigger or smaller covers, so more or fewer albums fit in a row
			const z = this.zoom, last = LIB_COVER.length - 1;
			rx -= vw + gu(1.5); this.button(gr, 'zoom-in', '', rx, y, vw, () => this.setZoom(z + 1), { icon: '\uE710', on: false, tip: z < last ? 'Bigger covers  (Ctrl + plus, or Ctrl + wheel)' : 'Largest covers' });
			rx -= vw + gu(0.5); this.button(gr, 'zoom-out', '', rx, y, vw, () => this.setZoom(z - 1), { icon: '\uE738', on: false, tip: z > 0 ? 'Smaller covers, more in a row  (Ctrl + minus, or Ctrl + wheel)' : 'Smallest covers' });
		}
		const sw = !releases || room < gu(36) ? 0 : Math.min(gu(30), room - gu(28), textW(gr, 'Sort: ' + this.sortDef.name, f.small) + gu(6));
		if (sw) { rx -= sw + gu(1); const sx = rx; this.button(gr, 'sort', 'Sort: ' + this.sortDef.name + '  \u25BE', rx, y, sw, () => this.sortMenu(sx, y + gu(4)), { tip: 'How releases are ordered' }); }
		const fw = Math.max(gu(10), Math.min(gu(36), rx - gu(3) - tx));
		rx -= fw + gu(1);
		const fr = { x: rx, y, w: fw, h: gu(4) };
		// the line under the title, up to the filter box: what does not fit is left out, last one first
		while (facts.length > 1 && x + textW(gr, facts.join('  ·  '), f.small) > fr.x - gu(2)) facts.pop();
		txt(gr, facts.join('  ·  '), f.small, c.dim, x, r.y + gu(6), fr.x - gu(2) - x, gu(2.5));
		roundRect(gr, fr.x, fr.y, fr.w, fr.h, px(8), this.typing ? c.hover : this.isHot('filter') ? c.hover : c.raised);
		txt(gr, ICON.search, f.icon, c.dim, fr.x + gu(1), fr.y, gu(2.5), fr.h);
		const show = this.text || (this.typing ? '' : 'Filter releases   F');
		txt(gr, show + (this.typing ? '\u2502' : ''), f.small, this.text ? c.text : c.faint, fr.x + gu(4), fr.y, fr.w - gu(8), fr.h);
		this.hit('filter', fr, { run: () => { this.typing = true; this.app.repaintRect(this.headR); }, tip: 'Artist, title, label, catalogue number, year, genre, style, country, format' });
		if (this.text) {
			const cx = { x: fr.x + fr.w - gu(4), y: fr.y, w: gu(4), h: fr.h };
			txt(gr, '\uE711', f.small, this.isHot('clear') ? c.text : c.dim, cx.x, cx.y, cx.w, cx.h, DT.center | DT_LINE);
			this.hit('clear', cx, { run: () => { this.text = ''; this.typing = false; this.changed(); }, tip: 'Clear the filter (Esc)' });
		}
	}

	paintFacets(gr) {
		const c = Theme.c, f = Theme.f, s = this.sideR, fc = this.facet;
		gr.FillSolidRect(s.x, s.y, s.w, s.h, c.side);
		const bx = s.x + gu(2), bw = s.w - gu(4);
		this.button(gr, 'browse', 'Browse by ' + fc.name.toLowerCase() + '  \u25BE', bx, s.y + gu(1), bw, () => this.browseMenu(bx, s.y + gu(5)), { tip: 'Choose what the column lists' });
		const top = s.y + gu(6), rh = gu(3.5), area = { x: s.x, y: top, w: s.w, h: s.h - gu(6) };
		const rows = [{ value: '', count: this.textCount, all: true }].concat(this.facetRows);
		this.fContentH = rows.length * rh + gu(1);
		this.fScroll = Math.max(0, Math.min(this.fScroll, this.fContentH - area.h));
		this.facetArea = area;
		gr.PushClip(area.x, area.y, area.w, area.h);
		const first = Math.max(0, Math.floor(this.fScroll / rh));
		for (let i = first; i < rows.length; i++) {
			const y = top + i * rh - this.fScroll;
			if (y > area.y + area.h) break;
			const row = rows[i], id = 'f:' + i, on = row.all ? !this.picked.size : this.picked.has(row.value);
			const rr = { x: s.x + gu(1), y, w: s.w - gu(2), h: rh };
			if (on || this.isHot(id)) roundRect(gr, rr.x, rr.y + px(1), rr.w, rr.h - px(2), px(6), on ? c.accentSoft : c.hover);
			const label = row.all ? fc.all : row.value, n = row.count.toLocaleString();
			const cw = textW(gr, n, f.small) + gu(1), T = on || this.isHot(id) ? txt : (g, ...r) => txtOn(g, c.side, ...r);
			T(gr, label, on ? f.bodyBold : f.body, on ? c.text : row.all ? c.text : c.dim, rr.x + gu(1), y, rr.w - cw - gu(2), rh);
			T(gr, n, f.small, c.faint, rr.x + rr.w - cw - gu(1), y, cw, rh, DT.right | DT_LINE);
			this.hit(id, this.clip(rr, area), {
				run: () => this.pick(row, utils.IsKeyPressed(0x11)), facet: row,
				tip: row.all ? '' : 'Click to pick, Ctrl+click to pick several, right-click for more',
			});
		}
		gr.PopClip();
		this.paintScrollbar(gr, 'facet', area, this.fScroll, this.fContentH);
	}

	paintSub(gr) {
		const c = Theme.c, f = Theme.f, r = this.subR, list = this.shown;
		const picked = [...this.picked];
		const match = this.matching;
		const title = match ? `Which of these is ${match.title}?` : !picked.length ? (this.text ? 'Matching releases' : 'All releases')
			: picked.slice(0, 3).join(', ') + (picked.length > 3 ? ` and ${picked.length - 3} more` : '');
		const years = list.map(a => a.year).filter(y => /^\d{4}$/.test(y)).sort();
		const span = years.length ? (years[0] === years[years.length - 1] ? years[0] : `${years[0]}–${years[years.length - 1]}`) : '';
		const tracks = list.reduce((s, a) => s + a.tracks, 0), secs = list.reduce((s, a) => s + a.seconds, 0);
		const meta = [`${list.length.toLocaleString()} release${list.length === 1 ? '' : 's'}`, `${tracks.toLocaleString()} tracks`, secs ? libDuration(secs) : '', span,
			this.text ? `filter “${this.text}”` : ''].filter(Boolean).join('  ·  ');

		// buttons from the right
		let rx = r.x + r.w;
		const add = (id, label, run, tip, icon) => {
			const w = textW(gr, label, f.small) + gu(icon ? 6.5 : 3);
			rx -= w; this.button(gr, id, label, rx, r.y + gu(1.5), w, run, { tip, icon }); rx -= gu(1);
		};
		if (match) add('nomatch', 'Cancel', () => this.endMatch(null), '');
		else if (list.length) {
			const one = picked.length === 1 ? picked[0] : '', fc = this.facet;
			if (one && fc.id === 'label') { const a = list.find(x => x.labels[0] === one && x.labelId); if (a) add('dlabel', 'Label on Discogs \u2197', () => Actions.openDiscogs('label', a.labelId), 'Open this label on discogs.com'); }
			if (one && fc.id === 'artist') { const a = list.find(x => x.artistId); if (a) add('dartist', 'Artist on Discogs \u2197', () => Actions.openDiscogs('artist', a.artistId), 'Open this artist on discogs.com'); }
			add('addall', 'Add', () => this.addList(list), 'Add all of these to the current playlist', ICON.add);
			add('playall', 'Play', () => this.playList(list), 'Play all of these, in this order', ICON.play);
		}
		txt(gr, title, f.bodyBold, c.text, r.x, r.y + gu(1), rx - r.x - gu(1), gu(3));
		txt(gr, match ? `Click your rip of ${match.artist}, ${match.title}${match.catno ? ' (' + match.catno + ')' : ''}. Esc cancels` : meta, f.small, c.dim, r.x, r.y + gu(3.8), rx - r.x - gu(1), gu(2.5));
	}

	paintGrid(gr) {
		const c = Theme.c, f = Theme.f, R = this.listR, cs = this.coverSize, list = this.shown;
		const minGap = gu(2), cols = Math.max(1, Math.floor((R.w - gu(1) + minGap) / (cs + minGap)));
		const gapX = cols > 1 ? Math.min(gu(5), Math.floor((R.w - gu(1) - cols * cs) / (cols - 1))) : 0;
		const compact = LIB_COVER[this.zoom] <= LIB_COMPACT, rh = cs + (compact ? gu(7.5) : gu(10)), rows = Math.ceil(list.length / cols);
		this.geo = { cols, rh, top: R.y + gu(1) };
		this.scrollArea = R;
		this.contentH = rows * rh + gu(2);
		this.clamp();
		const first = Math.max(0, Math.floor(this.scroll / rh) - 0), last = Math.min(rows - 1, Math.floor((this.scroll + R.h) / rh));
		for (let row = first; row <= last; row++) {
			for (let col = 0; col < cols; col++) {
				const i = row * cols + col;
				if (i >= list.length) break;
				const a = list[i], x = R.x + col * (cs + gapX), y = this.geo.top + row * rh - this.scroll;
				const id = 'a:' + a.key, sel = a.key === this.sel, hot = this.isHot(id) || this.isHot('p:' + a.key);
				if (sel) roundRect(gr, x - gu(1), y - gu(1), cs + gu(2), rh - gu(1), px(10), c.accentSoft);
				else if (hot) roundRect(gr, x - gu(1), y - gu(1), cs + gu(2), rh - gu(1), px(10), c.hover);
				drawCover(gr, this.cover(a, cs), x, y, cs);
				const ty = y + cs + gu(1);
				// what it was issued on, as a picture of it (ui/media.js), beside the title and artist
				// (small, at the end of the last line, so the album name keeps the whole width)
				if (a.media === undefined) a.media = Media.kindOf(a.format);
				const ms = a.media ? gu(2.3) : 0, ly = compact ? ty + gu(2.6) : ty + gu(4.9);
				const lines = [[a.album || 'Untitled', f.bodyBold, c.text, x, ty, cs, gu(2.6)], [a.artist, f.small, c.dim, x, ty + gu(2.6), compact && ms ? cs - ms - gu(0.75) : cs, gu(2.3)]];
				if (!compact) lines.push([a.meta || (a.meta = [a.year, a.catno, ms ? '' : a.kind].filter(Boolean).join('  ·  ')), f.small, c.faint, x, ly, ms ? cs - ms - gu(0.75) : cs, gu(2.3)]);
				// on a plain background the card's text is copied from a picture (ui/draw.js, TextSprites)
				if (sel || hot) for (const l of lines) txt(gr, ...l);
				else txtBlockOn(gr, c.bg, { x, y: ty, w: cs, h: ly + gu(2.3) - ty }, lines);
				if (ms) Media.draw(gr, a.media, x + cs - ms, ly, ms);
				this.hit(id, this.clip({ x, y, w: cs, h: rh - gu(2) }, R), { album: a, index: i, tip: this.albumTip(a) });
				if (hot) { // play button on the cover
					const b = gu(5), pr = { x: x + cs - b - gu(1), y: y + cs - b - gu(1), w: b, h: b };
					gr.SetSmoothingMode(4);
					gr.FillEllipse(pr.x, pr.y, b, b, this.isHot('p:' + a.key) ? mix(c.accent, c.text, 0.15) : c.accent);
					gr.SetSmoothingMode(0);
					drawPlayPause(gr, pr, false, c.onAccent);
					this.hit('p:' + a.key, this.clip(pr, R), { run: () => this.playList([a]), tip: 'Play' });
				}
			}
		}
	}

	listCols(w) {
		let cols = LIB_COLS.slice();
		const need = cs => cs.reduce((s, k) => s + gu(k.w || k.min), 0) + gu(6);
		for (const id of LIB_DROP) { if (need(cols) <= w) break; cols = cols.filter(k => k.id !== id); }
		// fixed columns first; shared columns split the rest, capped columns
		// give their surplus back to the others
		const width = {};
		let free = w - gu(6) - cols.reduce((s, k) => s + (k.w ? gu(k.w) : 0), 0);
		let open = cols.filter(k => k.share);
		for (let pass = 0; pass < 4 && open.length; pass++) {
			const shares = open.reduce((s, k) => s + k.share, 0), next = [];
			let used = 0;
			for (const k of open) {
				const want = Math.max(gu(k.min), Math.floor(free * k.share / shares));
				if (k.max && want > gu(k.max)) { width[k.id] = gu(k.max); used += gu(k.max); } else next.push(k);
			}
			if (next.length === open.length) { for (const k of open) width[k.id] = Math.max(gu(k.min), Math.floor(free * k.share / shares)); break; }
			free -= used; open = next;
		}
		let x = gu(6);
		return cols.map(k => {
			const cw = k.w ? gu(k.w) : width[k.id] || gu(k.min);
			const o = Object.assign({ x, cw }, k); x += cw; return o;
		});
	}

	paintList(gr) {
		const c = Theme.c, f = Theme.f, R = this.listR, list = this.shown, rh = gu(6), thumb = gu(5);
		const cols = this.listCols(R.w - gu(1)), sortId = this.sortDef.id.replace('Desc', '');
		// column headings (click to sort)
		const hy = R.y;
		for (const k of cols) {
			const id = 'h:' + k.id, on = k.sort && k.sort === sortId;
			txt(gr, k.name + (on ? '  \u25B4' : ''), f.small, on ? c.accent : this.isHot(id) ? c.text : c.faint, R.x + k.x, hy, k.cw - gu(1), gu(3.5));
			if (k.sort) this.hit(id, { x: R.x + k.x, y: hy, w: k.cw, h: gu(3.5) }, { run: () => this.setSort(k.sort === 'released' && this.sortDef.id === 'released' ? 'releasedDesc' : k.sort), tip: 'Sort by ' + k.name.toLowerCase() });
		}
		gr.FillSolidRect(R.x, hy + gu(3.5), R.w - gu(1), px(1), c.line);
		const top = hy + gu(4);
		this.geo = { cols: 1, rh, top };
		this.scrollArea = { x: R.x, y: top, w: R.w, h: R.h - gu(4) };
		this.contentH = list.length * rh + gu(1);
		this.clamp();
		if (this.maxPlaysOf !== list) { this.maxPlaysOf = list; this.maxPlays = list.reduce((m, a) => Math.max(m, a.plays || 0), 1); }
		const maxPlays = this.maxPlays;
		gr.PushClip(R.x - gu(1), top, R.w + gu(2), R.h - gu(4));
		const first = Math.max(0, Math.floor(this.scroll / rh)), last = Math.min(list.length - 1, Math.floor((this.scroll + R.h) / rh));
		for (let i = first; i <= last; i++) {
			const a = list[i], y = top + i * rh - this.scroll, id = 'a:' + a.key, sel = a.key === this.sel;
			if (sel || this.isHot(id)) roundRect(gr, R.x, y + px(1), R.w - gu(1), rh - px(2), px(6), sel ? c.accentSoft : c.hover);
			drawCover(gr, this.cover(a, thumb), R.x + gu(0.5), y + (rh - thumb) / 2, thumb);
			const tx = sel || this.isHot(id) ? txt : (g, ...r) => txtOn(g, c.bg, ...r); // plain background: copied from a picture
			for (const k of cols) {
				const x = R.x + k.x, w = k.cw - gu(1.5);
				if (k.id === 'title') {
					const two = [[a.album || 'Untitled', f.body, c.text, x, y + gu(0.6), w, gu(2.6)], [a.artist, f.small, c.dim, x, y + gu(3), w, gu(2.4)]];
					if (tx === txt) for (const l of two) txt(gr, ...l); else txtBlockOn(gr, c.bg, { x, y, w, h: rh }, two);
				} else if (k.id === 'plays') {
					const bw = Math.max(0, w - gu(5));
					roundRect(gr, x, y + rh / 2 - px(2), bw, px(4), px(2), c.raised);
					if (a.plays) roundRect(gr, x, y + rh / 2 - px(2), Math.max(px(4), Math.round(bw * a.plays / maxPlays)), px(4), px(2), c.accent);
					tx(gr, a.plays ? a.plays.toLocaleString() : '', f.small, c.dim, x + bw, y, gu(5), rh, DT.right | DT_LINE);
				} else {
					const v = k.id === 'year' ? libReleased(a) : k.id === 'label' ? a.labels.join(', ') : k.id === 'tracks' ? String(a.tracks)
						: k.id === 'styles' ? (a.styles.length ? a.styles : a.genres).join(', ') : a[k.id] || '';
					tx(gr, v, f.small, k.id === 'catno' ? c.text : c.dim, x, y, w, rh);
				}
			}
			this.hit(id, this.clip({ x: R.x, y, w: R.w - gu(1), h: rh }, this.scrollArea), { album: a, index: i, tip: '' });
		}
		gr.PopClip();
	}

	paintScrollbar(gr, which, area, scroll, contentH) {
		if (!area || contentH <= area.h) return;
		// same look as the skin's SkinScroll
		const c = Theme.c, id = 'sb:' + which, dragging = this.drag && this.drag.which === which, hot = this.isHot(id) || dragging;
		const w = hot ? px(8) : px(4), x = area.x + area.w - px(6) - Math.floor(w / 2);
		const th = Math.max(gu(4), Math.round(area.h * area.h / contentH));
		const ty = area.y + Math.round((area.h - th) * scroll / (contentH - area.h));
		if (hot) roundRect(gr, x, area.y + px(2), w, area.h - px(4), Math.floor(w / 2), withAlpha(c.text, c.dark ? 14 : 18));
		roundRect(gr, x, ty, w, th, Math.floor(w / 2), dragging ? c.accent : hot ? c.dim : mix(c.text, c.bg, c.dark ? 0.7 : 0.65));
		this.hit(id, { x: x - px(6), y: area.y, w: w + px(8), h: area.h }, { bar: { which, area, th, contentH } });
	}

	albumTip(a) {
		return [a.album, a.artist, [libReleased(a), a.labels.join(', '), a.catno].filter(Boolean).join(' · '),
			[a.format, a.country].filter(Boolean).join(' · '), [a.genres.join(', '), a.styles.join(', ')].filter(Boolean).join(' — '),
			`${a.tracks} tracks` + (a.plays ? ` · ${a.plays.toLocaleString()} plays` : '')].filter(Boolean).join('\n');
	}

	// ------------------------------------------------------------ actions
	pick(row, multi) {
		if (row.all) this.picked.clear();
		else if (multi) { if (this.picked.has(row.value)) this.picked.delete(row.value); else this.picked.add(row.value); }
		else if (this.picked.size === 1 && this.picked.has(row.value)) this.picked.clear();
		else { this.picked.clear(); this.picked.add(row.value); }
		this.changed();
	}

	setSort(id) { Settings.set('library.sort', id); this.changed(); }

	sortMenu(x, y) {
		const m = new SkinMenu(), cur = this.sortDef.id;
		LIB_SORTS.forEach((s, i) => m.AppendMenuItem(s.id === cur ? 0x8 : 0, 1 + i, s.name));
		m.Track(x, y, id => { if (id >= 1) this.setSort(LIB_SORTS[id - 1].id); });
	}

	browseMenu(x, y) {
		const m = new SkinMenu(), cur = this.facet.id, byCount = Settings.get('library.facetOrder') === 'count';
		LIB_FACETS.forEach((fc, i) => m.AppendMenuItem(fc.id === cur ? 0x8 : 0, 1 + i, fc.name));
		m.AppendMenuSeparator();
		m.AppendMenuItem(byCount ? 0 : 0x8, 50, 'List by name');
		m.AppendMenuItem(byCount ? 0x8 : 0, 51, 'List by number of releases');
		m.Track(x, y, id => {
			if (id >= 1 && id <= LIB_FACETS.length) this.browse(LIB_FACETS[id - 1].id);
			else if (id === 50 || id === 51) { Settings.set('library.facetOrder', id === 51 ? 'count' : 'name'); this.changed(false); }
		});
	}

	browse(facetId, value) {
		this.setMode('releases');
		Settings.set('library.browse', facetId);
		this.picked.clear(); for (const v of [].concat(value || [])) this.picked.add(v);
		this.fScroll = 0;
		this.changed();
		if (value) { // bring the picked value into view in the column
			const i = this.facetRows.findIndex(r => this.picked.has(r.value));
			if (i >= 0 && this.facetArea) this.fScroll = Math.max(0, (i + 1) * gu(3.5) - this.facetArea.h / 2);
		}
		this.app.repaintRect(this.rect);
	}

	// every album on a label you love, however its name is written; asked for before the
	// library has been read, it waits for it
	browseLabel(entry) {
		this.wantLabel = this.albums.length ? null : entry;
		if (this.wantLabel) return;
		const name = LovedLabels.norm(entry.name), found = new Set();
		for (const a of this.albums) for (const l of a.labels) if (LovedLabels.norm(l.split(' \u00B7 ')[0]) === name) found.add(l);
		this.text = ''; this.typing = false;
		this.browse('label', [...found]);
	}

	select(a, index) { this.sel = a ? a.key : ''; this.anchor = index; this.app.repaintRect(this.listR); }

	albumMenu(a, x, y) {
		const m = new SkinMenu(), h = this.handleOf(a);
		m.AppendMenuItem(0, 1, 'Play\tEnter');
		m.AppendMenuItem(0, 2, 'Add to current playlist\tShift+Enter');
		m.AppendMenuItem(0, 3, 'Send to a new playlist');
		m.AppendMenuItem(h ? 0 : 1, 4, 'Show in Details');
		m.AppendMenuSeparator();
		if (a.artist) m.AppendMenuItem(0, 10, `Browse ${a.artist}`);
		if (a.artist) m.AppendMenuItem(0, 13, `About ${a.artist}`);
		if (a.labels[0]) m.AppendMenuItem(0, 11, `Browse ${a.labels[0]}`);
		if (a.styles[0]) m.AppendMenuItem(0, 12, `Browse ${a.styles[0]}`);
		if (a.artist && !/^various( artists)?$/i.test(a.artist)) m.AppendMenuItem(LovedLabels.artist(a.rawArtist || a.artist, a.artistId) ? 0x8 : 0, 14, `An artist I love: ${a.artist}`);
		m.AppendMenuSeparator();
		m.AppendMenuItem(a.rid ? 0 : 1, 20, 'Release on Discogs \u2197');
		m.AppendMenuItem(a.mid ? 0 : 1, 21, 'Master on Discogs \u2197');
		m.AppendMenuItem(a.artistId ? 0 : 1, 22, 'Artist on Discogs \u2197');
		m.AppendMenuItem(a.labelId ? 0 : 1, 23, 'Label on Discogs \u2197');
		const items = h ? Actions.albumItems(a, h) : null;
		if (items && items.Count && Discogger.installed()) m.AppendMenuItem(0, 24, a.rid ? 'Tag with Discogs…' : 'Find on Discogs and tag…');
		if (items && items.Count) {
			m.AppendMenuSeparator();
			m.AppendNative('foobar2000 commands', (nx, ny) => nativeTrackMenu(items, nx, ny));
		}
		m.Track(x, y, id => {
		if (id === 1) this.playList([a]);
		else if (id === 2) this.addList([a]);
		else if (id === 3) {
			const its = items || this.itemsFor([a]);
			if (its && its.Count) { const pl = plman.CreatePlaylist(plman.PlaylistCount, `${a.artist} - ${a.album}`); plman.InsertPlaylistItems(pl, 0, its); plman.ActivePlaylist = pl; }
		}
		else if (id === 4 && h) { const its = items || Actions.albumItems(a, h); this.showDetails(its && its.Count ? its[0] : h); }
		else if (id === 10) this.browse('artist', a.artist);
		else if (id === 11) this.browse('label', a.labels[0]);
		else if (id === 12) this.browse('style', a.styles[0]);
		else if (id === 13) showBiography(a.rawArtist, h);
		else if (id === 14) LovedLabels.toggleArtist(a.rawArtist || a.artist, a.artistId);
		else if (id === 20) Actions.openDiscogs('release', a.rid);
		else if (id === 21) Actions.openDiscogs('master', a.mid);
		else if (id === 22) Actions.openDiscogs('artist', a.artistId);
		else if (id === 23) Actions.openDiscogs('label', a.labelId);
		else if (id === 24) Discogger.tag(items);
		});
	}

	facetMenu(row, x, y) {
		if (!row || row.all) return;
		const list = this.albums.filter(a => this.facet.values(a).includes(row.value)).sort(this.sortDef.cmp);
		const m = new SkinMenu();
		m.AppendMenuItem(0, 1, `Play all ${list.length.toLocaleString()} releases`);
		m.AppendMenuItem(0, 2, 'Add all to current playlist');
		m.Track(x, y, id => { if (id === 1) this.playList(list); else if (id === 2) this.addList(list); });
	}

	showDetails(h) {
		this.app.show('details');
		const d = this.app.screens.details;
		if (d && d.showItem) d.showItem(h);
	}

	// ------------------------------------------------------------ input
	hitAt(x, y) { for (let i = this.hits.length - 1; i >= 0; i--) if (inRect(x, y, this.hits[i].r)) return this.hits[i]; return null; }

	move(x, y) {
		if (this.drag) {
			const d = this.drag, b = d.bar, range = b.area.h - b.th;
			const v = Math.max(0, Math.min(b.contentH - b.area.h, d.start + (y - d.y) * (b.contentH - b.area.h) / Math.max(1, range)));
			if (d.which === 'list') this.scroll = v; else this.fScroll = v;
			this.app.repaintRect(this.rect);
			return;
		}
		this.mouse = { x, y };
		const k = this.hitAt(x, y), id = k ? k.id : '';
		if (id !== this.hot) { const was = this.hot; this.hot = id; this.repaintHot(was, id); }
		this.app.tooltip(k && k.tip ? k.tip : '');
	}
	leave() { if (this.hot) { const was = this.hot; this.hot = ''; this.repaintHot(was, ''); } }

	// a hover change redraws only the thing left and the thing entered
	repaintHot(...ids) {
		for (const id of ids) {
			if (!id) continue;
			if (id.startsWith('sb:')) { this.app.repaintRect(this.rect); return; }
			const hs = this.hits.filter(h => h.id === id);
			if (!hs.length) { this.app.repaintRect(this.rect); return; }
			for (const h of hs) this.app.repaintAround(h.r, this.rect);
		}
	}

	down(x, y) {
		const k = this.hitAt(x, y);
		if (k && k.bar) { this.drag = { which: k.bar.which, bar: k.bar, y, start: k.bar.which === 'list' ? this.scroll : this.fScroll }; return true; }
		if (k && k.album) { this.typing = false; this.select(k.album, k.index); }
		return false;
	}
	up(x, y) {
		if (this.drag) { this.drag = null; this.app.repaintRect(this.rect); return; }
		const k = this.hitAt(x, y);
		if (this.typing && (!k || k.id !== 'filter')) { this.typing = false; this.app.repaintRect(this.headR); }
		if (this.matching && k && k.album) { this.endMatch(k.album); return; }
		if (k && k.run) k.run();
	}
	dblclk(x, y) { const k = this.hitAt(x, y); if (this.matching) return; if (k && k.open) { k.open(); return; } if (k && k.album) this.playList([k.album]); }
	rup(x, y) {
		const k = this.hitAt(x, y);
		if (k && k.album) { this.select(k.album, k.index); this.albumMenu(k.album, x, y); return true; }
		if (k && k.menu) { k.menu(x, y); return true; }
		if (k && k.facet) { this.facetMenu(k.facet, x, y); return true; }
		return false;
	}

	wheel(step) {
		const m = this.mouse || { x: 0, y: 0 };
		if (this.facetArea && inRect(m.x, m.y, this.facetArea)) {
			const area = this.facetArea;
			Glide.by(this, 'fScroll', -step * gu(3.5) * 3, v => Math.max(0, Math.min(this.fContentH - area.h, v)), () => this.app.repaintRect(this.sideR || area));
			return;
		} else if (utils.IsKeyPressed(0x11) && (this.mode === 'rip' || (this.mode === 'releases' && this.grid))) { // Ctrl + wheel: zoom
			this.setZoom(this.zoom + (step > 0 ? 1 : -1));
		} else {
			Glide.by(this, 'scroll', -step * (this.geo ? Math.min(this.geo.rh, gu(12)) * 2 : gu(10)), v => this.clampValue(v), () => this.repaintList());
			return;
		}
		this.app.repaintRect(this.rect);
	}

	// scrolling the albums: only the albums and their scroll bar move
	repaintList() {
		const R = this.listR, r = this.rect;
		if (!R) { this.app.repaintRect(r); return; }
		const x = R.x - gu(1);
		this.app.repaintRect({ x, y: R.y, w: r.x + r.w - x, h: R.h });
	}

	clampValue(v) { const o = this.scroll; this.scroll = v; this.clamp(); v = this.scroll; this.scroll = o; return v; }

	clamp() {
		if (!this.listR) return;
		const viewH = this.listR.h - (this.grid || this.mode !== 'releases' ? 0 : gu(4));
		this.scroll = Math.max(0, Math.min(this.scroll, this.contentH - viewH));
	}

	ensureVisible(i) {
		if (!this.geo) return;
		const row = Math.floor(i / this.geo.cols), y = row * this.geo.rh, viewH = this.listR.h - (this.grid ? gu(2) : gu(5));
		if (y < this.scroll) this.scroll = y;
		else if (y + this.geo.rh > this.scroll + viewH) this.scroll = y + this.geo.rh - viewH;
	}

	// F or Ctrl+F starts typing in the filter box; while typing, keys go there.
	key(vkey) {
		const ctrl = utils.IsKeyPressed(0x11), shift = utils.IsKeyPressed(0x10);
		if (this.typing) {
			if (ctrl || utils.IsKeyPressed(0x12)) return false;
			if (vkey === 0x1B) { this.typing = false; this.text = ''; this.changed(); }
			else if (vkey === 0x0D || vkey === 0x28) { this.typing = false; if (this.mode === 'releases' && this.shown.length && !this.sel) this.select(this.shown[0], 0); this.app.repaintRect(this.rect); }
			else if (vkey === 0x08) { this.text = this.text.slice(0, -1); this.changed(); }
			return true;
		}
		if (vkey === 0x46 && (ctrl || !utils.IsKeyPressed(0x12))) { this.typing = true; this.skipChar = !ctrl; this.app.repaintRect(this.headR); return true; }
		// Ctrl + plus / minus (main keys or number pad): zoom the covers
		if (ctrl && this.grid && (vkey === 0xBB || vkey === 0x6B)) { this.setZoom(this.zoom + 1); return true; }
		if (ctrl && this.grid && (vkey === 0xBD || vkey === 0x6D)) { this.setZoom(this.zoom - 1); return true; }
		if (ctrl || utils.IsKeyPressed(0x12)) return false;
		if (this.matching && vkey === 0x1B) { this.endMatch(null); return true; }
		if (this.mode !== 'releases') { // the other two lists scroll
			if (vkey === 0x1B) { if (this.text) { this.text = ''; this.changed(); return true; } return false; }
			const page = this.listR.h - gu(6), step = { 0x26: -gu(9.5), 0x28: gu(9.5), 0x21: -page, 0x22: page, 0x24: -1e9, 0x23: 1e9 }[vkey];
			if (!step) return false;
			this.scroll = this.clampValue(this.scroll + step); this.repaintList();
			return true;
		}
		const list = this.shown;
		if (vkey === 0x1B) {
			if (this.text) { this.text = ''; this.changed(); return true; }
			if (this.picked.size) { this.picked.clear(); this.changed(); return true; }
			return false;
		}
		if (!list.length) return false;
		let i = list.findIndex(a => a.key === this.sel);
		const cols = this.geo ? this.geo.cols : 1, page = this.geo ? Math.max(1, Math.floor(this.listR.h / this.geo.rh)) * cols : 10;
		if (vkey === 0x0D) { if (i >= 0) { if (shift) this.addList([list[i]]); else this.playList([list[i]]); } return true; }
		const moves = { 0x25: -1, 0x27: 1, 0x26: -cols, 0x28: cols, 0x21: -page, 0x22: page };
		if (vkey in moves) i = i < 0 ? 0 : Math.max(0, Math.min(list.length - 1, i + moves[vkey]));
		else if (vkey === 0x24) i = 0;
		else if (vkey === 0x23) i = list.length - 1;
		else return false;
		this.select(list[i], i);
		this.ensureVisible(i);
		this.app.repaintRect(this.rect);
		return true;
	}

	char(code) {
		if (this.skipChar) { this.skipChar = false; return; }
		if (!this.typing || code < 32) return;
		this.text = (this.text + String.fromCharCode(code)).slice(0, 80);
		this.changed();
	}

	// handles: the changed tracks; tags: whether any album-level tag changed (else only plays)
	libraryChanged(handles, tags = true) {
		if (!this.handles) { if (!this.loading && fb.IsLibraryInitialised && fb.IsLibraryInitialised()) this.refresh(); return; }
		if (tags) RipCheck.stale = true;
		if (!tags) { this.playsStale = true; return; } // only play counts: no full read while you browse
		if (this.app.screenId === 'library') this.refreshSoon(); else this.stale = true;
	}

	// did any of these tracks change an album-level tag? (false = only plays, length or date added)
	tagsChanged(handles) {
		if (!handles || handles.Count > 5000 || !this.albums.length || !this.handles) return true;
		const fmt = this.fmt || (this.fmt = libraryIndexFormat({ year: TAG.YEAR, dateSort: TAG.DATE_SORT, playCount: Settings.get('stats.playCount') }));
		let rows;
		try { rows = fb.TitleFormat(fmt).EvalWithMetadbs(handles); } catch (e) { return true; }
		const val = s => (s === '?' ? '' : s);
		for (const row of rows) {
			const v = row.split('\u0001');
			const i = this.idx.get(val(v[0]) + '\u0002' + val(v[1]) + '\u0002' + val(v[10]));
			if (i === undefined || this.albums[i].sig !== libraryRowSig(v)) return true;
		}
		return false;
	}
}

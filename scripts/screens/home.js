'use strict';
// Home screen: search and greeting, then blocks you arrange yourself (Customise):
// Jump back in, Most played, Start something, Discogs shelf, By medium, Discogs collection.
// Each block has a width (full, 2/3, 1/2, 1/3) and a detail level; blocks fill rows
// left to right and wrap, so three thirds make three columns.
// The numbers are worked out in a background Worker in one batch; the last
// result is kept in the skin database so Home shows instantly at start-up.

inc('workers/home-stats.js');

const HOME_LIMITS = { recent: 24, most: 20, onday: 20, history: 20, born: 60 };
const HOME_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const HOME_SECTIONS = ['recent', 'most', 'onday', 'history', 'added', 'unplayed', 'rediscover', 'random', 'born']; // the order of their handles from the worker
// What Jump back in can list (chosen from its heading)
const JUMP_SHOWS = [
	{ id: 'recent', name: 'Recently played', empty: 'Albums you play will appear here.' },
	{ id: 'added', name: 'Recently added', empty: 'No dates added yet.' },
	{ id: 'most', name: 'Most played', empty: 'No play counts yet.' },
	{ id: 'onday', name: 'On this day', empty: 'Nothing played on this date in earlier years.' },
	{ id: 'unplayed', name: 'Never played', empty: 'You have played every album.' },
	{ id: 'rediscover', name: 'Rediscover (loved, not played for a year)', short: 'Rediscover', empty: 'Nothing to rediscover yet.' },
	{ id: 'random', name: 'Random picks', empty: 'Your library is empty.' },
];
const HOME_BLOCKS = {
	recent:     { name: 'Jump back in',            details: ['Small covers', 'One row', 'Two rows'] },
	most:       { name: 'Most played',             details: ['Top 5', 'Top 10', 'Top 20'] },
	actions:    { name: 'Start something',         details: null },
	shelf:      { name: 'Your Discogs shelf',      details: ['Formats', 'Formats and countries'] },
	media:      { name: 'By medium',               details: ['Small', 'Normal', 'Large'] },
	collection: { name: 'Your Discogs collection', details: ['Newest 5', 'Newest 10', 'Newest 20'] },
	watch:      { name: 'Price watch',             details: ['Under your price', 'Up to 6', 'All of them'] },
	onday:      { name: 'On this day',             details: ['2 released, 5 played', '4 released, 10 played', '8 released, 20 played'] },
	years:      { name: 'Plays by year',           details: ['Every year', 'Last 12 months'] },
	history:    { name: 'Recently played',         details: ['Last 5', 'Last 10', 'Last 20'] },
};
const HOME_DEFAULT = [
	{ id: 'media', width: 0.5, detail: 1 }, { id: 'actions', width: 0.5, detail: 0 },
	{ id: 'watch', width: 1, detail: 1 }, // nothing until you watch a price
	{ id: 'years', width: 0.5, detail: 0 }, { id: 'onday', width: 0.5, detail: 0 },
	{ id: 'history', width: 0.5, detail: 0 }, { id: 'shelf', width: 0.5, detail: 0 },
	{ id: 'recent', width: 1, detail: 1 }, { id: 'most', width: 1, detail: 1 },
];
const HOME_WIDTHS = [1, 2 / 3, 1 / 2, 1 / 3];
const HOME_WIDTH_NAMES = ['Full', '2/3', '1/2', '1/3'];
const HOME_ACTIONS = [
	{ id: 'random',   icon: ICON.random,  label: 'Random album' },
	{ id: 'library',  icon: ICON.library, label: 'Open library' },
	{ id: 'add',      icon: ICON.add,     label: 'Add files' },
	{ id: 'unvinyl',  icon: ICON.disc,    label: 'Unplayed vinyl' },
	{ id: 'never',    icon: ICON.filter,  label: 'Never played' },
	{ id: 'torip',    icon: ICON.disc,    label: 'Left to rip' }, // when there is a Discogs collection to compare
];
const SAVED_FILTERS = {
	unvinyl: { name: 'Unplayed vinyl', query: 'discogs_format HAS vinyl AND (play_count MISSING OR play_count IS 0)' },
	never:   { name: 'Never played',   query: 'play_count MISSING OR play_count IS 0' },
};

// Home's blocks in the rows they fill, left to right: { b, i: place in the list, at, share } (at
// and share are parts of the width).
function homeRows(list) {
	const rows = []; let used = 2;
	list.forEach((b, i) => {
		const share = Math.min(1, Math.max(0.2, +b.width || 1));
		if (used + share > 1.001) { rows.push([]); used = 0; }
		rows[rows.length - 1].push({ b, i, at: used, share });
		used += share;
	});
	return rows;
}
// Moves block i to the row above (dir -1) or below (dir 1) and returns its new place in the list.
// It trades places with the block it lands on when both are as wide; else it goes in beside it.
function homeMove(list, i, dir) {
	const rows = homeRows(list), n = rows.findIndex(row => row.some(o => o.i === i)), to = rows[n + dir];
	if (n < 0 || !to) return i;
	const me = rows[n].find(o => o.i === i), over = o => Math.min(o.at + o.share, me.at + me.share) - Math.max(o.at, me.at);
	const on = to.reduce((a, o) => (over(o) > over(a) + 0.001 ? o : a));
	if (Math.abs(on.share - me.share) < 0.01) { [list[i], list[on.i]] = [list[on.i], list[i]]; return on.i; }
	const wide = me.share > on.share, end = to[dir < 0 ? 0 : to.length - 1]; // a wider one goes past the whole row
	const [b] = list.splice(i, 1), place = wide ? end.i : on.i; // its place once taken out: one less when moving down
	list.splice(place, 0, b);
	return place;
}

class HomeScreen {
	constructor(app) {
		this.app = app; this.rect = null; this.scroll = 0; this.contentH = 0; this.sb = new SkinScroll();
		this.data = Db.getCache('home'); this.handles = null; this.loading = false; this.stale = true;
		this.covers = new ImageCache(16); this.hot = null; this.hits = [];
		Covers.listeners.add(keys => { let any = false; for (const k of keys) if (this.covers.get(k) !== undefined) { this.covers.drop(k); any = true; } if (any) this.loadCovers(); });
		this.refreshSoon = debounce(() => this.refresh(), 2500);
		WriteUps.onChange = () => { if (this.app.screenId === 'home' && this.rect) this.app.repaintRect(this.rect); };
		this.loadDiskCovers();
		// the first read happens as soon as the library is ready, not after a pause
		this.waitTimer = window.SetInterval(() => {
			if (fb.IsLibraryInitialised && fb.IsLibraryInitialised()) { window.ClearInterval(this.waitTimer); this.waitTimer = 0; if (!this.handles && !this.loading) this.refresh(); }
		}, 100);
	}

	loadDiskCovers() {
		if (!this.data) return;
		const t = Date.now(), size = gu(20);
		let n = 0;
		for (const a of HOME_SECTIONS.flatMap(s => this.data[s] || [])) {
			if (this.covers.get(a.key) !== undefined) continue;
			const img = CoverDisk.loadNow(a.key, size);
			if (img) { this.covers.set(a.key, img); n++; }
		}
		log(`Home: ${n} covers from disk in ${Date.now() - t} ms`);
	}

	layout(x, y, w, h) { this.rect = { x, y, w, h }; this.clamp(); }
	onShow() { if (this.stale) this.refresh(); }

	refresh() {
		if (this.loading) { this.stale = true; return; }
		if (!fb.IsLibraryInitialised || !fb.IsLibraryInitialised()) { this.stale = true; return; }
		this.loading = true; this.stale = false;
		const fields = { playCount: Settings.get('stats.playCount'), lastPlayed: Settings.get('stats.lastPlayed'), lastfmCount: Settings.get('stats.lastfmCount'), lastfmFile: LASTFM_FILE,
			rules: Plays.rules, sameSong: Plays.sameSong, totalDbs: Plays.totalDbs };
		const done = res => {
			this.loading = false;
			this.handles = res.handles;
			delete res.handles;
			const was = this.data && this.data.listening;
			this.data = res;
			Plays.history(res, was, fields, () => { if (this.data !== res) return; Db.setCache('home', res); this.app.repaintRect(this.rect); });
			Db.setCache('home', res);
			log(`Home: ${res.totals.tracks} tracks in ${res.timing.totalMs} ms (in order ${res.timing.sortMs} ms, one batch ${res.timing.evalMs} ms, Discogs record ${res.timing.dbMs} ms)`);
			this.loadCovers();
			this.app.repaint(); // the other screens show an album's total too
			if (this.stale) this.refreshSoon();
		};
		const fail = e => { log('Home worker failed, using panel thread:', e && e.message); try { done(homeStatsJob(fields, HOME_LIMITS, DB_PATH)); } catch (e2) { this.loading = false; log('Home failed:', e2.message); } };
		try {
			if (typeof Worker !== 'undefined' && Worker.RunAsync) Worker.RunAsync(homeStatsJob, fields, HOME_LIMITS, DB_PATH).then(done, fail);
			else fail(new Error('no Worker'));
		} catch (e) { fail(e); }
	}

	handleFor(section, i) {
		if (!this.handles || !this.data) return null;
		let idx = 0;
		for (const s of HOME_SECTIONS) { if (s === section) break; idx += (this.data[s] || []).length; }
		idx += i;
		return idx < this.handles.Count ? this.handles[idx] : null;
	}

	// what Jump back in lists: your choice; Most played before anything has been played: recently added
	jumpShow() {
		const id = Settings.get('home.jumpShow'), d = this.data || {};
		return JUMP_SHOWS.find(o => o.id === (id === 'most' && !(d.most || []).length && (d.added || []).length ? 'added' : id)) || JUMP_SHOWS[0];
	}

	async loadCovers() {
		if (!this.data || !this.handles) return;
		const jobs = [];
		// the extra Jump back in lists only when chosen (they load when you pick one)
		const extra = ['added', 'unplayed', 'rediscover', 'random'], chosen = this.jumpShow().id;
		for (const s of HOME_SECTIONS) if (!extra.includes(s) || s === chosen) (this.data[s] || []).forEach((a, i) => jobs.push([a.key, this.handleFor(s, i)]));
		// covers already shown (from the disk thumbnails at start) are kept; the rest are
		// read and shrunk in the background (ui/draw.js, Covers), so scrolling stays smooth
		const size = gu(20), asked = this.askedCovers || (this.askedCovers = new Set());
		for (const [key, h] of jobs) {
			if (!h || asked.has(key) || this.covers.get(key)) continue;
			asked.add(key);
			Covers.get('home|' + key, key, size, h, (img, src) => {
				if (src === 'dropped') { asked.delete(key); return; }
				this.covers.set(key, img);
				if (img && !this.coverTimer) this.coverTimer = window.SetTimeout(() => { this.coverTimer = 0; this.app.repaintRect(this.rect); }, 60);
			});
		}
	}

	clamp() { if (this.rect) this.scroll = Math.max(0, Math.min(this.scroll, this.contentH - this.rect.h)); }

	// ---------------------------------------------------------------- paint
	paint(gr) {
		const c = Theme.c, f = Theme.f, r = this.rect;
		this.hits = [];
		gr.SetTextRenderingHint(5);
		const left = r.x + gu(5), width = r.w - gu(10);
		let y = r.y + gu(2.5) - this.scroll;

		// search, always at the top: click it, or just start typing on Home
		const sb = { x: left, y, w: width, h: gu(4.5) }, sHot = this.hot && this.hot.kind === 'search';
		roundRect(gr, sb.x, sb.y, sb.w, sb.h, px(10), sHot ? c.hover : c.raised);
		txt(gr, '\uE721', f.icon, c.dim, sb.x + gu(1.5), sb.y, gu(3), sb.h, DT.center | DT_LINE);
		txt(gr, 'Search releases, artists, labels, catalogue numbers, settings…   just start typing', f.body, c.faint, sb.x + gu(5.5), sb.y, sb.w - gu(16), sb.h);
		txt(gr, 'Ctrl+K', f.small, c.faint, sb.x, sb.y, sb.w - gu(2), sb.h, DT.right | DT_LINE);
		this.hits.push({ kind: 'search', r: sb });
		this.searchR = sb;
		y += sb.h + gu(2.5);

		const hour = new Date().getHours();
		const hello = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
		// greeting and the library summary on one line
		txt(gr, hello, f.title, c.text, left, y, width, gu(4));
		const hw = textW(gr, hello, f.title) + gu(2.5);
		const d = this.data;
		const summary = d ? `${d.totals.albums.toLocaleString()} albums  ·  ${d.totals.tracks.toLocaleString()} tracks  ·  ${d.totals.withDiscogs.toLocaleString()} in the Discogs record`
			: (this.loading ? 'Reading your library…' : 'Your library is empty. Add a music folder in Preferences › Media Library.');
		// Customise: arrange the blocks below
		const cl = this.editing ? 'Done' : 'Customise', cw = textW(gr, cl, f.small) + gu(4.5), cr = { x: left + width - cw, y: y + px(4), w: cw, h: gu(3.2) };
		const cHot = this.hot && this.hot.kind === 'customise';
		roundRect(gr, cr.x, cr.y, cr.w, cr.h, px(12), this.editing ? c.accent : cHot ? c.hover : c.raised);
		txt(gr, '\uE70F', f.small, this.editing ? c.onAccent : c.dim, cr.x + gu(1), cr.y, gu(2), cr.h, DT.center | DT_LINE);
		txt(gr, cl, f.small, this.editing ? c.onAccent : c.text, cr.x + gu(3.2), cr.y, cw - gu(3.8), cr.h, DT_LINE);
		this.hits.push({ kind: 'customise', r: cr });
		txt(gr, summary, f.small, c.dim, left + hw, y + px(3), width - hw - cw - gu(2), gu(4), DT_LINE);
		y += gu(6);

		y = this.paintBlocks(gr, left, y, width);
		this.contentH = y + this.scroll - r.y + gu(2);
		if (this.follow) { // a block just moved up or down: scroll along with it
			const v = this.follow, now = this.hits.find(h => h.kind === 'edit' && h.idx === v.idx), was = this.scroll;
			this.follow = null;
			if (now) { this.scroll += now.r.y - v.y; this.clamp(); if (this.scroll !== was) { gr.FillSolidRect(r.x, r.y, r.w, r.h, c.bg); return this.paint(gr); } }
		}
		this.sb.paint(gr, r, this.scroll, this.contentH);
	}

	// a row's text: copied from a picture when the row isn't highlighted (ui/draw.js, TextSprites)
	lines(gr, hot, box, lines) {
		if (hot) { for (const l of lines) txt(gr, ...l); return; }
		const l0 = lines[0];
		txtBlockOn(gr, Theme.c.bg, box || { x: l0[3], y: l0[4], w: l0[5], h: l0[6] }, lines);
	}

	heading(gr, s, x, y, w, note) {
		txt(gr, s, Theme.f.bodyBold, Theme.c.text, x, y, w, gu(3));
		if (note) txt(gr, note, Theme.f.small, Theme.c.faint, x, y, w, gu(3), DT.right | DT_LINE);
		return y + gu(3.5);
	}

	// ---------------------------------------------------------------- blocks
	layoutList() {
		const saved = Settings.get('home.layout');
		const list = Array.isArray(saved) ? saved.filter(b => HOME_BLOCKS[b.id]) : HOME_DEFAULT.map(b => ({ ...b }));
		return list;
	}
	saveLayout(list) { Settings.set('home.layout', list); this.app.repaintRect(this.rect); }

	// blocks fill rows left to right; each starts right under the ones above it, so a tall
	// block leaves no gap beside it
	paintBlocks(gr, left, y, width) {
		const c = Theme.c, f = Theme.f, list = this.layoutList(), gap = gu(5), edit = this.editing;
		const rows = homeRows(list);
		const y0 = y, done = []; // the blocks painted so far: { at, to, end }
		rows.forEach((row, n) => {
			for (const o of row) {
				const to = o.at + o.share, y = done.reduce((m, q) => (q.at < to - 0.01 && q.to > o.at + 0.01 ? Math.max(m, q.end) : m), y0);
				const it = { b: o.b, i: o.i, n: list.length, x: left + Math.round(o.at * (width + gap)), w: Math.round(o.share * (width + gap)) - gap, above: n > 0, below: n < rows.length - 1 };
				const top = y + (edit ? gu(4.5) : 0);
				let end = this.paintBlock(gr, it.b, it.x, top, it.w);
				if (end === null) continue; // nothing to show yet (and not editing)
				if (edit) end = this.paintEditFrame(gr, it, y, end);
				done.push({ at: o.at, to, end });
			}
		});
		y = done.reduce((m, q) => Math.max(m, q.end), y0);
		if (edit) y = this.paintAddRow(gr, left, y, width, list);
		return y;
	}

	// one block; null when it has nothing to show (outside Customise)
	paintBlock(gr, b, x, y, w) {
		const d = this.data, det = b.detail === undefined ? 1 : b.detail;
		const empty = s => { if (!this.editing) return null; txt(gr, HOME_BLOCKS[b.id].name, Theme.f.bodyBold, Theme.c.text, x, y, w, gu(3)); txt(gr, s, Theme.f.small, Theme.c.faint, x, y + gu(3.5), w, gu(3)); return y + gu(8); };
		switch (b.id) {
			case 'recent': return d ? this.paintRecent(gr, x, y, w, det) : empty('Reading your library…');
			case 'most': return d ? this.paintMost(gr, x, y, w, det) : empty('Reading your library…');
			case 'actions': return this.paintActions(gr, x, y, w);
			case 'shelf': return d ? this.paintShelf(gr, x, y, w, det) : empty('Reading your library…');
			case 'media': return d && d.media ? this.paintMedia(gr, x, y, w, det) : empty('Reading your library…');
			case 'collection': return DiscogsCollection.data ? this.paintCollection(gr, x, y, w, det) : empty('Shows once your Discogs collection is saved: Settings, Discogs and scrobbling, Update now.');
			case 'watch': return this.paintWatch(gr, x, y, w, det) || empty('Shows once you watch a price: right-click a record on your wantlist here, or type Price watch in the search.');
			case 'onday': return d && d.onday ? this.paintOnDay(gr, x, y, w, det) : empty('Reading your library…');
			case 'years': return d && d.listening ? this.paintYears(gr, x, y, w, det) : empty('Reading your library…');
			case 'history': return d && d.history ? this.paintHistory(gr, x, y, w, det) : empty('Reading your library…');
		}
		return null;
	}

	// Customise: a frame round each block with its buttons above it
	paintEditFrame(gr, it, top, end) {
		const c = Theme.c, f = Theme.f, b = it.b, spec = HOME_BLOCKS[b.id];
		const r = { x: it.x - gu(1.5), y: top, w: it.w + gu(3), h: end - top };
		gr.SetSmoothingMode(4);
		gr.DrawRoundRect(r.x, r.y, r.w, r.h, px(10), px(10), px(1.5), c.accent);
		gr.SetSmoothingMode(0);
		const wi = HOME_WIDTHS.findIndex(v => Math.abs(v - b.width) < 0.01);
		const btns = [
			['earlier', '\uE76B', 'Move earlier', it.i > 0],
			['up', '\uE70E', 'Move up a row', it.above],
			['down', '\uE70D', 'Move down a row', it.below],
			['later', '\uE76C', 'Move later', it.i < it.n - 1],
			['width', 'Width ' + HOME_WIDTH_NAMES[wi < 0 ? 0 : wi], 'Change its width: Full, 2/3, 1/2, 1/3', true],
			spec.details ? ['detail', spec.details[Math.min(b.detail || 0, spec.details.length - 1)], 'Show less or more', true] : null,
			['remove', '\uE711', 'Take it off Home (Add to Home brings it back)', true],
		].filter(Boolean);
		// a narrow block has room for all of them only when they are closer together
		const size = (label, tight) => (label.length === 1 ? gu(tight ? 2.75 : 3.5) : textW(gr, label, f.small) + gu(tight ? 1.5 : 2.5));
		const tight = btns.reduce((sum, b) => sum + size(b[1]) + gu(0.75), gu(1.25)) > r.w;
		if (tight) for (const b of btns) if (b[0] === 'width') b[1] = b[1].replace('Width ', '');
		const room = r.w - gu(1.5) - btns.reduce((sum, b) => sum + (b[0] === 'detail' ? 0 : size(b[1], tight)) + gu(0.25), 0); // what is left for the longest one
		let bx = r.x + r.w - gu(tight ? 0.75 : 1);
		const bh = gu(3);
		for (let k = btns.length - 1; k >= 0; k--) {
			const [op, label, tip, on] = btns[k], icon = label.length === 1, bw = tight && op === 'detail' ? Math.min(room, size(label, tight)) : size(label, tight);
			bx -= bw;
			const br = { x: bx, y: top + gu(0.75), w: bw, h: bh }, hot = this.hot && this.hot.kind === 'edit' && this.hot.op === op && this.hot.idx === it.i;
			roundRect(gr, br.x, br.y, br.w, br.h, px(12), hot ? c.accent : c.raised);
			txt(gr, label, icon ? f.icon : f.small, hot ? c.onAccent : on ? c.text : c.faint, br.x, br.y, br.w, br.h, DT.center | DT_LINE);
			if (on) this.hits.push({ kind: 'edit', op, idx: it.i, r: br, tip });
			bx -= gu(tight ? 0.25 : 0.75);
		}
		return end + gu(1);
	}

	// Customise: blocks you took off, to put back; Reset and Done
	paintAddRow(gr, x, y, w, list) {
		const c = Theme.c, f = Theme.f, off = Object.keys(HOME_BLOCKS).filter(id => !list.some(b => b.id === id));
		y += gu(1);
		txt(gr, off.length ? 'Add to Home' : 'Every block is on Home', f.bodyBold, c.text, x, y, w, gu(3));
		y += gu(4);
		let bx = x;
		const pill = (kind, label, extra, primary) => {
			const bw = textW(gr, label, f.body) + gu(4), r = { x: bx, y, w: bw, h: gu(4) }, hot = this.hot && this.hot.kind === kind && this.hot.id === extra;
			roundRect(gr, r.x, r.y, r.w, r.h, px(16), hot || primary ? c.accent : c.raised);
			txt(gr, label, f.body, hot || primary ? c.onAccent : c.text, r.x, r.y, r.w, r.h, DT.center | DT_LINE);
			this.hits.push({ kind, id: extra, r });
			bx += bw + gu(1);
		};
		for (const id of off) pill('add', '+  ' + HOME_BLOCKS[id].name, id);
		bx += gu(2);
		pill('reset', 'Start again', 'reset');
		pill('done', 'Done', 'done', true);
		return y + gu(7);
	}

	editOp(h) {
		const list = this.layoutList();
		if (h.kind === 'add') list.push({ id: h.id, width: 1, detail: 1 });
		else if (h.kind === 'reset') { Settings.set('home.layout', null); this.app.repaintRect(this.rect); return; }
		else if (h.kind === 'done') { this.editing = false; this.app.repaintRect(this.rect); return; }
		else {
			const b = list[h.idx];
			if (!b) return;
			if (h.op === 'earlier' && h.idx > 0) [list[h.idx - 1], list[h.idx]] = [list[h.idx], list[h.idx - 1]];
			if (h.op === 'later' && h.idx < list.length - 1) [list[h.idx + 1], list[h.idx]] = [list[h.idx], list[h.idx + 1]];
			if (h.op === 'up' || h.op === 'down') this.follow = { op: h.op, idx: homeMove(list, h.idx, h.op === 'up' ? -1 : 1), y: h.r.y }, this.hot = { ...h, idx: this.follow.idx }; // stays under the mouse (paint)
			if (h.op === 'width') { const wi = HOME_WIDTHS.findIndex(v => Math.abs(v - b.width) < 0.01); b.width = HOME_WIDTHS[(wi + 1) % HOME_WIDTHS.length]; }
			if (h.op === 'detail') { const n = HOME_BLOCKS[b.id].details.length; b.detail = ((b.detail || 0) + 1) % n; }
			if (h.op === 'remove') list.splice(h.idx, 1);
		}
		this.saveLayout(list);
	}

	paintRecent(gr, x, y, w, detail = 1) {
		const c = Theme.c, f = Theme.f;
		const show = this.jumpShow();
		const primary = this.data[show.id] || [];
		const idOf = a => a.gid || a.key; // copies of one album share a gid (workers/home-stats.js)
		const seen = new Set(primary.map(idOf)), list = primary.map((a, i) => ({ a, section: show.id, i }));
		// recently played: when they don't fill the space, your favourites follow
		if (show.id === 'recent') for (const sec of ['most', 'onday', 'history']) (this.data[sec] || []).forEach((a, i) => { if (a.key && !seen.has(idOf(a))) { seen.add(idOf(a)); list.push({ a, section: sec, i }); } });
		// heading, with what it lists as a choice on the right
		txt(gr, 'Jump back in', f.bodyBold, c.text, x, y, w, gu(3));
		const pl = (show.short || show.name) + '  \u25BE', pw = Math.min(textW(gr, pl, f.small) + gu(2.5), Math.floor(w * 0.6)), pr = { x: x + w - pw, y: y - px(2), w: pw, h: gu(3.2) };
		const pHot = this.hot && this.hot.kind === 'jumpShow';
		roundRect(gr, pr.x, pr.y, pr.w, pr.h, px(12), pHot ? c.hover : c.raised);
		txt(gr, pl, f.small, c.text, pr.x + gu(1.2), pr.y, pr.w - gu(2), pr.h, DT_LINE);
		this.hits.push({ kind: 'jumpShow', r: pr });
		y += gu(4);
		if (!list.length) { txt(gr, show.empty, f.body, c.dim, x, y, w, gu(3)); return y + gu(6); }
		// at least three choices a row: covers shrink in a narrow block
		const gap = gu(2.5), want = detail === 0 ? gu(12) : gu(17);
		const cs = Math.max(gu(8), Math.min(want, Math.floor((w - 2 * gap) / 3)));
		const perRow = Math.max(1, Math.floor((w + gap) / (cs + gap)));
		const n = Math.min(list.length, perRow * (detail === 2 ? 2 : 1));
		for (let i = 0; i < n; i++) {
			const { a, section, i: si } = list[i], cx = x + (i % perRow) * (cs + gap), hot = this.isHot(section, si, 'jump');
			if (i && i % perRow === 0) y += cs + gu(10);
			const img = this.covers.get(a.key);
			if (hot) roundRect(gr, cx - px(6), y - px(6), cs + px(12), cs + gu(7.5) + px(6), px(10), c.hover);
			drawCover(gr, img || null, cx, y, cs);
			if (hot) {
				gr.SetSmoothingMode(4);
				gr.FillEllipse(cx + cs - gu(6), y + cs - gu(6), gu(5), gu(5), c.accent);
				gr.SetSmoothingMode(0);
				txt(gr, ICON.play, f.icon, c.onAccent, cx + cs - gu(6), y + cs - gu(6), gu(5), gu(5), DT.center | DT_LINE);
			}
			this.lines(gr, hot, { x: cx, y: y + cs + gu(0.8), w: cs, h: gu(6.8) }, [[a.album, f.bodyBold, c.text, cx, y + cs + gu(0.8), cs, gu(2.8)], [Names.strip(a.artist), f.small, c.dim, cx, y + cs + gu(3.4), cs, gu(2.2)],
				[[a.format.split(',')[0], a.country, a.date].filter(Boolean).join(' · '), f.small, c.faint, cx, y + cs + gu(5.4), cs, gu(2.2)]]);
			this.hits.push({ kind: 'album', section, i: si, block: 'jump', r: { x: cx, y, w: cs, h: cs + gu(7.5) }, playR: { x: cx + cs - gu(6), y: y + cs - gu(6), w: gu(5), h: gu(5) } });
		}
		return y + cs + gu(10);
	}

	paintMost(gr, x, y, w, detail = 1) {
		const c = Theme.c, f = Theme.f, list = this.data.most.slice(0, [5, 10, 20][detail] || 10);
		y = this.heading(gr, 'Most played', x, y, w, list.length ? 'Plays  ·  Last.fm' : '');
		if (!list.length) { txt(gr, 'No play counts yet.', f.body, c.dim, x, y, w, gu(3)); return y + gu(6); }
		const cols = w > px(900) ? 2 : 1, colW = Math.floor((w - (cols - 1) * gu(4)) / cols), rh = gu(6);
		const max = Math.max(...list.map(a => a.plays), 1);
		list.forEach((a, i) => {
			const perCol = Math.ceil(list.length / cols), col = Math.floor(i / perCol), row = i % perCol; // 1-5 down the left, 6-10 down the right
			const rx = x + col * (colW + gu(4)), ry = y + row * rh, hot = this.isHot('most', i);
			if (hot) roundRect(gr, rx - gu(1), ry, colW + gu(2), rh - px(4), px(8), c.hover);
			const cs = rh - gu(1.5);
			drawCover(gr, this.covers.get(a.key) || null, rx, ry + px(4), cs);
			const tx = rx + cs + gu(2), tw = colW - cs - gu(2), numW = gu(14);
			this.lines(gr, hot, { x: tx, y: ry, w: tw - numW, h: rh - px(4) }, [[`${i + 1}.  ${a.album}`, f.body, c.text, tx, ry + px(3), tw - numW, gu(2.8)], [Names.strip(a.artist), f.small, c.dim, tx, ry + gu(2.5), tw - numW, gu(2.2)]]);
			// quiet play-count bar
			const bw = tw - numW - gu(2), by = ry + rh - px(6);
			roundRect(gr, tx, by, bw, px(3), px(2), c.line);
			roundRect(gr, tx, by, Math.max(px(3), Math.round(bw * a.plays / max)), px(3), px(2), c.accent);
			this.lines(gr, hot, null, [[a.plays.toLocaleString() + (a.lfm ? '  ·  ' + a.lfm.toLocaleString() : ''), f.small, c.dim, tx + tw - numW, ry, numW, rh - px(4), DT.right | DT_LINE]]);
			this.hits.push({ kind: 'album', section: 'most', i, r: { x: rx, y: ry, w: colW, h: rh } });
		});
		return y + Math.ceil(list.length / cols) * rh + gu(3);
	}

	// ------------------------------------------------ listening history (Enhanced Playback Statistics)
	noHistory(gr, x, y, w) {
		const s = Plays.enhanced() ? 'Builds up as you listen: Enhanced Playback Statistics keeps the date of every play.'
			: 'Needs Enhanced Playback Statistics (foo_enhanced_playcount): it keeps the date of every play.';
		txt(gr, s, Theme.f.small, Theme.c.dim, x, y, w, gu(3));
		return y + gu(6);
	}
	ago(t) {
		const s = (Date.now() - t) / 1000;
		return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : s < 864000 ? `${Math.round(s / 86400)} days ago` : Plays.stamp(t);
	}

	// On this day: albums that came out on this date, with a few lines about each, then the albums
	// you played on it in earlier years
	paintOnDay(gr, x, y, w, detail = 0) {
		const c = Theme.c, f = Theme.f, day = new Date(), L = this.data.listening, was = L && L.day, fresh = !was || (was.d === day.getDate() && was.m === day.getMonth());
		y = this.heading(gr, 'On this day', x, y, w, `${day.getDate()} ${HOME_MONTHS[day.getMonth()]}`);
		if (!fresh) { if (!this.loading) this.refreshSoon(); txt(gr, 'A new day: reading your library\u2026', f.small, c.dim, x, y, w, gu(3)); return y + gu(6); }
		const played = this.data.onday.slice(0, [5, 10, 20][detail] || 5), born = this.data.born || [], history = L && (L.playsHere || L.playsLfm);
		if (born.length) y = this.paintBorn(gr, x, y, w, born, [2, 4, 8][detail] || 2) + gu(1);
		if (!played.length) {
			if (born.length) return y + gu(1);
			return history ? (txt(gr, day.getMonth() === 0 && day.getDate() === 1 ? 'Nothing was played on this date in earlier years.' : 'Nothing came out or was played on this date in earlier years.', f.small, c.dim, x, y, w, gu(3)), y + gu(6)) : this.noHistory(gr, x, y, w);
		}
		txt(gr, 'You played', f.small, c.faint, x, y, w, gu(2.5)); y += gu(3);
		played.forEach((a, i) => {
			const yrs = a.years.map(yr => { const n = day.getFullYear() - yr; return n === 1 ? 'a year ago' : `${n} years ago`; });
			this.dayRow(gr, 'onday', i, a, x, y + i * gu(6), w, yrs.slice(0, 2).join(', ') + (yrs.length > 2 ? '\u2026' : ''));
		});
		return y + played.length * gu(6) + gu(3);
	}
	// one line of the block: small cover, title, artist, and how long ago
	dayRow(gr, section, i, a, x, ry, w, right) {
		const c = Theme.c, f = Theme.f, rh = gu(6), hot = this.isHot(section, i), cs = rh - gu(1.5), numW = Math.min(gu(18), Math.floor(w * 0.4)), tx = x + cs + gu(2), tw = w - cs - gu(2);
		if (hot) roundRect(gr, x - gu(1), ry, w + gu(2), rh - px(4), px(8), c.hover);
		drawCover(gr, this.covers.get(a.key) || null, x, ry + px(4), cs);
		this.lines(gr, hot, { x: tx, y: ry, w: tw - numW, h: rh - px(4) }, [[a.album, f.body, c.text, tx, ry + px(3), tw - numW, gu(2.8)], [Names.strip(a.artist), f.small, c.dim, tx, ry + gu(2.5), tw - numW, gu(2.2)]]);
		this.lines(gr, hot, null, [[right, f.small, c.dim, tx + tw - numW, ry, numW, rh - px(4), DT.right | DT_LINE]]);
		this.hits.push({ kind: 'album', section, i, r: { x, y: ry, w, h: rh } });
	}
	paintBorn(gr, x, y, w, born, most) {
		const c = Theme.c, f = Theme.f, all = this.data.bornAll || born.length, big = born.slice(0, most), years = n => (n === 1 ? 'a year ago' : `${n} years ago`);
		txt(gr, 'Released', f.small, c.faint, x, y, w, gu(2.5)); y += gu(3);
		WriteUps.want(big);
		big.forEach((a, i) => {
			const cs = w < gu(40) ? gu(6) : gu(9), tx = x + cs + gu(2), tw = w - cs - gu(2), v = WriteUps.on() ? WriteUps.peek(a) : null, wiki = !!(v && v.text);
			const T = textBlock(gr, wiki ? v.text : WriteUps.own(a) || WriteUps.plays(a) + '.', f.small, tw), n = Math.min(T.lines.length, w > gu(80) ? 4 : 5);
			const h = Math.max(cs, gu(5.2) + n * T.lineH + gu(2.8)) + gu(1), hot = this.isHot('born', i);
			if (hot) roundRect(gr, x - gu(1), y - px(4), w + gu(2), h, px(8), c.hover);
			drawCover(gr, this.covers.get(a.key) || null, x, y, cs);
			txt(gr, a.album || '(no title)', f.body, c.text, tx, y - px(2), tw, gu(2.8));
			txt(gr, [Names.strip(a.artist), a.out.slice(0, 4), years(a.ago)].filter(Boolean).join('  \u00B7  '), f.small, a.ago % 25 === 0 || a.ago % 10 === 0 ? c.accent : c.dim, tx, y + gu(2.4), tw, gu(2.3));
			drawTextBlock(gr, T, f.small, c.dim, tx, y + gu(5.1), tw, n);
			const by = y + gu(5.2) + n * T.lineH, plays = WriteUps.plays(a);
			txt(gr, wiki ? plays + (a.reissue ? `  \u00B7  your pressing, the album is from ${a.reissue}` : '') : WriteUps.own(a) ? plays : '', f.small, c.faint, tx, by, tw - gu(12), gu(2.3));
			if (wiki && v.url) { // before the album's own place: the link wins
				const lw = textW(gr, 'Wikipedia \u2197', f.small), r = { x: tx + tw - lw - px(4), y: by, w: lw + px(4), h: gu(2.3) }, on = this.hot && this.hot.kind === 'wiki' && this.hot.i === i;
				txt(gr, 'Wikipedia \u2197', f.small, on ? c.accent : c.dim, r.x, r.y, r.w, r.h); this.hits.push({ kind: 'wiki', i, url: v.url, r });
			}
			this.hits.push({ kind: 'album', section: 'born', i, r: { x, y: y - px(4), w, h } });
			y += h + gu(0.5);
		});
		const rest = born.slice(most);
		if (!rest.length) return y;
		if (this.bornOpen) rest.forEach((a, i) => { this.dayRow(gr, 'born', most + i, a, x, y, w, `${a.out.slice(0, 4)}  \u00B7  ${years(a.ago)}`); y += gu(6); });
		const s = this.bornOpen ? 'Show fewer' : `And ${(all - most).toLocaleString()} more`, r = { x, y, w: textW(gr, s, f.small) + gu(1), h: gu(2.8) }, on = this.hot && this.hot.kind === 'bornMore';
		txt(gr, s + (this.bornOpen && all > born.length ? `  \u00B7  the first ${born.length} of ${all.toLocaleString()}` : ''), f.small, on ? c.text : c.accent, x, y, w, r.h);
		this.hits.push({ kind: 'bornMore', r });
		return y + gu(3.5);
	}

	// plays per year (or per month for the last twelve), here and on Last.fm
	paintYears(gr, x, y, w, detail = 0) {
		const c = Theme.c, f = Theme.f, L = this.data.listening;
		const bars = detail === 1 ? L.months.map(m => ({ label: HOME_MONTHS[m.m], here: m.here, lfm: m.lfm, tip: `${HOME_MONTHS[m.m]} ${m.y}` }))
			: L.years.slice(-24).map(v => ({ label: String(v.y), here: v.here, lfm: v.lfm, tip: String(v.y) }));
		const total = L.playsHere + L.playsLfm;
		y = this.heading(gr, detail === 1 ? 'Plays, last 12 months' : 'Plays by year', x, y, w,
			total ? `${L.playsHere.toLocaleString()} in foobar2000` + (L.playsLfm ? `  ·  ${L.playsLfm.toLocaleString()} only on Last.fm` : '') + (L.firstPlay ? `  ·  since ${Plays.stamp(L.firstPlay)}` : '') : '');
		if (!total) return this.noHistory(gr, x, y, w);
		const H = gu(14), n = bars.length, gap = gu(0.75), bw = Math.max(px(4), Math.floor((w - (n - 1) * gap) / Math.max(1, n)));
		const max = Math.max(...bars.map(b => b.here + b.lfm), 1);
		bars.forEach((b, i) => {
			const bx = x + i * (bw + gap), hh = Math.round(H * b.here / max), lh = Math.round(H * b.lfm / max);
			roundRect(gr, bx, y, bw, H, px(3), c.line);
			if (lh) roundRect(gr, bx, y + H - hh - lh, bw, lh, px(3), mix(c.accent, c.bg, 0.55));
			if (hh) roundRect(gr, bx, y + H - hh, bw, hh, px(3), c.accent);
			const every = Math.ceil(n / Math.max(1, Math.floor(w / gu(6))));
			if (i % every === 0 || i === n - 1) txt(gr, detail === 1 ? b.label : (n > 8 ? "'" + b.label.slice(2) : b.label), f.small, c.faint, bx - gu(1), y + H + px(4), bw + gu(2), gu(2.5), DT.center | DT_LINE);
		});
		y += H + gu(3);
		roundRect(gr, x, y + px(6), px(10), px(10), px(2), c.accent); txt(gr, 'foobar2000', f.small, c.dim, x + gu(2), y, gu(11), gu(2.5));
		roundRect(gr, x + gu(14), y + px(6), px(10), px(10), px(2), mix(c.accent, c.bg, 0.55)); txt(gr, 'Only on Last.fm', f.small, c.dim, x + gu(16), y, gu(16), gu(2.5));
		return y + gu(5);
	}

	// the latest plays, here and on Last.fm
	paintHistory(gr, x, y, w, detail = 1) {
		const c = Theme.c, f = Theme.f, list = this.data.history.slice(0, [5, 10, 20][detail] || 10);
		y = this.heading(gr, 'Recently played', x, y, w);
		if (!list.length) return this.noHistory(gr, x, y, w);
		const rh = gu(5);
		list.forEach((a, i) => {
			const ry = y + i * rh, hot = this.isHot('history', i);
			if (hot) roundRect(gr, x - gu(1), ry, w + gu(2), rh - px(4), px(8), c.hover);
			const cs = rh - gu(1.2), tw = w - cs - gu(2), timeW = gu(16);
			drawCover(gr, this.covers.get(a.key) || null, x, ry + px(3), cs);
			const tx = x + cs + gu(2);
			this.lines(gr, hot, { x: tx, y: ry, w: tw - timeW, h: rh - px(4) }, [[a.track || a.album, f.body, c.text, tx, ry, tw - timeW, gu(2.6)], [Names.strip(a.trackArtist || a.artist) + '  ·  ' + a.album, f.small, c.dim, tx, ry + gu(2.3), tw - timeW, gu(2.2)]]);
			this.lines(gr, hot, null, [[this.ago(a.t) + (a.src === 'lfm' ? '  ·  Last.fm' : ''), f.small, c.faint, tx + tw - timeW, ry, timeW, rh - px(4), DT.right | DT_LINE]]);
			this.hits.push({ kind: 'album', section: 'history', i, r: { x, y: ry, w, h: rh } });
		});
		return y + list.length * rh + gu(3);
	}

	paintActions(gr, x, y, w) {
		const c = Theme.c, f = Theme.f;
		y = this.heading(gr, 'Start something', x, y, w);
		let cx = x;
		const h = gu(4.5);
		HOME_ACTIONS.forEach(a => {
			let label = a.label;
			if (a.id === 'torip') { if (!DiscogsCollection.data || !DiscogsCollection.data.collection.length) return; const n = Db.getCache('rip.count'); if (n && n.n) label += '  ' + n.n.toLocaleString(); }
			if (a.id === 'unvinyl' && this.data) label += '  ' + this.data.totals.unplayedVinyl.toLocaleString();
			const bw = textW(gr, label, f.body) + gu(7);
			if (cx + bw > x + w) { cx = x; y += h + gu(1); }
			const hot = this.hot && this.hot.kind === 'action' && this.hot.id === a.id;
			roundRect(gr, cx, y, bw, h, px(20), hot ? c.hover : c.raised);
			txt(gr, a.icon, f.icon, c.accent, cx + gu(2), y, gu(2), h, DT.center | DT_LINE);
			txt(gr, label, f.body, c.text, cx + gu(5), y, bw - gu(6), h);
			this.hits.push({ kind: 'action', id: a.id, r: { x: cx, y, w: bw, h } });
			cx += bw + gu(1);
		});
		return y + h + gu(3);
	}

	// how many albums on each medium, with the media pictures (ui/media.js)
	paintMedia(gr, x, y, w, detail = 1) {
		const c = Theme.c, f = Theme.f, d = this.data;
		const order = ['vinyl', 'shellac', 'cd', 'sacd', 'video', 'cassette', 'reel', 'file'], list = order.filter(k => d.media[k]);
		const total = list.reduce((s, k) => s + d.media[k], 0);
		y = this.heading(gr, 'By medium', x, y, w, `${total.toLocaleString()} of ${d.totals.albums.toLocaleString()} albums have a Discogs format`);
		if (!list.length) { txt(gr, 'Tag your albums with Discogs to see what they were issued on.', f.body, c.dim, x, y, w, gu(3)); return y + gu(6); }
		const is = [gu(5), gu(8), gu(12)][detail] || gu(8), cw = Math.max(is + gu(2), gu(14)), per = Math.max(1, Math.floor(w / cw));
		list.forEach((k, i) => {
			const cx = x + (i % per) * cw, cy = y + Math.floor(i / per) * (is + gu(6));
			Media.draw(gr, k, cx + Math.floor((cw - is) / 2), cy, is);
			txt(gr, d.media[k].toLocaleString(), f.bodyBold, c.text, cx, cy + is + px(4), cw, gu(2.8), DT.center | DT_LINE);
			txt(gr, Media.name(k), f.small, c.dim, cx, cy + is + gu(2.8), cw, gu(2.4), DT.center | DT_LINE);
		});
		return y + Math.ceil(list.length / per) * (is + gu(6)) + gu(2);
	}

	paintShelf(gr, x, y, w, detail = 1) {
		const c = Theme.c, f = Theme.f, d = this.data;
		y = this.heading(gr, 'Your Discogs shelf', x, y, w, `${d.totals.withDiscogs.toLocaleString()} of ${d.totals.albums.toLocaleString()} matched to Discogs`);
		const entries = Object.entries(d.formats).sort((a, b) => b[1] - a[1]);
		const max = Math.max(...entries.map(e => e[1]), 1), lw = Math.min(Math.floor(w * 0.4), Math.max(gu(8), ...entries.map(e => textW(gr, e[0], f.small))) + gu(1.5));
		const nw = Math.max(gu(3), ...entries.map(e => textW(gr, e[1].toLocaleString(), f.small))) + px(2), bw = Math.max(gu(4), w - lw - nw - gu(1.5)); // the bars take all the room there is
		entries.forEach(([k, n], i) => {
			const ry = y + i * gu(3), r = { x: x - gu(1), y: ry, w: w + gu(2), h: gu(3) }, hot = this.hot && this.hot.kind === 'shelf' && this.hot.id === k;
			if (hot) roundRect(gr, r.x, r.y, r.w, r.h, px(6), c.hover);
			this.hits.push({ kind: 'shelf', id: k, n, r });
			txt(gr, k, f.small, hot ? c.text : c.dim, x, ry, lw - gu(1), gu(3));
			roundRect(gr, x + lw, ry + gu(1), Math.max(px(3), Math.round(bw * n / max)), px(8), px(4), /^No /.test(k) ? c.line : c.accent);
			txt(gr, n.toLocaleString(), f.small, c.dim, x + lw + bw + gu(1.5), ry, nw, gu(3), DT.right | DT_LINE);
		});
		y += entries.length * gu(3) + gu(2);
		const top = Object.entries(d.countries).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => `${k} ${n.toLocaleString()}`).join('   ·   ');
		if (top && detail >= 1) { txt(gr, 'Countries:   ' + top, f.small, c.faint, x, y, w, gu(3)); y += gu(3); }
		return y + gu(3);
	}

	// your Discogs collection and wantlist: the newest of each, marked when the files are here
	// the wanted records you set a top price for: the cheapest copy now, and how far off it is
	paintWatch(gr, x, y, w, detail = 1) {
		const c = Theme.c, f = Theme.f, all = PriceWatch.sorted();
		if (!all.length) return null;
		const under = all.filter(o => o.s === 'under').length, list = detail === 0 ? all.filter(o => o.s === 'under') : detail === 1 ? all.slice(0, 6) : all, at = PriceWatch.at();
		const can = PriceWatch.can(), note = [`${all.length} watched`, !can ? 'prices are off or need the access token' : at ? 'checked ' + DiscogsCollection.ago(new Date(at).toISOString()) : 'asking Discogs\u2026'].join('  \u00B7  ');
		const bw = textW(gr, 'Edit', f.small) + gu(2.5), id = { kind: 'watchEdit', r: { x: x + w - bw, y, w: bw, h: gu(3) } }, hot = this.sameHit(this.hot, id);
		this.heading(gr, 'Price watch', x, y, w - bw - gu(1), note);
		if (hot) roundRect(gr, id.r.x, id.r.y, id.r.w, id.r.h, px(8), c.hover);
		txt(gr, 'Edit', f.small, c.accent, id.r.x, id.r.y, id.r.w, id.r.h, DT.center | DT_LINE);
		this.hits.push(id);
		y += gu(4);
		if (!list.length) { txt(gr, 'Nothing under your price right now.', f.small, c.dim, x, y, w, gu(3)); return y + gu(5); }
		const gap = gu(1.5), cols = w > gu(120) ? 2 : 1, cw = Math.floor((w - gap * (cols - 1)) / cols), rh = gu(8.5), wide = cw > gu(62);
		list.forEach((o, i) => {
			const { w: e, s, p } = o, X = x + (i % cols) * (cw + gap), Y = y + Math.floor(i / cols) * (rh + gu(1)), hit = { kind: 'watch', i: e.id, r: { x: X, y: Y, w: cw, h: rh } }, on = s === 'under', hot = this.sameHit(this.hot, hit);
			roundRect(gr, X, Y, cw, rh, px(9), on ? (hot ? mix(c.accentSoft, c.text, 0.06) : c.accentSoft) : hot ? c.hover : c.raised);
			this.watchCover(gr, e, X + gu(1), Y + gu(1), rh - gu(2));
			// from the right: your price, the scale (when there is room), the price now; the names get the rest
			const top = 'under ' + DiscogsMarket.money(e.max, e.cur || (p && p.currency)).replace(/\.00$/, ''), right = X + cw - gu(1.5), rw = Math.max(textW(gr, 'See the copies \u2197', f.small), textW(gr, top, f.body)) + px(4);
			txt(gr, top, f.body, c.text, right - rw, Y + gu(1.5), rw, gu(2.8), DT.right | DT_LINE);
			txt(gr, on ? 'See the copies \u2197' : 'your top price', f.small, on ? c.accent : c.faint, right - rw, Y + gu(4.4), rw, gu(2.4), DT.right | DT_LINE);
			let end = right - rw - gu(2);
			if (wide) {
				const sw = gu(20), sx = end - sw, my = Y + Math.floor(rh / 2), at = sx + Math.floor(sw / 2);
				roundRect(gr, sx, my - px(2), sw, px(4), px(2), on ? mix(c.accentSoft, c.text, 0.12) : c.line);
				if (s === 'under' || s === 'over') { const k = Math.max(0.03, Math.min(0.97, p.price / e.max / 2)), d = px(11); roundRect(gr, sx + Math.round(sw * k) - Math.floor(d / 2), my - Math.floor(d / 2), d, d, d / 2, on ? c.accent : c.dim); }
				gr.FillSolidRect(at - 1, my - gu(1), Math.max(2, px(2)), gu(2), c.text);
				end = sx - gu(2);
			}
			const pw = gu(14), tx = X + rh, n = p ? p.n : 0;
			txt(gr, n && p.price ? DiscogsMarket.money(p.price, p.currency) : '\u2014', f.title, on ? c.accent : c.text, end - pw, Y + gu(1.1), pw, gu(3.4));
			txt(gr, s === 'other' ? 'in another currency' : n ? `${n.toLocaleString()} ${n === 1 ? 'copy' : 'copies'}` : p ? 'none for sale' : 'not asked yet', f.small, c.dim, end - pw, Y + gu(4.4), pw, gu(2.4));
			txt(gr, e.title || '?', f.bodyBold, c.text, tx, Y + gu(1.5), end - pw - gu(1) - tx, gu(2.8));
			txt(gr, [e.artist, e.catno].filter(Boolean).join('  \u00B7  '), f.small, c.dim, tx, Y + gu(4.4), end - pw - gu(1) - tx, gu(2.4));
			this.hits.push(hit);
		});
		y += Math.ceil(list.length / cols) * (rh + gu(1));
		const more = all.length - list.length;
		if (more > 0) { txt(gr, `${more} more`, f.small, c.faint, x, y, w, gu(2.5)); y += gu(3); }
		if (this.app.screenId === 'home' && under && !this.seenAsk && PriceWatch.fresh()) { this.seenAsk = true; window.SetTimeout(() => { this.seenAsk = false; if (this.app.screenId === 'home') PriceWatch.markSeen(); }, 1500); }
		return y + gu(2);
	}
	watchCover(gr, e, x, y, s) {
		const k = 'watch:' + e.id, v = this.covers.get(k);
		if (v) { gr.DrawImage(v, x, y, s, s, 0, 0, v.Width, v.Height); return; }
		roundRect(gr, x, y, s, s, px(4), Theme.c.line);
		if (v !== undefined) return;
		this.covers.set(k, null);
		DiscogsCollection.thumb(e).then(img => { if (img) { this.covers.set(k, makeThumb(img, s)); this.app.repaintRect(this.rect); } }, () => { /* no picture */ });
	}
	paintCollection(gr, x, y, w, detail = 1) {
		const c = Theme.c, f = Theme.f, C = DiscogsCollection, cd = C.data;
		y = this.heading(gr, 'Your Discogs collection', x, y, w,
			`${cd.owned.size.toLocaleString()} releases  ·  ${cd.wanted.size.toLocaleString()} wanted  ·  saved ${C.ago(cd.updated)}`);
		const cols = w > px(900) ? 2 : 1, cw = cols === 2 ? Math.floor((w - gu(5)) / 2) : w, rh = gu(5.5), n = [5, 10, 20][detail] || 10;
		const lists = [['Newest in your collection', cd.collection.slice(0, n), 'own'], ['Newest on your wantlist', cd.wants.slice(0, n), 'want']];
		let bottom = y;
		lists.forEach(([title, list, kind], li) => {
			const lx = cols === 2 ? x + li * (cw + gu(5)) : x;
			let ly = cols === 2 ? y : bottom;
			txt(gr, title.toUpperCase(), f.small, c.accent, lx, ly, cw, gu(3));
			ly += gu(3.5);
			if (!list.length) { txt(gr, kind === 'own' ? 'Nothing in your collection yet.' : 'Nothing on your wantlist.', f.small, c.faint, lx, ly, cw, gu(3)); ly += gu(4); }
			list.forEach((e, i) => {
				const here = C.inLibrary(e.id), r = { x: lx, y: ly, w: cw, h: rh - px(4) };
				const hot = this.hot && this.hot.kind === 'disc' && this.hot.list === kind && this.hot.i === i;
				if (hot) roundRect(gr, r.x - gu(1), r.y, r.w + gu(2), r.h, px(8), c.hover);
				const tag = here ? 'In your library' : '', tw = tag ? textW(gr, tag, f.small) + gu(1) : 0;
				txt(gr, `${e.title || '?'}  —  ${Names.strip(e.artist || '')}`, f.body, c.text, r.x, r.y + px(2), r.w - tw, gu(3));
				txt(gr, [Names.strip(e.label || ''), e.catno, e.format, e.year || '', C.date(e.added)].filter(Boolean).join('  ·  '), f.small, c.dim, r.x, r.y + gu(3), r.w - tw, gu(2.5));
				if (tag) txt(gr, tag, f.small, c.accent, r.x + r.w - tw, r.y, tw, r.h, DT.right | DT_LINE);
				this.hits.push({ kind: 'disc', list: kind, i, e, here, r });
				ly += rh;
			});
			bottom = Math.max(bottom, ly);
		});
		return bottom + gu(3);
	}

	isHot(section, i, block) { return this.hot && this.hot.kind === 'album' && this.hot.section === section && this.hot.i === i && this.hot.block === block; }
	hitAt(x, y) { return this.hits.find(h => inRect(x, y, h.r)) || null; }

	// ---------------------------------------------------------------- input
	// the skin scroll bar takes clicks on its strip
	down(x, y) {
		if (!this.sb.down(x, y, this.scroll)) return false;
		if (this.sb.dragging.page) { this.scroll = this.sb.pageValue(this.scroll); this.clamp(); }
		this.app.repaintRect(this.rect);
		return true;
	}
	move(x, y) {
		if (this.sb.dragging) { const v = this.sb.drag(y); if (v !== null && v !== this.scroll) { this.scroll = v; this.app.repaintRect(this.rect); } return; }
		if (this.sb.hover(x, y)) this.app.repaintRect(this.rect);
		const h = this.hitAt(x, y);
		if (!this.sameHit(h, this.hot)) { const was = this.hot; this.hot = h; this.repaintHot(was, h); }
		if (h && h.kind === 'album') {
			const a = this.data[h.section][h.i];
			this.app.tooltip([a.album + ' — ' + Names.strip(a.artist), [Names.strip(a.label), a.catno, a.country, a.format].filter(Boolean).join('  ·  '), h.playR ? 'Click for choices  ·  the round button plays it' : 'Click to play  ·  right-click for more'].join('\n'));
		} else if (h && h.kind === 'edit') this.app.tooltip(h.tip || '');
		else if (h && h.kind === 'customise') this.app.tooltip('Choose what Home shows, in what order, how wide and how much detail');
		else if (h && h.kind === 'shelf') this.app.tooltip(`Show ${h.n === 1 ? 'it' : `these ${h.n.toLocaleString()}`} in the Library`);
		else if (h && h.kind === 'jumpShow') this.app.tooltip('Choose what this block lists');
		else if (h && h.kind === 'watch') this.app.tooltip('See the copies for sale on discogs.com  \u00B7  right-click for more');
		else if (h && h.kind === 'wiki') this.app.tooltip('Read the article on Wikipedia');
		else if (h && h.kind === 'watchEdit') this.app.tooltip('Choose the records to watch and what you would pay');
		else if (h && h.kind === 'disc') this.app.tooltip(h.here ? 'Click to play it' : 'Not in your library. Click to open it on discogs.com');
		else this.app.tooltip('');
	}
	leave() { if (this.hot) { const was = this.hot; this.hot = null; this.repaintHot(was); } }

	sameHit(a, b) {
		if (!a || !b) return !a && !b;
		return a.kind === b.kind && a.i === b.i && a.id === b.id && a.section === b.section && a.list === b.list && a.op === b.op && a.idx === b.idx && a.block === b.block;
	}
	// a hover change redraws only the thing left and the thing entered (found again
	// in the latest hit list, as scrolling moves things)
	repaintHot(...hs) {
		for (const h of hs) {
			if (!h) continue;
			const now = this.hits.find(k => this.sameHit(k, h));
			if (!now) { this.app.repaintRect(this.rect); return; }
			this.app.repaintAround(now.r, this.rect);
		}
	}

	up(x, y) {
		if (this.sb.up()) { this.app.repaintRect(this.rect); return; }
		const h = this.hitAt(x, y);
		if (!h) return;
		if (h.kind === 'album') {
			// Jump back in: the round button plays, the rest of the cover offers choices
			if (h.playR && !inRect(x, y, h.playR)) this.albumMenu(h, x, y);
			else Actions.playAlbum(this.data[h.section][h.i], this.handleFor(h.section, h.i));
		}
		else if (h.kind === 'search') this.app.search(this.searchR);
		else if (h.kind === 'shelf') { this.app.show('library'); const L = this.app.screens.library; L.text = ''; L.typing = false; L.browse('format', h.id); }
		else if (h.kind === 'edit' || h.kind === 'add' || h.kind === 'reset' || h.kind === 'done') this.editOp(h);
		else if (h.kind === 'customise') { this.editing = !this.editing; this.app.repaintRect(this.rect); }
		else if (h.kind === 'jumpShow') {
			const m = new SkinMenu(), cur = this.jumpShow().id;
			JUMP_SHOWS.forEach((o, i) => m.AppendMenuItem(o.id === cur ? 0x8 : 0, i + 1, o.name));
			m.Track(h.r.x, h.r.y + h.r.h, id => { if (id > 0) { Settings.set('home.jumpShow', JUMP_SHOWS[id - 1].id); this.loadCovers(); this.app.repaintRect(this.rect); } });
		}
		else if (h.kind === 'wiki') { try { utils.Run(h.url); } catch (e) { log('could not open the article:', e.message); } }
		else if (h.kind === 'bornMore') { this.bornOpen = !this.bornOpen; this.loadCovers(); this.app.repaintRect(this.rect); }
		else if (h.kind === 'watch') PriceWatch.see(h.i);
		else if (h.kind === 'watchEdit') this.app.openPanel('watch');
		else if (h.kind === 'disc') { if (h.here) Actions.playAlbum({ rid: h.e.id }); else Actions.openDiscogs('release', h.e.id); }
		else this.action(h.id);
	}

	// On Home, letters and numbers go to the search instead of switching screens.
	key(vkey) {
		if (utils.IsKeyPressed(0x11) || utils.IsKeyPressed(0x12)) return false;
		return (vkey >= 0x30 && vkey <= 0x39) || (vkey >= 0x41 && vkey <= 0x5A);
	}
	char(code) {
		if (code <= 32 || utils.IsKeyPressed(0x11)) return;
		this.app.search(this.searchR);
		this.app.palette.char(code);
	}

	rup(x, y) {
		const h = this.hitAt(x, y);
		if (h && (h.kind === 'watch' || (h.kind === 'disc' && h.list === 'want'))) {
			const m = new SkinMenu(), rid = h.kind === 'watch' ? h.i : String(h.e.id), w = PriceWatch.get(rid);
			m.AppendMenuItem(0, 1, w ? 'Change your top price\u2026' : 'Watch the price\u2026');
			if (w) m.AppendMenuItem(0, 2, 'Stop watching');
			m.AppendMenuSeparator();
			m.AppendMenuItem(0, 3, 'Copies for sale \u2197');
			m.AppendMenuItem(0, 4, 'Release on Discogs \u2197');
			m.Track(x, y, id => { if (id === 1) this.app.openPanel('watch', rid); else if (id === 2) PriceWatch.set(rid, 0); else if (id === 3) PriceWatch.see(rid); else if (id === 4) Actions.openDiscogs('release', rid); });
			return true;
		}
		if (!h || h.kind !== 'album') {
			const m = new SkinMenu();
			m.AppendMenuItem(0, 1, this.editing ? 'Done customising' : 'Customise Home…');
			m.AppendMenuItem(0, 2, 'Start Home again (the original blocks)');
			m.Track(x, y, id => { if (id === 1) { this.editing = !this.editing; this.app.repaintRect(this.rect); } if (id === 2) { Settings.set('home.layout', null); this.app.repaintRect(this.rect); } });
			return true;
		}
		this.albumMenu(h, x, y);
		return true;
	}

	// What you can do with an album on Home
	albumMenu(h, x, y) {
		const a = this.data[h.section][h.i], hd = this.handleFor(h.section, h.i), items = () => Actions.albumItems(a, hd);
		const artist = Names.strip(a.artist), m = new SkinMenu();
		m.AppendMenuItem(0, 1, 'Play');
		m.AppendMenuItem(0, 2, 'Play next (add to the playback queue)');
		m.AppendMenuItem(0, 3, 'Add to the current playlist');
		m.AppendMenuItem(0, 4, 'Open in a new playlist');
		m.AppendMenuSeparator();
		m.AppendMenuItem(hd ? 0 : 1, 5, 'Show in Details');
		if (artist) m.AppendMenuItem(0, 6, `About ${artist}`);
		m.AppendMenuItem(a.rid ? 0 : 1, 7, 'Release on Discogs \u2197');
		if (Discogger.installed()) m.AppendMenuItem(0, 8, a.rid ? 'Tag with Discogs…' : 'Find on Discogs and tag…');
		appendNativeCommands(m, items);
		m.Track(x, y, id => {
			if (id === 1) Actions.playAlbum(a, hd);
			else if (id === 2) { const it = items(); if (it) for (let i = 0; i < it.Count; i++) plman.AddItemToPlaybackQueue(it[i]); }
			else if (id === 3) Actions.queueAlbum(a, hd);
			else if (id === 4) { const it = items(); if (it && it.Count) { const pl = plman.CreatePlaylist(plman.PlaylistCount, a.album || 'Album'); plman.InsertPlaylistItems(pl, 0, it); plman.ActivePlaylist = pl; this.app.show('playlist'); } }
			else if (id === 5) { this.app.show('details'); const d = this.app.screens.details; if (d && d.showItem) d.showItem(hd); }
			else if (id === 6) showBiography(a.artist, hd);
			else if (id === 7) Actions.openDiscogs('release', a.rid);
			else if (id === 8) Discogger.tag(items());
		});
	}

	// one page (less a little, to keep your place) in turns of the wheel
	pageSteps() { return this.rect ? Math.max(1, (this.rect.h - gu(5)) / gu(8)) : 1; }
	wheel(step) {
		const clamp = v => { const o = this.scroll; this.scroll = v; this.clamp(); v = this.scroll; this.scroll = o; return v; };
		Glide.by(this, 'scroll', -step * gu(8), clamp, () => this.app.repaintRect(this.rect));
	}

	action(id) {
		if (id === 'library') { this.app.show('library'); return; }
		if (id === 'torip') { this.app.show('library'); this.app.screens.library.setMode('rip'); return; }
		if (id === 'add') { fb.AddFiles(); return; }
		if (id === 'random') {
			const lib = fb.GetLibraryItems();
			if (!lib.Count) return;
			const h = lib[Math.floor(Math.random() * lib.Count)];
			const [artist, album, rid] = fb.TitleFormat('%album artist%$char(1)%album%$char(1)%discogs_release_id%').EvalWithMetadb(h).split('\u0001');
			Actions.playAlbum({ artist, album, rid }, h);
			return;
		}
		const sf = SAVED_FILTERS[id];
		if (sf) {
			let pl = plman.FindPlaylist(sf.name);
			if (pl < 0) {
				pl = plman.CreateAutoPlaylist(plman.PlaylistCount, sf.name, sf.query, '%album artist% %date% %album% %discnumber% %tracknumber%', 0);
			}
			if (pl >= 0) { plman.ActivePlaylist = pl; this.app.show('playlist'); }
		}
	}

	libraryChanged() {
		if (!this.handles) { // first read not done yet: it will see the whole library anyway
			if (!this.loading && fb.IsLibraryInitialised && fb.IsLibraryInitialised()) this.refresh();
			return;
		}
		if (this.app.screenId === 'home') this.refreshSoon(); else this.stale = true;
	}
}

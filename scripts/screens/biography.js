'use strict';
// Biography screen: everything known about one artist, from the Discogs tags
// foo_discogger wrote and from your own library. Nothing is fetched online.
//
// Left: the artist picture (artist art if the files have it, else a mosaic
// of their covers) and buttons. Right, scrolling: name, real name, numbers,
// the Discogs profile, cards (also known as, members / member of, labels,
// links), then their releases in your library, releases they appear on,
// releases that credit them, and their most played tracks.
//
// The artist is the playing track's album artist, else the selected track's,
// unless one was picked elsewhere (Library, Details, a member link).

const BIO_FIELDS = [
	['albumArtist', '%album artist%'], ['artist', '%artist%'], ['album', '%album%'], ['rid', '%discogs_release_id%'],
	['mid', '%discogs_master_release_id%'], ['year', TAG.YEAR], ['sort', TAG.DATE_SORT], ['label', '%discogs_label%'],
	['catno', '%discogs_catalog%'], ['format', '%discogs_format%'], ['plays', 'PLAYS'], ['title', '%title%'],
	['secs', '%length_seconds%'], ['styles', '$meta_sep(style,$char(3))'], ['genres', '$meta_sep(genre,$char(3))'],
	['profile', '$meta_sep(discogs_artist_profile,$crlf())'], ['realname', '%discogs_artist_realname%'],
	['aliases', '%discogs_artists_aliases%'], ['groups', '%discogs_artists_ingroups%'], ['members', '%discogs_artists_members%'],
	['urls', '%discogs_artists_urls%'], ['variations', '$if2(%discogs_artists_all_name_variations%,%discogs_artist_name_variations%)'],
	['aid', '%discogs_artist_id%'], ['credits', '%discogs_release_credits%'], ['trackCredits', '%discogs_track_credits%'],
];
const BIO_COVER = 18; // grid units

class BiographyScreen {
	constructor(app) {
		this.app = app; this.rect = null; this.d = null; this.name = ''; this.pinned = null; this.follow = true;
		this.scroll = 0; this.contentH = 0; this.sb = new SkinScroll(); this.hits = []; this.hot = ''; this.profileOpen = false;
		this.image = null; this.imageKey = ''; this.covers = new ImageCache(16); this.pending = new Set();
	}

	layout(x, y, w, h) {
		this.rect = { x, y, w, h };
		const side = Math.min(gu(40), Math.floor(w * 0.3));
		this.wide = w > px(860);
		this.picR = this.wide ? { x: x + gu(3), y: y + gu(3), w: side, h: side } : null;
		const bx = this.wide ? this.picR.x + side + gu(4) : x + gu(3);
		this.bodyR = { x: bx, y, w: x + w - bx - gu(4), h };
	}

	onShow() { this.pick(); }

	// ------------------------------------------------------------ which artist
	showArtist(name, h) {
		if (!name) return;
		this.pinned = { name, h: h || null };
		this.follow = false;
		this.app.show('biography');
		this.pick(true);
	}

	currentTrack() {
		let h = this.follow ? fb.GetNowPlaying() : null;
		if (!h && plman.ActivePlaylist >= 0) {
			const i = plman.GetPlaylistFocusItemIndex(plman.ActivePlaylist);
			if (i >= 0) h = plman.GetPlaylistItems(plman.ActivePlaylist)[i];
		}
		return h;
	}

	pick(force) {
		let name = '', h = null;
		if (this.pinned) ({ name, h } = this.pinned);
		else {
			h = this.currentTrack();
			if (h) {
				const v = fb.TitleFormat('%album artist%$char(1)%artist%').EvalWithMetadb(h).split('\u0001');
				name = /^various( artists)?$/i.test(v[0]) ? v[1] : v[0];
			}
		}
		if (!name || name === '?') { const had = this.d || this.name; this.d = null; this.name = ''; if (had) this.app.repaintRect(this.rect); return; } // (painting asks too)
		if (!force && name === this.name && this.d) return;
		this.name = name; this.scroll = 0; this.profileOpen = false;
		this.load(name, h);
		this.app.repaintRect(this.rect);
	}

	// ------------------------------------------------------------ data
	load(name, h0) {
		const t0 = Date.now(), q = Actions.q(name), lib = fb.GetLibraryItems();
		const pc = Settings.get('stats.playCount');
		const tf = fb.TitleFormat(BIO_FIELDS.map(f => (f[1] === 'PLAYS' ? pc : f[1])).join('$char(1)'));
		const read = items => (items && items.Count ? tf.EvalWithMetadbs(items) : []).map(row => {
			const v = row.split('\u0001'), o = {};
			BIO_FIELDS.forEach((f, i) => { o[f[0]] = v[i] === '?' ? '' : v[i]; });
			o.plays = parseInt(o.plays, 10) || 0; o.secs = parseFloat(o.secs) || 0;
			return o;
		});
		let own = null, credited = null;
		// every way the tags write this artist ("Name", "Name (2)") when it is the same one
		const vq = Names.variants('artist', name).map(n => `"album artist" IS ${Actions.q(n)} OR artist IS ${Actions.q(n)}`).join(' OR ');
		try { own = fb.GetQueryItems(lib, vq); } catch (e) { log('biography query failed:', e.message); }
		try { credited = fb.GetQueryItems(lib, `discogs_release_credits HAS ${q} OR discogs_track_credits HAS ${q}`); } catch (e) { /* ignore */ }
		const rows = read(own), crows = read(credited);
		const lower = Names.strip(name).toLowerCase(), same = s => Names.strip(s).toLowerCase() === lower;

		// releases (album artist is this artist) and appearances (track artist only)
		const albums = new Map(), appears = new Map(), tracks = [];
		const albumOf = (map, r, i, list) => {
			const key = r.albumArtist + '\u0002' + r.album + '\u0002' + r.rid;
			let a = map.get(key);
			if (!a) {
				a = { key, artist: r.albumArtist, album: r.album, rid: r.rid, mid: r.mid, year: r.year, sort: r.sort, label: r.label,
					catno: r.catno, format: r.format, plays: 0, tracks: 0, h: list[i] };
				map.set(key, a);
			}
			a.plays += r.plays; a.tracks++;
			return a;
		};
		const count = (m, v) => { if (v) m.set(v, (m.get(v) || 0) + 1); };
		const labels = new Map(), styles = new Map(), fieldVotes = {};
		const vote = (k, v) => { if (!v) return; const m = fieldVotes[k] || (fieldVotes[k] = new Map()); m.set(v, (m.get(v) || 0) + 1); };
		rows.forEach((r, i) => {
			const mine = same(r.albumArtist);
			const a = albumOf(mine ? albums : appears, r, i, own);
			if (a.tracks === 1) { count(labels, r.label); for (const s of (r.styles || r.genres).split(/\u0003|,\s+(?=[A-Z])/)) count(styles, s.trim()); } // styles never contain commas
			tracks.push({ title: r.title, album: r.album, plays: r.plays, secs: r.secs, h: own[i], a });
			if (mine) for (const k of ['profile', 'realname', 'aliases', 'groups', 'members', 'urls', 'variations', 'aid']) vote(k, r[k]);
		});
		const best = k => { const m = fieldVotes[k]; if (!m) return ''; let bv = '', bn = 0; for (const [v, n] of m) if (n > bn) { bv = v; bn = n; } return bv; };

		// credited on: releases whose credits name this artist, with the roles
		const creditMap = new Map();
		crows.forEach((r, i) => {
			if (same(r.albumArtist)) return;
			const key = r.albumArtist + '\u0002' + r.album + '\u0002' + r.rid;
			let c = creditMap.get(key);
			if (!c) { c = { key, artist: r.albumArtist, album: r.album, rid: r.rid, year: r.year, sort: r.sort, catno: r.catno, roles: new Set(), h: credited[i] }; creditMap.set(key, c); }
			for (const [role, names] of parseCredits(r.credits + (r.trackCredits ? ', ' + r.trackCredits : '')))
				if (names.some(same)) c.roles.add(role);
		});

		const bySort = (x, y) => (x.sort || '9999') < (y.sort || '9999') ? -1 : (x.sort || '9999') > (y.sort || '9999') ? 1 : 0;
		const releases = [...albums.values()].sort(bySort);
		const years = releases.concat([...appears.values()]).map(a => a.year).filter(y => /^\d{4}$/.test(y)).sort();
		const d = {
			name, h: h0 || (own && own.Count ? own[0] : null),
			releases, appears: [...appears.values()].sort(bySort),
			credited: [...creditMap.values()].filter(c => c.roles.size).sort(bySort),
			top: tracks.filter(t => t.plays > 0).sort((x, y) => y.plays - x.plays).slice(0, 8),
			plays: tracks.reduce((s, t) => s + t.plays, 0), trackCount: tracks.length,
			span: years.length ? (years[0] === years[years.length - 1] ? years[0] : `${years[0]}–${years[years.length - 1]}`) : '',
			labels: [...labels].sort((x, y) => y[1] - x[1]), styles: [...styles].sort((x, y) => y[1] - x[1]).map(s => s[0]).slice(0, 8),
			profile: cleanDiscogsMarkup(best('profile')), realname: best('realname'), aid: best('aid'),
			aliases: splitDiscogsList(best('aliases')), groups: splitDiscogsList(best('groups')), members: splitDiscogsList(best('members')),
			urls: splitDiscogsList(best('urls')).filter(u => /^https?:\/\//i.test(u)),
			variations: splitDiscogsList(best('variations')).map(v => Names.strip(v)).filter(v => !same(v)),
		};
		// which names (members, groups, aliases) have music in the library, so they can be links
		const names = [...new Set(d.members.concat(d.groups, d.aliases))];
		d.known = new Set();
		for (const n of names) {
			try { if (fb.GetQueryItems(lib, `"album artist" IS ${Actions.q(n)} OR artist IS ${Actions.q(n)}`).Count) d.known.add(n); } catch (e) { /* ignore */ }
		}
		this.d = d;
		this.loadImage();
		log(`biography: ${releases.length} releases, ${d.appears.length} appearances, ${d.credited.length} credits, ${tracks.length} tracks in ${Date.now() - t0} ms`);
	}

	// artist art from the files if there is any, else a mosaic of their covers
	loadImage() {
		const d = this.d, key = d.name;
		this.image = null; this.imageKey = key;
		const size = this.picR ? this.picR.w : gu(32);
		const src = d.releases.length ? d.releases : d.appears;
		const first = (src[0] && src[0].h) || d.h;
		if (!first) return;
		utils.GetAlbumArtAsyncV2(window.ID, first, 4, false).then(res => { // 4 = artist picture
			if (this.imageKey !== key) return;
			if (res && res.image) { this.image = makeThumb(res.image, size); this.app.repaintRect(this.rect); return; }
			const picks = src.filter(a => a.h).slice(0, 4);
			Promise.all(picks.map(a => utils.GetAlbumArtAsyncV2(window.ID, a.h, 0, false).catch(() => null))).then(list => {
				if (this.imageKey !== key) return;
				const imgs = list.filter(r => r && r.image).map(r => r.image);
				if (!imgs.length) return;
				const out = gdi.CreateImage(size, size), g = out.GetGraphics();
				g.SetInterpolationMode(7);
				const n = imgs.length >= 4 ? 2 : 1, cell = Math.ceil(size / n);
				for (let i = 0; i < n * n; i++) {
					const img = imgs[i % imgs.length], s = Math.min(img.Width, img.Height);
					g.DrawImage(img, (i % n) * cell, Math.floor(i / n) * cell, cell, cell, (img.Width - s) / 2, (img.Height - s) / 2, s, s);
				}
				out.ReleaseGraphics(g);
				this.image = out;
				this.app.repaintRect(this.rect);
			});
		}).catch(() => {});
	}

	cover(a) {
		const size = gu(BIO_COVER), k = a.key + '|' + size;
		const v = this.covers.get(k);
		if (v !== undefined) return v;
		const disk = CoverDisk.loadNow(a.key, size);
		if (disk) { this.covers.set(k, disk); return disk; }
		if (a.h && !this.pending.has(k)) {
			this.pending.add(k);
			utils.GetAlbumArtAsyncV2(window.ID, a.h, 0, false).then(res => {
				const thumb = res && res.image ? makeThumb(res.image, size) : null;
				this.covers.set(k, thumb);
				if (thumb) CoverDisk.save(a.key, size, thumb);
				this.pending.delete(k);
				this.app.repaintRect(this.rect);
			}).catch(() => { this.covers.set(k, null); this.pending.delete(k); });
		}
		return null;
	}

	// ------------------------------------------------------------ actions
	playRelease(a) { Actions.playAlbum({ rid: a.rid, artist: a.artist, album: a.album }, a.h); }
	detailsOf(a) {
		const items = Actions.albumItems({ rid: a.rid, artist: a.artist, album: a.album }, a.h);
		const h = items && items.Count ? items[0] : a.h;
		this.app.show('details');
		const det = this.app.screens.details;
		if (det && det.showItem && h) det.showItem(h);
	}
	playEverything() {
		const lib = this.app.screens.library;
		const list = this.d.releases.concat(this.d.appears);
		if (lib && lib.itemsFor) { const items = lib.itemsFor(list); if (items) Actions.playItems(items); return; }
		for (const a of list.slice(0, 1)) this.playRelease(a);
	}
	playTrack(t) {
		const items = Actions.albumItems({ rid: t.a.rid, artist: t.a.artist, album: t.a.album }, t.h);
		if (!items || !items.Count) return;
		Actions.playItems(items);
		const pl = plman.ActivePlaylist, n = items.Count;
		for (let i = 0; i < n; i++) if (items[i].RawPath === t.h.RawPath && items[i].SubSong === t.h.SubSong) { plman.ExecutePlaylistDefaultAction(pl, i); break; }
	}

	// ------------------------------------------------------------ paint
	hit(id, r, o) { this.hits.push(Object.assign({ id, r }, o)); }

	button(gr, id, label, x, y, w, run, tip) {
		const c = Theme.c, h = gu(4);
		roundRect(gr, x, y, w, h, px(8), this.hot === id ? c.hover : c.raised);
		txt(gr, label, Theme.f.small, c.text, x + gu(2), y, w - gu(4), h);
		this.hit(id, { x, y, w, h }, { run, tip: tip || '' });
	}

	heading(gr, text, x, y, w, note) {
		const c = Theme.c, f = Theme.f;
		txt(gr, text.toUpperCase(), f.small, c.accent, x, y, w, gu(3));
		if (note) txt(gr, note, f.small, c.faint, x, y, w, gu(3), DT.right | DT_LINE);
		gr.FillSolidRect(x, y + gu(3), w, 1, c.line);
		return y + gu(4);
	}

	paint(gr) {
		if (!this.d && !this.name) this.pick();
		const c = Theme.c, f = Theme.f, r = this.rect, d = this.d;
		gr.SetTextRenderingHint(5);
		this.hits = [];
		if (!d) {
			txt(gr, 'Play something, or pick a track in a playlist, to read about the artist here.', f.body, c.dim, r.x, r.y + Math.floor(r.h / 2) - gu(2), r.w, gu(4), DT.center | DT_LINE);
			return;
		}
		if (this.picR) this.paintSide(gr);
		const b = this.bodyR;
		gr.PushClip(b.x, r.y, b.w + gu(2), r.h);
		let y = r.y + gu(3) - this.scroll;

		// name block
		const nf = gdi.Font(f.title.Name, px(30), 1), nm = Names.strip(d.name), nw = Math.min(b.w - gu(6), textW(gr, nm, nf));
		txt(gr, nm, nf, c.text, b.x, y, nw + px(4), gu(5));
		// the heart: click to love this artist (Labels and artists you love), or to stop
		const loved = !!LovedLabels.artist(d.name, d.aid), hx = b.x + nw + gu(2);
		const cap = inkOf('H', nf, gu(5)), hr = { x: hx - gu(1), y: Math.round(y + cap.top + cap.h / 2 - gu(2)), w: gu(4), h: gu(4) };
		if (this.hot === 'heart') roundRect(gr, hr.x, hr.y, hr.w, hr.h, px(8), c.hover);
		drawHeart(gr, nf, hx, y, gu(5), loved ? c.accent : this.hot === 'heart' ? c.text : c.dim, gu(2), loved ? '\uEB52' : '\uEB51');
		this.hit('heart', hr, { run: () => LovedLabels.toggleArtist(d.name, d.aid), tip: loved ? 'An artist you love. Click to take them off your list' : 'Love this artist: their releases get a banner in the Playlist' });
		y += gu(5);
		if (d.realname && d.realname.toLowerCase() !== d.name.toLowerCase()) { txt(gr, 'Real name: ' + d.realname, f.body, c.dim, b.x, y, b.w, gu(3)); y += gu(3); }
		const summary = [
			d.releases.length ? `${d.releases.length} release${d.releases.length === 1 ? '' : 's'} in your library` : 'No releases of their own in your library',
			d.appears.length ? `appears on ${d.appears.length}` : '', d.credited.length ? `credited on ${d.credited.length}` : '',
			d.span, d.plays ? `${d.plays.toLocaleString()} plays` : '',
		].filter(Boolean).join('  ·  ');
		txt(gr, summary, f.small, c.faint, b.x, y + px(2), b.w, gu(3));
		y += gu(4);
		if (d.styles.length) y = this.chips(gr, b.x, y, b.w, d.styles.map(s => ({ text: s }))) + gu(1);

		// profile
		if (d.profile) {
			y = this.heading(gr, 'Profile', b.x, y + gu(1), b.w, 'from Discogs');
			const text = textBlock(gr, d.profile, f.body, b.w), most = 7;
			y += drawTextBlock(gr, text, f.body, c.text, b.x, y, b.w, this.profileOpen ? undefined : most) + gu(1);
			if (text.lines.length > most) {
				this.button(gr, 'profile', this.profileOpen ? 'Show less' : 'Read the whole profile', b.x, y, gu(22), () => { this.profileOpen = !this.profileOpen; this.app.repaintRect(this.rect); });
				y += gu(5);
			}
			y += gu(1);
		}

		// cards: as many per row as fit, each as tall as its content
		const cards = [];
		const nameItem = n => ({ text: Names.strip(n), run: d.known.has(n) ? () => this.showArtist(n) : null, tip: d.known.has(n) ? `Read about ${n}` : '' });
		if (d.aliases.length || d.variations.length) cards.push({ title: 'Also known as', items: d.aliases.map(nameItem).concat(d.variations.slice(0, 6).map(v => ({ text: v, dim: true }))) });
		if (d.members.length) cards.push({ title: 'Members', items: d.members.map(nameItem) });
		if (d.groups.length) cards.push({ title: 'Member of', items: d.groups.map(nameItem) });
		if (d.labels.length) cards.push({ title: 'Labels', items: d.labels.slice(0, 8).map(([l, n]) => ({ text: Names.strip(l), count: n, run: () => { this.app.show('library'); this.app.screens.library.browse('label', l); }, tip: `Browse ${l} in the Library` })) });
		if (d.urls.length) cards.push({ title: 'Links', items: d.urls.slice(0, 8).map(u => ({ text: u.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, ''), run: () => { try { utils.Run(u); } catch (e) { log('could not open link:', e.message); } }, tip: u })) });
		if (cards.length) y = this.paintCards(gr, cards, b.x, y, b.w) + gu(1);

		// releases, appearances
		y = this.grid(gr, 'Releases in your library', d.releases, b.x, y, b.w, `${d.releases.length}`);
		if (d.appears.length) y = this.grid(gr, 'Appears on', d.appears, b.x, y, b.w, `${d.appears.length}`);

		// credited on
		if (d.credited.length) {
			y = this.heading(gr, 'Credited on', b.x, y, b.w, `${d.credited.length}`);
			const rh = gu(3) + px(4);
			for (const cr of d.credited) {
				const id = 'c:' + cr.key, hot = this.hot === id;
				if (hot) roundRect(gr, b.x, y, b.w, rh, px(6), c.hover);
				txt(gr, cr.year, f.small, c.faint, b.x + gu(1), y, gu(5), rh);
				const roles = [...cr.roles].join(', ');
				const rw = Math.min(Math.floor(b.w * 0.35), textW(gr, roles, f.small) + gu(2));
				txt(gr, `${cr.album}  ·  ${cr.artist}`, f.body, c.text, b.x + gu(6), y, b.w - gu(7) - rw, rh);
				txt(gr, roles, f.small, c.accent, b.x + b.w - rw, y, rw - gu(1), rh, DT.right | DT_LINE);
				this.hit(id, { x: b.x, y, w: b.w, h: rh }, { run: () => this.detailsOf(cr), tip: [cr.catno, 'Click for Details'].filter(Boolean).join('  ·  ') });
				y += rh;
			}
			y += gu(2);
		}

		// most played tracks
		if (d.top.length) {
			y = this.heading(gr, 'Most played', b.x, y, b.w, `${d.trackCount.toLocaleString()} tracks in your library`);
			const rh = gu(3) + px(4), max = d.top[0].plays;
			d.top.forEach((t, i) => {
				const id = 't:' + i, hot = this.hot === id;
				if (hot) roundRect(gr, b.x, y, b.w, rh, px(6), c.hover);
				txt(gr, String(i + 1), f.small, c.faint, b.x, y, gu(3), rh, DT.right | DT_LINE);
				txt(gr, t.title, f.body, c.text, b.x + gu(4), y, Math.floor(b.w * 0.45), rh);
				txt(gr, t.album, f.small, c.dim, b.x + gu(5) + Math.floor(b.w * 0.45), y, Math.floor(b.w * 0.3), rh);
				const bw = gu(9), bx = b.x + b.w - gu(20), by = y + Math.floor(rh / 2) - px(1);
				roundRect(gr, bx, by, bw, px(3), px(2), c.line);
				roundRect(gr, bx, by, Math.max(px(3), Math.round(bw * t.plays / max)), px(3), px(2), c.accent);
				txt(gr, t.plays.toLocaleString(), f.small, c.faint, bx + bw, y, gu(5), rh, DT.right | DT_LINE);
				txt(gr, fmtTime(t.secs), f.small, c.dim, b.x + b.w - gu(5), y, gu(5), rh, DT.right | DT_LINE);
				this.hit(id, { x: b.x, y, w: b.w, h: rh }, { dbl: () => this.playTrack(t), tip: 'Double-click to play' });
				y += rh;
			});
			y += gu(2);
		}
		y += gu(3);
		gr.PopClip();

		this.contentH = y + this.scroll - r.y;
		const maxScroll = Math.max(0, this.contentH - r.h);
		if (this.scroll > maxScroll) { this.scroll = maxScroll; this.app.repaintRect(this.rect); return; }
		this.sb.paint(gr, r, this.scroll, this.contentH);
	}

	paintSide(gr) {
		const c = Theme.c, f = Theme.f, p = this.picR, d = this.d;
		if (this.image) gr.DrawImage(this.image, p.x, p.y, p.w, p.h, 0, 0, this.image.Width, this.image.Height);
		else {
			roundRect(gr, p.x, p.y, p.w, p.h, px(6), c.raised);
			txt(gr, ICON.biography, gdi.Font(f.iconBig.Name, px(48), 0), c.faint, p.x, p.y, p.w, p.h, DT.center | DT_LINE);
		}
		let y = p.y + p.h + gu(2);
		this.button(gr, 'follow', this.pinned ? 'Back to the playing artist' : this.follow ? 'Following what plays' : 'Showing the selected track',
			p.x, y, p.w, () => { const was = !!this.pinned; this.pinned = null; this.follow = was ? true : !this.follow; this.pick(true); },
			this.pinned ? 'Show the artist of the playing track again' : this.follow ? 'Click to show the artist of the selected playlist track' : 'Click to follow the playing track');
		y += gu(5);
		if (d.aid) { this.button(gr, 'discogs', 'Artist on discogs.com  \u2197', p.x, y, p.w, () => Actions.openDiscogs('artist', d.aid), `Discogs artist ${d.aid}`); y += gu(5); }
		if (d.releases.length || d.appears.length) { this.button(gr, 'playall', 'Play everything, oldest first', p.x, y, p.w, () => this.playEverything(), 'All their releases and appearances, in release order'); y += gu(5); }
		if (d.releases.length) this.button(gr, 'library', 'Browse in the Library', p.x, y, p.w, () => { this.app.show('library'); this.app.screens.library.browse('artist', Names.show('artist', d.name, d.aid)); });
	}

	paintCards(gr, cards, x, y, w) {
		const c = Theme.c, f = Theme.f, gap = gu(2), rh = gu(3);
		const cols = Math.max(1, Math.min(cards.length, Math.floor((w + gap) / (gu(28) + gap))));
		const cw = Math.floor((w - gap * (cols - 1)) / cols), colY = new Array(cols).fill(y);
		for (const card of cards) {
			let k = 0;
			for (let j = 1; j < cols; j++) if (colY[j] < colY[k] - 1) k = j;
			const cx = x + k * (cw + gap), cy = colY[k], h = gu(5) + card.items.length * rh + gu(1);
			roundRect(gr, cx, cy, cw, h, px(10), c.raised);
			txt(gr, card.title, f.bodyBold, c.text, cx + gu(2), cy + gu(1), cw - gu(4), gu(3));
			let ry = cy + gu(4) + px(4);
			card.items.forEach((it, i) => {
				const id = 'k:' + card.title + i, hot = this.hot === id;
				const cntW = it.count ? textW(gr, String(it.count), f.small) + gu(1) : 0;
				txt(gr, it.text + (it.run && card.title !== 'Labels' && card.title !== 'Links' ? '  \u2192' : card.title === 'Links' ? '  \u2197' : ''), f.small,
					it.run ? (hot ? c.text : c.accent) : it.dim ? c.faint : c.text, cx + gu(2), ry, cw - gu(4) - cntW, rh);
				if (it.count) txt(gr, String(it.count), f.small, c.faint, cx + gu(2), ry, cw - gu(4), rh, DT.right | DT_LINE);
				if (it.run) this.hit(id, { x: cx + gu(2), y: ry, w: cw - gu(4), h: rh }, { run: it.run, tip: it.tip || '' });
				ry += rh;
			});
			colY[k] += h + gap;
		}
		return Math.max(...colY) - gap + gu(1);
	}

	grid(gr, title, list, x, y, w, note) {
		const c = Theme.c, f = Theme.f;
		y = this.heading(gr, title, x, y, w, note);
		if (!list.length) { txt(gr, 'None in your library yet.', f.small, c.faint, x, y, w, gu(3)); return y + gu(5); }
		const cs = gu(BIO_COVER), minGap = gu(2), cols = Math.max(1, Math.floor((w + minGap) / (cs + minGap)));
		const gapX = cols > 1 ? Math.min(gu(4), Math.floor((w - cols * cs) / (cols - 1))) : 0, rh = cs + gu(9);
		list.forEach((a, i) => {
			const cx = x + (i % cols) * (cs + gapX), cy = y + Math.floor(i / cols) * rh;
			if (cy + rh < this.rect.y || cy > this.rect.y + this.rect.h) return; // off screen
			const id = 'g:' + title + a.key, hot = this.hot === id || this.hot === 'p:' + a.key;
			if (hot) roundRect(gr, cx - gu(1), cy - gu(1), cs + gu(2), rh - gu(1), px(10), c.hover);
			drawCover(gr, this.cover(a), cx, cy, cs);
			txt(gr, a.album || 'Untitled', f.bodyBold, c.text, cx, cy + cs + gu(1), cs, gu(2.6));
			txt(gr, title === 'Appears on' ? a.artist : [a.year, a.catno].filter(Boolean).join('  ·  '), f.small, c.dim, cx, cy + cs + gu(3.6), cs, gu(2.3));
			txt(gr, title === 'Appears on' ? [a.year, a.label].filter(Boolean).join('  ·  ') : a.label, f.small, c.faint, cx, cy + cs + gu(5.9), cs, gu(2.3));
			this.hit(id, { x: cx, y: cy, w: cs, h: rh - gu(2) }, { run: () => this.detailsOf(a), tip: 'Click for Details; the round button plays' });
			if (hot) {
				const bsz = gu(4.5), pr = { x: cx + cs - bsz - gu(1), y: cy + cs - bsz - gu(1), w: bsz, h: bsz };
				gr.SetSmoothingMode(4);
				gr.FillEllipse(pr.x, pr.y, bsz, bsz, this.hot === 'p:' + a.key ? mix(c.accent, c.text, 0.15) : c.accent);
				gr.SetSmoothingMode(0);
				drawPlayPause(gr, pr, false, c.onAccent);
				this.hit('p:' + a.key, pr, { run: () => this.playRelease(a), tip: 'Play' });
			}
		});
		return y + Math.ceil(list.length / cols) * rh + gu(1);
	}

	chips(gr, x, y, w, items) {
		const c = Theme.c, f = Theme.f, h = gu(3), gap = px(6);
		let cx = x;
		for (const it of items) {
			const cw = Math.min(w, textW(gr, it.text, f.small) + gu(2));
			if (cx + cw > x + w) { cx = x; y += h + gap; }
			roundRect(gr, cx, y, cw, h, px(6), c.raised);
			txt(gr, it.text, f.small, c.text, cx + gu(1), y, cw - gu(2), h);
			cx += cw + gap;
		}
		return y + h + gu(1);
	}

	// ------------------------------------------------------------ input
	hitAt(x, y) { for (let i = this.hits.length - 1; i >= 0; i--) if (inRect(x, y, this.hits[i].r)) return this.hits[i]; return null; }
	clampScroll() { if (this.rect) this.scroll = Math.max(0, Math.min(this.scroll, this.contentH - this.rect.h)); }

	// the skin scroll bar takes clicks on its strip
	down(x, y) {
		if (!this.sb.down(x, y, this.scroll)) return false;
		if (this.sb.dragging.page) { this.scroll = this.sb.pageValue(this.scroll); this.clampScroll(); }
		this.app.repaintRect(this.rect);
		return true;
	}
	move(x, y) {
		if (this.sb.dragging) { const v = this.sb.drag(y); if (v !== null && v !== this.scroll) { this.scroll = v; this.app.repaintRect(this.rect); } return; }
		if (this.sb.hover(x, y)) this.app.repaintRect(this.rect);
		const k = this.hitAt(x, y), id = k ? k.id : '';
		if (id !== this.hot) { this.hot = id; this.app.repaintRect(this.rect); }
		this.app.tooltip(k && k.tip ? k.tip : '');
	}
	leave() { if (this.hot) { this.hot = ''; this.app.repaintRect(this.rect); } }
	up(x, y) {
		if (this.sb.up()) { this.app.repaintRect(this.rect); return; }
		const k = this.hitAt(x, y); if (k && k.run) k.run();
	}
	dblclk(x, y) { const k = this.hitAt(x, y); if (k && k.dbl) k.dbl(); }
	// clamp to the page height from the last paint, so scrolling past the end
	// never draws a frame that is too far down (that made the page bounce)
	// one page (less a little, to keep your place) in turns of the wheel
	pageSteps() { return this.rect ? Math.max(1, (this.rect.h - gu(5)) / gu(10)) : 1; }
	wheel(step) {
		Glide.by(this, 'scroll', -step * gu(10), v => Math.max(0, Math.min(Math.max(0, this.contentH - this.rect.h), v)), () => this.app.repaintRect(this.rect));
	}
	key(vkey) {
		if (vkey === 0x1B && this.pinned) { this.pinned = null; this.follow = true; this.pick(true); return true; }
		return false;
	}

	// callbacks
	nowPlayingChanged() { if (!this.pinned && this.follow && this.app.screenId === 'biography') this.pick(); }
	focusChanged() { if (!this.pinned && (!this.follow || !fb.IsPlaying) && this.app.screenId === 'biography') this.pick(); }
	libraryChanged() { if (this.d) { this.name = ''; if (this.app.screenId === 'biography') this.pick(true); else this.d = null; } }
}

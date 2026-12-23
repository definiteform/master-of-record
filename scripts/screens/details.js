'use strict';
// Details screen: the full record for one track (the playing one, else the
// focused one in the active playlist).
//
// Left: big cover. Right, scrolling: title block, then a fact sheet
//   (Release with Discogs links · Your listening · Track and file),
// then the release's tracklist (from your library, with play bars),
// other pressings of the same Discogs master in your library,
// and every tag on the file (Discogs tags first), filterable by typing.
// All values are read in one title-format pass plus one file-info read.

const DET_FIELDS = [
	['title', '%title%'], ['artist', '%artist%'], ['albumArtist', '%album artist%'], ['album', '%album%'], ['date', TAG.YEAR],
	['label', '$if2(%discogs_label%,%label%)'], ['catno', '$if2(%discogs_catalog%,%catalognumber%)'], ['format', '%discogs_format%'],
	['country', '%discogs_country%'], ['released', TAG.RELEASED_SHOW], ['genre', TAG.GENRE],
	['style', TAG.STYLE], ['rating', '%discogs_rating%'], ['votes', '%discogs_votes%'],
	['rid', '%discogs_release_id%'], ['mid', '%discogs_master_release_id%'], ['aid', '%discogs_artist_id%'], ['lid', '%discogs_label_id%'],
	['position', TAG.POS], ['disc', '%discnumber%'], ['length', '%length%'],
	['plays', 'PLAYS'], ['lfm', 'LFM'], ['first', '$if2(%first_played%,%first_played_enhanced%)'], ['last', '$if2(%last_played%,%last_played_enhanced%)'],
	['added', '$if2(%added%,%added_enhanced%)'], ['ptimes', PLAYS_TF_LOCAL], ['ltimes', PLAYS_TF_LFM],
	['rating5', '%rating%'], ['quality', TF_QUALITY],
	['codec', '%codec%'], ['profile', '%codec_profile%'], ['bitrate', '[%bitrate% kbps]'], ['rate', '[$div($info(samplerate),1000).$left($mod($info(samplerate),1000),1) kHz]'],
	['bits', '[$info(bitspersample) bit]'], ['channels', '%channels%'], ['size', '%filesize_natural%'], ['path', '%path%'],
	['rgTrack', '%replaygain_track_gain%'], ['rgAlbum', '%replaygain_album_gain%'], ['tool', '%__tool%'],
	['composer', '%composer%'], ['bpm', '%bpm%'], ['key', '%initialkey%'],
	// foo_discogger extras
	['relCredits', '%discogs_release_credits%'], ['trkCredits', '%discogs_track_credits%'],
	['featuring', '%discogs_credit_featuring%'], ['vocals', '%discogs_credit_vocals%'], ['remixedBy', '%discogs_credit_remixed_by%'],
	['notes', '$meta_sep(discogs_release_notes,$crlf())'], ['series', '%discogs_series%'], ['seriesNo', '%discogs_series_number%'],
	['have', '%discogs_members_have%'], ['want', '%discogs_members_want%'], ['submitted', '%discogs_submitted_by%'],
	['heading', '%discogs_track_heading%'],
];

const DET_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "2026-07-08 21:00:00" -> "8 Jul 2026, 21:00"
function detStamp(v) {
	const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(v || '');
	if (!m) return v || '';
	return `${parseInt(m[3], 10)} ${DET_MONTHS[parseInt(m[2], 10) - 1] || m[2]} ${m[1]}` + (m[4] ? `, ${m[4]}:${m[5]}` : '');
}

const TF_DET_PRESSING = fb.TitleFormat('%discogs_release_id%$char(1)$if2(%discogs_label%,%label%)$char(1)$if2(%discogs_catalog%,%catalognumber%)$char(1)%discogs_country%$char(1)%discogs_format%$char(1)' + TAG.YEAR + '$char(1)%album%');

class DetailsScreen {
	constructor(app) {
		this.app = app; this.rect = null; this.h = null; this.d = null; this.trackKey = '';
		this.scroll = 0; this.contentH = 0; this.sb = new SkinScroll(); this.hits = []; this.hot = -1; this.filter = ''; this.filtering = false; this.skipChar = false;
		this.cover = null; this.coverKey = '';
		this.follow = true; // follow the playing track
	}

	layout(x, y, w, h) {
		this.rect = { x, y, w, h };
		const coverW = Math.min(gu(48), Math.floor(w * 0.34));
		this.wide = w > px(900);
		this.coverR = this.wide ? { x: x + gu(3), y: y + gu(3), w: coverW, h: coverW } : null;
		const lx = this.wide ? this.coverR.x + coverW + gu(4) : x + gu(3);
		this.bodyR = { x: lx, y, w: x + w - lx - gu(4), h };
		this.clampScroll();
	}

	onShow() { this.pick(true); }

	// ------------------------------------------------------------ data
	pick(force) {
		let h = this.pinned || (this.follow ? fb.GetNowPlaying() : null);
		if (!h && plman.ActivePlaylist >= 0) {
			const i = plman.GetPlaylistFocusItemIndex(plman.ActivePlaylist);
			if (i >= 0) h = plman.GetPlaylistItems(plman.ActivePlaylist)[i];
		}
		if (!h) { this.h = null; this.d = null; this.trackKey = ''; return; }
		const key = h.RawPath + '\u0001' + h.SubSong;
		if (!force && key === this.trackKey) return;
		this.trackKey = key; this.h = h;
		this.load();
	}

	load() {
		this.priceText = undefined;
		const t0 = Date.now(), h = this.h;
		this.loadId = (this.loadId || 0) + 1;
		const pc = Settings.get('stats.playCount'), lc = Settings.get('stats.lastfmCount');
		const fmt = DET_FIELDS.map(f => f[1] === 'PLAYS' ? pc : f[1] === 'LFM' ? lc : f[1]).join('$char(1)');
		const vals = fb.TitleFormat(fmt).EvalWithMetadb(h).split('\u0001');
		const d = {};
		DET_FIELDS.forEach((f, i) => { d[f[0]] = vals[i] === '?' ? '' : vals[i]; });
		// every play, here and on Last.fm (Enhanced Playback Statistics); counts are the larger of the sources
		const here = Plays.here(d.ptimes, d.artist || d.albumArtist, d.title, parseInt(d.plays, 10) || 0), there = Plays.dates(d.ltimes);
		d.plays = Math.max(parseInt(d.plays, 10) || 0, here.length);
		d.playsAll = d.plays; d.undated = d.plays - here.length; // counted, but nothing recorded when
		d.lfm = Math.max(LastfmCounts.best(d.lfm, d.artist || d.albumArtist, d.title), there.length);
		d.here = here; d.there = there;
		// Enhanced is there but has no Last.fm history: say why, rather than showing 0
		d.lfmNote = Plays.enhanced() && !there.length && !d.lfm ? 'No Last.fm history yet. Enhanced Playback Statistics needs a Last.fm Pro API key for it since December 2026; import a Last.fm export in Settings, Discogs and scrobbling instead.' : '';
		// Playback Statistics writes N/A for a track never played
		for (const k of ['first', 'last', 'added']) if (/^n\/a$/i.test(d[k] || '')) d[k] = '';
		d.firstMs = Plays.ms(d.first); d.lastMs = Plays.ms(d.last); d.addedMs = Plays.ms(d.added);
		d.q = audioQuality(d.quality);
		d.rating5 = parseInt(d.rating5, 10) || 0;
		if (d.votes) d.votes = (parseInt(d.votes, 10) || 0).toLocaleString();
		d.ratingText = parseFloat(d.rating) > 0 ? `${parseFloat(d.rating).toFixed(2)} of 5` + (d.votes ? `  (${d.votes} votes)` : '') : '';
		d.codecText = [d.codec, d.profile].filter(Boolean).join(' · ');
		// names without Discogs' (2); the All tags table keeps the tags as written
		d.labelText = Names.plainLabels(d.label).split(', ').join('\n');
		d.artistShow = Names.strip(d.artist); d.catnoText = splitLabels(d.catno).join('\n');
		d.firstText = detStamp(d.first); d.lastText = detStamp(d.last); d.addedText = detStamp(d.added);
		d.seriesText = [d.series, d.seriesNo].filter(Boolean).join(', ');
		d.trackCredits = parseCredits(d.trkCredits);
		d.releaseCredits = parseCredits(d.relCredits);
		d.notesText = cleanDiscogsMarkup(d.notes);
		d.rgText = [d.rgTrack && 'track ' + d.rgTrack, d.rgAlbum && 'album ' + d.rgAlbum].filter(Boolean).join(' · ');

		// the release in your library (by release id, else album artist + album)
		const all = fb.GetLibraryItems();
		let rel = null;
		try {
			const q = d.rid ? `discogs_release_id IS ${Actions.q(d.rid)}` : `"album artist" IS ${Actions.q(d.albumArtist)} AND album IS ${Actions.q(d.album)}`;
			rel = fb.GetQueryItems(all, q);
			rel = Actions.sortHandles(rel, Grouping.ALBUM_ORDER);
		} catch (e) { log('details: release query failed:', e.message); }
		let album = null; // [plays here, on Last.fm] of the whole release
		d.tracks = [];
		d.albumPlays = 0; d.albumLfm = 0; d.albumUndated = 0; d.albumAll = 0;
		if (rel && rel.Count) {
			const rows = fb.TitleFormat(TAG.POS + '$char(1)%title%$char(1)%length%$char(1)' + pc + '$char(1)' + lc + '$char(1)%path%|%subsong%$char(1)$if2(%artist%,%album artist%)$char(1)' + PLAYS_TF_LOCAL + '$char(1)' + PLAYS_TF_LFM).EvalWithMetadbs(rel);
			const me = h.Path + '|' + h.SubSong, albumH = [], albumL = [];
			const songs = new Map(); // copies of a song add up as on Home (songTotal, core/plays.js)
			let max = 1;
			for (const r of rows) {
				const p = r.split('\u0001');
				const ph = Plays.here(p[7], p[6], p[1], parseInt(p[3], 10) || 0), pl = Plays.dates(p[8]);
				const t = { pos: p[0], title: p[1], len: p[2], plays: Math.max(parseInt(p[3], 10) || 0, ph.length), lfm: Math.max(LastfmCounts.best(p[4], p[6], p[1]), pl.length), me: p[5] === me };
				const k = Plays.song(p[6], p[1]), dir = p[5].slice(0, p[5].lastIndexOf('\\'));
				let s = songs.get(k);
				if (!s) songs.set(k, s = { recs: new Map(), here: new Set(), there: new Set(), lfm: 0, known: Plays.songsLastfm(p[6], p[1]) });
				const rk = p[3] + '\u0002' + p[7], own = Plays.count(p[7]);
				let q = s.recs.get(rk); if (!q) s.recs.set(rk, q = { c: t.plays, u: Math.max(0, t.plays - own), by: new Map() });
				q.by.set(dir, (q.by.get(dir) || 0) + 1); s.lfm = Math.max(s.lfm, t.lfm);
				for (const v of ph) s.here.add(v);
				for (const v of pl) s.there.add(v);
				max = Math.max(max, t.plays);
				d.tracks.push(t);
			}
			for (const s of songs.values()) {
				const recs = [...s.recs.values()].map(q => { const m = Math.max(...q.by.values()); return { c: q.c * m, u: q.u * m }; });
				const n = Math.max(s.here.size, songTotal(recs, Math.max(s.lfm, s.known)));
				d.albumPlays += n; d.albumAll += n; d.albumUndated += n - s.here.size; d.albumLfm += Math.max(s.lfm, s.there.size);
				for (const v of s.here) albumH.push(v);
				for (const v of s.there) albumL.push(v);
			}
			d.maxPlays = max;
			if (rel.Count > 1) { album = [albumH, albumL]; }
			this.relItems = rel;
		} else this.relItems = null;
		// the bars, counted once here; the track and the album share a scale, so they line up
		d.axis = Plays.axis(here, there, ...(album || []));
		const bars = (h, l) => ({ here: d.axis ? Plays.bars(d.axis, h) : [], lfm: d.axis ? Plays.bars(d.axis, l) : [] });
		d.trackBars = bars(here, there); d.albumBars = album ? bars(...album) : null;
		const ed = Plays.editions(h); // all your editions together, the same number as on Home
		d.editions = ed ? ed.of : 1;
		if (ed) d.albumPlays = Math.max(d.albumPlays, ed.n);
		d.albumPlays = d.albumPlays ? d.albumPlays.toLocaleString() : '';
		d.albumLfm = d.albumLfm ? d.albumLfm.toLocaleString() : '';
		d.plays = d.plays ? d.plays.toLocaleString() : '0';
		d.lfm = d.lfm ? d.lfm.toLocaleString() : '';

		// other pressings of the same master in your library
		d.pressings = [];
		if (d.mid) {
			try {
				const same = fb.GetQueryItems(all, `discogs_master_release_id IS ${Actions.q(d.mid)} AND NOT discogs_release_id IS ${Actions.q(d.rid)}`);
				const seen = new Map();
				TF_DET_PRESSING.EvalWithMetadbs(same).forEach((s, i) => {
					const p = s.split('\u0001');
					if (!seen.has(p[0])) seen.set(p[0], { rid: p[0], label: Names.strip(p[1]), catno: p[2], country: p[3], format: p[4], year: p[5], album: p[6], h: same[i] });
				});
				d.pressings = [...seen.values()];
			} catch (e) { log('details: pressings query failed:', e.message); }
		}

		// your Discogs collection and wantlist (saved by foo_discogger)
		const C = DiscogsCollection, own = C.owned(d.rid), want = C.wanted(d.rid), other = C.otherPressings(d.mid, d.rid);
		d.collText = own ? (own.length > 1 ? `${own.length} copies, ` : 'Yes, ') + `added ${C.date(own[0].added)}` : C.data && d.rid ? 'Not in your collection' : '';
		d.collFolder = own ? [...new Set(own.map(e => C.folderName(e.folder)).filter(n => n && n !== 'Uncategorized'))].join(', ') : '';
		d.collRating = own && own[0].rating ? '\u2605'.repeat(own[0].rating) + '\u2606'.repeat(5 - own[0].rating) : '';
		d.wantText = want ? `On your wantlist since ${C.date(want.added)}` + (want.notes ? ` (${want.notes})` : '') : '';
		d.collOther = other.length ? other.map(e => [e.label, e.catno, e.format && e.format.split(',')[0], e.year].filter(Boolean).join(' ')).join('; ') : '';

		// the rest of your shelf: more by this artist (or label) that you own or want
		const who = d.albumArtist || d.artist || '';
		d.shelf = d.rid ? C.shelf({ rid: d.rid, mid: d.mid, artist: who, labels: splitLabels(d.label || '') }) : null;
		DiscogsMarket.ask(d.rid);
		DiscogsPressing.ask(d.rid);
		if (this.pressRid !== d.rid) { this.pressRid = d.rid; this.pressAll = false; this.pressVar = 0; } // stays open from track to track

		// every tag on the file
		d.tags = [];
		try {
			const fi = h.GetFileInfo();
			if (fi) {
				for (let i = 0; i < fi.MetaCount; i++) {
					const name = fi.MetaName(i), vs = [];
					for (let j = 0; j < fi.MetaValueCount(i); j++) vs.push(fi.MetaValue(i, j));
					d.tags.push({ name: name.toUpperCase(), value: vs.join('; ') });
				}
				const rank = n => n.startsWith('DISCOGS_') ? 0 : /^(TITLE|ARTIST|ALBUM|ALBUM ARTIST|DATE|TRACKNUMBER|DISCNUMBER|GENRE|STYLE|LABEL|CATALOGNUMBER|MEDIA)$/.test(n) ? 1 : 2;
				d.tags.sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
			}
		} catch (e) { log('details: file info failed:', e.message); }

		this.d = d; this.scroll = 0; this.notesOpen = false;
		this.loadCover();
		log(`details: ${d.tags.length} tags, ${d.tracks.length} tracks, ${d.pressings.length} other pressings in ${Date.now() - t0} ms`);
	}

	loadCover(again) {
		const d = this.d, h = this.h;
		if (!d || !h) return;
		const ck = d.rid || (d.albumArtist + '|' + d.album);
		if (ck === this.coverKey && !again) return;
		this.coverKey = ck; this.cover = null;
		utils.GetAlbumArtAsyncV2(window.ID, h, 0, false).then(res => {
			if (this.coverKey !== ck) return;
			const still = res && res.image ? makeThumb(res.image, gu(48)) : null, moving = Motion.find(h);
			this.cover = moving ? Motion.get(moving, gu(48), still) : still;
			this.app.repaintRect(this.rect);
		}).catch(() => {});
	}

	clampScroll() { if (this.rect) this.scroll = Math.max(0, Math.min(this.scroll, this.contentH - this.rect.h)); }

	// ------------------------------------------------------------ paint
	paint(gr) {
		if (!this.d) this.pick(false);
		const c = Theme.c, f = Theme.f, r = this.rect, d = this.d;
		gr.SetTextRenderingHint(5);
		this.hits = [];
		if (!d) {
			txt(gr, 'Play something, or pick a track in a playlist, to see its full record here.', f.body, c.dim, r.x, r.y + Math.floor(r.h / 2) - gu(2), r.w, gu(4), DT.center | DT_LINE);
			return;
		}
		if (this.coverR) {
			const cr = this.coverR;
			drawCover(gr, this.cover, cr.x, cr.y, cr.w);
			let y = cr.y + cr.h + gu(2);
			this.button(gr, this.follow ? 'Following what plays' : 'Showing the selected track', cr.x, y, cr.w, () => { this.follow = !this.follow; this.pinned = null; this.pick(true); this.app.repaint(); }, this.follow ? 'Click to show the selected playlist track instead' : 'Click to follow the playing track');
			y += gu(5);
			if (this.relItems) { this.button(gr, 'Play this release', cr.x, y, cr.w, () => Actions.playItems(this.relItems)); y += gu(5); }
			const who = d.albumArtist && !/^various( artists)?$/i.test(d.albumArtist) ? d.albumArtist : d.artist;
			if (who) { this.button(gr, `About ${Names.strip(who)}`, cr.x, y, cr.w, () => showBiography(who, this.h), 'Open the Biography screen'); y += gu(5); }
			if (Discogger.installed()) this.button(gr, d.rid ? 'Tag with Discogs' : 'Find on Discogs and tag', cr.x, y, cr.w, () => Discogger.tag(this.relItems || this.h),
				d.rid ? 'foo_discogger rewrites this release\'s tags from Discogs; you check them before anything is saved' : 'foo_discogger searches Discogs for this release; you pick the match and check the tags before anything is saved');
		}
		const b = this.bodyR;
		gr.PushClip(b.x, r.y, b.w + gu(2), r.h);
		let y = r.y + gu(3) - this.scroll;
		// title block
		txtOn(gr, c.bg, d.title || '(no title)', this.font(px(28), 1), c.text, b.x, y, b.w, gu(5));
		y += gu(5);
		const fav = LovedLabels.artist(d.artist, d.artist === d.albumArtist ? d.aid : ''), fx = fav ? gu(2.25) : 0; // an artist you love
		if (fav) drawHeart(gr, f.body, b.x, y, gu(3), c.accent);
		txtOn(gr, c.bg, [d.artistShow, d.album, d.date].filter(Boolean).join('  ·  '), f.body, c.dim, b.x + fx, y, b.w - fx, gu(3));
		y += gu(3) + px(4);
		y += gu(1);
		y = this.paintSheet(gr, b.x, y, b.w);

		// credits: this track's first, then the release's, grouped by role
		if (d.trackCredits.length || d.releaseCredits.length) {
			y = this.heading(gr, 'Credits', b.x, y, b.w);
			const roleW = Math.min(gu(24), Math.floor(b.w * 0.3)), rh = gu(3);
			const block = (title, list) => {
				if (!list.length) return;
				if (title) { txt(gr, title, f.small, c.faint, b.x, y, b.w, rh); y += rh; }
				for (const [role, names] of list) {
					const nm = names.join(', ');
					const lines = Math.min(3, Math.max(1, Math.ceil(textW(gr, nm, f.small) / Math.max(1, b.w - roleW))));
					txtOn(gr, c.bg, role, f.small, c.dim, b.x, y, roleW - gu(1), rh);
					txtOn(gr, c.bg, nm, f.small, c.text, b.x + roleW, y + px(4), b.w - roleW, rh * lines, 0x10 | DT.noprefix | 0x8000);
					y += rh * lines;
				}
				y += gu(1);
			};
			block(d.trackCredits.length && d.releaseCredits.length ? 'This track' : '', d.trackCredits);
			block(d.trackCredits.length && d.releaseCredits.length ? 'Release' : '', d.releaseCredits);
			y += gu(1);
		}

		// notes: the first lines, with "Show all" when longer
		if (d.notesText) {
			y = this.heading(gr, 'Notes', b.x, y, b.w);
			const text = textBlock(gr, d.notesText, f.body, b.w), most = 6; // line by line: GDI+ would draw it in a heavier cut
			y += drawTextBlock(gr, text, f.body, c.text, b.x, y, b.w, this.notesOpen ? undefined : most) + gu(1);
			if (text.lines.length > most) {
				this.button(gr, this.notesOpen ? 'Show less' : 'Show all notes', b.x, y, gu(18), () => { this.notesOpen = !this.notesOpen; this.app.repaintRect(this.rect); });
				y += gu(5);
			}
			y += gu(1);
		}

		// tracklist
		if (d.tracks.length) {
			y = this.heading(gr, `Tracklist  ·  ${d.tracks.length} in your library`, b.x, y, b.w);
			const rh = gu(3) + px(4);
			for (const t of d.tracks) {
				if (t.me) roundRect(gr, b.x, y, b.w, rh, px(6), c.accentSoft);
				const txt = t.me ? TXT : (g, ...a) => txtOn(g, c.bg, ...a);
				txt(gr, t.pos, f.small, t.me ? c.accent : c.faint, b.x + gu(1), y, gu(4), rh, DT.right | DT_LINE);
				txt(gr, t.title, t.me ? f.bodyBold : f.body, c.text, b.x + gu(6), y, b.w - gu(28), rh);
				const bw = gu(8), bx = b.x + b.w - gu(16), by = y + Math.floor(rh / 2) - px(1);
				roundRect(gr, bx, by, bw, px(3), px(2), c.line);
				if (t.plays) roundRect(gr, bx, by, Math.max(px(3), Math.round(bw * t.plays / d.maxPlays)), px(3), px(2), t.me ? c.accent : c.dim);
				txt(gr, t.plays ? t.plays.toLocaleString() : '', f.small, c.faint, bx - gu(6), y, gu(5), rh, DT.right | DT_LINE);
				txt(gr, t.len, f.small, c.dim, b.x + b.w - gu(7), y, gu(6), rh, DT.right | DT_LINE);
				y += rh;
			}
			y += gu(2);
		}

		// other pressings
		y = this.heading(gr, 'Other pressings in your library', b.x, y, b.w);
		if (!d.mid) { txt(gr, 'No Discogs master linked to this release.', f.small, c.faint, b.x, y, b.w, gu(3)); y += gu(4); }
		else if (!d.pressings.length) { txt(gr, 'This is the only pressing of this master in your library.', f.small, c.faint, b.x, y, b.w, gu(3)); y += gu(4); }
		else for (const p of d.pressings) {
			const label = [p.year, p.label, p.catno, p.country, p.format].filter(Boolean).join('  ·  ');
			this.button(gr, label, b.x, y, b.w, () => Actions.playAlbum({ rid: p.rid }, p.h), 'Play this pressing');
			y += gu(5);
		}
		y += gu(1);

		// all tags
		const tags = this.filter ? d.tags.filter(t => (t.name + ' ' + t.value).toLowerCase().includes(this.filter)) : d.tags;
		const hy = y;
		y = this.heading(gr, `All tags  ·  ${d.tags.length}` + (this.filtering || this.filter ? `  ·  filter: ${this.filter}${this.filtering ? '▏' : ''}   (Esc clears)` : '  ·  press F to filter'), b.x, y, b.w);
		this.hits.push({ r: { x: b.x, y: hy, w: b.w, h: gu(3) }, run: () => { this.filtering = true; this.app.repaintRect(this.rect); }, tip: 'Click, or press F, then type to filter the tags' });
		// the name column fits the longest name (up to 40% of the width); a value
		// is measured with its own line breaks and shows up to 6 lines, or all of
		// it once clicked
		// Measured once per track and width, not on every redraw (that made Details slow)
		const tk = `${this.loadId}|${b.w}|${f.small.Size}`;
		if (this.tagKey !== tk) {
			this.tagKey = tk; this.tagLines = new Map();
			this.tagNameW = Math.min(Math.floor(b.w * 0.4), d.tags.reduce((m, t) => Math.max(m, textW(gr, t.name, f.small)), gu(20)) + gu(2));
			this.tagLineH = gr.CalcTextHeight('Ag', f.small) + px(2);
		}
		const nameW = this.tagNameW, vw = b.w - nameW, lineH = this.tagLineH;
		const bottom = this.rect.y + this.rect.h;
		for (const t of tags) {
			if (y > bottom) { // below the window: only its height is needed, and that is kept
				const open = this.openTags && this.openTags.has(t.name), full = this.tagLines.get(t.name + '\u0001' + t.value);
				if (full !== undefined) { y += Math.max(gu(3), (open ? full : Math.min(6, full)) * lineH + px(8)) + px(1); continue; }
			}
			const open = this.openTags && this.openTags.has(t.name);
			const lk = t.name + '\u0001' + t.value;
			let full = this.tagLines.get(lk);
			if (full === undefined) { full = Math.max(1, Math.ceil((gr.MeasureString(t.value, f.small, 0, 0, vw - px(6), 100000, 0).Height + 1) / lineH)); this.tagLines.set(lk, full); }
			const lines = open ? full : Math.min(6, full);
			const rh = Math.max(gu(3), lines * lineH + px(8));
			if (y + rh < this.rect.y) { y += rh + px(1); continue; } // above the window: nothing to draw
			const id = this.hits.length, hot = id === this.hot;
			if (full > lines || open) {
				if (hot) roundRect(gr, b.x - px(4), y, b.w + px(8), rh, px(4), c.hover);
				this.hits.push({ r: { x: b.x, y, w: b.w, h: rh }, run: () => { this.openTags = this.openTags || new Set(); if (open) this.openTags.delete(t.name); else this.openTags.add(t.name); this.app.repaintRect(this.rect); }, tip: open ? 'Click to show less' : `Click to show all ${full} lines` });
			}
			const txt = hot && (full > lines || open) ? TXT : (g, ...a) => txtOn(g, c.bg, ...a); // a plain row: copied from a picture
			const nameLines = [[t.name, f.small, t.name.startsWith('DISCOGS_') ? c.accent : c.dim, b.x, y, nameW - gu(1), gu(3)]];
			if (full > lines) nameLines.push([`+${full - lines} lines`, f.small, c.accent, b.x, y + gu(2.5), nameW - gu(1), gu(2.5)]);
			if (txt === TXT) for (const l of nameLines) TXT(gr, ...l); else txtBlockOn(gr, c.bg, { x: b.x, y, w: nameW - gu(1), h: full > lines ? gu(5) : gu(3) }, nameLines);
			txt(gr, t.value, f.small, c.text, b.x + nameW, y + px(4), vw, lines * lineH, 0x10 | DT.noprefix | 0x8000 | 0x2000);
			gr.FillSolidRect(b.x, y + rh, b.w, 1, c.line);
			y += rh + px(1);
		}
		if (d.tags.length) {
			y += gu(1);
			txt(gr, d.path, f.small, c.faint, b.x, y, b.w, gu(3));
			y += gu(3);
		}
		y += gu(4);
		gr.PopClip();
		this.contentH = y + this.scroll - r.y;
		const maxScroll = Math.max(0, this.contentH - r.h);
		if (this.scroll > maxScroll) { this.scroll = maxScroll; this.app.repaintRect(this.rect); return; }
		this.sb.paint(gr, r, this.scroll, this.contentH);
	}

	heading(gr, text, x, y, w) {
		txtOn(gr, Theme.c.bg, text.toUpperCase(), Theme.f.small, Theme.c.accent, x, y, w, gu(3));
		gr.FillSolidRect(x, y + gu(3), w, 1, Theme.c.line);
		return y + gu(4);
	}

	// ---------------------------------------------------- the fact sheet, as cards
	// Release (full width); Your listening and Your Discogs side by side when there is
	// room; Track and file. A card is laid out once without drawing to learn its height
	// (kept per track, width and theme), then drawn on its panel.
	paintSheet(gr, x, y, w) {
		const gap = gu(2);
		y = this.card(gr, 'release', x, y, w, (cx, cy, cw) => this.cardRelease(gr, cx, cy, cw));
		if (w > gu(100)) {
			const lw = Math.round((w - gap) * 0.6), rw = w - gap - lw;
			const h = Math.max(this.cardHeight(gr, 'listen', lw, (cx, cy, cw) => this.cardListen(gr, cx, cy, cw), y),
				this.cardHeight(gr, 'discogs', rw, (cx, cy, cw) => this.cardDiscogs(gr, cx, cy, cw), y));
			this.card(gr, 'listen', x, y, lw, (cx, cy, cw) => this.cardListen(gr, cx, cy, cw), h);
			y = this.card(gr, 'discogs', x + lw + gap, y, rw, (cx, cy, cw) => this.cardDiscogs(gr, cx, cy, cw), h);
		} else {
			y = this.card(gr, 'listen', x, y, w, (cx, cy, cw) => this.cardListen(gr, cx, cy, cw));
			y = this.card(gr, 'discogs', x, y, w, (cx, cy, cw) => this.cardDiscogs(gr, cx, cy, cw));
		}
		y = this.card(gr, 'file', x, y, w, (cx, cy, cw) => this.cardFile(gr, cx, cy, cw));
		return y + gu(1);
	}

	cardHeight(gr, id, w, body, y) {
		const pad = gu(2.5), key = `${id}|${w}|${this.loadId}|${Theme.activeId}|${Theme.f.body.Size}`;
		const m = this.cardH || (this.cardH = new Map());
		if (!m.has(key)) {
			if (m.size > 48) m.clear();
			this.dry = true;
			try { m.set(key, body(0, y + pad, w - 2 * pad) - y + pad); } finally { this.dry = false; }
		}
		return m.get(key);
	}
	// draws the panel and its content; returns where the next card starts
	card(gr, id, x, y, w, body, minH = 0) {
		const pad = gu(2.5), h = Math.max(minH, this.cardHeight(gr, id, w, body, y));
		const r = this.rect;
		if (y + h > r.y && y < r.y + r.h) { // off screen: nothing to draw
			roundRect(gr, x, y, w, h, px(14), Theme.c.raised);
			body(x + pad, y + pad, w - 2 * pad);
		}
		return y + h + gu(2);
	}
	cardTitle(gr, text, x, y, w, right = '') {
		if (!this.dry) {
			txt(gr, text.toUpperCase(), Theme.f.small, Theme.c.accent, x, y, w, gu(2.5));
			if (right) txt(gr, right, Theme.f.small, Theme.c.faint, x, y, w, gu(2.5), DT.right | DT_LINE);
		}
		return y + gu(3.5);
	}
	font(size, style = 1, name) {
		const n = name || Theme.f.title.Name, key = n + '|' + size + '|' + style;
		const m = this.fonts || (this.fonts = new Map());
		if (!m.has(key)) m.set(key, gdi.Font(n, size, style));
		return m.get(key);
	}
	// text widths, measured once per track (a redraw then only draws)
	tw(gr, str, font) {
		if (this.twId !== this.loadId) { this.twId = this.loadId; this.twCache = new Map(); }
		const k = font.Name + font.Size + font.Style + '\u0001' + str;
		let v = this.twCache.get(k);
		if (v === undefined) { v = textW(gr, str, font); if (this.twCache.size < 4000) this.twCache.set(k, v); }
		return v;
	}
	// drawing that the measuring pass skips
	T(gr, ...a) { if (!this.dry) txt(gr, ...a); }
	R(gr, ...a) { if (!this.dry) roundRect(gr, ...a); }
	hit(r, run, tip) { if (!this.dry) this.hits.push({ r, run, tip: tip || '' }); }

	// caption above value, packed across the width (values take 1 to 3 columns)
	tiles(gr, x, y, w, list) {
		const c = Theme.c, f = Theme.f, gap = gu(2);
		list = list.filter(t => t[1] !== '' && t[1] !== undefined && t[1] !== null && t[1] !== 0);
		if (!list.length) return y;
		const cols = Math.max(1, Math.floor((w + gap) / (gu(16) + gap))), unit = (w - gap * (cols - 1)) / cols;
		const capH = gu(2.3), lineH = gu(2.75);
		let col = 0, rowY = y, rowH = 0;
		for (const [cap, val] of list) {
			const v = String(val), lines = v.split('\n');
			const need = Math.max(...lines.map(l => this.tw(gr, l, f.body))) + gu(1);
			const span = Math.max(1, Math.min(3, cols, Math.ceil((need + gap) / (unit + gap))));
			if (col + span > cols) { col = 0; rowY += rowH + gu(1.25); rowH = 0; }
			const tw = Math.round(unit * span + gap * (span - 1)), tx = Math.round(x + col * (unit + gap));
			const n = Math.min(4, lines.reduce((m, l) => m + Math.max(1, Math.ceil(this.tw(gr, l, f.body) / Math.max(1, tw - px(4)))), 0));
			if (!this.dry) {
				txtOn(gr, c.raised, cap, f.small, c.faint, tx, rowY, tw, capH); // on the card: copied from a picture
				txtOn(gr, c.raised, v, f.body, c.text, tx, rowY + capH + px(2), tw, n * lineH, 0x10 | DT.noprefix | 0x8000);
			}
			rowH = Math.max(rowH, capH + n * lineH);
			col += span;
			if (col >= cols) { col = 0; rowY += rowH + gu(1.25); rowH = 0; }
		}
		return rowY + (rowH ? rowH + gu(1.25) : 0);
	}

	// five stars, filled to `v` (0 to 5, halves shown); returns the width
	stars(gr, v, x, y, size, col) {
		const c = Theme.c, f = this.font(size, 0, 'Segoe UI Symbol'), sw = Math.round(size * 1.15);
		if (!this.dry) for (let i = 0; i < 5; i++) {
			const fill = Math.max(0, Math.min(1, v - i)), sx = x + i * sw;
			txt(gr, '\u2605', f, c.line, sx, y, sw, size + px(6));
			if (fill >= 0.75) txt(gr, '\u2605', f, col, sx, y, sw, size + px(6));
			else if (fill >= 0.25) { gr.PushClip(sx, y, Math.round(sw * 0.5), size + px(6)); txt(gr, '\u2605', f, col, sx, y, sw, size + px(6)); gr.PopClip(); }
		}
		return sw * 5;
	}

	// ---- Release: the label, its catalogue number as a stamp, the medium; the facts; Discogs
	cardRelease(gr, x, y, w) {
		const c = Theme.c, f = Theme.f, d = this.d;
		y = this.cardTitle(gr, 'Release', x, y, w, d.rid ? `Discogs release ${d.rid}` : 'Not matched to Discogs');
		const narrow = w < gu(70), lw = narrow ? w : Math.min(gu(30), Math.floor(w * 0.36));
		let ly = y;
		// the label: its logo when it is a label you love, else its name, large
		const loved = d.label ? LovedLabels.match(d.label, d.series) : null;
		const labels = d.label ? Names.plainLabels(d.label).split(', ') : [];
		if (loved) {
			const lh = Math.min(LovedLabels.fitHeight(loved, lw, gu(4), gu(8)), gu(8));
			if (!this.dry) LovedLabels.draw(gr, loved, x, ly, lw, lh, c.text, 'left');
			ly += lh + gu(1);
		} else if (labels.length) {
			const lf = this.font(px(20), 1);
			this.T(gr, labels[0], lf, c.text, x, ly, lw, gu(3.5));
			ly += gu(3.5);
		}
		if (labels.length > 1) { this.T(gr, labels.slice(1).join(', '), f.small, c.dim, x, ly, lw, gu(2.5)); ly += gu(2.5); }
		// the catalogue number, set like the stamp on a spine
		const cats = d.catno ? splitLabels(d.catno) : [];
		if (cats.length) {
			ly += gu(0.75);
			const sf = this.font(px(15), 1, 'Consolas'), sh = gu(3.5);
			let sx = x;
			for (const cat of cats.slice(0, 3)) {
				const sw = Math.min(lw, this.tw(gr, cat, sf) + gu(2.5));
				if (sx + sw > x + lw && sx > x) { sx = x; ly += sh + px(6); }
				if (!this.dry) {
					gr.DrawRoundRect(sx, ly, sw, sh, px(6), px(6), px(1.5), c.accent);
					txt(gr, cat, sf, c.accent, sx, ly, sw, sh, DT.center | DT_LINE);
				}
				sx += sw + px(6);
			}
			ly += sh + gu(1);
		}
		// what it was issued on
		const kind = Media.kindOf(d.format);
		if (kind || d.format) {
			const is = gu(5.5);
			if (kind && !this.dry) Media.draw(gr, kind, x - px(4), ly, is);
			const tx = x + (kind ? is + gu(1) : 0);
			this.T(gr, Media.name(kind) || d.format.split(',')[0], f.bodyBold, c.text, tx, ly + px(6), lw - (tx - x), gu(2.6));
			this.T(gr, d.format, f.small, c.dim, tx, ly + gu(2.8), lw - (tx - x), gu(2.4));
			ly += is + gu(0.5);
		}
		// the facts
		const rx = narrow ? x : x + lw + gu(3), rw = narrow ? w : w - lw - gu(3);
		let ry = this.tiles(gr, rx, narrow ? ly + gu(1) : y, rw, [['Released', d.released], ['Country', d.country], ['Genre', d.genre], ['Style', d.style],
			['Series', d.seriesText], ['Submitted by', d.submitted]]);
		// under the facts: the rating and who made it on the left, the runout in the space on the right
		const run = this.runoutState(), split = rw > gu(100) && !!run && !run.big, fw = split ? Math.floor((rw - gu(4)) * 0.42) : rw, top = ry;
		// what Discogs members make of it: the rating, and how many have it against want it
		const rating = parseFloat(d.rating) || 0, have = parseInt(d.have, 10) || 0, want = parseInt(d.want, 10) || 0;
		if (rating || have || want) {
			ry += gu(0.5);
			let cx = rx;
			if (rating) {
				this.T(gr, 'Discogs rating', f.small, c.faint, cx, ry, gu(20), gu(2.3));
				const sw = this.stars(gr, rating, cx, ry + gu(2.4), px(16), c.accent);
				this.T(gr, `${rating.toFixed(2)}` + (d.votes ? `  ·  ${d.votes} votes` : ''), f.small, c.dim, cx + sw + gu(1), ry + gu(2.4), gu(20), gu(3));
				cx += sw + gu(16);
			}
			if (have || want) {
				const bw = Math.max(gu(12), Math.min(gu(32), rx + fw - cx));
				if (cx + bw > rx + fw) { cx = rx; ry += gu(6.5); }
				this.T(gr, `${have.toLocaleString()} have  ·  ${want.toLocaleString()} want`, f.small, c.faint, cx, ry, bw, gu(2.3));
				const hw = Math.round(bw * have / Math.max(1, have + want));
				this.R(gr, cx, ry + gu(3.2), bw, px(8), px(4), c.line);
				if (hw) this.R(gr, cx, ry + gu(3.2), Math.max(px(8), hw), px(8), px(4), c.accent);
			}
			ry += gu(6.5);
		}
		ry = this.factLine(gr, rx, ry + gu(0.5), fw, this.pressingFacts(), split && !this.pressAll);
		let end = 0;
		if (split) end = this.runout(gr, run, rx + fw + gu(4), top + gu(0.5), rw - fw - gu(4));
		else if (run && !run.big) ry = this.runout(gr, run, rx, ry + gu(0.5), rw) + gu(0.5);
		y = Math.max(narrow ? 0 : ly, ry) + gu(0.5);
		if (run && run.big) y = this.runout(gr, run, x, y, w) + gu(1); // a box set opened up: the whole width
		return Math.max(this.discogsLinks(gr, x, y, split ? rx + fw - x : w), end);
	}

	// ---- how it was pressed (DiscogsPressing): facts for the Release card, and the runout
	pressing() { const v = this.d && this.d.rid ? DiscogsPressing.peek(this.d.rid) : null; return v && v !== 'wait' ? DiscogsPressing.view(v) : v; }
	// who pressed it, who cut or mastered it, the barcode; "Show all" adds the rest.
	// Box sets can list dozens of names and codes: four of each, and how many more.
	pressingFacts() {
		const p = this.pressing(), some = (l, n = 4, sep = ', ') => l.slice(0, n).join(sep) + (l.length > n ? `${sep === '\n' ? '\n' : ' '}and ${l.length - n} more` : '');
		if (!p || p === 'wait') return [];
		if (!this.pressAll) return [...this.mainSteps(p).map(([r, l]) => [r, some(l, 1)]), ['Barcode', p.barcode[0]]];
		return [...p.steps.map(([r, l]) => [r, some(l)]), ['Barcode', some(p.barcode, 3, '\n')], ...p.codes.map(([r, l]) => [r, some(l)]), ...p.rights.map(([r, l]) => [r, some(l)])].slice(0, 24);
	}
	// a few facts on one line, each as wide as it needs; as tiles when they do not fit, or
	// (keep) still on one line: first without the catalogue numbers, then the long ones cut short
	factLine(gr, x, y, w, list, keep) {
		const c = Theme.c, f = Theme.f, gap = gu(2.5);
		list = list.filter(t => t[1]);
		const size = () => list.map(([cap, v]) => Math.max(this.tw(gr, cap, f.small), this.tw(gr, v, f.body)) + px(6)), over = l => l.reduce((a, b) => a + b, 0) + gap * (l.length - 1) - w;
		let wide = size();
		if (keep && list.length && over(wide) > 0) {
			list = list.map(([cap, v]) => [cap, v.replace(/ \u00B7 .*?(?= and \d+ more$|$)/, '')]);
			wide = size();
			let most = Math.max(...wide); // the long ones share what is left, evenly
			while (most > gu(10) && over(wide.map(v => Math.min(v, most))) > 0) most -= px(4);
			wide = wide.map(v => Math.min(v, most));
		}
		if (!list.length || list.some(t => t[1].includes('\n')) || wide.reduce((a, b) => a + b, 0) + gap * (list.length - 1) > w) return this.tiles(gr, x, y, w, list);
		list.forEach(([cap, v], i) => {
			if (!this.dry) {
				txtOn(gr, c.raised, cap, f.small, c.faint, x, y, wide[i], gu(2.3));
				txtOn(gr, c.raised, v, f.body, c.text, x, y + gu(2.3) + px(2), wide[i], gu(2.75));
			}
			x += wide[i] + gap;
		});
		return y + gu(6.3);
	}
	mainSteps(p) {
		const first = (...res) => { for (const re of res) { const s = p.steps.find(k => re.test(k[0])); if (s) return s; } return null; };
		return [first(/^pressed/i, /^(manufactured|made|duplicated)/i), first(/^lacquer/i, /^glass/i, /^(re)?mastered/i)].filter(Boolean);
	}
	// what the runout shows: nothing, a line of text, or markings. Closed, never more than
	// four: on a box set, those of the disc that is playing. Open, up to twelve are listed
	// together; more than that get the full width in columns, one variant at a time.
	runoutState() {
		const p = this.pressing();
		if (p === 'wait') return { say: 'Asking Discogs about this pressing\u2026' };
		if (!p) return this.d.rid && Settings.get('discogs.pressing') && !DiscogsCollection.token() ? { say: 'Runouts, barcode and pressing plant need a Discogs access token: Settings, Discogs and scrobbling.' } : null;
		const first = p.variants[0] || [], main = this.mainSteps(p);
		const hidden = p.count > Math.min(4, first.length) || p.steps.length > main.length || main.some(m => m[1].length > 1 || m[1][0].length > 32) || p.barcode.length > 1 || p.codes.length || p.rights.length;
		if (!p.count && !hidden) return this.canMatch() ? { p, hidden: false, sets: [] } : null;
		if (this.pressAll) {
			const big = p.count > 12;
			return { p, hidden, big, sets: big ? [p.variants[Math.min(this.pressVar || 0, p.variants.length - 1)]] : p.variants };
		}
		const mine = first.length > 4 ? this.discPlaying(first) : [], lines = (mine.length ? mine : first).slice(0, 4);
		return { p, hidden, sets: lines.length ? [lines] : [], note: p.count > lines.length ? (mine.length ? 'this disc, ' : '') + `${lines.length} of ${p.count}` : '' };
	}
	// matching needs a record or disc, and the access token
	canMatch() { return !!(this.d && this.d.rid && Pressings.kind(this.d.format) && Settings.get('discogs.pressing') && DiscogsCollection.token()); }
	whichPressing() {
		const d = this.d;
		if (!d) return;
		this.app.openPanel('pressing', { rid: String(d.rid || ''), mid: String(d.mid || ''), title: d.album, artist: Names.strip(d.albumArtist || d.artist || ''), format: d.format, country: d.country, items: this.relItems || this.h });
	}
	// the markings of the disc this track is on: by disc number, else by vinyl side (C goes with D)
	discPlaying(lines) {
		const pos = String(this.d.position || ''), side = (/^([A-Z]{1,2})\d*$/i.exec(pos) || [])[1], num = /^(?:[a-z]+)?(\d+)[-.]\d+$/i.exec(pos);
		const disc = num ? parseInt(num[1], 10) : parseInt(this.d.disc, 10) || 0;
		if (disc && lines.some(l => l.disc)) return lines.filter(l => l.disc === disc);
		if (!side) return [];
		const at = t => { const u = t.toUpperCase(); return u.length === 1 ? u.charCodeAt(0) - 65 : u[0] === u[1] ? 26 + u.charCodeAt(0) - 65 : -9; }, mine = Math.floor(at(side) / 2);
		return lines.filter(l => /^[A-Z]{1,2}$/.test(l.side) && Math.floor(at(l.side) / 2) === mine);
	}
	runout(gr, run, x, y, w) {
		const c = Theme.c, f = Theme.f, MOST = 60;
		if (run.say) {
			const n = Math.min(3, Math.max(1, Math.ceil(this.tw(gr, run.say, f.small) / Math.max(1, w - gu(2)))));
			if (!this.dry) gr.GdiDrawText(run.say, f.small, c.faint, x, y, w, n * gu(2.5), 0x10 | DT.noprefix | 0x8000);
			return y + n * gu(2.5);
		}
		const all = this.pressAll, p = run.p, turn = () => { if (this.cardH) this.cardH.clear(); this.app.repaintRect(this.rect); };
		let lw = 0;
		if (run.hidden) {
			const label = all ? 'Show less' : 'Show all';
			lw = this.tw(gr, label, f.small) + gu(1);
			this.T(gr, label, f.small, c.accent, x + w - lw, y, lw, gu(2.3), DT.right | DT_LINE);
			this.hit({ x: x + w - lw, y, w: lw, h: gu(2.5) }, () => { this.pressAll = !this.pressAll; if (!this.pressAll) this.scroll = 0; turn(); }, all ? '' : 'Every runout variant, studio, code and rights holder');
		}
		if (this.canMatch()) { // beside Runouts: find your copy among all the pressings
			const label = 'Which pressing do I have?', bw = this.tw(gr, label, f.small) + gu(2), bx = x + w - lw - (lw ? gu(1) : 0) - bw;
			if (bx > x + gu(20)) {
				if (!this.dry) { gr.DrawRoundRect(bx, y - px(2), bw, gu(2.75), px(6), px(6), 1, this.hits.length === this.hot ? c.accent : c.line); txt(gr, label, f.small, c.dim, bx, y - px(2), bw, gu(2.75), DT.center | DT_LINE); }
				this.hit({ x: bx, y: y - px(2), w: bw, h: gu(2.75) }, () => this.whichPressing(), 'Type what is etched or printed on your copy and see which pressing it matches');
				lw += bw + gu(1);
			}
		}
		if (!run.sets.length) { this.T(gr, 'No runouts on Discogs', f.small, c.faint, x, y, w - lw, gu(2.3)); return y + gu(3); }
		this.T(gr, this.copied ? 'Copied' : 'Runouts' + (run.note ? `  \u00B7  ${run.note}` : run.big ? `  \u00B7  ${p.count}` : ''), f.small, this.copied ? c.accent : c.faint, x, y, w - lw, gu(2.3));
		y += gu(2.75);
		if (run.big && p.variants.length > 1) { // which variant: numbered buttons
			const h = gu(3), now = Math.min(this.pressVar || 0, p.variants.length - 1), cap = this.tw(gr, 'Variant', f.small) + gu(1.25);
			this.T(gr, 'Variant', f.small, c.dim, x, y, cap, h, DT_LINE);
			let cx = x + cap;
			p.variants.forEach((l, k) => {
				const bw = Math.max(h, this.tw(gr, String(k + 1), f.small) + gu(1.5)), i = this.hits.length;
				if (cx + bw > x + w) { cx = x + cap; y += h + px(4); }
				if (!this.dry) {
					roundRect(gr, cx, y, bw, h, px(6), k === now ? c.accent : this.markFill(c, i === this.hot));
					txt(gr, String(k + 1), f.small, k === now ? c.onAccent : c.text, cx, y, bw, h, DT.center | DT_LINE);
				}
				this.hit({ x: cx, y, w: bw, h }, () => { this.pressVar = k; turn(); }, `Variant ${k + 1}: ${l.length} runout${l.length === 1 ? '' : 's'}`);
				cx += bw + px(4);
			});
			y += h + gu(1);
		}
		const mf = this.font(px(13), 0, 'Consolas'), rowH = gu(2.1) + px(5), r = this.rect;
		const cols = run.big ? Math.max(1, Math.min(3, Math.floor((w + gu(3)) / gu(60)))) : 1, cw = Math.floor((w - gu(3) * (cols - 1)) / cols);
		const sw = Math.min(Math.floor(cw * 0.35), Math.max(...run.sets.flat().map(l => this.tw(gr, l.name, f.small))) + gu(1.5));
		run.sets.forEach((set, vi) => {
			if (all && !run.big && run.sets.length > 1) { this.T(gr, `Variant ${vi + 1}`, f.small, c.accent, x, y, w, gu(2.3)); y += gu(2.6); }
			const lines = set.slice(0, MOST), per = Math.ceil(lines.length / cols);
			let bottom = y;
			for (let k = 0; k < cols; k++) {
				let ry = y;
				const cx = x + k * (cw + gu(3));
				for (const l of lines.slice(k * per, (k + 1) * per)) {
					const n = all ? Math.min(4, Math.max(1, Math.ceil(this.tw(gr, l.text, mf) * 1.05 / Math.max(1, cw - sw - gu(2))))) : 1, h = n * gu(2.1) + px(5);
					if (!this.dry && ry + h > r.y && ry < r.y + r.h) { // only what is on screen
						const i = this.hits.length;
						txt(gr, l.name, f.small, c.dim, cx, ry, sw - gu(0.5), rowH, DT_LINE);
						roundRect(gr, cx + sw, ry, cw - sw, h, px(5), this.markFill(c, i === this.hot));
						gr.GdiDrawText(l.text, mf, c.text, cx + sw + gu(1), ry + px(3), cw - sw - gu(2), n * gu(2.1), (n > 1 ? 0x10 : 0x20) | DT.noprefix | 0x8000);
						this.hit({ x: cx + sw, y: ry, w: cw - sw, h }, () => this.copy(l.text), `${l.about}. Click to copy: ${l.text}`);
					}
					ry += h + px(3);
				}
				bottom = Math.max(bottom, ry);
			}
			y = bottom;
			if (set.length > MOST) {
				const label = `${set.length - MOST} more on discogs.com  \u2197`;
				this.T(gr, label, f.small, c.accent, x, y, w, gu(2.5), DT_LINE);
				this.hit({ x, y, w: Math.min(w, this.tw(gr, label, f.small) + gu(1)), h: gu(2.5) }, () => Actions.openDiscogs('release', this.d.rid), 'Open this release on discogs.com');
				y += gu(3);
			}
		});
		return y;
	}
	// the box behind a marking (and the price box): a wash of the theme's accent on the card
	markFill(c, hot) { return mix(c.raised, c.accent, hot ? 0.28 : 0.16); }
	copy(text) {
		try { utils.SetClipboardText(text); } catch (e) { log('copy failed:', e.message); return; }
		if (this.copied) clearTimeout(this.copied);
		this.copied = setTimeout(() => { this.copied = 0; if (this.app.screenId === 'details') this.app.repaintRect(this.rect); }, 1500);
		this.app.repaintRect(this.rect);
	}

	// ---- Your listening: the counts, your rating, a timeline of every play, plays by year
	cardListen(gr, x, y, w) {
		const c = Theme.c, f = Theme.f, d = this.d;
		y = this.cardTitle(gr, 'Your listening', x, y, w);
		// the numbers
		const big = this.font(px(32), 1), cap = f.small;
		const stats = [[d.plays, 'plays']];
		if (d.lfm) stats.push([d.lfm, 'on Last.fm']);
		else if (d.lfmNote) stats.push(['\u2014', 'on Last.fm  \u24D8', d.lfmNote]);
		if (d.albumPlays) stats.push([d.albumPlays, d.editions > 1 ? `album plays, ${d.editions} editions` : 'album plays']);
		if (d.albumLfm) stats.push([d.albumLfm, 'album on Last.fm']);
		let sx = x;
		for (const [n, label, tip] of stats) {
			const sw = Math.max(this.tw(gr, n, big), this.tw(gr, label, cap)) + gu(4);
			if (sx + sw > x + w && sx > x) { sx = x; y += gu(8); }
			this.T(gr, n, big, n === '\u2014' ? c.faint : c.text, sx, y, sw, gu(5));
			this.T(gr, label, cap, c.dim, sx, y + gu(5), sw, gu(2.4));
			if (tip) this.hit({ x: sx, y, w: sw, h: gu(7.5) }, () => {}, tip);
			sx += sw;
		}
		if (d.rating5) {
			const rx = x + w - Math.round(px(18) * 1.15) * 5;
			if (rx > sx) { this.T(gr, 'Your rating', cap, c.faint, rx, y + gu(5), gu(16), gu(2.4)); this.stars(gr, d.rating5, rx, y + gu(1.5), px(18), c.accent); }
			else { y += gu(8); this.T(gr, 'Your rating', cap, c.faint, x, y, gu(16), gu(2.4)); this.stars(gr, d.rating5, x, y + gu(2.4), px(18), c.accent); y += gu(2); }
		}
		y += gu(8.5);
		y = this.timeline(gr, x, y, w);
		y = this.playBars(gr, x, y, w, 'This track', d.trackBars, d.undated, d.playsAll);
		if (d.albumBars) y = this.playBars(gr, x, y, w, 'This album', d.albumBars, d.albumUndated, d.albumAll);
		return y;
	}

	// a line from when the track was added to today: a tick for every play (here and on
	// Last.fm), dots for added, first and last played, and the dates underneath
	timeline(gr, x, y, w) {
		const c = Theme.c, f = Theme.f, d = this.d, now = Date.now();
		let lo = Infinity, hi = 0; // a loop, not Math.min(...): a list of many thousand plays is too long to spread
		for (const l of [d.here, d.there]) for (const t of l) { if (t < lo) lo = t; if (t > hi) hi = t; }
		const first = hi ? Math.min(d.firstMs || lo, lo) : d.firstMs, last = Math.max(d.lastMs || 0, hi);
		const start = Math.min(d.addedMs || now, first || now, hi ? lo : now, now);
		if (start >= now) return y; // no dates at all
		const span = Math.max(1, now - start), lx = x + px(6), lw = w - px(12);
		const at = t => Math.round(lx + lw * (t - start) / span);
		const ly = y + gu(2);
		if (!this.dry) {
			gr.FillSolidRect(lx, ly, lw, px(2), c.line);
			// one tick per pixel column, however many plays fall in it
			const soft = mix(c.accent, c.raised, 0.5), ticks = (list, dy, h, col) => { const seen = new Set(); for (const t of list) { const px0 = at(t); if (!seen.has(px0)) { seen.add(px0); gr.FillSolidRect(px0, ly - dy, px(2), h, col); } } };
			ticks(d.there, px(6), px(14), soft);
			ticks(d.here, px(8), px(18), c.accent);
			const dot = (t, col) => { if (t) gr.FillEllipse(at(t) - px(5), ly - px(4), px(10), px(10), col); };
			dot(d.addedMs, c.dim); dot(first, c.accent); dot(last, c.accent);
		}
		y = ly + gu(2);
		// the dates in time order, oldest on the left (a Last.fm history can be older than the file)
		const parts = [['Added', d.addedMs, c.dim], [d.undated > 0 && first ? 'First dated play' : 'First played', first, c.accent], ['Last played', last, c.accent]]
			.sort((a, b) => (a[1] || Infinity) - (b[1] || Infinity));
		const cw = Math.floor(w / 3);
		parts.forEach(([label, t, col], i) => {
			const al = i === 0 ? DT_LINE : i === 1 ? DT.center | DT_LINE : DT.right | DT_LINE;
			this.T(gr, label, f.small, c.faint, x + i * cw, y, cw, gu(2.3), al);
			this.T(gr, t ? Plays.stamp(t) : 'Not played yet', f.small, t ? c.text : c.faint, x + i * cw, y + gu(2.2), cw, gu(2.5), al);
		});
		if (d.there.length && !this.dry) {
			const ky = y + gu(5.2);
			gr.FillSolidRect(x, ky + px(5), px(2), px(12), c.accent); txt(gr, 'foobar2000', f.small, c.faint, x + px(8), ky, gu(11), gu(2.4));
			gr.FillSolidRect(x + gu(13), ky + px(5), px(2), px(12), mix(c.accent, c.raised, 0.5)); txt(gr, 'Last.fm', f.small, c.faint, x + gu(13) + px(8), ky, gu(10), gu(2.4));
		}
		return y + gu(d.there.length ? 8 : 6);
	}

	// small bars, one per week, month or year (Plays.axis). Plays that were counted without
	// a date (an import of play counts, say) are named underneath.
	playBars(gr, x, y, w, what, bars, undated, all) {
		const c = Theme.c, f = Theme.f, axis = this.d.axis, num = v => v.toLocaleString();
		const { here, lfm } = bars, n = here.length;
		let max = 0, best = 0;
		for (let i = 0; i < n; i++) if (here[i] + lfm[i] > max) { max = here[i] + lfm[i]; best = i; }
		if (!max && undated <= 0) return y;
		const note = max ? `${num(undated)} of ${num(all)} plays ${undated === 1 ? 'has' : 'have'} no date, so ${undated === 1 ? 'it is' : 'they are'} not shown here`
			: all === 1 ? `${what}: the 1 play has no date` : `${what}: none of the ${num(all)} plays has a date`;
		if (!max) { this.T(gr, note, f.small, c.faint, x, y, w, gu(2.3)); return y + gu(3.5); }
		const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
		const name = (i, full) => {
			const t = new Date(axis.from[i]), yr = t.getFullYear();
			if (axis.unit === 'week') return (full ? 'the week of ' : '') + `${t.getDate()} ${MON[t.getMonth()]}`;
			if (axis.unit === 'month') return full ? `${MON[t.getMonth()]} ${yr}` : MON[t.getMonth()] + (i === 0 || t.getMonth() === 0 ? ` '${String(yr).slice(2)}` : '');
			return full || n <= 6 ? String(yr) : `'${String(yr).slice(2)}`;
		};
		this.T(gr, `${what} by ${axis.unit}`, f.small, c.faint, x, y, w, gu(2.3));
		this.T(gr, `most in ${name(best, true)}: ${num(max)}`, f.small, c.dim, x, y, w, gu(2.3), DT.right | DT_LINE);
		y += gu(2.8);
		const H = gu(4.5), gap = n > 30 ? px(1) : px(3), step = (w + gap) / n, bw = Math.max(px(2), Math.floor(step - gap)), at = i => x + Math.round(i * step);
		if (!this.dry) for (let i = 0; i < n; i++) {
			const bx = at(i), hh = Math.round(H * here[i] / max), lh = Math.round(H * lfm[i] / max);
			gr.FillSolidRect(bx, y + H - px(2), bw, px(2), c.line);
			const r = Math.min(px(4), Math.floor(bw / 2));
			if (hh + lh) roundRect(gr, bx, y + H - hh - lh, bw, hh + lh, r, mix(c.accent, c.raised, 0.5));
			if (hh) roundRect(gr, bx, y + H - hh, bw, hh, r, c.accent);
		}
		y += H + px(3);
		if (bw >= gu(axis.unit === 'year' ? 3 : 5)) { // room: a name under every bar
			if (!this.dry) for (let i = 0; i < n; i++) txt(gr, name(i), f.small, i === best ? c.text : c.faint, at(i), y, bw, gu(2.3), DT.center | DT_LINE);
		} else {
			this.T(gr, name(0, axis.unit !== 'week'), f.small, c.faint, x, y, gu(12), gu(2.3));
			this.T(gr, name(n - 1, axis.unit !== 'week'), f.small, c.faint, x + w - gu(12), y, gu(12), gu(2.3), DT.right | DT_LINE);
		}
		if (undated <= 0) return y + gu(3.5);
		this.T(gr, note, f.small, c.faint, x, y + gu(2.6), w, gu(2.3));
		return y + gu(6.1);
	}

	// ---- Your Discogs: in your collection, on your wantlist, or neither, as a badge
	cardDiscogs(gr, x, y, w) {
		const c = Theme.c, f = Theme.f, d = this.d, C = DiscogsCollection;
		y = this.cardTitle(gr, 'Your Discogs', x, y, w);
		const own = d.rid ? C.owned(d.rid) : null, want = d.rid ? C.wanted(d.rid) : null;
		const line = (s, col = c.dim) => { if (!s) return; const n = Math.min(3, Math.max(1, Math.ceil(this.tw(gr, s, f.small) / Math.max(1, w)))); if (!this.dry) gr.GdiDrawText(s, f.small, col, x, y, w, n * gu(2.5), 0x10 | DT.noprefix | 0x8000); y += n * gu(2.5); };
		// the badge, with up to two short lines beside it (under it when there is no room)
		const badge = (text, fill, ink, outline, a = '', b = '') => {
			const bf = f.bodyBold, bh = gu(4), bw = Math.min(w, this.tw(gr, text, bf) + gu(4));
			if (!this.dry) {
				if (outline) gr.DrawRoundRect(x, y, bw, bh, bh / 2, bh / 2, px(1.5), fill);
				else roundRect(gr, x, y, bw, bh, Math.floor(bh / 2), fill);
				txt(gr, text, bf, ink, x, y, bw, bh, DT.center | DT_LINE);
			}
			const sx = x + bw + gu(2), sw = x + w - sx, need = Math.max(a ? this.tw(gr, a, f.small) : 0, b ? this.tw(gr, b, f.small) : 0);
			if (need && need <= sw) {
				this.T(gr, a, f.small, c.text, sx, b ? y - px(1) : y, sw, b ? gu(2.25) : bh, DT_LINE);
				if (b) this.T(gr, b, f.small, c.faint, sx, y + gu(2), sw, gu(2.25), DT_LINE);
				y += bh + gu(1);
			} else { y += bh + gu(1.25); line(a, c.text); line(b); }
		};
		if (!d.rid) { badge('Not matched to Discogs', c.line, c.dim); line('Tag it with foo_discogger to see your collection and wantlist here.', c.faint); }
		else if (!C.data) { badge('Collection not saved yet', c.line, c.dim); line('Settings, Discogs and scrobbling, Update now.', c.faint); }
		else if (own) {
			badge('\u2713  In your collection' + (own.length > 1 ? `  \u00D7${own.length}` : ''), c.accent, c.onAccent, false, `Added ${C.date(own[0].added)}`, d.collFolder ? 'Folder: ' + d.collFolder : '');
			if (own[0].rating) { y += gu(0.5); const lw = this.tw(gr, 'Your Discogs rating', f.small) + gu(1.5); this.T(gr, 'Your Discogs rating', f.small, c.faint, x, y, lw, px(22), DT_LINE); this.stars(gr, own[0].rating, x + lw, y, px(16), c.accent); y += gu(3); }
		} else if (want) {
			badge('\u2661  On your wantlist', c.accent, c.accent, true, `Since ${C.date(want.added)}`, this.waited(want.added));
			line(want.notes);
		} else badge('Not in your collection', c.line, c.dim);
		if (d.collOther) { y += gu(0.75); this.T(gr, 'Other pressings you own', f.small, c.faint, x, y, w, gu(2.3)); y += gu(2.4); line(d.collOther, c.text); }
		y = this.priceStrip(gr, x, y, w);
		if (want && !own) y = this.watchLine(gr, x, y, w, want);
		y = this.shelfRow(gr, x, y, w);
		return y + gu(0.5);
	}
	// how long a record has been on your wantlist, in words
	waited(from) {
		const days = Math.floor((Date.now() - Date.parse(from || '')) / 86400000);
		if (!(days >= 14)) return '';
		const [n, unit] = days < 60 ? [Math.floor(days / 7), 'week'] : days < 730 ? [Math.floor(days / 30.44), 'month'] : [Math.floor(days / 365.25), 'year'];
		return `Waiting ${n} ${unit}${n === 1 ? '' : 's'}`;
	}
	// a record on your wantlist: the most you would pay for it (core/pricewatch.js)
	watchLine(gr, x, y, w, want) {
		if (!PriceWatch.can()) return y;
		const c = Theme.c, f = Theme.f, rid = String(this.d.rid), W = PriceWatch.get(rid), on = this.priceText !== undefined && this.priceRid === rid, h = gu(4);
		const s = on ? this.priceText : W ? DiscogsMarket.money(W.max, '').replace(/[^\d.]/g, '').replace(/\.00$/, '') : '', sign = DiscogsMarket.sign((W && W.cur) || undefined), label = 'Tell me when a copy is under', fw = gu(11);
		const lw = this.tw(gr, label, f.body) + gu(1.25), below = lw + fw > w, bx = below ? x : x + lw, top = y;
		this.T(gr, label, f.body, c.text, x, y, w, h, DT_LINE);
		if (below) y += h;
		if (!this.dry) {
			roundRect(gr, bx, y, fw, h, px(8), on ? c.accent : c.line);
			roundRect(gr, bx + 1, y + 1, fw - 2, h - 2, px(7), this.hits.length === this.hot && !on ? c.hover : c.bg);
			txt(gr, sign + s, f.body, s || on ? c.text : c.faint, bx + gu(1.25), y, fw - gu(2), h, DT_LINE);
			if (on) gr.FillSolidRect(bx + gu(1.25) + textW(gr, sign + s, f.body) + px(1), y + gu(0.9), Math.max(1, px(2)), h - gu(1.8), c.accent);
		}
		this.hit({ x: bx, y, w: fw, h }, () => { this.filtering = false; this.priceRid = rid; this.priceText = s; this.priceWant = want; this.app.repaintRect(this.rect); }, 'The most you would pay. Enter keeps it; empty stops watching');
		const n = PriceWatch.list().length, note = on ? 'Enter to keep it' : W ? 'Watching' : n >= PriceWatch.MAX ? `${n} watched already` : '';
		if (note && bx + fw + gu(1.5) + this.tw(gr, note, f.small) < x + w) this.T(gr, note, f.small, W && !on ? c.accent : c.faint, bx + fw + gu(1.5), y, gu(18), h, DT_LINE);
		return y + h + gu(1);
	}
	keepPrice(yes) {
		if (this.priceText === undefined) return;
		const s = this.priceText; this.priceText = undefined;
		if (yes) { const v = parseFloat(s) || 0, W = PriceWatch.get(this.priceRid); if ((W ? W.max : 0) !== v) PriceWatch.set(this.priceRid, v, this.priceWant); }
		if (this.cardH) this.cardH.clear();
		this.app.repaintRect(this.rect);
	}
	// copies for sale on Discogs and the cheapest one; a click shows them on discogs.com
	priceStrip(gr, x, y, w) {
		const c = Theme.c, f = Theme.f, d = this.d, m = DiscogsMarket.peek(d.rid);
		if (!m) return y;
		y += gu(1);
		const h = gu(7.5), i = this.hits.length, hot = m !== 'wait' && i === this.hot;
		if (!this.dry) roundRect(gr, x, y, w, h, px(10), this.markFill(c, hot));
		if (m === 'wait') this.T(gr, 'Asking Discogs for prices\u2026', f.small, c.faint, x + gu(2), y, w - gu(4), h, DT_LINE);
		else {
			const link = w > gu(52) ? 'See the copies \u2197' : '\u2197', lw = this.tw(gr, link, f.small) + gu(1);
			if (!m.n) this.T(gr, 'No copies for sale right now', f.small, c.dim, x + gu(2), y, w - gu(4) - lw, h, DT_LINE);
			else {
				let cx = x + gu(2);
				const end = x + w - gu(2) - lw;
				for (const [a, b] of [[m.n.toLocaleString(), m.n === 1 ? 'copy for sale' : 'copies for sale'], m.price ? [DiscogsMarket.money(m.price, m.currency), 'cheapest copy'] : null].filter(Boolean)) {
					const tw = Math.max(this.tw(gr, a, f.title), this.tw(gr, b, f.small)) + gu(1);
					this.T(gr, a, f.title, c.text, cx, y + gu(0.9), Math.min(tw, end - cx), gu(3.5), DT_LINE);
					this.T(gr, b, f.small, c.dim, cx, y + gu(4.3), Math.min(tw, end - cx), gu(2.4), DT_LINE);
					cx += Math.max(tw + gu(2), gu(19));
				}
			}
			this.T(gr, link, f.small, c.accent, x, y, w - gu(2), h, DT.right | DT_LINE);
			this.hit({ x, y, w, h }, () => Actions.openDiscogs('sell/release', d.rid), 'See the copies for sale on discogs.com');
		}
		return y + h + gu(1);
	}
	// covers of your other records by this artist, or on this label
	shelfRow(gr, x, y, w) {
		const c = Theme.c, f = Theme.f, d = this.d, sh = d.shelf;
		if (!sh) return y;
		y += gu(1);
		const sums = [sh.owned ? `${sh.owned.toLocaleString()} owned` : '', sh.wanted ? `${sh.wanted.toLocaleString()} wanted` : ''].filter(Boolean).join('  \u00B7  '), sw = this.tw(gr, sums, f.small) + gu(2);
		this.T(gr, `${sh.name} on your ${sh.owned ? 'shelf' : 'wantlist'}`, f.bodyBold, c.text, x, y, w - sw, gu(3), DT_LINE);
		this.T(gr, sums, f.small, c.dim, x, y, w, gu(3), DT.right | DT_LINE);
		y += gu(3.75);
		const gap = gu(1.5), n = Math.max(3, Math.min(8, Math.floor((w + gap) / (gu(12) + gap)))), s = Math.min(gu(16), Math.floor((w - (n - 1) * gap) / n));
		if (!this.dry) DiscogsCollection.shelfPick(sh.list, n).forEach((e, k) => {
			const bx = x + k * (s + gap), i = this.hits.length, hot = i === this.hot, title = Names.strip(e.title || '') || 'Untitled';
			drawCover(gr, this.shelfCover(e, s), bx, y, s);
			if (!e.mine) {
				const q = gu(3), hx = bx + s - q - gu(0.75), hy = y + gu(0.75);
				roundRect(gr, hx, hy, q, q, Math.floor(q / 2), rgb(0, 0, 0, 170));
				const ink = drawHeart(gr, f.small, -gu(20), hy, q, c.accent); // measured off to the side, then centred
				drawHeart(gr, f.small, hx + Math.round((q - ink.w) / 2), hy, q, rgb(255, 255, 255));
			}
			txt(gr, title, f.small, hot ? c.accent : c.text, bx, y + s + px(4), s, gu(2.3));
			txt(gr, [e.mine ? 'Owned' : 'Wanted', e.year || ''].filter(Boolean).join(' \u00B7 '), f.small, c.faint, bx, y + s + px(4) + gu(2.3), s, gu(2.3));
			this.hit({ x: bx, y, w: s, h: s + gu(5) }, () => { const t = DiscogsCollection.libraryTrack(e.id); if (t) this.showItem(t); else Actions.openDiscogs('release', e.id); },
				[title, [Names.strip(e.label || ''), e.catno, e.format].filter(Boolean).join('  \u00B7  '), 'Click to open it: here when the files are in your library, else on discogs.com'].filter(Boolean).join('\n'));
		});
		return y + s + gu(5);
	}
	// a shelf record's cover: from your files, else Discogs' small picture of it, kept on disk
	shelfCover(e, size) {
		const m = this.shelfCovers || (this.shelfCovers = new ImageCache(4)), k = e.id + '|' + size, v = m.get(k);
		if (v !== undefined) return v;
		m.set(k, null);
		window.SetTimeout(() => {
			const show = img => { if (!img) return; m.set(k, img); this.app.repaintRect(this.rect); };
			const h = DiscogsCollection.libraryTrack(e.id);
			if (h) { Covers.get('shelf|' + k, fb.TitleFormat('[%album artist%]$char(2)[%album%]$char(2)[%discogs_release_id%]').EvalWithMetadb(h), size, h, img => (img ? show(img) : this.shelfThumb(e).then(t => show(makeThumb(t, size)), () => {}))); return; }
			this.shelfThumb(e).then(t => show(makeThumb(t, size)), () => {});
		}, 20);
		return null;
	}
	shelfThumb(e) { return DiscogsCollection.thumb(e); }
	pricesArrived(rid) {
		if (!this.d || String(this.d.rid) !== String(rid)) return;
		if (this.cardH) this.cardH.clear();
		if (this.rect && this.app.screenId === 'details') this.app.repaintRect(this.rect);
	}

	// ---- Track and file: the sound as badges, then the rest
	cardFile(gr, x, y, w) {
		const c = Theme.c, f = Theme.f, d = this.d;
		y = this.cardTitle(gr, 'Track and file', x, y, w, d.size || '');
		let sx = x;
		const bh = px(26);
		if (d.q) { const bw = this.dry ? badgeWidth(gr, d.q, bh) : drawQualityBadge(gr, d.q, sx, y + px(3), bh); sx += bw + gu(2); }
		const spec = [d.rate, d.bits].filter(Boolean).join('  /  ');
		if (spec) { const sf = this.font(px(22), 1), sw = this.tw(gr, spec, sf) + gu(2); this.T(gr, spec, sf, c.text, sx, y, sw, gu(4.5)); sx += sw + gu(1); }
		for (const chip of [d.codecText, kbps(d.bitrate), d.channels].filter(Boolean)) {
			const cw = this.tw(gr, chip, f.small) + gu(2), ch = gu(3);
			if (sx + cw > x + w) { sx = x; y += gu(5); }
			this.R(gr, sx, y + Math.round((gu(4.5) - ch) / 2), cw, ch, px(6), c.hover);
			this.T(gr, chip, f.small, c.text, sx, y + Math.round((gu(4.5) - ch) / 2), cw, ch, DT.center | DT_LINE);
			sx += cw + px(6);
		}
		y += gu(6);
		return this.tiles(gr, x, y, w, [['Position', d.position], ['Disc', d.disc], ['Length', d.length], ['Artist', d.artist], ['Featuring', d.featuring],
			['Vocals', d.vocals], ['Remixed by', d.remixedBy], ['Section', d.heading], ['Composer', d.composer], ['BPM', d.bpm], ['Key', d.key],
			['ReplayGain', d.rgText], ['Encoder', d.tool]]);
	}

	// the Discogs ids as one row of link chips
	discogsLinks(gr, x, y, w) {
		const c = Theme.c, f = Theme.f, d = this.d, h = gu(3), gap = px(6);
		const links = [['Release', d.rid, 'release'], ['Master', d.mid, 'master'], ['Artist', d.aid, 'artist'], ['Label', d.lid, 'label']].filter(l => l[1]);
		if (!links.length) return y;
		let cx = x;
		for (const [name, id, kind] of links) {
			const label = `${name} ${id}  \u2197`, cw = this.tw(gr, label, f.small) + gu(2);
			if (cx + cw > x + w) { cx = x; y += h + gap; }
			const i = this.hits.length;
			if (!this.dry) {
				roundRect(gr, cx, y, cw, h, px(6), i === this.hot ? c.accent : c.accentSoft);
				txt(gr, label, f.small, i === this.hot ? c.onAccent : c.accent, cx + gu(1), y, cw - gu(2), h);
			}
			this.hit({ x: cx, y, w: cw, h }, () => Actions.openDiscogs(kind, id), `Open this ${kind} on discogs.com`);
			cx += cw + gap;
		}
		return y + h + gu(1);
	}

	chips(gr, x, y, w, items) {
		const c = Theme.c, f = Theme.f, h = gu(3), gap = px(6);
		let cx = x;
		for (const v of items) {
			const cw = Math.min(w, textW(gr, v, f.small) + gu(2));
			if (cx + cw > x + w) { cx = x; y += h + gap; }
			roundRect(gr, cx, y, cw, h, px(6), c.raised);
			txt(gr, v, f.small, c.text, cx + gu(1), y, cw - gu(2), h);
			cx += cw + gap;
		}
		return y + h + gu(1);
	}

	button(gr, label, x, y, w, run, tip) {
		const c = Theme.c, i = this.hits.length, h = gu(4);
		roundRect(gr, x, y, w, h, px(8), i === this.hot ? c.hover : c.raised);
		txt(gr, label, Theme.f.small, c.text, x + gu(2), y, w - gu(4), h);
		this.hits.push({ r: { x, y, w, h }, run, tip: tip || '' });
	}

	// ------------------------------------------------------------ input
	hitAt(x, y) { return this.hits.findIndex(k => inRect(x, y, k.r)); }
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
		const i = this.hitAt(x, y);
		if (i !== this.hot) { this.hot = i; this.app.repaintRect(this.rect); }
		this.app.tooltip(i >= 0 ? this.hits[i].tip : '');
	}
	leave() { if (this.hot !== -1) { this.hot = -1; this.app.repaintRect(this.rect); } }
	up(x, y) {
		if (this.sb.up()) { this.app.repaintRect(this.rect); return; }
		const i = this.hitAt(x, y), run = i >= 0 && this.hits[i].run;
		this.keepPrice(true); // a click anywhere else keeps the price you typed
		if (run) run();
	}
	// clamp to the page height from the last paint, so scrolling past the end
	// never draws a frame that is too far down (that made the page bounce)
	// one page (less a little, to keep your place) in turns of the wheel
	pageSteps() { return this.rect ? Math.max(1, (this.rect.h - gu(5)) / gu(10)) : 1; }
	wheel(step) {
		Glide.by(this, 'scroll', -step * gu(10), v => Math.max(0, Math.min(Math.max(0, this.contentH - this.rect.h), v)), () => this.app.repaintRect(this.rect));
	}

	// F (or a click on the heading) starts filtering the tag list; while
	// filtering, typed keys go to the filter, not to screen shortcuts.
	key(vkey) {
		if (utils.IsKeyPressed(0x11) || utils.IsKeyPressed(0x12)) return false;
		if (this.priceText !== undefined) {
			if (vkey === 0x0D || vkey === 0x1B) this.keepPrice(vkey === 0x0D);
			else if (vkey === 0x08) { this.priceText = this.priceText.slice(0, -1); this.app.repaintRect(this.rect); }
			return true;
		}
		if (!this.filtering) {
			if (vkey === 0x46) { this.filtering = true; this.skipChar = true; this.app.repaintRect(this.rect); return true; }
			if (vkey === 0x1B && this.filter) { this.filter = ''; this.app.repaintRect(this.rect); return true; }
			return false;
		}
		if (vkey === 0x1B) { this.filtering = false; this.filter = ''; }
		else if (vkey === 0x0D) this.filtering = false;
		else if (vkey === 0x08) this.filter = this.filter.slice(0, -1);
		this.app.repaintRect(this.rect);
		return true;
	}
	char(code) {
		if (this.skipChar) { this.skipChar = false; return; }
		if (this.priceText !== undefined) {
			const s = (this.priceText + String.fromCharCode(code)).replace(',', '.');
			if (/^\d{1,6}(?:\.\d{0,2})?$/.test(s)) { this.priceText = s; this.app.repaintRect(this.rect); }
			return;
		}
		if (!this.filtering || code < 32) return;
		this.filter = (this.filter + String.fromCharCode(code)).toLowerCase().slice(0, 60);
		this.app.repaintRect(this.rect);
	}

	// callbacks
	nowPlayingChanged() { if (this.follow) { this.d = null; this.trackKey = ''; if (this.app.screenId === 'details') this.pick(true); } }
	// a release picked elsewhere (the Library) stays until the selection or follow mode changes
	showItem(h) { this.pinned = h; this.follow = false; this.trackKey = ''; this.scroll = 0; this.pick(true); this.app.repaintRect(this.rect); }

	focusChanged() { this.pinned = null; if (!this.follow || !fb.IsPlaying) { this.trackKey = ''; if (this.app.screenId === 'details') { this.pick(false); this.app.repaintRect(this.rect); } } }
	metadbChanged() { if (this.h) { this.trackKey = ''; if (this.app.screenId === 'details') { this.pick(true); this.app.repaintRect(this.rect); } } }
}

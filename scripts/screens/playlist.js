'use strict';
// Playlist screen: album sidebar + full-width, grouped track list.
//
// - Sidebar: cover, album, artist, year, and the Discogs record as small labels
//   (catalogue number, label, country, format, released, genre, style, quality,
//   rating), with links to the release and master pages on discogs.com.
// - List: grouped by the chosen preset (see core/grouping.js). Inside a group:
//   album lines when the group holds several albums, then vinyl sides / discs as
//   section breaks. Each track has a quiet play-count bar; numbers on hover.
// All row text is read in ONE batch when the playlist or grouping changes.

// t[0] pos  t[1] title  t[2] artist  t[3] album artist  t[4] album  t[5] length
// t[6] plays  t[7] last.fm  t[8] date  t[9] release id  t[10] track position
// t[11] disc  t[12] seconds  t[13] group key  t[14] group title  t[15] group detail  t[16] cat. no.
// t[17] labels  t[18] series  t[19] audio quality (see core/labels.js)
// t[20] Discogs label IDs  t[21] Discogs artist ID  t[22] album artist as shown
// t[26] folder path  t[27] folder name (two copies of one release are told apart by folder;
// a release with a folder for each disc goes by the first of them, see core/discs.js)
// t[30] 'Disc 6' in a box where every disc has a title of its own  t[31] the box's own folder, for its cover
// t[28] album artists, t[29] artists, several joined by \u0003 (for artists you love)
// t[32] who a track is by, when that is not the album's artist (all of them without grouping)
// (Names: shown without Discogs' (2), with a hint when two share a name)
const PL_FIELDS = g => [
	TAG.POS, '%title%', '%artist%', '%album artist%', '%album%', '%length%',
	Settings.get('stats.playCount'), Settings.get('stats.lastfmCount'), TAG.YEAR, '%discogs_release_id%',
	TAG.POS, '%discnumber%', '%length_seconds%',
	g.key || '[]', g.title || '[]', g.detail || '[]', '$if2(%discogs_catalog%,%catalognumber%)',
	'$if2($meta_sep(discogs_label,$char(3)),$meta_sep(label,$char(3)))', '$meta_sep(discogs_series,$char(3))', TF_QUALITY,
	'$meta_sep(discogs_label_id,$char(3))', '%discogs_artist_id%',
	'[]', '$if2(%discogs_format%,%media%)', // t[22] is filled in below; t[23] what it was issued on
	PLAYS_TF_LOCAL, PLAYS_TF_LFM, // t[24] t[25]: every play here and on Last.fm (Enhanced Playback Statistics), folded into t[6] t[7] below
	'$directory_path(%path%)', '$directory(%path%)',
	'$if2($meta_sep(album artist,$char(3)),%album artist%)', '$if2($meta_sep(artist,$char(3)),%artist%)',
].join('$char(1)');

// what a row says besides its title: read for a track when its row is first drawn
const ROW_FACTS = () => fb.TitleFormat(['[' + Settings.get('stats.lastPlayed') + ']', PLAYS_TF_LOCAL, PLAYS_TF_LFM, '[%discogs_track_credits%]', '[%discogs_credit_remixed_by%]', '[%discogs_credit_featuring%]', '[%discogs_credit_vocals%]', '[%album artist%]', '[%album%]'].join('$char(1)'));
// the credits that say most about a track come first
const ROLE_ORDER = [/remix|edit/i, /feat/i, /vocal|voice|rap|sung/i, /produc/i, /writ|compos|lyric|music by|words/i, /arrang/i];
const roleRank = r => { const n = ROLE_ORDER.findIndex(k => k.test(r)); return n < 0 ? ROLE_ORDER.length : n; };
// plays beside a track: here, or on Last.fm when there are none here
const playsText = (n, lfm) => (n ? `${n.toLocaleString()} ${n === 1 ? 'play' : 'plays'}` : lfm ? `${lfm.toLocaleString()} on Last.fm` : '');
// when a track was last played, in a few words
function lastPlayedText(ms) {
	if (!ms) return '';
	const day = t => { const d = new Date(t); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000); }, n = day(Date.now()) - day(ms);
	if (n <= 0) return 'today';
	if (n === 1) return 'yesterday';
	if (n < 14) return `${n} days ago`;
	if (n < 60) return `${Math.floor(n / 7)} weeks ago`;
	const d = new Date(ms);
	return n < 365 ? `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]} ${d.getFullYear()}` : String(d.getFullYear());
}

const SIDEBAR_FIELDS = [
	['label', '$meta_sep(discogs_label,$char(10))'], ['catno', '%discogs_catalog%'], ['country', '%discogs_country%'],
	['format', '%discogs_format%'], ['released', TAG.RELEASED_SHOW], ['genre', TAG.GENRE],
	['style', TAG.STYLE], ['rating', '%discogs_rating%'], ['votes', '%discogs_votes%'],
	['rid', '%discogs_release_id%'], ['mid', '%discogs_master_release_id%'], ['series', '$meta_sep(discogs_series,$char(3))'], ['q', TF_QUALITY], ['lid', '$meta_sep(discogs_label_id,$char(3))'], ['aid', '%discogs_artist_id%'],
	['quality', '%codec%[ · $if($info(bitspersample),$info(bitspersample)/)$div($info(samplerate),1000).$left($mod($info(samplerate),1000),1) kHz][ · %bitrate% kbps]'],
	['artist', '%album artist%'], ['album', '%album%'], ['date', TAG.YEAR],
	['notes', '$meta_sep(discogs_release_notes,$crlf())'], ['credits', '%discogs_release_credits%'], ['profile', '$meta_sep(discogs_artist_profile,$crlf())'],
];
const CHIP_LABEL = { catno: 'Cat. no.', label: 'Label', country: 'Country', format: 'Format', released: 'Released', genre: 'Genre', style: 'Style', quality: 'Quality' };
const albumKey = t => t[3] + '\u0002' + t[4] + '\u0002' + t[9] + '\u0002' + t[26];

class PlaylistScreen {
	constructor(app) {
		this.app = app; this.rect = null; this.pl = -1; this.items = null;
		this.tracks = []; this.rows = []; this.totalH = 0; this.maxPlays = 1; this.group = GROUPINGS[0];
		this.scroll = 0; this.sb = new SkinScroll(); this.hover = -1; this.dirty = true; this.info = '';
		this.playing = -1; this.side = null; this.sideKey = '';
		this.covers = new ImageCache(8); this.groupCovers = new ImageCache(24);
		this.links = []; this.hotLink = -1; this.groupBtn = null;
		// groups folded or unfolded by hand, per playlist and grouping (the rest
		// follow "Groups start collapsed"); kept while foobar2000 runs
		this.folds = new Map();
		this.facts = new Map(); this.factGen = 0; this.factTf = null; this.hotAlso = -1; // what the rows say besides titles
	}

	layout(x, y, w, h) {
		this.rect = { x, y, w, h };
		const sideW = w > px(980) ? Math.max(gu(36), Math.min(gu(46), Math.floor(w * 0.25))) : 0;
		this.sideR = sideW ? { x, y, w: sideW, h } : null;
		const lx = x + sideW;
		this.headR = { x: lx + gu(3), y: y + gu(2), w: w - sideW - gu(6), h: gu(6) };
		this.listR = { x: lx + gu(2), y: y + gu(9), w: w - sideW - gu(5), h: h - gu(10) };
		this.clampScroll();
	}

	rowHeight(t, fav) {
		switch (t) {
			case 'group': return Settings.get('grouping.covers') ? gu(fav ? 10 : 8) : gu(fav ? 6 : 5);
			case 'album': return gu(4);
			case 'section': return gu(3) + px(4);
			case 'who': return gu(fav ? 8 : 6);
			case 'year': return gu(4.5);
			default: return gu(4);
		}
	}

	// ------------------------------------------------------------ data
	load() {
		const t0 = Date.now();
		this.pl = plman.ActivePlaylist;
		this.tracks = []; this.rows = []; this.info = ''; this.span = null; this.factGen++; // (what the rows say stays, and is read again behind them)
		const name = this.pl >= 0 ? plman.GetPlaylistName(this.pl) : '';
		this.group = Grouping.forPlaylist(name);
		if (this.pl >= 0) {
			this.items = plman.GetPlaylistItems(this.pl);
			this.tracks = fb.TitleFormat(PL_FIELDS(this.group)).EvalWithMetadbs(this.items).map(s => s.split('\u0001'));
			const discs = Discs.join(this.tracks.map(t => [Discs.rel(t[9], t[3], t[4]), t[26], t[11], t[0], t[1], t[4]]));
			this.chron = this.group.chron ? Chron.read(this.items, this.group.chron, discs) : null;
			if (this.chron && !this.chron.sorted && !this.ordering && Chron.sort(this.pl, this.chron)) {
				// now in release order: read it again (tracks just added are where they belong)
				if (this.newAt && this.newAt.pl === this.pl) { const at = this.chron.order.indexOf(this.newAt.i); if (at >= 0) this.newAt.i = at; }
				this.ordering = true; try { this.load(); } finally { this.ordering = false; }
				return;
			}
			if (!this.chron && this.untangleCopies(discs)) return; // the playlist was reordered; it loads again
			// names without Discogs' (2); groups of the same label or artist merge,
			// different ones that share a name stay apart (see core/names.js)
			const gid = this.group.id, memo = new Map();
			const once = (k, f) => { let v = memo.get(k); if (v === undefined) memo.set(k, (v = f())); return v; };
			const lfm = LastfmCounts.has(); // imported Last.fm counts (core/lastfm.js), matched on artist and title
			const perFile = Discs.byFolder(this.group), joinedAlbums = new Map();
			// "Album (Disc 1)" and "Album (Disc 2)" as album names in one release: both are "Album"
			this.tracks.forEach((t, i) => { if (discs[i].joined && !perFile) { const k = discs[i].home; if (!joinedAlbums.has(k)) joinedAlbums.set(k, new Set()); joinedAlbums.get(k).add(t[4]); } });
			for (const [k, set] of joinedAlbums) { const s = set.size > 1 ? [...set].map(a => Discs.name(a).text || a) : []; joinedAlbums.set(k, s.length && s.every(a => a === s[0]) ? s[0] : ''); }
			// a box where every disc has its own title (singles): the box needs one, and its numbers
			const boxes = new Map();
			if (!perFile) this.tracks.forEach((t, i) => {
				const k = discs[i].home; if (!discs[i].joined || joinedAlbums.get(k) !== '') return;
				let b = boxes.get(k); if (!b) boxes.set(k, b = { t, box: discs[i].box, albums: new Set(), cats: new Set() });
				b.albums.add(t[4]); if (t[16] && t[16] !== '?') b.cats.add(t[16]);
			});
			for (const [k, b] of boxes) {
				if (b.albums.size < 2) { boxes.delete(k); continue; }
				const mine = DiscogsCollection.owned(b.t[9]) || DiscogsCollection.wanted(b.t[9]), e = Array.isArray(mine) ? mine[0] : mine;
				b.title = (e && e.title) || Discs.boxTitle(b.box, b.t[3]) || `${b.t[4]} and ${b.albums.size - 1} more`;
				b.cat = b.cats.size > 1 ? Discs.range([...b.cats]) : null;
			}
			// what tells the copies of one release apart: the folder's name, or with the one it is in when that is the same
			const places = new Map();
			this.tracks.forEach((t, i) => {
				const d = discs[i]; if (!(d.copies > 1)) return;
				let p = places.get(t[9]); if (!p) places.set(t[9], p = new Map());
				let q = p.get(d.home); if (!q) p.set(d.home, q = { name: d.name, dirs: new Set() });
				q.dirs.add(t[26]);
			});
			for (const p of places.values()) {
				const l = [...p.values()]; if (new Set(l.map(q => q.name)).size === l.length) continue;
				for (const q of l) q.home = Dupes.top([...q.dirs]);
				for (const q of l) q.name = Dupes.short(q.home, l);
			}
			const chron = this.chron, whoName = LovedLabels.normArtist;
			this.tracks.forEach((t, ti) => {
				// counts: the larger of Playback Statistics and Enhanced's list of plays (core/plays.js)
				if (t[24]) t[6] = String(Math.max(parseInt(t[6], 10) || 0, Plays.count(t[24])));
				if (t[25]) t[7] = String(Math.max(parseInt(t[7], 10) || 0, Plays.count(t[25])));
				t[24] = t[25] = '';
				if (lfm) t[7] = String(LastfmCounts.best(t[7], t[2] || t[3], t[1]));
				const aid = once('i' + t[3] + '|' + t[21], () => Names.sure(t[3], Names.ids(t[21])));
				t[2] = once('a' + t[2], () => Names.strip(t[2]));
				t[22] = once('A' + t[3] + '|' + aid, () => Names.show('artist', t[3], aid));
				t[3] = once('a' + t[3], () => Names.strip(t[3]));
				t[32] = t[2] && t[2] !== '?' && (!this.group.key || once('w' + t[2], () => whoName(t[2]) || t[2]) !== once('w' + t[3], () => whoName(t[3]) || t[3])) ? 'by ' + t[2] : '';
				t[15] = once('d' + t[15], () => Names.strip(t[15]).replace(/^[\s\u00B7]+|[\s\u00B7]+$/g, '')); // (no dot in front when a part is missing)
				if (t[16].includes(',') && t[15].includes(t[16])) t[15] = t[15].replace(t[16], () => splitLabels(t[16]).join(', ')); // two labels, one number: said once
				const d = discs[ti];
				if (perFile) { if (gid === 'albumdisc' && d.joined && !parseInt(t[11], 10)) t[14] += '  \u00B7  Disc ' + d.disc; }
				else {
					if (t[13].endsWith('|' + t[26])) t[13] = t[13].slice(0, -t[26].length) + d.home;
					t[26] = d.home; t[27] = d.name; t[11] = String(d.disc);
					const one = d.joined && joinedAlbums.get(d.home);
					if (one) { if (gid === 'album') t[13] = t[13].replace(t[4], () => one); if (t[14] === t[4]) t[14] = one; t[4] = one; }
					const box = boxes.get(d.home), rel = gid === 'release' || !!chron;
					if (d.around && whoName(d.box) !== whoName(t[3]) && (rel || (gid === 'album' && !box))) t[31] = d.around;
					if (box) {
						t[30] = 'Disc ' + d.disc;
						if (rel) { t[14] = box.title; if (box.cat !== null && t[16]) t[15] = t[15].replace(splitLabels(t[16]).join(', '), () => box.cat).split(/\s*\u00B7\s*/).filter(Boolean).join('  \u00B7  '); }
					}
				}
				// the same release twice: its headers name the folder
				if (d.copies > 1 && t[27]) t[15] = (t[15] ? t[15] + '  \u00B7  ' : '') + 'folder: ' + ((places.get(t[9]) || new Map()).get(d.home) || { name: t[27] }).name;
				if (gid === 'label' || gid === 'labelcat') {
					const ls = once('L' + t[17] + '|' + t[20], () => Names.showLabels(t[17].split('\u0003').join(', '), t[20]));
					t[14] = gid === 'label' ? (ls || 'No label') : ls + (t[16] ? '  \u00B7  ' + t[16] : '');
					t[13] = gid === 'label' ? ls : ls + '|' + t[16];
				} else if (gid === 'artist') { t[13] = t[22]; t[14] = t[22]; }
				// under an artist's name, a release says who made it only when that is not the artist alone
				if (chron && chron.mode === 'artist' && whoName(t[3]) !== whoName(chron.info[ti].raw)) t[15] = [t[22], t[15]].filter(Boolean).join('  \u00B7  ');
			});
			this.info = this.items.Count + (this.items.Count === 1 ? ' track' : ' tracks') + '  ·  ' + utils.FormatDuration(this.items.CalcTotalDuration());
			if (chron) {
				const all = { from: '', to: '' };
				for (const s of chron.sum.values()) { if (s.from && (!all.from || s.from < all.from)) all.from = s.from; if (s.to > all.to) all.to = s.to; }
				if (all.from) this.info += '  ·  ' + Chron.span(all);
				if (!chron.sorted) this.info += '  ·  this playlist sets its own order';
			}
			// copies that are not in the library: compared here, also with one that is
			const own = fb.CreateHandleList(), some = this.tracks.map((t, i) => (discs[i].copies > 1 && t[9] && t[9] !== '?' ? t[9] : '')), out = new Set(some.filter((rid, i) => rid && !fb.IsMetadbInMediaLibrary(this.items[i])));
			if (out.size) some.forEach((rid, i) => { if (out.has(rid)) own.Add(this.items[i]); });
			this.dupes = own.Count > 1 ? Dupes.find(fb.TitleFormat(Dupes.fields()).EvalWithMetadbs(own)) : null;
		} else this.chron = null;
		const grouped = !!this.group.key, sections = Settings.get('grouping.sections');
		// first pass: group runs, albums per group, discs per album
		const albumsInGroup = [], maxDisc = {}, sideDisc = {}, manySides = {}, albumQ = {}, albumLoved = {}, albumFav = {}, albumOff = {}, albumColl = {}, albumHome = {}, albumMedia = {}, albumDupe = {};
		let gi = -1, lastKey = null;
		for (const t of this.tracks) {
			if (!grouped || t[13] !== lastKey || gi < 0) { gi++; albumsInGroup[gi] = new Set(); lastKey = t[13]; }
			albumsInGroup[gi].add(albumKey(t));
			const k = albumKey(t), q = audioQuality(t[19]);
			const dn = parseInt(t[11], 10) || 1, sd = Discs.SIDE.exec(t[10] || '');
			maxDisc[k] = Math.max(maxDisc[k] || 1, dn);
			if (sd) { const s = k + '|' + sd[1].toUpperCase(); if (!(s in sideDisc)) sideDisc[s] = dn; else if (sideDisc[s] !== dn) manySides[k] = true; } // every record has its own side A
			albumQ[k] = k in albumQ ? mergeQuality(albumQ[k], q) : q;
			if (!(k in albumLoved)) albumLoved[k] = LovedLabels.match(t[17], t[18]);
			if (!(k in albumFav)) albumFav[k] = LovedLabels.artist(t[28], t[21]);
			if (!(k in albumHome)) albumHome[k] = Theme.callout(t[17], t[18]); // the label the theme is after
			if (!(k in albumMedia)) albumMedia[k] = Media.kindOf(t[23]);
			if (!(k in albumDupe)) albumDupe[k] = t[9] && t[9] !== '?' ? Dupes.of(t[9], t[26], this.dupes) : null;
			albumOff[k] = (albumOff[k] !== false) && (!t[9] || t[9] === '?'); // no Discogs release id on any track
			if (!(k in albumColl) && t[9] && t[9] !== '?') albumColl[k] = DiscogsCollection.owned(t[9]) ? 'own' : DiscogsCollection.wanted(t[9]) ? 'want' : '';
		}
		// a group is marked when all its albums are on the same loved label
		const groupMark = albumsInGroup.map(set => {
			const ks = [...set], loved = albumLoved[ks[0]], fav = albumFav[ks[0]];
			const dupe = albumDupe[ks[0]];
			return { dupe: dupe && ks.every(k => albumDupe[k] && albumDupe[k].me === dupe.me) ? dupe : null, fav: fav && ks.every(k => albumFav[k] === fav) ? fav : null, loved: loved && ks.every(k => albumLoved[k] === loved) ? loved : null, q: ks.map(k => albumQ[k]).reduce((a, b) => (a === null ? b : mergeQuality(a, b)), null) || '', off: ks.every(k => albumOff[k]), home: ks.every(k => albumHome[k]), media: ks.every(k => albumMedia[k] === albumMedia[ks[0]]) ? albumMedia[ks[0]] : '', coll: ks.every(k => albumColl[k] === 'own') ? 'own' : ks.every(k => albumColl[k] === 'want') ? 'want' : '' };
		});
		// in release order the artist (or label) has a line of its own: not on every release too
		if (this.chron) for (const m of groupMark) { m.mine = this.chron.mode === 'artist' ? m.fav : m.loved; if (this.chron.mode === 'artist') m.fav = null; else m.loved = null; }
		this.pass = { albumsInGroup, maxDisc, manySides, albumQ, albumLoved, albumFav, albumOff, albumColl, albumHome, albumMedia, albumDupe, groupMark, grouped, sections };
		this.buildRows();
		this.updatePlaying();
		this.dirty = false;
		const add = this.newAt;
		if (add && (add.pl !== this.pl || this.tracks.length > add.n)) {
			this.newAt = null;
			if (add.pl === this.pl && add.i < this.tracks.length) { plman.SetPlaylistFocusItem(this.pl, add.i); this.ensureVisible(add.i); }
		}
		this.clampScroll();
		this.sideKey = ''; // its track count can have changed
		this.pickSidebarTrack();
		log(`playlist: ${this.tracks.length} tracks, grouping ${this.group.id}, ${this.rows.length} rows in ${Date.now() - t0} ms`);
	}

	foldSet() {
		const k = (this.pl >= 0 ? plman.GetPlaylistName(this.pl) : '') + '\u0001' + this.group.id;
		if (!this.folds.has(k)) this.folds.set(k, new Set());
		return this.folds.get(k);
	}
	isFolded(key) { return this.foldSet().has(key) !== !!Settings.get('grouping.collapsed'); }

	// headings above and inside the groups (an artist, a year, an album) that are folded away
	headFolds() {
		const k = (this.pl >= 0 ? plman.GetPlaylistName(this.pl) : '') + '\u0001' + this.group.id + '\u0001heads';
		if (!this.folds.has(k)) this.folds.set(k, new Set());
		return this.folds.get(k);
	}

	// rows from the tracks; a folded group or heading shows only its own row
	buildRows() {
		const { albumsInGroup, maxDisc, manySides, albumQ, albumLoved, albumFav, albumOff, albumColl, albumHome, albumMedia, albumDupe, groupMark, grouped, sections } = this.pass;
		this.rows = [];
		let gi = -1, lastKey = null, folded = false, head = null, alb = null;
		const shut = this.headFolds();
		let lastAlbum = null, lastSection = null;
		this.maxPlays = 1;
		this.maxLfm = this.tracks.reduce((m, t) => ((parseInt(t[6], 10) || 0) ? m : Math.max(m, parseInt(t[7], 10) || 0)), 0); // for the width of the plays column
		const chron = this.chron, open = { who: null, year: null }; // the headings above the groups, in release order
		const heading = (kind, row) => { if (kind === 'who') open.year = null; open[kind] = row; row.folded = shut.has(row.fold); if (kind === 'who' || !open.who.folded) this.rows.push(row); };
		this.tracks.forEach((t, i) => {
			if (grouped && (t[13] !== lastKey || gi < 0)) {
				gi++; lastKey = t[13]; lastAlbum = null; lastSection = null; alb = null;
				folded = this.isFolded(t[13]);
				if (chron) {
					const e = chron.info[i], yk = e.comp ? 'comp' : e.year;
					if (!open.who || open.who.key !== e.who) heading('who', { t: 'who', i, last: i, key: e.who, fold: 'who|' + e.who, name: e.name, sum: chron.sum.get(e.who), mine: groupMark[gi].mine, fav: chron.mode === 'artist' ? groupMark[gi].mine : null, albums: 0, hide: false });
					if (!open.year || open.year.key !== yk) heading('year', { t: 'year', i, last: i, key: yk, fold: 'year|' + e.who + '|' + yk, label: e.comp ? 'Compilations' : e.year || 'No date', albums: 0 });
					open.who.albums++; open.year.albums++;
				}
				head = { t: 'group', i, last: i, g: gi, key: t[13], folded, albums: albumsInGroup[gi].size, fav: groupMark[gi].fav, loved: groupMark[gi].loved, q: groupMark[gi].q, off: groupMark[gi].off, coll: groupMark[gi].coll, home: groupMark[gi].home, media: groupMark[gi].media, dupe: groupMark[gi].dupe };
				if (!chron || !(open.who.folded || open.year.folded)) this.rows.push(head);
			} else if (!grouped && gi < 0) gi = 0;
			if (head) head.last = i;
			if (chron) open.who.last = open.year.last = i;
			if (folded || (chron && (open.who.folded || open.year.folded))) { this.maxPlays = Math.max(this.maxPlays, parseInt(t[6], 10) || 0); return; }
			const ak = albumKey(t);
			if (ak !== lastAlbum) {
				if (grouped && albumsInGroup[gi] && albumsInGroup[gi].size > 1) { const fold = 'album|' + t[13] + '|' + ak; const inBox = !!t[30] && (chron || this.group.id === 'release'); this.rows.push(alb = inBox ? { t: 'album', i, last: i, fold, folded: shut.has(fold), inBox } : { t: 'album', i, last: i, fold, folded: shut.has(fold), fav: groupMark[gi].fav ? null : albumFav[ak], loved: albumLoved[ak], q: albumQ[ak], off: albumOff[ak], coll: albumColl[ak], home: albumHome[ak], media: albumMedia[ak], dupe: groupMark[gi].dupe ? null : albumDupe[ak] }); }
				lastAlbum = ak; lastSection = null;
			}
			if (alb) { alb.last = i; if (alb.folded) { this.maxPlays = Math.max(this.maxPlays, parseInt(t[6], 10) || 0); return; } }
			if (sections && grouped) {
				const m = Discs.SIDE.exec(t[10] || '');
				const sec = m ? (manySides[ak] ? 'Disc ' + (parseInt(t[11], 10) || 1) + '  \u00B7  ' : '') + 'Side ' + m[1].toUpperCase() : (maxDisc[ak] > 1 && !t[30] ? 'Disc ' + (parseInt(t[11], 10) || 1) : null);
				if (sec && sec !== lastSection) this.rows.push({ t: 'section', label: sec });
				if (sec) lastSection = sec;
			}
			// a loved artist's track where no banner says so (no grouping, a compilation)
			this.rows.push({ t: 'track', i, fav: !(grouped && albumFav[ak]) && !!LovedLabels.artist(t[29], t[2] === t[3] ? t[21] : '') });
			this.maxPlays = Math.max(this.maxPlays, parseInt(t[6], 10) || 0);
		});
		// a playlist of one artist needs no line saying so, unless it is one you love
		if (chron) { const who = this.rows.filter(r => r.t === 'who'); if (who.length === 1 && !who[0].mine && !who[0].folded) this.rows.shift(); }
		// row positions
		let y = 0;
		for (const r of this.rows) { r.y = y; r.h = this.rowHeight(r.t, r.fav); y += r.h; }
		this.totalH = y;
	}

	// fold or unfold one group (or all: key null), keeping the clicked header in place
	fold(key, on, ri) {
		const set = this.foldSet(), def = !!Settings.get('grouping.collapsed');
		if (key === null) { set.clear(); if (!on) this.headFolds().clear(); if (on !== def) for (const k of [...new Set(this.tracks.map(t => t[13]))]) set.add(k); }
		else if (on === def) set.delete(key); else set.add(key);
		this.refold(ri);
	}
	// the same for any header: a group, or an artist, year or album heading
	foldRow(ri, on) {
		const r = this.rows[ri];
		if (r.t === 'group') { this.fold(r.key, on, ri); return; }
		if (on) this.headFolds().add(r.fold); else this.headFolds().delete(r.fold);
		this.refold(ri);
	}
	refold(ri) {
		const a = this.rows[ri], anchor = a ? { t: a.t, i: a.i, dy: a.y - this.scroll } : null;
		this.buildRows();
		if (anchor) { const r = this.rows.find(x => x.t === anchor.t && x.i === anchor.i) || this.rows.find(x => x.t === 'group' && x.i <= anchor.i && anchor.i <= x.last); if (r) this.scroll = r.y - anchor.dy; }
		this.hover = -1; this.clampScroll(); this.app.repaintRect(this.rect);
	}

	updatePlaying() {
		const loc = plman.GetPlayingItemLocation();
		this.playing = loc && loc.IsValid && loc.PlaylistIndex === this.pl ? loc.PlaylistItemIndex : -1;
	}

	// The sidebar shows the album of the focused track, else the playing one, else the first.
	pickSidebarTrack() {
		if (!this.tracks.length) { this.side = null; this.sideKey = ''; return; }
		let i = this.pl >= 0 ? plman.GetPlaylistFocusItemIndex(this.pl) : -1;
		if (i < 0 || i >= this.tracks.length) i = this.playing >= 0 ? this.playing : 0;
		const key = albumKey(this.tracks[i]);
		if (key === this.sideKey) return;
		this.sideKey = key;
		const h = this.items[i];
		const vals = fb.TitleFormat(SIDEBAR_FIELDS.map(f => f[1]).join('$char(1)')).EvalWithMetadb(h).split('\u0001');
		const d = {};
		SIDEBAR_FIELDS.forEach((f, k) => { d[f[0]] = vals[k] === '?' ? '' : vals[k]; });
		let n = 0, secs = 0, plays = 0, lfm = 0;
		for (const x of this.tracks) if (albumKey(x) === key) { n++; secs += parseFloat(x[12]) || 0; plays += parseInt(x[6], 10) || 0; lfm += parseInt(x[7], 10) || 0; }
		Object.assign(d, { tracks: n, secs, plays, lfm, key, h });
		d.loved = LovedLabels.match(d.label, d.series);
		const st = this.tracks[i];
		d.fav = LovedLabels.artist(st[28], st[21]); d.artistsRaw = st[28];
		d.badge = audioQuality(d.q);
		d.rawLabel = d.label; d.label = Names.plainLabels(d.label.split(/\u0003|\r?\n/).join(', ')).split(', ').join('\n');
		d.artist = Names.show('artist', d.artist, Names.sure(d.artist, Names.ids(d.aid))); d.catno = splitLabels(d.catno).join('\n');
		d.notesText = cleanDiscogsMarkup(d.notes);
		d.profileText = d.notesText ? '' : cleanDiscogsMarkup(d.profile);
		d.creditList = parseCredits(d.credits);
		this.side = d;
		if (this.covers.get(key) === undefined) {
			this.covers.set(key, null);
			this.artOf(h, st[30] ? '' : st[31]).then(pic => {
				const still = pic ? makeThumb(pic, gu(46)) : null, moving = Motion.find(h);
				this.covers.set(key, moving ? Motion.get(moving, gu(46), still) : still);
				this.app.repaintRect(this.rect);
			}).catch(() => {});
		}
	}

	// a track's cover, or for a box set the picture in the box's own folder when there is one
	async artOf(h, box) {
		const file = Discs.picture(box);
		if (file) try { const pic = await gdi.LoadImageAsyncV2(0, file); if (pic) return pic; } catch (e) { /* the disc's own, then */ }
		const res = await utils.GetAlbumArtAsyncV2(window.ID, h, 0, false);
		return res && res.image;
	}

	groupCover(row) {
		const key = this.tracks[row.i][13] + '\u0003' + albumKey(this.tracks[row.i]);
		const img = this.groupCovers.get(key);
		if (img === undefined) {
			this.groupCovers.set(key, null);
			this.artOf(this.items[row.i], this.tracks[row.i][31]).then(pic => {
				this.groupCovers.set(key, pic ? makeThumb(pic, row.fav ? gu(10) - px(6) : gu(6)) : null);
				this.app.repaintRect(this.listR);
			}).catch(() => {});
		}
		return img || null;
	}

	clampScroll() { if (this.listR) this.scroll = Math.max(0, Math.min(this.scroll, this.totalH - this.listR.h)); }

	firstVisible() {
		let lo = 0, hi = this.rows.length - 1;
		while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.rows[mid].y <= this.scroll) lo = mid; else hi = mid - 1; }
		return lo;
	}

	// ------------------------------------------------------------ paint
	paint(gr) {
		if (this.dirty || this.pl !== plman.ActivePlaylist) this.load();
		gr.SetTextRenderingHint(5);
		if (this.sideR) this.paintSidebar(gr);
		const c = Theme.c, f = Theme.f, hr = this.headR, lr = this.listR;
		const name = this.pl >= 0 ? plman.GetPlaylistName(this.pl) : 'No playlist';
		// "Group by" button on the right of the header
		const gl = 'Group by: ' + this.group.name;
		const gw = textW(gr, gl, f.small) + gu(4);
		this.groupBtn = { x: hr.x + hr.w - gw, y: hr.y + px(4), w: gw, h: gu(3) + px(4) };
		roundRect(gr, this.groupBtn.x, this.groupBtn.y, gw, this.groupBtn.h, px(14), this.hover === -2 ? c.hover : c.raised);
		txt(gr, gl + '  \u25BE', f.small, c.text, this.groupBtn.x + gu(1), this.groupBtn.y, gw - gu(1), this.groupBtn.h);
		txt(gr, name + '  \u25BE', f.title, c.text, hr.x, hr.y, hr.w - gw - gu(2), gu(4));
		txt(gr, this.info, f.small, c.dim, hr.x, hr.y + gu(4), hr.w - gw - gu(2), gu(2));
		if (!this.rows.length) {
			txt(gr, 'This playlist is empty. Add albums from Home or the Library, or drop folders here.', f.body, this.drop ? c.text : c.dim, lr.x, lr.y, lr.w, gu(6), DT.center | DT_LINE);
			if (this.drop) gr.DrawRect(lr.x, lr.y, lr.w - 1, gu(6), px(2), c.accent);
			return;
		}
		gr.PushClip(lr.x - px(4), lr.y, lr.w + px(16), lr.h);
		const cols = this.columns(lr.w, gr);
		if (cols.plays || cols.also || cols.credits) {
			this.readFacts(this.facts.size ? 10 : 30); // the first time all rows at once, so they don't fill in one by one
			if (this.factDone !== this.factPlace()) this.factsSoon();
			if (cols.also) SameSongs.want();
		}
		for (let k = this.firstVisible(); k < this.rows.length; k++) {
			const row = this.rows[k], y = lr.y + row.y - this.scroll;
			if (y >= lr.y + lr.h) break;
			if (row.t === 'group') this.paintGroup(gr, row, lr.x, y, lr.w, row.h, k === this.hover);
			else if (row.t === 'album') this.paintAlbum(gr, row, lr.x, y, lr.w, row.h, k === this.hover);
			else if (row.t === 'who') this.paintWho(gr, row, lr.x, y, lr.w, row.h, k === this.hover);
			else if (row.t === 'year') {
				const lw = textW(gr, row.label, f.bodyBold) + gu(2), hot = k === this.hover;
				txt(gr, row.label, f.bodyBold, hot ? c.text : c.accent, lr.x + gu(1), y + px(6), lw, row.h - px(6));
				let end = lr.x + lr.w - gu(1);
				if (row.folded) { // how much is folded away
					const n = `${row.albums} ${row.albums === 1 ? 'release' : 'releases'}`, nw = textW(gr, n, f.small) + gu(1);
					txt(gr, '\uE76C', f.icon, c.dim, end - gu(2), y + px(6), gu(2), row.h - px(6), DT.center | DT_LINE);
					txt(gr, n, f.small, c.dim, end - gu(3) - nw, y + px(6), nw, row.h - px(6), DT.right | DT_LINE);
					end -= gu(5) + nw;
				}
				gr.FillSolidRect(lr.x + gu(1) + lw, y + px(6) + Math.floor((row.h - px(6)) / 2), Math.max(0, end - lr.x - gu(1) - lw), 1, hot ? c.faint : c.line);
			} else if (row.t === 'section') {
				txt(gr, row.label.toUpperCase(), f.small, c.accent, lr.x + gu(1), y + px(4), gu(10), row.h - px(4));
				gr.FillSolidRect(lr.x + gu(9), y + px(4) + Math.floor((row.h - px(4)) / 2), lr.w - gu(10), 1, c.line);
			} else this.paintTrack(gr, row, lr.x, y, lr.w, row.h, k === this.hover, cols);
			// folded away and selected: a line around it, since its tracks can't show it
			if (row.folded && plman.IsPlaylistItemSelected(this.pl, row.i) && plman.IsPlaylistItemSelected(this.pl, row.last)) outline(gr, lr.x, y + px(4), lr.w, row.h - px(6), px(8), c.accent);
		}
		if (this.drop) { // where dragged files would go
			const y = Math.max(lr.y, Math.min(lr.y + lr.h - px(3), lr.y + this.dropY(this.drop.i) - this.scroll - px(1)));
			gr.FillSolidRect(lr.x, y, lr.w, px(3), c.accent);
		}
		gr.PopClip();
		this.sb.paint(gr, { x: lr.x, y: lr.y, w: lr.w + px(14), h: lr.h }, this.scroll, this.totalH);
	}

	// the artist or label a run of releases is by, in release order
	paintWho(gr, row, x, y, w, h, hot) {
		if (row.fav) { this.paintWhoBanner(gr, row, x, y, w, h, hot); return; }
		const c = Theme.c, f = Theme.f, s = row.sum;
		if (hot) roundRect(gr, x, y + px(4), w, h - px(6), px(8), c.hover);
		let right = x + w - gu(1);
		if (row.folded) { txt(gr, '\uE76C', f.icon, c.dim, right - gu(2), y + px(6), gu(2), h - px(6), DT.center | DT_LINE); right -= gu(3); }
		const about = [`${s.n} ${s.n === 1 ? 'release' : 'releases'}`, Chron.span(s)].filter(Boolean).join('  \u00B7  '), aw = textW(gr, about, f.small) + gu(1);
		txt(gr, about, f.small, c.dim, right - aw, y + px(6), aw, h - px(6), DT.right | DT_LINE);
		right -= aw + gu(2);
		if (this.chron.mode === 'label' && row.mine && LovedLabels.logo(LovedLabels.logoOf(row.mine))) right -= LovedLabels.draw(gr, row.mine, right - gu(16), y + gu(1.5), gu(16), h - gu(2), c.text, 'right') + gu(2);
		txt(gr, row.name, f.title, c.text, x + gu(1), y + px(6), Math.min(right - x - gu(1), textW(gr, row.name, f.title) + px(2)), h - px(6));
	}

	// an artist you love in release order: the band of paintBanner once, as the heading over the releases
	paintWhoBanner(gr, row, x, y, w, h, hot) {
		const base = Theme.c, f = Theme.f, s = row.sum, tint = this.bandTint(hot), by = y + px(4), bh = h - px(6);
		roundRect(gr, x, by, w, bh, px(8), tint);
		Theme.c = this.inkOn(tint);
		try {
			const c = Theme.c, name = Names.strip(LovedLabels.normArtist(row.name) === LovedLabels.normArtist(row.fav.name) ? row.name : row.fav.name).toUpperCase();
			const n = `${s.n} ${s.n === 1 ? 'release' : 'releases'}`, tx = x + gu(2), end = x + w - gu(row.folded ? 5 : 2);
			if (row.folded) txt(gr, '\uE76C', f.icon, c.dim, end + gu(1), by, gu(2), bh, DT.center | DT_LINE);
			// on the right: the releases and their years, only the number, or nothing when the name needs the room
			const need = Math.min(textW(gr, name, f.title), Math.floor((end - tx) * 0.6)) + gu(7);
			const about = [[n, Chron.span(s)].filter(Boolean).join('  \u00B7  '), n, ''].find(v => !v || textW(gr, v, f.small) + need <= end - tx), aw = about ? textW(gr, about, f.small) + gu(1) : 0;
			if (about) txt(gr, about, f.small, c.dim, end - aw, by, aw, bh, DT.right | DT_LINE);
			const room = Math.max(gu(8), end - tx - aw - gu(5)), font = this.bannerFont(gr, name, room), nw = Math.min(room, textW(gr, name, font));
			txt(gr, name, font, c.text, tx, by, nw + px(2), bh);
			drawHeart(gr, font, tx + nw + gu(1), by, bh, c.accent);
		} finally { Theme.c = base; }
	}

	columns(w, gr) {
		const posW = gu(5), lenW = gu(6), barW = gu(8);
		// from the right: length, bar, plays, last played, other releases, credits. In a narrower
		// list they go one by one, the last of these first, so the title keeps its room
		const u = w / gu(1), plays = Settings.get('rows.plays'), also = Settings.get('rows.also'), credits = Settings.get('rows.credits');
		let end = w - lenW - barW - gu(2);
		const cols = { posW, lenW, barW, plays: 0, last: 0, also: 0, credits: 0 };
		const wide = (...l) => Math.max(...l.map(s => textW(gr, s, Theme.f.small))) + px(2);
		if (plays && u >= 64) { cols.plays = end; cols.playsW = wide('99 plays', playsText(this.maxPlays, 0), playsText(0, this.maxLfm)); end -= cols.playsW + gu(2); }
		if (plays && u >= 86) { cols.last = end; cols.lastW = wide('never played', '13 days ago', '8 weeks ago', 'May 2026'); end -= cols.lastW + gu(2); }
		cols.titleW = end - gu(1) - posW;
		if (also && u >= 96) cols.also = end;
		if (credits && u >= 96) cols.credits = Math.floor(w * 0.4);
		cols.end = end;
		return cols;
	}

	// What track i's row says besides its title. It is kept by file, so a playlist that is read
	// again (after tagging, or an update of your collection) shows it on, and only what has
	// changed is drawn anew. Rows about to scroll into view are read ahead.
	fact(i) {
		const v = this.facts.get(this.factKey(i));
		if (v && v.version !== SameSongs.version) {
			const t = this.tracks[i];
			v.version = SameSongs.version; v.also = SameSongs.others(t[2] || t[3], t[1], t[9], v.artist, v.album);
		}
		return v || null;
	}
	factKey(i) { const t = this.tracks[i]; if (t.file === undefined) { const h = this.items[i]; t.file = h ? h.RawPath + '|' + h.SubSong : ''; } return t.file; }
	factPlace() { return `${this.factGen}|${this.scroll}|${this.rows.length}|${this.listR.h}`; }
	// reads the rows on show that are not known yet, for at most ms; true when none is left
	readFacts(ms) {
		const until = performance.now() + ms, end = this.scroll + this.listR.h;
		for (let k = this.firstVisible(); k < this.rows.length && this.rows[k].y < end; k++) {
			if (this.rows[k].t !== 'track') continue;
			const key = this.factKey(this.rows[k].i);
			if (this.facts.has(key)) continue;
			if (performance.now() > until) return false;
			this.facts.set(key, this.readFact(this.rows[k].i));
		}
		return true;
	}
	// between paints: the rest of the rows on show, those that may be out of date, then a screen
	// below and above. Repaints once, when the rows on show are complete and something is new.
	factsSoon(ms = 20) { if (!this.factTimer) this.factTimer = window.SetTimeout(() => { this.factTimer = 0; this.moreFacts(); }, ms); }
	moreFacts() {
		if (this.app.screenId !== 'playlist' || this.dirty || !this.listR || !this.rows.length || !(Settings.get('rows.plays') || Settings.get('rows.also') || Settings.get('rows.credits'))) return;
		const until = performance.now() + 8, H = this.listR.h, first = this.firstVisible(), seen = [], near = [];
		for (let k = first; k < this.rows.length && this.rows[k].y < this.scroll + 2 * H; k++) (this.rows[k].y < this.scroll + H ? seen : near).push(this.rows[k]);
		for (let k = first - 1; k >= 0 && this.rows[k].y > this.scroll - H; k--) near.push(this.rows[k]);
		for (const list of [seen, near]) {
			for (const r of list) {
				if (r.t !== 'track') continue;
				const key = this.factKey(r.i), was = this.facts.get(key);
				if (was && was.gen === this.factGen) continue;
				if (performance.now() > until) { this.factsSoon(15); return; }
				const v = this.readFact(r.i);
				this.facts.set(key, v);
				if (list === seen && !(was && was.last === v.last && was.credits === v.credits && was.artist === v.artist && was.album === v.album)) this.factNew = true;
			}
			if (this.factNew) { this.factNew = false; this.app.repaintRect(this.rect); }
		}
		this.factDone = this.factPlace();
		if (this.facts.size > 4000) for (const k of [...this.facts.keys()].slice(0, this.facts.size - 3000)) this.facts.delete(k);
	}
	forgetFacts() { this.factTf = null; this.factDone = ''; this.facts.clear(); this.app.repaint(); }
	readFact(i) {
		const t = this.tracks[i], out = { gen: this.factGen, last: '', credits: '', also: [], version: -1, artist: '', album: '' };
		try {
			if (!this.factTf) this.factTf = ROW_FACTS();
			const v = this.factTf.EvalWithMetadb(this.items[i]).split('\u0001'), n = parseInt(t[6], 10) || 0, lfm = parseInt(t[7], 10) || 0;
			out.artist = v[7]; out.album = v[8];
			// the newest dated play, here or on Last.fm; without a list of plays, the last one foobar2000 noted
			let ms = 0;
			for (const l of [Plays.here(v[1], t[2] || t[3], t[1], n), Plays.dates(v[2])]) for (const at of l) if (at > ms) ms = at;
			out.last = lastPlayedText(ms || Plays.ms(v[0])) || (n || lfm ? '' : 'never played');
			let list = parseCredits(v[3]);
			if (!list.length) list = [['Remix', v[4]], ['Featuring', v[5]], ['Vocals', v[6]]].filter(q => q[1]).map(([r, s]) => [r, [Names.strip(s)]]);
			out.credits = list.map((q, k) => [roleRank(q[0]), k, q]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(q => `${q[2][0].replace(/[- ]By\b/g, ' by')}  ${q[2][1].join(', ')}`).join('   \u00B7   ');
		} catch (e) { if (!this.factTold) { this.factTold = true; log('playlist row not read:', e.message); } }
		return out;
	}
	// a track was just played: its rows say so
	played(h) {
		if (this.dirty || !this.items || !this.tracks.length) return;
		const at = this.items.Find(h), t = at >= 0 && this.tracks[at];
		if (!t) return;
		const v = fb.TitleFormat(Settings.get('stats.playCount') + '$char(1)' + PLAYS_TF_LOCAL).EvalWithMetadb(h).split('\u0001');
		t[6] = String(Math.max(parseInt(t[6], 10) || 0, parseInt(v[0], 10) || 0, Plays.count(v[1])));
		this.maxPlays = Math.max(this.maxPlays, parseInt(t[6], 10) || 0);
		const f = this.facts.get(this.factKey(at)); if (f) f.gen = -1;
		this.factDone = '';
		this.factsSoon();
		if (this.app.screenId === 'playlist') this.app.repaintRect(this.rect);
	}

	// A release on the label the theme is after (Sheffield themes: Warp) gets the
	// label's own treatment: a solid band in its colour, white type, a row of dots.
	paintGroup(gr, row, x, y, w, h, hot) {
		const base = Theme.c;
		if (row.fav) { this.paintBanner(gr, row, x, y, w, h, hot); return; }
		if (!row.home || !base.band) { this.paintGroupInner(gr, row, x, y, w, h, hot); return; }
		const white = rgb(255, 255, 255), band = hot ? mix(base.band, white, 0.08) : base.band;
		gr.FillSolidRect(x, y + px(3), w, h - px(4), band);
		const dots = this.bandDots(w, withAlpha(white, 70));
		gr.DrawImage(dots, x, y + h - px(6), dots.Width, dots.Height, 0, 0, dots.Width, dots.Height);
		Theme.c = Object.assign({}, base, { text: white, dim: mix(white, band, 0.22), faint: mix(white, band, 0.4), accent: white, line: band, hover: band, raised: mix(band, white, 0.15) });
		try { this.paintGroupInner(gr, { ...row, banded: true }, x, y, w, h, false); } finally { Theme.c = base; }
	}

	// the band behind an artist you love: the theme's own background, lightened (on a
	// light theme, darkened) until it stands out from it equally well in every theme
	bandTint(hot) {
		const c = Theme.c;
		if (!this.tint || this.tint.bg !== c.bg || this.tint.text !== c.text) {
			const goal = luminance(c.bg) < luminance(c.text) ? 2 : 1.5;
			let k = 0.05;
			while (k < 0.6 && contrast(mix(c.bg, c.text, k), c.bg) < goal) k += 0.01;
			this.tint = { bg: c.bg, text: c.text, k };
		}
		return mix(c.bg, c.text, this.tint.k + (hot ? 0.04 : 0));
	}

	// An artist you love: that band, the cover as high as the band, the name in large
	// capitals and a heart. No other header has that shape, whatever the theme.
	paintBanner(gr, row, x, y, w, h, hot) {
		const base = Theme.c, f = Theme.f, t = this.tracks[row.i], tint = this.bandTint(hot);
		const covers = Settings.get('grouping.covers'), cover = this.groupCover(row);
		const by = y + px(3), bh = h - px(6);
		roundRect(gr, x, by, w, bh, px(8), tint);
		Theme.c = this.inkOn(tint);
		try {
			const c = Theme.c, n = row.last - row.i + 1;
			const right = this.paintMarks(gr, row, x, by, w - gu(1.5), bh, covers);
			let tx = x + gu(1);
			txt(gr, row.folded ? '\uE76C' : '\uE70D', f.icon, this.hotFold === row.i || hot ? c.text : c.dim, tx, by, gu(3), bh, DT.center | DT_LINE);
			tx += gu(3);
			if (covers) { drawCover(gr, cover, tx, by, bh); tx += bh + gu(2); }
			// the name as the tags write it, when the list only spells it differently
			const same = s => LovedLabels.normArtist(s) === LovedLabels.normArtist(row.fav.name);
			const name = Names.strip(same(t[22]) ? t[22] : row.fav.name).toUpperCase();
			// what is left to say: the album (or other group title), then its details without the artist again
			const title = same(t[14]) ? '' : t[14];
			let rest = t[15] || (row.albums === 1 ? [t[22], t[4], t[8]].filter(Boolean).join('  \u00B7  ') : row.albums + ' albums');
			for (const a of [t[3], t[22]]) if (a && rest.startsWith(a)) { rest = rest.slice(a.length).replace(/^[\s\u00B7\u2014]+/, ''); break; }
			const detail = (row.folded ? `${n} ${n === 1 ? 'track' : 'tracks'}  \u00B7  ` : '') + rest;
			const room = right - tx, hs = gu(3), nameRoom = Math.max(gu(8), (covers ? room : Math.floor(room * 0.6)) - hs - gu(1));
			const font = this.bannerFont(gr, name, nameRoom), nw = Math.min(nameRoom, textW(gr, name, font));
			const line = (yy, hh, lx) => {
				const tw = title ? Math.min(textW(gr, title, f.bodyBold) + gu(1.5), Math.floor((right - lx) * 0.7)) : 0;
				if (title) txt(gr, title, f.bodyBold, c.text, lx, yy, tw, hh);
				txt(gr, detail, f.small, c.dim, lx + tw, yy + (title ? px(1) : 0), right - lx - tw, hh);
			};
			const ny = covers ? by + Math.floor(bh / 2) - gu(4) : by, nh = covers ? gu(4.5) : bh;
			txt(gr, name, font, c.text, tx, ny, nw + px(2), nh);
			drawHeart(gr, font, tx + nw + gu(1), ny, nh, c.accent);
			if (covers) line(ny + nh, gu(3), tx); else line(by, bh, tx + nw + hs + gu(1.5));
		} finally { Theme.c = base; }
	}

	// the largest size of the title face the name fits in
	bannerFont(gr, name, room) {
		const base = Theme.f.title;
		if (this.bannerOf !== base) { this.bannerOf = base; this.bannerFonts = new Map(); }
		const at = s => { let v = this.bannerFonts.get(s); if (!v) this.bannerFonts.set(s, v = gdi.Font(base.Name, s, base.Style)); return v; };
		let s = Math.round(base.Size * (Theme.f.title.Name === Theme.f.body.Name ? 1.45 : 1.2));
		while (s > Theme.f.body.Size && textW(gr, name, at(s)) > room) s--;
		return at(s);
	}

	// the band's row of dots, drawn once as a picture (one dot at a time was ~230
	// separate fills per header, on every redraw)
	bandDots(w, col) {
		const k = w + '|' + col;
		if (this.dots && this.dots.k === k) return this.dots.img;
		const d = px(3), gap = px(4), img = gdi.CreateImage(Math.max(1, w), d), g = img.GetGraphics();
		for (let dx = gu(1); dx + d < w - gu(1); dx += d + gap) g.FillSolidRect(dx, 0, d, d, col);
		img.ReleaseGraphics(g);
		this.dots = { k, img };
		return img;
	}

	// the strip of the list a row takes up on screen (for redrawing just that row)
	rowRect(k) {
		const row = this.rows[k], lr = this.listR;
		if (!row || !lr) return null;
		const y = lr.y + row.y - this.scroll, y0 = Math.max(lr.y, y), y1 = Math.min(lr.y + lr.h, y + row.h);
		return y1 > y0 ? { x: lr.x - px(4), y: y0, w: lr.w + px(8), h: y1 - y0 } : null;
	}
	// redraw only what a hover change touches: the row left, the row entered, or the Group by button
	repaintHover(k) {
		if (k === -2) { if (this.groupBtn) this.app.repaintRect({ x: this.groupBtn.x - px(2), y: this.groupBtn.y - px(2), w: this.groupBtn.w + px(4), h: this.groupBtn.h + px(4) }); }
		else if (k >= 0) { const r = this.rowRect(k); if (r) this.app.repaintRect(r); }
	}

	paintGroupInner(gr, row, x, y, w, h, hot) {
		const c = Theme.c, f = Theme.f, t = this.tracks[row.i];
		// a release on a label you love: a tinted band, an accent edge and the label's logo
		if (row.banded) { /* the label's own band is already drawn */ } else if (row.loved) {
			roundRect(gr, x, y + px(4), w, h - px(6), px(8), hot ? mix(c.hover, c.accent, 0.12) : mix(c.bg, c.accent, 0.08));
			roundRect(gr, x, y + px(10), px(3), h - px(18), px(2), c.accent);
		} else if (hot) roundRect(gr, x, y + px(4), w, h - px(6), px(8), c.hover);
		const n = row.last - row.i + 1;
		// a plain header (no band, tint or highlight): its text is copied from a picture
		const txt = row.banded || row.loved || hot ? TXT : (g, ...r) => txtOn(g, c.bg, ...r);
		const detail = (row.folded ? `${n} ${n === 1 ? 'track' : 'tracks'}  \u00B7  ` : '') + (t[15] || (row.albums === 1 ? [t[22], t[4], t[8]].filter(Boolean).join('  ·  ') : row.albums + ' albums'));
		const right = this.paintMarks(gr, row, x, y + px(2), w - gu(1), h - px(2), Settings.get('grouping.covers'));
		let tx = x + gu(1); // same place for every group, loved or not, so arrows and covers line up
		// fold arrow: click it to collapse or expand the group
		const fw = gu(3);
		txt(gr, row.folded ? '\uE76C' : '\uE70D', f.icon, this.hotFold === row.i ? c.text : c.dim, tx, y, fw, h, DT.center | DT_LINE);
		tx += fw;
		if (Settings.get('grouping.covers')) {
			const cs = h - gu(2);
			drawCover(gr, this.groupCover(row), tx, y + gu(1), cs);
			tx += cs + gu(2);
			const note = this.chron ? this.chron.info[row.i].note : '', nw = note ? textW(gr, note, f.small) + gu(2) : 0;
			const room = right - tx - (nw ? nw + gu(1) : 0), tl = t[14] || '—';
			if (nw && room > gu(10)) {
				const at = tx + Math.min(room, textW(gr, tl, f.bodyBold)) + gu(1);
				roundRect(gr, at, y + gu(2), nw, gu(2.5), px(4), c.raised);
				TXT(gr, note, f.small, c.accent, at, y + gu(2), nw, gu(2.5), DT.center | DT_LINE);
			}
			const two = [[tl, f.bodyBold, c.text, tx, y + gu(2) - px(2), nw && room > gu(10) ? room : right - tx, gu(3)], [detail, f.small, c.dim, tx, y + gu(5) - px(4), right - tx, gu(2) + px(2)]];
			if (txt === TXT) for (const l of two) TXT(gr, ...l); else if (nw) for (const l of two) txt(gr, ...l); else txtBlockOn(gr, c.bg, { x: tx, y: y + gu(2) - px(2), w: right - tx, h: gu(5) }, two);
		} else {
			const tw = Math.min(textW(gr, t[14] || '—', f.bodyBold) + gu(2), Math.floor((right - tx) * 0.6));
			txt(gr, t[14] || '—', f.bodyBold, c.text, tx, y + gu(1), tw, h - gu(1));
			txt(gr, [this.chron ? this.chron.info[row.i].note : '', detail].filter(Boolean).join('  \u00B7  '), f.small, c.dim, tx + tw, y + gu(1) + px(1), right - tx - tw, h - gu(1));
		}
		gr.FillSolidRect(x, y + h - 1, w, 1, c.line);
	}

	// right end of a header: the loved label's logo, then the hi-res / lossless badge.
	// Returns where the text has to stop.
	paintMarks(gr, row, x, y, w, h, big) {
		const c = Theme.c;
		let right = x + w;
		if (row.home && !row.loved) { // the theme's label: its logo if you added one, else its name in heavy capitals
			const entry = Theme.markEntry(), img = !entry && Theme.markImage(), co = Theme.def().callout;
			if (entry) { // your own logo for the label, from Labels you love
				const lh = big ? Math.min(gu(4.5), h - gu(3)) : Math.min(gu(3), h - gu(2)), used = LovedLabels.draw(gr, entry, right - gu(18), y + Math.floor((h - lh) / 2), gu(18), lh, c.accent, 'right');
				right -= used + gu(2);
			} else if (img) {
				const mh = Math.min(h - px(8), big ? gu(5) : gu(3)), mw = Math.round(img.Width * mh / img.Height);
				gr.DrawImage(img, right - mw, y + Math.floor((h - mh) / 2), mw, mh, 0, 0, img.Width, img.Height);
				right -= mw + gu(2);
			} else if (co && co.tag) {
				const tw = textW(gr, co.tag, Theme.f.bodyBold);
				txt(gr, co.tag, Theme.f.bodyBold, c.accent, right - tw, y, tw, h, DT_LINE);
				right -= tw + gu(2);
			}
		}
		if (row.loved) {
			const upright = LovedLabels.aspect(row.loved) < 1.6, named = !LovedLabels.logo(LovedLabels.logoOf(row.loved));
			// a name set in type (no logo yet) may use nearly the whole row, so long names can stack large
			const lh = named ? h - (big ? gu(1) : px(4)) : big ? Math.min(upright ? gu(6) : gu(4.5), h - (upright ? gu(1.5) : gu(3))) : Math.min(upright ? gu(3.5) : gu(3), h - (upright ? px(6) : gu(2))), lw = named ? (big ? gu(30) : gu(24)) : big ? gu(22) : gu(18);
			const used = LovedLabels.draw(gr, row.loved, right - lw, y + Math.floor((h - lh) / 2), lw, lh, c.text, 'right');
			right -= used + gu(2);
		}
		if (row.media) { // what it was issued on, as a small picture of it
			const ms = Math.min(h - px(6), big ? gu(4) : gu(3));
			Media.draw(gr, row.media, right - ms, y + Math.floor((h - ms) / 2), ms);
			right -= ms + gu(1.5);
		}
		if (row.q) {
			const bh = BADGE_H(), bw = badgeWidth(gr, row.q, bh);
			drawQualityBadge(gr, row.q, right - bw, y + Math.floor((h - bh) / 2), bh);
			right -= bw + gu(2);
		}
		row.chip = null;
		if (row.dupe) { // the same release, just as good, in another folder too (core/dupes.js): a click says where
			const s = 'Duplicate', bh = Math.min(gu(2.75), h - px(4)), bw = textW(gr, s, Theme.f.small) + gu(2), by = y + Math.floor((h - bh) / 2), warn = rgb(226, 116, 78);
			roundRect(gr, right - bw, by, bw, bh, px(5), mix(c.bg, warn, this.hotChip === row.i ? 0.45 : 0.28));
			txt(gr, s, Theme.f.small, mix(warn, c.text, c.dark ? 0.55 : 0.35), right - bw, by, bw, bh, DT.center | DT_LINE);
			row.chip = { x: right - bw, y: by, w: bw, h: bh };
			right -= bw + gu(2);
		}
		if (row.coll) { // your Discogs collection / wantlist
			const s = row.coll === 'own' ? 'In your collection' : 'On your wantlist', tw = textW(gr, s, Theme.f.small);
			txt(gr, s, Theme.f.small, row.coll === 'own' ? c.dim : c.accent, right - tw, y, tw, h, DT_LINE);
			right -= tw + gu(2);
		}
		if (row.off && Discogger.installed()) { // quiet: right-click the header to tag it
			const s = 'Not on Discogs yet', tw = textW(gr, s, Theme.f.small);
			txt(gr, s, Theme.f.small, c.faint, right - tw, y, tw, h, DT_LINE);
			right -= tw + gu(2);
		}
		return right;
	}

	// an album by an artist you love, in a group with others: a slim banner
	paintAlbumBanner(gr, row, x, y, w, h, hot) {
		const base = Theme.c, f = Theme.f, t = this.tracks[row.i], tint = this.bandTint(hot);
		roundRect(gr, x, y + px(3), w, h - px(5), px(8), tint);
		Theme.c = this.inkOn(tint);
		try {
			const c = Theme.c, right = this.paintMarks(gr, row, x, y + px(3), w - gu(1.5), h - px(5), false), ty = y + px(3), th = h - px(5);
			const name = Names.strip(t[22] || row.fav.name).toUpperCase(), nw = Math.min(textW(gr, name, f.bodyBold), Math.floor((right - x) * 0.4));
			let tx = x + gu(2);
			txt(gr, name, f.bodyBold, c.text, tx, ty, nw + px(2), th);
			drawHeart(gr, f.bodyBold, tx + nw + gu(0.75), ty, th, c.accent);
			tx += nw + gu(4);
			const a = t[4] || 'Unknown album', aw = Math.min(textW(gr, a, f.body) + gu(2), Math.floor((right - tx) * 0.7));
			txt(gr, a, f.body, c.text, tx, ty, aw, th);
			txt(gr, [this.inside(row), t[8], t[16]].filter(Boolean).join('  \u00B7  '), f.small, c.dim, tx + aw, ty + px(1), right - tx - aw, th);
		} finally { Theme.c = base; }
	}
	// a folded album says how many tracks are in it
	inside(row) { const n = row.last - row.i + 1; return row.folded ? `${n} ${n === 1 ? 'track' : 'tracks'}` : ''; }
	// the theme's colours for drawing on that band
	inkOn(tint) {
		const c = Theme.c, accent = contrast(c.accent, tint) >= 1.9 ? c.accent : c.text;
		const strong = contrast(c.text, tint) < 5; // little room between text and band: keep the small text close to the text colour
		return Object.assign({}, c, { dim: mix(c.text, tint, strong ? 0.08 : 0.22), faint: mix(c.text, tint, strong ? 0.15 : 0.32), accent, line: tint, hover: tint, bg: tint, raised: mix(tint, c.text, 0.12) });
	}

	paintAlbum(gr, row, x, y, w, h, hot) {
		if (row.fav) { this.paintAlbumBanner(gr, row, x, y, w, h, hot); return; }
		const c = Theme.c, f = Theme.f, t = this.tracks[row.i];
		if (hot) roundRect(gr, x, y, w, h, px(6), c.hover);
		const a = t[4] || 'Unknown album', b = (row.inBox ? [t[30], this.inside(row), t[16]] : [this.inside(row), t[30], t[22], t[8], t[16]]).filter(Boolean).join('  ·  ');
		if (row.loved) roundRect(gr, x + gu(1), y + px(9), px(3), h - px(14), px(2), c.accent);
		if (row.home && c.band) gr.FillSolidRect(x, y + px(6), px(5), h - px(8), c.band); // the theme's label
		const right = this.paintMarks(gr, row, x, y + px(4), w - gu(1), h - px(4), false);
		const aw = Math.min(textW(gr, a, f.body) + gu(2), Math.floor((right - x) * 0.6));
		txt(gr, a, f.body, c.text, x + gu(2), y + px(4), aw, h - px(4));
		txt(gr, b, f.small, c.dim, x + gu(2) + aw, y + px(5), right - x - aw - gu(2), h - px(4));
	}

	// a label (or series) you love: its logo, how many of its albums you have, and from which
	// decades, this album's marked. A click shows them in the Library.
	paintLabelCard(gr, d, x, y, w) {
		const c = Theme.c, f = Theme.f, e = d.loved, n = LovedLabels.count(e), span = LovedLabels.span(e), chart = !!span && span.decades.length > 1;
		// the series name goes under its owner's logo (with no logo the full name is already shown)
		const tag = LovedLabels.logo(LovedLabels.logoOf(e)) ? LovedLabels.seriesTag(e) : '', tagH = tag ? gu(2.5) : 0;
		const h = gu(chart ? 13 : 10) + (chart ? 0 : tagH), lw = Math.round(w * (LovedLabels.aspect(e) > 3 ? 0.46 : 0.4)), hot = this.links.length === this.hotLink;
		roundRect(gr, x, y, w, h, px(10), hot ? c.hover : c.bg);
		LovedLabels.draw(gr, e, x + gu(1.5), y + gu(2), lw - gu(1), h - gu(4) - tagH, c.text, 'center');
		if (tag) txt(gr, tag.toUpperCase().split('').join('\u200A'), f.small, c.dim, x + gu(1), y + h - gu(1.5) - tagH, lw, tagH, DT.center | DT_LINE);
		gr.FillSolidRect(x + lw + gu(2), y + gu(2), 1, h - gu(4), c.line);
		const rx = x + lw + gu(3.25), rw = x + w - gu(1.5) - rx, top = y + (chart ? gu(1) : Math.floor((h - gu(6)) / 2)), num = n.toLocaleString(), nw = textW(gr, num, f.title);
		txt(gr, num, f.title, c.text, rx, top, rw, gu(3.5), DT_LINE);
		txt(gr, n === 1 ? 'album' : 'albums', f.small, c.dim, rx + nw + gu(1), top + px(2), rw - nw - gu(3), gu(3.5), DT_LINE);
		drawHeart(gr, f.body, x + w - gu(3.5), y + gu(1), gu(3.5), c.accent);
		if (chart) {
			const ds = span.decades, gap = px(ds.length > 6 ? 2 : 4), bw = Math.min(gu(4), Math.floor((rw - (ds.length - 1) * gap) / ds.length)), max = Math.max(...ds.map(q => q[1]), 1), by = y + gu(9.5), H = gu(4.5);
			const mine = Math.floor((parseInt((/\d{4}/.exec(d.date) || [])[0], 10) || 0) / 10) * 10, every = Math.ceil(gu(3) / (bw + gap));
			ds.forEach(([dec, k], i) => {
				const bx = rx + i * (bw + gap), bh = k ? Math.max(px(3), Math.round(H * k / max)) : px(1);
				roundRect(gr, bx, by - bh, bw, bh, k ? px(2) : 0, dec === mine ? c.accent : k ? c.faint : c.line);
				if ((ds.length - 1 - i) % every === 0) txt(gr, "'" + String(dec).slice(2), f.small, dec === mine ? c.dim : c.faint, bx - gu(1), by + px(2), bw + gu(2), gu(2.4), DT.center | DT_LINE);
			});
		} else txt(gr, span ? (span.first === span.last ? String(span.first) : `${span.first}\u2013${span.last}`) : 'in your library', f.small, c.faint, rx, top + gu(3.25), rw, gu(2.75), DT_LINE);
		const years = span ? (span.first === span.last ? `, ${span.first}` : `, ${span.first}\u2013${span.last}`) : '', series = e.kind === 'series';
		this.links.push({ r: { x, y, w, h }, run: series ? () => {} : () => { this.app.show('library'); this.app.screens.library.browseLabel(e); },
			tip: `A ${series ? 'series' : 'label'} you love: ${num} ${n === 1 ? 'album' : 'albums'} in your library${years}.${series ? '' : ' Click to see them.'}` });
		return y + h + gu(2);
	}

	// the artist beside a title: between the quiet text and the theme's own colour (a little darker on light themes)
	byInk() { const c = Theme.c, k = mix(c.dim, c.accent, 0.5); return c.dark ? k : mix(k, c.text, 0.2); }

	paintTrack(gr, row, x, y, w, h, hot, cols) {
		const c = Theme.c, f = Theme.f, i = row.i, t = this.tracks[i];
		const sel = plman.IsPlaylistItemSelected(this.pl, i), isPlaying = i === this.playing;
		// the highlight stops just short of the row, so neighbours stay apart
		if (isPlaying || sel || hot) roundRect(gr, x, y + px(2), w, h - 2 * px(2), px(6), isPlaying ? c.accentSoft : sel ? c.raised : c.hover);
		if (isPlaying) roundRect(gr, x, y + px(8), px(3), h - px(16), px(2), c.accent);
		const txt = isPlaying || sel || hot ? TXT : (g, ...r) => txtOn(g, c.bg, ...r); // plain background: copied from a picture
		let cx = x + gu(1);
		txt(gr, isPlaying ? (fb.IsPaused ? ICON.pause : ICON.play) : t[0], isPlaying ? f.icon : f.small, isPlaying ? c.accent : c.faint, cx, y, cols.posW - gu(1), h, DT.right | DT_LINE);
		cx += cols.posW + gu(1);
		// the title, who it is by right after it, then the heart. When they don't all fit,
		// the title keeps two thirds of the room before the artist is cut short
		const font = isPlaying ? f.bodyBold : f.body, gap = gu(1), room = cols.titleW - gu(row.fav ? 4.5 : 2), need = textW(gr, t[1], font) + px(2);
		let byW = t[32] ? textW(gr, t[32], f.small) + px(2) : 0, tw = Math.min(need, room);
		if (byW) {
			tw = Math.min(need, Math.max(room - gap - byW, Math.floor(room * 0.66)));
			byW = Math.min(byW, room - gap - tw);
			if (byW < gu(5) && byW < textW(gr, t[32], f.small)) { byW = 0; tw = Math.min(need, room); }
		}
		txt(gr, t[1], font, c.text, cx, y, tw, h);
		if (byW) txt(gr, t[32], f.small, this.byInk(), cx + tw + gap, y, byW, h);
		if (row.fav) drawHeart(gr, f.body, cx + tw + (byW ? gap + byW : 0) + gu(1.5), y, h, c.accent);
		row.also = row.cut = null;
		if (cols.plays || cols.also || cols.credits) {
			const v = this.fact(i), quiet = isPlaying || sel ? c.dim : mix(c.faint, c.dim, 0.5);
			// right-aligned at a column's end; gives back where the text starts
			const put = (s, end, ink, most) => { const sw = Math.min(most, textW(gr, s, f.small) + px(2)); txt(gr, s, f.small, ink, x + end - sw, y, sw, h); return x + end - sw; };
			if (cols.plays) {
				const s = playsText(parseInt(t[6], 10) || 0, parseInt(t[7], 10) || 0);
				if (s) put(s, cols.plays, c.dim, cols.playsW);
			}
			if (cols.last && v && v.last) put(v.last, cols.last, quiet, cols.lastW);
			const from = cx + tw + (byW ? gap + byW : 0) + (row.fav ? gu(4) : 0) + gu(3);
			let stop = x + cols.end;
			if (cols.also && v && v.also.length) {
				const s = `also on ${v.also.length} other ${v.also.length === 1 ? 'release' : 'releases'}`, sw = textW(gr, s, f.small) + px(2);
				if (stop - sw >= from) { stop = put(s, cols.end, this.hotAlso === i ? c.accent : this.byInk(), sw); row.also = { x: stop, y, w: sw, h }; stop -= gu(3); }
			}
			if (cols.credits && v && v.credits) {
				const at = Math.max(from, x + cols.credits), room = stop - at, need = textW(gr, v.credits, f.small) + px(2);
				if (room >= Math.min(need, gu(14))) { txt(gr, v.credits, f.small, c.dim, at, y, Math.min(need, room), h); if (need > room) row.cut = { x: at, y, w: room, h }; }
			}
		}
		txt(gr, t[5], f.small, c.dim, x + w - cols.lenW - gu(1), y, cols.lenW, h, DT.right | DT_LINE); // before the bar: its box touches the end of it
		const plays = parseInt(t[6], 10) || 0, bx = x + w - cols.lenW - cols.barW - gu(1), by = y + Math.floor(h / 2) - px(1);
		roundRect(gr, bx, by, cols.barW, px(3), px(2), c.line);
		if (plays) roundRect(gr, bx, by, Math.max(px(3), Math.round(cols.barW * plays / this.maxPlays)), px(3), px(2), isPlaying ? c.accent : c.dim);
	}

	paintSidebar(gr) {
		const c = Theme.c, f = Theme.f, r = this.sideR, d = this.side;
		gr.FillSolidRect(r.x, r.y, r.w, r.h, c.raised);
		this.links = [];
		if (!d) return;
		const x = r.x + gu(2), w = r.w - gu(4);
		let y = r.y + gu(2);
		drawCover(gr, this.covers.get(d.key) || null, x, y, w);
		y += w + gu(2);
		if (d.loved) y = this.paintLabelCard(gr, d, x, y, w);
		const name = d.album || 'Unknown album', T = fitTitle(gr, name, f.title, w), lh = Math.max(T.lh, T.lines.length > 1 ? 0 : gu(3) + px(4)), y0 = y;
		for (const l of T.lines) { txt(gr, l, T.font, c.text, x, y, w, lh); y += lh; }
		if (T.cut) this.links.push({ r: { x, y: y0, w, h: y - y0 }, run: () => {}, tip: name });
		y += px(2);
		txt(gr, d.artist, f.body, c.dim, x, y, w, gu(3));
		y += gu(3);
		if (d.fav) {
			const n = LovedLabels.count(d.fav);
			txt(gr, '\u2665  An artist you love' + (n ? `  \u00B7  ${n.toLocaleString()} ${n === 1 ? 'album' : 'albums'} in your library` : ''), f.small, c.accent, x, y, w, gu(2.5));
			y += gu(3);
		}
		const sum = [d.date, d.tracks + (d.tracks === 1 ? ' track' : ' tracks'), Math.round(d.secs / 60) + ' min'].filter(Boolean).join('  ·  ');
		txt(gr, sum, f.small, c.faint, x, y, w, gu(3));
		if (d.badge) drawQualityBadge(gr, d.badge, x + textW(gr, sum, f.small) + gu(1.5), y + Math.floor((gu(3) - BADGE_H()) / 2), BADGE_H());
		y += gu(4);
		if (d.plays || d.lfm) { const e = Plays.editions(d.h); txt(gr, Plays.text(Math.max(d.plays, e ? e.n : 0), d.lfm, e ? e.of : 1), f.small, c.dim, x, y, w, gu(3)); y += gu(4); }
		if (parseFloat(d.rating) > 0) { txt(gr, `\u2605 ${parseFloat(d.rating).toFixed(2)}` + (d.votes ? `  (${(parseInt(d.votes, 10) || 0).toLocaleString()} votes)` : ''), f.small, c.accent, x, y, w, gu(3)); y += gu(4); }
		y = this.paintFacts(gr, x, y, w, ['label', 'catno', 'released', 'country', 'format', 'genre', 'style', 'quality'].filter(k => d[k]).map(k => [CHIP_LABEL[k], k === 'quality' ? kbps(d[k]) : d[k]]));
		y += px(4);
		if (d.rid || d.mid) { // both Discogs links on one line
			let lx = x;
			if (d.rid) lx += this.link(gr, 'Discogs release  \u2197', lx, y, w, () => Actions.openDiscogs('release', d.rid), `Open release ${d.rid} on discogs.com`) + gu(3);
			if (d.mid) this.link(gr, 'Master  \u2197', lx, y, x + w - lx, () => Actions.openDiscogs('master', d.mid), `Open master ${d.mid} on discogs.com`);
			y += gu(3);
		}
		if (!d.rid) { txt(gr, 'No Discogs release linked yet', f.small, c.faint, x, y, w, gu(3)); y += gu(3); }
		this.paintBlurb(gr, d, x, y + gu(1), w, r.y + r.h - gu(2));
	}

	// The release notes (else the artist profile) fill the space left in the
	// sidebar, with a few credits under them.
	paintBlurb(gr, d, x, y, w, bottom) {
		const c = Theme.c, f = Theme.f;
		const text = d.notesText || d.profileText;
		const credits = d.creditList.slice(0, 4), lineH = gu(2.5);
		const creditsH = credits.length ? gu(4) + credits.length * lineH : 0;
		if (text && bottom - y - creditsH > gu(9)) {
			txt(gr, (d.notesText ? 'About this release' : 'About the artist').toUpperCase(), f.small, c.accent, x, y, w, gu(3));
			y += gu(3);
			const avail = bottom - y - creditsH - gu(4);
			// whole paragraphs that fit; cut inside one only when even the first is too long
			const measure = t => { const b = textBlock(gr, t, f.small, w); return b.lines.length * b.lineH; };
			const oneLine = textBlock(gr, 'Ag', f.small, w).lineH;
			const paras = text.split(/\n\s*\n/);
			let shown = '', h = 0;
			for (const p of paras) {
				const next = shown ? shown + '\n\n' + p : p, nh = measure(next);
				if (nh > avail) break;
				shown = next; h = nh;
			}
			if (!shown) { shown = paras[0]; h = Math.min(measure(shown), Math.max(oneLine, Math.floor(avail / oneLine) * oneLine)); }
			drawTextBlock(gr, textBlock(gr, shown, f.small, w), f.small, c.dim, x, y, w, Math.round(h / oneLine));
			y += h + px(4);
			if (shown.length < text.length) this.link(gr, 'Read all in Details  \u2192', x, y, w, () => {
				this.app.show('details');
				const det = this.app.screens.details;
				if (det && det.showItem) det.showItem(d.h);
			}, 'Open the full notes on the Details screen');
			y += gu(4);
		}
		if (credits.length && bottom - y >= creditsH) {
			txt(gr, 'CREDITS', f.small, c.accent, x, y, w, gu(3));
			y += gu(3);
			const rw = Math.min(gu(14), Math.floor(w * 0.42));
			for (const [role, names] of credits) {
				txt(gr, role, f.small, c.faint, x, y, rw - gu(1), lineH);
				txt(gr, names.join(', '), f.small, c.text, x + rw, y, w - rw, lineH);
				y += lineH;
			}
		}
	}

	// name on the left, value on the right; long values and several labels
	// wrap onto their own lines instead of squeezing into chips
	paintFacts(gr, x, y, w, facts) {
		const c = Theme.c, f = Theme.f, lineH = gu(2.5) + px(2), kw = gu(9), vw = w - kw;
		for (const [k, v] of facts) {
			const lines = String(v).split(/\r?\n/).reduce((n, l) => n + Math.max(1, Math.ceil(textW(gr, l, f.small) / Math.max(1, vw - px(4)))), 0);
			const h = Math.min(4, lines) * lineH;
			txt(gr, k, f.small, c.faint, x, y, kw - gu(1), lineH);
			gr.GdiDrawText(String(v), f.small, c.text, x + kw, y + px(3), vw, h, 0x10 | DT.noprefix | 0x8000);
			y += h + px(2);
		}
		return y;
	}

	paintChips(gr, x, y, w, chips) {
		const c = Theme.c, f = Theme.f, h = gu(3), gap = px(6);
		let cx = x;
		for (const [k, v] of chips) {
			const kw = textW(gr, k, f.small), vw = textW(gr, v, f.small);
			const cw = Math.min(w, kw + vw + gu(3));
			if (cx + cw > x + w) { cx = x; y += h + gap; }
			roundRect(gr, cx, y, cw, h, px(6), c.bg);
			txt(gr, k, f.small, c.faint, cx + gu(1), y, kw + px(2), h);
			txt(gr, v, f.small, c.text, cx + gu(1) + kw + px(6), y, cw - kw - gu(2), h);
			cx += cw + gap;
		}
		return y + h + gu(1);
	}

	link(gr, label, x, y, w, run, tip = 'Open on discogs.com') {
		const i = this.links.length;
		txt(gr, label, Theme.f.small, i === this.hotLink ? Theme.c.text : Theme.c.accent, x, y, w, gu(3));
		const lw = Math.min(w, textW(gr, label, Theme.f.small));
		this.links.push({ r: { x, y, w: lw, h: gu(3) }, run, tip });
		return lw;
	}

	// ------------------------------------------------------------ input
	rowAt(x, y) {
		if (!inRect(x, y, this.listR) || !this.rows.length) return -1;
		const py = y - this.listR.y + this.scroll;
		let lo = 0, hi = this.rows.length - 1;
		while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.rows[mid].y <= py) lo = mid; else hi = mid - 1; }
		const r = this.rows[lo];
		return py < r.y + r.h ? lo : -1;
	}

	// the skin scroll bar takes clicks on its strip
	down(x, y) {
		this.dbl = false;
		if (!this.sb.down(x, y, this.scroll)) return false;
		if (this.sb.dragging.page) { this.scroll = this.sb.pageValue(this.scroll); this.clampScroll(); }
		this.app.repaintRect(this.rect);
		return true;
	}
	move(x, y) {
		if (this.sb.dragging) { const v = this.sb.drag(y); if (v !== null && v !== this.scroll) { this.scroll = v; this.app.repaintRect(this.rect); } return; }
		if (this.sb.hover(x, y)) this.app.repaintRect(this.rect);
		const l = this.links.findIndex(k => inRect(x, y, k.r));
		if (l !== this.hotLink) { this.hotLink = l; this.app.repaintRect(this.sideR); }
		const h = inRect(x, y, this.groupBtn) ? -2 : this.rowAt(x, y);
		if (h !== this.hover) { const was = this.hover; this.hover = h; this.repaintHover(was); this.repaintHover(h); }
		let tip = '';
		if (h === -2) tip = 'Choose how this playlist is grouped';
		else if (inRect(x, y, this.headR)) tip = 'Click to switch playlist';
		else if (l >= 0) tip = this.links[l].tip;
		else if (h >= 0 && this.rows[h].t === 'track') {
			const t = this.tracks[this.rows[h].i];
			tip = Plays.text(parseInt(t[6], 10) || 0, parseInt(t[7], 10) || 0);
			const r = this.rows[h], v = this.facts.get(this.factKey(r.i));
			if (v && r.also && inRect(x, y, r.also)) tip = v.also.slice(0, 12).map(o => SameSongs.name(o, t[2] || t[3])).join('\n') + (v.also.length > 12 ? `\nand ${v.also.length - 12} more` : '') + '\nClick to play one';
			else if (v && r.cut && inRect(x, y, r.cut)) tip = v.credits.split('   \u00B7   ').join('\n');
		} else if (h >= 0 && this.rows[h].t === 'group' && x < this.listR.x + gu(4.5)) tip = this.rows[h].folded ? 'Expand this group' : 'Collapse this group';
		else if (h >= 0 && this.isHead(this.rows[h])) tip = 'Click to select, double-click to ' + (this.rows[h].folded ? 'expand' : 'collapse');
		const chip = h >= 0 && this.rows[h].chip && inRect(x, y, this.rows[h].chip) ? this.rows[h] : null, hc = chip ? chip.i : -1;
		if (chip) { const d = chip.dupe; tip = `Also in ${d.others.map(c => Dupes.short(c.home, d.d.copies)).join(' and ')}\n${d.d.exact ? 'The same sound, bit for bit' : 'The same tracks, length and quality'}. Click to look at them`; }
		if (hc !== this.hotChip) { this.hotChip = hc; this.repaintHover(h); }
		const ha = h >= 0 && this.rows[h].also && inRect(x, y, this.rows[h].also) ? this.rows[h].i : -1;
		if (ha !== this.hotAlso) { this.hotAlso = ha; this.repaintHover(h); }
		const hf = h >= 0 && this.rows[h].t === 'group' && x < this.listR.x + gu(4.5) ? this.rows[h].i : -1;
		if (hf !== this.hotFold) { this.hotFold = hf; this.repaintHover(h); }
		this.app.tooltip(tip);
	}
	leave() {
		if (this.hotLink !== -1) { this.hotLink = -1; this.app.repaintRect(this.sideR); }
		if (this.hover !== -1 || this.hotFold !== -1) { const was = this.hover; this.hover = -1; this.hotFold = this.hotChip = this.hotAlso = -1; this.repaintHover(was); }
	}

	// tracks under a header row, up to the next row of the same or higher level
	handlesUnder(ri) {
		const l = fb.CreateHandleList();
		for (const i of this.rangeUnder(ri)) if (this.items[i]) l.Add(this.items[i]);
		return l;
	}

	isHead(row) { return row.t === 'group' || row.t === 'album' || row.t === 'who' || row.t === 'year'; }

	rangeUnder(ri) {
		const hr = this.rows[ri];
		if (hr.last !== undefined) { const idx = []; for (let i = hr.i; i <= hr.last; i++) idx.push(i); return idx; }
		const level = { group: 0, album: 1 }[this.rows[ri].t], idx = [];
		for (let k = ri + 1; k < this.rows.length; k++) {
			const r = this.rows[k];
			if (r.t === 'group' || (r.t === 'album' && level >= 1)) break;
			if (r.t === 'track') idx.push(r.i);
		}
		return idx;
	}

	// select one track and nothing else (foobar2000's own call leaves the others selected)
	selectOnly(i) {
		plman.ClearPlaylistSelection(this.pl);
		plman.SetPlaylistSelectionSingle(this.pl, i, true);
	}

	up(x, y) {
		if (this.dbl) { this.dbl = false; return; } // the end of a double-click: not another click
		if (this.sb.up()) { this.app.repaintRect(this.rect); return; }
		if (inRect(x, y, this.groupBtn)) {
			this.groupMenu();
			return;
		}
		if (inRect(x, y, this.headR)) { this.playlistMenu(x, y); return; }
		const l = this.links.find(k => inRect(x, y, k.r));
		if (l) { l.run(); return; }
		const ri = this.rowAt(x, y);
		if (ri < 0) {
			// a click on the empty part of the list clears the selection
			if (inRect(x, y, this.listR) && this.pl >= 0) { plman.ClearPlaylistSelection(this.pl); this.app.repaintRect(this.rect); }
			return;
		}
		const row = this.rows[ri];
		if (row.chip && inRect(x, y, row.chip)) { this.dupeMenu(row, row.chip.x, row.chip.y + row.chip.h); return; }
		if (this.onAlso(row, x, y)) { this.alsoMenu(row, row.also.x, row.also.y + row.also.h); return; }
		if (row.t === 'group' && x < this.listR.x + gu(4.5)) { this.fold(row.key, !row.folded, ri); return; }
		if (this.isHead(row)) {
			const idx = this.rangeUnder(ri);
			// clicking a header whose tracks are already selected clears them again
			const all = idx.length > 0 && idx.every(i => plman.IsPlaylistItemSelected(this.pl, i));
			plman.ClearPlaylistSelection(this.pl);
			if (!all) plman.SetPlaylistSelection(this.pl, idx, true);
			if (idx.length) plman.SetPlaylistFocusItem(this.pl, idx[0]);
		} else if (row.t === 'track') {
			const ctrl = utils.IsKeyPressed(0x11), shift = utils.IsKeyPressed(0x10);
			const focus = plman.GetPlaylistFocusItemIndex(this.pl);
			if (shift && focus >= 0) {
				const a = Math.min(focus, row.i), b = Math.max(focus, row.i), idx = [];
				for (let i = a; i <= b; i++) idx.push(i);
				plman.ClearPlaylistSelection(this.pl);
				plman.SetPlaylistSelection(this.pl, idx, true);
			} else if (ctrl) {
				plman.SetPlaylistSelection(this.pl, [row.i], !plman.IsPlaylistItemSelected(this.pl, row.i));
				plman.SetPlaylistFocusItem(this.pl, row.i);
			} else {
				// a click on the only selected track clears it again
				const only = plman.IsPlaylistItemSelected(this.pl, row.i) && plman.GetPlaylistSelectedItems(this.pl).Count === 1;
				if (only) plman.ClearPlaylistSelection(this.pl); else this.selectOnly(row.i);
				plman.SetPlaylistFocusItem(this.pl, row.i);
			}
		}
		this.app.repaintRect(this.rect);
	}

	// Two copies of one release in different folders, interleaved track by track (A1, A1, A2,
	// A2…): put each copy's tracks together, in order. Only such runs are touched; the rest of
	// the playlist keeps its order. Returns true when it reordered.
	untangleCopies(discs) {
		if (this.untangling || this.pl < 0 || !this.group.key || plman.IsAutoPlaylist(this.pl)) return false;
		const locked = typeof plman.GetPlaylistLockedActions === 'function' ? plman.GetPlaylistLockedActions(this.pl) || [] : [];
		if (locked.includes('ReorderItems')) return false;
		const T = this.tracks, rel = t => (t[9] && t[9] !== '?' ? t[9] : t[3] + '\u0002' + t[4]), byFolder = Discs.byFolder(this.group), home = i => (byFolder ? T[i][26] : discs[i].home), order = T.map((t, i) => i);
		let fixed = 0;
		for (let a = 0; a < T.length;) {
			let b = a; while (b + 1 < T.length && rel(T[b + 1]) === rel(T[a])) b++;
			const seen = new Set(); let tangled = false;
			for (let i = a; i <= b; i++) { if (i > a && home(i) !== home(i - 1) && seen.has(home(i))) tangled = true; seen.add(home(i)); }
			if (tangled) {
				const run = fb.CreateHandleList(); for (let i = a; i <= b; i++) run.Add(this.items[i]);
				const put = Discs.order(run, byFolder);
				if (put) { put.forEach((v, k) => { order[a + k] = a + v; }); fixed += put.length; }
			}
			a = b + 1;
		}
		if (!fixed) return false;
		this.untangling = true;
		try {
			plman.ReorderPlaylistItems(this.pl, order);
			log(`playlist: put ${fixed} tracks of copies in different folders back together`);
		} finally { this.untangling = false; }
		this.dirty = true;
		return true;
	}

	// An automatic playlist (or one another component has locked) can't lose tracks.
	canRemove() {
		if (this.pl < 0) return false;
		if (plman.IsAutoPlaylist(this.pl)) return false;
		const locked = typeof plman.GetPlaylistLockedActions === 'function' ? plman.GetPlaylistLockedActions(this.pl) || [] : [];
		return !locked.includes('RemoveItems');
	}

	// ------------------------------------------------------------ files dragged in
	canAdd() {
		if (this.pl < 0) return true; // a playlist is made for them
		if (plman.IsAutoPlaylist(this.pl)) return false;
		const locked = typeof plman.GetPlaylistLockedActions === 'function' ? plman.GetPlaylistLockedActions(this.pl) || [] : [];
		return !locked.includes('AddItems');
	}
	// the place in the playlist under the mouse: before or after the nearest track. Over a
	// header, before its first track; anywhere else on the screen, at the end
	dropIndex(x, y) {
		const k = this.rowAt(x, y), end = this.tracks.length;
		if (k < 0) return end;
		const r = this.rows[k], low = y - this.listR.y + this.scroll > r.y + r.h / 2;
		if (r.t === 'track') return low ? r.i + 1 : r.i;
		if (r.folded) return low ? r.last + 1 : r.i;
		for (let j = k; j < this.rows.length; j++) if (this.rows[j].i !== undefined) return this.rows[j].i;
		return end;
	}
	// how far down the list that place is: above the headers of the track that follows it
	dropY(i) {
		let k = this.rows.findIndex(r => r.i === i);
		if (k < 0) return this.totalH;
		while (k > 0 && this.rows[k - 1].t === 'section') k--;
		return this.rows[k].y;
	}
	repaintList() { const lr = this.listR, r = this.rect, x = lr.x - px(4); this.app.repaintRect({ x, y: lr.y, w: r.x + r.w - x, h: lr.h }); }
	dragOver(x, y) {
		if (this.dirty || this.pl !== plman.ActivePlaylist) this.load();
		if (!this.canAdd()) { this.dragLeave(); return ''; }
		const lr = this.listR, i = this.dropIndex(x, y), edge = gu(5);
		if (!this.drop || this.drop.i !== i) { this.drop = { i }; this.repaintList(); }
		// held near the top or bottom of the list: it scrolls
		this.dropDir = !inRect(x, y, lr) ? 0 : y < lr.y + edge ? -1 : y > lr.y + lr.h - edge ? 1 : 0;
		this.dropAt = { x, y };
		if (this.dropDir && !this.dropTimer) {
			this.dropTimer = window.SetInterval(() => {
				const was = this.scroll;
				this.scroll += this.dropDir * gu(2); this.clampScroll();
				if (this.scroll === was || !this.drop) return;
				this.drop.i = this.dropIndex(this.dropAt.x, this.dropAt.y); this.repaintList();
			}, 40);
		} else if (!this.dropDir) this.dropStop();
		return 'Add to ' + (this.pl >= 0 ? plman.GetPlaylistName(this.pl) : 'a new playlist');
	}
	dropStop() { if (this.dropTimer) { window.ClearInterval(this.dropTimer); this.dropTimer = 0; } }
	dragLeave() { this.dropStop(); if (this.drop) { this.drop = null; this.repaintList(); } }
	// foobar2000 reads the files and adds them itself, at the place it is given here
	dropped(action) {
		const i = this.drop ? this.drop.i : this.tracks.length;
		this.dragLeave();
		if (this.pl < 0) { plman.ActivePlaylist = plman.CreatePlaylist(plman.PlaylistCount, 'Default'); this.pl = plman.ActivePlaylist; }
		plman.UndoBackup(this.pl);
		plman.ClearPlaylistSelection(this.pl);
		action.Playlist = this.pl; action.Base = i; action.ToSelect = true;
		this.newAt = { pl: this.pl, i, n: this.tracks.length }; // its first track is shown once they are in
	}

	// Escape clears the selection, Ctrl+A selects every track, Delete removes the selected ones
	key(vkey) {
		if (this.pl < 0) return false;
		if (vkey === 0x1B) { plman.ClearPlaylistSelection(this.pl); this.app.repaintRect(this.rect); return true; }
		if (vkey === 0x2E) { this.removeSelected(); return true; } // Delete removes the selected tracks
		const ctrl = utils.IsKeyPressed(0x11), shift = utils.IsKeyPressed(0x10), alt = utils.IsKeyPressed(0x12);
		if (ctrl && !alt && (vkey === 0x5A || vkey === 0x59)) { // Ctrl+Z, Ctrl+Y
			if (vkey === 0x5A && !shift) { if (plman.IsUndoAvailable(this.pl)) plman.Undo(this.pl); } else if (plman.IsRedoAvailable(this.pl)) plman.Redo(this.pl);
			return true;
		}
		if (!ctrl && !alt) {
			if (vkey === 0x26 || vkey === 0x28) { this.step(vkey === 0x28 ? 1 : -1, shift); return true; }
			if (vkey === 0x25 || vkey === 0x27) { this.foldKey(vkey === 0x25); return true; }
			if (vkey === 0x0D) { this.playSelected(); return true; }
			if (vkey === 0x4A) { this.showPlaying(); return true; } // J
			if (vkey === 0x47) { if (this.groupBtn) this.groupMenu(); return true; } // G
		}
		if (vkey === 0x41 && utils.IsKeyPressed(0x11)) {
			const n = plman.PlaylistItemCount(this.pl), idx = [];
			for (let i = 0; i < n; i++) idx.push(i);
			plman.SetPlaylistSelection(this.pl, idx, true); this.app.repaintRect(this.rect); return true;
		}
		return false;
	}

	removeSelected() { if (!this.canRemove() || !plman.GetPlaylistSelectedItems(this.pl).Count) return; plman.UndoBackup(this.pl); plman.RemovePlaylistSelection(this.pl); }

	// ------------------------------------------------------------ moving with the keyboard
	// the rows the arrow keys stop at: tracks, and headers with their tracks folded away
	stops() { return this.rows.filter(r => r.t === 'track' || r.folded); }
	stopOf(l, i) { return l.findIndex(r => (r.t === 'track' ? r.i === i : r.i <= i && i <= r.last)); }
	step(d, extend) {
		if (this.dirty) this.load();
		const l = this.stops(); if (!l.length) return;
		const f = plman.GetPlaylistFocusItemIndex(this.pl), at = f < 0 ? -1 : this.stopOf(l, f);
		const r = l[at < 0 ? (d > 0 ? 0 : l.length - 1) : Math.max(0, Math.min(l.length - 1, at + d))], end = r.last === undefined ? r.i : r.last;
		let a = r.i, b = end;
		if (extend && at >= 0) {
			// Shift: from where it started to here; a folded header counts with all its tracks
			if (!this.span || this.span.to !== f) { const s = l[at]; this.span = { a: s.i, b: s.last === undefined ? s.i : s.last }; }
			this.span.to = r.i; a = Math.min(a, this.span.a); b = Math.max(b, this.span.b);
		} else this.span = null;
		const idx = []; for (let i = a; i <= b; i++) idx.push(i);
		plman.ClearPlaylistSelection(this.pl);
		plman.SetPlaylistSelection(this.pl, idx, true);
		plman.SetPlaylistFocusItem(this.pl, r.i);
		this.showRow(this.rows.indexOf(r));
		this.app.repaintRect(this.rect);
	}
	// scroll just enough to show a row, with the headers right above it
	showRow(k) {
		if (k < 0 || !this.listR) return;
		const r = this.rows[k], h = this.listR.h; let t = k;
		while (t > 0 && this.rows[t - 1].t !== 'track' && !this.rows[t - 1].folded) t--;
		const top = r.y + r.h - this.rows[t].y <= h ? this.rows[t].y : r.y;
		Glide.stop(this);
		if (top < this.scroll) this.scroll = top; else if (r.y + r.h > this.scroll + h) this.scroll = r.y + r.h - h;
		this.hover = -1; this.clampScroll();
	}
	// Left folds the release you are in, and again the year and the artist above it; Right opens one level
	foldKey(shut) {
		if (this.dirty) this.load();
		const f = plman.GetPlaylistFocusItemIndex(this.pl); if (f < 0) return;
		const over = this.rows.map((r, k) => k).filter(k => { const r = this.rows[k]; return this.isHead(r) && r.i <= f && f <= r.last; });
		const k = shut ? over.filter(j => !this.rows[j].folded).pop() : over.find(j => this.rows[j].folded);
		if (k === undefined) return;
		const { t, i } = this.rows[k];
		this.foldRow(k, shut);
		const at = shut ? this.rows.findIndex(r => r.t === t && r.i === i) : this.rows.findIndex(r => r.i !== undefined && (r.t === 'track' ? r.i === f : r.folded && r.i <= f && f <= r.last));
		if (at < 0) return;
		// what you are on stays selected: the folded header, or the track inside it
		const r = this.rows[at], idx = []; for (let j = r.i; j <= (r.last === undefined ? r.i : r.last); j++) idx.push(j);
		plman.ClearPlaylistSelection(this.pl);
		plman.SetPlaylistSelection(this.pl, idx, true);
		this.span = null; this.showRow(at); this.app.repaintRect(this.rect);
	}
	playSelected() {
		const f = plman.GetPlaylistFocusItemIndex(this.pl), n = plman.PlaylistItemCount(this.pl);
		let i = f >= 0 && plman.IsPlaylistItemSelected(this.pl, f) ? f : 0;
		while (i < n && !plman.IsPlaylistItemSelected(this.pl, i)) i++;
		// on a folded header: from its first track
		const g = i < n && this.rows.find(r => r.folded && r.i <= i && i <= r.last);
		if (g && plman.IsPlaylistItemSelected(this.pl, g.i) && plman.IsPlaylistItemSelected(this.pl, g.last)) i = g.i;
		if (i < n) plman.ExecutePlaylistDefaultAction(this.pl, i);
	}
	// J: to the song that is playing, in whichever playlist it is
	showPlaying() {
		const loc = plman.GetPlayingItemLocation();
		if (!loc || !loc.IsValid) return;
		if (loc.PlaylistIndex !== plman.ActivePlaylist) plman.ActivePlaylist = loc.PlaylistIndex;
		if (this.dirty || this.pl !== loc.PlaylistIndex) this.load();
		const i = loc.PlaylistItemIndex;
		this.selectOnly(i); plman.SetPlaylistFocusItem(this.pl, i); this.span = null;
		Glide.stop(this); this.ensureVisible(i); this.app.repaintRect(this.rect);
	}
	groupMenu() { Grouping.menu(this.app, this.groupBtn.x, this.groupBtn.y + this.groupBtn.h, plman.GetPlaylistName(this.pl), () => { this.groupCovers.clear(); Discs.pics.clear(); this.changed(); }); }

	dblclk(x, y) {
		this.dbl = true;
		const ri = this.rowAt(x, y);
		if (ri < 0) return;
		const row = this.rows[ri];
		if ((row.chip && inRect(x, y, row.chip)) || this.onAlso(row, x, y)) return;
		if (row.t === 'track') { this.selectOnly(row.i); plman.ExecutePlaylistDefaultAction(this.pl, row.i); }
		// on a header: fold it away or open it again (on the arrow, the first click has done that)
		else if (this.isHead(row) && !(row.t === 'group' && x < this.listR.x + gu(4.5))) this.foldRow(ri, !row.folded);
	}

	onAlso(row, x, y) { return !!row.also && inRect(x, y, row.also) && !utils.IsKeyPressed(0x11) && !utils.IsKeyPressed(0x10); }
	alsoMenu(row, x, y) {
		const t = this.tracks[row.i], v = this.facts.get(this.factKey(row.i)), pl = this.pl, h = this.items[row.i];
		if (!v || !v.also.length) return;
		SameSongs.menu(x, y, v.also, t[2] || t[3], t[1], l => {
			const at = plman.GetPlaylistItems(pl).Find(h); // where it is now
			plman.UndoBackup(pl);
			plman.InsertPlaylistItems(pl, at < 0 ? plman.PlaylistItemCount(pl) : at + 1, l);
		});
	}

	dupeMenu(row, x, y) {
		const m = new SkinMenu(), acts = [];
		Dupes.menu(m, run => { acts.push(run); return acts.length; }, row.dupe.d, row.dupe.me);
		m.Track(x, y, id => { if (id > 0 && acts[id - 1]) acts[id - 1](); });
	}

	// right-click on the sidebar or a header: love (or stop loving) its artist and labels
	labelMenu(x, y, labels, series, ri, artists, aid) {
		const m = new SkinMenu(), acts = [], act = run => { acts.push(run); return acts.length; };
		// on a header: fold it, or all groups
		if (ri >= 0 && this.isHead(this.rows[ri])) {
			const g = this.rows[ri], what = { who: this.chron && this.chron.mode === 'label' ? 'label' : 'artist', year: g.key === 'comp' ? 'section' : 'year', album: 'album' }[g.t] || 'group';
			m.AppendMenuItem(0, act(() => this.foldRow(ri, !g.folded)), (g.folded ? 'Expand this ' : 'Collapse this ') + what);
			m.AppendMenuItem(0, act(() => this.fold(null, true, ri)), 'Collapse all groups');
			m.AppendMenuItem(0, act(() => this.fold(null, false, ri)), 'Expand all groups');
			m.AppendMenuSeparator();
		}
		if (ri >= 0) {
			// play or remove everything under this header
			const idx = this.rangeUnder(ri), row = this.rows[ri], n = row.albums || 1;
			const what = n > 1 ? `these ${n} albums` : 'this album';
			m.AppendMenuItem(idx.length ? 0 : 1, act(() => plman.ExecutePlaylistDefaultAction(this.pl, idx[0])), 'Play ' + what);
			const rm = this.canRemove();
			m.AppendMenuItem(idx.length && rm ? 0 : 1, act(() => { plman.ClearPlaylistSelection(this.pl); plman.SetPlaylistSelection(this.pl, idx, true); this.removeSelected(); }), rm ? `Remove ${what} from the playlist\tDelete` : 'Remove (this playlist is automatic or locked)');
			m.AppendMenuSeparator();
		}
		if (ri >= 0 && this.rows[ri].dupe) { const sub = new SkinMenu(); Dupes.menu(sub, act, this.rows[ri].dupe.d, this.rows[ri].dupe.me); sub.AppendTo(m, 0, 'Duplicate'); m.AppendMenuSeparator(); }
		// another copy that is not the same: which, and what is different
		if (ri >= 0 && (this.rows[ri].t === 'group' || this.rows[ri].t === 'album') && !(this.rows[ri].albums > 1)) {
			const t = this.tracks[this.rows[ri].i], rid = t[9], mine = Dupes.more.has(rid) ? this.tracks.map((x, i) => (x[9] === rid ? this.items[i] : null)).filter(Boolean) : [], l = mine.length ? Dupes.why(rid, t[26], mine) : [];
			for (const o of l.slice(0, 5)) m.AppendMenuItem(0, act(() => Dupes.open(o.copy)), `Another copy (${o.why}): ${Dupes.short(o.copy.home, [{ home: t[26] }, o.copy])}`);
			if (l.length) m.AppendMenuSeparator();
		}
		if (ri >= 0 && Discogger.installed()) {
			const row = this.rows[ri], n = row.albums || 1;
			m.AppendMenuItem(0, act(() => Discogger.tag(this.handlesUnder(ri))), row.off ? (n > 1 ? `Find these ${n} albums on Discogs and tag them…` : 'Find it on Discogs and tag it…') : (n > 1 ? `Tag these ${n} albums with Discogs…` : 'Tag with Discogs…'));
			m.AppendMenuSeparator();
		}
		LovedLabels.artistItems(m, act, artists, aid);
		const ls = splitLabels(labels), ss = String(series || '').split(/\u0003|\r?\n/).map(s => s.trim()).filter(Boolean);
		for (const l of ls) {
			const on = LovedLabels.isLoved(l, 'label');
			m.AppendMenuItem(on ? 0x8 : 0, act(() => (on ? LovedLabels.remove(LovedLabels.list().find(e => (e.kind || 'label') === 'label' && LovedLabels.norm(e.name) === LovedLabels.norm(l))) : LovedLabels.add('label', l))), `A label I love: ${l}`);
		}
		for (const s of ss) {
			const name = s.replace(/[,;]?\s*#?\d+\s*$/, ''), on = LovedLabels.isLoved(name, 'series');
			m.AppendMenuItem(on ? 0x8 : 0, act(() => (on ? LovedLabels.remove(LovedLabels.list().find(e => e.kind === 'series' && LovedLabels.norm(e.name) === LovedLabels.norm(name))) : LovedLabels.add('series', name))), `A series I love: ${name}`);
		}
		if (!ls.length && !ss.length) m.AppendMenuItem(1, 0, 'No label in the tags');
		m.AppendMenuSeparator();
		m.AppendMenuItem(0, act(() => this.app.labels()), YOU_LOVE + '…');
		// the tracks under the header; beside the list, the release it shows
		if (ri >= 0) appendNativeCommands(m, () => this.handlesUnder(ri));
		else if (this.side) {
			const h = this.side.h, clean = v => (v && v !== '?' ? v : '');
			appendNativeCommands(m, () => { const [artist, album, rid] = fb.TitleFormat('%album artist%$char(1)%album%$char(1)%discogs_release_id%').EvalWithMetadb(h).split('\u0001').map(clean); return Actions.albumItems({ artist, album, rid }, h); });
		}
		m.Track(x, y, id => { if (id > 0 && acts[id - 1]) acts[id - 1](); });
		return true;
	}

	labelsChanged() { this.dirty = true; this.groupCovers.clear(); Discs.pics.clear(); this.sideKey = ''; this.app.repaintRect(this.rect); }

	rup(x, y) {
		if (this.sideR && inRect(x, y, this.sideR) && this.side) {
			const d = this.side, raw = fb.TitleFormat('$meta_sep(discogs_label,$char(3))').EvalWithMetadb(d.h);
			return this.labelMenu(x, y, raw === '?' ? d.rawLabel : raw, d.series, -1, d.artistsRaw, d.aid);
		}
		const ri = this.rowAt(x, y);
		if (ri >= 0 && this.isHead(this.rows[ri])) { const t = this.tracks[this.rows[ri].i]; return this.labelMenu(x, y, t[17], t[18], ri, t[28], t[21]); }
		if (ri < 0 || this.rows[ri].t !== 'track') return false;
		if (!plman.IsPlaylistItemSelected(this.pl, this.rows[ri].i)) this.selectOnly(this.rows[ri].i);
		const i = this.rows[ri].i, h = this.items[i], d = (h && fb.TitleFormat('%album artist%\u0001%discogs_release_id%\u0001%discogs_master_id%').EvalWithMetadb(h).split('\u0001')) || [];
		const clean = v => (v && v !== '?' ? v : '');
		const artist = clean(d[0]), rid = clean(d[1]), mid = clean(d[2]);
		const m = new SkinMenu();
		m.AppendMenuItem(0, 1, 'Play\tDouble-click');
		m.AppendMenuItem(0, 2, 'Add to playback queue');
		m.AppendMenuItem(0, 3, 'Show in Details');
		if (artist) m.AppendMenuItem(0, 4, `About ${artist}`);
		m.AppendMenuSeparator();
		m.AppendMenuItem(rid ? 0 : 1, 5, 'Release on Discogs \u2197');
		m.AppendMenuItem(mid ? 0 : 1, 6, 'Master on Discogs \u2197');
		if (Discogger.installed()) m.AppendMenuItem(0, 8, rid ? 'Tag with Discogs…' : 'Find on Discogs and tag…');
		m.AppendMenuSeparator();
		m.AppendMenuItem(this.canRemove() ? 0 : 1, 7, this.canRemove() ? 'Remove from playlist\tDelete' : 'Remove (this playlist is automatic or locked)');
		m.AppendNative('foobar2000 commands', (nx, ny) => nativeTrackMenu(null, nx, ny));
		m.Track(x, y, id => {
			if (id === 1) plman.ExecutePlaylistDefaultAction(this.pl, i);
			else if (id === 2) plman.AddPlaylistItemToPlaybackQueue(this.pl, i);
			else if (id === 3) { this.app.show('details'); const s = this.app.screens.details; if (s && s.showItem) s.showItem(h); }
			else if (id === 4) showBiography(artist, h);
			else if (id === 5) Actions.openDiscogs('release', rid);
			else if (id === 6) Actions.openDiscogs('master', mid);
			else if (id === 7) this.removeSelected();
			else if (id === 8) Discogger.tag(null);
		});
		return true;
	}

	// scrolling: only the list and its scroll bar move, the side panel and header stay
	// one page (less a little, to keep your place) in turns of the wheel
	pageSteps() { return this.listR ? Math.max(1, (this.listR.h - gu(5)) / gu(12)) : 1; }
	wheel(step) {
		const clamp = v => { const o = this.scroll; this.scroll = v; this.clampScroll(); v = this.scroll; this.scroll = o; return v; };
		Glide.by(this, 'scroll', -step * gu(12), clamp, () => {
			const lr = this.listR, r = this.rect;
			if (!lr) { this.app.repaintRect(r); return; }
			const x = lr.x - px(4);
			this.app.repaintRect({ x, y: lr.y, w: r.x + r.w - x, h: lr.h });
		});
	}

	playlistMenu(x, y) {
		const m = new SkinMenu();
		for (let i = 0; i < plman.PlaylistCount; i++) m.AppendMenuItem(i === this.pl ? 0x8 : 0, i + 1, plman.GetPlaylistName(i));
		m.Track(x, y, id => { if (id > 0) plman.ActivePlaylist = id - 1; });
	}

	ensureVisible(i) {
		// open whatever it is folded away in, from the outside in
		for (let n = 0, k; n < 4 && this.tracks[i] && (k = this.rows.findIndex(row => row.folded && row.i <= i && i <= row.last)) >= 0; n++) { const y = this.scroll; this.foldRow(k, false); this.scroll = y; }
		const r = this.rows.find(row => row.t === 'track' && row.i === i);
		if (!r || !this.listR) return;
		if (r.y < this.scroll || r.y + r.h > this.scroll + this.listR.h) { this.scroll = r.y - Math.floor(this.listR.h / 3); this.clampScroll(); }
	}

	// callbacks forwarded by the app
	changed() { this.dirty = true; this.app.repaintRect(this.rect); }
	focusChanged() { if (!this.dirty) { this.pickSidebarTrack(); this.app.repaintRect(this.rect); } }
	nowPlayingChanged() {
		const was = this.playing;
		this.updatePlaying();
		// the next track is shown, but what you have folded away stays folded
		const i = this.playing, g = i >= 0 && this.rows.find(r => r.folded && r.i <= i && i <= r.last);
		const keep = g && (g.t !== 'group' || !Settings.get('grouping.collapsed') || (was >= g.i && was <= g.last));
		if (i >= 0 && !keep) this.ensureVisible(i);
		if (!this.dirty) this.pickSidebarTrack();
	}
}

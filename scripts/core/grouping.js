'use strict';
// Playlist grouping presets. A group is a run of consecutive tracks with the
// same key. Every preset has a header title and a detail line; inside a group,
// vinyl sides and discs can be shown as section breaks.
//
// All are chosen from one "Group by" menu: the everyday ones in the menu itself,
// the others under Release order and More (Grouping.TOP, Grouping.MORE). A custom
// grouping can be typed in, and the choice can be remembered per playlist.

const FMT_KIND = "$if($strstr($lower(%discogs_format%),vinyl),Vinyl,$if($strstr($lower(%discogs_format%),cass),Cassette,$if($strstr($lower(%discogs_format%),cd),CD,$if(%discogs_format%,Other,$if2(%media%,Unknown format)))))";
// Dates and positions come from core/tags.js (matched to foo_discogger).
const DATE_SORT = TAG.DATE_SORT;
const YEAR = TAG.YEAR;

const GROUPINGS = [
	{ id: 'release', name: 'Release', 
		key: '$if2(%discogs_release_id%,%album artist%|%album%)|$directory_path(%path%)', // a second copy in another folder is its own group (a folder for each disc is not: core/discs.js)
		title: '%album%', detail: "[%album artist%][  ·  " + YEAR + "][  ·  %discogs_catalog%][  ·  %discogs_country%]", sortKey: '%album artist%' },
	{ id: 'master', name: 'All pressings', find: 'discogs master',
		key: '$if2(%discogs_master_release_id%,$if2(%discogs_release_id%,%album artist%|%album%))',
		title: '%album%', detail: "[%album artist%]  ·  all pressings", sortKey: '%album artist%' },
	{ id: 'label', name: 'Label', 
		key: '$if2(%discogs_label%,%label%)',
		title: "$if2(%discogs_label%,$if2(%label%,No label))", detail: '', autoSort: true },
	{ id: 'labelcat', name: 'Label and number', find: 'catalogue catalog',
		key: '$if2(%discogs_label%,%label%)|$if2(%discogs_catalog%,%catalognumber%)',
		title: "$if2(%discogs_label%,%label%)[  ·  $if2(%discogs_catalog%,%catalognumber%)]", detail: '[%album artist% — %album%]', autoSort: true },
	{ id: 'format', name: 'Format', find: 'vinyl cd file cassette', key: FMT_KIND, title: FMT_KIND, detail: '', autoSort: true },
	{ id: 'country', name: 'Country', 
		key: '$if2(%discogs_country%,Unknown country)', title: '$if2(%discogs_country%,Unknown country)', detail: '', autoSort: true },

	// one release after another from the earliest to the latest, a heading for each year (core/chron.js)
	{ id: 'artistchron', name: 'Artist, release order', sub: 'By artist', chron: 'artist',
		key: '$if2(%discogs_release_id%,%album artist%|%album%)|$directory_path(%path%)',
		title: '%album%', detail: '[%discogs_catalog%][  ·  %discogs_country%][  ·  $if2(%discogs_label%,%label%)]', autoSort: true },
	{ id: 'labelchron', name: 'Label, release order', sub: 'By label', chron: 'label',
		key: '$if2(%discogs_release_id%,%album artist%|%album%)|$directory_path(%path%)',
		title: '%album%', detail: '[%album artist%][  ·  %discogs_catalog%][  ·  %discogs_country%]', autoSort: true },

	{ id: 'album', name: 'Album', 
		key: '%album artist%|%album%|$directory_path(%path%)', title: '%album%', detail: '[%album artist%][  ·  ' + TAG.YEAR + ']', sortKey: '%album artist%' },
	{ id: 'albumdisc', name: 'Album and disc', 
		key: '%album artist%|%album%|%discnumber%|$directory_path(%path%)', title: "%album%[  ·  Disc %discnumber%]", detail: '[%album artist%][  ·  ' + TAG.YEAR + ']', sortKey: '%album artist%' },
	{ id: 'artist', name: 'Artist', key: '%album artist%', title: '%album artist%', detail: '', autoSort: true },
	{ id: 'genre', name: 'Genre', find: 'style',
		key: TAG.GENRE + '|' + TAG.STYLE,
		title: '$if2(' + TAG.GENRE + ',Unknown genre)', detail: TAG.STYLE, autoSort: true },
	{ id: 'year', name: 'Year', key: YEAR, title: '$if2(' + YEAR + ',Unknown year)', detail: '', autoSort: true },
	{ id: 'decade', name: 'Decade', key: '$left(' + YEAR + ',3)', title: "$if(" + YEAR + ",$left(" + YEAR + ",3)0s,Unknown decade)", detail: '', autoSort: true },
	{ id: 'folder', name: 'Folder', key: '$directory_path(%path%)', title: '$directory(%path%)', detail: '$directory(%path%,2)' },
	{ id: 'quality', name: 'Quality', find: 'codec bit depth sample rate',
		key: '%codec%|$info(bitspersample)|$info(samplerate)', title: '%codec%[ $info(bitspersample) bit][ · $div($info(samplerate),1000) kHz]', detail: '' },

	{ id: 'none', name: 'No grouping', key: '', title: '[]', detail: '[]' },
];

const Grouping = {
	// Inside a group: releases by full release date (ties: lower Discogs release
	// id first, as it was listed earlier), then their tracks in order.
	// Copies of one release in different folders stay apart (folder before disc and position).
	ALBUM_ORDER: DATE_SORT + " | $num(%discogs_release_id%,10) | %album artist% | %album% | $directory_path(%path%) | $num($if2(%discnumber%,1),2) | " + TAG.POS_SORT,
	// The grouping for a playlist: per-playlist choice if remembered, else the default.
	forPlaylist(name) {
		const per = Settings.get('grouping.perPlaylist') ? (Settings.get('grouping.byPlaylist') || {}) : {};
		const id = per[name] || Settings.get('grouping.default');
		return this.get(id);
	},
	get(id) {
		if (id === 'custom') {
			const c = Settings.get('grouping.custom');
			return { id: 'custom', name: 'Custom: ' + c, key: c, title: c, detail: '' };
		}
		return GROUPINGS.find(g => g.id === id) || GROUPINGS[0];
	},
	sortPattern(g) { return (g.sortKey || g.key) + ' | ' + this.ALBUM_ORDER; },
	sortPlaylist(g) {
		if (!g || !g.key || plman.ActivePlaylist < 0) return;
		const t0 = Date.now();
		plman.UndoBackup(plman.ActivePlaylist);
		if (g.chron) { Chron.sort(plman.ActivePlaylist, Chron.read(plman.GetPlaylistItems(plman.ActivePlaylist), g.chron)); return; }
		plman.SortByFormat(plman.ActivePlaylist, this.sortPattern(g));
		const discs = Discs.byFolder(g) || Chron.locked(plman.ActivePlaylist) ? null : Discs.order(plman.GetPlaylistItems(plman.ActivePlaylist));
		if (discs) plman.ReorderPlaylistItems(plman.ActivePlaylist, discs);
		log(`sorted playlist by ${g.id} in ${Date.now() - t0} ms`);
	},
	set(playlistName, id) {
		if (Settings.get('grouping.perPlaylist')) {
			const per = Object.assign({}, Settings.get('grouping.byPlaylist') || {});
			per[playlistName] = id;
			Settings.set('grouping.byPlaylist', per);
		} else Settings.set('grouping.default', id);
	},

	// The groupings, for the menu here and the one in Settings. ids: 10 + place in GROUPINGS, 9 custom.
	TOP: ['release', 'album', 'artist', 'label', 'year'],
	MORE: ['master', 'albumdisc', 'labelcat', 'genre', 'country', 'decade', 'format', 'quality', 'folder'],
	choices(m, cur, extra) {
		const add = (to, id) => { const i = GROUPINGS.findIndex(g => g.id === id), g = GROUPINGS[i]; to.AppendMenuItem(id === cur ? 0x8 : 0, 10 + i, g.sub || g.name); };
		// a choice inside a side menu is named on the row that opens it
		const side = (name, sub, on) => sub.AppendTo(m, on ? 0x8 : 0, on ? name + ': ' + on : name);
		for (const id of this.TOP) add(m, id);
		const at = GROUPINGS.find(g => g.id === cur), order = new SkinMenu(), more = new SkinMenu();
		add(order, 'artistchron'); add(order, 'labelchron');
		if (extra) extra(order);
		side('Release order', order, at && at.chron ? at.sub.toLowerCase() : '');
		for (const id of this.MORE) add(more, id);
		more.AppendMenuItem(cur === 'custom' ? 0x8 : 0, 9, 'Custom\u2026');
		side('More', more, cur === 'custom' ? 'custom' : at && this.MORE.includes(cur) ? at.name.toLowerCase() : '');
		add(m, 'none');
	},

	menu(app, x, y, playlistName, onChange) {
		const cur = this.forPlaylist(playlistName).id, chron = this.get(cur).chron, dateKey = chron && Chron.MODES[chron];
		const m = new SkinMenu();
		m.AppendMenuItem(cur === 'none' ? 1 : 0, 5, 'Sort now');
		m.AppendMenuSeparator();
		this.choices(m, cur, chron && (sub => {
			const by = Settings.get(dateKey);
			sub.AppendMenuSeparator();
			sub.AppendMenuItem(by === 'first' ? 0x8 : 0, 101, 'Date: first released');
			sub.AppendMenuItem(by !== 'first' ? 0x8 : 0, 102, 'Date: this pressing');
			sub.AppendMenuItem(Settings.get('chron.compsLast') ? 0x8 : 0, 103, 'Compilations at the end');
		}));
		m.AppendMenuSeparator();
		const o = new SkinMenu();
		o.AppendMenuItem(Settings.get('grouping.sections') ? 0x8 : 0, 2, 'Show sides and discs');
		o.AppendMenuItem(Settings.get('grouping.covers') ? 0x8 : 0, 3, 'Show covers');
		o.AppendMenuItem(Settings.get('grouping.perPlaylist') ? 0x8 : 0, 4, 'Remember for each playlist');
		o.AppendMenuItem(Settings.get('grouping.autoSort') ? 0x8 : 0, 6, 'Sort by release date');
		o.AppendTo(m, 0, 'Options');
		m.Track(x, y, id => {
		if (id === 101 || id === 102) Settings.set(dateKey, id === 101 ? 'first' : 'pressing');
		else if (id === 103) Settings.set('chron.compsLast', !Settings.get('chron.compsLast'));
		else if (id >= 10) {
			const g = GROUPINGS[id - 10];
			this.set(playlistName, g.id);
			if (g.autoSort && Settings.get('grouping.autoSort')) this.sortPlaylist(g);
		}
		else if (id === 9) {
			try {
				const v = utils.InputBox(window.ID, 'Group tracks by this title formatting, for example %album artist%|%album% or %discogs_label%:', 'Custom grouping', Settings.get('grouping.custom'), true);
				if (v && v.trim()) { Settings.set('grouping.custom', v.trim()); this.set(playlistName, 'custom'); }
			} catch (e) { /* cancelled */ }
		}
		else if (id === 2) Settings.set('grouping.sections', !Settings.get('grouping.sections'));
		else if (id === 3) Settings.set('grouping.covers', !Settings.get('grouping.covers'));
		else if (id === 4) Settings.set('grouping.perPlaylist', !Settings.get('grouping.perPlaylist'));
		else if (id === 6) Settings.set('grouping.autoSort', !Settings.get('grouping.autoSort'));
		else if (id === 5) {
			this.sortPlaylist(this.forPlaylist(playlistName));
		}
		if (id > 0) onChange();
		});
	},
};

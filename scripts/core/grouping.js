'use strict';
// Playlist grouping presets. A group is a run of consecutive tracks with the
// same key. Every preset has a header title and a detail line; inside a group,
// vinyl sides and discs can be shown as section breaks.
//
// Presets are few in code and all chosen from one "Group by" menu. A custom
// grouping can be typed in, and the choice can be remembered per playlist.

const FMT_KIND = "$if($strstr($lower(%discogs_format%),vinyl),Vinyl,$if($strstr($lower(%discogs_format%),cass),Cassette,$if($strstr($lower(%discogs_format%),cd),CD,$if(%discogs_format%,Other,$if2(%media%,Unknown format)))))";
// Dates and positions come from core/tags.js (matched to foo_discogger).
const DATE_SORT = TAG.DATE_SORT;
const YEAR = TAG.YEAR;

const GROUPINGS = [
	{ id: 'release', name: 'Discogs release', menu: 'Discogs',
		key: '$if2(%discogs_release_id%,%album artist%|%album%)|$directory_path(%path%)', // a second copy in another folder is its own group
		title: '%album%', detail: "[%album artist%][  ·  " + YEAR + "][  ·  %discogs_catalog%][  ·  %discogs_country%]", sortKey: '%album artist%' },
	{ id: 'master', name: 'Discogs master (all pressings together)', menu: 'Discogs',
		key: '$if2(%discogs_master_release_id%,$if2(%discogs_release_id%,%album artist%|%album%))',
		title: '%album%', detail: "[%album artist%]  ·  all pressings", sortKey: '%album artist%' },
	{ id: 'label', name: 'Label', menu: 'Discogs',
		key: '$if2(%discogs_label%,%label%)',
		title: "$if2(%discogs_label%,$if2(%label%,No label))", detail: '', autoSort: true },
	{ id: 'labelcat', name: 'Label and catalogue number', menu: 'Discogs',
		key: '$if2(%discogs_label%,%label%)|$if2(%discogs_catalog%,%catalognumber%)',
		title: "$if2(%discogs_label%,%label%)[  ·  $if2(%discogs_catalog%,%catalognumber%)]", detail: '[%album artist% — %album%]', autoSort: true },
	{ id: 'format', name: 'Format (vinyl, CD, file)', menu: 'Discogs', key: FMT_KIND, title: FMT_KIND, detail: '', autoSort: true },
	{ id: 'country', name: 'Country of release', menu: 'Discogs',
		key: '$if2(%discogs_country%,Unknown country)', title: '$if2(%discogs_country%,Unknown country)', detail: '', autoSort: true },

	{ id: 'album', name: 'Album', menu: 'Music',
		key: '%album artist%|%album%|$directory_path(%path%)', title: '%album%', detail: '[%album artist%][  ·  ' + TAG.YEAR + ']', sortKey: '%album artist%' },
	{ id: 'albumdisc', name: 'Album and disc', menu: 'Music',
		key: '%album artist%|%album%|%discnumber%|$directory_path(%path%)', title: "%album%[  ·  Disc %discnumber%]", detail: '[%album artist%][  ·  ' + TAG.YEAR + ']', sortKey: '%album artist%' },
	{ id: 'artist', name: 'Artist', menu: 'Music', key: '%album artist%', title: '%album artist%', detail: '', autoSort: true },
	{ id: 'genre', name: 'Genre and style', menu: 'Music',
		key: TAG.GENRE + '|' + TAG.STYLE,
		title: '$if2(' + TAG.GENRE + ',Unknown genre)', detail: TAG.STYLE, autoSort: true },
	{ id: 'year', name: 'Year', menu: 'Time', key: YEAR, title: '$if2(' + YEAR + ',Unknown year)', detail: '', autoSort: true },
	{ id: 'decade', name: 'Decade', menu: 'Time', key: '$left(' + YEAR + ',3)', title: "$if(" + YEAR + ",$left(" + YEAR + ",3)0s,Unknown decade)", detail: '', autoSort: true },

	{ id: 'folder', name: 'Folder', menu: 'Files', key: '$directory_path(%path%)', title: '$directory(%path%)', detail: '$directory(%path%,2)' },
	{ id: 'quality', name: 'Quality (codec, bit depth, sample rate)', menu: 'Files',
		key: '%codec%|$info(bitspersample)|$info(samplerate)', title: '%codec%[ $info(bitspersample) bit][ · $div($info(samplerate),1000) kHz]', detail: '' },

	{ id: 'none', name: 'No grouping', menu: '', key: '', title: '[]', detail: '[]' },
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
		plman.SortByFormat(plman.ActivePlaylist, this.sortPattern(g));
		log(`sorted playlist by ${g.id} in ${Date.now() - t0} ms`);
	},
	set(playlistName, id) {
		if (Settings.get('grouping.perPlaylist')) {
			const per = Object.assign({}, Settings.get('grouping.byPlaylist') || {});
			per[playlistName] = id;
			Settings.set('grouping.byPlaylist', per);
		} else Settings.set('grouping.default', id);
	},

	// The menu: presets in small groups, then the options.
	menu(app, x, y, playlistName, onChange) {
		const cur = this.forPlaylist(playlistName).id;
		const m = new SkinMenu();
		let lastMenu = null;
		GROUPINGS.forEach((g, i) => {
			if (g.menu !== lastMenu) { if (lastMenu !== null) m.AppendMenuSeparator(); lastMenu = g.menu; }
			m.AppendMenuItem(g.id === cur ? 0x8 : 0, 10 + i, g.name);
		});
		m.AppendMenuItem(cur === 'custom' ? 0x8 : 0, 9, 'Custom…');
		m.AppendMenuSeparator();
		const o = new SkinMenu();
		o.AppendMenuItem(Settings.get('grouping.sections') ? 0x8 : 0, 2, 'Show vinyl sides and discs as sections');
		o.AppendMenuItem(Settings.get('grouping.covers') ? 0x8 : 0, 3, 'Show covers in group headers');
		o.AppendMenuItem(Settings.get('grouping.perPlaylist') ? 0x8 : 0, 4, 'Remember grouping for each playlist');
		o.AppendMenuItem(Settings.get('grouping.autoSort') ? 0x8 : 0, 6, 'Sort by release date when grouping by artist, label, year…');
		o.AppendTo(m, 0, 'Options');
		m.AppendMenuItem(cur === 'none' ? 1 : 0, 5, 'Sort this playlist by the grouping (oldest release first)');
		m.Track(x, y, id => {
		if (id >= 10) {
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

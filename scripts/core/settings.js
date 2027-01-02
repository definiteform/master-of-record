'use strict';
// Settings: defaults live here in code. Only values the user changed are
// saved (in the skin database), so the stored set stays small and readable.
// Every setting has a label and a group so the Ctrl+K search can find it later.

const SETTING_DEFS = {
	'theme':          { def: 'paper', group: 'Essentials', label: 'Theme' },
	'theme.auto':     { def: 'off',   group: 'Essentials', label: 'Day and night themes', hidden: true },
	'theme.day':      { def: 'paper', group: 'Essentials', label: 'Day theme', hidden: true },
	'theme.night':    { def: 'black', group: 'Essentials', label: 'Night theme', hidden: true },
	'theme.dayStart': { def: '07:00', group: 'Essentials', label: 'Day starts at', hidden: true },
	'theme.nightStart': { def: '19:00', group: 'Essentials', label: 'Night starts at', hidden: true },
	'theme.accents':  { def: {},      group: 'Essentials', label: 'Your accents for the Dark and Light themes', hidden: true },
	'theme.custom':   { def: [],      group: 'Essentials', label: 'Your themes', hidden: true },
	'font':           { def: 'inter', group: 'Essentials', label: 'Font', hidden: true },
	'lyrics.size':    { def: 1,       group: 'Essentials', label: 'Lyrics text size', hidden: true },
	'lyrics.online':  { def: true,    group: 'Essentials', label: 'Find lyrics online' },
	'labels.loved':   { def: [],      group: 'Essentials', label: 'Labels and artists you love', hidden: true },
	'labels.logos':   { def: {},      group: 'Essentials', label: 'Label logo lookups', hidden: true },
	'textSize':       { def: 1,       group: 'Essentials', label: 'Text size', hidden: true },
	'accentFromCover':{ def: false,   group: 'Essentials', label: 'Accent colour from cover art' },
	'window.frameless': { def: true, group: 'Essentials', label: 'Windowless (hide foobar2000 title bar, menu and toolbars)' },
	'player.bar':     { def: 'track', group: 'Essentials', label: 'Player bar: waveform, whole side or plain line', hidden: true },
	'flip.mode':      { def: 'off', group: 'Essentials', label: 'At the end of a side: carry on, pause or wait', hidden: true },
	'flip.discs':     { def: true, group: 'Essentials', label: 'Flip the record: stop between records too', hidden: true },
	'stage.meters':   { def: 'vu', group: 'Essentials', label: 'Now playing view: the meters', hidden: true },
	'stage.vuStyle':  { def: 'theme', group: 'Essentials', label: 'Now playing view: the look of the VU meters', hidden: true },
	'mini.shape':     { def: 'bar', group: 'Essentials', label: 'Mini player: shape', hidden: true },
	'mini.size':      { def: 1,     group: 'Essentials', label: 'Mini player: size', hidden: true },
	'mini.pin':       { def: true,  group: 'Essentials', label: 'Mini player stays on top of other windows' },
	'mini.pos':       { def: null,  hidden: true, label: 'Mini player: where it was' },
	'mini.back':      { def: null,  hidden: true, label: 'The full window while the mini player is on' },
	'startScreen':    { def: 'home',  group: 'Essentials', label: 'Screen shown at start' },
	'grouping.default':   { def: 'release', group: 'Essentials', label: 'Playlist grouping' },
	'chron.artistDate':  { def: 'first',    group: 'Essentials', label: 'Artist, release order: first released or this pressing', hidden: true },
	'chron.labelDate':   { def: 'pressing', group: 'Essentials', label: 'Label, release order: first released or this pressing', hidden: true },
	'chron.compsLast':   { def: true,  group: 'Essentials', label: 'Release order: compilations at the end' },
	'grouping.sections':  { def: true,  group: 'Essentials', label: 'Show vinyl sides and discs as sections' },
	'rows.plays':         { def: true,  group: 'Essentials', label: 'Playlist rows: plays and when you last played it' },
	'rows.credits':       { def: true,  group: 'Essentials', label: 'Playlist rows: who did what, from Discogs' },
	'rows.also':          { def: true,  group: 'Essentials', label: 'Playlist rows: other releases of yours with the same song' },
	'grouping.covers':    { def: true,  group: 'Essentials', label: 'Show covers in group headers' },
	'account.discogs':  { def: '', group: 'Accounts', label: 'Discogs username', hidden: true },
	'account.lastfm':   { def: '', group: 'Accounts', label: 'Last.fm username', hidden: true },
	'home.jumpShow': { def: 'most', group: 'Essentials', label: 'Home: what Jump back in lists', hidden: true },
	'home.writeups': { def: true, group: 'Essentials', label: 'Home: albums released on this day, with a few lines from Wikipedia', hidden: true },
	'home.layout': { def: null, group: 'Essentials', label: 'Home: blocks, their order, width and detail', hidden: true },
	'discogs.collectionDaily': { def: true, group: 'Accounts', label: 'Update your Discogs collection and wantlist once a day', hidden: true },
	'settings.group':   { def: 'discogs' }, // which group is open in Settings, Discogs and scrobbling ('' for none)
	'discogs.prices': { def: true, group: 'Accounts', label: 'Discogs prices in Details', hidden: true },
	'discogs.watch': { def: null, group: 'Accounts', label: 'Price watch: records and your top prices', hidden: true },
	'discogs.watchSeen': { def: null, hidden: true, label: 'Price watch: seen on Home' },
	'discogs.pressing': { def: true, group: 'Accounts', label: 'Pressing details in Details', hidden: true },
	'video.sync': { def: true, group: 'Accounts', label: 'Keep videos in time with the song', hidden: true },
	'video.ahead': { def: true, group: 'Accounts', label: 'Find videos while the music plays', hidden: true },
	'discogs.notOwnedFolders': { def: null, label: 'Collection folders that do not count as owned' },
	'loops.forever':    { def: false, hidden: true, label: 'Looping music plays on for ever (seen, not chosen: core/loops.js)' },
	'motion.level':     { def: 'fluid', group: 'Essentials', label: 'Movement: fluid, balanced or light', hidden: true },
	'motion.reduce':    { def: false, group: 'Essentials', label: 'Reduce motion (records, tape and covers stay still)' },
	'covers.animate':   { def: true, group: 'Essentials', label: 'Play animated covers' },
	'grouping.collapsed': { def: false, group: 'Essentials', label: 'Groups start collapsed' },
	'grouping.autoSort':  { def: true,  group: 'Essentials', label: 'Sort by release date when grouping by artist, label, year…' },
	'grouping.perPlaylist': { def: true, group: 'Advanced', label: 'Remember grouping for each playlist' },
	'grouping.byPlaylist':  { def: {},   group: 'Advanced', label: 'Grouping chosen per playlist', hidden: true },
	'grouping.custom':      { def: '%album artist%|%album%', group: 'Advanced', label: 'Custom grouping' },
	'library.view':       { def: 'grid',     group: 'Library', label: 'Library view (grid or list)', hidden: true },
	'library.sort':       { def: 'released', group: 'Library', label: 'Library sort order', hidden: true },
	'library.browse':     { def: 'artist',   group: 'Library', label: 'Library browse column', hidden: true },
	'library.coverSize':  { def: 1,          group: 'Library', label: 'Library cover size (old, three sizes)', hidden: true },
	'library.zoom':       { def: null,       group: 'Library', label: 'Library zoom (cover size step)', hidden: true },
	'rip.sort':           { def: 'added',    group: 'Library', label: 'Left to rip: order', hidden: true },
	'rip.hidden':         { def: null,       group: 'Library', label: 'Left to rip: hidden by you', hidden: true },
	'rip.now':            { def: null,       group: 'Library', label: 'Left to rip: ripping now', hidden: true },
	'rip.again':          { def: null,       group: 'Library', label: 'Left to rip: to be ripped again', hidden: true },
	'rip.match':          { def: null,       group: 'Library', label: 'Left to rip: matched by you', hidden: true },
	'check.hidden':       { def: null,       group: 'Library', label: 'Rip check: hidden by you', hidden: true },
	'library.facetOrder': { def: 'name',     group: 'Library', label: 'Library browse column order', hidden: true },
	'dev.speedCheck':  { def: false, hidden: true, label: 'Show the speed check in About (for skin development)' },
	'stats.playCount':  { def: '$if2(%play_count%,0)',       group: 'Advanced', label: 'Play count field' },
	'stats.lastPlayed': { def: '$if2(%last_played%,%last_played_enhanced%)',              group: 'Advanced', label: 'Last played field' },
	'stats.lastfmCount':{ def: '$if2(%lastfm_play_count%,$if2(%lastfm_playcount%,0))', group: 'Advanced', label: 'Last.fm play count field' },
};

const Settings = {
	values: {},
	load() {
		for (const k in SETTING_DEFS) this.values[k] = SETTING_DEFS[k].def;
		for (const row of Db.query('SELECT key, value FROM setting')) {
			if (!Object.prototype.hasOwnProperty.call(SETTING_DEFS, row.key)) continue;
			try { this.values[row.key] = JSON.parse(row.value); } catch (e) { /* keep default */ }
		}
	},
	get(k) { return this.values[k]; },
	set(k, v) {
		if (!(k in SETTING_DEFS)) return;
		this.values[k] = v;
		if (JSON.stringify(v) === JSON.stringify(SETTING_DEFS[k].def)) Db.exec('DELETE FROM setting WHERE key = ?', [k]);
		else Db.exec('INSERT OR REPLACE INTO setting(key, value) VALUES (?, ?)', [k, JSON.stringify(v)]);
	},
};

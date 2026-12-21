'use strict';
// Master of Record: a Discogs-first foobar2000 skin (Columns UI + JSplitter).
// Frame: left navigation bar, one now-playing bar, and one screen at a time.
// Screens are built only when first opened.

// Where the skin's scripts are: an installed copy inside the profile, or the
// development folder next to the portable test foobar2000.
const ROOT = typeof MOR_ROOT !== 'undefined' ? MOR_ROOT
	: [fb.ProfilePath + 'master-of-record\\scripts\\', fb.ProfilePath + '..\\..\\master-of-record\\scripts\\']
		.find(p => utils.IsFile(p + 'main.js')) || fb.ProfilePath + 'master-of-record\\scripts\\';
const inc = p => include(ROOT + p.replace(/\//g, '\\'));

window.DefineScript('Master of Record', { author: 'Master of Record', version: '1.0.0', features: { drag_n_drop: false } });

inc('core/util.js');
inc('core/db.js');
inc('core/settings.js');
inc('core/theme.js');
inc('core/tags.js');
inc('core/names.js');
inc('core/motion.js');
inc('core/actions.js');
inc('core/collection.js');
inc('core/lastfm.js');
inc('core/plays.js');
inc('core/move.js');
inc('core/grouping.js');
inc('core/labels.js');
inc('ui/draw.js');
inc('ui/media.js');
inc('ui/menu.js');
inc('ui/nav.js');
inc('ui/nowplaying.js');
inc('ui/titlebar.js');
inc('core/backup.js');

// open the Biography screen for one artist (from any screen)
function showBiography(name, h) {
	App.show('biography');
	if (App.screens.biography) App.screens.biography.showArtist(name, h);
}

const SCREEN_FACTORIES = {
	home:      app => { inc('screens/home.js'); return new HomeScreen(app); },
	playlist:  app => { inc('screens/playlist.js'); return new PlaylistScreen(app); },
	library:   app => { inc('screens/library.js'); return new LibraryScreen(app); },
	details:   app => { inc('screens/details.js'); return new DetailsScreen(app); },
	biography: app => { inc('screens/biography.js'); return new BiographyScreen(app); },
	lyrics:    app => { inc('screens/lyrics.js'); return new LyricsScreen(app); },
	settings:  app => { inc('screens/settings.js'); return new SettingsScreen(app); },
};

// foobar2000's usual main menu order; '-' marks a separator
const MAIN_MENU_ORDER = {
	'': ['File', 'Edit', 'View', 'Playback', 'Library', 'Help'],
	'File': ['Open...', 'Open audio CD...', 'Add files...', 'Add folder...', 'Add location...', '-',
		'New playlist', 'Load playlist...', 'Save playlist...', 'Save all playlists...', 'Previous playlist', 'Next playlist', 'Rename playlist', 'Remove playlist', '-',
		'Preferences', '-', 'Save configuration', 'Browse configuration folder', 'Reset configuration', '-', 'Restart', 'Exit'],
	'Edit': ['Undo', 'Redo', '-', 'Clear', 'Select all', 'Selection', '-', 'Sort', 'Remove duplicates', 'Remove dead items', '-', 'Search'],
	'View': ['Always on Top', 'Lock window size', '-', 'Layout', 'Mode', 'Playlist view', 'Switch to playlist', '-',
		'Visualizations', 'DSP', 'Console', 'Internet Radio', 'Playlist Manager', 'Playlist Search', '-',
		'Show status bar', 'Show status pane', 'Show now playing', 'Show now playing in playlist', 'Activate', 'Hide', 'Activate or hide'],
	'Playback': ['Stop', 'Pause', 'Play', 'Play or pause', 'Previous', 'Next', 'Random', '-',
		'Stop after current', 'Playback follows cursor', 'Cursor follows playback', '-',
		'Order', 'Seek', 'Volume', 'ReplayGain', 'Device', 'DSP settings', '-',
		'Remove now playing track from playlist', 'Flush playback queue', 'Reshuffle'],
	'Library': ['Album List', 'Search', 'ReFacets', '-', 'Configure', 'Rescan folders'],
	'Help': ['About', '-', 'Frequently asked questions', 'Title formatting help', 'Search query syntax', 'Online troubleshooter', '-',
		'Check for new foobar2000 versions', 'Check for updated components'],
};

// ---------------------------------------------------------------- painting
// The skin keeps the last full picture of the window in memory. A full repaint
// of a busy screen can take a few hundred milliseconds, far too slow to play an
// animated cover smoothly, so an animation step only copies that picture back
// and draws the cover's new frame on top (a few milliseconds). Anything else
// that asks for a repaint marks the picture out of date, and the next paint
// draws everything again, as before. When Windows itself asks for a repaint
// (another window moved away), the copy covers the whole window, so nothing is
// left blank.
const Paint = {
	ok: false,         // repaint requests could be watched; otherwise every paint is a full one
	dirty: true,
	step: false,       // the pending paint is only an animation step
	stale: true,       // the picture of the window is out of date
	cache: null,
	building: false,
	motion: [],        // animated covers in the picture: drawn fresh on every paint
	area: null,        // what the skin asked to redraw since the last paint ('all', a rectangle or null)
	clip: null,        // while painting: the only part that will reach the screen, if known
	clipGr: null,
	windowGr: null,    // while painting the window itself (not a picture of it)
	hostRepaint: window.Repaint,
	hostRepaintRect: window.RepaintRect,

	init() {
		const self = this;
		try {
			window.Repaint = function (force) { self.dirty = true; self.area = 'all'; return self.hostRepaint.call(window, force); };
			window.RepaintRect = function (x, y, w, h, force) { self.dirty = true; self.ask(x, y, w, h); return self.hostRepaintRect.call(window, x, y, w, h, force); };
			this.ok = window.Repaint !== this.hostRepaint && window.RepaintRect !== this.hostRepaintRect;
		} catch (e) { this.ok = false; }
		if (!this.ok) log('painting: repaint requests cannot be watched; animated covers repaint the whole window');
	},
	// an animation step: the window is not out of date, only the cover is
	motionRect(r) {
		if (!this.ok) { window.RepaintRect(r.x, r.y, r.w, r.h); return; }
		this.step = true;
		this.ask(r.x, r.y, r.w, r.h);
		this.hostRepaintRect.call(window, r.x, r.y, r.w, r.h);
	},
	// add a rectangle to what the next paint has to cover
	ask(x, y, w, h) {
		if (this.area === 'all') return;
		if (!this.area) { this.area = { x, y, w, h }; this.askedAt = Date.now(); return; }
		const a = this.area, x0 = Math.min(a.x, x), y0 = Math.min(a.y, y);
		this.area = { x: x0, y: y0, w: Math.max(a.x + a.w, x + w) - x0, h: Math.max(a.y + a.h, y + h) - y0 };
	},
	// true when a rectangle is wholly outside the part of the window being redrawn,
	// so drawing it (text above all) would be wasted: Windows would not show it
	outside(gr, x, y, w, h) {
		const c = this.clip;
		return gr === this.clipGr && (x >= c.x + c.w || y >= c.y + c.h || x + w <= c.x || y + h <= c.y);
	},
	// a menu or panel drawn over the screens: animations pause underneath it
	overlay() {
		return !!(MenuHost.active || (App.palette && App.palette.open) || (App.gallery && App.gallery.open) || (App.labelsPanel && App.labelsPanel.open));
	},
	// Ordinary paints draw straight to the window, so text stays crisp. Only an
	// animation step (Windows redraws just the cover's square) uses the picture of
	// the window, built the first time it is needed after something changed; GDI
	// text in that picture would come out blotchy, but none of it is ever shown.
	paint(gr) {
		const w = App.w, h = App.h, step = this.ok && this.step && !this.dirty, area = this.area;
		this.step = false; this.area = null;
		if (!step) {
			this.dirty = false;
			this.stale = true;
			// a paint the skin asked for, for part of the window only: skip text and
			// covers elsewhere (a paint Windows asks for itself draws everything)
			// (and only a paint that follows the request at once: one that waited, for
			// a minimised window say, may be Windows redrawing all of it)
			const part = this.ok && area && area !== 'all' && (area.w < w || area.h < h) && Date.now() - this.askedAt < 200;
			this.clip = part ? area : null; this.clipGr = part ? gr : null; this.windowGr = gr;
			try { App.paint(gr); } finally { this.clip = null; this.clipGr = null; this.windowGr = null; TextSprites.afterPaint(); }
			return;
		}
		if (this.stale || !this.cache || this.cache.Width !== w || this.cache.Height !== h) {
			const img = this.cache && this.cache.Width === w && this.cache.Height === h ? this.cache : gdi.CreateImage(w, h);
			const g = img.GetGraphics();
			this.motion = [];
			this.building = !this.overlay();
			try { App.paint(g); } finally { this.building = false; img.ReleaseGraphics(g); }
			this.cache = img;
			this.stale = false;
		}
		gr.DrawImage(this.cache, 0, 0, w, h, 0, 0, w, h);
		for (const m of this.motion) { if (m.draw) m.draw(gr); else drawCover(gr, m.img, m.x, m.y, m.size, m.alpha, true); }
	},
};
Paint.init();

const App = {
	w: 0, h: 0, screenId: '', screens: {}, capture: null, over: null,
	nav: null, np: null, title: null, tip: null, tipText: '', contentR: null, palette: null,

	init() {
		const t0 = Date.now();
		Settings.load();
		Theme.fonts();
		Theme.build();
		window.SetInterval(() => { if (Theme.checkAuto()) App.repaint(); }, 60000); // day and night
		this.nav = new NavBar(this);
		this.np = new NowPlayingBar(this);
		this.title = new TitleBar(this);
		Frame.apply();
		this.tip = window.CreateTooltip(Theme.f.small.Name, px(TYPE.small + 1));
		this.tip.SetMaxWidth(px(420));
		this.np.refresh();
		this.show(Settings.get('startScreen') || 'home', true);
		// your Discogs collection and wantlist: screens re-read their marks when it changes
		DiscogsCollection.onChange(() => { const p = this.screens.playlist; if (p) p.changed(); const d = this.screens.details; if (d) d.metadbChanged(); this.repaint(); });
		DiscogsCollection.start();
		this.readyMs = Date.now() - t0;
		log(`ready in ${this.readyMs} ms (screen ${window.DPI || 96} dpi, ${this.title.visible() ? 'skin title bar' : 'foobar2000 title bar'})`);
		setTimeout(() => { try { LibraryMove.announce(); } catch (e) { log('move: ' + e.message); } }, 1500);
		// the names list: the saved one at once; read again in the background once the library is ready
		Names.init();
		const namesWait = window.SetInterval(() => {
			if (!fb.IsLibraryInitialised || !fb.IsLibraryInitialised()) return;
			window.ClearInterval(namesWait);
			window.SetTimeout(() => { if (Date.now() - (Names.builtAt || 0) > 15000) Names.buildAsync(); }, Names.reg ? 5000 : 0); // unless a library change just did
		}, 250);
	},

	get screen() { return this.screens[this.screenId]; },

	show(id, initial) {
		if (!SCREEN_FACTORIES[id]) id = 'home';
		if (!this.screens[id]) {
			const t0 = Date.now();
			this.screens[id] = SCREEN_FACTORIES[id](this);
			log(`${id} screen built in ${Date.now() - t0} ms`);
			if (this.contentR) this.screens[id].layout(this.contentR.x, this.contentR.y, this.contentR.w, this.contentR.h);
		}
		this.screenId = id;
		if (this.screen.onShow) this.screen.onShow();
		if (!initial) this.repaint();
	},

	layout() {
		const navW = Theme.c.style === 'console' ? gu(14) : gu(10), npH = gu(10), tH = this.title.visible() ? gu(4) : 0;
		this.title.layout(0, 0, this.w, Math.max(1, tH));
		this.nav.layout(0, tH, navW, this.h - npH - tH);
		this.np.layout(0, this.h - npH, this.w, npH);
		this.contentR = { x: navW, y: tH, w: Math.max(0, this.w - navW), h: Math.max(0, this.h - npH - tH) };
		for (const id in this.screens) this.screens[id].layout(this.contentR.x, this.contentR.y, this.contentR.w, this.contentR.h);
	},

	paint(gr) {
		const c = Theme.c;
		gr.FillSolidRect(0, 0, this.w, this.h, c.bg);
		if (this.screen && this.contentR.w > 0) {
			const r = this.contentR;
			gr.SetSmoothingMode(0);
			this.screen.paint(gr);
		}
		this.nav.paint(gr);
		this.np.paint(gr);
		if (this.title.visible()) this.title.paint(gr);
		if (this.palette && this.palette.open) this.palette.paint(gr);
		if (this.gallery && this.gallery.open) this.gallery.paint(gr);
		if (this.labelsPanel && this.labelsPanel.open) this.labelsPanel.paint(gr);
		if (MenuHost.active) MenuHost.paint(gr);
	},

	// Ctrl+K search, loaded the first time it is opened
	search(anchor) {
		if (!this.palette) { const t0 = Date.now(); inc('ui/palette.js'); this.palette = new Palette(this); log(`search loaded in ${Date.now() - t0} ms`); }
		this.tooltip('');
		this.palette.show(anchor);
	},
	get modal() { return MenuHost.active ? MenuHost : this.palette && this.palette.open ? this.palette : this.gallery && this.gallery.open ? this.gallery : this.labelsPanel && this.labelsPanel.open ? this.labelsPanel : null; },

	// theme gallery, loaded the first time it is opened
	themes() {
		if (!this.gallery) { inc('ui/themes.js'); this.gallery = new ThemeGallery(this); }
		this.tooltip('');
		this.gallery.show();
	},

	// labels you love and their logos, loaded the first time it is opened
	labels() {
		if (!this.labelsPanel) { inc('ui/labelspanel.js'); this.labelsPanel = new LabelsPanel(this); }
		this.tooltip('');
		this.labelsPanel.show();
	},

	repaint() { window.Repaint(); },
	repaintRect(r) { if (r) window.RepaintRect(r.x, r.y, r.w, r.h); },
	// redraw a hover area with a margin for highlights drawn a little outside it,
	// kept inside the screen's own rectangle
	repaintAround(r, inside) {
		if (!r) return;
		const m = gu(1.5), b = inside || { x: 0, y: 0, w: window.Width, h: window.Height };
		const x0 = Math.max(b.x, r.x - m), y0 = Math.max(b.y, r.y - m), x1 = Math.min(b.x + b.w, r.x + r.w + m), y1 = Math.min(b.y + b.h, r.y + r.h + m);
		if (x1 > x0 && y1 > y0) window.RepaintRect(x0, y0, x1 - x0, y1 - y0);
	},

	tooltip(text) {
		if (text === this.tipText) return;
		this.tipText = text;
		this.tip.Deactivate();
		if (text) { this.tip.Text = text; this.tip.Activate(); }
	},

	partAt(x, y) {
		if (this.title.visible() && inRect(x, y, this.title.rect)) return this.title;
		if (inRect(x, y, this.np.rect)) return this.np;
		if (inRect(x, y, this.nav.rect)) return this.nav;
		if (inRect(x, y, this.contentR)) return this.screen;
		return null;
	},

	// The full foobar2000 main menu, drawn by the skin, for when its own menu
	// bar is hidden. foobar2000 lists its commands without order or separators,
	// so they are put in its usual order here (MAIN_MENU_ORDER); anything not
	// listed, such as a component's own commands, follows at the end. Commands
	// foobar2000 hides until Shift is held show only when Shift is held.
	mainMenu(x, y) {
		const extra = utils.IsKeyPressed(0x10), t0 = Date.now();
		let list = [];
		try { list = JSON.parse(fb.EnumerateMainMenuCommands()); } catch (e) { log('main menu: could not read the commands:', e.message); }
		const root = { kids: new Map() };
		for (const it of list) {
			if (!it.Visible || (it.HiddenByDefault && !extra)) continue;
			// a name may hold "/" itself ("Digital Audio (S/PDIF)"): keep brackets together
			const parts = [];
			for (const seg of it.FullPath.split('/')) {
				const last = parts[parts.length - 1];
				if (last !== undefined && (last.split('(').length > last.split(')').length)) parts[parts.length - 1] = last + '/' + seg;
				else parts.push(seg);
			}
			let node = root;
			parts.forEach((name, k) => {
				if (!node.kids.has(name)) node.kids.set(name, { name, kids: new Map() });
				node = node.kids.get(name);
				if (k === parts.length - 1) node.cmd = it;
			});
		}
		const run = [];
		const build = (node, menu, path) => {
			const order = MAIN_MENU_ORDER[path] || [];
			const names = [...node.kids.keys()];
			const known = order.filter(n => n === '-' || node.kids.has(n)), rest = names.filter(n => !order.includes(n));
			const seq = known.concat(rest.length && known.length ? ['-'] : [], rest);
			let pendingSep = false, any = false;
			for (const name of seq) {
				if (name === '-') { pendingSep = any; continue; }
				const k = node.kids.get(name);
				if (pendingSep) { menu.AppendMenuSeparator(); pendingSep = false; }
				any = true;
				if (k.kids.size) {
					const sub = new SkinMenu();
					build(k, sub, path ? path + '/' + name : name);
					sub.AppendTo(menu, 0, name);
				} else {
					run.push(k.cmd.FullPath);
					menu.AppendMenuItem((k.cmd.Disabled ? 1 : 0) | (k.cmd.Checked ? 0x8 : 0), run.length, name);
				}
			}
		};
		const m = new SkinMenu();
		build(root, m, '');
		if (!run.length) { log('main menu: no commands listed, using foobar2000\'s own menus'); this.nativeMainMenu(x, y); return; }
		log(`main menu: ${run.length} commands${extra ? ' (with Shift extras)' : ''} in ${Date.now() - t0} ms`);
		m.Track(x, y, id => { if (id > 0 && run[id - 1]) { if (!fb.RunMainMenuCommand(run[id - 1])) log('main menu: could not run', run[id - 1]); } });
	},
	// foobar2000's own File, Edit, View, Playback, Library and Help menus, as Windows draws them
	nativeMainMenu(x, y) {
		const m = new SkinMenu();
		['File', 'Edit', 'View', 'Playback', 'Library', 'Help'].forEach(name => m.AppendNative(name, (nx, ny) => {
			const sub = window.CreatePopupMenu(), mm = fb.CreateMainMenuManager();
			mm.Init(name); mm.BuildMenu(sub, 1, 9998);
			const id = sub.TrackPopupMenu(nx, ny);
			if (id > 0) mm.ExecuteByID(id - 1);
		}));
		m.Track(x, y);
	},
};

Names.onChange = () => { if (App.screens.playlist) App.screens.playlist.changed(); App.repaint(); };
LovedLabels.onChange = () => { if (App.screens.playlist) App.screens.playlist.labelsChanged(); App.repaint(); };

// ------------------------------------------------------------------ callbacks
function on_size(w, h) { App.w = w; App.h = h; Paint.area = 'all'; if (w && h) App.layout(); }
// each paint is timed (cheap): the speed check reads these
function on_paint(gr) { if (!App.w || !App.h) return; const t0 = Date.now(); Paint.paint(gr); Paint.lastMs = Date.now() - t0; Paint.count = (Paint.count || 0) + 1; }

function on_mouse_move(x, y) {
	App.mouseX = x; App.mouseY = y; // for menus opened from a click
	if (App.modal) { App.modal.move(x, y); return; }
	if (App.capture) { App.capture.move(x, y); return; }
	const p = App.partAt(x, y);
	if (p !== App.over) { if (App.over && App.over.leave) App.over.leave(); App.over = p; App.tooltip(''); }
	if (p && p.move) p.move(x, y);
}
function on_mouse_leave() { if (App.modal && App.modal.leave) App.modal.leave(); if (App.over && App.over.leave) App.over.leave(); App.over = null; App.tooltip(''); }
function on_mouse_lbtn_down(x, y) {
	if (App.modal) return;
	const p = App.partAt(x, y);
	if (p && p.down && p.down(x, y)) App.capture = p;
}
function on_mouse_lbtn_up(x, y) {
	if (App.modal) {
		if (App.title.visible() && inRect(x, y, App.title.rect) && App.modal !== MenuHost) log('title bar click taken by an open panel:', App.modal.constructor.name);
		App.modal.up(x, y); return;
	}
	const p = App.capture || App.partAt(x, y);
	App.capture = null;
	if (p && p.up) p.up(x, y);
}
function on_mouse_lbtn_dblclk(x, y) { if (App.modal) return; const p = App.partAt(x, y); if (p && p.dblclk) p.dblclk(x, y); }
function on_mouse_rbtn_up(x, y) {
	if (App.modal) { if (App.modal.rup) App.modal.rup(x, y); else App.modal.hide(); return true; }
	const p = App.partAt(x, y);
	if (p && p.rup && p.rup(x, y)) return true;
	return !utils.IsKeyPressed(0x10); // keep the JSplitter menu on Shift + right-click
}
function on_mouse_wheel(step) { if (App.modal) { App.modal.wheel(step); return; } if (App.over && App.over.wheel) App.over.wheel(step); }

function on_key_down(vkey) {
	App.skipChar = false;
	if (App.modal) { App.modal.key(vkey); return; }
	if (vkey === 0x4B && utils.IsKeyPressed(0x11)) { App.search(); return; } // Ctrl+K
	if (App.screen && typeof App.screen.key === 'function' && App.screen.key(vkey)) return;
	if (vkey === 0xBF && !utils.IsKeyPressed(0x11)) { App.search(); return; } // '/'
	const ch = String.fromCharCode(vkey);
	const it = NAV_ITEMS.find(n => n.key === ch);
	if (it && !utils.IsKeyPressed(0x11) && !utils.IsKeyPressed(0x12)) { App.show(it.id); App.skipChar = true; } // the same key's character is not typed into the new screen
	else if (vkey === 0x20) fb.PlayOrPause();
}

function on_char(code) { if (App.skipChar) { App.skipChar = false; return; } if (App.modal) App.modal.char(code); else if (App.screen && typeof App.screen.char === 'function') App.screen.char(code); }

function on_playback_new_track() { App.np.refresh(); if (App.screens.playlist) App.screens.playlist.nowPlayingChanged(); if (App.screens.details) App.screens.details.nowPlayingChanged(); if (App.screens.biography) App.screens.biography.nowPlayingChanged(); if (App.screens.lyrics) App.screens.lyrics.nowPlayingChanged(); App.repaint(); }
function on_playback_stop(reason) { App.np.motion(); if (reason !== 2) { App.np.refresh(); App.repaint(); } }
function on_playback_pause() { App.np.motion(); App.repaint(); }
function on_playback_starting() { App.repaintRect(App.np.rect); }
function on_playback_time() { App.repaintRect(App.np.rect); }
function on_playback_seek() { App.repaintRect(App.np.rect); if (App.screens.lyrics) App.screens.lyrics.seeked(); }
function on_playback_dynamic_info_track() { App.np.refresh(); App.repaintRect(App.np.rect); }
function on_playback_order_changed() { App.repaintRect(App.np.rect); }
function on_volume_change() { App.repaintRect(App.np.rect); }

function plChanged() { if (App.screens.playlist) App.screens.playlist.changed(); }
function on_playlist_switch() { plChanged(); }
function on_playlists_changed() { plChanged(); }
function on_playlist_items_added() { plChanged(); }
function on_playlist_items_removed() { plChanged(); }
function on_playlist_items_reordered() { plChanged(); }
function on_playlist_items_selection_change() { if (App.screenId === 'playlist') App.repaint(); }
function on_item_focus_change() { if (App.screens.playlist) App.screens.playlist.focusChanged(); if (App.screens.details) App.screens.details.focusChanged(); if (App.screens.biography) App.screens.biography.focusChanged(); if (App.screens.lyrics) App.screens.lyrics.focusChanged(); }

// The library changed. A play count changing (the most common case: every song
// played) leaves the tags alone, so the expensive re-reads are skipped then;
// only Home, which shows plays, reads again (in the background).
function libChanged(handles) {
	const lib = App.screens.library;
	let tags = true;
	try { tags = !handles || (lib && lib.handles ? lib.tagsChanged(handles) : Names.reg ? Names.newNames(handles) : true); } catch (e) { tags = true; }
	if (tags) { DiscogsCollection.libraryChanged(); Names.libraryChanged(handles); LovedLabels.libraryChanged(); }
	if (App.screens.home) App.screens.home.libraryChanged();
	if (lib) lib.libraryChanged(handles, tags);
	if (tags && App.screens.biography) App.screens.biography.libraryChanged();
	if (tags) Covers.forget(handles);
}
function on_library_items_added() { libChanged(); }
function on_library_items_removed() { libChanged(); }
function on_library_items_changed(handles) { libChanged(handles); }
function on_item_played() { libChanged(); }
// tags rewritten (foo_discogger, the tag editor): the playlist re-reads its rows,
// once the burst of changes is over; files outside the Media Library included
const tagsChanged = debounce(() => { const p = App.screens.playlist; if (p) p.changed(); }, 400);
function on_metadb_changed(list, fromhook) { if (fromhook) libChanged(); else tagsChanged(); if (App.screens.details) App.screens.details.metadbChanged(); }

function on_script_unload() { logFlush(); Db.close(); }

App.init();

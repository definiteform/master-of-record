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

window.DefineScript('Master of Record', { author: 'Master of Record', version: '1.4.0', features: { drag_n_drop: true } });

inc('core/util.js');
inc('core/db.js');
inc('core/settings.js');
inc('core/theme.js');
inc('core/tags.js');
inc('core/names.js');
inc('core/motion.js');
inc('core/actions.js');
inc('core/collection.js');
inc('core/pricewatch.js');
inc('core/pressings.js');
inc('core/videos.js');
inc('core/lastfm.js');
inc('core/plays.js');
inc('core/move.js');
inc('core/discs.js');
inc('core/ripcheck.js');
inc('core/dupes.js');
inc('core/samesongs.js');
inc('core/grouping.js');
inc('core/chron.js');
inc('core/labels.js');
inc('core/onlinelyrics.js');
inc('core/loops.js');
inc('core/waveform.js');
inc('core/writeups.js');
inc('ui/draw.js');
inc('ui/media.js');
inc('ui/menu.js');
inc('ui/nav.js');
inc('ui/nowplaying.js');
inc('ui/webvideo.js');
inc('core/flip.js');
inc('ui/titlebar.js');
inc('core/backup.js');
inc('core/refresh.js');
// your own additions, if you made any: a script in the data folder, which updates leave alone
if (utils.IsFile(MOR.dataDir + 'my-copy.js')) try { include(MOR.dataDir + 'my-copy.js'); } catch (e) { log('my-copy.js failed:', e.message); }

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
	video:     app => { inc('screens/video.js'); return new VideoScreen(app); },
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
// A paint the skin asks for, for part of the window only (a hover, a scroll, the
// clock, a turning record or an animated cover), redraws just that part: text and
// covers elsewhere are skipped, so it takes a few milliseconds. (Animation steps
// used to be copied from a saved picture of the window, but every other repaint put
// that picture out of date, and rebuilding it off-screen took 300 ms: a stutter once
// a second while music played.) When Windows itself asks for a repaint (another
// window moved away), everything is drawn.
const Paint = {
	ok: false,         // repaint requests could be watched; otherwise every paint is a full one
	area: null,        // what the skin asked to redraw since the last paint ('all', a rectangle or null)
	askedAt: 0,
	clip: null,        // while painting: the only part that will reach the screen, if known
	clipGr: null,
	windowGr: null,    // while painting the window itself (not a picture of it)
	building: false,   // (kept for the cover and record code: never true now)
	motion: [],
	hostRepaint: window.Repaint,
	hostRepaintRect: window.RepaintRect,

	init() {
		const self = this;
		try {
			window.Repaint = function (force) { self.area = 'all'; return self.hostRepaint.call(window, force); };
			window.RepaintRect = function (x, y, w, h, force) { self.ask(x, y, w, h); return self.hostRepaintRect.call(window, x, y, w, h, force); };
			this.ok = window.Repaint !== this.hostRepaint && window.RepaintRect !== this.hostRepaintRect;
		} catch (e) { this.ok = false; }
		if (!this.ok) log('painting: repaint requests cannot be watched; every paint draws the whole window');
	},
	// an animation step (a turning record, a cover's next frame): just that square
	motionRect(r) { window.RepaintRect(r.x, r.y, r.w, r.h); },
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
		return !!(App.small || MenuHost.active || (App.palette && App.palette.open) || (App.gallery && App.gallery.open) || (App.labelsPanel && App.labelsPanel.open) || (App.panel && App.panel.open));
	},
	paint(gr) {
		const w = App.w, h = App.h, area = this.area;
		this.area = null;
		// (with the video player on screen, or just gone, Windows may be redrawing all of it too)
		// (only a paint that follows the request at once: one that waited, for a
		// minimised window say, may be Windows redrawing all of it)
		const part = this.ok && area && area !== 'all' && (area.w < w || area.h < h) && Date.now() - this.askedAt < 200 && !(WebVideo.shown || Date.now() < WebVideo.wholeUntil);
		this.clip = part ? area : null; this.clipGr = part ? gr : null; this.windowGr = gr;
		try { App.paint(gr); } finally { this.clip = null; this.clipGr = null; this.windowGr = null; TextSprites.afterPaint(); }
	},
};
Paint.init();

const App = {
	w: 0, h: 0, screenId: '', screens: {}, capture: null, over: null,
	mini: null, nav: null, np: null, title: null, tip: null, tipText: '', contentR: null, palette: null,

	init() {
		const t0 = Date.now();
		Settings.load();
		Theme.fonts();
		Theme.build();
		window.SetInterval(() => { if (Theme.checkAuto()) { if (App.small) App.mini.fit(App.mini.where()); App.repaint(); } }, 60000); // day and night
		this.nav = new NavBar(this);
		this.np = new NowPlayingBar(this);
		this.title = new TitleBar(this);
		Frame.apply();
		// foobar2000 was closed while the mini player was on: the full window comes back
		if (Settings.get('mini.back')) { try { inc('ui/mini.js'); MiniPlayer.recover(); } catch (e) { log('mini player: could not restore the window:', e.message); } }
		this.tip = window.CreateTooltip(Theme.f.small.Name, px(TYPE.small + 1));
		this.tip.SetMaxWidth(px(420));
		this.np.refresh();
		Flip.check();
		WebVideo.quiet();
		Waveforms.onChange = () => { if (!App.small) App.repaintRect(App.np.waveR); };
		this.show(Settings.get('startScreen') || 'home', true);
		// your Discogs collection and wantlist: screens re-read their marks when it changes
		DiscogsCollection.onChange(busy => { if (busy) { if (['settings', 'home', 'library'].includes(this.screenId)) this.repaint(); return; } const p = this.screens.playlist; if (p) p.changed(); const d = this.screens.details; if (d) d.metadbChanged(); this.repaint(); });
		DiscogsCollection.start();
		PriceWatch.start();
		PriceWatch.listeners.push(() => { if (this.nav) this.repaintRect(this.nav.rect); if (this.screenId === 'home' || this.screenId === 'details') this.repaintRect(this.screen.rect); if (this.panel && this.panel.open) this.repaint(); });
		DiscogsMarket.listeners.push(rid => { const d = this.screens.details; if (d) d.pricesArrived(rid); });
		DiscogsPressing.listeners.push(rid => { const d = this.screens.details; if (d) d.pricesArrived(rid); });
		this.readyMs = Date.now() - t0;
		log(`ready in ${this.readyMs} ms (screen ${window.DPI || 96} dpi, ${this.title.visible() ? 'skin title bar' : 'foobar2000 title bar'})`);
		setTimeout(() => { try { LibraryMove.announce(); } catch (e) { log('move: ' + e.message); } }, 1500);
		// the names list: the saved one at once; read again in the background once the library is ready
		Names.init(); Dupes.init();
		const namesWait = window.SetInterval(() => {
			if (!fb.IsLibraryInitialised || !fb.IsLibraryInitialised()) return;
			window.ClearInterval(namesWait);
			window.SetTimeout(() => { if (Date.now() - (Names.builtAt || 0) > 15000) Names.buildAsync(); }, Names.reg ? 5000 : 0); // unless a library change just did
			Dupes.soon(12000);
		}, 250);
	},

	get screen() { return this.screens[this.screenId]; },

	// the mini player (ui/mini.js), loaded the first time it is used
	get small() { return !!(this.mini && this.mini.on); },
	toggleMini() {
		if (this.big) { this.stage.hide(); this.backToNow = true; } // leaving the mini player opens it again
		if (!this.mini) { inc('ui/mini.js'); this.mini = new MiniPlayer(this); }
		if (this.mini.on) this.mini.leaveMini(); else this.mini.enter();
	},

	// the now playing view (ui/stage.js): everything beside the rail, loaded the first time it is used
	get big() { return !!(this.stage && this.stage.open); },
	// what the rail marks: the screen, or the now playing view while it is open
	get place() { return this.big ? 'now' : this.screenId; },
	nowPlaying() {
		if (this.small || this.big) return;
		if (!this.stage) { const t0 = Date.now(); inc('ui/wattmeter.js'); inc('ui/turntable.js'); inc('ui/beside.js'); inc('ui/stage.js'); this.stage = new Stage(this); log(`now playing view loaded in ${Date.now() - t0} ms`); }
		this.stage.show();
	},
	// the player bar, and the now playing view when it is open
	bars(fn) { fn(this.np); if (this.big) fn(this.stage); },

	show(id, initial) {
		if (this.big) this.stage.hide();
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
		if (this.small) { this.mini.layout(this.w, this.h); return; }
		if (this.stage) { this.stage.place(); if (this.big) this.stage.meters = null; }
		const navW = gu(10), npH = gu(10), tH = this.title.visible() ? gu(4) : 0;
		this.title.layout(0, 0, this.w, Math.max(1, tH));
		this.rail();
		this.np.layout(0, this.h - npH, this.w, npH);
		// console style: the screens sit between the bars along the top and bottom (ui/nav.js)
		const bars = Theme.c.style === 'console', edge = bars ? px(12) : 0, top = tH + edge, end = this.h - npH - edge;
		this.contentR = { x: navW, y: top, w: Math.max(0, this.w - navW), h: Math.max(0, end - top) };
		for (const id in this.screens) this.screens[id].layout(this.contentR.x, this.contentR.y, this.contentR.w, this.contentR.h);
	},

	// the rail: its buttons always in the same places; beside the now playing view, which has no
	// player bar under it, it runs on to the bottom of the window
	rail() { const tH = this.title.visible() ? gu(4) : 0, npH = gu(10); this.nav.layout(0, tH, gu(10), this.h - npH - tH, this.big ? npH : 0); },

	paint(gr) {
		if (this.small) { this.mini.paint(gr); return; }
		const c = Theme.c, covered = this.gallery && this.gallery.hides(Paint.clip) && gr === Paint.clipGr; // only a part of the theme gallery
		if (covered) { /* nothing behind it shows */ } else if (this.big) { if (!this.stage.paint(gr)) { this.nav.paint(gr); if (PriceWatch.fresh()) this.nav.dot(gr); } } else {
		gr.FillSolidRect(0, 0, this.w, this.h, c.bg);
		if (this.screen && this.contentR.w > 0) {
			const r = this.contentR;
			gr.SetSmoothingMode(0);
			this.screen.paint(gr);
		}
		this.nav.paint(gr);
		if (PriceWatch.fresh()) this.nav.dot(gr);
		this.np.paint(gr);
		}
		if (!covered && this.title.visible()) this.title.paint(gr);
		if (this.palette && this.palette.open) this.palette.paint(gr);
		if (this.gallery && this.gallery.open) this.gallery.paint(gr);
		if (this.labelsPanel && this.labelsPanel.open) this.labelsPanel.paint(gr);
		if (this.panel && this.panel.open) this.panel.paint(gr);
		if (MenuHost.active) MenuHost.paint(gr);
	},

	// Ctrl+K search, loaded the first time it is opened
	search(anchor) {
		if (!this.palette) { const t0 = Date.now(); inc('ui/palette.js'); this.palette = new Palette(this); log(`search loaded in ${Date.now() - t0} ms`); }
		this.tooltip('');
		this.palette.show(anchor);
	},
	get modal() { return MenuHost.active ? MenuHost : this.palette && this.palette.open ? this.palette : this.gallery && this.gallery.open ? this.gallery : this.labelsPanel && this.labelsPanel.open ? this.labelsPanel : this.panel && this.panel.open ? this.panel : null; },
	// a panel over the screens ('watch', 'pressing'), loaded the first time it is opened
	openPanel(name, arg) {
		if (!this.panels) { inc('ui/panel.js'); this.panels = {}; }
		if (!this.panels[name]) { inc('ui/' + name + 'panel.js'); this.panels[name] = new (PANELS[name])(this); }
		if (this.panel && this.panel.open) this.panel.hide();
		this.tooltip('');
		this.panel = this.panels[name]; this.panel.show(arg);
	},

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
	repaintRect(r) { if (this.big) { if (!r) return; if (r === this.np.rect) r = this.stage.rect; else if (r === this.np.waveR) r = this.stage.waveR; } if (this.small) { if (r === this.np.rect) window.Repaint(); return; } if (r) window.RepaintRect(r.x, r.y, r.w, r.h); },
	// redraw a hover area with a margin for highlights drawn a little outside it,
	// kept inside the screen's own rectangle
	repaintAround(r, inside) {
		if (!r || this.small) return;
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
		if (this.small) return this.mini;
		if (this.title.visible() && inRect(x, y, this.title.rect)) return this.title;
		if (this.big) return inRect(x, y, this.nav.rect) ? this.nav : this.stage;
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
			const id = MenuHost.popNative(sub, nx, ny);
			if (id > 0) mm.ExecuteByID(id - 1);
		}));
		m.Track(x, y);
	},
};

Names.onChange = () => { if (App.screens.playlist) App.screens.playlist.changed(); App.repaint(); };
LovedLabels.onChange = () => { const p = App.screens.playlist, d = App.screens.details; if (p) p.labelsChanged(); if (d && d.cardH) d.cardH.clear(); App.repaint(); }; // a logo that arrives changes the height of Details' cards

// ------------------------------------------------------------------ callbacks
function on_size(w, h) { App.w = w; App.h = h; Paint.area = 'all'; if (w && h) App.layout(); }
// each paint is timed (cheap): the speed check reads these
function on_paint(gr) { if (!App.w || !App.h) return; const t0 = Date.now(); Paint.paint(gr); Paint.lastMs = Date.now() - t0; Paint.count = (Paint.count || 0) + 1; if (App.screens.video) App.screens.video.cover(); }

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
	App.skipUp = false;
	if (App.modal) { if (App.modal === App.panel) App.modal.down(x, y); return; }
	const p = App.partAt(x, y);
	if (p && p.down && p.down(x, y)) App.capture = p;
}
function on_mouse_lbtn_up(x, y) {
	if (App.skipUp) { App.skipUp = false; return; } // the end of the double-click that left the mini player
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
// Files and folders dragged in from outside: the screen under the mouse takes them if it can
// (dragOver gives the text shown at the mouse, or nothing to refuse them). Always a copy:
// a "move" would let Windows remove the files from where they were.
function on_drag_enter(action, x, y) { on_drag_over(action, x, y); }
function on_drag_over(action, x, y) {
	const copy = (action.Effect & 1) || (action.Effect & 4), p = App.modal || App.small || !copy ? null : App.partAt(x, y), to = p && p.dragOver ? p : null;
	if (App.dropOn && App.dropOn !== to) App.dropOn.dragLeave();
	App.dropOn = to;
	const text = to ? to.dragOver(x, y) : '';
	action.Effect = text ? copy : 0;
	if (text) action.Text = text;
}
function on_drag_leave() { if (App.dropOn) App.dropOn.dragLeave(); App.dropOn = null; }
function on_drag_drop(action, x, y) {
	on_drag_over(action, x, y);
	const to = App.dropOn; App.dropOn = null;
	if (!to) return;
	if (action.Effect) to.dropped(action); else to.dragLeave();
}

function on_mouse_wheel(step) { if (App.modal) { App.modal.wheel(step); return; } if (App.small) { App.mini.wheel(step); return; } if (App.over && App.over.wheel) App.over.wheel(step); }

// on every screen, the mini player too: Ctrl+Left and Ctrl+Right change the song, Ctrl+Up and Ctrl+Down the volume
function songKey(vkey) {
	if (vkey < 0x25 || vkey > 0x28 || !utils.IsKeyPressed(0x11) || utils.IsKeyPressed(0x12)) return false;
	if (vkey === 0x25) fb.Prev(); else if (vkey === 0x27) fb.Next();
	else App.np.setVolFrac(App.np.volFrac() + (vkey === 0x26 ? 0.05 : -0.05));
	return true;
}
function on_key_down(vkey) {
	App.skipChar = false;
	if (vkey === 0x4D && utils.IsKeyPressed(0x11) && !MenuHost.active) { App.skipChar = true; App.toggleMini(); return; } // Ctrl+M
	if (vkey === 0x74 && !MenuHost.active) { Refresh.now(); return; } // F5
	if (!App.modal && songKey(vkey)) { App.skipChar = true; return; }
	if (App.small) { App.skipChar = true; App.mini.key(vkey); return; }
	if (App.modal) { App.modal.key(vkey); return; }
	if (vkey === 0x70) { App.openPanel('keys'); return; } // F1
	if (vkey === 0x4B && utils.IsKeyPressed(0x11)) { App.search(); return; } // Ctrl+K
	if (vkey === 0x4A && utils.IsKeyPressed(0x11)) { App.skipChar = true; App.nowPlaying(); return; } // Ctrl+J
	if (App.big) { if (App.stage.key(vkey)) { App.skipChar = true; return; } }
	else if (App.screen && typeof App.screen.key === 'function' && App.screen.key(vkey)) return;
	// Page Up, Page Down, Home and End scroll any screen that has not used them itself
	const turn = { 0x21: 1, 0x22: -1, 0x24: 1e5, 0x23: -1e5 }[vkey];
	if (turn && !App.big && App.screen && App.screen.pageSteps && !utils.IsKeyPressed(0x11) && !utils.IsKeyPressed(0x12)) { App.screen.wheel(turn * App.screen.pageSteps()); return; }
	if (vkey === 0xBF && !utils.IsKeyPressed(0x11)) { App.search(); return; } // '/'
	const ch = String.fromCharCode(vkey);
	const it = NAV_ITEMS.find(n => n.key === ch);
	if (it && !utils.IsKeyPressed(0x11) && !utils.IsKeyPressed(0x12)) { if (it.run) it.run(); else App.show(it.id); App.skipChar = true; } // the same key's character is not typed into the new screen
	else if (vkey === 0x20) Flip.toggle();
}

function on_char(code) { if (App.small) return; if (App.skipChar) { App.skipChar = false; return; } if (App.modal) App.modal.char(code); else if (!App.big && App.screen && typeof App.screen.char === 'function') App.screen.char(code); }

// The track you played is selected too. When it ends, the selection goes with the music
// to the next track. Anything else you have selected stays as it is.
const PlayedSelection = {
	last: null, // { pl, path, sub }: the track playing now
	now() {
		const loc = plman.GetPlayingItemLocation(), h = fb.GetNowPlaying();
		return loc && loc.IsValid && h ? { pl: loc.PlaylistIndex, i: loc.PlaylistItemIndex, path: h.RawPath, sub: h.SubSong } : null;
	},
	follow() {
		const was = this.last, is = this.last = this.now();
		if (!was || !is || was.pl !== is.pl) return;
		const sel = plman.GetPlaylistSelectedItems(is.pl);
		if (!sel || sel.Count !== 1 || sel[0].RawPath !== was.path || sel[0].SubSong !== was.sub || plman.IsPlaylistItemSelected(is.pl, is.i)) return;
		plman.ClearPlaylistSelection(is.pl);
		plman.SetPlaylistSelectionSingle(is.pl, is.i, true);
		plman.SetPlaylistFocusItem(is.pl, is.i);
	},
};
try { PlayedSelection.last = PlayedSelection.now(); } catch (e) { /* nothing playing */ }

function on_playback_new_track() { Loops.read(); PlayedSelection.follow(); Flip.started(); App.bars(b => { b.refresh(); b.started(); }); miniChanged(); if (App.screens.playlist) App.screens.playlist.nowPlayingChanged(); if (App.screens.details) App.screens.details.nowPlayingChanged(); if (App.screens.biography) App.screens.biography.nowPlayingChanged(); if (App.screens.lyrics) App.screens.lyrics.nowPlayingChanged(); if (App.screens.video) App.screens.video.nowPlayingChanged(); if (App.screenId !== 'video') Videos.ahead(); App.repaint(); }
function on_playback_stop(reason) { Loops.over(); Flip.stopped(reason); App.bars(b => b.motion()); if (reason !== 2) { if (App.screens.video) App.screens.video.musicChanged(); App.bars(b => b.refresh()); miniChanged(); App.repaint(); } }
function on_playback_pause() { App.bars(b => b.motion()); if (App.screens.video) App.screens.video.musicChanged(); App.repaint(); }
function on_playback_starting() { App.repaintRect(App.np.rect); }
function on_playback_time() { if (Loops.second()) { App.bars(b => b.refresh()); App.repaint(); } if (App.big) App.stage.second(); else App.repaintRect(App.np.rect); if (App.screens.video) App.screens.video.second(); }
function on_playback_seek() { if (App.screens.video) App.screens.video.seeked(); App.bars(b => b.arrived()); App.repaintRect(App.np.rect); if (App.screens.lyrics) App.screens.lyrics.seeked(); }
function on_playback_dynamic_info_track() { App.bars(b => b.refresh()); miniChanged(); App.repaintRect(App.np.rect); }
function on_playback_order_changed() { if (App.big) App.stage.refresh(); Flip.check(); miniChanged(); App.repaintRect(App.np.rect); }
function on_playback_queue_changed() { if (App.big) App.stage.refresh(); Flip.check(); miniChanged(); }
function on_always_on_top_changed() { if (App.small) App.repaint(); }
function on_volume_change() { App.repaintRect(App.np.rect); }

// what the mini player shows: the track, and the one after it
function miniChanged() { if (App.small) { App.mini.refresh(); App.repaint(); } }
function plChanged() { Flip.checkSoon(); miniChanged(); if (App.screens.playlist) App.screens.playlist.changed(); }
function on_playlist_switch() { plChanged(); }
function on_playlists_changed() { plChanged(); }
function on_playlist_items_added() { plChanged(); App.bars(b => b.playlistChanged()); }
function on_playlist_items_removed() { plChanged(); App.bars(b => b.playlistChanged()); }
function on_playlist_items_reordered() { plChanged(); App.bars(b => b.playlistChanged()); }
function on_playlist_items_selection_change() { if (App.screenId === 'playlist') App.repaint(); }
function on_item_focus_change() { if (App.screens.playlist) App.screens.playlist.focusChanged(); if (App.screens.details) App.screens.details.focusChanged(); if (App.screens.biography) App.screens.biography.focusChanged(); if (App.screens.lyrics) App.screens.lyrics.focusChanged(); if (App.screens.video) App.screens.video.focusChanged(); }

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
	if (tags && handles) { Dupes.soon(6000); SameSongs.soon(); }
	if (tags && App.screens.biography) App.screens.biography.libraryChanged();
	if (tags) Covers.forget(handles);
}
function on_library_items_added() { libChanged(); Dupes.soon(6000); SameSongs.soon(); }
function on_library_items_removed() { libChanged(); Dupes.soon(6000); SameSongs.soon(); }
function on_library_items_changed(handles) { libChanged(handles); }
function on_item_played(handle) { libChanged(); window.SetTimeout(() => { const p = App.screens.playlist; if (p && handle) p.played(handle); }, 1500); } // (1.5 s: both play counters have written it down by then)
// tags rewritten (foo_discogger, the tag editor): the playlist re-reads its rows,
// once the burst of changes is over; files outside the Media Library included
const tagsChanged = debounce(() => { const p = App.screens.playlist; if (p) p.changed(); }, 400);
function on_metadb_changed(list, fromhook) { if (fromhook) libChanged(); else tagsChanged(); miniChanged(); if (App.screens.details) App.screens.details.metadbChanged(); }

function on_script_unload() { Flip.disarm(); if (App.screens.video) App.screens.video.close(); if (App.small) App.mini.unload(); logFlush(); Db.close(); }

App.init();

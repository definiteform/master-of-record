'use strict';
// Settings screen: every skin setting in one place, in sections down the left
// (Look, Playlist, Library, Labels and artists, Lyrics, Window and start-up,
// Play counts, About). Changes apply at once; there is nothing to save.
// The theme gallery and the Labels and artists you love panel open from here.

const SETTINGS_SECTIONS = [
	{ id: 'look',     name: 'Look',                icon: '\uE790' },
	{ id: 'playlist', name: 'Playlist',            icon: '\uE8FD' },
	{ id: 'library',  name: 'Library',             icon: '\uE8F1' },
	{ id: 'labels',   name: 'Labels and artists',  icon: '\uE734' },
	{ id: 'accounts', name: 'Discogs and scrobbling', icon: '\uE77B' },
	{ id: 'lyrics',   name: 'Lyrics',              icon: ICON.lyrics },
	{ id: 'window',   name: 'Window and start-up', icon: '\uE737' },
	{ id: 'counts',   name: 'Play counts',         icon: '\uE9D9' },
	{ id: 'about',    name: 'About',               icon: '\uE946' },
];

class SettingsScreen {
	constructor(app) {
		this.app = app; this.rect = null; this.sec = 'look';
		this.hits = []; this.hot = ''; this.scroll = 0; this.contentH = 0; this.sb = new SkinScroll();
	}

	layout(x, y, w, h) {
		this.rect = { x, y, w, h };
		const railW = Math.min(gu(30), Math.max(gu(22), Math.floor(w * 0.2)));
		this.railR = { x, y, w: railW, h };
		this.bodyR = { x: x + railW, y, w: w - railW, h };
		this.clamp();
	}

	onShow() { this.hot = ''; }

	// ---------------------------------------------------------- helpers
	hit(id, r, o) { this.hits.push(Object.assign({ id, r }, o)); }
	apply(fn) { fn(); this.app.repaint(); }
	clamp() { if (this.bodyR) this.scroll = Math.max(0, Math.min(this.scroll, this.contentH - this.bodyR.h)); }

	toggle(gr, id, x, y, on, set) {
		const c = Theme.c, w = gu(5.5), h = gu(3), r = { x: x - w, y, w, h };
		roundRect(gr, r.x, r.y, w, h, Math.floor(h / 2), on ? c.accent : this.hot === id ? mix(c.line, c.text, 0.25) : c.line);
		const k = h - px(6);
		gr.SetSmoothingMode(4);
		gr.FillEllipse(on ? r.x + w - k - px(3) : r.x + px(3), r.y + px(3), k, k, on ? c.onAccent : c.bg);
		gr.SetSmoothingMode(0);
		this.hit(id, r, { run: () => this.apply(() => set(!on)), tip: on ? 'On: click to turn off' : 'Off: click to turn on' });
		return h;
	}

	// options as one row of pills; `x` is the right edge
	seg(gr, id, x, y, options, current, set) {
		const c = Theme.c, f = Theme.f, h = gu(3.5);
		const ws = options.map(([, label]) => textW(gr, label, f.small) + gu(3)), w = ws.reduce((a, b) => a + b, 0) + px(4);
		let ox = x - w;
		roundRect(gr, ox, y, w, h, px(9), c.raised);
		ox += px(2);
		options.forEach(([value, label], i) => {
			const r = { x: ox, y: y + px(2), w: ws[i], h: h - px(4) }, on = value === current, hid = id + ':' + i;
			if (on) roundRect(gr, r.x, r.y, r.w, r.h, px(7), c.accent);
			else if (this.hot === hid) roundRect(gr, r.x, r.y, r.w, r.h, px(7), c.hover);
			txt(gr, label, f.small, on ? c.onAccent : c.text, r.x, r.y, r.w, r.h, DT.center | DT_LINE);
			if (!on) this.hit(hid, r, { run: () => this.apply(() => set(value)) });
			ox += ws[i];
		});
		return h;
	}

	button(gr, id, label, x, y, run, o = {}) {
		const c = Theme.c, f = Theme.f, w = textW(gr, label, f.small) + gu(3), h = gu(3.5), r = { x: x - w, y, w, h };
		roundRect(gr, r.x, r.y, w, h, px(9), o.primary ? (this.hot === id ? mix(c.accent, c.text, 0.15) : c.accent) : o.on ? mix(c.raised, c.text, this.hot === id ? 0.2 : 0.1) : this.hot === id ? c.hover : c.raised);
		txt(gr, label, f.small, o.primary ? c.onAccent : c.text, r.x, r.y, w, h, DT.center | DT_LINE);
		this.hit(id, r, { run, tip: o.tip });
		return w;
	}

	// one setting: name and a line of help on the left, its control on the right. The help is
	// broken into lines once and kept: letting Windows wrap it took up to 6 ms a text, every frame.
	row(gr, name, help, control) {
		const c = Theme.c, f = Theme.f, R = this.colR;
		const lw = Math.floor(R.w * 0.68);
		const b = help ? textBlock(gr, help, f.small, lw) : null, hh = b ? b.lines.length * b.lineH : 0;
		const y = this.y;
		txt(gr, name, f.body, c.text, R.x, y, lw, gu(3));
		if (b) drawTextBlock(gr, b, f.small, c.dim, R.x, y + gu(3), lw);
		const ch = control ? control(R.x + R.w, y) || gu(3.5) : 0;
		this.y = y + Math.max(gu(3) + hh, ch) + gu(2);
		gr.FillSolidRect(R.x, this.y - gu(1), R.w, 1, c.line);
		this.y += gu(1);
	}

	heading(gr, s, sub) {
		const c = Theme.c, f = Theme.f, R = this.colR;
		txt(gr, s, f.title, c.text, R.x, this.y, R.w, gu(4));
		this.y += gu(4.5);
		if (sub) {
			this.y += drawTextBlock(gr, textBlock(gr, sub, f.small, R.w), f.small, c.dim, R.x, this.y, R.w) + gu(1);
		}
		this.y += gu(2);
	}

	// a title formatting field: shown, with Change… and Reset
	field(gr, key, x, y, title) {
		const f = Theme.f, c = Theme.c;
		let w = this.button(gr, 'edit:' + key, 'Change…', x, y, () => {
			let v;
			try { v = utils.InputBox(window.ID, title, MOR.name, Settings.get(key), true); } catch (e) { return; }
			v = String(v || '').trim();
			if (v) { Settings.set(key, v); this.dataChanged(); this.app.repaint(); }
		});
		if (Settings.get(key) !== SETTING_DEFS[key].def) w += gu(1) + this.button(gr, 'reset:' + key, 'Reset', x - w - gu(1), y, () => { Settings.set(key, SETTING_DEFS[key].def); this.dataChanged(); this.app.repaint(); }, { tip: SETTING_DEFS[key].def });
		const vx = this.colR.x + Math.floor(this.colR.w * 0.68) + gu(2);
		txt(gr, Settings.get(key), f.small, c.faint, vx, y, x - w - gu(2) - vx, gu(3.5));
		return gu(3.5);
	}

	dataChanged() {
		const s = this.app.screens;
		if (s.home && s.home.refresh) s.home.refresh();
		if (s.playlist && s.playlist.changed) s.playlist.changed();
		if (s.library && s.library.refresh) s.library.refresh();
	}
	playlistChanged() { const p = this.app.screens.playlist; if (p) { if (p.groupCovers) p.groupCovers.clear(); if (p.changed) p.changed(); } }

	// ---------------------------------------------------------- paint
	paint(gr) {
		const c = Theme.c, f = Theme.f, r = this.rect;
		this.hits = [];
		gr.SetTextRenderingHint(5);
		this.paintRail(gr);
		const B = this.bodyR;
		const colW = Math.min(B.w - gu(8), gu(230)); // use the width: long help text reads in fewer lines
		this.colR = { x: B.x + gu(4), w: colW };
		gr.PushClip(B.x, B.y, B.w, B.h);
		this.y = B.y + gu(3) - this.scroll;
		const top = this.y;
		this['sec_' + this.sec](gr);
		this.contentH = this.y - top + gu(4);
		gr.PopClip();
		this.sb.paint(gr, B, this.scroll, this.contentH);
	}

	paintRail(gr) {
		const c = Theme.c, f = Theme.f, R = this.railR;
		gr.FillSolidRect(R.x, R.y, R.w, R.h, c.raised);
		txt(gr, 'Settings', f.title, c.text, R.x + gu(2.5), R.y + gu(3), R.w - gu(4), gu(4));
		let y = R.y + gu(9);
		for (const s of SETTINGS_SECTIONS) {
			const on = s.id === this.sec, id = 'sec:' + s.id, rr = { x: R.x + gu(1), y, w: R.w - gu(2), h: gu(4.5) };
			if (on) roundRect(gr, rr.x, rr.y, rr.w, rr.h, px(9), c.accentSoft);
			else if (this.hot === id) roundRect(gr, rr.x, rr.y, rr.w, rr.h, px(9), c.hover);
			if (on) roundRect(gr, rr.x, rr.y + px(10), px(3), rr.h - px(20), px(2), c.accent);
			txt(gr, s.icon, f.icon, on ? c.accent : c.dim, rr.x + gu(1.5), rr.y, gu(3), rr.h, DT_LINE);
			txt(gr, s.name, on ? f.bodyBold : f.body, c.text, rr.x + gu(5.5), rr.y, rr.w - gu(6), rr.h);
			this.hit(id, rr, { run: () => { this.sec = s.id; this.scroll = 0; this.app.repaint(); } });
			y += gu(5);
		}
	}

	// ---------------------------------------------------------- sections
	sec_look(gr) {
		this.heading(gr, 'Look', 'Themes, colour, font and size. Everything changes as you click.');
		const mode = Settings.get('theme.auto');
		this.row(gr, 'Theme', mode === 'off' ? `${Theme.byId(Settings.get('theme')).name}. Browse every theme with a live preview, or make your own.`
			: `Day: ${Theme.byId(Settings.get('theme.day')).name}.  Night: ${Theme.byId(Settings.get('theme.night')).name}.`,
		(x, y) => (this.button(gr, 'gallery', 'Choose a theme…', x, y, () => this.app.themes(), { primary: true }), gu(3.5)));
		this.row(gr, 'Day and night', mode === 'off' ? 'One theme all the time.' : mode === 'windows' ? 'Follows Windows light and dark mode.' : 'Switches at the times below.',
			(x, y) => this.seg(gr, 'auto', x, y, [['off', 'Off'], ['windows', 'Windows'], ['time', 'Clock']], mode, v => {
				if (v !== 'off' && Settings.get('theme.auto') === 'off') {
					if (!Theme.isNightFor(v)) Settings.set('theme.day', Settings.get('theme')); else Settings.set('theme.night', Settings.get('theme'));
				}
				Settings.set('theme.auto', v); Theme.build();
			}));
		if (mode === 'time') {
			for (const [key, name] of [['theme.dayStart', 'Day starts at'], ['theme.nightStart', 'Night starts at']]) {
				this.row(gr, name, Settings.get(key), (x, y) => (this.button(gr, 'time:' + key, 'Change…', x, y, () => this.askTime(key, name + ' (hh:mm)')), gu(3.5)));
			}
		}
		this.row(gr, 'Accent colour', 'Progress, the playing row and highlights. ' + (Theme.byId(Theme.chosenId()).own ? 'Pick yours under Choose a theme, or let it follow the album playing.' : 'From the cover, it follows the album playing.'),
			(x, y) => this.seg(gr, 'acc', x, y, [[false, 'Theme'], [true, 'From the cover']], Settings.get('accentFromCover'), v => { Settings.set('accentFromCover', v); Theme.build(); }));
		if (Theme.hasInter()) this.row(gr, 'Font', 'Inter ships with the skin and stays clear at small sizes.',
			(x, y) => this.seg(gr, 'font', x, y, [['inter', 'Inter'], ['segoe', 'Segoe UI']], Settings.get('font'), v => { Settings.set('font', v); Theme.fonts(); this.app.layout(); }));
		this.row(gr, 'Player bar', 'A waveform of the track that is playing, or of the whole side of the record when the playlist holds it. Right-click the bar to change it there. In a narrow window it is always the plain line.',
			(x, y) => this.seg(gr, 'npbar', x, y, [['track', 'Waveform'], ['side', 'Whole side'], ['line', 'Plain line']], Settings.get('player.bar'), v => this.app.np.setBar(v)));
		const move = Settings.get('motion.reduce') ? 'still' : Settings.get('motion.level');
		this.row(gr, 'Movement', { fluid: 'In the player bar and the now playing view the line on the waveform glides, records turn smoothly and the meters follow at once.', balanced: 'Fewer steps a second for the line, the record and the meters: easier on an older computer.',
			light: 'The line moves once a second, records stay still and the meters take slower steps: the least work for the computer.', still: 'As Light without meters, and animated covers show their first frame and lyrics jump to the sung line instead of gliding.' }[move] || '',
			(x, y) => this.seg(gr, 'move', x, y, [['fluid', 'Fluid'], ['balanced', 'Balanced'], ['light', 'Light'], ['still', 'Still']], move, v => {
				this.app.np.setMove(v);
			}));
		if (!Settings.get('motion.reduce')) this.row(gr, 'Animated covers', 'When a release has a moving cover (an animated GIF, WebP or PNG named cover, folder or front next to the music), play it in the Playlist and Details. Off shows its first frame.',
			(x, y) => this.toggle(gr, 'animate', x, y, Settings.get('covers.animate') !== false, v => Settings.set('covers.animate', v)));
		this.row(gr, 'Text size', 'For the whole skin.',
			(x, y) => this.seg(gr, 'text', x, y, TEXT_SIZE_NAMES.map((n, i) => [i, n]), Settings.get('textSize'), v => { Settings.set('textSize', v); Theme.fonts(); this.app.layout(); }));
	}

	sec_playlist(gr) {
		this.heading(gr, 'Playlist', 'How tracks are grouped and what the group headers show.');
		const g = Grouping.get(Settings.get('grouping.default'));
		this.row(gr, 'Grouping', 'For playlists you have not chosen a grouping for. Change one playlist\'s grouping with Group by in the Playlist.',
			(x, y) => (this.button(gr, 'group', g.name + '  \u25BE', x, y, () => {
				const m = new SkinMenu();
				Grouping.choices(m, g.id);
				const b = this.hits.find(h => h.id === 'group').r;
				m.Track(b.x, b.y + b.h, id => { if (id > 0) { Settings.set('grouping.default', id === 9 ? 'custom' : GROUPINGS[id - 10].id); this.playlistChanged(); this.app.repaint(); } });
			}), gu(3.5)));
		this.row(gr, 'Remember grouping for each playlist', 'Each playlist keeps the grouping you last chose for it.',
			(x, y) => this.toggle(gr, 'perPl', x, y, Settings.get('grouping.perPlaylist'), v => { Settings.set('grouping.perPlaylist', v); this.playlistChanged(); }));
		this.row(gr, 'Groups start collapsed', 'Only the group headers show until you open one. Click the arrow on a header, or right-click it for Collapse all and Expand all.',
			(x, y) => this.toggle(gr, 'collapsed', x, y, Settings.get('grouping.collapsed'), v => { Settings.set('grouping.collapsed', v); this.playlistChanged(); }));
		this.row(gr, 'Covers in group headers', 'A small cover beside each group.',
			(x, y) => this.toggle(gr, 'covers', x, y, Settings.get('grouping.covers'), v => { Settings.set('grouping.covers', v); this.playlistChanged(); }));
		this.row(gr, 'Vinyl sides and discs', 'Side A, Side B, Disc 2… as small breaks inside an album.',
			(x, y) => this.toggle(gr, 'sections', x, y, Settings.get('grouping.sections'), v => { Settings.set('grouping.sections', v); this.playlistChanged(); }));
		this.row(gr, 'Sort by release date', 'When grouping by artist, label, year and the like, albums come in the order they were released (DISCOGS_RELEASED_RAW).',
			(x, y) => this.toggle(gr, 'autosort', x, y, Settings.get('grouping.autoSort'), v => { Settings.set('grouping.autoSort', v); this.playlistChanged(); }));
		const rows = (id, v) => { Settings.set(id, v); const p = this.app.screens.playlist; if (p) p.forgetFacts(); };
		this.row(gr, 'Plays beside each track', 'How many times you played it, and when you last did. This and the next two show when the window is wide enough.',
			(x, y) => this.toggle(gr, 'rowplays', x, y, Settings.get('rows.plays'), v => rows('rows.plays', v)));
		this.row(gr, 'Credits beside each track', 'Who remixed, produced, sang or wrote it, where Discogs lists that for the track.',
			(x, y) => this.toggle(gr, 'rowcredits', x, y, Settings.get('rows.credits'), v => rows('rows.credits', v)));
		this.row(gr, 'Also on other releases', 'Says when you have the same song on other releases too. Click it to see which.',
			(x, y) => this.toggle(gr, 'rowalso', x, y, Settings.get('rows.also'), v => rows('rows.also', v)));
		const flip = Settings.get('flip.mode');
		this.row(gr, 'At the end of a side', { off: 'The next side starts at once, as on a CD.', pause: 'The music pauses for ten seconds before the next side.', wait: 'The music stops until you press play, as on a turntable.' }[flip] + ' For records and tapes with sides in their tags, played in order.',
			(x, y) => this.seg(gr, 'flip', x, y, FLIP_MODES, flip, v => { Flip.set(v); this.app.repaint(); }));
		if (flip !== 'off') this.row(gr, 'Between records too', 'In a set of two or more, side B also stops before side C.',
			(x, y) => this.toggle(gr, 'flipdiscs', x, y, Settings.get('flip.discs'), v => { Settings.set('flip.discs', v); Flip.check(); }));
		this.row(gr, 'Custom grouping', 'Title formatting for the Custom choice in Group by.',
			(x, y) => this.field(gr, 'grouping.custom', x, y, 'Group tracks by this title formatting, for example %album artist%|%album% or %discogs_label%:'));
	}

	sec_library(gr) {
		this.heading(gr, 'Library', 'Also changed from the Library itself (Ctrl + wheel changes the cover size).');
		const lib = () => { const l = this.app.screens.library; if (l && l.changed) l.changed(false); };
		this.row(gr, 'View', 'Album covers in a grid, or a list with more detail.',
			(x, y) => this.seg(gr, 'libview', x, y, [['grid', 'Covers'], ['list', 'List']], Settings.get('library.view') === 'list' ? 'list' : 'grid', v => { Settings.set('library.view', v); lib(); }));
		this.row(gr, 'Cover size', 'In the cover grid.',
			(x, y) => this.seg(gr, 'libsize', x, y, [[0, 'Small'], [1, 'Medium'], [2, 'Large']], Settings.get('library.coverSize'), v => { Settings.set('library.coverSize', v); lib(); }));
		const last = this.moveLast || (this.moveLast = { h: LibraryMove.history()[0] || null });
		const e = last.h, done = e && e.result && e.result.ok;
		this.row(gr, 'Move library', this.moving ? 'Preparing the corrected copy…' : done
			? (e.job.kind === 'undo' ? `Last change: Undo, back at ${e.job.to} (${e.name}).` : `Last move: ${e.job.from} to ${e.job.to} (${e.name}).`)
			: 'Music moved to another drive or folder? Point the library at it without foobar2000 reading every file again. Play counts, ratings and playlists stay. foobar2000 restarts, and a backup is kept.',
			(x, y) => {
				let w = this.button(gr, 'mv:go', 'Move library…', x, y, () => this.moveLibrary(), { primary: !done });
				if (done && e.job.kind === 'move') w += gu(1) + this.button(gr, 'mv:undo', 'Undo…', x - w - gu(1), y, () => this.undoMove(e));
				return gu(3.5);
			});
	}

	// Move library: choose the old folder, give the new one, check, then go (core/move.js)
	moveLibrary() {
		if (this.moving) return;
		const folders = LibraryMove.folders();
		if (!folders.length) { fb.ShowPopupMessage('foobar2000 has no library folders yet (File, Preferences, Media Library).', MOR.name); return; }
		const pick = folder => {
			let to = '';
			try { to = utils.InputBox(window.ID, `Where is the music from ${folder.path} now?\n\nPaste the full folder path (in Explorer: hold Shift, right-click the folder, Copy as path).`, MOR.name, '', true); } catch (e) { return; }
			const plan = LibraryMove.check(folder, to);
			if (plan.error) { fb.ShowPopupMessage(plan.error, MOR.name); return; }
			const pct = Math.round(100 * plan.found / plan.checked);
			if (pct < plan.need * 100) {
				fb.ShowPopupMessage(`Only ${plan.found} of ${plan.checked} tracks checked are at the new place with the same size, so nothing was changed.\n\nFor example, not found:\n${plan.missing.join('\n')}`, MOR.name);
				return;
			}
			const m = window.CreatePopupMenu();
			m.AppendMenuItem(1, 99, `${plan.tracks.toLocaleString()} tracks: ${folder.path} to ${plan.newDir}`);
			m.AppendMenuItem(1, 99, `${plan.found} of ${plan.checked} checked are there, the same size` + (plan.fromDb ? ' (from the library database)' : ''));
			m.AppendMenuSeparator();
			m.AppendMenuItem(0, 1, 'Move now: foobar2000 stops, closes and starts again');
			m.AppendMenuItem(0, 2, 'Cancel');
			if (m.TrackPopupMenu(this.app.mouseX || 0, this.app.mouseY || 0) !== 1) return;
			this.moving = true; this.app.repaint();
			LibraryMove.move(plan).then(() => { this.moving = false; }, err => {
				this.moving = false; this.app.repaint();
				fb.ShowPopupMessage('Nothing was changed: ' + (err && err.message), MOR.name);
			});
		};
		if (folders.length === 1) { pick(folders[0]); return; }
		const m = window.CreatePopupMenu();
		m.AppendMenuItem(1, 99, 'Which library folder moved?');
		folders.forEach((f, i) => m.AppendMenuItem(0, i + 1, f.path));
		const id = m.TrackPopupMenu(this.app.mouseX || 0, this.app.mouseY || 0);
		if (id > 0) pick(folders[id - 1]);
	}

	undoMove(e) {
		const m = window.CreatePopupMenu();
		m.AppendMenuItem(1, 99, `Put the library back at ${e.job.from}, as it was before ${e.name}?`);
		m.AppendMenuItem(1, 99, 'Plays and playlist changes since then are lost.');
		m.AppendMenuItem(1, 99, `Only if the music is back at ${e.job.from}: otherwise the library looks empty.`);
		m.AppendMenuSeparator();
		m.AppendMenuItem(0, 1, 'Undo now: foobar2000 closes and starts again');
		m.AppendMenuItem(0, 2, 'Cancel');
		if (m.TrackPopupMenu(this.app.mouseX || 0, this.app.mouseY || 0) !== 1) return;
		try { LibraryMove.undo(e); } catch (err) { fb.ShowPopupMessage('Nothing was changed: ' + err.message, MOR.name); }
	}

	sec_labels(gr) {
		this.heading(gr, YOU_LOVE, 'Your favourite artists get a banner of their own in the Playlist. Releases on your favourite labels and series get the label\'s logo and a marked header in the Playlist.');
		const list = LovedLabels.list(), missing = list.filter(e => ['needs', 'choose'].includes(LovedLabels.status(e).kind)).length;
		const n = k => list.filter(e => (e.kind || 'label') === k).length, some = (k, one, many) => (n(k) ? [`${n(k)} ${n(k) === 1 ? one : many}`] : []);
		const parts = [...some('artist', 'artist', 'artists'), ...some('label', 'label', 'labels'), ...some('series', 'series', 'series')];
		this.row(gr, 'Your list', list.length
			? parts.join(', ').replace(/, ([^,]*)$/, ' and $1') + (missing ? `. ${missing} still ${missing === 1 ? 'needs a logo' : 'need logos'} from you.` : n('label') + n('series') ? '. Every logo is in place.' : '.')
			: 'None yet.',
		(x, y) => (this.button(gr, 'labels', 'Open your list…', x, y, () => this.app.labels(), { primary: true }), gu(3.5)));
		this.row(gr, 'Where logos come from', 'Your own logo first. Otherwise Wikipedia, but only logos free to use (CC0 or public domain) are downloaded by themselves; any other logo waits for you. When Wikipedia has several, you choose.', null);
		this.row(gr, 'Hi-res and lossless marks', 'The Hi-Res Audio logo marks lossless audio above CD quality (more than 16 bits or 48 kHz, or DSD); the FLAC meter with "lossless" marks other lossless audio. Shown in Playlist headers, the sidebar and the now-playing bar.', null);
	}

	// one line for each app: how things stand, and a click opens its settings. Opening one closes
	// the other, so the page stays short.
	sec_accounts(gr) {
		this.heading(gr, 'Discogs and scrobbling', 'Your accounts and the components that use them. The skin never asks for a password.');
		const C = DiscogsCollection, cd = C.data, paused = this.scrobblePaused();
		const has = n => { try { return utils.CheckComponent(n, true); } catch (e) { return false; } };
		this.group(gr, 'discogs', 'Discogs',
			C.syncing ? 'Reading from Discogs…' : cd ? `${cd.owned.size.toLocaleString()} owned, ${cd.wanted.size.toLocaleString()} wanted, saved ${C.ago(cd.updated)}` : Settings.get('account.discogs') ? 'Collection not saved yet' : 'Not set up yet',
			Settings.get('account.discogs') ? [C.syncing ? 'Updating…' : 'Update now', () => { if (!C.syncing) C.sync(false); this.app.repaint(); }] : null,
			() => this.discogsRows(gr));
		this.group(gr, 'scrobbling', 'Scrobbling',
			has('foo_scrobbler_win') ? (paused ? 'Paused: nothing you play is sent' : 'Foo Scrobbler, for Last.fm and ListenBrainz') : has('foo_scrobble') ? 'foo_scrobble, for Last.fm' : 'No scrobbler installed',
			has('foo_scrobbler_win') && paused !== null ? [paused ? 'Resume' : 'Pause', () => this.scrobbleToggle(paused)] : null,
			() => this.scrobblingRows(gr));
	}

	// a line that opens and closes; `act` ([label, run]) is its main button, shown while closed
	group(gr, id, name, state, act, rows) {
		const c = Theme.c, f = Theme.f, R = this.colR, open = Settings.get('settings.group') === id, hid = 'group:' + id;
		const h = gu(5.5), r = { x: R.x, y: this.y, w: R.w, h };
		roundRect(gr, r.x, r.y, r.w, r.h, px(9), this.hot === hid ? c.hover : c.raised);
		txt(gr, open ? '\uE70D' : '\uE76C', f.icon, c.dim, r.x + gu(1.5), r.y, gu(3), h, DT_LINE);
		const nx = r.x + gu(5), nw = textW(gr, name, f.bodyBold) + gu(2);
		txt(gr, name, f.bodyBold, c.text, nx, r.y, nw, h);
		this.hit(hid, r, { run: () => this.apply(() => { this.scroll = 0; Settings.set('settings.group', open ? '' : id); }), tip: open ? 'Click to close' : 'Click to open' });
		const bw = act && !open ? this.button(gr, hid + ':act', act[0], r.x + r.w - gu(1), r.y + gu(1), act[1], { on: true }) + gu(2) : gu(2);
		txt(gr, state, f.small, c.dim, nx + nw, r.y, r.w - (nx - r.x) - nw - bw, h);
		this.y += h + gu(1.5);
		if (!open) return;
		this.colR = { x: R.x + gu(2), w: R.w - gu(4) };
		this.y += gu(1);
		rows();
		this.colR = R;
		this.y += gu(1);
	}

	// a component's row: installed or not, and a way to its preferences
	comp(gr, file, name, what, missing) {
		let on = false;
		try { on = utils.CheckComponent(file, true); } catch (e) { /* older JSplitter */ }
		this.row(gr, name, on ? `Installed. ${what}` : missing,
			(x, y) => (on ? this.button(gr, 'prefs:' + file, 'Open preferences…', x, y, () => fb.ShowPreferences(), { tip: `${name} has its own page in foobar2000's preferences` }) : txt(gr, 'Not installed', Theme.f.small, Theme.c.faint, x - gu(20), y, gu(20), gu(3.5), DT.right | DT_LINE), gu(3.5)));
	}

	discogsRows(gr) {
		this.row(gr, 'Discogs username', Settings.get('account.discogs') ? `discogs.com/user/${Settings.get('account.discogs')}` : 'Not set.',
			(x, y) => this.account(gr, 'account.discogs', x, y, 'Discogs', u => `https://www.discogs.com/user/${encodeURIComponent(u)}/collection`, 'Your collection'));
		{
			const C = DiscogsCollection, has = !!C.token();
			this.row(gr, 'Access token', has
				? 'Saved on this computer. It is sent only to Discogs, and is never shown, logged or put in settings backups.'
				: 'Needed for a private Discogs collection, and for prices and pressing details in Details. On discogs.com open Settings, Developers, and choose Generate new token; then paste it here. It lets the skin read your collection and wantlist, so keep it to yourself.',
				(x, y) => {
					let w = this.button(gr, 'dg:token', has ? 'Replace…' : 'Paste token…', x, y, () => {
						let s;
						try { s = utils.InputBox(window.ID, 'Paste your Discogs personal access token (discogs.com, Settings, Developers):', MOR.name, '', true); } catch (e) { return; }
						if (!String(s || '').trim()) return;
						if (!C.setToken(s)) { fb.ShowPopupMessage('That does not look like a Discogs access token: it should be letters and numbers only, about 40 of them.', MOR.name); return; }
						this.app.repaint();
					}, { primary: !has });
					if (has) w += gu(1) + this.button(gr, 'dg:untoken', 'Remove', x - w - gu(1), y, () => { C.setToken(''); this.app.repaint(); });
					else w += gu(1) + this.button(gr, 'dg:gettoken', 'Make a token  \u2197', x - w - gu(1), y, () => utils.Run('https://www.discogs.com/settings/developers'), { tip: 'discogs.com/settings/developers' });
					return gu(3.5);
				});
		}
		// your collection and wantlist, read from Discogs with your username
		const C = DiscogsCollection, cd = C.data, cs = C.status;
		const fail = cs && !cs.ok ? ` The last update did not work: ${cs.error || 'no reason given'}` : '';
		const ctext = C.syncing ? `Reading from Discogs… ${C.progress || ''}`
			: cd ? `${cd.owned.size.toLocaleString()} releases in your collection and ${cd.wanted.size.toLocaleString()} on your wantlist (Discogs user ${cd.user}), saved ${C.ago(cd.updated)}.${fail}`
			: `Not saved yet.${fail} Update reads them from Discogs with your username above: enough when your collection is public; a private one also needs the access token.`;
		this.row(gr, 'Collection and wantlist', ctext, (x, y) => (this.button(gr, 'dg:sync', C.syncing ? 'Updating…' : 'Update now', x, y, () => { if (!C.syncing) C.sync(false); this.app.repaint(); }, { primary: !cd, tip: 'Reads your collection and wantlist from Discogs: about 25 seconds per thousand releases' }), gu(3.5)));
		this.row(gr, 'Update once a day', 'Quietly, about 20 seconds after foobar2000 starts, when the last update is older than a day.',
			(x, y) => this.toggle(gr, 'dg:daily', x, y, Settings.get('discogs.collectionDaily'), v => Settings.set('discogs.collectionDaily', v)));
		this.row(gr, 'Prices and covers in Details', 'Asks Discogs how many copies of the release in Details are for sale and the cheapest price (kept for a day), and fetches small covers for your other records by the artist.' + (C.token() ? '' : ' Prices need the access token above.'),
			(x, y) => this.toggle(gr, 'dg:prices', x, y, Settings.get('discogs.prices'), v => { Settings.set('discogs.prices', v); const d = this.app.screens.details; if (d) d.metadbChanged(); }));
		this.row(gr, 'Pressing details', 'Runouts, the barcode, and who cut and pressed the record, on the Release card in Details. Asked once per release and kept for a month. Needs the access token.',
			(x, y) => this.toggle(gr, 'dg:pressing', x, y, Settings.get('discogs.pressing'), v => { Settings.set('discogs.pressing', v); const d = this.app.screens.details; if (d) d.metadbChanged(); }));
		this.row(gr, 'Find videos ahead', 'Looks up on Discogs which video goes with the song that plays, and asks YouTube whether it can be shown here, so the Video screen has it ready. Off: only when you open that screen. Needs the access token.',
			(x, y) => this.toggle(gr, 'dg:video', x, y, Settings.get('video.ahead'), v => Settings.set('video.ahead', v)));
		this.row(gr, 'Keep videos in time with the song', 'When the video is of the same song and just as long, it starts where the song is, and pauses and jumps along with it. Off: every video plays from its beginning.',
			(x, y) => this.toggle(gr, 'dg:intime', x, y, Settings.get('video.sync'), v => Settings.set('video.sync', v)));
		if (cd && cd.folders.size > 1) {
			const names = [...cd.skip].map(id => cd.folders.get(id)).filter(Boolean);
			const auto = !Array.isArray(Settings.get('discogs.notOwnedFolders'));
			this.row(gr, 'Folders that don\'t count as owned', (names.length ? `Not counted as yours: ${names.join(', ')}.` : 'Every folder counts as yours.')
				+ (auto ? ' Until you choose, folders named like Sold or For sale are left out.' : '') + ' Records in these folders get no "In your collection" mark.',
				(x, y) => (this.button(gr, 'dg:folders', 'Choose…', x, y, () => this.chooseFolders()), gu(3.5)));
		}
		this.comp(gr, 'foo_discogger', 'foo_discogger', 'It writes the Discogs tags this skin reads: label, catalogue number, credits, notes, release dates. Right-click any album in the skin and choose Tag with Discogs.',
			'The skin reads the Discogs tags it writes; without it, releases show only their ordinary tags.');
		if (Discogger.installed()) {
			this.row(gr, 'Tag setup', 'Switches on every field the skin shows. Open Tag mappings, click Load/Save…, choose Import…, pick "Master of Record tags.tm" (Show the file finds it) and press OK. It replaces your tag list: to keep yours, choose Export… first.',
				(x, y) => { const w = this.button(gr, 'dg:file', 'Show the file', x, y, () => Discogger.showSetupFile(), { tip: Discogger.SETUP_FILE });
					this.button(gr, 'dg:map', 'Open Tag mappings…', x - w - gu(1), y, () => Discogger.openTagSetup(), { primary: true, tip: 'foo_discogger\'s own Tag mappings window' }); return gu(3.5); });
			const ck = Discogger.fieldCheck(() => this.app.repaint());
			const n = (v, one, many) => `${v.toLocaleString()} ${v === 1 ? one : many}`;
			const text = !ck ? 'Checking your library…' : ck.error ? 'The check did not work this time; see the log.' : !ck.albums ? 'No albums in the Media Library yet.'
				: `${n(ck.albums, 'album', 'albums')} in your library: ${ck.full.toLocaleString()} with every field the skin reads` + (ck.thin.length ? `, ${ck.thin.length.toLocaleString()} tagged with fewer fields (before the skin's setup)` : '') + (ck.off.length ? `, ${ck.off.length.toLocaleString()} not on Discogs yet` : '') + '.'
				+ (ck.thin.length || ck.off.length ? ' Each button makes a playlist of those albums: select them there, right-click and choose Tag with Discogs.' : '');
			this.row(gr, 'Discogs fields in your files', text, ck && !ck.error && (ck.thin.length || ck.off.length) ? (x, y) => {
				let w = 0;
				if (ck.off.length) w = this.button(gr, 'dg:off', 'Not on Discogs', x, y, () => Discogger.checkPlaylist('off'), { tip: 'A playlist of the albums with no Discogs release id' }) + gu(1);
				if (ck.thin.length) this.button(gr, 'dg:thin', 'Fewer fields', x - w, y, () => Discogger.checkPlaylist('thin'), { tip: 'A playlist of the albums tagged before the skin\'s setup' });
				return gu(3.5);
			} : null);
		}
	}

	scrobblingRows(gr) {
		this.scrobbler(gr);
		this.row(gr, 'Last.fm username', Settings.get('account.lastfm') ? `last.fm/user/${Settings.get('account.lastfm')}` : 'Not set.',
			(x, y) => this.account(gr, 'account.lastfm', x, y, 'Last.fm', u => `https://www.last.fm/user/${encodeURIComponent(u)}`, 'Your profile'));
		{
			const li = LastfmCounts.has() ? LastfmCounts.info : null;
			this.row(gr, 'Last.fm play counts', li
				? `${li.tracks.toLocaleString()} tracks${li.scrobbles ? ` (${li.scrobbles.toLocaleString()} plays)` : ''}, imported ${DiscogsCollection.ago(li.made)} from ${li.source}. Import a newer export now and then to bring them up to date.`
				: 'Last.fm now gives play counts only to paid API keys, so they come from a file instead: an export of your scrobbles (CSV or JSON), or lastfm-import.json from Georgia-ReBORN. They show beside your own plays in Details, the Playlist and Home.',
				(x, y) => {
					let w = this.button(gr, 'lfm:import', li ? 'Import again…' : 'Import…', x, y, () => this.importLastfm(), { primary: !li });
					if (li) this.button(gr, 'lfm:remove', 'Remove', x - w - gu(1), y, () => { LastfmCounts.remove(); this.lastfmChanged(); });
					return gu(3.5);
				});
		}
		this.comp(gr, 'foo_playcount', 'Playback Statistics', 'Play counts, first and last played, date added and your rating. Its Library menu exports and imports the statistics.',
			'Without it there are no ratings or date added, and counts come only from Enhanced Playback Statistics.');
		this.comp(gr, 'foo_enhanced_playcount', 'Enhanced Playback Statistics', 'It keeps the date of every play, for Plays by year, On this day and Recently played on Home and the by-year lines in Details. Its Last.fm history needs a Last.fm Pro API key since December 2026: without one it stays empty (shown as none, never as 0), so import an export above for Last.fm counts.',
			'Without it, the skin has play counts but no listening history.');
	}

	// the scrobbler: Foo Scrobbler (Last.fm and ListenBrainz), or the older foo_scrobble (Last.fm only)
	scrobbler(gr) {
		const has = n => { try { return utils.CheckComponent(n, true); } catch (e) { return false; } };
		const old = has('foo_scrobble');
		if (!has('foo_scrobbler_win')) {
			if (old) this.comp(gr, 'foo_scrobble', 'foo_scrobble', 'It sends what you play to Last.fm. The skin now comes with Foo Scrobbler, which also sends to ListenBrainz: run the installer again to swap.', '');
			else this.comp(gr, 'foo_scrobbler_win', 'Foo Scrobbler', '', 'Without it, nothing you play here reaches Last.fm or ListenBrainz. The installer can add it.');
			return;
		}
		const paused = this.scrobblePaused();
		this.row(gr, 'Foo Scrobbler', (paused ? 'Paused: nothing you play is sent. ' : 'Installed. It sends what you play to Last.fm, ListenBrainz or both. ') +
			'Sign in on its preferences page: Tools, Foo Scrobbler, Services.' + (old ? ' foo_scrobble is installed as well, so plays may be sent twice: remove one of them in Preferences, Components.' : ''),
			(x, y) => {
				const w = this.button(gr, 'prefs:foo_scrobbler_win', 'Open preferences…', x, y, () => fb.ShowPreferences(), { tip: 'Foo Scrobbler is under Tools' });
				if (paused !== null) this.button(gr, 'scrobble:pause', paused ? 'Resume' : 'Pause', x - w - gu(1), y, () => this.scrobbleToggle(paused), { primary: paused, tip: paused ? 'Send what you play again' : 'Stop sending what you play until you resume' });
				return gu(3.5);
			});
	}

	scrobbleToggle(paused) {
		fb.RunMainMenuCommand('Playback/Scrobbling/' + (paused ? 'Resume' : 'Pause') + ' scrobbling');
		this.scrobbleAt = 0; this.app.repaint();
	}

	// true, false, or null when Foo Scrobbler's menu is hidden (its own setting). The menu has
	// "Resume scrobbling" only while it is paused, and asking for a missing command throws.
	scrobblePaused() {
		if (Date.now() - (this.scrobbleAt || 0) < 1000) return this.scrobbleWas;
		const there = s => { try { fb.IsMainMenuCommandChecked('Playback/Scrobbling/' + s + ' scrobbling'); return true; } catch (e) { return false; } };
		this.scrobbleAt = Date.now();
		return (this.scrobbleWas = there('Pause') ? false : there('Resume') ? true : null);
	}

	// a username: Change… (or Set…), and a link to the page it names
	account(gr, key, x, y, site, url, linkName) {
		const v = Settings.get(key);
		let w = this.button(gr, 'set:' + key, v ? 'Change…' : 'Set…', x, y, () => {
			let s;
			try { s = utils.InputBox(window.ID, `Your ${site} username (or paste the link to your ${site} profile):`, MOR.name, Settings.get(key), true); } catch (e) { return; }
			s = String(s || '').trim();
			const m = /\/user\/([^/?#\s]+)/i.exec(s);
			if (m) s = decodeURIComponent(m[1]);
			if (s && !/^[\w.\-]{1,40}$/.test(s)) { fb.ShowPopupMessage(`That does not look like a ${site} username: use letters, numbers, dots, dashes or underscores.`, MOR.name); return; }
			Settings.set(key, s); this.app.repaint();
		}, { primary: !v });
		if (v) w += gu(1) + this.button(gr, 'open:' + key, linkName + '  \u2197', x - w - gu(1), y, () => utils.Run(url(v)), { tip: url(v) });
		return gu(3.5);
	}

	sec_lyrics(gr) {
		this.heading(gr, 'Lyrics', 'Read from the track\'s tags or an .lrc / .txt file next to it, then looked up online if there are none.');
		const again = () => { const l = this.app.screens.lyrics; if (l) l.key = ''; };
		this.row(gr, 'Find lyrics online', 'Looks on LRCLIB, a free lyrics database, when a track has none of its own and the Lyrics screen is open. It is sent the title, artist, album and length.',
			(x, y) => this.toggle(gr, 'lyronline', x, y, Settings.get('lyrics.online'), v => { Settings.set('lyrics.online', v); again(); }));
		const n = OnlineLyrics.count();
		this.row(gr, 'Lyrics found online', n ? `Kept for ${n.toLocaleString()} ${n === 1 ? 'track' : 'tracks'}, so they show at once and without internet.` : 'None yet. What is found is kept, so it shows at once the next time.',
			(x, y) => (n ? this.button(gr, 'lyrforget', 'Forget them', x, y, () => { OnlineLyrics.forget(); again(); this.app.repaint(); }) : 0, gu(3.5)));
		this.row(gr, 'Lyrics text size', 'Also on the Lyrics screen, top right.',
			(x, y) => this.seg(gr, 'lyr', x, y, ['Small', 'Medium', 'Large'].map((n, i) => [i, n]), Settings.get('lyrics.size'), v => {
				Settings.set('lyrics.size', v); const l = this.app.screens.lyrics; if (l) l.geo = null;
			}));
	}

	sec_window(gr) {
		this.heading(gr, 'Window and start-up');
		this.row(gr, 'Windowless', 'Hide foobar2000\'s title bar, menu bar and toolbars. The menu stays under \u2630 at the top left.',
			(x, y) => this.toggle(gr, 'frameless', x, y, Settings.get('window.frameless'), v => { Settings.set('window.frameless', v); Frame.apply(); this.app.layout(); }));
		this.row(gr, 'Open on', 'The screen shown when foobar2000 starts.',
			(x, y) => this.seg(gr, 'start', x, y, [['home', 'Home'], ['playlist', 'Playlist'], ['library', 'Library']], Settings.get('startScreen'), v => Settings.set('startScreen', v)));
		this.row(gr, 'On this day', 'Home shows albums of yours that came out on today\'s date. For the few on screen, the title and artist are looked up on Wikipedia for a short write-up. Off: the lines come from your tags.',
			(x, y) => this.toggle(gr, 'writeups', x, y, Settings.get('home.writeups') !== false, v => { Settings.set('home.writeups', v); this.app.repaint(); }));
		this.row(gr, 'Mini player', 'Shrinks the window to a small player. Also the button beside minimise, or Ctrl+M. Esc brings the full window back.',
			(x, y) => (this.button(gr, 'mini', 'Open it', x, y, () => this.app.toggleMini()), gu(3.5)));
		this.row(gr, 'Mini player shape', 'You can also click its cover to change it.',
			(x, y) => this.seg(gr, 'minishape', x, y, [['bar', 'Bar'], ['card', 'Record card'], ['sleeve', 'Sleeve']], Settings.get('mini.shape'), v => Settings.set('mini.shape', v)));
		this.row(gr, 'Mini player size', null,
			(x, y) => this.seg(gr, 'minisize', x, y, ['Small', 'Medium', 'Large'].map((n, i) => [i, n]), Settings.get('mini.size'), v => Settings.set('mini.size', v)));
		this.row(gr, 'Keep the mini player on top', 'It stays above your other windows.',
			(x, y) => this.toggle(gr, 'minipin', x, y, Settings.get('mini.pin'), v => Settings.set('mini.pin', v)));
		this.row(gr, 'foobar2000 preferences', 'Output, playback, library folders and components.',
			(x, y) => (this.button(gr, 'prefs', 'Open preferences…', x, y, () => fb.ShowPreferences()), gu(3.5)));
	}

	sec_counts(gr) {
		this.heading(gr, 'Play counts', 'Where the skin reads play counts and dates. The defaults read Playback Statistics, then Enhanced Playback Statistics, then a Last.fm count tag; the skin also counts Enhanced\'s list of plays and shows the larger number. Change them only if yours are in other fields.');
		this.row(gr, 'Play count', null, (x, y) => this.field(gr, 'stats.playCount', x, y, 'Title formatting for the play count:'));
		this.row(gr, 'Last played', null, (x, y) => this.field(gr, 'stats.lastPlayed', x, y, 'Title formatting for the last played date:'));
		this.row(gr, 'Last.fm play count', null, (x, y) => this.field(gr, 'stats.lastfmCount', x, y, 'Title formatting for the Last.fm play count:'));
	}

	sec_about(gr) {
		this.heading(gr, MOR.name, 'A Discogs-first skin for foobar2000.');
		this.row(gr, 'Version', `${MOR.name} ${MOR.version}  ·  foobar2000 ${fb.Version}  ·  JSplitter ${utils.Version || ''}`, null);
		this.row(gr, 'Skin data', MOR.dataDir, (x, y) => (this.button(gr, 'data', 'Open folder', x, y, () => utils.Run(MOR.dataDir)), gu(3.5)));
		const nb = Backup.list().length;
		this.row(gr, 'Back up your settings', 'One file with all the skin\'s settings (themes, your own themes, Home, loved labels and their logos, grouping, accounts), for a new PC or after a reinstall. Kept in the backups folder; on another PC, put the file in its backups folder and choose Restore.'
			+ (nb ? ` ${nb} backup${nb === 1 ? '' : 's'} there now.` : ''),
			(x, y) => {
				let w = this.button(gr, 'bk:make', 'Back up now', x, y, () => this.backupNow(), { primary: true });
				if (nb) w += gu(1) + this.button(gr, 'bk:restore', 'Restore…', x - w - gu(1), y, () => this.restoreMenu());
				w += gu(1) + this.button(gr, 'bk:folder', 'Open folder', x - w - gu(1), y, () => { if (!utils.IsDirectory(BACKUP_DIR)) utils.CreateFolder(BACKUP_DIR); utils.Run(BACKUP_DIR); });
				return gu(3.5);
			});
		this.row(gr, 'Cover pictures', 'The skin keeps small copies of your covers so screens fill in at once. If you changed artwork and an old cover still shows, throw the copies away: they are made again from your files.',
			(x, y) => (this.button(gr, 'covers:clear', 'Clear and remake', x, y, () => {
				const n = clearCoverCache();
				fb.ShowPopupMessage(`${n.toLocaleString()} saved cover pictures were thrown away. They are made again from your files as you browse.`, MOR.name);
			}), gu(3.5)));
		this.row(gr, 'Log', 'What the skin did and how long it took; useful when something looks wrong.', (x, y) => (this.button(gr, 'log', 'Open log', x, y, () => utils.Run(MOR.dataDir + 'log.txt')), gu(3.5)));
		// for whoever works on the skin: shown only when the hidden setting dev.speedCheck is on
		const sc = this.speedOut;
		if (Settings.get('dev.speedCheck')) this.row(gr, 'Speed check', sc ? `Last check: ${sc.results.filter(r => r.ok).length} of ${sc.results.length} within their targets (${new Date(sc.at).toLocaleString()}). The results are in the log and in speed-results.json.`
			: 'Times what the skin does (reading, grouping, drawing, your Discogs collection) and compares each with a target. Takes a few seconds; only made-up data is added, and removed again.',
			(x, y) => (this.button(gr, 'speed', this.speedBusy ? 'Checking…' : 'Run speed check', x, y, () => this.runSpeed()), gu(3.5)));
		this.row(gr, 'Refresh Home', 'Read the library again for Home (it also refreshes by itself when the library changes).', (x, y) => (this.button(gr, 'home', 'Refresh', x, y, () => { const h = this.app.screens.home; if (h && h.refresh) h.refresh(); }), gu(3.5)));
	}

	importLastfm() {
		let p;
		try { p = utils.InputBox(window.ID, 'Paste the full path of your Last.fm export (in Explorer: hold Shift, right-click the file, Copy as path):', MOR.name, '', true); } catch (e) { return; }
		if (!String(p || '').trim()) return;
		try {
			const r = LastfmCounts.importFrom(p);
			fb.ShowPopupMessage(`Imported Last.fm play counts for ${r.tracks.toLocaleString()} tracks (${r.scrobbles.toLocaleString()} plays) from a ${r.kind} file.\n\nThe file you picked was only read; the skin keeps its own copy of the counts.`, MOR.name);
		} catch (e) { fb.ShowPopupMessage(`The Last.fm counts could not be imported: ${e.message}.`, MOR.name); return; }
		this.lastfmChanged();
	}
	lastfmChanged() {
		this.dataChanged();
		const d = this.app.screens.details; if (d && d.load && d.h) { try { d.load(); } catch (e) { /* shown next time */ } }
		this.app.repaint();
	}

	backupNow() {
		try {
			const r = Backup.make();
			fb.ShowPopupMessage(`Saved ${r.settings} settings and ${r.logos} logos in\n${BACKUP_DIR}${r.name}`, MOR.name);
		} catch (e) { fb.ShowPopupMessage('The backup could not be saved: ' + e.message, MOR.name); }
		this.app.repaint();
	}

	// pick a backup, see what is in it, then restore it (your current settings are backed up first)
	restoreMenu() {
		const names = Backup.list().slice(0, 30);
		if (!names.length) return;
		const m = window.CreatePopupMenu();
		names.forEach((n, i) => m.AppendMenuItem(0, i + 1, n.replace(/\.json$/i, '')));
		const pick = m.TrackPopupMenu(this.app.mouseX || 0, this.app.mouseY || 0);
		if (pick < 1) return;
		let b;
		try { b = Backup.read(names[pick - 1]); } catch (e) { fb.ShowPopupMessage(`That backup cannot be used: ${e.message}.`, MOR.name); return; }
		const sure = window.CreatePopupMenu();
		sure.AppendMenuItem(1, 99, `${Object.keys(b.settings).length} settings and ${b.files.length} logos${b.skin ? ', from version ' + b.skin : ''}`);
		sure.AppendMenuSeparator();
		sure.AppendMenuItem(0, 1, 'Restore (your settings now are backed up first)');
		sure.AppendMenuItem(0, 2, 'Cancel');
		if (sure.TrackPopupMenu(this.app.mouseX || 0, this.app.mouseY || 0) !== 1) return;
		try { Backup.make(); } catch (e) { fb.ShowPopupMessage('Your current settings could not be backed up first, so nothing was restored: ' + e.message, MOR.name); return; }
		Backup.apply(b);
		try { window.Reload(); } catch (e) { fb.ShowPopupMessage('Restored. Restart foobar2000 to see everything as it was.', MOR.name); }
	}

	// a menu of your Discogs folders: ticked ones do not count as owned
	chooseFolders() {
		const C = DiscogsCollection, cd = C.data;
		if (!cd) return;
		const m = window.CreatePopupMenu(), list = [...cd.folders].filter(([id]) => Number(id) > 0);
		list.forEach(([id, name], i) => {
			m.AppendMenuItem(0, i + 1, `${name}  (${(cd.counts.get(id) || 0).toLocaleString()})`);
			m.CheckMenuItem(i + 1, cd.skip.has(Number(id)));
		});
		m.AppendMenuSeparator();
		m.AppendMenuItem(0, 1000, 'Find them by name again (Sold, For sale…)');
		const pick = m.TrackPopupMenu(this.app.mouseX || 0, this.app.mouseY || 0);
		if (pick === 1000) C.setNotOwned(null);
		else if (pick > 0 && pick <= list.length) {
			const id = Number(list[pick - 1][0]), now = new Set(cd.skip);
			if (now.has(id)) now.delete(id); else now.add(id);
			C.setNotOwned(now);
		}
		this.app.repaint();
	}

	runSpeed() {
		if (this.speedBusy) return;
		if (typeof SpeedCheck === 'undefined') include(ROOT + 'tools\\speed.js');
		this.speedBusy = true; this.app.repaint();
		window.SetTimeout(() => {
			SpeedCheck.run().then(out => {
				this.speedBusy = false; this.speedOut = out;
				this.app.show('settings'); this.sec = 'about'; this.app.repaint();
				fb.ShowPopupMessage(SpeedCheck.report(out), MOR.name + ': speed check');
			}).catch(e => { this.speedBusy = false; log('speed check failed:', e.message); fb.ShowPopupMessage('The speed check stopped: ' + e.message, MOR.name); this.app.repaint(); });
		}, 50);
	}

	askTime(key, prompt) {
		let v = '';
		try { v = utils.InputBox(window.ID, prompt, MOR.name, Settings.get(key), true); } catch (e) { return; }
		const m = hhmm(v);
		if (m < 0) { fb.ShowPopupMessage('Please give the time as hours and minutes, for example 07:30.', MOR.name); return; }
		Settings.set(key, String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'));
		Theme.checkAuto(); Theme.build(); this.app.repaint();
	}

	// ---------------------------------------------------------- input
	hitAt(x, y) {
		for (let i = this.hits.length - 1; i >= 0; i--) {
			const h = this.hits[i];
			if (!inRect(x, y, h.r)) continue;
			if (!h.id.startsWith('sec:') && !inRect(x, y, this.bodyR)) continue;
			return h;
		}
		return null;
	}
	down(x, y) {
		if (!this.sb.down(x, y, this.scroll)) return false;
		if (this.sb.dragging.page) { this.scroll = this.sb.pageValue(this.scroll); this.clamp(); }
		this.app.repaintRect(this.rect);
		return true;
	}
	move(x, y) {
		if (this.sb.dragging) { const v = this.sb.drag(y); if (v !== null) { this.scroll = v; this.app.repaintRect(this.rect); } return; }
		if (this.sb.hover(x, y)) this.app.repaintRect(this.rect);
		const k = this.hitAt(x, y), id = k ? k.id : '';
		if (id !== this.hot) { this.hot = id; this.app.repaintRect(this.rect); }
		this.app.tooltip(k && k.tip ? k.tip : '');
	}
	leave() { if (this.hot) { this.hot = ''; this.app.repaintRect(this.rect); } }
	up(x, y) {
		if (this.sb.up()) { this.app.repaintRect(this.rect); return; }
		const k = this.hitAt(x, y);
		if (k && k.run) k.run();
	}
	// one page (less a little, to keep your place) in turns of the wheel
	pageSteps() { return this.bodyR ? Math.max(1, (this.bodyR.h - gu(5)) / gu(8)) : 1; }
	wheel(step) {
		Glide.by(this, 'scroll', -step * gu(8), v => Math.max(0, Math.min(Math.max(0, this.contentH - this.bodyR.h), v)), () => this.app.repaintRect(this.rect));
	}
}

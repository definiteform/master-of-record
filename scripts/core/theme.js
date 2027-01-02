'use strict';
// Themes, type sizes and the accent colour.
//
// Each theme is calm, even surfaces plus one accent colour. The accent is the
// only strong colour on screen (progress bar, playing row, active screen,
// highlights). With "accent from cover" on, the accent is taken from the album
// art. Three themes take more from the cover:
//   Cover    - the surfaces are tinted slightly by the art
//   Album    - the surfaces take the cover's own colour, darkened
//   Shuffle  - every album gets its own colour (the same one each time)
// Dark and Light are plain surfaces with an accent you pick yourself (own); each
// remembers its own. You can also make your own themes (background + accent), and
// switch between a day and a night theme automatically.

const THEMES = [
	// id,        name,        group,         dark,  bg,              side,            accent
	{ id: 'dark',     name: 'Dark',       group: 'Your colour', dark: true, own: true, bg: [24, 25, 27],   side: [17, 18, 20],    accent: [64, 150, 255] },
	{ id: 'light',    name: 'Light',      group: 'Your colour', dark: false, own: true, bg: [248, 248, 249], side: [238, 239, 241], accent: [235, 70, 70] },
	{ id: 'paper',    name: 'Paper',      group: 'Light',  dark: false, bg: [250, 250, 248], side: [240, 240, 237], accent: [90, 90, 90] },
	{ id: 'white',    name: 'White',      group: 'Light',  dark: false, bg: [255, 255, 255], side: [244, 246, 248], accent: [25, 140, 220] },
	{ id: 'cream',    name: 'Cream',      group: 'Light',  dark: false, bg: [255, 249, 242], side: [246, 238, 228], accent: [96, 150, 108] },
	{ id: 'sky',      name: 'Sky',        group: 'Light',  dark: false, bg: [236, 243, 250], side: [222, 233, 244], accent: [30, 100, 180] },
	{ id: 'black',    name: 'Black',      group: 'Dark',   dark: true,  bg: [20, 20, 20],    side: [12, 12, 12],    accent: [175, 205, 225] },
	{ id: 'midnight', name: 'Midnight',   group: 'Dark',   dark: true,  bg: [21, 37, 56],    side: [15, 28, 43],    accent: [255, 202, 128] },
	{ id: 'blue',     name: 'Blue',       group: 'Dark',   dark: true,  bg: [14, 72, 128],   side: [10, 58, 106],   accent: [242, 230, 170] },
	{ id: 'oxblood',  name: 'Oxblood',    group: 'Dark',   dark: true,  bg: [74, 18, 20],    side: [56, 12, 14],    accent: [245, 212, 165] },
	{ id: 'forest',   name: 'Forest',     group: 'Dark',   dark: true,  bg: [18, 34, 28],    side: [12, 25, 20],    accent: [214, 190, 120] },
	{ id: 'graphite', name: 'Graphite',   group: 'Dark',   dark: true,  bg: [44, 47, 52],    side: [35, 38, 42],    accent: [240, 150, 90] },
	{ id: 'walnut',   name: 'Walnut',     group: 'Dark',   dark: true,  bg: [44, 31, 23],    side: [33, 23, 17],    accent: [230, 170, 90] },
	{ id: 'nblue',    name: 'Neon blue',  group: 'Neon',   dark: true,  bg: [12, 12, 14],    side: [6, 6, 8],       accent: [0, 200, 255] },
	{ id: 'ngreen',   name: 'Neon green', group: 'Neon',   dark: true,  bg: [12, 12, 14],    side: [6, 6, 8],       accent: [0, 210, 90] },
	{ id: 'nred',     name: 'Neon red',   group: 'Neon',   dark: true,  bg: [12, 12, 14],    side: [6, 6, 8],       accent: [240, 30, 70] },
	{ id: 'ngold',    name: 'Neon gold',  group: 'Neon',   dark: true,  bg: [12, 12, 14],    side: [6, 6, 8],       accent: [255, 205, 5] },
	{ id: 'cover',    name: 'Cover',      group: 'From the cover', dark: true, bg: [24, 24, 26], side: [17, 17, 19], accent: [200, 200, 200], tint: true },
	{ id: 'album',    name: 'Album',      group: 'From the cover', dark: true, bg: [30, 30, 34], side: [22, 22, 26], accent: [220, 220, 220], album: true },
	{ id: 'shuffle',  name: 'Shuffle',    group: 'From the cover', dark: true, bg: [26, 30, 40], side: [19, 22, 30], accent: [240, 200, 120], shuffle: true },
	// Themes with their own shapes as well as colours (style), inspired by
	// television: colours and forms only, no pictures, symbols or names from the shows.
	//   gate     - deep event-horizon blue, stone-grey ring, amber chevrons: the
	//              active screen is marked with a chevron and the progress bar is
	//              nine chevrons that light up as the song plays
	//   console  - black panels framed by rounded coloured blocks and elbows,
	//              tall narrow capitals, pill-shaped bars
	// Themes after record labels you love: their colours and type, credited by name
	// to the label. Not made or endorsed by the label.
	//   signal   - a tribute to Warp Records: electric violet, pale lilac and
	//              near-black, a solid violet rail with white capitals, heavy black
	//              capitals for titles, square corners, and a progress bar of dots
	//              that nods to the site's dot-matrix type. Put the label's logo in
	//              master-of-record\marks\sheffield.png and it shows at the top of the rail.
	{ id: 'sheffield-night', name: 'Sheffield Night', group: 'Labels', dark: true, style: 'signal', fixed: true, credit: 'A tribute to Warp Records',
		bg: [10, 10, 12], side: [20, 18, 26], accent: [140, 90, 245], accent2: [110, 50, 225], text: [244, 240, 255], band: [110, 50, 225], mark: 'sheffield', markLabel: 'Warp', callout: { label: '^warp(\\s+(records|films))?$', tag: 'WARP' } },
	{ id: 'sheffield-day', name: 'Sheffield Day', group: 'Labels', dark: false, style: 'signal', fixed: true, credit: 'A tribute to Warp Records',
		bg: [244, 240, 255], side: [255, 255, 255], accent: [110, 50, 225], accent2: [110, 50, 225], text: [10, 10, 12], band: [110, 50, 225], mark: 'sheffield', markLabel: 'Warp', callout: { label: '^warp(\\s+(records|films))?$', tag: 'WARP' } },
	{ id: 'horizon', name: 'Event Horizon', group: 'Sci-fi', dark: true, style: 'gate', fixed: true,
		bg: [10, 14, 26], side: [28, 31, 37], accent: [255, 150, 40], accent2: [62, 118, 235], text: [226, 232, 242] },
	{ id: 'ops',     name: 'Ops Console',   group: 'Sci-fi', dark: true, style: 'console', fixed: true,
		bg: [0, 0, 0], side: [0, 0, 0], accent: [255, 153, 102], accent2: [153, 153, 255], text: [255, 204, 153],
		blocks: [[204, 153, 204], [255, 204, 153], [153, 153, 255], [204, 102, 102], [255, 170, 80], [204, 153, 204], [153, 153, 255], [255, 204, 153]] },
];
// the accents offered for Dark and Light; any other colour can be picked too
const ACCENTS = [['Ice', [175, 205, 225]], ['Blue', [64, 150, 255]], ['Teal', [40, 190, 180]], ['Green', [70, 190, 100]], ['Lime', [170, 210, 60]], ['Gold', [240, 190, 60]],
	['Orange', [255, 140, 50]], ['Red', [235, 70, 70]], ['Pink', [240, 110, 170]], ['Violet', [155, 110, 245]], ['Grey', [150, 150, 150]]];
const THEME_GROUPS = ['Your colour', 'Light', 'Dark', 'Neon', 'From the cover', 'Labels', 'Sci-fi', 'Your themes'];

// Three type sizes, scaled by the text size setting.
const TYPE = { small: 12, body: 14, title: 20 };
const TEXT_SCALE = [0.9, 1, 1.15];
const TEXT_SIZE_NAMES = ['Small', 'Normal', 'Large'];

// "07:30" -> minutes after midnight
const hhmm = s => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s).trim()); return m ? Math.min(23, +m[1]) * 60 + Math.min(59, +m[2]) : -1; };

const Theme = {
	c: {},        // current colours
	f: {},        // current fonts
	coverAccent: 0,
	coverTint: 0,
	previewId: '', // a theme shown while hovering it in the gallery
	previewAccent: null, // and the accent being tried on it (Dark and Light)
	activeId: '',  // the theme the colours were last built from

	// Fonts shipped with the skin (the fonts folder next to scripts) are loaded
	// for foobar2000 only; nothing is installed in Windows.
	loadSkinFonts() {
		if (this.skinFonts) return this.skinFonts;
		this.skinFonts = [];
		try {
			const dir = ROOT + '..\\fonts\\';
			if (utils.IsDirectory(dir)) for (const p of utils.Glob(dir + '*.*')) if (/\.(ttf|otf)$/i.test(p)) this.skinFonts.push(...utils.LoadFont(p));
		} catch (e) { log('font load failed:', e.message); }
		if (this.skinFonts.length) log('skin fonts:', [...new Set(this.skinFonts)].join(', '), '| SemiBold', utils.CheckFont('Inter SemiBold'));
		return this.skinFonts;
	},
	hasInter() { this.loadSkinFonts(); return utils.CheckFont('Inter'); },

	// the narrow capitals of the console style: Bahnschrift comes with Windows 10 and 11
	condensedFont() {
		for (const n of ['Bahnschrift SemiCondensed', 'Bahnschrift Condensed', 'Bahnschrift']) if (utils.CheckFont(n)) return n;
		return '';
	},

	fonts() {
		this.fontStyle = this.def().style || '';
		this.sizes = new Map();
		const narrow = this.fontStyle === 'console' ? this.condensedFont() : '';
		const inter = !narrow && Settings.get('font') === 'inter' && this.hasInter();
		const ui = narrow || (inter ? 'Inter' : utils.CheckFont('Segoe UI Variable Text') ? 'Segoe UI Variable Text' : 'Segoe UI');
		const semi = inter && utils.CheckFont('Inter SemiBold') ? 'Inter SemiBold' : ''; // titles in semibold, not heavy bold
		const icons = utils.CheckFont('Segoe Fluent Icons') ? 'Segoe Fluent Icons' : 'Segoe MDL2 Assets';
		const k = TEXT_SCALE[Settings.get('textSize')] || 1, t = v => px(Math.round(v * k));
		this.f = {
			small: gdi.Font(ui, t(TYPE.small), 0),
			body: gdi.Font(ui, t(TYPE.body), 0),
			bodyBold: semi ? gdi.Font(semi, t(TYPE.body), 0) : gdi.Font(ui, t(TYPE.body), 1),
			title: semi ? gdi.Font(semi, t(TYPE.title), 0) : gdi.Font(ui, t(TYPE.title), 1),
			icon: gdi.Font(icons, px(16), 0),
			iconBig: gdi.Font(icons, px(20), 0),
		};
		// console style: labels on the coloured blocks
		this.f.block = gdi.Font(ui, t(TYPE.body + 2), 0);
		this.f.blockSmall = gdi.Font(ui, t(TYPE.body), 0);
		// console style: tall narrow capitals in a light weight, nothing bold;
		// emphasis comes from colour and size, as on a real console
		if (narrow) {
			// labels and titles: Saira ExtraCondensed Light, shipped in the fonts folder
			// (SIL Open Font License); Windows' own light Bahnschrift draws as regular here
			this.loadSkinFonts();
			const has = n => utils.CheckFont(n), pick = (...names) => names.find(has) || ui;
			const tall = pick('Saira ExtraCondensed Light', 'Bahnschrift Condensed');
			const saira = tall.startsWith('Saira');
			Object.assign(this.f, {
				small: gdi.Font(ui, t(TYPE.small), 0),
				body: gdi.Font(ui, t(TYPE.body), 0),
				bodyBold: gdi.Font(ui, t(TYPE.body + 1), 0),
				title: gdi.Font(tall, t(TYPE.title + (saira ? 10 : 6)), 0),
				block: gdi.Font(tall, t(TYPE.body + (saira ? 10 : 7)), 0),
				blockSmall: gdi.Font(tall, t(TYPE.body + (saira ? 6 : 4)), 0),
			});
			this.smooth = new Set([this.f.title, this.f.block, this.f.blockSmall]);
		} else {
			this.smooth = null;
		}
		// signal style: titles in heavy black capitals, section headings in the same heavy face
		this.upper = null;
		if (this.fontStyle === 'signal') {
			const heavy = utils.CheckFont('Arial Black') ? 'Arial Black' : ui;
			this.f.title = gdi.Font(heavy, t(TYPE.title + 2), heavy === ui ? 1 : 0);
			this.f.bodyBold = gdi.Font(heavy, t(TYPE.body - 1), heavy === ui ? 1 : 0);
			this.upper = new Set([this.f.title]);
		}
	},

	// one of the skin's fonts in another size, drawn the same way (capitals, smoothing)
	sized(font, size) {
		if (size === font.Size) return font;
		const k = font.Name + '|' + font.Style + '|' + size;
		let f = this.sizes.get(k);
		if (!f) {
			this.sizes.set(k, f = gdi.Font(font.Name, size, font.Style));
			for (const s of [this.upper, this.smooth]) if (s && s.has(font)) s.add(f);
		}
		return f;
	},

	// a theme after a label: is this release on that label? (any of its labels)
	callout(...labels) {
		const t = this.def(), co = t.callout;
		if (!co) return false;
		if (!this.calloutRe || this.calloutRe.id !== t.id) this.calloutRe = { id: t.id, re: new RegExp(co.label, 'i') };
		return labels.some(v => String(v || '').split(/\s*[;\/|\u00B7]\s*|,\s+/).some(s => this.calloutRe.re.test(s.trim())));
	},

	// the theme's label, if it is one of your Labels you love with a logo: that logo is used
	markEntry() {
		const t = this.def();
		if (!t.markLabel || typeof LovedLabels === 'undefined') return null;
		const e = LovedLabels.match(t.markLabel, '');
		return e && LovedLabels.logo(LovedLabels.logoOf(e)) ? e : null;
	},

	// does the theme have a logo to show (it may still be loading)?
	hasMark() {
		const t = this.def();
		return !!((t.markLabel && typeof LovedLabels !== 'undefined' && LovedLabels.isLoved(t.markLabel)) || this.markImage());
	},

	// a theme's logo, if you put one in master-of-record\marks\ (png); null otherwise
	markImage() {
		const t = this.def(), name = t.mark;
		if (!name) return null;
		if (this.markCache && this.markCache.name === name) return this.markCache.img;
		let img = null;
		try { const p = MOR.dataDir + 'marks\\' + name + '.png'; if (utils.IsFile(p)) img = gdi.Image(p); } catch (e) { log('theme mark failed:', e.message); }
		this.markCache = { name, img };
		return img;
	},

	// ---------------------------------------------------------- which theme
	all() { return THEMES.concat((Settings.get('theme.custom') || []).map(t => Object.assign({ group: 'Your themes', custom: true }, t))); },
	byId(id) { const list = this.all(); return list.find(t => t.id === id) || list[0]; },

	// Day and night: follow Windows' light/dark setting, or the clock.
	isNight() { return this.isNightFor(Settings.get('theme.auto')); },
	isNightFor(mode) {
		if (mode === 'windows') {
			try {
				const sh = new ActiveXObject('WScript.Shell');
				return Number(sh.RegRead('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize\\AppsUseLightTheme')) === 0;
			} catch (e) { return false; }
		}
		const now = new Date(), m = now.getHours() * 60 + now.getMinutes();
		const day = hhmm(Settings.get('theme.dayStart')), night = hhmm(Settings.get('theme.nightStart'));
		if (day < 0 || night < 0 || day === night) return false;
		return day < night ? (m < day || m >= night) : (m >= night && m < day);
	},
	chosenId() {
		if (Settings.get('theme.auto') === 'off') return Settings.get('theme');
		return this.isNight() ? Settings.get('theme.night') : Settings.get('theme.day');
	},
	def() { return this.byId(this.previewId || this.chosenId()); },

	// Called every minute: switch when day turns to night and back.
	checkAuto() {
		if (Settings.get('theme.auto') === 'off' || this.previewId) return false;
		if (this.byId(this.chosenId()).id === this.activeId) return false;
		this.build();
		return true;
	},

	// ---------------------------------------------------------- colours
	// The three base colours of a theme, with the cover applied where it asks.
	base(t, cover = { accent: this.coverAccent, tint: this.coverTint }) {
		let bg = rgb(...t.bg), side = rgb(...t.side), accent = rgb(...t.accent);
		const dark = t.dark;
		if (t.tint && cover.tint) { bg = mix(bg, cover.tint, 0.10); side = mix(side, cover.tint, 0.06); }
		if (t.album && cover.tint) {
			const [h, s] = toHSL(cover.tint);
			bg = fromHSL(h, Math.min(0.55, s), 0.17); side = fromHSL(h, Math.min(0.55, s), 0.12);
			if (cover.accent) accent = cover.accent;
		}
		if (t.shuffle) {
			let seed = (cover.tint ^ Math.imul(cover.accent, 31)) >>> 0;
			seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) >>> 0;
			const hue = (seed % 360) / 360;
			bg = fromHSL(hue, 0.38, 0.17); side = fromHSL(hue, 0.38, 0.12); accent = fromHSL((hue + 0.45) % 1, 0.75, 0.68);
		}
		const trying = t.own && this.previewAccent && this.previewId === t.id;
		if (t.own) accent = this.readable(rgb(...(trying ? this.previewAccent : this.accentOf(t))), bg);
		if (Settings.get('accentFromCover') && cover.accent && !t.shuffle && !t.fixed && !trying) accent = this.fitAccent(cover.accent, bg);
		else if (t.album || t.custom) accent = this.fitAccent(accent, bg);
		return { bg, side, accent, dark };
	},

	build() {
		const t = this.def();
		const { bg, side, accent, dark } = this.base(t);
		const text = t.text ? rgb(...t.text) : dark ? rgb(236, 236, 236) : rgb(28, 28, 30);
		const accent2 = t.accent2 ? rgb(...t.accent2) : 0;
		// a theme after a label marks that label's releases: the playlist re-reads its marks
		if (this.activeId && this.activeId !== t.id && (t.callout || this.byId(this.activeId).callout) && typeof App !== 'undefined' && App.screens && App.screens.playlist) window.SetTimeout(() => App.screens.playlist.changed(), 0);
		this.activeId = t.id;
		if ((t.style || '') !== this.fontStyle && this.f.body) { this.fonts(); if (typeof App !== 'undefined' && App.w) window.SetTimeout(() => App.layout(), 0); }
		this.c = {
			dark,
			bg, side, text, accent,
			raised: mix(bg, text, dark ? 0.06 : 0.035),
			hover: mix(bg, text, dark ? 0.09 : 0.06),
			line: mix(bg, text, dark ? 0.12 : 0.10),
			dim: mix(text, bg, 0.38),
			faint: mix(text, bg, 0.62),
			onAccent: contrast(accent, rgb(0, 0, 0)) > contrast(accent, rgb(255, 255, 255)) ? rgb(16, 16, 16) : rgb(255, 255, 255),
			accentSoft: withAlpha(accent, dark ? 46 : 36),
			style: t.style || '',
			accent2,
			blocks: (t.blocks || []).map(b => rgb(...b)),
			band: t.band ? rgb(...t.band) : 0,
			square: t.style === 'signal',
		};
		// selections and hovers glow faintly in the theme's second colour
		if (accent2) {
			this.c.raised = mix(bg, accent2, t.style === 'console' ? 0.26 : 0.20);
			this.c.hover = mix(bg, accent2, t.style === 'console' ? 0.16 : 0.12);
			this.c.line = mix(bg, t.style === 'console' ? accent2 : text, t.style === 'console' ? 0.30 : 0.14);
		}
		if (!this.previewId) {
			const hex = v => (v >>> 0).toString(16);
			log(`theme ${t.id}: text ${hex(this.c.text)} dim ${hex(this.c.dim)} accent ${hex(accent)} cover ${hex(this.coverAccent)}`);
		}
	},

	// The accent picked for Dark or Light (each has its own), or the one it comes with.
	accentOf(t) {
		const a = (Settings.get('theme.accents') || {})[t.id];
		return Array.isArray(a) && a.length === 3 && a.every(v => v >= 0 && v <= 255) ? a : t.accent;
	},
	setAccent(id, accent) { Settings.set('theme.accents', Object.assign({}, Settings.get('theme.accents'), { [id]: accent.slice(0, 3) })); },

	// A picked colour, kept as it is (grey stays grey) and only made lighter or
	// darker when it would be hard to see on the background.
	readable(c, bg) {
		const [h, s, l0] = toHSL(c), step = luminance(bg) < 0.3 ? 0.02 : -0.02;
		let l = l0;
		while (contrast(c, bg) < 3 && l + step > 0 && l + step < 1) { l += step; c = fromHSL(h, s, l); }
		return c;
	},

	// Make a colour usable as an accent: enough colour, enough contrast.
	fitAccent(c, bg) {
		let [h, s, l] = toHSL(c);
		s = Math.max(s, 0.45);
		const dark = luminance(bg) < 0.3;
		for (let i = 0; i < 20 && contrast(fromHSL(h, s, l), bg) < 3; i++) l += dark ? 0.04 : -0.04;
		return fromHSL(h, s, Math.min(0.85, Math.max(0.2, l)));
	},

	// Pick accent (and tint) from album art. Returns true if colours changed.
	fromImage(img) {
		let acc = 0, tint = 0;
		if (img) {
			try {
				const small = img.Resize(64, 64);
				const pal = JSON.parse(small.GetColourSchemeJSON(8));
				let best = -1;
				for (const p of pal) {
					const [, s, l] = toHSL(p.col);
					const score = s * (1 - Math.abs(l - 0.5)) * Math.sqrt(p.freq);
					if (score > best) { best = score; acc = p.col; }
				}
				tint = pal.length ? pal[0].col : 0;
			} catch (e) { log('colour from art failed:', e.message); }
		}
		const changed = acc !== this.coverAccent || tint !== this.coverTint;
		this.coverAccent = acc; this.coverTint = tint;
		if (changed) this.build();
		return changed;
	},

	// ---------------------------------------------------------- your themes
	customList() { return (Settings.get('theme.custom') || []).slice(); },
	sideFor(bg, dark) { return toRGB(mix(bg, rgb(0, 0, 0), dark ? 0.3 : 0.04)).slice(0, 3); },
	makeCustom(name, bg, accent) {
		const dark = luminance(bg) < 0.4, list = this.customList(), id = 'custom-' + Date.now().toString(36);
		list.push({ id, name, dark, bg: toRGB(bg).slice(0, 3), side: this.sideFor(bg, dark), accent: toRGB(accent).slice(0, 3) });
		Settings.set('theme.custom', list);
		return id;
	},
	updateCustom(id, change) {
		const list = this.customList(), i = list.findIndex(t => t.id === id);
		if (i < 0) return;
		const t = Object.assign({}, list[i], change);
		if (change.bg) { const bg = rgb(...t.bg); t.dark = luminance(bg) < 0.4; t.side = this.sideFor(bg, t.dark); }
		list[i] = t;
		Settings.set('theme.custom', list);
	},
	deleteCustom(id) { Settings.set('theme.custom', this.customList().filter(t => t.id !== id)); },
};

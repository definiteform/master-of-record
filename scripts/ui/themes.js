'use strict';
// Theme gallery: every theme as a small live preview. Hover a theme to try it
// on the whole skin, click to keep it. Right-click for day / night and, for
// your own themes, colours, name and delete. Dark and Light have a row of accent
// colours each: hover to try one, click to keep it. On the right: day and night,
// accent from the cover, and text size. Loaded the first time it is opened.

class ThemeGallery {
	constructor(app) {
		this.app = app; this.open = false; this.hits = []; this.hot = ''; this.scroll = 0; this.contentH = 0;
		this.panel = null; this.gridR = null; this.mouse = { x: 0, y: 0 };
		this.colours = null; this.same = false; this.heights = new Map();
	}

	show() { this.open = true; this.scroll = 0; this.hot = ''; this.app.tooltip(''); this.app.repaint(); }
	hide() { this.open = false; this.preview(''); this.app.tooltip(''); this.app.repaint(); }

	// try a theme on the whole skin while it is hovered
	preview(id, accent = null) {
		if (Theme.previewId === id && String(Theme.previewAccent) === String(accent)) return;
		Theme.previewId = id;
		Theme.previewAccent = accent;
		Theme.build();
	}

	period() { return Settings.get('theme.auto') === 'off' ? '' : Theme.isNight() ? 'night' : 'day'; }

	apply(id) {
		const p = this.period();
		if (p) Settings.set('theme.' + p, id); else Settings.set('theme', id);
		Theme.previewId = ''; Theme.previewAccent = null;
		Theme.build();
		this.app.repaint();
	}

	// an accent for Dark or Light; the theme is switched on unless it is already in use
	applyAccent(t, accent) {
		Theme.setAccent(t.id, accent);
		if (Settings.get('accentFromCover')) Settings.set('accentFromCover', false); // a colour picked by hand is the one to show
		const used = this.period() ? [Settings.get('theme.day'), Settings.get('theme.night')] : [Settings.get('theme')];
		if (!used.includes(t.id)) { this.apply(t.id); return; }
		Theme.previewId = ''; Theme.previewAccent = null;
		Theme.build();
		this.app.repaint();
	}

	pickAccent(t) {
		this.preview('');
		const start = rgb(...Theme.accentOf(t)), v = this.pickColour(start) | 0xff000000;
		if ((v | 0) !== (start | 0)) this.applyAccent(t, toRGB(v).slice(0, 3));
	}

	// ---------------------------------------------------------- paint
	hit(id, r, o) { this.hits.push(Object.assign({ id, r }, o)); }

	// true when only a part inside the panel is being redrawn: the screen behind it needs no drawing
	hides(part) {
		const P = this.panel, r = px(14);
		return !!(this.open && part && P && P.W === this.app.w && P.H === this.app.h && part.x >= P.x + r && part.y >= P.y + r && part.x + part.w <= P.x + P.w - r && part.y + part.h <= P.y + P.h - r);
	}
	// text on a plain background: from ready-made pictures, unless these colours are only now being tried
	text(gr, bg, s, font, col, x, y, w, h, flags) { if (this.same) txtOn(gr, bg, s, font, col, x, y, w, h, flags); else txt(gr, s, font, col, x, y, w, h, flags); }
	slide(v) {
		const R = this.gridR, max = Math.max(0, this.contentH - R.h);
		v = Math.max(0, Math.min(max, v));
		if (v === this.scroll) return;
		this.scroll = v;
		window.RepaintRect(R.x - gu(1), R.y, R.w + gu(2) + px(7), R.h);
	}

	paint(gr) {
		const c = Theme.c, f = Theme.f, W = this.app.w, H = this.app.h, inside = this.hides(Paint.clip) && gr === Paint.clipGr;
		this.hits = [];
		this.same = this.colours === c; this.colours = c;
		const pw = Math.min(W - gu(6), gu(118)), ph = Math.min(H - gu(6), gu(86));
		const P = this.panel = { x: Math.floor((W - pw) / 2), y: Math.floor((H - ph) / 2), w: pw, h: ph, W, H };
		if (inside) gr.FillSolidRect(P.x + px(14), P.y + px(14), P.w - px(28), P.h - px(28), c.bg);
		else {
			// darken the screen around the panel (not under it: that would be wasted)
			const veil = rgb(0, 0, 0, 120), r = px(16), x1 = P.x + r, y1 = P.y + r, x2 = P.x + P.w - r, y2 = P.y + P.h - r;
			gr.FillSolidRect(0, 0, W, y1, veil); gr.FillSolidRect(0, y2, W, H - y2, veil);
			gr.FillSolidRect(0, y1, x1, y2 - y1, veil); gr.FillSolidRect(x2, y1, W - x2, y2 - y1, veil);
			roundRect(gr, P.x - 1, P.y - 1, P.w + 2, P.h + 2, px(14), c.line);
			roundRect(gr, P.x, P.y, P.w, P.h, px(13), c.bg);
		}
		gr.SetTextRenderingHint(5);
		this.text(gr, c.bg, 'Themes', f.title, c.text, P.x + gu(3), P.y + gu(2), gu(20), gu(4));
		const sub = Theme.previewId ? `Trying ${Theme.byId(Theme.previewId).name}. Click to keep it.` : 'Hover a theme to try it on the whole skin. Click to keep it. Right-click for more.';
		this.text(gr, c.bg, sub, f.small, c.dim, P.x + gu(3), P.y + gu(6), P.w - gu(40), gu(2.5));
		const xr = { x: P.x + P.w - gu(6), y: P.y + gu(2), w: gu(4), h: gu(4) };
		roundRect(gr, xr.x, xr.y, xr.w, xr.h, px(8), this.hot === 'close' ? c.hover : c.bg);
		txt(gr, '\uE711', f.icon, c.text, xr.x, xr.y, xr.w, xr.h, DT.center | DT_LINE);
		this.hit('close', xr, { run: () => this.hide(), tip: 'Close (Esc)' });

		const optW = Math.min(gu(34), Math.floor(P.w * 0.34));
		this.gridR = { x: P.x + gu(3), y: P.y + gu(10), w: P.w - optW - gu(9), h: P.h - gu(12) }; // room for the scrollbar left of the options panel
		this.paintGrid(gr);
		this.paintOptions(gr, { x: P.x + P.w - optW - gu(2), y: P.y + gu(10), w: optW, h: P.h - gu(12) });
	}

	paintGrid(gr) {
		const c = Theme.c, f = Theme.f, R = this.gridR;
		const cw = gu(17), ch = gu(10), gap = gu(2), cols = Math.max(1, Math.floor((R.w + gap) / (cw + gap)));
		const chosen = Settings.get('theme.auto') === 'off' ? Settings.get('theme') : '';
		const day = Settings.get('theme.auto') !== 'off' ? Settings.get('theme.day') : '', night = Settings.get('theme.auto') !== 'off' ? Settings.get('theme.night') : '';
		gr.PushClip(R.x - gu(1), R.y, R.w + gu(2), R.h);
		let y = R.y - this.scroll;
		const all = Theme.all(), below = [];
		for (const group of THEME_GROUPS) {
			const list = all.filter(t => t.group === group);
			const items = group === 'Your themes' ? list.concat([{ id: '+make', make: true }]) : list;
			if (y + gu(3) > R.y + R.h - gu(4)) below.push(group); // its heading is out of sight
			this.text(gr, c.bg, group.toUpperCase(), f.small, c.accent, R.x, y, gu(17), gu(3));
			y += gu(3.5);
			items.forEach((t, i) => {
				const x = R.x + (i % cols) * (cw + gap), ty = y + Math.floor(i / cols) * (ch + gu(4.5));
				if (ty + ch + gu(4) < R.y || ty > R.y + R.h) return;
				if (t.make) { this.makeCard(gr, x, ty, cw, ch); return; }
				this.card(gr, t, x, ty, cw, ch, { chosen: t.id === chosen, day: t.id === day, night: t.id === night });
			});
			const rowsH = Math.ceil(items.length / cols) * (ch + gu(4.5));
			if (group === 'Your colour') {
				// the accents sit beside the two cards, or below them in a narrow window
				const left = 2 * (cw + gap), beside = cols > 2 && R.w - left >= gu(3) * (ACCENTS.length + 1);
				const h = this.accents(gr, items, beside ? R.x + left : R.x, beside ? y : y + rowsH, beside ? R.w - left : R.w);
				y += beside ? Math.max(rowsH, h) : rowsH + h;
			} else y += rowsH;
			y += gu(1);
		}
		gr.PopClip();
		this.contentH = y + this.scroll - R.y;
		const max = Math.max(0, this.contentH - R.h);
		if (this.scroll > max) { this.scroll = max; window.Repaint(); }
		if (this.contentH > R.h) {
			// a visible track and thumb, so the list plainly scrolls
			const th = Math.max(gu(3), Math.floor(R.h * R.h / this.contentH)), ty = R.y + Math.floor((R.h - th) * this.scroll / (this.contentH - R.h));
			roundRect(gr, R.x + R.w + gu(1), R.y, px(6), R.h, px(3), mix(c.bg, c.line, 0.6));
			roundRect(gr, R.x + R.w + gu(1), ty, px(6), th, px(3), c.dim);
			const clear = c.bg & 0x00ffffff, fade = gu(6);
			if (this.scroll > 0) gr.FillGradRect(R.x - gu(1), R.y, R.w + gu(2), gu(3), 90, c.bg, clear, 1);
			if (this.scroll < max - 1) {
				// the last row fades out, and a button names what is still below
				gr.PushClip(R.x - gu(1), R.y + R.h - fade + 1, R.w + gu(2), fade); // not its first row, which Windows draws in the end colour
				gr.FillGradRect(R.x - gu(1), R.y + R.h - fade, R.w + gu(2), fade + 1, 90, clear, c.bg, 1);
				gr.PopClip();
				const names = `More below: ${below.join(', ')}`, label = below.length && textW(gr, names, f.small) + gu(6) <= R.w ? names : 'More below';
				const bw = textW(gr, label, f.small) + gu(6), bh = gu(3.5), b = { x: R.x + Math.floor((R.w - bw) / 2), y: R.y + R.h - bh - px(2), w: bw, h: bh };
				roundRect(gr, b.x, b.y, b.w, b.h, px(9), this.hot === 'more' ? mix(c.accent, c.text, 0.15) : c.accent);
				txt(gr, label, f.small, c.onAccent, b.x + gu(1.5), b.y, b.w - gu(4.5), b.h, DT.center | DT_LINE);
				txt(gr, '\uE70D', f.icon, c.onAccent, b.x + b.w - gu(3.5), b.y, gu(2.5), b.h, DT.center | DT_LINE);
				this.hit('more', b, { run: () => this.slide(this.scroll + Math.floor(R.h * 0.8)), tip: 'Scroll down (or use the mouse wheel)' });
			}
		}
	}

	// a row of accent colours for each of these themes; returns the height used
	accents(gr, list, x, y0, w) {
		const c = Theme.c, f = Theme.f, R = this.gridR, cell = gu(3), s = gu(2.2), per = Math.max(1, Math.floor(w / cell)), fromCover = Settings.get('accentFromCover');
		let y = y0;
		for (const t of list) {
			const now = String(Theme.accentOf(t)), bg = rgb(...t.bg), listed = ACCENTS.some(a => String(a[1]) === now);
			this.text(gr, c.bg, `Accent for ${t.name}`, f.small, c.dim, x, y, w, gu(2.6));
			y += gu(2.8);
			ACCENTS.concat([['Any colour…', null]]).forEach(([name, col], i) => {
				const cx = x + (i % per) * cell, cy = y + Math.floor(i / per) * cell, sx = cx + Math.floor((cell - s) / 2), sy = cy + Math.floor((cell - s) / 2);
				if (cy + cell < R.y || cy > R.y + R.h) return;
				const any = !col, id = `a:${t.id}:${i}`, on = !fromCover && (any ? !listed : String(col) === now);
				const fill = any && listed ? (this.hot === id ? c.hover : c.raised) : Theme.readable(rgb(...(any ? Theme.accentOf(t) : col)), bg);
				gr.SetSmoothingMode(4);
				if (on || this.hot === id) gr.FillEllipse(cx, cy, cell - 1, cell - 1, on ? c.text : c.line);
				if (on || this.hot === id) gr.FillEllipse(cx + px(2), cy + px(2), cell - 1 - px(4), cell - 1 - px(4), c.bg);
				gr.FillEllipse(sx, sy, s, s, fill);
				gr.SetSmoothingMode(0);
				if (any) txt(gr, ICON.add, f.icon, listed ? c.text : contrast(fill, rgb(0, 0, 0)) > contrast(fill, rgb(255, 255, 255)) ? rgb(16, 16, 16) : rgb(255, 255, 255), sx, sy, s, s, DT.center | DT_LINE);
				if (cy < R.y || cy + cell > R.y + R.h) return; // half out of sight: not clickable
				this.hit(id, { x: cx, y: cy, w: cell, h: cell }, any ? { run: () => this.pickAccent(t), tip: `Any colour for ${t.name}` } : { accent: col, own: t.id, run: () => this.applyAccent(t, col), tip: name });
			});
			y += Math.ceil((ACCENTS.length + 1) / per) * cell + gu(1);
		}
		return y - y0;
	}

	// a small picture of the skin in that theme
	card(gr, t, x, y, w, h, mark) {
		const c = Theme.c, f = Theme.f, b = Theme.base(t), dark = b.dark;
		const text = dark ? rgb(236, 236, 236) : rgb(28, 28, 30), id = 't:' + t.id, hot = this.hot === id;
		const ring = mark.chosen || Theme.previewId === t.id || hot;
		if (ring) roundRect(gr, x - px(3), y - px(3), w + px(6), h + px(6), px(11), mark.chosen ? c.accent : c.line);
		roundRect(gr, x, y, w, h, px(8), b.bg);
		gr.FillSolidRect(x + px(4), y + px(4), gu(2.5), h - px(8), b.side);
		for (let i = 0; i < 3; i++) roundRect(gr, x + px(9), y + gu(1.5) + i * gu(1.5), px(6), px(6), px(3), i === 0 ? b.accent : mix(b.side, text, 0.3));
		const cx = x + gu(4), cs = gu(4.5);
		roundRect(gr, cx, y + gu(1.5), cs, cs, px(3), mix(b.accent, b.bg, 0.35));
		roundRect(gr, cx + cs + gu(1), y + gu(2), gu(6), px(5), px(2), text);
		roundRect(gr, cx + cs + gu(1), y + gu(3.3), gu(4), px(4), px(2), mix(text, b.bg, 0.45));
		roundRect(gr, cx + cs + gu(1), y + gu(4.6), gu(5), px(4), px(2), mix(text, b.bg, 0.65));
		const py = y + h - gu(2.5), pw = x + w - gu(1.5) - cx;
		roundRect(gr, cx, py, pw, px(4), px(2), mix(b.bg, text, dark ? 0.14 : 0.12));
		roundRect(gr, cx, py, Math.round(pw * 0.42), px(4), px(2), b.accent);
		gr.SetSmoothingMode(4);
		gr.FillEllipse(x + w - gu(4), y + h - gu(5.5), gu(2.5), gu(2.5), b.accent);
		gr.SetSmoothingMode(0);
		// name and marks
		let name = t.name;
		const lines = [[name, mark.chosen ? f.bodyBold : f.body, c.text, x, y + h + px(6), w - gu(3), gu(2.8)]];
		if (mark.chosen) lines.push(['\uE73E', f.icon, c.accent, x, y + h + px(6), w, gu(2.8), DT.right | DT_LINE]);
		const tags = [mark.day && 'Day', mark.night && 'Night'].filter(Boolean);
		if (tags.length) lines.push([tags.join(' · '), f.small, c.accent, x, y + h + px(6), w, gu(2.8), DT.right | DT_LINE]);
		if (this.same) txtBlockOn(gr, c.bg, { x, y: y + h + px(6), w, h: gu(2.8) }, lines); else for (const l of lines) txt(gr, ...l);
		const tip = [t.custom ? 'Your theme' : t.group, t.credit, t.tint ? 'surfaces tinted by the cover' : t.album ? 'takes the colour of the cover' : t.shuffle ? 'a colour for every album' : ''].filter(Boolean).join(' · ');
		this.hit(id, { x, y, w, h: h + gu(3.5) }, { theme: t, run: () => this.apply(t.id), tip });
	}

	makeCard(gr, x, y, w, h) {
		const c = Theme.c, f = Theme.f, hot = this.hot === 'make';
		roundRect(gr, x, y, w, h, px(8), hot ? c.hover : c.raised);
		txt(gr, ICON.add, f.iconBig, c.dim, x, y, w, h - gu(2), DT.center | DT_LINE);
		txt(gr, 'Pick two colours', f.small, c.faint, x, y + h - gu(4), w, gu(2.5), DT.center | DT_LINE);
		txt(gr, 'Make your own', f.body, c.text, x, y + h + px(6), w, gu(2.8));
		this.hit('make', { x, y, w, h: h + gu(3.5) }, { run: () => this.makeOwn(), tip: 'Choose a background and an accent colour' });
	}

	segmented(gr, id, x, y, w, options, current, set) {
		const c = Theme.c, f = Theme.f, h = gu(3.5), sw = Math.floor(w / options.length);
		roundRect(gr, x, y, w, h, px(8), c.raised);
		options.forEach(([value, label], i) => {
			const r = { x: x + i * sw, y, w: i === options.length - 1 ? w - i * sw : sw, h }, on = value === current, hid = id + ':' + value;
			if (on) roundRect(gr, r.x + px(2), r.y + px(2), r.w - px(4), r.h - px(4), px(7), c.accent);
			else if (this.hot === hid) roundRect(gr, r.x + px(2), r.y + px(2), r.w - px(4), r.h - px(4), px(7), c.hover);
			const col = on ? c.onAccent : c.text, back = on ? c.accent : this.hot === hid ? c.hover : c.raised;
			if (textW(gr, label, f.small) <= r.w - px(16)) this.text(gr, back, label, f.small, col, r.x + px(8), r.y + px(4), r.w - px(16), r.h - px(8), DT.center | DT_LINE);
			else txt(gr, label, f.small, col, r.x, r.y, r.w, r.h, DT.center | DT_LINE); // a tight fit: up to the edges
			this.hit(hid, r, { run: () => set(value) });
		});
		return y + h + gu(1);
	}

	paintOptions(gr, R) {
		const c = Theme.c, f = Theme.f, x = R.x, w = R.w;
		roundRect(gr, R.x - gu(1.5), R.y - gu(1), R.w + gu(3), R.h, px(10), c.raised);
		let y = R.y + gu(0.5);
		const head = s => { this.text(gr, c.raised, s.toUpperCase(), f.small, c.accent, x, y, w, gu(3)); y += gu(3.5); };
		const line = (s, col = c.dim) => { const k = fontId(f.small) + '|' + w + '|' + s, h = this.heights.get(k) || Math.ceil(gr.MeasureString(s, f.small, 0, 0, w, 10000, 0).Height) + px(2); this.heights.set(k, h); this.text(gr, c.raised, s, f.small, col, x, y, w, h, 0x10 | DT.noprefix); y += h + px(4); };
		const link = (id, s, run, tip) => {
			this.text(gr, c.raised, s, f.small, this.hot === id ? c.text : c.accent, x, y, w, gu(2.6));
			this.hit(id, { x, y, w: Math.min(w, textW(gr, s, f.small)), h: gu(2.6) }, { run, tip: tip || '' });
			y += gu(2.8);
		};

		head('Day and night');
		const mode = Settings.get('theme.auto');
		y = this.segmented(gr, 'auto', x, y, w, [['off', 'Off'], ['windows', 'Windows'], ['time', 'Clock']], mode, v => {
			if (v !== 'off' && Settings.get('theme.auto') === 'off') { // start from the theme in use
				if (!Theme.isNightFor(v)) Settings.set('theme.day', Settings.get('theme')); else Settings.set('theme.night', Settings.get('theme'));
			}
			Settings.set('theme.auto', v); Theme.build(); this.app.repaint();
		});
		if (mode === 'off') line('One theme all the time. Choose Windows to follow its light and dark mode, or Clock to switch at set times.');
		else {
			const night = Theme.isNight();
			line(`Day: ${Theme.byId(Settings.get('theme.day')).name}    Night: ${Theme.byId(Settings.get('theme.night')).name}`, c.text);
			line(`It is ${night ? 'night' : 'day'} now. Clicking a theme sets the ${night ? 'night' : 'day'} theme; right-click a theme to set the other.`);
			if (mode === 'time') {
				link('dayStart', `Day starts at ${Settings.get('theme.dayStart')}  \u270E`, () => this.askTime('theme.dayStart', 'Day starts at (hh:mm)'), 'Change the time');
				link('nightStart', `Night starts at ${Settings.get('theme.nightStart')}  \u270E`, () => this.askTime('theme.nightStart', 'Night starts at (hh:mm)'), 'Change the time');
			}
		}
		y += gu(1.5);

		head('Colour');
		const acc = Settings.get('accentFromCover');
		y = this.segmented(gr, 'acc', x, y, w, [[false, 'Theme accent'], [true, 'From the cover']], acc, v => { Settings.set('accentFromCover', v); Theme.build(); this.app.repaint(); });
		line('The accent colour (progress, playing row, highlights) can come from the album art.');
		y += gu(1.5);

		const room = () => y + gu(7) <= R.y - gu(1) + R.h; // in a low window the last ones are only in Settings
		if (Theme.hasInter() && room()) {
			head('Font');
			y = this.segmented(gr, 'font', x, y, w, [['inter', 'Inter'], ['segoe', 'Segoe UI']], Settings.get('font'), v => {
				Settings.set('font', v); Theme.fonts(); this.app.layout(); this.app.repaint();
			});
			y += gu(1.5);
		}

		if (!room()) return;
		head('Text size');
		y = this.segmented(gr, 'text', x, y, w, TEXT_SIZE_NAMES.map((n, i) => [i, n]), Settings.get('textSize'), v => {
			Settings.set('textSize', v); Theme.fonts(); this.app.layout(); this.app.repaint();
		});
	}

	// ---------------------------------------------------------- your themes
	askTime(key, prompt) {
		let v = '';
		try { v = utils.InputBox(window.ID, prompt, 'Themes', Settings.get(key), true); } catch (e) { return; }
		if (hhmm(v) < 0) { fb.ShowPopupMessage('Please give the time as hours and minutes, for example 07:30.', 'Themes'); return; }
		const m = hhmm(v);
		Settings.set(key, String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'));
		Theme.build(); this.app.repaint();
	}

	pickColour(start) {
		try { const v = utils.ColourPicker(window.ID, start); return v === undefined || v === null ? start : v | 0; } catch (e) { return start; }
	}

	makeOwn() {
		const n = Theme.customList().length + 1;
		let name = '';
		try { name = utils.InputBox(window.ID, 'Name your theme', 'Make your own theme', `My theme ${n}`, true); } catch (e) { return; }
		name = String(name).trim() || `My theme ${n}`;
		const bg = this.pickColour(Theme.c.bg) | 0xff000000;
		const accent = this.pickColour(Theme.c.accent) | 0xff000000;
		const id = Theme.makeCustom(name, bg, accent);
		this.apply(id);
	}

	themeMenu(t, x, y) {
		const m = new SkinMenu();
		m.AppendMenuItem(0, 1, 'Use this theme');
		m.AppendMenuItem(0, 2, 'Use for day');
		m.AppendMenuItem(0, 3, 'Use for night');
		if (t.custom) {
			m.AppendMenuSeparator();
			m.AppendMenuItem(0, 10, 'Change the background colour…');
			m.AppendMenuItem(0, 11, 'Change the accent colour…');
			m.AppendMenuItem(0, 12, 'Rename…');
			m.AppendMenuItem(0, 13, 'Delete');
		}
		if (t.own) { m.AppendMenuSeparator(); m.AppendMenuItem(0, 14, 'Pick any accent colour…'); }
		this.preview('');
		m.Track(x, y, id => {
		if (id === 1) { Settings.set('theme.auto', 'off'); Settings.set('theme', t.id); }
		else if (id === 2 || id === 3) {
			if (Settings.get('theme.auto') === 'off') Settings.set('theme.auto', 'time');
			Settings.set(id === 2 ? 'theme.day' : 'theme.night', t.id);
		}
		else if (id === 10) Theme.updateCustom(t.id, { bg: toRGB(this.pickColour(rgb(...t.bg)) | 0xff000000).slice(0, 3) });
		else if (id === 11) Theme.updateCustom(t.id, { accent: toRGB(this.pickColour(rgb(...t.accent)) | 0xff000000).slice(0, 3) });
		else if (id === 14) this.pickAccent(t);
		else if (id === 12) {
			try { const v = String(utils.InputBox(window.ID, 'Rename the theme', 'Themes', t.name, true)).trim(); if (v) Theme.updateCustom(t.id, { name: v }); } catch (e) { /* cancelled */ }
		} else if (id === 13) {
			Theme.deleteCustom(t.id);
			for (const k of ['theme', 'theme.day', 'theme.night']) if (Settings.get(k) === t.id) Settings.set(k, SETTING_DEFS[k].def);
		}
		Theme.build();
		this.app.repaint();
		});
	}

	// ---------------------------------------------------------- input
	hitAt(x, y) { for (let i = this.hits.length - 1; i >= 0; i--) if (inRect(x, y, this.hits[i].r)) return this.hits[i]; return null; }
	move(x, y) {
		this.mouse = { x, y };
		const k = this.hitAt(x, y), id = k ? k.id : '';
		if (id === this.hot) return;
		this.hot = id;
		this.preview(k && k.theme ? k.theme.id : k && k.own ? k.own : '', k && k.accent ? k.accent : null);
		this.app.tooltip(k && k.tip ? k.tip : '');
		this.app.repaint();
	}
	leave() { this.hot = ''; this.preview(''); this.app.repaint(); }
	up(x, y) {
		if (this.panel && !inRect(x, y, this.panel)) { this.hide(); return; }
		const k = this.hitAt(x, y);
		if (k && k.run) k.run();
	}
	rup(x, y) {
		const k = this.hitAt(x, y);
		if (k && k.theme) this.themeMenu(k.theme, x, y);
		return true;
	}
	wheel(step) {
		if (!this.gridR || !inRect(this.mouse.x, this.mouse.y, this.gridR)) return;
		this.slide(this.scroll - step * gu(8));
	}
	key(vkey) { if (vkey === 0x1B) this.hide(); }
	char() {}
}

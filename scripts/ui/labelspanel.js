'use strict';
// Labels and artists you love: the panel. Every artist, label and series on your
// list; labels and series with their
// logo as the skin will draw it, where the logo comes from, and what to do
// when it is missing. Logos free to use (CC0 or public domain) come from
// Wikipedia by themselves; any other logo is added here by you, from a
// picture on this computer or a link. Loaded the first time it is opened.

class LabelsPanel {
	constructor(app) {
		this.app = app; this.open = false; this.hits = []; this.hot = ''; this.scroll = 0; this.contentH = 0;
		this.panel = null; this.listR = null; this.mouse = { x: 0, y: 0 };
	}

	show() { this.open = true; this.scroll = 0; this.hot = ''; this.app.repaint(); }
	hide() { this.open = false; this.picking = null; this.app.tooltip(''); this.app.repaint(); }

	// ---------------------------------------------------------- choosing among Wikipedia's logos
	// Shows every logo Wikipedia has for the label: the picture as it is, and as
	// the skin will draw it. Previews are fetched when you open this, and deleted after.
	pick(entry) {
		const st = LovedLabels.state(entry);
		if (!st || !st.candidates || !st.candidates.length) return;
		const dir = LOGO_DIR + 'choices\\';
		if (!utils.IsDirectory(LOGO_DIR)) utils.CreateFolder(LOGO_DIR);
		if (!utils.IsDirectory(dir)) utils.CreateFolder(dir);
		const P = this.picking = { entry, st, cands: st.candidates, pics: [], shapes: [] };
		this.scroll = 0; this.hot = '';
		const next = k => {
			if (this.picking !== P || k >= P.cands.length) return;
			const f = dir + LovedLabels.slug(entry.name) + '-' + k + '.png';
			if (!LOGO_HOST.test(P.cands[k].url || '')) { next(k + 1); return; }
			http.DownloadAsync(P.cands[k].url, f, { Headers: { 'User-Agent': LOGO_UA }, Timeout: 30000, FollowRedirects: true }).Result
				.then(() => gdi.LoadImageAsyncV2(0, f))
				.then(img => {
					try { utils.RemovePath(f); } catch (e) { /* ignore */ }
					if (!img) return;
					const k2 = Math.min(1, 480 / img.Width, 240 / img.Height);
					P.pics[k] = k2 < 1 ? img.Resize(Math.round(img.Width * k2), Math.round(img.Height * k2), 7) : img;
					P.shapes[k] = LovedLabels.toShape(img);
				})
				.catch(e => { P.pics[k] = null; log(`label logo: preview failed for ${P.cands[k].file}: ${e && e.message}`); })
				.finally(() => { this.app.repaint(); window.SetTimeout(() => next(k + 1), 400); });
		};
		next(0);
		this.app.repaint();
	}

	// a picture fitted inside a box, centred
	fit(gr, img, x, y, w, h) {
		if (!img) return;
		const k = Math.min(w / img.Width, h / img.Height), iw = Math.round(img.Width * k), ih = Math.round(img.Height * k);
		gr.DrawImage(img, x + Math.floor((w - iw) / 2), y + Math.floor((h - ih) / 2), iw, ih, 0, 0, img.Width, img.Height);
	}

	paintPicker(gr) {
		const c = Theme.c, f = Theme.f, R = this.listR, P = this.picking, e = P.entry;
		const cw = gu(30), ch = gu(25), gap = gu(2), cols = Math.max(1, Math.floor((R.w + gap) / (cw + gap)));
		txt(gr, `Choose the logo for ${e.name}`, f.bodyBold, c.text, R.x, R.y, R.w, gu(3));
		const note = `From the Wikipedia page "${P.st.page}". A free logo (CC0 or public domain) is used as it is; picking any other one saves it as your own logo, on this computer only.`;
		const nh = Math.ceil(gr.MeasureString(note, f.small, 0, 0, R.w, 1000, 0).Height);
		gr.GdiDrawText(note, f.small, c.dim, R.x, R.y + gu(3.5), R.w, nh + px(4), 0x10 | DT.noprefix);
		const top = R.y + gu(5) + nh, rows = Math.ceil(P.cands.length / cols);
		this.contentH = rows * (ch + gap) + gu(7);
		const current = this.app && LovedLabels.state(e);
		gr.PushClip(R.x, top, R.w, R.y + R.h - top);
		P.cands.forEach((cand, k) => {
			const x = R.x + (k % cols) * (cw + gap), y = top + Math.floor(k / cols) * (ch + gap) - this.scroll, id = 'cand' + k;
			const chosen = current && ((current.status === 'ok' && current.file === cand.file) || current.chosen === cand.file);
			if (chosen || this.hot === id) roundRect(gr, x - px(2), y - px(2), cw + px(4), ch + px(4), px(12), chosen ? c.accent : c.line);
			roundRect(gr, x, y, cw, ch, px(10), this.hot === id ? c.hover : c.raised);
			// as it is, on a light plate
			const plate = { x: x + gu(1), y: y + gu(1), w: cw - gu(2), h: gu(10) };
			roundRect(gr, plate.x, plate.y, plate.w, plate.h, px(8), rgb(246, 246, 244));
			if (P.pics[k]) this.fit(gr, P.pics[k], plate.x + gu(1), plate.y + gu(1), plate.w - gu(2), plate.h - gu(2));
			else txt(gr, P.pics[k] === null ? 'No preview' : 'Loading…', f.small, rgb(120, 120, 120), plate.x, plate.y, plate.w, plate.h, DT.center | DT_LINE);
			// as the skin draws it
			const strip = { x: plate.x, y: plate.y + plate.h + gu(1), w: plate.w, h: gu(5) };
			roundRect(gr, strip.x, strip.y, strip.w, strip.h, px(8), c.bg);
			const sh = P.shapes[k];
			if (sh) {
				const kk = Math.min((strip.w - gu(2)) / sh.Width, (strip.h - gu(1.5)) / sh.Height), w = Math.max(1, Math.round(sh.Width * kk)), h = Math.max(1, Math.round(sh.Height * kk));
				const key = 'pick' + k + '|' + c.text + '|' + w + '|' + h;
				if (!P[key]) P[key] = sh.Resize(w, h, 7).CreateShapeMask(c.text);
				gr.DrawImage(P[key], strip.x + Math.floor((strip.w - w) / 2), strip.y + Math.floor((strip.h - h) / 2), w, h, 0, 0, w, h);
			}
			txt(gr, cand.file, f.small, c.text, x + gu(1), strip.y + strip.h + gu(0.5), cw - gu(2), gu(2.5));
			txt(gr, cand.free ? `${cand.licence}  ·  used as it is` : `${cand.licence}  ·  saved as your logo`, f.small, cand.free ? c.dim : c.accent, x + gu(1), strip.y + strip.h + gu(3), cw - gu(2), gu(2.5));
			this.hit(id, { x, y, w: cw, h: ch }, { run: () => this.choose(k), tip: chosen ? 'In use' : `Use ${cand.file}` });
		});
		gr.PopClip();
	}

	choose(k) {
		const P = this.picking;
		if (!P) return;
		LovedLabels.choose(P.entry, P.cands[k]).then(() => { if (this.picking === P) this.picking = null; this.app.repaint(); });
	}

	hit(id, r, o) { this.hits.push(Object.assign({ id, r }, o)); }

	// a rounded button; right-aligned when `right` is set. Returns its width.
	button(gr, id, label, x, y, o = {}) {
		const c = Theme.c, f = Theme.f, w = textW(gr, label, f.small) + gu(3), h = gu(3.5);
		const bx = o.right ? x - w : x;
		const hot = this.hot === id;
		roundRect(gr, bx, y, w, h, px(9), o.primary ? (hot ? mix(c.accent, c.text, 0.15) : c.accent) : hot ? c.hover : c.raised);
		txt(gr, label, f.small, o.primary ? c.onAccent : c.text, bx, y, w, h, DT.center | DT_LINE);
		this.hit(id, { x: bx, y, w, h }, { run: o.run, tip: o.tip });
		return w;
	}

	paint(gr) {
		const c = Theme.c, f = Theme.f, W = this.app.w, H = this.app.h;
		this.hits = [];
		gr.FillSolidRect(0, 0, W, H, rgb(0, 0, 0, 120));
		const pw = Math.min(W - gu(6), gu(104)), ph = Math.min(H - gu(6), gu(84));
		const P = this.panel = { x: Math.floor((W - pw) / 2), y: Math.floor((H - ph) / 2), w: pw, h: ph };
		roundRect(gr, P.x - 1, P.y - 1, P.w + 2, P.h + 2, px(14), c.line);
		roundRect(gr, P.x, P.y, P.w, P.h, px(13), c.bg);
		gr.SetTextRenderingHint(5);
		txt(gr, YOU_LOVE, f.title, c.text, P.x + gu(3), P.y + gu(2), P.w - gu(12), gu(4));
		const intro = 'These artists get a banner of their own in the Playlist. Releases on these labels and series get the logo and a marked header. '
			+ 'Logos that are free to use (CC0 or public domain) come from Wikipedia by themselves. Any other logo needs you: add a picture from this computer or a link to one.';
		const iw = P.w - gu(12), ih = Math.ceil(gr.MeasureString(intro, f.small, 0, 0, iw, 1000, 0).Height);
		gr.GdiDrawText(intro, f.small, c.dim, P.x + gu(3), P.y + gu(6), iw, ih + px(4), 0x10 | DT.noprefix);
		const xr = { x: P.x + P.w - gu(6), y: P.y + gu(2), w: gu(4), h: gu(4) };
		roundRect(gr, xr.x, xr.y, xr.w, xr.h, px(8), this.hot === 'close' ? c.hover : c.bg);
		txt(gr, '\uE711', f.icon, c.text, xr.x, xr.y, xr.w, xr.h, DT.center | DT_LINE);
		this.hit('close', xr, { run: () => this.hide(), tip: 'Close (Esc)' });

		const top = P.y + gu(7) + ih + gu(1), footH = gu(7);
		this.listR = { x: P.x + gu(3), y: top, w: P.w - gu(6), h: P.y + P.h - footH - top };
		const fy = P.y + P.h - footH + gu(2);
		gr.FillSolidRect(P.x + gu(3), fy - gu(1.5), P.w - gu(6), 1, c.line);
		if (this.picking) {
			this.paintPicker(gr);
			const e = this.picking.entry;
			let px0 = P.x + gu(3);
			px0 += this.button(gr, 'back', '\u2190  Back', px0, fy, { run: () => { this.picking = null; this.scroll = 0; this.app.repaint(); }, tip: 'Back to your labels (Esc)' }) + gu(1);
			px0 += this.button(gr, 'own', 'Add my own instead…', px0, fy, { run: () => { this.picking = null; LovedLabels.addOwn(e); }, tip: 'Pick a picture on this computer (a link: the ⋯ menu)' }) + gu(1);
			this.button(gr, 'name', 'Show the name instead', px0, fy, { run: () => { this.picking = null; LovedLabels.update(e, { noLogo: true }); }, tip: 'Set the label name in type, no logo' });
			return;
		}
		this.paintList(gr);

		// footer
		let bx = P.x + gu(3);
		bx += this.button(gr, 'addArtist', '+  Add an artist', bx, fy, { run: () => LovedLabels.add('artist'), tip: 'An artist or group: their releases get a banner in the Playlist' }) + gu(1);
		bx += this.button(gr, 'addLabel', '+  Add a label', bx, fy, { run: () => LovedLabels.add('label'), tip: 'A record label, as Discogs writes it' }) + gu(1);
		bx += this.button(gr, 'addSeries', '+  Add a series', bx, fy, { run: () => LovedLabels.add('series'), tip: 'A series such as Rhino High Fidelity (the DISCOGS_SERIES tag)' }) + gu(1);
		this.button(gr, 'folder', 'Your logo files', P.x + P.w - gu(3), fy, { right: true, tip: 'Open the folder that keeps the logos you added', run: () => {
			if (!utils.IsDirectory(LOGO_DIR)) utils.CreateFolder(LOGO_DIR);
			if (!utils.IsDirectory(OWN_LOGO_DIR)) utils.CreateFolder(OWN_LOGO_DIR);
			utils.Run(OWN_LOGO_DIR);
		} });
	}

	paintList(gr) {
		const c = Theme.c, f = Theme.f, R = this.listR, list = LovedLabels.list();
		const rh = gu(11), gap = gu(1);
		this.contentH = list.length * (rh + gap);
		this.scroll = Math.max(0, Math.min(this.scroll, Math.max(0, this.contentH - R.h)));
		if (!list.length) {
			txt(gr, 'Nothing here yet. Add an artist or a label below, or right-click a release in the Playlist.', f.body, c.dim, R.x, R.y + gu(4), R.w, gu(4), DT.center | DT_LINE);
			return;
		}
		gr.PushClip(R.x, R.y, R.w, R.h);
		list.forEach((e, i) => {
			const y = R.y + i * (rh + gap) - this.scroll;
			if (y + rh < R.y || y > R.y + R.h) return;
			const st = LovedLabels.status(e), id = 'row' + i;
			roundRect(gr, R.x, y, R.w, rh, px(10), this.hot.startsWith(id) ? c.hover : c.raised);
			// the row first: hits are searched last-first, so the buttons drawn below win over it
			this.hit(id, { x: R.x, y, w: R.w, h: rh }, { entry: e });
			// the logo as the Playlist draws it
			const lw = gu(26), plate = { x: R.x + gu(1), y: y + gu(1), w: lw, h: rh - gu(2) };
			roundRect(gr, plate.x, plate.y, plate.w, plate.h, px(8), c.bg);
			const artist = e.kind === 'artist';
			if (artist) txt(gr, '\uEB52', f.iconBig, c.accent, plate.x, plate.y, plate.w, plate.h, DT.center | DT_LINE);
			else LovedLabels.draw(gr, e, plate.x + gu(1.5), plate.y + gu(1.5), plate.w - gu(3), plate.h - gu(3), c.text, 'center');
			// name, kind, where the logo comes from
			const tx = plate.x + lw + gu(2), more = { x: R.x + R.w - gu(5), y: y + Math.floor((rh - gu(3.5)) / 2), w: gu(4), h: gu(3.5) };
			const needs = st.kind === 'needs' || st.kind === 'choose';
			const addLabel = st.kind === 'choose' ? 'Choose logo…' : st.kind === 'own' ? 'Change logo…' : 'Add logo…';
			const aw = artist ? 0 : textW(gr, addLabel, f.small) + gu(3), tw = more.x - aw - gu(2) - tx;
			const dy = artist ? gu(1.25) : 0; // two lines instead of three
			txt(gr, artist ? Names.strip(e.name) : e.name, f.bodyBold, c.text, tx, y + gu(1.5) + dy, tw, gu(3));
			const n = LovedLabels.count(e);
			txt(gr, (artist ? 'Artist' : e.kind === 'series' ? 'Series' + (e.parent ? ` of ${e.parent}` : '') : 'Label') + (n ? `  ·  ${n} ${n === 1 ? 'album' : 'albums'} in your library` : '  ·  none in your library yet'), f.small, c.faint, tx, y + gu(4.5) + dy, tw, gu(2.5));
			if (!artist) gr.GdiDrawText(st.text, f.small, needs ? c.accent : c.dim, tx, y + gu(7), tw, gu(3), 0x8000 | DT.noprefix);
			if (!artist) this.button(gr, id + 'add', addLabel, more.x - gu(1), more.y, { right: true, primary: needs, run: () => (st.kind === 'choose' ? this.pick(e) : LovedLabels.addOwn(e)), tip: st.kind === 'choose' ? 'See the logos side by side and pick one' : 'Pick a picture on this computer (a link: the ⋯ menu)' });
			roundRect(gr, more.x, more.y, more.w, more.h, px(9), this.hot === id + 'more' ? c.hover : c.bg);
			txt(gr, '\u22EF', f.body, c.text, more.x, more.y, more.w, more.h, DT.center | DT_LINE);
			this.hit(id + 'more', more, { run: () => LovedLabels.entryMenu(e, more.x, more.y + more.h), tip: artist ? 'More: about the artist, remove' : 'More: a logo from a link, look again, Wikipedia page, show the name, remove' });
		});
		gr.PopClip();
		if (this.contentH > R.h) { // a thin scroll mark
			const th = Math.max(gu(4), Math.round(R.h * R.h / this.contentH)), ty = R.y + Math.round((R.h - th) * this.scroll / (this.contentH - R.h));
			roundRect(gr, R.x + R.w + px(4), ty, px(4), th, px(2), c.line);
		}
	}

	// ---------------------------------------------------------- input
	hitAt(x, y) {
		for (let i = this.hits.length - 1; i >= 0; i--) {
			const h = this.hits[i];
			if (!inRect(x, y, h.r)) continue;
			if ((h.id.startsWith('row') || h.id.startsWith('cand')) && this.listR && !inRect(x, y, this.listR)) continue;
			if (h.run || h.entry) return h;
		}
		return null;
	}
	move(x, y) {
		this.mouse = { x, y };
		const k = this.hitAt(x, y), id = k ? k.id : '';
		if (id === this.hot) return;
		this.hot = id;
		this.app.tooltip(k && k.tip ? k.tip : '');
		this.app.repaint();
	}
	leave() { this.hot = ''; this.app.repaint(); }
	up(x, y) {
		if (this.panel && !inRect(x, y, this.panel)) { this.hide(); return; }
		const k = this.hitAt(x, y);
		if (k && k.run) k.run();
	}
	rup(x, y) {
		if (this.picking) return true;
		const k = this.hitAt(x, y), m = k && /^row(\d+)/.exec(k.id), e = m && LovedLabels.list()[+m[1]];
		if (e) LovedLabels.entryMenu(e, x, y);
		return true;
	}
	wheel(step) {
		if (!this.listR || !inRect(this.mouse.x, this.mouse.y, this.listR)) return;
		const v = Math.max(0, Math.min(Math.max(0, this.contentH - this.listR.h), this.scroll - step * gu(8)));
		if (v !== this.scroll) { this.scroll = v; this.app.repaint(); }
	}
	key(vkey) { if (vkey === 0x1B) { if (this.picking) { this.picking = null; this.app.repaint(); } else this.hide(); } }
	char() {}
}

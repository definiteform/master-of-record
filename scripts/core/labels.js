'use strict';
// Labels you love, and the hi-res / lossless badges.
//
// Labels you love: your own list, kept in this skin's settings (the skin ships
// with it empty). A series (DISCOGS_SERIES, such as Rhino High Fidelity) is a
// release line, not a label: it is matched by its series tag only, and can name
// the label or company it belongs to, whose logo it then uses. Releases on one of those labels, or in one of those series,
// get the label's logo and a marked header in the Playlist.
// An artist (kind 'artist') has no logo: their releases get a banner of their own in
// the Playlist, and a heart elsewhere.
// Logos: your own logo (a file or link you add in the Labels you love panel,
// kept in "logos\your logos") wins. Otherwise the skin asks Wikipedia once for
// the label's logo, and downloads it only when it is free to use (CC0 or public
// domain); any other logo waits for you to add it. Every logo is turned into a
// see-through shape and drawn in the theme's colours, so it suits light and
// dark themes. No logo: the name is set in type instead.

const LOGO_DIR = MOR.dataDir + 'logos\\';
const OWN_LOGO_DIR = LOGO_DIR + 'your logos\\';
// logos are only ever downloaded from Wikipedia's own picture server
const LOGO_HOST = /^https:\/\/upload\.wikimedia\.org\//i;
const LOGO_UA = 'MasterOfRecord/' + MOR.version + ' (foobar2000 skin; looks up record label logos)';
const LOGO_RETRY_DAYS = 30;
const LABEL_NOISE = /\b(records?|recordings?|label|ltd|inc|gmbh|co)\b/g;

const YOU_LOVE = 'Labels and artists you love';

const LovedLabels = {
	shapes: new Map(),  // slug -> see-through logo shape, or null while missing
	tints: new Map(),   // slug|colour|w|h -> logo drawn in a colour
	colourShapes: new WeakSet(), // shapes that keep their own colours
	memo: new Map(),    // label text -> matching entry or null
	artistMemo: new Map(), // the same for artists
	queue: [], busy: false, counts: null, onChange: null,
	failed: new Map(), pauseUntil: 0, // failed lookups wait; a 429 from Wikipedia pauses every lookup

	list() { return Settings.get('labels.loved') || []; },
	save(list) {
		Settings.set('labels.loved', list);
		this.memo.clear(); this.artistMemo.clear(); this.counts = null;
		if (this.onChange) this.onChange();
	},
	// "Warp Records" and "Warp" are the same label; Discogs adds " (2)" to tell same-named labels apart
	norm(s) {
		return String(s || '').toLowerCase().replace(/\s*\(\d+\)\s*$/, '').replace(/&/g, ' and ')
			.replace(/[^a-z0-9]+/g, ' ').replace(LABEL_NOISE, ' ').replace(/\s+/g, ' ').trim();
	},
	// whose logo an entry shows: a series with an owner uses the owner's logo
	logoOf(entry) {
		if (!entry || entry.isLogo) return entry;
		// a series uses its owner's logo, unless you gave the series a logo of its own
		const owner = entry.kind === 'series' && entry.parent && !this.ownFile(entry.name) ? entry.parent : '';
		return { isLogo: true, name: owner || entry.name, kind: owner ? 'label' : (entry.kind || 'label'), page: entry.page, noLogo: entry.noLogo };
	},
	// "Rhino High Fidelity" part of "Rhino" -> "High Fidelity"
	seriesTag(entry) {
		if (!entry || entry.kind !== 'series' || !entry.parent || this.ownFile(entry.name)) return '';
		const n = entry.name, p = entry.parent;
		return n.toLowerCase().startsWith(p.toLowerCase() + ' ') ? n.slice(p.length + 1) : n;
	},
	slug(name) { return this.norm(name).replace(/ /g, '-') || 'label'; },
	// artists keep every word and every alphabet; accents, case and a leading "The" don't matter
	normArtist(s) {
		const raw = String(s || '').toLowerCase().replace(/\s*\(\d+\)\s*$/, '').trim();
		const n = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^(.+), the$/, '$1').replace(/&/g, ' and ')
			.replace(/['\u2019]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^the (?=.)/, '');
		return n || raw; // a name of signs only ("!!!") stays as it is
	},
	// the loved artist among these names (several joined by \u0003), or null. `ids` are the
	// release's Discogs artist IDs: they tell two artists of the same name apart
	artist(names, ids = '') {
		if (!names || names === '?') return null;
		const key = names + '\u0001' + ids;
		if (this.artistMemo.has(key)) return this.artistMemo.get(key);
		const list = this.list().filter(e => e.kind === 'artist');
		let hit = null;
		if (list.length) {
			const ns = new Set(String(names).split('\u0003').map(v => this.normArtist(v))), is = Names.ids(ids);
			hit = list.find(e => ns.has(this.normArtist(e.name)) && (!e.id || !is.length || is.includes(e.id))) || null;
		}
		if (this.artistMemo.size > 5000) this.artistMemo.clear();
		this.artistMemo.set(key, hit);
		return hit;
	},
	// love an artist, or stop
	toggleArtist(name, ids = '') {
		const e = this.artist(name, ids), is = Names.ids(ids);
		if (e) this.remove(e); else this.add('artist', name, is.length === 1 ? is[0] : '');
	},
	// menu lines for the artists of a release
	artistItems(m, act, names, ids) {
		const ns = String(names || '').split('\u0003').map(s => s.trim()).filter(s => s && s !== '?' && !/^various( artists)?$/i.test(s));
		for (const n of ns) {
			const id = ns.length === 1 ? ids : '';
			m.AppendMenuItem(this.artist(n, id) ? 0x8 : 0, act(() => this.toggleArtist(n, id)), `An artist I love: ${Names.strip(n)}`);
		}
		return ns.length;
	},
	isLoved(name, kind = 'label') { if (kind === 'artist') return !!this.artist(name); const n = this.norm(name); return this.list().some(e => (e.kind || 'label') === kind && this.norm(e.name) === n); },

	// labels and series as the tags hold them (several joined by \u0003 or ", ")
	match(labels, series) {
		const key = (labels || '') + '\u0001' + (series || '');
		if (this.memo.has(key)) return this.memo.get(key);
		const list = this.list();
		let hit = null;
		if (list.length) {
			const ls = new Set(splitLabels(labels).map(v => this.norm(v)));
			const ss = String(series || '').split(/\u0003|\r?\n/).map(v => this.norm(v.replace(/[,;]?\s*#?\d+\s*$/, ''))).filter(Boolean);
			// a series is the more particular match, so it is looked at first
			hit = list.find(e => e.kind === 'series' && ss.some(s => s === this.norm(e.name) || s.startsWith(this.norm(e.name) + ' ')))
				|| list.find(e => (e.kind || 'label') === 'label' && ls.has(this.norm(e.name))) || null;
		}
		if (this.memo.size > 2000) this.memo.clear();
		this.memo.set(key, hit);
		return hit;
	},

	// how many albums of each loved entry the library holds (one pass, kept until the library changes)
	count(entry) {
		if (!this.counts) {
			const t0 = Date.now(), items = fb.GetLibraryItems();
			const vals = fb.TitleFormat('$meta_sep(discogs_label,$char(3))$char(1)$meta_sep(discogs_series,$char(3))$char(1)%album artist%|%album%|%discogs_release_id%$char(1)$meta_sep(album artist,$char(3))$char(1)%discogs_artist_id%$char(1)%album artist%$char(1)' + TAG.YEAR).EvalWithMetadbs(items);
			const sets = new Map();
			for (const v of vals) {
				const p = v.split('\u0001');
				for (const e of [this.match(p[0], p[1]), this.artist(p[3] && p[3] !== '?' ? p[3] : p[5], p[4] === '?' ? '' : p[4])]) {
					if (!e) continue;
					const s = this.countKey(e);
					if (!sets.has(s)) sets.set(s, new Map());
					const y = (/\d{4}/.exec(p[6]) || [''])[0], of = sets.get(s);
					if (!of.get(p[2])) of.set(p[2], y);
				}
			}
			this.counts = new Map([...sets].map(([k, v]) => [k, v.size]));
			this.years = new Map([...sets].map(([k, v]) => [k, [...v.values()].filter(Boolean).map(Number).sort((a, b) => a - b)]));
			log(`labels you love: counted ${items.Count} tracks in ${Date.now() - t0} ms`);
		}
		return this.counts.get(this.countKey(entry)) || 0;
	},
	// the years of those albums: { first, last, decades: [[1990, albums], ...] with no decade left out }
	span(entry) {
		this.count(entry);
		const ys = this.years.get(this.countKey(entry)) || [], decades = [];
		if (!ys.length) return null;
		const at = y => Math.floor(y / 10) * 10, d1 = at(ys[ys.length - 1]), d0 = Math.max(at(ys[0]), d1 - 90);
		for (let d = d0; d <= d1; d += 10) decades.push([d, 0]);
		for (const y of ys) if (y >= d0) decades[(at(y) - d0) / 10][1]++;
		return { first: ys[0], last: ys[ys.length - 1], decades };
	},
	countKey(e) { return e.kind === 'artist' ? 'artist|' + this.normArtist(e.name) + '|' + (e.id || '') : this.slug(e.name); },
	libraryChanged() { this.counts = null; },

	// ------------------------------------------------------------ logos
	// the see-through logo shape, or null (then draw the name); starts a lookup when needed
	logo(entry) {
		entry = this.logoOf(entry);
		if (entry.noLogo || entry.kind === 'artist') return null;
		const s = this.slug(entry.name);
		if (this.shapes.has(s)) return this.shapes.get(s);
		this.shapes.set(s, null);
		const own = this.ownFile(entry.name);
		if (own) { this.loadFile(s, own, false); return null; }
		const done = LOGO_DIR + s + '.png', st = this.state(entry);
		if (st && st.status === 'ok' && utils.IsFile(done)) {
			gdi.LoadImageAsyncV2(0, done).then(img => { if (img) { this.shapes.set(s, img); this.changed(); } }).catch(() => {});
			return null;
		}
		if (st && st.status !== 'ok' && Date.now() - st.at < (st.status === 'none' ? 1 : LOGO_RETRY_DAYS) * 864e5) return null;
		this.lookup(entry);
		return null;
	},

	// what the skin knows about this label's Wikipedia logo (for the same page), or null
	state(entry) {
		entry = this.logoOf(entry);
		const st = (Settings.get('labels.logos') || {})[this.slug(entry.name)];
		return st && st.v === 3 && (st.asked || '') === (entry.page || '') ? st : null;
	},

	// one line for the panel: where the logo comes from, or what is needed
	status(entry) {
		if (entry.kind === 'artist') return { kind: 'name', text: '' };
		entry = this.logoOf(entry);
		if (entry.noLogo) return { kind: 'name', text: 'Shows the name instead of a logo' };
		if (this.ownFile(entry.name)) return { kind: 'own', text: 'Your logo' };
		if (this.queue.some(e => e.name === entry.name) || (this.busy && this.current === entry.name)) return { kind: 'looking', text: 'Looking on Wikipedia…' };
		const st = this.state(entry);
		if (!st && this.failed.has(entry.name)) return { kind: 'looking', text: 'Wikipedia did not answer. Trying again in a few minutes.' };
		if (!st) return { kind: 'looking', text: 'Not looked up yet' };
		if (st.status === 'ok') return { kind: 'wiki', text: `From Wikipedia (${st.page})  ·  ${st.licence || 'free to use'}` };
		if (st.status === 'choose') return { kind: 'choose', text: `Wikipedia has ${st.candidates.length} logos for this ${entry.kind === 'series' ? 'series' : 'label'}. Choose one.` };
		if (st.status === 'unfree') return { kind: 'needs', text: `Wikipedia's logo is not free to use (${st.licence || 'copyrighted'}). Add your own.` };
		return { kind: 'needs', text: 'No free logo found. Add your own, or the name is shown.' };
	},

	ownFile(name) {
		// asked on every paint, so the folder is listed at most every few seconds
		const now = Date.now();
		if (!this.ownList || now - this.ownListAt > 3000) {
			this.ownList = utils.IsDirectory(OWN_LOGO_DIR) ? utils.Glob(OWN_LOGO_DIR + '*.*') : [];
			this.ownListAt = now;
		}
		const n = this.norm(name);
		return this.ownList.find(p => /\.(png|gif|jpe?g|bmp|webp|svg|tiff?)$/i.test(p) && this.norm(p.split('\\').pop().replace(/\.[^.]+$/, '')) === n) || '';
	},

	// forget the logo and look again (after a new page was given, or to refresh)
	refresh(entry) {
		entry = this.logoOf(entry);
		const s = this.slug(entry.name);
		this.failed.delete(entry.name);
		this.queue = this.queue.filter(e => e.name !== entry.name);
		this.shapes.delete(s); this.clearTints(s);
		try { if (utils.IsFile(LOGO_DIR + s + '.png')) utils.RemovePath(LOGO_DIR + s + '.png'); } catch (e) { /* in use */ }
		const all = Object.assign({}, Settings.get('labels.logos') || {}); delete all[s];
		Settings.set('labels.logos', all);
		this.changed();
	},
	clearTints(s) { for (const k of [...this.tints.keys()]) if (k.startsWith(s + '|')) this.tints.delete(k); },
	changed() { if (this.onChange) this.onChange(); },
	note(s, v) { const all = Object.assign({}, Settings.get('labels.logos') || {}); all[s] = Object.assign({ at: Date.now(), v: 3 }, v); Settings.set('labels.logos', all); },

	lookup(entry) {
		if (this.queue.some(e => e.name === entry.name) || this.current === entry.name) return;
		if (Date.now() < (this.failed.get(entry.name) || 0)) return;
		this.queue.push(entry);
		this.pump();
	},
	pump() {
		if (this.busy || !this.queue.length) return;
		const wait = this.pauseUntil - Date.now();
		if (wait > 0) { if (!this.pumpTimer) this.pumpTimer = window.SetTimeout(() => { this.pumpTimer = 0; this.pump(); }, wait + 100); return; }
		this.busy = true;
		const entry = this.queue.shift(), s = this.slug(entry.name), asked = entry.page || '';
		this.current = entry.name;
		this.findLogo(entry).then(found => {
			if (!found) { this.note(s, { status: 'none', asked }); log(`label logo: none on Wikipedia for ${entry.name}`); return null; }
			const cands = found.candidates;
			if (cands.length > 1) { // more than one logo: you choose
				this.note(s, { status: 'choose', asked, page: found.page, candidates: cands });
				log(`label logo: ${entry.name}: ${cands.length} logos on ${found.page}, waiting for you to choose`);
				return null;
			}
			const c = cands[0];
			if (!c.free) { // not CC0 or public domain: never downloaded, you add it
				try { if (utils.IsFile(LOGO_DIR + s + '.png')) utils.RemovePath(LOGO_DIR + s + '.png'); } catch (e) { /* ignore */ }
				this.note(s, { status: 'unfree', asked, page: found.page, file: c.file, licence: c.licence, candidates: cands });
				log(`label logo: ${entry.name}: ${c.file} is ${c.licence}, not downloaded`);
				return null;
			}
			return this.useCandidate(entry, c, found.page, cands);
		}).catch(e => {
			const busyWiki = /\b429\b/.test(e && e.message);
			if (busyWiki) this.pauseUntil = Date.now() + 10 * 60000;
			this.failed.set(entry.name, Date.now() + 10 * 60000); // try again in 10 minutes, not on every redraw
			log(`label logo: lookup failed for ${entry.name}: ${e && e.message}${busyWiki ? ' (Wikipedia asked to slow down: lookups paused for 10 minutes)' : ''}`);
			this.shapes.delete(s);
		}).finally(() => {
			this.busy = false; this.current = '';
			this.changed();
			window.SetTimeout(() => this.pump(), 1500); // one question at a time, gently
		});
	},

	// Use one of Wikipedia's logos. A free one (CC0 or public domain) becomes the
	// label's logo; any other one, picked by you, is saved as your own logo.
	useCandidate(entry, c, page, cands) {
		const s = this.slug(entry.name), asked = entry.page || '';
		if (!LOGO_HOST.test(c.url || '')) return Promise.reject(new Error('the logo is not on Wikipedia\'s picture server'));
		if (!utils.IsDirectory(LOGO_DIR)) utils.CreateFolder(LOGO_DIR);
		const opts = { Headers: { 'User-Agent': LOGO_UA }, Timeout: 30000, FollowRedirects: true };
		if (!c.free) {
			if (!utils.IsDirectory(OWN_LOGO_DIR)) utils.CreateFolder(OWN_LOGO_DIR);
			this.removeOwn(entry, true);
			const dest = OWN_LOGO_DIR + entry.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() + '.png';
			return http.DownloadAsync(c.url, dest, opts).Result.then(() => {
				this.note(s, { status: 'unfree', asked, page, file: c.file, licence: c.licence, candidates: cands, chosen: c.file });
				this.ownList = null; this.shapes.delete(s); this.clearTints(s); this.changed();
				log(`label logo: ${entry.name}: you chose ${c.file} (${c.licence}), saved as your logo`);
			});
		}
		const tmp = LOGO_DIR + s + '.download';
		return http.DownloadAsync(c.url, tmp, opts).Result
			.then(() => this.loadFile(s, tmp, true))
			.then(ok => {
				if (!ok) return;
				this.note(s, { status: 'ok', asked, page, file: c.file, licence: c.licence, candidates: cands });
				log(`label logo: ${entry.name} from ${c.file} (${c.licence})`);
			});
	},

	// pick one of the logos Wikipedia offered (from the panel)
	choose(entry, c) {
		entry = this.logoOf(entry);
		const st = this.state(entry) || {};
		if (c.free) this.removeOwn(entry, true);
		return this.useCandidate(entry, c, st.page, st.candidates || [c])
			.catch(e => fb.ShowPopupMessage(`The logo could not be downloaded:\n${e && e.message}`, YOU_LOVE))
			.finally(() => this.changed());
	},

	wiki(params) {
		const q = Object.entries(Object.assign({ action: 'query', format: 'json', formatversion: 2, redirects: 1 }, params))
			.map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
		return http.RequestAsync('https://en.wikipedia.org/w/api.php?' + q, { Headers: { 'User-Agent': LOGO_UA }, Timeout: 20000 }).Result
			.then(r => { if (r.Status !== 200) throw new Error('Wikipedia answered ' + r.Status); return JSON.parse(r.Body); });
	},

	// the Wikipedia page of the label (or the page you named), then its logo file
	async findLogo(entry) {
		const want = this.norm(entry.name);
		let title = entry.page;
		if (!title) {
			const res = await this.wiki({ list: 'search', srlimit: 8, srsearch: entry.name + (entry.kind === 'series' ? '' : ' record label') });
			const company = t => this.norm(t.replace(/\s*\([^)]*\)\s*$/, '')).replace(/\b(entertainment|music group|group|company|music)\b/g, ' ').replace(/\s+/g, ' ').trim();
			const hit = ((res.query && res.query.search) || []).find(r => this.norm(r.title.replace(/\s*\([^)]*\)\s*$/, '')) === want || company(r.title) === company(entry.name));
			if (!hit) { log(`label logo: no Wikipedia page named like ${entry.name}`); return null; }
			title = hit.title;
		}
		const pg = await this.wiki({ prop: 'images', imlimit: 200, titles: title });
		const page = pg.query && pg.query.pages && pg.query.pages[0];
		if (!page || page.missing) { log(`label logo: no Wikipedia page ${title}`); return null; }
		const words = this.norm(title).split(' ').concat(want.split(' ')).filter(w => w.length > 2);
		// logo files on the page, without Wikipedia's own icons; ones named like the label first
		const META = /^File:(commons|wiki|wiktionary|symbol|oojs|ambox|question|folder|portal|crystal|nuvola|edit|text document|disambig|increase|decrease|steady|red pog|flag of|p vip|people icon|office-book)/i;
		const logos = (page.images || []).map(i => i.title).filter(t => /logo/i.test(t) && !META.test(t));
		const named = logos.filter(t => words.some(w => this.norm(t).includes(w)));
		const files = (named.length ? named : logos).slice(0, 8);
		if (!files.length) { log(`label logo: no logo file on ${title} (${(page.images || []).length} pictures)`); return null; }
		const ii = await this.wiki({ prop: 'imageinfo', iiprop: 'url|mime|extmetadata', iiextmetadatafilter: 'License|LicenseShortName|NonFree', iiurlwidth: 900, titles: files.join('|') });
		const candidates = (ii.query.pages || []).filter(p => p.imageinfo && p.imageinfo[0]).map(p => {
			const info = p.imageinfo[0], meta = info.extmetadata || {}, val = k => (meta[k] && String(meta[k].value)) || '';
			// free to download only when the file page says CC0 or public domain
			const free = val('NonFree') !== 'true' && (/^(cc0|pd)\b/i.test(val('License')) || /^(public domain|cc0)/i.test(val('LicenseShortName')));
			return { file: p.title.replace(/^File:/, ''), url: info.thumburl || info.url, licence: val('LicenseShortName') || val('License') || 'unknown licence', free };
		}).filter(c => LOGO_HOST.test(c.url || '')).sort((a, b) => (b.free - a.free) || ((/\.svg$/i.test(b.file) ? 1 : 0) - (/\.svg$/i.test(a.file) ? 1 : 0)));
		if (!candidates.length) return null;
		return { page: title, candidates };
	},

	// load a picture, turn it into a see-through shape, keep it (and save it when downloaded)
	loadFile(s, path, downloaded) {
		return gdi.LoadImageAsyncV2(0, path).then(img => {
			const shape = img ? this.toShape(img) : null;
			if (downloaded) {
				if (shape) shape.SaveAs(LOGO_DIR + s + '.png');
				try { utils.RemovePath(path); } catch (e) { /* ignore */ }
			}
			if (!shape) { log('label logo: a saved logo could not be read'); return false; }
			this.shapes.set(s, shape); this.clearTints(s); this.changed();
			return true;
		});
	},

	// The ink of a logo becomes the shape: dark marks on a light or see-through
	// background, light marks on a see-through one, or anything that differs
	// from the background colour. Inner cut-outs (white letters on a red oval)
	// stay open, so the theme shows through them.
	toShape(img) {
		const t0 = Date.now();
		// judged on the original: a shrunken copy gains soft see-through edges
		const see = img.HasTransparency();
		const k = Math.min(1, 900 / img.Width, 300 / img.Height);
		if (k < 1) img = img.Resize(Math.max(1, Math.round(img.Width * k)), Math.max(1, Math.round(img.Height * k)), 7);
		const W = img.Width, H = img.Height, p = img.GetPixelData('bgra32');
		if (!p || !W || !H) return null;
		const n = W * H, ink = new Float32Array(n);
		let bgc = null; // the plain background taken out, if any
		const lum = i => (0.0722 * p[i] + 0.7152 * p[i + 1] + 0.2126 * p[i + 2]) / 255;
		if (see) {
			let sum = 0, wsum = 0;
			for (let i = 0; i < n; i++) { const a = p[i * 4 + 3] / 255; if (a > 0.5) { sum += lum(i * 4) * a; wsum += a; } }
			const lightMarks = wsum > 0 && sum / wsum > 0.78;
			for (let i = 0; i < n; i++) { const l = lum(i * 4); ink[i] = p[i * 4 + 3] / 255 * (lightMarks ? l : 1 - l); }
		} else {
			// the background, read a little in from the corners: a shrunken picture's very edge is blurred
			const ix = Math.min(3, W - 1), iy = Math.min(3, H - 1), corners = [iy * W + ix, iy * W + W - 1 - ix, (H - 1 - iy) * W + ix, (H - 1 - iy) * W + W - 1 - ix].map(i => i * 4), bg = [0, 1, 2].map(c => corners.reduce((s, i) => s + p[i + c], 0) / 4);
			bgc = bg;
			for (let i = 0; i < n; i++) {
				const j = i * 4, d = Math.abs(p[j] - bg[0]) * 0.0722 + Math.abs(p[j + 1] - bg[1]) * 0.7152 + Math.abs(p[j + 2] - bg[2]) * 0.2126;
				const dc = Math.max(Math.abs(p[j] - bg[0]), Math.abs(p[j + 1] - bg[1]), Math.abs(p[j + 2] - bg[2]));
				ink[i] = Math.max(d, dc * 0.6) / 255;
			}
			// the outermost two pixels are blur from shrinking, not part of the logo
			if (k < 1) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < 2 || y < 2 || x >= W - 2 || y >= H - 2) ink[y * W + x] = 0;
		}
		// the strongest ink (ignoring a few stray pixels) becomes fully solid
		const hist = new Uint32Array(256);
		let inked = 0;
		for (let i = 0; i < n; i++) if (ink[i] > 0.04) { hist[Math.min(255, Math.round(ink[i] * 255))]++; inked++; }
		if (inked < 20) return null;
		let acc = 0, top = 255;
		for (let v = 255; v > 0; v--) { acc += hist[v]; if (acc >= inked * 0.02) { top = v; break; } }
		const scale = 255 / Math.max(top, 40);
		// trim the empty edges
		let x0 = W, y0 = H, x1 = -1, y1 = -1;
		const alpha = new Uint8Array(n);
		for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
			const i = y * W + x, a = Math.min(255, Math.round(ink[i] * 255 * scale));
			if (a < 12) continue;
			alpha[i] = a;
			if (a > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
		}
		if (x1 < x0) return null;
		// a logo in colour keeps its colours; a black or white one takes the theme's text colour
		let sat = 0, cnt = 0;
		for (let i = 0; i < n; i++) if (alpha[i] > 200) { const j = i * 4; sat += Math.max(p[j], p[j + 1], p[j + 2]) - Math.min(p[j], p[j + 1], p[j + 2]); cnt++; }
		const colourful = cnt > 0 && sat / cnt / 255 > 0.25;
		const cw = x1 - x0 + 1, ch = y1 - y0 + 1, out = new Uint8Array(cw * ch * 4);
		for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
			const o = (y * cw + x) * 4, i = (y + y0) * W + x + x0;
			out[o + 3] = alpha[i];
			if (colourful) {
				// soft edges were mixed with the background: take that back out
				const a = Math.max(alpha[i], 1) / 255;
				// stored premultiplied (colour scaled by its own alpha), as the picture expects
				for (let c = 0; c < 3; c++) {
					const v = bgc ? Math.max(0, Math.min(255, bgc[c] + (p[i * 4 + c] - bgc[c]) / a)) : p[i * 4 + c];
					out[o + c] = Math.round(v * alpha[i] / 255);
				}
			}
		}
		const shape = gdi.CreateImageFromPixelData(out, cw, ch, 'bgra32');
		if (colourful) this.colourShapes.add(shape);
		log(`label logo: shape ${cw}x${ch} (${see ? 'see-through' : 'solid'} source${colourful ? ', in colour' : ''}) in ${Date.now() - t0} ms`);
		return shape;
	},

	// ------------------------------------------------------------ drawing
	// width / height of the logo as drawn (a name set in type counts as wide)
	aspect(entry) { const sh = this.logo(this.logoOf(entry)); return sh ? sh.Width / Math.max(1, sh.Height) : 6; },

	// the height a logo needs to read well in a box `w` wide: wide logos stay low,
	// square and tall ones grow up to `maxH`
	fitHeight(entry, w, minH, maxH) { return Math.round(Math.max(minH, Math.min(maxH, w / this.aspect(entry)))); },

	// draws the logo (or the name) inside the box; returns the width used
	draw(gr, entry, x, y, maxW, maxH, colour, align = 'left') {
		const shape = this.logo(this.logoOf(entry));
		if (!shape) {
			// no logo yet: the name set as a wordmark. A long name of several words is
			// stacked on two lines, so it can be set as large as a short one.
			const sp = t => t.toUpperCase().split('').join('\u200A');
			const fontAt = size => gdi.Font(Theme.f.bodyBold.Name, size, Theme.f.bodyBold.Style);
			const fit = (lines, start) => {
				let size = start, font, w;
				for (;;) {
					font = fontAt(size);
					w = Math.max(...lines.map(l => textW(gr, l, font)));
					if (w <= maxW || size <= px(8)) break;
					size = Math.max(px(8), Math.floor(size * maxW / w));
				}
				return { lines, size, font, w: Math.min(maxW, w) };
			};
			let best = fit([sp(entry.name)], Math.max(px(9), Math.min(Math.round(maxH * 0.5), px(22))));
			const words = entry.name.trim().split(/\s+/);
			if (words.length > 1) {
				let two = null;
				for (let i = 1; i < words.length; i++) {
					const t = fit([sp(words.slice(0, i).join(' ')), sp(words.slice(i).join(' '))], Math.max(px(9), Math.min(Math.floor(maxH * 0.42), px(20))));
					if (!two || t.size > two.size || (t.size === two.size && t.w < two.w)) two = t;
				}
				if (two.size > best.size * 1.15) best = two;
			}
			const lh = best.lines.length > 1 ? Math.round(best.size * 1.08) : maxH;
			const top = y + Math.floor((maxH - lh * best.lines.length) / 2);
			best.lines.forEach((l, i) => {
				const lw = Math.min(maxW, textW(gr, l, best.font));
				const dx = align === 'right' ? x + maxW - lw : align === 'center' ? x + Math.floor((maxW - lw) / 2) : x;
				txt(gr, l, best.font, colour, dx, top + i * lh, lw + px(2), lh);
			});
			return best.w;
		}
		const k = Math.min(maxW / shape.Width, maxH / shape.Height);
		const w = Math.max(1, Math.round(shape.Width * k)), h = Math.max(1, Math.round(shape.Height * k));
		const key = this.slug(this.logoOf(entry).name) + '|' + colour + '|' + w + '|' + h;
		let img = this.tints.get(key);
		if (!img) {
			if (this.tints.size > 120) this.tints.clear();
			img = this.colourShapes.has(shape) ? shape.Resize(w, h, 7) : shape.Resize(w, h, 7).CreateShapeMask(colour);
			this.tints.set(key, img);
		}
		const dx = align === 'right' ? x + maxW - w : align === 'center' ? x + Math.floor((maxW - w) / 2) : x;
		gr.DrawImage(img, dx, y + Math.floor((maxH - h) / 2), w, h, 0, 0, w, h);
		return w;
	},

	// ------------------------------------------------------------ your list
	add(kind, name, id) {
		let v = name;
		if (!v) {
			try { v = utils.InputBox(window.ID, kind === 'artist' ? 'Name of the artist or group (for example The Clash):' : kind === 'series' ? 'Name of the series, as Discogs writes it (for example Rhino High Fidelity):' : 'Name of the label, as Discogs writes it (for example Warp Records):', YOU_LOVE, '', true); } catch (e) { return; }
		}
		v = String(v || '').trim();
		if (!v || this.isLoved(v, kind)) return;
		const e = { name: v, kind };
		if (kind === 'artist' && id) e.id = id;
		if (kind === 'series') {
			const owner = this.askOwner(v, v.split(' ')[0]);
			if (owner === null) return;
			if (owner) e.parent = owner;
		}
		this.save(this.list().concat([e]));
	},
	// the label or company a series belongs to ('' for none, null when cancelled)
	askOwner(name, def) {
		try { return String(utils.InputBox(window.ID, `Which label or company is ${name} a series of? Its logo is shown for the series. Leave empty for none.`, YOU_LOVE, def || '', true) || '').trim(); } catch (e) { return null; }
	},
	// your own logo, from a picture on this computer or a link; kept in "logos\your logos"
	// link = false: pick a picture with the Windows file picker; true: paste a link
	addOwn(entry, link = false) {
		// a logo you add for a series belongs to the series (it then replaces the owner's)
		entry = entry.kind === 'series' && !entry.isLogo ? { isLogo: true, name: entry.name, kind: 'series', page: entry.page } : this.logoOf(entry);
		let v = '';
		if (link) {
			try { const clip = String(utils.GetClipboardText() || '').trim(); if (/^https?:\/\/\S+$/i.test(clip)) v = clip; } catch (e) { /* no text */ }
			try { v = utils.InputBox(window.ID, `Logo for ${entry.name}: paste a link to a picture (PNG, SVG, GIF, JPG). A logo on a see-through or plain background works best; a plain background is taken out.`, YOU_LOVE, v, true); } catch (e) { return; }
		} else {
			try {
				v = utils.FilePicker(`Logo for ${entry.name}`, '', 'Pictures (*.png;*.svg;*.jpg;*.jpeg;*.gif;*.webp;*.bmp;*.tif;*.tiff)|*.png;*.svg;*.jpg;*.jpeg;*.gif;*.webp;*.bmp;*.tif;*.tiff|All files (*.*)|*.*', 0, window.ID);
			} catch (e) { log('label logo: file picker failed: ' + e.message); return; }
		}
		v = String(v || '').trim().replace(/^"|"$/g, '');
		if (!v) return;
		if (!utils.IsDirectory(LOGO_DIR)) utils.CreateFolder(LOGO_DIR);
		if (!utils.IsDirectory(OWN_LOGO_DIR)) utils.CreateFolder(OWN_LOGO_DIR);
		const ext = ((/\.(png|gif|jpe?g|bmp|webp|svg|tiff?)(?:[?#].*)?$/i.exec(v) || [])[1] || 'png').toLowerCase();
		const safe = entry.name.replace(/[\\/:*?"<>|]+/g, ' ').trim();
		this.removeOwn(entry, true);
		const dest = OWN_LOGO_DIR + safe + '.' + ext;
		const done = () => { this.ownList = null; this.shapes.delete(this.slug(entry.name)); this.clearTints(this.slug(entry.name)); this.changed(); };
		if (/^https?:\/\//i.test(v)) {
			http.DownloadAsync(v, dest, { Headers: { 'User-Agent': LOGO_UA }, Timeout: 30000, FollowRedirects: true }).Result
				.then(() => { log(`label logo: your logo for ${entry.name} downloaded`); done(); })
				.catch(e => fb.ShowPopupMessage(`The logo could not be downloaded:\n${e && e.message}`, YOU_LOVE));
		} else if (utils.IsFile(v)) {
			try { utils.CopyFile(v, dest, true); done(); } catch (e) { fb.ShowPopupMessage(`The logo could not be copied:\n${e.message}`, YOU_LOVE); }
		} else fb.ShowPopupMessage(`No picture found at:\n${v}`, YOU_LOVE);
	},
	removeOwn(entry, quiet) {
		entry = this.logoOf(entry);
		let f;
		for (let i = 0; i < 8 && (f = this.ownFile(entry.name)); i++) { try { utils.RemovePath(f); } catch (e) { break; } this.ownList = null; }
		if (!quiet) { this.shapes.delete(this.slug(entry.name)); this.clearTints(this.slug(entry.name)); this.changed(); }
	},

	remove(entry) { this.save(this.list().filter(e => !(e.name === entry.name && (e.kind || 'label') === (entry.kind || 'label') && (e.id || '') === (entry.id || '')))); },
	update(entry, patch) {
		this.save(this.list().map(e => (e.name === entry.name && e.kind === entry.kind ? Object.assign({}, e, patch) : e)));
		this.refresh(Object.assign({}, entry, patch));
	},

	// the per-label menu, shared by the panel
	entryMenu(e, x, y) {
		const m = new SkinMenu(), acts = [], act = run => { acts.push(run); return acts.length; };
		if (e.kind === 'artist') { // no logo: just the artist
			m.AppendMenuItem(0, act(() => { App.labelsPanel.hide(); showBiography(e.name); }), `About ${Names.strip(e.name)}`);
			m.AppendMenuSeparator();
			m.AppendMenuItem(0, act(() => this.remove(e)), 'Remove from the list');
			m.Track(x, y, id => { if (id > 0 && acts[id - 1]) acts[id - 1](); });
			return;
		}
		m.AppendMenuItem(0, act(() => this.addOwn(e)), 'Your own logo, from this computer…');
		m.AppendMenuItem(0, act(() => this.addOwn(e, true)), 'Your own logo, from a link…');
		if (this.ownFile(e.name)) m.AppendMenuItem(0, act(() => this.removeOwn(e)), 'Remove your logo');
		const st = this.state(e);
		if (st && st.candidates && st.candidates.length > 1) m.AppendMenuItem(0, act(() => { App.labels(); App.labelsPanel.pick(e); }), `Choose from Wikipedia's ${st.candidates.length} logos…`);
		m.AppendMenuItem(0, act(() => this.refresh(e)), 'Look on Wikipedia again');
		m.AppendMenuItem(0, act(() => {
			let v;
			try { v = utils.InputBox(window.ID, `Look for the logo of ${e.name} on this Wikipedia page (leave empty to let the skin search):`, YOU_LOVE, e.page || '', true); } catch (er) { return; }
			this.update(e, { page: String(v || '').trim() || undefined });
		}), 'Wikipedia page to look on…');
		if (e.kind === 'series') m.AppendMenuItem(0, act(() => { const o = this.askOwner(e.name, e.parent || e.name.split(' ')[0]); if (o !== null) this.update(e, { parent: o || undefined }); }), e.parent ? `Series of ${e.parent} (change)…` : 'Series of which label…');
		m.AppendMenuItem(e.noLogo ? 0x8 : 0, act(() => this.update(e, { noLogo: !e.noLogo || undefined })), 'Show the name instead of a logo');
		m.AppendMenuSeparator();
		m.AppendMenuItem(0, act(() => this.remove(e)), 'Remove from the list');
		m.Track(x, y, id => { if (id > 0 && acts[id - 1]) acts[id - 1](); });
	},
};

// ------------------------------------------------------------------ audio quality
// 'hires' (lossless above CD: more than 16 bits or 48 kHz, or DSD), 'lossless', or ''
const TF_QUALITY = '$info(encoding)$char(2)$info(bitspersample)$char(2)$info(samplerate)$char(2)%codec%';
function audioQuality(v) {
	const [enc, bits, rate, codec] = String(v || '').split('\u0002');
	if (/^(dsd|dst)/i.test(codec || '')) return 'hires';
	if (enc !== 'lossless') return '';
	return (parseInt(bits, 10) || 0) > 16 || (parseInt(rate, 10) || 0) > 48000 ? 'hires' : 'lossless';
}
// one badge for many tracks: hi-res when any is, lossless when all are
function mergeQuality(a, b) { return a === 'hires' || b === 'hires' ? 'hires' : a === 'lossless' && b === 'lossless' ? 'lossless' : ''; }

const QUALITY_TIP = { hires: 'Hi-res: lossless, better than CD (more than 16 bits or 48 kHz)', lossless: 'Lossless: CD quality or the same as the source, nothing thrown away' };
const BADGE_H = () => px(22);

// The marks, shipped with the skin (both public domain, from Wikimedia Commons):
// images\hi-res-audio.png is the Hi-Res Audio logo, drawn as it is.
// images\flac.png gives the level-meter bars of the FLAC logo; "lossless" is set
// beside them (Inter Bold, lowercase) in the theme's text colour.
const QualityMarks = {
	src: null, cache: new Map(),
	load() {
		if (this.src) return this.src;
		const dir = ROOT + '..\\images\\', img = f => { try { return utils.IsFile(dir + f) ? gdi.Image(dir + f) : null; } catch (e) { return null; } };
		const flac = img('flac.png');
		this.src = { hires: img('hi-res-audio.png'), meter: flac ? flac.Clone(0, 0, Math.round(flac.Width * 0.197), flac.Height) : null };
		return this.src;
	},
	// a picture resized once per height and kept
	sized(kind, h) {
		const key = kind + h;
		if (!this.cache.has(key)) {
			const im = this.load()[kind];
			this.cache.set(key, im ? im.Resize(Math.max(1, Math.round(im.Width * h / im.Height)), h, 7) : null);
		}
		return this.cache.get(key);
	},
	font(h) {
		const key = 'font' + h + Theme.f.body.Name;
		if (!this.cache.has(key)) this.cache.set(key, Theme.hasInter && Theme.hasInter() ? gdi.Font('Inter', Math.round(h * 0.78), 1) : gdi.Font(Theme.f.bodyBold.Name, Math.round(h * 0.74), 1));
		return this.cache.get(key);
	},
};

function badgeWidth(gr, q, h = BADGE_H()) {
	if (q === 'hires') { const im = QualityMarks.sized('hires', h); return im ? im.Width : h; }
	if (q === 'lossless') { const m = QualityMarks.sized('meter', h); return (m ? m.Width + Math.round(h * 0.18) : 0) + textW(gr, 'lossless', QualityMarks.font(h)); }
	return 0;
}
// Returns its width.
function drawQualityBadge(gr, q, x, y, h = BADGE_H()) {
	if (!q) return 0;
	const c = Theme.c;
	if (q === 'hires') {
		const im = QualityMarks.sized('hires', h);
		if (im) gr.DrawImage(im, x, y, im.Width, im.Height, 0, 0, im.Width, im.Height);
		else txt(gr, 'HI-RES', QualityMarks.font(h), c.accent, x, y, h * 3, h);
		return badgeWidth(gr, q, h);
	}
	const m = QualityMarks.sized('meter', h);
	let tx = x;
	if (m) { gr.DrawImage(m, x, y, m.Width, m.Height, 0, 0, m.Width, m.Height); tx += m.Width + Math.round(h * 0.18); }
	const font = QualityMarks.font(h);
	// sit the letters on the bottom of the meter, the way the FLAC logo does
	gr.DrawString('lossless', font, c.text, tx, y + h - Math.ceil(font.Height * 0.98), textW(gr, 'lossless', font) + px(4), font.Height + px(2), 0);
	return badgeWidth(gr, q, h);
}

'use strict';
// Your Discogs collection and wantlist. The skin reads them straight from Discogs with
// your username: a public collection needs nothing more; a private one needs a personal
// access token you make on discogs.com and paste in Settings. The token stays in its own
// file on this computer, is sent only to Discogs, and is never logged or backed up. The skin saves them to <skin data>\discogs\mor-collection.json,
// with the result of each attempt in mor-collection-status.json. A foo_discogger build that
// saves the same files (foo_discogger-cache\) is still read: the newer copy wins.
// Then "is this release in my collection / on my wantlist" is answered from memory.

const DISCOGS_API = 'https://api.discogs.com/'; // (asked without following redirects: the access token goes nowhere else)
const DISCOGS_UA = 'MasterOfRecord/' + MOR.version + ' (foobar2000 skin; reads a public Discogs collection)';

const DiscogsCollection = {
	DIR: MOR.dataDir + 'discogs\\',                    // the skin's own copy
	DIRS: [MOR.dataDir + 'discogs\\', fb.ProfilePath + 'foo_discogger-cache\\'],
	data: null,        // { user, updated, folders: Map, owned: Map(rid -> [copies]), wanted: Map(rid -> entry), ownedMasters: Map(mid -> [copies]) }
	status: null,      // the last attempt: { ok, at, error, collection, wants }
	statusText: '',    // raw status file, to notice a new attempt
	syncing: false,
	libRids: null,     // Discogs release ids in the Media Library (Set)
	listeners: [],

	file(name) { return this.DIR + name; },
	readAt(dir, name) {
		const p = dir + name;
		try { return utils.IsFile(p) ? utils.ReadTextFile(p, 65001) : ''; } catch (e) { return ''; }
	},
	// the newest of the copies (by the time inside the file)
	read(name) {
		const key = name.includes('status') ? 'at' : 'updated';
		let best = '', bestAt = -1;
		for (const dir of this.DIRS) {
			const t = this.readAt(dir, name);
			if (!t) continue;
			let at = 0;
			try { at = Date.parse(JSON.parse(t)[key]) || 0; } catch (e) { /* unreadable: least preferred */ }
			if (at > bestAt) { best = t; bestAt = at; }
		}
		return best;
	},

	// read both files; returns true when something changed
	load() {
		const st = this.read('mor-collection-status.json');
		if (st && st === this.statusText && this.data) return false;
		this.statusText = st;
		try { this.status = st ? JSON.parse(st) : null; } catch (e) { this.status = null; }
		const raw = this.read('mor-collection.json');
		if (!raw) { this.data = null; this.raw = null; return true; }
		try { this.raw = JSON.parse(raw); } catch (e) { log('Discogs collection file unreadable:', e.message); this.data = null; this.raw = null; return true; }
		this.index();
		return true;
	},

	// Folders whose records are not counted as yours (sold, for sale…): your choice,
	// or, until you choose, the folders whose names say so
	SOLD_NAME: /\b(sold|for sale|selling|to sell|sale|gone|traded|given away)\b/i,
	notOwnedFolders() {
		const v = Settings.get('discogs.notOwnedFolders');
		if (Array.isArray(v)) return new Set(v.map(Number));
		const auto = new Set();
		for (const f of (this.raw && this.raw.folders) || []) if (f.id > 1 && this.SOLD_NAME.test(f.name || '')) auto.add(Number(f.id));
		return auto;
	},
	setNotOwned(ids) { Settings.set('discogs.notOwnedFolders', ids === null ? null : [...ids]); this.index(); this.changed(); },

	// build the lookups from the saved file, leaving out the folders above
	index() {
		const j = this.raw;
		if (!j) { this.data = null; return; }
		try {
			const t0 = Date.now(), skip = this.notOwnedFolders();
			const owned = new Map(), wanted = new Map(), ownedMasters = new Map(), folders = new Map(), counts = new Map();
			for (const f of j.folders || []) folders.set(f.id, f.name);
			const kept = [];
			for (const e of j.collection || []) {
				if (!e.id) continue;
				counts.set(e.folder, (counts.get(e.folder) || 0) + 1);
				if (skip.has(Number(e.folder))) continue;
				kept.push(e);
				const k = String(e.id);
				if (!owned.has(k)) owned.set(k, []);
				owned.get(k).push(e);
				if (e.master) { const m = String(e.master); if (!ownedMasters.has(m)) ownedMasters.set(m, []); ownedMasters.get(m).push(e); }
			}
			for (const e of j.wants || []) if (e.id) wanted.set(String(e.id), e);
			this.data = { user: j.user || '', updated: j.updated || '', folders, owned, wanted, ownedMasters, counts, skip,
				collection: kept, wants: j.wants || [] };
			// foo_discogger knows whose collection this is: fill in the username if you haven't
			if (j.user && /^[\w.\-]{1,40}$/.test(j.user) && !Settings.get('account.discogs')) Settings.set('account.discogs', j.user);
			log(`Discogs collection: ${owned.size} releases, ${wanted.size} wanted${skip.size ? `, ${skip.size} folder(s) not counted` : ''}, read in ${Date.now() - t0} ms`);
		} catch (e) { log('Discogs collection file unreadable:', e.message); this.data = null; }
	},

	start() {
		this.load();
		// once a day, quietly, a little after start-up
		setTimeout(() => { if (this.due()) this.sync(true); }, 20000);
	},
	due() {
		if (!Settings.get('discogs.collectionDaily') || !this.user()) return false;
		const at = this.status && Date.parse(this.status.at);
		return !at || Date.now() - at > 20 * 3600 * 1000;
	},

	TOKEN_FILE: MOR.dataDir + 'discogs\\token.txt',
	token() {
		try { const t = utils.IsFile(this.TOKEN_FILE) ? utils.ReadTextFile(this.TOKEN_FILE, 65001).trim() : ''; return /^[A-Za-z0-9]{20,80}$/.test(t) ? t : ''; } catch (e) { return ''; }
	},
	setToken(t) {
		t = String(t || '').trim();
		if (!t) { try { if (utils.IsFile(this.TOKEN_FILE)) utils.RemovePath(this.TOKEN_FILE); } catch (e) { log('token not removed:', e.message); } return true; }
		if (!/^[A-Za-z0-9]{20,80}$/.test(t)) return false;
		if (!utils.IsDirectory(this.DIR)) utils.CreateFolder(this.DIR);
		return utils.WriteTextFile(this.TOKEN_FILE, t, false, 65001);
	},

	user() { const u = Settings.get('account.discogs'); return u && /^[\w.\-]{1,40}$/.test(u) ? u : ''; },

	// read a fresh copy from Discogs: folders, then every page of the collection and the wantlist
	sync(quiet = false) {
		if (this.syncing) return true;
		const user = this.user();
		if (!user) {
			if (!quiet) fb.ShowPopupMessage('Put your Discogs username in Settings, Discogs and scrobbling first. Nothing else is needed: no password and no sign-in.', MOR.name);
			return false;
		}
		this.syncing = true; this.progress = ''; this.changed(true);
		const t0 = Date.now();
		this.download(user)
			.then(r => { this.save(r); log(`Discogs collection updated: ${r.collection.length} releases, ${r.wants.length} wanted, in ${Math.round((Date.now() - t0) / 1000)} s`); })
			.catch(e => {
				const msg = (e && e.message) || String(e);
				this.writeStatus({ ok: false, at: new Date().toISOString(), user, error: msg });
				log('Discogs collection update failed:', msg);
				if (!quiet) fb.ShowPopupMessage('Your Discogs collection could not be updated:\n' + msg, MOR.name);
			})
			.finally(() => { this.syncing = false; this.progress = ''; this.statusText = ''; this.load(); this.libRids = null; this.changed(); });
		return true;
	},

	// one Discogs request. Discogs allows 25 a minute without a token and 60 with one,
	// so they go 2.5 s or 1.1 s apart
	lastCall: 0,
	async get(path) {
		const tok = this.token(), headers = { 'User-Agent': DISCOGS_UA };
		if (tok) headers.Authorization = 'Discogs token=' + tok;
		for (let attempt = 0; attempt < 3; attempt++) {
			const wait = this.lastCall + (tok ? 1100 : 2500) - Date.now();
			if (wait > 0) await new Promise(r => setTimeout(r, wait));
			this.lastCall = Date.now();
			const r = await http.RequestAsync(DISCOGS_API + path, { Headers: headers, Timeout: 30000, FollowRedirects: false }).Result;
			if (r.Status === 200) return JSON.parse(r.Body);
			if (r.Status === 429) { await new Promise(res => setTimeout(res, 61000)); continue; }
			if (r.Status === 404) throw new Error('Discogs has no user by that name. Check the username in Settings.');
			if (r.Status === 401 && tok) throw new Error('Discogs did not accept your access token. Make a new one on discogs.com (Settings, Developers) and paste it again in Settings, Discogs and scrobbling.');
			if (r.Status === 401 || r.Status === 403) throw new Error(tok ? 'Discogs says this collection is private and the access token belongs to someone else. Check the username, or paste your own token.'
				: 'Your Discogs collection is private. Paste a Discogs access token in Settings, Discogs and scrobbling (Access token), or make your collection public on discogs.com (Settings, Privacy).');
			throw new Error('Discogs answered ' + r.Status + '. Try again later.');
		}
		throw new Error('Discogs is busy. Try again in a few minutes.');
	},

	async pages(path, key, label) {
		const out = [];
		for (let page = 1, pages = 1; page <= pages && page <= 1000; page++) {
			const j = await this.get(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
			pages = (j.pagination && j.pagination.pages) || 1;
			for (const it of j[key] || []) out.push(this.entry(it));
			this.progress = `${label} ${page} of ${pages}`; this.changed(true);
		}
		return out;
	},

	async download(user) {
		const u = encodeURIComponent(user);
		let folders = [];
		try { folders = ((await this.get(`users/${u}/collection/folders`)).folders || []).map(f => ({ id: f.id, name: f.name })); } catch (e) { if (/private|no user/.test(e.message)) throw e; }
		const collection = await this.pages(`users/${u}/collection/folders/0/releases?sort=added&sort_order=desc`, 'releases', 'Collection page');
		const wants = await this.pages(`users/${u}/wants?sort=added&sort_order=desc`, 'wants', 'Wantlist page');
		return { version: 1, user, updated: new Date().toISOString(), source: 'skin', folders, collection, wants };
	},

	// the same shape foo_discogger's collection export writes
	entry(item) {
		const out = {}, bi = item.basic_information || {};
		const num = (k, as, o = item) => { if (Number.isInteger(o[k])) out[as] = o[k]; };
		const str = (k, as, o = item) => { if (typeof o[k] === 'string' && o[k]) out[as] = o[k]; };
		num('id', 'id'); num('instance_id', 'instance'); num('folder_id', 'folder'); num('rating', 'rating');
		str('date_added', 'added'); str('notes', 'notes');
		num('master_id', 'master', bi); str('title', 'title', bi); num('year', 'year', bi); str('thumb', 'thumb', bi);
		const arts = Array.isArray(bi.artists) ? bi.artists : [];
		let artist = '';
		arts.forEach((a, i) => {
			artist += a.anv || a.name || '';
			if (i + 1 < arts.length) artist += !a.join || a.join === ',' ? ', ' : ` ${a.join} `;
		});
		if (artist) out.artist = artist;
		const l = Array.isArray(bi.labels) && bi.labels[0];
		if (l) { str('name', 'label', l); str('catno', 'catno', l); num('id', 'label_id', l); }
		let fmt = '';
		for (const f of Array.isArray(bi.formats) ? bi.formats : []) {
			if (f.name) fmt += (fmt ? ' + ' : '') + f.name;
			for (const d of Array.isArray(f.descriptions) ? f.descriptions : []) fmt += ', ' + d;
		}
		if (fmt) out.format = fmt;
		// how many records or discs: "5" for a box of five LPs (the box itself is not one)
		const qty = (Array.isArray(bi.formats) ? bi.formats : []).filter(f => !/^(box set|all media)$/i.test(f.name || '')).slice(0, 1).reduce((n, f) => n + (parseInt(f.qty, 10) || 0), 0);
		if (qty > 1 && qty < 1000) out.qty = qty;
		return out;
	},

	save(r) {
		if (!utils.IsDirectory(this.DIR)) utils.CreateFolder(this.DIR);
		if (!utils.WriteTextFile(this.file('mor-collection.json'), JSON.stringify(r), false, 65001)) throw new Error('could not save the collection in ' + this.DIR);
		this.writeStatus({ ok: true, at: r.updated, user: r.user, collection: r.collection.length, wants: r.wants.length });
	},
	writeStatus(st) {
		try { if (!utils.IsDirectory(this.DIR)) utils.CreateFolder(this.DIR); utils.WriteTextFile(this.file('mor-collection-status.json'), JSON.stringify(st), false, 65001); } catch (e) { log('collection status not saved:', e.message); }
	},

	onChange(fn) { this.listeners.push(fn); },
	// busy: only how far an update has got, not what is in the collection
	changed(busy = false) { for (const fn of this.listeners) { try { fn(busy); } catch (e) { log('collection listener:', e.message); } } },
	libraryChanged() { this.libRids = null; },

	// what you have on Discogs for a release id (and its master)
	owned(rid) { return (this.data && rid && this.data.owned.get(String(rid))) || null; },
	wanted(rid) { return (this.data && rid && this.data.wanted.get(String(rid))) || null; },
	otherPressings(mid, rid) {
		if (!this.data || !mid) return [];
		return (this.data.ownedMasters.get(String(mid)) || []).filter(e => String(e.id) !== String(rid));
	},
	// the rest of your shelf beside a release: other records by its artist that you own or
	// want, or, when there are none, by its label. Yours: one entry per album (pressings of
	// one album share a master). Wanted: every pressing, also of an album you own. { name, owned, wanted, list: [entry + mine] } or null
	shelf({ rid, mid, artist, labels }) {
		if (!this.data) return null;
		const num = s => (/\((\d+)\)\s*$/.exec(s) || ['', ''])[1];
		const key = s => LovedLabels.normArtist(s), pick = (name, same) => {
			const seen = new Set(), list = [], owned = new Set(), wanted = new Set();
			for (const [from, mine] of [[this.data.collection, true], [this.data.wants, false]]) for (const e of from) {
				if (!e.id || !same(e)) continue;
				(mine ? owned : wanted).add(e.id);
				if (String(e.id) === String(rid) || (mine && mid && String(e.master) === String(mid))) continue;
				const k = mine && e.master ? 'm' + e.master : (mine ? 'r' : 'w') + e.id;
				if (!seen.has(k)) { seen.add(k); list.push(Object.assign({ mine }, e)); }
			}
			return list.length ? { name, owned: owned.size, wanted: wanted.size, list } : null;
		};
		let hit = null;
		if (artist && !/^(various( artists)?|unknown artist)$/i.test(Names.strip(artist))) {
			const k = key(artist), n = num(artist);
			// two artists of one name are told apart by Discogs' number, when both carry one
			const same = s => key(s) === k && !(n && num(s) && num(s) !== n);
			hit = pick(Names.strip(artist), e => !!e.artist && (same(e.artist) || e.artist.split(/, | & | \/ | feat\.? | featuring | with | and /i).some(same)));
		}
		for (const l of hit ? [] : labels || []) {
			const k = LovedLabels.norm(l);
			if (!k || /^(not on label|self[- ]released|no label)/i.test(l)) continue;
			hit = pick(Names.strip(l), e => !!e.label && LovedLabels.norm(e.label) === k);
			if (hit) break;
		}
		return hit;
	},
	// the ones to show in n places: yours first, but up to two wanted ones always get a place
	shelfPick(list, n) {
		const mine = list.filter(e => e.mine), want = list.filter(e => !e.mine);
		const m = Math.min(mine.length, n - Math.min(want.length, n > 3 ? 2 : 1));
		return [...mine.slice(0, m), ...want.slice(0, n - m)];
	},

	// Discogs' small picture of a record in the collection or wantlist, kept on disk; null when there is none
	async thumb(e) {
		const dir = this.DIR + 'covers\\', file = dir + parseInt(e.id, 10) + '.jpg';
		if (!utils.IsFile(file)) {
			if (!Settings.get('discogs.prices') || !/^https:\/\/i\.discogs\.com\//.test(e.thumb || '')) return null;
			for (const p of [this.DIR, dir]) if (!utils.IsDirectory(p)) utils.CreateFolder(p);
			await http.DownloadAsync(e.thumb, file, { Headers: { 'User-Agent': DISCOGS_UA }, Timeout: 20000, FollowRedirects: true }).Result;
		}
		const img = await gdi.LoadImageAsyncV2(0, file);
		if (!img && utils.IsFile(file)) utils.RemovePath(file); // not a picture: asked for again another time
		return img;
	},

	folderName(id) { return (this.data && this.data.folders.get(id)) || ''; },

	// Discogs release ids that have files in your library
	inLibrary(rid) {
		if (!this.libRids) {
			this.libRids = new Map(); // release id -> its first track's place in libItems
			try {
				this.libItems = fb.GetLibraryItems();
				fb.TitleFormat('%discogs_release_id%').EvalWithMetadbs(this.libItems).forEach((v, i) => { if (v && v !== '?' && !this.libRids.has(v)) this.libRids.set(v, i); });
			} catch (e) { log('collection: library ids failed:', e.message); }
		}
		return this.libRids.has(String(rid));
	},
	// a track of that release in your library, or null
	libraryTrack(rid) { return this.inLibrary(rid) ? this.libItems[this.libRids.get(String(rid))] : null; },

	// "4 Mar 2021" from Discogs' "2021-03-04T10:22:01-08:00"
	date(v) {
		const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v || '');
		return m ? `${parseInt(m[3], 10)} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][parseInt(m[2], 10) - 1]} ${m[1]}` : '';
	},
	ago(v) {
		const t = Date.parse(v || '');
		if (!t) return '';
		const min = Math.round((Date.now() - t) / 60000);
		return min < 2 ? 'just now' : min < 90 ? `${min} minutes ago` : min < 36 * 60 ? `${Math.round(min / 60)} hours ago` : `${Math.round(min / 1440)} days ago`;
	},
};

// What a release sells for on Discogs: how many copies are for sale and the cheapest, in
// your Discogs currency. Asked for the release shown in Details only, with your access
// token (Discogs answers nobody else), and kept for a day. Switch: 'discogs.prices'.
const DiscogsMarket = {
	FILE: MOR.dataDir + 'discogs\\prices.json', DAY: 24 * 3600 * 1000,
	items: null,       // Map rid -> [asked at, copies for sale, cheapest price, currency]
	waiting: '', timer: 0, saveTimer: 0, notBefore: 0, listeners: [],

	load() {
		if (this.items) return;
		this.items = new Map();
		try {
			const j = utils.IsFile(this.FILE) ? JSON.parse(utils.ReadTextFile(this.FILE, 65001)) : null;
			for (const [k, v] of Object.entries((j && j.items) || {})) if (Array.isArray(v) && this.keep(k, v)) this.items.set(k, v);
		} catch (e) { log('Discogs prices file unreadable:', e.message); }
	},
	// a day; the last answer for a record you watch stays until the next one
	keep(k, v) { return Date.now() - v[0] < this.DAY || !!PriceWatch.get(k); },
	last(rid) { this.load(); const v = this.items.get(String(rid)); return v ? { at: v[0], n: v[1], price: v[2], currency: v[3] } : null; },
	// the currency Discogs answers you in, once it has
	currency() { this.load(); for (const v of this.items.values()) if (v[3]) return v[3]; return ''; },
	// { n, price, currency } as last answered, 'wait' while asking, or null (off, no token, no answer)
	peek(rid) {
		if (!rid || !Settings.get('discogs.prices')) return null;
		this.load();
		const v = this.items.get(String(rid));
		if (v && Date.now() - v[0] < this.DAY) return { n: v[1], price: v[2], currency: v[3] };
		return this.waiting === String(rid) ? 'wait' : null;
	},
	// asks after a short pause, so stepping through tracks asks once, for the last one
	ask(rid) {
		rid = String(rid || '');
		if (this.timer) { clearTimeout(this.timer); this.timer = 0; }
		this.waiting = '';
		if (!/^\d+$/.test(rid) || !Settings.get('discogs.prices') || this.peek(rid) || Date.now() < this.notBefore || !DiscogsCollection.token()) return;
		this.waiting = rid;
		this.timer = setTimeout(() => { this.timer = 0; this.fetch(rid); }, 700);
	},
	async fetch(rid) {
		const t0 = Date.now();
		try {
			if (!await this.query(rid, () => this.waiting === rid)) return;
			if (!this.told) { this.told = true; log(`Discogs prices: first answer in ${Date.now() - t0} ms`); }
		} catch (e) { this.failed(e); }
		if (this.waiting === rid) this.waiting = '';
		for (const fn of this.listeners) try { fn(rid); } catch (e) { log('prices listener:', e.message); }
	},
	// asks now, in turn with the skin's other questions; false when no longer wanted
	async query(rid, wanted) {
		const C = DiscogsCollection;
		for (let wait; (wait = C.lastCall + 1100 - Date.now()) > 0;) await new Promise(r => setTimeout(r, wait));
		if (wanted && !wanted()) return false;
		C.lastCall = Date.now();
		const r = await http.RequestAsync(DISCOGS_API + 'marketplace/stats/' + rid, { Headers: { 'User-Agent': DISCOGS_UA, Authorization: 'Discogs token=' + C.token() }, Timeout: 15000, FollowRedirects: false }).Result;
		if (r.Status !== 200 && r.Status !== 404) throw new Error('Discogs answered ' + r.Status);
		this.items.set(rid, this.read(r.Status === 200 ? JSON.parse(r.Body) : {}));
		this.save();
		return true;
	},
	failed(e) {
		this.notBefore = Date.now() + 10 * 60 * 1000; // a pause, rather than asking again for every track
		log('Discogs prices failed, trying again in 10 minutes:', (e && e.message) || String(e));
	},
	read(j) {
		const p = j.lowest_price, n = parseInt(j.num_for_sale, 10) || 0;
		return [Date.now(), n, n && p && Number(p.value) > 0 ? Number(p.value) : 0, (p && String(p.currency || '')) || ''];
	},
	save() {
		if (this.saveTimer) return;
		this.saveTimer = setTimeout(() => {
			this.saveTimer = 0;
			try {
				if (!utils.IsDirectory(DiscogsCollection.DIR)) utils.CreateFolder(DiscogsCollection.DIR);
				utils.WriteTextFile(this.FILE, JSON.stringify({ version: 1, items: Object.fromEntries([...this.items].filter(([k, v]) => this.keep(k, v))) }), false, 65001);
			} catch (e) { log('Discogs prices not saved:', e.message); }
		}, 3000);
	},
	SIGNS: { USD: '$', GBP: '\u00A3', EUR: '\u20AC', JPY: '\u00A5', CAD: 'CA$', AUD: 'A$', NZD: 'NZ$', MXN: 'MX$', BRL: 'R$', CHF: 'CHF ', SEK: 'SEK ', DKK: 'DKK ', ZAR: 'ZAR ' },
	sign(cur = this.currency()) { return this.SIGNS[cur] || (cur ? cur + ' ' : ''); },
	money(v, cur) {
		const [whole, part] = v.toFixed(cur === 'JPY' ? 0 : 2).split('.');
		return this.sign(cur || '') + Number(whole).toLocaleString() + (part ? '.' + part : '');
	},
};

// ---------------------------------------------------------------- how a pressing was made
// Runout markings, barcodes, codes and the companies behind a release, from Discogs. It
// needs the access token (Discogs answers nobody without one). Asked once per release,
// kept in discogs\pressings.json for a month; nothing is written to your music files.
// Switch: 'discogs.pressing'.
const DiscogsPressing = {
	FILE: MOR.dataDir + 'discogs\\pressings.json', KEEP: 30 * 24 * 3600 * 1000,
	items: null,       // Map rid -> { at, ids: [[type, description, value]], made: [[role, name, catno]] }
	waiting: '', timer: 0, saveTimer: 0, notBefore: 0, listeners: [],

	load() {
		if (this.items) return;
		this.items = new Map();
		try {
			const j = utils.IsFile(this.FILE) ? JSON.parse(utils.ReadTextFile(this.FILE, 65001)) : null;
			for (const [k, v] of Object.entries((j && j.items) || {})) if (v && Array.isArray(v.ids) && Array.isArray(v.made)) this.items.set(k, v);
		} catch (e) { log('Discogs pressings file unreadable:', e.message); }
	},
	// the record as last answered (an old one until the new answer is in), 'wait' while asking, or null
	peek(rid) {
		if (!rid || !Settings.get('discogs.pressing')) return null;
		this.load();
		return this.items.get(String(rid)) || (this.waiting === String(rid) ? 'wait' : null);
	},
	ask(rid) {
		rid = String(rid || '');
		if (this.timer) { clearTimeout(this.timer); this.timer = 0; }
		this.waiting = '';
		if (!/^\d+$/.test(rid) || !Settings.get('discogs.pressing') || Date.now() < this.notBefore || !DiscogsCollection.token()) return;
		const v = this.peek(rid);
		if (v && v !== 'wait' && Date.now() - v.at < this.KEEP) return;
		this.waiting = rid;
		this.timer = setTimeout(() => { this.timer = 0; this.fetch(rid); }, 900);
	},
	async fetch(rid) {
		const t0 = Date.now(), C = DiscogsCollection;
		try {
			for (let wait; (wait = C.lastCall + 1100 - Date.now()) > 0;) await new Promise(r => setTimeout(r, wait)); // the prices may have asked meanwhile
			if (this.waiting !== rid) return;
			C.lastCall = Date.now();
			const r = await http.RequestAsync(DISCOGS_API + 'releases/' + rid, { Headers: { 'User-Agent': DISCOGS_UA, Authorization: 'Discogs token=' + C.token() }, Timeout: 15000, FollowRedirects: false }).Result;
			if (r.Status !== 200 && r.Status !== 404) throw new Error('Discogs answered ' + r.Status);
			const j = r.Status === 200 ? JSON.parse(r.Body) : {};
			this.items.set(rid, this.read(j));
			Videos.keep(rid, j); // its videos come with the same answer
			if (!this.told) { this.told = true; log(`Discogs pressings: first answer in ${Date.now() - t0} ms`); }
			this.save();
		} catch (e) {
			this.notBefore = Date.now() + 10 * 60 * 1000;
			log('Discogs pressing failed, trying again in 10 minutes:', (e && e.message) || String(e));
		}
		if (this.waiting === rid) this.waiting = '';
		for (const fn of this.listeners) try { fn(rid); } catch (e) { log('pressings listener:', e.message); }
	},
	read(j) {
		const s = v => String(v === undefined || v === null ? '' : v).trim();
		return { at: Date.now(),
			ids: (Array.isArray(j.identifiers) ? j.identifiers : []).map(i => [s(i.type), s(i.description), s(i.value)]).filter(i => i[2]),
			made: (Array.isArray(j.companies) ? j.companies : []).map(c => [s(c.entity_type_name), s(c.name), s(c.catno)]).filter(c => c[0] && c[1]) };
	},
	save() {
		if (this.saveTimer) return;
		this.saveTimer = setTimeout(() => {
			this.saveTimer = 0;
			try {
				if (!utils.IsDirectory(DiscogsCollection.DIR)) utils.CreateFolder(DiscogsCollection.DIR);
				utils.WriteTextFile(this.FILE, JSON.stringify({ version: 1, items: Object.fromEntries(this.items) }), false, 65001);
			} catch (e) { log('Discogs pressings not saved:', e.message); }
		}, 3000);
	},

	// which disc and side a marking is on, and a short name for it:
	// "Side A runout, etched" -> Side A; "Disc 3, side B" -> Disc 3 B; "CD12" -> CD 12
	place(about) {
		const m = /\bside\s*"?([a-z]{1,2}|\d{1,2})\b/i.exec(about) || /^([a-z]{1,2})[- ]side\b/i.exec(about) || /\b([a-z])[- ]side\b/i.exec(about);
		const k = /\b(disc|disk|record|vinyl|cd|sacd|dvd|lp|blu-ray)\s*#?\s*(\d{1,3})\b/i.exec(about);
		const side = m ? m[1].toUpperCase() : '', disc = k ? parseInt(k[2], 10) : 0;
		const kind = k ? (/^(cd|sacd|dvd|lp)$/i.test(k[1]) ? k[1].toUpperCase() : 'Disc') : '';
		return { side, disc, name: disc ? `${kind} ${disc}${side ? ' ' + side : ''}` : side ? 'Side ' + side : about.split(',')[0].trim() || 'Runout' };
	},
	// the order a record is made in; rights and publishing are kept apart
	STEPS: ['Recorded At', 'Overdubbed At', 'Engineered At', 'Produced At', 'Mixed At', 'Remixed At', 'Edited At', 'Remastered At', 'Mastered At', 'Lacquer Cut At', 'Glass Mastered At', 'Plated At', 'Pressed By', 'Duplicated By', 'Manufactured By', 'Made By', 'Printed By', 'Distributed By'],
	// { steps: [[role, names]], rights: [[role, names]], codes: [[type, values]], barcode: [],
	//   variants: [[{ about, text, side, disc, name }]], count: markings in all }
	view(v) {
		if (v.shown) return v.shown;
		const roles = new Map(), low = r => r.charAt(0) + r.slice(1).toLowerCase();
		for (const [role, name, catno] of v.made) {
			const n = Names.strip(name) + (catno ? ` \u00B7 ${catno}` : '');
			if (!roles.has(role)) roles.set(role, []);
			if (!roles.get(role).includes(n)) roles.get(role).push(n);
		}
		const steps = [], rights = [];
		for (const role of this.STEPS) if (roles.has(role)) { steps.push([low(role), roles.get(role)]); roles.delete(role); }
		for (const [role, names] of roles) rights.push([low(role), names]);
		const variants = new Map(), barcode = [], codes = new Map(), digits = new Set();
		let count = 0;
		for (const [type, about, value] of v.ids) {
			if (/matrix|runout/i.test(type)) {
				const re = /[\s,;:(\[]*\bvari(?:ant|ation)s?\s*#?\s*([0-9]+|[a-z]\b)\s*[)\]:]*/i, m = re.exec(about), k = m ? m[1].toLowerCase() : '1';
				const rest = about.replace(re, ' ').replace(/^[\s,;:]+|[\s,;:]+$/g, '');
				if (!variants.has(k)) variants.set(k, []);
				variants.get(k).push({ about: rest || 'Runout', text: value, ...this.place(rest) });
				count++;
			} else if (/^barcode$/i.test(type)) {
				const d = value.replace(/\D/g, '') || value;
				if (!digits.has(d)) { digits.add(d); barcode.push(value); }
			} else {
				if (!codes.has(type)) codes.set(type, []);
				if (!codes.get(type).includes(value)) codes.get(type).push(value);
			}
		}
		const out = { steps, rights, variants: [...variants.values()], barcode, codes: [...codes], count };
		Object.defineProperty(v, 'shown', { value: out, enumerable: false });
		return out;
	},
};

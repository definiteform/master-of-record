'use strict';
// Your Discogs collection and wantlist. The skin reads them straight from Discogs with
// your username: a public collection needs nothing more; a private one needs a personal
// access token you make on discogs.com and paste in Settings. The token stays in its own
// file on this computer, is sent only to Discogs, and is never logged or backed up. The skin saves them to <skin data>\discogs\mor-collection.json,
// with the result of each attempt in mor-collection-status.json. A foo_discogger build that
// saves the same files (foo_discogger-cache\) is still read: the newer copy wins.
// Then "is this release in my collection / on my wantlist" is answered from memory.

const DISCOGS_API = 'https://api.discogs.com/';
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
			if (!quiet) fb.ShowPopupMessage('Put your Discogs username in Settings, Discogs and Last.fm first. Nothing else is needed: no password and no sign-in.', MOR.name);
			return false;
		}
		this.syncing = true; this.progress = ''; this.changed();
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
			const r = await http.RequestAsync(DISCOGS_API + path, { Headers: headers, Timeout: 30000 }).Result;
			if (r.Status === 200) return JSON.parse(r.Body);
			if (r.Status === 429) { await new Promise(res => setTimeout(res, 61000)); continue; }
			if (r.Status === 404) throw new Error('Discogs has no user by that name. Check the username in Settings.');
			if (r.Status === 401 && tok) throw new Error('Discogs did not accept your access token. Make a new one on discogs.com (Settings, Developers) and paste it again in Settings, Discogs and Last.fm.');
			if (r.Status === 401 || r.Status === 403) throw new Error(tok ? 'Discogs says this collection is private and the access token belongs to someone else. Check the username, or paste your own token.'
				: 'Your Discogs collection is private. Paste a Discogs access token in Settings, Discogs and Last.fm (Access token), or make your collection public on discogs.com (Settings, Privacy).');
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
			this.progress = `${label} ${page} of ${pages}`; this.changed();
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
	changed() { for (const fn of this.listeners) { try { fn(); } catch (e) { log('collection listener:', e.message); } } },
	libraryChanged() { this.libRids = null; },

	// what you have on Discogs for a release id (and its master)
	owned(rid) { return (this.data && rid && this.data.owned.get(String(rid))) || null; },
	wanted(rid) { return (this.data && rid && this.data.wanted.get(String(rid))) || null; },
	otherPressings(mid, rid) {
		if (!this.data || !mid) return [];
		return (this.data.ownedMasters.get(String(mid)) || []).filter(e => String(e.id) !== String(rid));
	},
	folderName(id) { return (this.data && this.data.folders.get(id)) || ''; },

	// Discogs release ids that have files in your library
	inLibrary(rid) {
		if (!this.libRids) {
			this.libRids = new Set();
			try {
				const ids = fb.TitleFormat('%discogs_release_id%').EvalWithMetadbs(fb.GetLibraryItems());
				for (const v of ids) if (v && v !== '?') this.libRids.add(v);
			} catch (e) { log('collection: library ids failed:', e.message); }
		}
		return this.libRids.has(String(rid));
	},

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

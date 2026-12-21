'use strict';
// Your Discogs collection and wantlist. foo_discogger saves them (it holds your
// Discogs sign-in; the skin never sees it) to foo_discogger-cache\mor-collection.json,
// and the result of each attempt to mor-collection-status.json. The skin reads those,
// asks foo_discogger for a fresh copy once a day or when you press Update, and
// answers "is this release in my collection / on my wantlist" from memory.

const DiscogsCollection = {
	DIR: fb.ProfilePath + 'foo_discogger-cache\\',
	data: null,        // { user, updated, folders: Map, owned: Map(rid -> [copies]), wanted: Map(rid -> entry), ownedMasters: Map(mid -> [copies]) }
	status: null,      // the last attempt: { ok, at, error, collection, wants }
	statusText: '',    // raw status file, to notice a new attempt
	syncing: false,
	libRids: null,     // Discogs release ids in the Media Library (Set)
	listeners: [],

	file(name) { return this.DIR + name; },
	read(name) {
		const p = this.file(name);
		try { return utils.IsFile(p) ? utils.ReadTextFile(p, 65001) : ''; } catch (e) { return ''; }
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
		if (!Settings.get('discogs.collectionDaily') || !Discogger.installed()) return false;
		const at = this.status && Date.parse(this.status.at);
		return !at || Date.now() - at > 20 * 3600 * 1000;
	},

	// ask foo_discogger for a fresh copy, then watch for its result
	sync(quiet = false) {
		if (this.syncing) return true;
		const l = fb.GetLibraryItems(), h = (l && l.Count && l[0]) || fb.GetFocusItem() || fb.GetNowPlaying();
		if (!h) { if (!quiet) fb.ShowPopupMessage('Add at least one track to foobar2000 first: foo_discogger\'s commands need one.', MOR.name); return false; }
		if (!Discogger.run(quiet ? 'Utilities/Save collection and wantlist quietly' : 'Utilities/Save collection and wantlist', h)) {
			if (!quiet) fb.ShowPopupMessage('foo_discogger did not start the update. It needs the Master of Record build of foo_discogger.', MOR.name);
			return false;
		}
		this.syncing = true; this.changed();
		const before = this.statusText, t0 = Date.now();
		const poll = () => {
			const st = this.read('mor-collection-status.json');
			if (st && st !== before) { this.syncing = false; this.load(); this.libRids = null; this.changed(); return; }
			if (Date.now() - t0 > 15 * 60 * 1000) { this.syncing = false; this.changed(); return; }
			setTimeout(poll, 1500);
		};
		setTimeout(poll, 1500);
		return true;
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

'use strict';
// The Video screen's matches: which YouTube video goes with a track.
//
// Discogs keeps a list of videos with many of its releases, put there by hand, so that is
// where they are looked for. In this order, until one is found:
//   1. this release, then its other pressings (the Discogs master): a video of this track
//   2. other releases that have this track
//   3. nothing of the track itself: another video of this release, one by the DJ when it is
//      a mix, or one by the track's artist
// Found in the background when a track has played a few seconds, and kept in
// discogs\videos.json. YouTube is asked whether each one can be shown here: one that is
// gone, blocked in your country or only allowed on YouTube itself is never listed.
// It needs the Discogs access token, like the pressing details.

const VIDEO_NOISE = /\b(official|music|video|audio|lyrics?|visuali[sz]er|hd|hq|4k|full|remastered|remaster|original|mix|version|promo|clip|vinyl|vevo|uk|us|\d{4})\b/g;
const VideoMatch = {
	norm(s) {
		return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').replace(/['\u2018\u2019`]/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
	},
	has(text, part) { return !!part && (' ' + text + ' ').includes(' ' + part + ' '); },
	id(uri) { const m = /(?:[?&]v=|youtu\.be\/|\/embed\/|\/shorts\/)([\w-]{11})(?![\w-])/.exec(String(uri || '')); return m ? m[1] : ''; },
	// "Song (Dub Mix) [feat. X]" -> the name, the name without its brackets, and whether those brackets name another version
	title(s) {
		s = String(s || '');
		const base = s.replace(/\s*[([{][^)\]}]*[)\]}]/g, ' ').replace(/\s(?:feat|ft|featuring)\.?\s.*$/i, ' ').trim(), rest = s.slice(base.length);
		return { raw: s.trim().toLowerCase(), full: this.norm(s), base: this.norm(base) || this.norm(s), version: /\b(mix|remix|edit|dub|version|live|demo|instrumental|acoustic|rework|vip|bootleg)\b/i.test(rest) && !/\boriginal (mix|version)\b/i.test(rest) };
	},
	// how a video's name fits a track: 2 this track, 1 another version of it, 0 no.
	// others: the names of the tracks it was listed with, so "Love" is not taken for "Love Me Do"
	fits(name, t, artist, others = []) {
		let v = this.norm(name);
		if (!t.full) return t.raw && String(name).toLowerCase().includes(t.raw) ? 2 : 0; // a title of signs only, "!!!"
		const a = this.norm(artist);
		if (a && v.startsWith(a + ' ')) v = v.slice(a.length + 1); // so a song named after its band is not found in the band's name
		else if (a && v === a) return t.base === a ? 2 : 0;
		if (!this.has(v, t.base)) return a && t.base === a && !v.replace(VIDEO_NOISE, '').trim() ? 2 : 0;
		for (const o of others) if (o.length > t.base.length && o !== t.full && this.has(o, t.base) && this.has(v, o)) return 0;
		// "Low - Slow Down" is by a band called Low, not a song called that
		const cut = /^(.+?)\s+[-\u2013\u2014]\s+(.+)$/.exec(String(name));
		if (cut && a && !this.has(this.norm(name), a) && this.norm(cut[1]) === t.base && this.norm(cut[2]).replace(VIDEO_NOISE, '').trim() && !this.has(this.norm(cut[2]), t.base)) return 0;
		if (this.has(v, t.full)) return 2;
		return t.version ? 1 : 2;
	},
	official(name) { return /\bofficial\b(?!\s*(audio|lyric|visuali))/i.test(name) && !/\b(audio|lyrics?|visuali[sz]er)\b/i.test(name); },
	// the better of several videos of one track comes first
	score(v, secs) {
		const n = v.title;
		let s = v.fit * 40;
		if (this.official(n)) s += 60; else if (/\b(video|clip|promo)\b/i.test(n)) s += 20;
		if (/\b(cover|karaoke|reaction|tutorial|lesson)\b/i.test(n)) s -= 80;
		if (/\bfull (album|lp|ep)\b/i.test(n)) s -= 70;
		if (/\b(live|remix|rework|bootleg|instrumental)\b/i.test(n)) s -= 25;
		if (secs && v.secs) s -= Math.min(30, Math.abs(v.secs - secs) / 6);
		return s;
	},
	various(s) { return /^(various( artists)?|va|v a|unknown artist|unknown|soundtrack)?$/.test(this.norm(s)); },
};

const Videos = {
	FILE: MOR.dataDir + 'discogs\\videos.json', KEEP: 60 * 24 * 3600 * 1000, KEEP_NONE: 7 * 24 * 3600 * 1000, MOST: 4000, MOST_LISTS: 1500,
	tracks: null,     // Map key -> { at, list: [{ id, title, secs, kind, who }] }, the best one first
	lists: null,      // Map 'r123' or 'm123' -> { at, mid, by, names: [track names], videos: [[id, title, secs]] }
	plays: null,      // Map video id -> [when asked, 1 it can be shown here or 0 it can not]
	OK_KEEP: 14 * 24 * 3600 * 1000, NO_KEEP: 60 * 24 * 3600 * 1000,
	picks: null, nots: null, // your own choice for a track, and the ones you said are wrong
	busy: '', next: null, notBefore: 0, problem: '', timer: 0, saveTimer: 0, listeners: [],

	load() {
		if (this.tracks) return;
		this.tracks = new Map(); this.lists = new Map(); this.picks = new Map(); this.nots = new Map(); this.plays = new Map();
		try {
			const j = utils.IsFile(this.FILE) ? JSON.parse(utils.ReadTextFile(this.FILE, 65001)) : null;
			if (!j) return;
			for (const [k, v] of Object.entries(j.tracks || {})) if (v && Array.isArray(v.list)) this.tracks.set(k, v);
			for (const [k, v] of Object.entries(j.lists || {})) if (v && Array.isArray(v.videos) && Array.isArray(v.names)) this.lists.set(k, v);
			for (const [k, v] of Object.entries(j.plays || {})) if (Array.isArray(v)) this.plays.set(k, v);
			for (const [k, v] of Object.entries(j.picks || {})) this.picks.set(k, String(v));
			for (const [k, v] of Object.entries(j.nots || {})) if (Array.isArray(v)) this.nots.set(k, v.map(String));
		} catch (e) { log('videos file unreadable:', e.message); }
	},
	save() {
		if (this.saveTimer) return;
		this.saveTimer = setTimeout(() => {
			this.saveTimer = 0;
			for (const [m, most] of [[this.tracks, this.MOST], [this.lists, this.MOST_LISTS], [this.plays, 6000]]) while (m.size > most) m.delete(m.keys().next().value); // the oldest first
			try {
				if (!utils.IsDirectory(DiscogsCollection.DIR)) utils.CreateFolder(DiscogsCollection.DIR);
				utils.WriteTextFile(this.FILE, JSON.stringify({ version: 1, tracks: Object.fromEntries(this.tracks), lists: Object.fromEntries(this.lists), plays: Object.fromEntries([...this.plays].filter(([, v]) => v[1] < 2)), picks: Object.fromEntries(this.picks), nots: Object.fromEntries(this.nots) }), false, 65001);
			} catch (e) { log('videos not saved:', e.message); }
		}, 3000);
	},
	told() { for (const fn of this.listeners) try { fn(); } catch (e) { log('videos listener:', e.message); } },

	// ------------------------------------------------------------ a track
	// what is looked for: { title, artist, by, album, rid, mid, secs, key }, or null when the track has no title
	query(h) {
		if (!h) return null;
		if (!this.tf) this.tf = fb.TitleFormat('[%title%]\u0001[%artist%]\u0001[%album artist%]\u0001[%album%]\u0001$if2([%discogs_release_id%],)\u0001$if2([%discogs_master_id%],)\u0001$if2($meta(title),)');
		const v = this.tf.EvalWithMetadb(h).split('\u0001').map(s => (s === '?' ? '' : s.trim()));
		if (!v[6]) return null; // no title tag: %title% would give the file name
		return this.about({ title: v[0], artist: Names.strip(v[1]), by: Names.strip(v[2]), album: v[3], rid: /^\d+$/.test(v[4]) ? v[4] : '', mid: /^[1-9]\d*$/.test(v[5]) ? v[5] : '', secs: h.Length > 0 ? Math.round(h.Length) : 0 });
	},
	about(q) {
		const n = s => VideoMatch.norm(s);
		q.t = VideoMatch.title(q.title);
		q.dj = !VideoMatch.various(q.by) && n(q.by) !== n(q.artist) && !VideoMatch.has(n(q.artist), n(q.by)) && !VideoMatch.has(n(q.by), n(q.artist)) ? q.by : ''; // a mix or a split: the one it was released by
		q.key = [q.rid, n(q.artist), q.t.full || q.t.raw, n(q.dj)].join('|');
		return q;
	},
	fresh(v) { return !!v && Date.now() - v.at < (v.list.length ? this.KEEP : this.KEEP_NONE); },
	// { list, at: which one is shown, state: 'ok' | 'looking' | 'none' | 'token' | 'error' }
	get(q) {
		if (!q) return { list: [], at: 0, state: 'none' };
		this.load();
		const v = this.tracks.get(q.key);
		if (!v) return { list: [], at: 0, state: !DiscogsCollection.token() ? 'token' : this.problem && this.busy !== q.key ? 'error' : 'looking' };
		const no = new Set(this.nots.get(q.key) || []), rest = v.list.filter(x => !no.has(x.id)), list = rest.filter(x => this.can(x.id)), pick = this.picks.get(q.key);
		// nothing is shown before every better one has been asked about (your own choice comes before all)
		const lead = [...rest.filter(x => x.id === pick), ...rest].find(x => this.can(x.id) !== false);
		if (lead && this.can(lead.id) === undefined) return { list: [], at: 0, state: 'looking' };
		return { list, at: Math.max(0, list.findIndex(x => x.id === pick)), state: list.length ? 'ok' : 'none' };
	},

	// ------------------------------------------------------------ can it be shown here
	// true, false, or undefined when YouTube has not been asked
	can(id) { const v = this.plays.get(id); return v && Date.now() - v[0] < (v[1] ? this.OK_KEEP : this.NO_KEEP) ? !!v[1] : undefined; },
	mark(id, can) { this.load(); this.plays.delete(id); this.plays.set(id, [Date.now(), can]); this.save(); },
	// YouTube's own player page says it: missing, private, blocked in this country, or not
	// allowed outside YouTube. No clear answer (offline, or the page changed): it counts as
	// showable for now (2, not saved), and is dropped if the player then refuses it.
	verdict(status, body) {
		const m = status === 200 && /previewPlayabilityStatus\\?":\s*\{(.{0,600})/.exec(body), s = m && /\\?"status\\?":\s*\\?"([A-Z_]+)/.exec(m[1]);
		if (!s || (s[1] === 'LOGIN_REQUIRED' && /\bbot\b/i.test(m[1]))) return 2;
		return s[1] === 'OK' && !/playableInEmbed\\?":\s*false/.test(m[1]) ? 1 : 0;
	},
	async check(id) {
		if (this.can(id) !== undefined) return;
		let can = 2;
		try {
			const r = await http.RequestAsync('https://www.youtube.com/embed/' + id, { Headers: { Referer: 'http://foo_uie_webview.local/' }, Timeout: 10000, FollowRedirects: false }).Result;
			can = this.verdict(r.Status, String(r.Body || ''));
		} catch (e) { can = 2; }
		this.mark(id, can);
	},
	// asks about several, a few at a time and in their order; stops after `enough` good ones
	async checks(ids, enough = Infinity, on = () => true, each = () => {}) {
		const todo = ids.slice(), good = () => ids.filter(id => this.can(id)).length;
		await Promise.all([1, 2, 3, 4].map(async () => { while (todo.length && good() < enough && on()) { await this.check(todo.shift()); each(); } }));
	},
	// the Video screen is open: the rest of the track's videos too
	async checkRest(q) {
		this.load();
		const v = q && this.tracks.get(q.key), pick = q && this.picks.get(q.key), ids = v ? v.list.map(x => x.id).filter(id => this.can(id) === undefined).sort((x, y) => (y === pick) - (x === pick)) : [];
		if (!ids.length || this.resting === q.key) return;
		this.resting = q.key;
		await this.checks(ids, Infinity, () => this.resting === q.key, () => this.told());
		if (this.resting === q.key) this.resting = '';
		this.told();
	},
	pick(q, id) { this.load(); this.picks.set(q.key, id); this.save(); },
	wrong(q, id) {
		this.load();
		const l = this.nots.get(q.key) || [];
		if (!l.includes(id)) l.push(id);
		this.nots.set(q.key, l);
		if (this.picks.get(q.key) === id) this.picks.delete(q.key);
		this.save();
	},
	again(q) { this.load(); const v = this.tracks.get(q.key); for (const x of v ? v.list : []) this.plays.delete(x.id); this.nots.delete(q.key); this.picks.delete(q.key); this.tracks.delete(q.key); this.problem = ''; this.notBefore = 0; this.save(); this.want(q, 0); },

	// find it a little later: skipping through songs asks nothing
	want(q, ms = 4000) {
		if (this.timer) { clearTimeout(this.timer); this.timer = 0; }
		this.next = null;
		if (!q || !DiscogsCollection.token()) return;
		this.load();
		if (Date.now() >= this.notBefore) this.problem = '';
		if (this.fresh(this.tracks.get(q.key))) return;
		this.timer = setTimeout(() => { this.timer = 0; this.next = q; this.run(); }, ms);
	},
	// a song started: its video is found while it plays
	ahead() { if (Settings.get('video.ahead') && DiscogsCollection.token()) this.want(this.query(fb.GetNowPlaying())); },
	async run() {
		if (this.busy) return; // the one being looked for stops at its next question, and then this one starts
		while (this.next) {
			const q = this.next; this.next = null; this.busy = q.key;
			if (Date.now() >= this.notBefore) {
				const t0 = Date.now(); this.calls = 0;
				try {
					const list = await this.find(q, () => !this.next && this.busy === q.key);
					if (list) { this.problem = ''; this.tracks.delete(q.key); this.tracks.set(q.key, { at: Date.now(), list }); this.save(); log(`video: ${list.length ? list[0].kind + ', ' + list.length + ' in all' : 'none'}, ${this.calls} questions, ${Date.now() - t0} ms`); }
				} catch (e) {
					this.problem = (e && e.message) || String(e);
					this.notBefore = Date.now() + 2 * 60 * 1000;
					log('video: not found out, trying again in 2 minutes:', this.problem);
				}
			}
			this.busy = '';
			this.told();
		}
	},

	// ------------------------------------------------------------ Discogs
	async ask(path) {
		const C = DiscogsCollection;
		for (let wait; (wait = C.lastCall + 1100 - Date.now()) > 0;) await new Promise(r => setTimeout(r, wait));
		C.lastCall = Date.now(); this.calls++;
		const r = await http.RequestAsync(DISCOGS_API + path, { Headers: { 'User-Agent': DISCOGS_UA, Authorization: 'Discogs token=' + C.token() }, Timeout: 15000, FollowRedirects: false }).Result;
		if (r.Status === 404) return {};
		if (r.Status !== 200) throw new Error('Discogs answered ' + r.Status);
		return JSON.parse(r.Body);
	},
	// what is kept of a release or a master
	read(j) {
		const names = [], add = l => { for (const t of Array.isArray(l) ? l : []) { const n = VideoMatch.title(t && t.title).base; if (n) names.push(n); if (t && t.sub_tracks) add(t.sub_tracks); } };
		add(j.tracklist);
		return { at: Date.now(), mid: j.master_id ? String(j.master_id) : '', by: (Array.isArray(j.artists) ? j.artists : []).map(a => Names.strip(String((a && a.name) || ''))).filter(Boolean).slice(0, 4), names: [...new Set(names)].slice(0, 300),
			videos: (Array.isArray(j.videos) ? j.videos : []).filter(v => v && v.embed !== false).map(v => [VideoMatch.id(v.uri), String(v.title || '').trim(), parseInt(v.duration, 10) || 0]).filter(v => v[0]).slice(0, 80) };
	},
	// the pressing details asked for the same release: no need to ask again
	keep(rid, j) { try { this.load(); this.lists.set('r' + rid, this.read(j)); this.save(); } catch (e) { log('videos of a release not kept:', e.message); } },
	async list(kind, id) {
		const k = kind + id, v = this.lists.get(k);
		if (v && Date.now() - v.at < this.KEEP) return v;
		const j = await this.ask((kind === 'm' ? 'masters/' : 'releases/') + id), out = this.read(j);
		if (kind === 'r' && Settings.get('discogs.pressing')) { DiscogsPressing.load(); if (!DiscogsPressing.items.has(id)) { DiscogsPressing.items.set(id, DiscogsPressing.read(j)); DiscogsPressing.save(); } }
		this.lists.delete(k); this.lists.set(k, out); this.save();
		return out;
	},
	async search(what) {
		const j = await this.ask('database/search?per_page=12&' + Object.entries(what).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&')), seen = new Set(), out = [];
		for (const r of Array.isArray(j.results) ? j.results : []) {
			const kind = r.type === 'master' ? 'm' : r.type === 'release' ? 'r' : '', k = kind + r.id;
			if (!kind || seen.has(k) || (kind === 'r' && r.master_id && seen.has('m' + r.master_id))) continue;
			seen.add(k); if (r.master_id) seen.add('m' + r.master_id);
			out.push(r.master_id ? ['m', String(r.master_id)] : [kind, String(r.id)]);
		}
		return out;
	},

	// the videos for a track, the best one first; null when `on` says to stop
	async find(q, on) {
		const M = VideoMatch, mine = [], near = [], seen = new Set(), done = new Set(), a = M.norm(q.artist);
		const isBy = (l, v, name) => { const n = M.norm(name); return !!n && (M.has(M.norm(v[1]), n) || l.by.some(b => M.norm(b) === n)); };
		const take = (l, kind) => {
			for (const v of l.videos) {
				if (seen.has(v[0]) || this.can(v[0]) === false) continue;
				const fit = (kind === 'release' || isBy(l, v, q.artist)) ? M.fits(v[1], q.t, q.artist, l.names) : 0, x = { id: v[0], title: v[1], secs: v[2] };
				if (fit) { seen.add(v[0]); mine.push({ ...x, fit, kind: fit === 1 ? 'version' : M.official(v[1]) ? 'official' : 'track' }); continue; }
				const who = kind === 'release' ? '' : kind === 'dj' ? q.dj : q.artist;
				if (kind !== 'release' && !isBy(l, v, who)) continue;
				seen.add(v[0]); near.push({ ...x, kind, who });
			}
		};
		const look = async (kind, id, as) => { if (!id || done.has(kind + id)) return null; done.add(kind + id); const l = await this.list(kind, id); take(l, as); await usable(); return l; };
		// the ones that would settle it are asked about at once, so a blocked one never ends the search
		const drop = l => { for (let i = l.length - 1; i >= 0; i--) if (this.can(l[i].id) === false) l.splice(i, 1); };
		const usable = async () => {
			await this.checks(mine.map(v => v.id));
			for (const as of ['dj', 'artist']) await this.checks(near.filter(v => v.kind === as).map(v => v.id), 3);
			drop(mine); drop(near);
		};
		const good = () => mine.some(v => v.fit === 2);

		const own = q.rid ? await look('r', q.rid, 'release') : null;
		if (!on()) return null;
		if (!good()) { await look('m', q.mid || (own && own.mid), 'release'); if (!on()) return null; }
		if (!good() && a && !M.various(q.artist)) {
			for (const [kind, id] of (await this.search({ artist: q.artist, track: q.title.replace(/\s*[([{][^)\]}]*[)\]}]/g, ' ').trim() || q.title })).slice(0, 3)) {
				if (!on()) return null;
				await look(kind, id, 'artist');
				if (good()) break;
			}
			if (!on()) return null;
		}
		if (!mine.length) for (const [as, name] of [['dj', q.dj], ['artist', q.artist]]) {
			if (!name || M.various(name) || near.filter(v => v.kind === as).length > 2) continue;
			for (const [kind, id] of (await this.search({ artist: name })).slice(0, 3)) {
				if (!on()) return null;
				await look(kind, id, as);
				if (near.filter(v => v.kind === as).length > 2) break;
			}
			if (!on()) return null;
		}
		mine.sort((x, y) => M.score(y, q.secs) - M.score(x, q.secs));
		const order = { release: 0, dj: 1, artist: 2 };
		near.forEach((v, i) => { v.i = i; });
		near.sort((x, y) => order[x.kind] - order[y.kind] || x.i - y.i);
		if (!mine.length) { await this.checks(near.map(v => v.id), 1); drop(near); }
		return [...mine, ...near].slice(0, 30).map(({ id, title, secs, kind, who }) => (who ? { id, title, secs, kind, who } : { id, title, secs, kind }));
	},
};

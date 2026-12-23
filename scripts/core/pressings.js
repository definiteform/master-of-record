'use strict';
// Which pressing do I have? Every version of a release on Discogs with its runouts, and how
// well what you typed fits each one. Runouts are kept in the skin's database for good; the
// ones not read yet are asked for one at a time, 1.1 seconds apart, while the panel is open.

const Pressings = {
	table() { if (!this.made) { this.made = true; Db.exec('CREATE TABLE IF NOT EXISTS release_runouts (release_id INTEGER PRIMARY KEY, json TEXT NOT NULL, updated INTEGER NOT NULL)'); } },
	mem: new Map(), lists: new Map(),

	// Discogs' names for what can be identified, and how: a 'record' by what is etched on its two
	// sides; a 'disc' by the ring round the hole, its IFPI codes and the barcode; a 'tape' by the
	// print on it and the barcode. A file has nothing to read.
	MEDIA: { Vinyl: 'record', Shellac: 'record', 'Flexi-disc': 'record', 'Lathe Cut': 'record', Acetate: 'record', CD: 'disc', CDr: 'disc', SACD: 'disc', DVD: 'disc', DVDr: 'disc', 'Blu-ray': 'disc', 'Blu-ray-R': 'disc', 'HD DVD': 'disc', Laserdisc: 'disc', Minidisc: 'disc', CDV: 'disc', Cassette: 'tape', DCC: 'tape', DAT: 'tape', Microcassette: 'tape', '8-Track Cartridge': 'tape', '4-Track Cartridge': 'tape', 'Reel-To-Reel': 'tape' },
	// the first of them in a format such as "2xCD, Album + DVD"
	major(format) {
		for (const p of String(format || '').split(/[,;+|\n]/)) { const s = p.trim().replace(/^\d+\s*[x\u00D7]\s*/i, '').toLowerCase(), k = Object.keys(this.MEDIA).find(m => m.toLowerCase() === s); if (k) return k; }
		return '';
	},
	kind(format) { return this.MEDIA[this.major(format)] || ''; },
	NAMES: { record: 'vinyl', disc: 'disc', tape: 'tape' },
	// a pressing's lines as the boxes see them: records by side; discs and tapes 'M' (the ring or
	// the print) and 'C' (IFPI codes and barcode)
	forKind(lines, kind) { return kind === 'record' ? lines.filter(l => !l[4]) : lines.map(l => { const k = l.box || (l.box = Object.assign([l[0], l[4] ? 'C' : 'M', l[2], l[3], l[4] || ''], { from: l })); return k; }); },

	// ------------------------------------------------------------ matching
	// letters and digits only; O and 0, and I, L and 1, look the same in dead wax
	fold(s) {
		const t = [], at = [];
		for (let i = 0; i < s.length; i++) {
			let ch = s[i].normalize('NFD')[0].toUpperCase();
			if (ch === 'O') ch = '0'; else if (ch === 'I' || ch === 'L') ch = '1';
			if (/[\p{L}\p{N}?]/u.test(ch)) { t.push(ch); at.push(i); }
		}
		return { t: t.join(''), at };
	},
	// where `s` first is in `t` from `from` on ('?' fits anything), or -1
	find(t, s, from = 0) {
		if (!s.includes('?')) return t.indexOf(s, from);
		for (let i = from; i + s.length <= t.length; i++) { let k = 0; while (k < s.length && (s[k] === '?' || t[i + k] === '?' || s[k] === t[i + k])) k++; if (k === s.length) return i; }
		return -1;
	},
	// one line of a runout against what you typed: { score 0..1, spans: [[from, to]] in the line }
	words(typed) { return typed.trim().split(/\s+/).filter(w => !/^ifpi$/i.test(w)).map(w => this.fold(w).t).filter(Boolean); },
	fit(typed, line, words = this.words(typed), L = this.fold(line)) {
		const all = words.reduce((n, w) => n + w.length, 0);
		if (!all || !L.t) return { score: 0, spans: [] };
		const spans = [], add = (i, n) => spans.push([L.at[i], L.at[i + n - 1] + 1]);
		const whole = this.find(L.t, words.join(''));
		if (whole >= 0) { add(whole, all); return { score: 1, spans }; }
		let got = 0, from = 0;
		for (const w of words) {
			let i = this.find(L.t, w, from);
			if (i < 0 && w.length > 1) i = this.find(L.t, w); // the parts can be in another order
			if (i >= 0) { add(i, w.length); got += w.length; from = i + w.length; continue; }
			// the longest start of it that is there, from three letters: a word with a wrong end
			for (let n = w.length - 1; n >= 3; n--) { i = this.find(L.t, w.slice(0, n), from); if (i < 0) i = this.find(L.t, w.slice(0, n)); if (i >= 0) { add(i, n); got += n * 0.6; from = i + n; break; } }
		}
		return { score: got / all, spans };
	},
	// a pressing's runouts [[variant, side, disc, text]] against { a, b } typed for sides `A`, `B`
	match(lines, typed, sides) {
		const want = [[sides[0], typed.a], [sides[1], typed.b]].filter(([s, t]) => s && t).map(([s, t]) => [s, t, this.words(t)]).filter(w => w[2].length);
		const variants = new Map();
		for (const l of lines) if (l[0] >= 0) { if (!variants.has(l[0])) variants.set(l[0], []); variants.get(l[0]).push(l); }
		const every = lines.filter(l => l[0] < 0); // codes that hold for all of them
		if (!variants.size && every.length) variants.set(0, []);
		for (const set of variants.values()) set.push(...every);
		let best = null;
		for (const [, set] of variants) {
			const per = want.map(([side, t, words]) => {
				const named = set.filter(l => l[1] === side), pool = named.length ? named : set.filter(l => !l[1]);
				let top = { score: 0, spans: [], line: named[0] || null };
				for (const l of pool) { const r = this.fit(t, l[3], words, l.folded || (l.folded = this.fold(l[3]))); if (r.score > top.score) top = { ...r, line: l }; }
				return top;
			});
			const score = per.length ? per.reduce((n, r) => n + r.score, 0) / per.length : 0;
			if (!best || score > best.score) best = { score, per, set, sides: want.map(w => w[0]) };
		}
		return best || { score: 0, per: [], set: [], sides: [] };
	},

	// ------------------------------------------------------------ Discogs
	// the runouts as kept here: [[variant, side, disc, text, code]], code 's' an IFPI code, 'b' the
	// barcode, else empty; variant -1 goes for all of them. Undefined when not read yet
	peek(rid) {
		rid = String(rid);
		if (this.mem.has(rid)) return this.mem.get(rid);
		this.table();
		let v;
		try { const r = Db.query('SELECT json FROM release_runouts WHERE release_id = ?', [parseInt(rid, 10)]); if (r.length) v = JSON.parse(r[0].json); } catch (e) { v = undefined; }
		if (!v) { const p = DiscogsPressing.peek(rid); if (p && p !== 'wait') v = this.lines(p); }
		if (v) this.mem.set(rid, v);
		return v;
	},
	lines(rec) {
		const out = [];
		DiscogsPressing.view(rec).variants.forEach((set, k) => { for (const l of set) out.push([k, l.side || '', l.disc || 0, String(l.text).slice(0, 300)]); });
		const codes = new Set();
		for (const [type, , value] of rec.ids) { const k = /sid code/i.test(type) ? 's' : /^barcode$/i.test(type) ? 'b' : ''; if (!k) continue; const v = k + this.fold(value).t; if (!codes.has(v)) { codes.add(v); out.push([-1, '', 0, String(value).slice(0, 80), k]); } }
		return out.slice(0, 200);
	},
	async ask(path) {
		const C = DiscogsCollection;
		for (let tries = 0; ; tries++) {
			for (let wait; (wait = C.lastCall + 1100 - Date.now()) > 0;) await new Promise(r => setTimeout(r, wait));
			C.lastCall = Date.now();
			const r = await http.RequestAsync(DISCOGS_API + path, { Headers: { 'User-Agent': DISCOGS_UA, Authorization: 'Discogs token=' + C.token() }, Timeout: 20000, FollowRedirects: false }).Result;
			if (r.Status === 200) return JSON.parse(r.Body);
			if (r.Status === 404) return null;
			if (r.Status !== 429 || tries > 1) throw new Error('Discogs answered ' + r.Status);
			await new Promise(res => setTimeout(res, 30000));
		}
	},
	async read(rid) {
		const j = await this.ask('releases/' + rid), v = this.lines(DiscogsPressing.read(j || {}));
		this.mem.set(String(rid), v); this.table();
		try { Db.exec('INSERT OR REPLACE INTO release_runouts(release_id, json, updated) VALUES (?, ?, ?)', [parseInt(rid, 10), JSON.stringify(v), Date.now()]); } catch (e) { log('runouts not saved:', e.message); }
		return v;
	},
	// every version of a master in this format, at most 1,000. go: still wanted?
	async versions(mid, format, go) {
		const major = this.major(format), key = mid + '/' + major;
		if (this.lists.has(key)) return this.lists.get(key);
		const out = [], s = (v, n = 120) => String(v === undefined || v === null ? '' : v).slice(0, n);
		let total = 0;
		for (let page = 1, pages = 1; page <= pages && page <= 10; page++) {
			const j = await this.ask(`masters/${parseInt(mid, 10)}/versions?per_page=100&page=${page}${major ? '&format=' + encodeURIComponent(major) : ''}`);
			if (!go()) return null;
			if (!j) break;
			pages = (j.pagination && j.pagination.pages) || 1; total = (j.pagination && j.pagination.items) || 0;
			for (const v of Array.isArray(j.versions) ? j.versions : []) if (Number.isInteger(v.id)) out.push({ id: String(v.id), label: Names.strip(s(v.label)), catno: s(v.catno, 60), country: s(v.country, 40), year: (/^\d{4}/.exec(s(v.released)) || [''])[0], format: s(v.format), title: s(v.title), thumb: s(v.thumb, 400) });
		}
		const res = { list: out, total: Math.max(total, out.length) };
		if (out.length) this.lists.set(key, res);
		return res;
	},
};

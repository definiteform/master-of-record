'use strict';
// On this day: a few lines about an album that came out on today's date (Home).
// The text is the opening of the album's Wikipedia article. Only the albums on screen are looked
// up, one at a time, by title and artist; what comes back is kept in the skin's database. An
// article counts only when it has the album's title, says it is an album and names the artist;
// otherwise the lines are put together from the tags. Setting: home.writeups.

const WRITEUP_UA = 'MasterOfRecord/' + MOR.version + ' (foobar2000 skin; looks up albums)';

const WriteUps = {
	mem: new Map(), queue: [], busy: false, notBefore: 0, last: 0, onChange: null,
	AGAIN: 90 * 86400000, // an album without an article is asked for again after this

	on() { return Settings.get('home.writeups') !== false; },
	fold(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/['\u2019`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); },
	// "Glow (Deluxe Edition)" and "Glow EP" are the album Glow
	title(s) { return String(s || '').replace(/\s*[([][^)\]]*[)\]]\s*$/, '').replace(/\s+(EP|LP)$/i, '').trim() || String(s || ''); },
	who(a) { return Names.strip(a.artist).replace(/\s*\(\d+\)$/, '').trim(); },
	various(s) { return /^(various|various artists|va|soundtrack|unknown artist)?$/i.test(s.trim()); },
	year(a) { return String(a.reissue || a.out || a.date || '').slice(0, 4); },
	key(a) { return this.fold(this.who(a)) + '|' + this.fold(this.title(a.album)) + '|' + this.year(a); },

	table() { if (!this.made) { this.made = true; Db.exec('CREATE TABLE IF NOT EXISTS album_notes (key TEXT PRIMARY KEY, text TEXT NOT NULL, url TEXT NOT NULL, updated INTEGER NOT NULL)'); } },
	// { text, url }; text '' = no article; undefined = not asked yet
	peek(a) {
		const k = this.key(a);
		if (this.mem.has(k)) return this.mem.get(k);
		let v;
		try { this.table(); const r = Db.query('SELECT text, url, updated FROM album_notes WHERE key = ?', [k]); if (r.length && (r[0].text || Date.now() - Number(r[0].updated) < this.AGAIN)) v = { text: r[0].text, url: r[0].url }; } catch (e) { v = undefined; }
		if (v) this.mem.set(k, v);
		return v;
	},
	// the albums on screen; whatever else was waiting is dropped
	want(list) {
		if (!this.on()) { this.queue = []; return; }
		this.queue = list.filter(a => !this.various(this.who(a)) && this.fold(this.title(a.album)) && !this.peek(a));
		if (this.queue.length && !this.busy && Date.now() > this.notBefore) this.work();
	},
	async work() {
		this.busy = true;
		try {
			while (this.queue.length && this.on()) {
				for (let wait; (wait = this.last + 1100 - Date.now()) > 0;) await new Promise(r => setTimeout(r, wait));
				const a = this.queue.shift();
				if (!a || this.peek(a)) continue;
				this.last = Date.now();
				const v = await this.ask(a), k = this.key(a);
				this.mem.set(k, v);
				try { Db.exec('INSERT OR REPLACE INTO album_notes(key, text, url, updated) VALUES (?, ?, ?, ?)', [k, v.text, v.url, Date.now()]); } catch (e) { log('album write-up not saved:', e.message); }
				if (this.onChange) this.onChange();
			}
		} catch (e) { this.notBefore = Date.now() + 600000; this.queue = []; log('album write-ups failed, trying again in 10 minutes:', (e && e.message) || String(e)); }
		this.busy = false;
	},
	async ask(a) {
		const clean = s => s.replace(/["\\]/g, ' ').slice(0, 120), q = { action: 'query', format: 'json', formatversion: 2, generator: 'search', gsrlimit: 10, gsrnamespace: 0,
			gsrsearch: `intitle:"${clean(this.title(a.album))}" ${clean(this.who(a))} album`, prop: 'extracts|info', exintro: 1, explaintext: 1, exlimit: 10, inprop: 'url' };
		const r = await http.RequestAsync('https://en.wikipedia.org/w/api.php?' + Object.entries(q).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&'), { Headers: { 'User-Agent': WRITEUP_UA }, Timeout: 20000 }).Result;
		if (r.Status !== 200) throw new Error('Wikipedia answered ' + r.Status);
		const j = JSON.parse(r.Body), pages = ((j.query && j.query.pages) || []).sort((x, y) => (x.index || 0) - (y.index || 0));
		return this.pick(a, pages);
	},
	// the page that is about this album, if there is one. When several fit (a band with more than one
	// album named after itself) the year decides; without a year that fits, only the page with the bare title will do.
	pick(a, pages) {
		const want = this.fold(this.title(a.album)), who = this.fold(this.who(a)).replace(/^the /, ''), pad = s => ' ' + this.fold(s) + ' ', year = this.year(a), fit = [];
		for (const p of pages) {
			const text = String(p.extract || '').replace(/\s+/g, ' ').trim(), head = text.slice(0, 700), first = this.sentences(head)[0] || '';
			if (this.fold(String(p.title || '').replace(/\s*\([^)]*\)$/, '')) !== want) continue;
			const kind = /\b(?:is|was|are|were)\b.{0,160}?\b(album|EP|extended play|mixtape|soundtrack|LP|record(?! label| producer)|song|single|track|band|group|duo|trio|singer|musician|film|novel)\b/i.exec(first);
			if (!kind || !/^(album|EP|extended play|mixtape|soundtrack|LP|record)$/i.test(kind[1])) continue;
			if (!who || !pad(head).includes(' ' + who + ' ')) continue;
			const url = /^https:\/\/en\.wikipedia\.org\//.test(p.fullurl || '') ? p.fullurl : '';
			fit.push({ text: this.short(text), url, plain: !/\)$/.test(p.title), year: !!year && text.slice(0, 1500).includes(year) });
		}
		const v = fit.length > 1 ? fit.find(x => x.year) || (want !== who && fit.find(x => x.plain)) : fit[0];
		return v ? { text: v.text, url: v.url } : { text: '', url: '' };
	},
	// sentences, not broken at "No. 1", "Jr. ", "J. Smith" or "U.S. "
	sentences(s) {
		const out = []; let from = 0;
		const re = /[.!?]["\u201D')]*\s+(?=["\u201C'(]?[A-Z0-9])/g;
		for (let m; (m = re.exec(s));) {
			const before = s.slice(from, m.index + 1);
			if (/(?:\b[A-Z]|\b(?:No|Nos|Jr|Sr|Dr|Mr|Mrs|Ms|St|vs|vol|Vol|feat|ft|Inc|Co|Ltd|Bros|approx|c))\.$/.test(before)) continue;
			out.push(s.slice(from, m.index + m[0].length).trim()); from = m.index + m[0].length;
		}
		if (from < s.length) out.push(s.slice(from).trim());
		return out;
	},
	short(text, max = 420) {
		text = text.replace(/\s*\((?:[^()]*(?:listen|pronounced|\/[^/]+\/)[^()]*)\)/gi, '').replace(/\s+([,.;])/g, '$1');
		let out = '';
		for (const s of this.sentences(text)) { if (out && out.length + s.length > max) break; out += (out ? ' ' : '') + s; if (out.length > max * 0.75) break; }
		return out.length > max + 200 ? out.slice(0, max).replace(/\s+\S*$/, '') + '\u2026' : out;
	},

	// the same from the tags: used when there is no article (or write-ups are off)
	own(a) {
		const label = splitLabels(Names.plainLabels(a.label || ''))[0] || '', kind = Media.kindOf(a.format), what = kind && kind !== 'file' ? Media.name(kind) : '', out = [];
		const first = a.reissue ? `The album first came out in ${a.reissue}; this is the date of your pressing` : 'Released';
		out.push(first + (label ? (a.reissue ? `, on ${label}` : ` on ${label}`) : '') + (a.country ? ` (${a.country})` : '') + (what && !a.reissue ? `, on ${what}` : '') + '.');
		const style = [...new Set([a.genre, a.style].filter(Boolean).join(', ').split(/\s*[,;]\s*/))].filter(Boolean).slice(0, 4).join(', ');
		if (style) out.push(style + '.');
		return (out[0] === 'Released.' ? out.slice(1) : out).join(' ');
	},
	plays(a) { return a.plays ? `Played ${a.plays.toLocaleString()} time${a.plays === 1 ? '' : 's'}` : 'Not played yet'; },
};

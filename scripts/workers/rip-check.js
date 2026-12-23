'use strict';
// Rip check, in the background. Both jobs run in a Worker, so each must be self-contained.
// ripCheckJob reads the tags of the whole library in one go: missing tracks, lossy files, mixed
// quality. ripFilesJob then looks for files that are gone and albums without a cover.
// Nothing is ever written to a music file.

function ripCheckFormat(p) {
	return ['[%album artist%]$char(2)[%album%]$char(2)[%discogs_release_id%]', p.pos, '[%discnumber%]', '[%totaltracks%]', '[%totaldiscs%]',
		'[%__encoding%]', '[%codec%]', '[%__bitrate%]', '[%__samplerate%]', '[%__bitspersample%]', '[%discogs_format%]', '[%discogs_master_release_id%]', p.year,
		'[%discogs_catalog%]', '[%directoryname%]'].join('$char(1)');
}

function ripCheckJob(p) {
	const t0 = Date.now(), lib = fb.GetLibraryItems();
	lib.OrderByPath();
	const rows = fb.TitleFormat(p.fmt).EvalWithMetadbs(lib), t1 = Date.now(), albums = new Map();
	rows.forEach((row, i) => {
		const v = row.split('\u0001'), key = v[0];
		let a = albums.get(key);
		if (!a) { const [artist, album, rid] = key.split('\u0002'); albums.set(key, (a = { key, artist, album: album || v[14], rid, mid: v[11], year: v[12] === '?' ? '' : v[12], catno: v[13], format: v[10], first: i, t: [], total: 0, discs: 0 })); }
		a.t.push({ pos: v[1] === '?' ? '' : v[1].trim(), disc: parseInt(v[2], 10) || 0, lossy: v[5] === 'lossy', codec: v[6], kbps: parseInt(v[7], 10) || 0, hz: parseInt(v[8], 10) || 0, bits: parseInt(v[9], 10) || 0 });
		a.total = Math.max(a.total, parseInt(v[3], 10) || 0); a.discs = Math.max(a.discs, parseInt(v[4], 10) || 0);
	});

	// the positions that are not there. Sides: A1 A2 A4 lacks A3, and A C lacks side B. Numbers: gaps
	// on each disc. A side or disc whose numbers carry on from the one before it is complete.
	const gaps = a => {
		const sides = new Map(), discs = new Map(), miss = [];
		const dot = !a.t.some(t => /^\d+$/.test(t.pos)); // "2.1" beside plain numbers is a part of track 2, else disc 2
		let lettered = 0, plain = 0, odd = 0, most = 0;
		for (const t of a.t) {
			let m;
			if ((m = /^([A-Z])(\1?)[-. ]?(\d{0,3})/i.exec(t.pos)) && /^([A-Z])\1?([-. ]?\d.*|[a-z]?)$/i.test(t.pos)) {
				const s = (m[1] + m[2]).toUpperCase(), n = m[3] ? parseInt(m[3], 10) : 1;
				if (!sides.has(s)) sides.set(s, new Set());
				sides.get(s).add(n); lettered++;
			} else if ((m = /^(?:(?:cd|disc|disk)?\s*(\d{1,3})[-.:])?0*(\d{1,3})[a-z]?(?:\.\d+)?$/i.exec(t.pos))) {
				const part = !dot && m[1] && /^\d+\.\d/.test(t.pos), d = m[1] && !part ? parseInt(m[1], 10) : t.disc || 1, n = parseInt(part ? m[1] : m[2], 10);
				if (n) { if (!discs.has(d)) discs.set(d, new Set()); discs.get(d).add(n); plain++; most = Math.max(most, n); }
			} else odd++;
		}
		const run = (groups, name) => {
			let before = 0;
			for (const [g, set] of groups) {
				const ns = [...set].sort((x, y) => x - y), max = ns[ns.length - 1], start = before && ns[0] === before + 1 ? ns[0] : 1;
				if (max - ns.length < 200) for (let n = start; n <= max; n++) if (!set.has(n)) miss.push(name(g, n));
				before = max;
			}
		};
		const known = lettered + plain;
		if (lettered && lettered >= plain) {
			const L = [...sides].sort((x, y) => x[0].length - y[0].length || (x[0] < y[0] ? -1 : 1));
			run(L, (s, n) => s + n);
			const single = L.filter(([s]) => s.length === 1).map(([s]) => s.charCodeAt(0) - 65), top = Math.max(-1, ...single);
			for (let k = 0; k < top; k++) if (!single.includes(k)) miss.push('side ' + String.fromCharCode(65 + k));
		} else if (plain) {
			const D = [...discs].sort((x, y) => x[0] - y[0]);
			run(D, (d, n) => (D.length > 1 || a.discs > 1 ? d + '-' + n : String(n)));
			const have = new Set(D.map(([d]) => d)), top = Math.max(a.discs <= 60 ? a.discs : 0, ...have);
			if (top <= 200) for (let d = 1; d <= top; d++) if (!have.has(d)) miss.push('disc ' + d);
		}
		// the end of a record leaves no gap: the total in the tags tells. (On sets it may be the
		// total of one disc, so only a total larger than everything here counts.)
		const n = a.t.length;
		let of = 0;
		if (known && a.total > n && a.total < 1000 && !odd) { of = a.total; if (a.total - n > miss.filter(s => !/ /.test(s)).length && !miss.some(s => / /.test(s))) miss.push('+' + (a.total - n - miss.length)); }
		return { miss, of: of || (miss.length ? n + miss.filter(s => !/ /.test(s)).length : 0), whole: !miss.some(s => /^(side|disc) /.test(s)) || !!of };
	};
	const q = t => (t.lossy ? t.codec : /^DSD|^DST/i.test(t.codec) ? 'DSD' : (t.bits || '?') + '/' + String(Math.round(t.hz / 100) / 10));
	const mixed = a => {
		const by = new Map();
		for (const t of a.t) { const k = q(t); if (!by.has(k)) by.set(k, []); by.get(k).push(t); }
		if (by.size < 2) return null;
		// said by side or disc when each has one quality of its own
		for (const [word, of] of [['side', t => (/^([A-Z])\1?(?=[-. ]?\d|$)/i.exec(t.pos) || [''])[0].toUpperCase()], ['disc', t => (t.disc ? String(t.disc) : '')]]) {
			const g = new Map(); let ok = true;
			for (const t of a.t) { const s = of(t); if (!s || (g.has(s) && g.get(s) !== q(t))) { ok = false; break; } g.set(s, q(t)); }
			if (ok && g.size > 1 && g.size <= 4) return [...g].map(([s, k]) => (word === 'side' ? 'Side ' : 'Disc ') + s + ' ' + k).join(', ');
		}
		const parts = [...by].sort((x, y) => y[1].length - x[1].length).map(([k, l]) => l.length + (l.length === 1 ? ' track ' : ' tracks ') + k);
		return parts.slice(0, 3).join(', ') + (parts.length > 3 ? ' and more' : '');
	};

	const out = [], first = [];
	for (const a of albums.values()) {
		const g = gaps(a), lossy = a.t.filter(t => t.lossy), r = { key: a.key, artist: a.artist, album: a.album, rid: a.rid, mid: a.mid, year: a.year, catno: a.catno, format: a.format, n: a.t.length, i: a.first };
		if (g.miss.length) { r.miss = g.miss.slice(0, 40); r.of = g.whole ? g.of : 0; }
		if (lossy.length && !/file|digital/i.test(a.format)) { // a release that came as MP3s is as it should be
			const codecs = [...new Set(lossy.map(t => t.codec))], rate = lossy.reduce((s, t) => s + t.kbps, 0) / lossy.length;
			r.lossy = codecs.slice(0, 2).join(' and ') + (rate ? ', ' + Math.round(rate) + ' kbps' : '') + (lossy.length < a.t.length ? ', ' + lossy.length + ' of ' + a.t.length + ' tracks' : '');
		}
		const m = mixed(a);
		if (m) r.mixed = m;
		if (!a.rid) r.nodata = 1;
		out.push(r); first.push(a.first);
	}
	const flagged = out.filter(r => r.miss || r.lossy || r.mixed || r.nodata), handles = fb.CreateHandleList();
	for (const r of flagged) handles.Add(lib[r.i]);
	return { list: flagged, handles, albums: out.length, tracks: rows.length, timing: { evalMs: t1 - t0, totalMs: Date.now() - t0 } };
}

// p: { key (album key format), pos, covers: folder of the skin's cover pictures, known: keys of albums known to have a cover }
async function ripFilesJob(p) {
	const t0 = Date.now(), lib = fb.GetLibraryItems();
	lib.OrderByPath();
	const rows = fb.TitleFormat(p.key + '$char(1)' + p.pos + '$char(1)%path%').EvalWithMetadbs(lib);
	const albums = new Map(), roots = new Map(), files = new Map();
	const rootOf = f => (/^\\\\[^\\]+\\[^\\]+/.exec(f) || /^[a-z]:/i.exec(f) || [''])[0].toLowerCase();
	const hash = key => { let h = 0x811c9dc5; for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); };
	rows.forEach((row, i) => {
		const [key, pos, path] = row.split('\u0001');
		let a = albums.get(key);
		if (!a) albums.set(key, (a = { first: i, gone: [], n: 0 }));
		a.n++;
		const root = rootOf(path);
		if (!root || path.includes('|')) return; // a stream, or inside an archive
		if (!roots.has(root)) { let ok = false; try { ok = utils.IsDirectory(root + '\\'); } catch (e) { /* not there */ } roots.set(root, ok); }
		if (!roots.get(root)) return; // the whole drive is away: not the album's fault
		if (!files.has(path)) { let ok = true; try { ok = utils.IsFile(path); } catch (e) { /* cannot tell */ } files.set(path, ok); }
		if (!files.get(path)) a.gone.push(pos === '?' ? '' : pos);
		else if (a.gone.length && !a.there) { a.there = true; a.first = i; }
	});
	const t1 = Date.now(), pics = new Set(), known = new Set(p.known), found = [], bare = [];
	try { for (const f of utils.Glob(p.covers + '*.jpg')) { const m = /([0-9a-f]{8})_\d+\.jpg$/i.exec(f); if (m) pics.add(m[1]); } } catch (e) { /* no pictures yet */ }
	const ask = [];
	for (const [key, a] of albums) {
		const h = lib[a.first];
		if (a.gone.length === a.n || known.has(key) || pics.has(hash(key)) || !roots.get(rootOf(h.Path))) continue;
		ask.push([key, h]);
	}
	let at = 0;
	const some = async () => {
		while (at < ask.length) {
			const [key, h] = ask[at++];
			let has = true;
			try { const r = await utils.GetAlbumArtAsyncV2(0, h, 0, false, false, true); has = !!(r && (r.path || r.image)); } catch (e) { /* cannot tell */ }
			(has ? found : bare).push(key);
		}
	};
	await Promise.all([some(), some(), some(), some()]);
	const gone = [...albums].filter(([, a]) => a.gone.length), handles = fb.CreateHandleList(), keys = [];
	for (const k of [...gone.map(([key]) => key), ...bare]) if (!keys.includes(k)) { keys.push(k); handles.Add(lib[albums.get(k).first]); }
	return { gone: gone.map(([key, a]) => [key, a.gone.slice(0, 40), a.gone.length, a.n]), bare, found, keys, handles, away: [...roots].filter(([, ok]) => !ok).map(([r]) => r.toUpperCase()), files: files.size, timing: { filesMs: t1 - t0, totalMs: Date.now() - t0, asked: ask.length } };
}

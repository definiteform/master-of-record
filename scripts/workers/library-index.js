'use strict';
// Runs in a background Worker (Worker.RunAsync): reads the whole library in
// ONE title-format batch and folds it into albums (one per Discogs release,
// else per album artist + album). Returns plain album records plus a handle
// list with the first track of each album, for covers and playback.
//
// It must be self-contained: RunAsync recreates it from source in the Worker,
// so every title-format pattern it needs is passed in.

// The title-format pattern the job reads; also used on the panel to check
// changed tracks against their album (screens/library.js, tagsChanged).
function libraryIndexFormat(p) {
	const multi = f => `$if(%discogs_${f}%,$meta_sep(discogs_${f},$char(3)),$meta_sep(${f},$char(3)))`;
	return [
		'%album artist%', '%album%', p.year, p.dateSort,                               // 0-3
		'$meta_sep(discogs_label,$char(3))', '%discogs_catalog%', '%discogs_format%', // 4-6
		'%discogs_country%', multi('genre'), multi('style'),                           // 7-9
		'%discogs_release_id%', '%discogs_master_release_id%', '%discogs_rating%',     // 10-12
		p.playCount, '%length_seconds%', '%added%', '%discogs_label_id%',              // 13-16
		'%discogs_artist_id%', '%directoryname%',                                      // 17-18
	].join('$char(1)');
}

// A short fingerprint of a track's album-level tags: everything read except the
// play count, length and date added. Equal fingerprints = only plays changed.
function libraryRowSig(v) {
	let h = 0x811c9dc5;
	for (let k = 0; k < v.length; k++) {
		if (k === 13 || k === 14 || k === 15) continue;
		const s = v[k];
		for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
		h ^= 1; h = Math.imul(h, 0x01000193) >>> 0;
	}
	return h;
}

function libraryIndexJob(p) {
	const t0 = Date.now();
	const lib = fb.GetLibraryItems();
	lib.OrderByPath(); // the same first track for each album at every start (see home-stats.js)
	const rows = fb.TitleFormat(p.fmt).EvalWithMetadbs(lib);
	const sigOf = v => {
		let h = 0x811c9dc5;
		for (let k = 0; k < v.length; k++) {
			if (k === 13 || k === 14 || k === 15) continue;
			const s = v[k];
			for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
			h ^= 1; h = Math.imul(h, 0x01000193) >>> 0;
		}
		return h;
	};
	const t1 = Date.now();

	const albums = [], byKey = new Map(), first = [];
	const val = s => (s === '?' ? '' : s);
	for (let i = 0; i < rows.length; i++) {
		const v = rows[i].split('\u0001');
		const artist = val(v[0]), album = val(v[1]) || val(v[18]), rid = val(v[10]);
		const key = artist + '\u0002' + val(v[1]) + '\u0002' + rid; // same key as Home, so cached covers are shared
		let a = byKey.get(key);
		if (!a) {
			const fmtText = val(v[6]), f = fmtText.toLowerCase();
			a = {
				key, artist, album, rid, year: val(v[2]), sort: val(v[3]),
				labels: val(v[4]) ? val(v[4]).split('\u0003') : [], catno: val(v[5]), format: fmtText,
				kind: !fmtText ? '' : f.includes('vinyl') ? 'Vinyl' : f.includes('cd') ? 'CD' : f.includes('cass') ? 'Cassette' : f.includes('file') ? 'File' : 'Other',
				country: val(v[7]), genres: val(v[8]) ? val(v[8]).split('\u0003') : [], styles: val(v[9]) ? val(v[9]).split('\u0003') : [],
				mid: val(v[11]), rating: parseFloat(v[12]) || 0, plays: 0, tracks: 0, seconds: 0, added: val(v[15]),
				labelId: val(v[16]), artistId: val(v[17]), sig: sigOf(v),
			};
			byKey.set(key, a); albums.push(a); first.push(i);
		}
		a.plays += parseInt(v[13], 10) || 0;
		const len = parseFloat(v[14]) || 0; if (len <= 86400) a.seconds += len; // longer than a day: a broken length in the file
		a.tracks++;
		const added = val(v[15]);
		if (added && (!a.added || added < a.added)) a.added = added;
	}
	const handles = fb.CreateHandleList();
	for (const i of first) handles.Add(lib[i]);
	return { albums, handles, tracks: rows.length, timing: { evalMs: t1 - t0, totalMs: Date.now() - t0 } };
}

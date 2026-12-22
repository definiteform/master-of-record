'use strict';
// Plays, from two components that run together:
//   Playback Statistics (foo_playcount): %play_count%, %first_played%, %last_played%,
//     %added%, %rating%; also its own import and export of statistics.
//   Enhanced Playback Statistics (foo_enhanced_playcount): the date of every play,
//     %played_times_js% (here) and %lastfm_played_times_js% (Last.fm), as JSON lists.
// Counts shown are the larger of the two; Last.fm counts are the larger of Enhanced's,
// any Last.fm tag, and an imported export (core/lastfm.js).
// Since December 2026 Enhanced's Last.fm history pull needs a Last.fm Pro API key: when
// it is refused, its Last.fm fields stay empty. That is shown as "no Last.fm data", never as 0.

const PLAYS_TF_LOCAL = '[%played_times_js%]';
const PLAYS_TF_LFM = '[%lastfm_played_times_js%]';
const PLAYS_MAX_JSON = 2000000; // about 140,000 dates: anything longer is not a play list
const PLAYS_FIRST_MS = Date.UTC(1990, 0, 1);

// One song, however its copies spell it: songArtist(a) + '|' + songTitle(t). These three
// functions are also sent to Home's background job as text (Plays.rules), so they use
// nothing from outside themselves.
function songArtist(artist) {
	let s = String(artist || '');
	if (!/^[\x20-\x7e]*$/.test(s)) s = s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
	s = s.toLowerCase().split(/\s+(?:feat\.?|ft\.?|featuring)\s+|\s*;\s*/)[0].trim().replace(/^the /, '').replace(/, the$/, '');
	return s.replace(/&/g, 'and').replace(/[^\p{L}\p{N}]+/gu, '') || s.trim();
}
function songTitle(title) {
	let s = String(title || '');
	if (!/^[\x20-\x7e]*$/.test(s)) s = s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
	s = s.toLowerCase();
	if (/\s*(?:feat|ft)/.test(s)) s = s.replace(/\s*[([]\s*(?:feat\.?|ft\.?|featuring)\s[^)\]]*[)\]]/g, '').replace(/\s+(?:feat\.?|ft\.?|featuring)\s[^([]*/g, '');
	return s.replace(/&/g, 'and').replace(/[^\p{L}\p{N}]+/gu, '') || s.trim();
}
// How often one song was played, over all its copies (editions, rips). Copies add up, except
// for what they share: Last.fm knows the song but not the edition, so an imported Last.fm
// total sits on every copy in full. It counts once; each copy's plays beyond it are added.
//   recs: the separate play records, { c: count, u: how many of those have no date }
//   L:    Last.fm's total for the song (0: none known, then everything adds up)
function songTotal(recs, L) {
	let sum = 0;
	for (const r of recs) sum += r.c;
	if (recs.length < 2 || !L) return sum;
	// a copy that carries the import: it has about Last.fm's total or more, and the plays
	// it has no dates for are no more than Last.fm explains
	const carries = r => r.u > 0 && r.c >= L * 0.9 && r.u <= L * 1.25 + 2;
	const with_ = recs.filter(carries);
	if (with_.length < 2) return sum;
	let base = L, low = Infinity;
	for (const r of with_) low = Math.min(low, r.c);
	base = Math.min(L, low);
	for (const r of with_) base = Math.max(base, r.u);
	let n = base;
	for (const r of recs) n += with_.includes(r) ? Math.max(0, r.c - base) : r.c;
	return n;
}

const Plays = {
	enhanced() {
		if (this._enh === undefined) { try { this._enh = utils.CheckComponent('foo_enhanced_playcount', true); } catch (e) { this._enh = false; } }
		return this._enh;
	},
	// one play time to milliseconds (Enhanced writes milliseconds; seconds and date text are accepted too)
	ms(v) {
		let t = 0;
		if (typeof v === 'number') t = v < 1e11 ? v * 1000 : v;
		else if (typeof v === 'string' && v && v.length < 40) t = Date.parse(v.replace(' ', 'T'));
		// a play from before 1990 or after tomorrow is a broken value, not a play
		return t >= PLAYS_FIRST_MS && t <= Date.now() + 86400000 ? t : 0;
	},
	dates(js) {
		if (!js || js.length < 3 || js.length > PLAYS_MAX_JSON) return [];
		try { const a = JSON.parse(js); return Array.isArray(a) ? a.map(v => this.ms(v)).filter(Boolean) : []; } catch (e) { return []; }
	},
	// the dated plays of one track here (a personal add-on may know more: see main.js, my-copy.js)
	here(js, artist, title, count) { return this.dates(js); },
	// Home's plays by year and by month (the same add-on may put a fuller `listening` in res, then call done)
	history(res, was, fields, done) {},
	rules: `${songArtist}\n${songTitle}\n${songTotal}\nreturn { songArtist, songTitle, songTotal };`,
	song(artist, title) { const k = songArtist(artist) + '|' + songTitle(title); return this.sameSong[k] || k; },
	sameSong: {},  // songs spelled one way in the files and another on Last.fm (for a personal add-on)
	totalDbs: [],  // more Last.fm totals: databases with a table play(key, t), key from song() (likewise)
	songsLastfm(artist, title) { return 0; }, // the total of one song from those
	// An album over all your editions of it, as Home's last count has it: { n: plays, of: editions },
	// or null when there is only this one. h: any track of it.
	editions(h) {
		const home = App.screens.home;
		if (!home && this.saved === undefined) this.saved = Db.getCache('home'); // Home not opened yet: its last count
		const list = home ? home.data && home.data.editions : this.saved && this.saved.editions;
		if (!list || !h) return null;
		if (!this.albumTf) this.albumTf = fb.TitleFormat('%album artist%$char(1)%album%$char(1)%discogs_release_id%');
		const e = list[this.albumTf.EvalWithMetadb(h).split('\u0001').map(v => (v === '?' ? '' : v)).join('\u0002')];
		return e ? { n: e[0], of: e[1] } : null;
	},
	// "12 plays · 3 on Last.fm"; nothing about Last.fm when there is no count from it
	text(here, lfm, of) { return `${here.toLocaleString()} ${here === 1 ? 'play' : 'plays'}` + (of > 1 ? `, ${of} editions` : '') + (lfm ? `  ·  ${lfm.toLocaleString()} on Last.fm` : ''); },
	// how many plays a list holds, without reading every date
	count(js) {
		if (!js || js.length < 3 || js.length > PLAYS_MAX_JSON) return 0;
		if (js.indexOf('"') >= 0) return this.dates(js).length;
		let n = 1;
		for (let i = 0; i < js.length; i++) if (js.charCodeAt(i) === 44) n++;
		return n;
	},
	// { year: plays } for one or more lists of times
	byYear(...lists) {
		const out = {};
		for (const l of lists) for (const t of l) { const y = new Date(t).getFullYear(); out[y] = (out[y] || 0) + 1; }
		return out;
	},
	// The bars for a history of plays, chosen by how far back it goes (not by calendar year,
	// which would turn to two bars on 1 January): weeks up to four months, months up to two
	// years, then years. Returns { unit, from: [start of each bar, ms] }, or null with no dates.
	axis(...lists) {
		let lo = Infinity, hi = Date.now();
		for (const l of lists) for (const t of l) { if (t < lo) lo = t; if (t > hi) hi = t; }
		if (lo === Infinity) return null;
		const a = new Date(lo), b = new Date(hi), months = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth() + 1;
		const unit = hi - lo <= 112 * 86400000 ? 'week' : months <= 24 ? 'month' : 'year', from = [];
		if (unit === 'week') {
			const monday = d => new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getDay() + 6) % 7), end = monday(b), first = monday(a);
			for (let i = 0; i < 8 || new Date(end.getFullYear(), end.getMonth(), end.getDate() - 7 * i) >= first; i++) from.unshift(new Date(end.getFullYear(), end.getMonth(), end.getDate() - 7 * i).getTime());
		} else if (unit === 'month') for (let i = 0; i < months; i++) from.push(new Date(a.getFullYear(), a.getMonth() + i, 1).getTime());
		else for (let y = a.getFullYear(); y <= b.getFullYear(); y++) from.push(new Date(y, 0, 1).getTime());
		return { unit, from };
	},
	// how many plays fall in each bar
	bars(axis, list) {
		const n = axis.from.map(() => 0);
		for (const t of list) {
			let lo = 0, hi = n.length - 1;
			while (lo < hi) { const m = (lo + hi + 1) >> 1; if (axis.from[m] <= t) lo = m; else hi = m - 1; }
			n[lo]++;
		}
		return n;
	},
	// "Most in 2019 (34) · 2021 (12) · 2024 (9)"
	yearsText(years, top = 4) {
		const e = Object.entries(years).sort((a, b) => b[1] - a[1]);
		if (!e.length) return '';
		return e.slice(0, top).map(([y, n], i) => (i ? '' : 'Most in ') + `${y} (${n.toLocaleString()})`).join('  ·  ') + (e.length > top ? `  ·  ${e.length} years in all` : '');
	},
	stamp(t) {
		if (!t) return '';
		const d = new Date(t);
		return `${d.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]} ${d.getFullYear()}`;
	},
};

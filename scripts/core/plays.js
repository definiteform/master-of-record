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

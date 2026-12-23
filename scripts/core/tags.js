'use strict';
// How the skin reads Discogs data, matched to foo_discogger's tag mapping:
// - DISCOGS_RELEASED_RAW: the release date as Discogs gives it (YYYY-MM-DD,
//   sometimes YYYY-00-00 or YYYY). The one to sort by.
// - DISCOGS_RELEASED: human text ("29 Jun 2009") or just the year. Its last four
//   characters are the year in both forms. Files without the raw date sort by it.
// - DATE: the master's (original) year when there is one, else the release year.
// - Vinyl positions (A1, B2) are in TRACKNUMBER and VINYLTRACK; other taggers
//   use DISCOGS_TRACK_POSITION. Whichever holds a side position is shown.
// - Genre and style: plain GENRE / STYLE (DISCOGS_GENRE / DISCOGS_STYLE if present).

const TAG = {};
TAG.YEAR = '$if(%discogs_released_raw%,$left(%discogs_released_raw%,4),$if(%discogs_released%,$right(%discogs_released%,4),$left(%date%,4)))';
// "29 Jun 2009" as 2009-06-29, "Jun 2009" as 2009-06, "2009" as it is
const TAG_WRITTEN = "$puts(dl,$len(%discogs_released%))$puts(dm,$ifgreater($get(dl),7,$strstr(janfebmaraprmayjunjulaugsepoctnovdec,$lower($substr(%discogs_released%,$sub($get(dl),7),$sub($get(dl),5)))),0))"
	+ "$right(%discogs_released%,4)$ifgreater($get(dm),0,-$num($div($add($get(dm),2),3),2)$ifgreater($get(dl),9,-$num($left(%discogs_released%,2),2),),)";
// sortable full date; releases with no date at all go last
TAG.DATE_SORT = '$if(%discogs_released_raw%,$left(%discogs_released_raw%,10),$if(%discogs_released%,' + TAG_WRITTEN + ',$if2($left($if3(%original release date%,%originaldate%,%date%,),10),9999)))';
TAG.RELEASED_SHOW = '$if2(%discogs_released%,%discogs_released_raw%)';
// Whichever of these holds a side-and-number position (A1, B2, AA1) wins, so a plain number in
// another tag never hides it; with no such position, the first one present, as before.
(function () {
	const isSide = v => '$not($strcmp($upper($left($get(' + v + '),1)),$lower($left($get(' + v + '),1))))';
	TAG.POS = '$puts(pa,$meta(discogs_track_position))$puts(pb,$meta(vinyltrack))$puts(pc,$meta(tracknumber))'
		+ '$if(' + isSide('pa') + ',$get(pa),$if(' + isSide('pb') + ',$get(pb),$if(' + isSide('pc') + ',$get(pc),'
		+ '$if2(%discogs_track_position%,$if2(%vinyltrack%,%tracknumber%)))))';
})();
// A1, A2 ... B1 sort by side then number; plain numbers sort numerically
TAG.POS_SORT = '$puts(p,' + TAG.POS + ')$if($strcmp($num($left($get(p),1),1),$left($get(p),1)),0$num($get(p),3),$upper($left($get(p),1))$num($substr($get(p),2,9),3))';
TAG.GENRE = '$if2(%discogs_genre%,%genre%)';
TAG.STYLE = '$if2(%discogs_style%,%style%)';

// ---- Discogs text helpers (credits, notes, profiles)

// "Producer - A. Name, Mixed By - B. Name, C. Name" -> [[role, [names]], ...]
// Discogs joins a person's several roles with commas too ("Producer, Mixed By - A. Name"),
// so a comma piece that reads like a role, followed by a "role - name" piece, is a role.
const ROLE_RE = /\b(by|producer|engineer|artwork|design|photograph|vocals?|featuring|remix|guitar|bass|drums|keyboards?|synth|piano|notes|layout|master|mix|perform|instruments?|program|strings|horns|percussion|sax|trumpet|violin|cello|choir|lacquer|arrang|compos|lyric|written|edit|direct|co-|executive)/i;
// Discogs' number after a name it already has: "Warp (2)" (see core/names.js)
const NAME_NUM = /\s\(\d{1,4}\)(?=$|[\s,;&/\u00B7|)\]\u0001-\u0003])/g;

function parseCredits(s) {
	if (!s) return [];
	const out = [], byRole = new Map();
	const add = (role, name) => {
		if (!byRole.has(role)) { byRole.set(role, []); out.push([role, byRole.get(role)]); }
		const list = byRole.get(role);
		name = name.replace(NAME_NUM, '');
		if (!list.includes(name)) list.push(name);
	};
	if (s.length > 20000) s = s.slice(0, 20000); // a very long tag cannot slow the screen down
	const pieces = s.split(/,\s*|;\s*|\r?\n/).map(p => p.trim()).filter(Boolean);
	let roles = ['Credit'], pending = [];
	pieces.forEach((p, i) => {
		const m = /^(.+?)\s+[-\u2013]\s+(.+)$/.exec(p);
		if (m) { roles = pending.concat(m[1].trim()); pending = []; add_all(m[2].trim()); return; }
		const next = pieces[i + 1];
		if (ROLE_RE.test(p) && next && (/\s[-\u2013]\s/.test(next) || ROLE_RE.test(next))) { pending.push(p); return; }
		add_all(p);
	});
	function add_all(name) { for (const r of roles) add(r, name); }
	return out;
}

// Discogs notes use tags like [a=Artist], [l=Label], [r=123], [url=...]text[/url], [b]..[/b].
function cleanDiscogsMarkup(s) {
	if (!s) return '';
	if (s.length > 20000) s = s.slice(0, 20000) + '…'; // keeps the clean-up quick on any tag
	return s.replace(/\[url=[^\]]*\]([\s\S]*?)\[\/url\]/gi, '$1')
		.replace(/\[(a|l|m)=([^\]]+)\]/gi, (m0, k, n) => n.replace(NAME_NUM, ''))
		.replace(/\[r=?(\d+)\]/gi, 'release $1').replace(/\[m(\d+)\]/gi, 'master $1')
		.replace(/\[(a|l)(\d+)\]/gi, '')
		.replace(/\[\/?(b|i|u|s)\]/gi, '')
		.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// foo_discogger writes artist lists (aliases, members, groups, URLs) as one
// joined value; split on "; " (or ", " when there is no semicolon).
function splitDiscogsList(s) {
	if (!s) return [];
	const parts = s.includes(';') ? s.split(/\s*;\s*/) : s.includes('\n') ? s.split(/\s*\r?\n\s*/) : s.split(/,\s+/);
	return [...new Set(parts.map(p => p.trim()).filter(Boolean))];
}

// DISCOGS_LABEL / DISCOGS_CATALOG hold every label of a release in one value
// ("Label A, Label B"); split them for lists and the Library's label column.
function splitLabels(s) {
	if (!s) return [];
	return [...new Set(String(s).split(/\u0003|\r?\n|,\s+/).map(v => v.trim()).filter(Boolean))];
}

'use strict';
// What a release was issued on, as a small picture of the real thing: a vinyl record,
// a CD, a cassette, a reel of tape, or a digital file. Drawn from SVG (no image files,
// see-through around the object) and turned into bitmaps once per size. The parts that
// turn in real life turn while the music plays: the record, the CD, the reel, the
// cassette's hubs (tape hubs anticlockwise); a file's level bars move.

const Media = (() => {
	// ---------------------------------------------------------------- shapes (64 x 64)
	const f = n => Math.round(n * 100) / 100;
	const circ = (cx, cy, r) => `M${f(cx - r)} ${f(cy)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`;
	const pt = (r, a, cx = 32, cy = 32) => [f(cx + r * Math.cos(a * Math.PI / 180)), f(cy + r * Math.sin(a * Math.PI / 180))];
	// a ring piece from angle a0 to a1 (degrees, 0 = right, clockwise), between radii r0 and r1
	const sector = (r0, r1, a0, a1, cx = 32, cy = 32) => {
		const big = a1 - a0 > 180 ? 1 : 0, [x0, y0] = pt(r1, a0, cx, cy), [x1, y1] = pt(r1, a1, cx, cy), [x2, y2] = pt(r0, a1, cx, cy), [x3, y3] = pt(r0, a0, cx, cy);
		return `M${x0} ${y0}A${r1} ${r1} 0 ${big} 1 ${x1} ${y1}L${x2} ${y2}A${r0} ${r0} 0 ${big} 0 ${x3} ${y3}Z`;
	};
	const svg = (body, defs = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${defs ? '<defs>' + defs + '</defs>' : ''}${body}</svg>`;

	// ---------------------------------------------------------------- vinyl
	// A black disc with fine grooves, the brighter bands between tracks, a smooth
	// run-out near the paper label, and the spindle hole. The light catches the
	// grooves in a bow-tie that stays still while the record turns.
	function vinyl(label1, label2) {
		const defs = `<radialGradient id="d" cx="32" cy="32" r="31" gradientUnits="userSpaceOnUse"><stop offset="0.35" stop-color="#202026"/><stop offset="0.96" stop-color="#0d0d10"/><stop offset="1" stop-color="#40404a"/></radialGradient>
			<linearGradient id="l" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${label1}"/><stop offset="1" stop-color="${label2}"/></linearGradient>`;
		let grooves = '';
		for (let r = 29.6; r > 12.4; r -= 0.9) grooves += `<circle cx="32" cy="32" r="${f(r)}" fill="none" stroke="#ffffff" stroke-opacity="0.06" stroke-width="0.3"/>`;
		for (const r of [25.4, 21.2, 17]) grooves += `<circle cx="32" cy="32" r="${r}" fill="none" stroke="#ffffff" stroke-opacity="0.16" stroke-width="0.7"/>`; // between tracks
		const disc = svg(`<path fill-rule="evenodd" fill="url(#d)" stroke="#62626e" stroke-width="0.7" d="${circ(32, 32, 31)}${circ(32, 32, 1.2)}"/>${grooves}
			<path fill-rule="evenodd" fill="url(#l)" d="${circ(32, 32, 10.2)}${circ(32, 32, 1.2)}"/>
			<rect x="28" y="24.4" width="8" height="2.4" rx="0.4" fill="#ffffff" fill-opacity="0.8"/>
			<rect x="24.6" y="28.4" width="4.4" height="0.8" fill="#ffffff" fill-opacity="0.45"/><rect x="35" y="28.4" width="4.4" height="0.8" fill="#ffffff" fill-opacity="0.45"/>
			<rect x="25.4" y="35.2" width="13.2" height="0.9" fill="#ffffff" fill-opacity="0.6"/>
			<rect x="27.6" y="37.4" width="8.8" height="0.8" fill="#ffffff" fill-opacity="0.45"/>`, defs);
		const sheen = svg(`<path d="${sector(11.5, 30.4, 205, 235)}" fill="#ffffff" fill-opacity="0.13"/><path d="${sector(11.5, 30.4, 25, 55)}" fill="#ffffff" fill-opacity="0.09"/>
			<path d="${sector(11.5, 30.4, 212, 226)}" fill="#ffffff" fill-opacity="0.08"/>`);
		return { layers: [{ svg: disc, spin: 200 }, { svg: sheen }] };
	}

	// ---------------------------------------------------------------- CD
	// The silver read side: the clear centre with its stacking ring, the mirror band,
	// the data area with the rainbow the light makes on it. (The light really stays where it is,
	// and does so in the large picture; in a small one it turns, or nothing would seem to.)
	function cd(kind) {
		const tint = kind === 'sacd' ? ['#efe1b0', '#fff6dc', '#cdb46a'] : kind === 'video' ? ['#cfe0f6', '#f2f7ff', '#8fb0dc'] : ['#d7dbe2', '#f6f7f9', '#aeb4be'];
		const defs = `<linearGradient id="s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${tint[0]}"/><stop offset="0.5" stop-color="${tint[1]}"/><stop offset="1" stop-color="${tint[2]}"/></linearGradient>
			<linearGradient id="r1" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5ee7ff"/><stop offset="0.35" stop-color="#b77bff"/><stop offset="0.65" stop-color="#ff6fae"/><stop offset="1" stop-color="#ffe066"/></linearGradient>
			<linearGradient id="r2" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="#7dffb2"/><stop offset="0.4" stop-color="#5ec8ff"/><stop offset="1" stop-color="#d48bff"/></linearGradient>`;
		const body = `<path fill-rule="evenodd" fill="url(#s)" stroke="#8d939d" stroke-width="0.6" d="${circ(32, 32, 31)}${circ(32, 32, 11)}"/>
			<path fill-rule="evenodd" fill="#ffffff" fill-opacity="0.14" stroke="#ffffff" stroke-opacity="0.45" stroke-width="0.4" d="${circ(32, 32, 11)}${circ(32, 32, 3.9)}"/>
			<circle cx="32" cy="32" r="7.6" fill="none" stroke="#ffffff" stroke-opacity="0.35" stroke-width="0.6"/>
			<circle cx="32" cy="32" r="12.6" fill="none" stroke="#ffffff" stroke-opacity="0.7" stroke-width="1.6"/>
			<circle cx="32" cy="32" r="27.2" fill="none" stroke="#000000" stroke-opacity="0.08" stroke-width="0.5"/>`;
		const light = `<path d="${sector(13.6, 30.4, 300, 345)}" fill="url(#r1)" fill-opacity="0.55"/>
			<path d="${sector(13.6, 30.4, 120, 165)}" fill="url(#r2)" fill-opacity="0.45"/>
			<path d="${sector(13.6, 30.4, 318, 326)}" fill="#ffffff" fill-opacity="0.5"/>`;
		// the print on the mirror band, which shows that the disc turns
		const print = `<path d="${sector(11.6, 13.2, 190, 300)}" fill="#3c4250" fill-opacity="0.75"/><path d="${sector(11.6, 13.2, 40, 62)}${sector(11.6, 13.2, 70, 78)}${sector(11.6, 13.2, 86, 108)}" fill="#3c4250" fill-opacity="0.75"/>`;
		return { layers: [{ svg: svg(body, defs) }, { svg: svg(light + print, defs), spin: 200 }], still: svg(body + light, defs) };
	}

	// ---------------------------------------------------------------- reel of tape
	// A metal (NAB) reel seen from the front: aluminium flange, three windows onto the
	// brown tape pack, the black hub with its three slots and six screws, a label.
	function reel() {
		const defs = `<linearGradient id="m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f1f2f4"/><stop offset="0.55" stop-color="#cfd2d6"/><stop offset="1" stop-color="#a9adb3"/></linearGradient>
			<radialGradient id="t" cx="32" cy="32" r="24" gradientUnits="userSpaceOnUse"><stop offset="0.5" stop-color="#4a3228"/><stop offset="1" stop-color="#2a1d18"/></radialGradient>`;
		let windows = '', screws = '';
		for (const a of [210, 330, 90]) {
			windows += `<path d="${sector(12.6, 27, a - 27, a + 27)}" fill="#7d8187"/>`; // far flange beyond the tape
			windows += `<path d="${sector(12.6, 23.5, a - 27, a + 27)}" fill="url(#t)"/>`;
			windows += `<path d="${sector(12.6, 27, a - 27, a + 27)}" fill="none" stroke="#8a8e94" stroke-width="0.5"/>`;
		}
		for (let k = 0; k < 6; k++) { const [x, y] = pt(12, k * 60 + 30); screws += `<circle cx="${x}" cy="${y}" r="0.85" fill="#e6e8eb" stroke="#80858c" stroke-width="0.3"/>`; }
		let slots = '';
		for (const a of [0, 120, 240]) slots += `<path d="${sector(6.2, 7.6, a - 7, a + 7)}" fill="#3a3a40"/>`;
		const body = `<path fill-rule="evenodd" fill="url(#m)" stroke="#8c9096" stroke-width="0.6" d="${circ(32, 32, 31)}${circ(32, 32, 6.2)}"/>${windows}
			<path fill-rule="evenodd" fill="#17171a" d="${circ(32, 32, 9.6)}${circ(32, 32, 6.2)}"/>${slots}${screws}
			<rect x="27.6" y="3.6" width="8.8" height="7.6" fill="#121214"/><rect x="29" y="5" width="6" height="0.9" fill="#ffffff" fill-opacity="0.8"/><rect x="29.6" y="7.8" width="4.8" height="0.7" fill="#ffffff" fill-opacity="0.5"/>`;
		const sheen = svg(`<path d="${sector(27, 30.6, 200, 250)}" fill="#ffffff" fill-opacity="0.35"/>`);
		return { layers: [{ svg: svg(body, defs), spin: -140 }, { svg: sheen }] };
	}

	// ---------------------------------------------------------------- cassette
	// A compact cassette (100 x 63 mm): dark shell with corner screws, the paper label
	// with its coloured band and writing lines, the window onto the tape packs between
	// the two toothed hubs, and the trapezoid at the bottom with its five openings.
	const HUBS = [[18.4, 31.2], [45.6, 31.2]];
	function cassette() {
		const defs = `<linearGradient id="sh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#34343c"/><stop offset="1" stop-color="#1b1b20"/></linearGradient>
			<linearGradient id="bd" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffcf3f"/><stop offset="0.5" stop-color="#ff7a3c"/><stop offset="1" stop-color="#ff3f8e"/></linearGradient>
			<clipPath id="w"><rect x="24.2" y="26.2" width="15.6" height="10" rx="1.6"/></clipPath>`;
		let screws = '';
		for (const [x, y] of [[5, 16], [59, 16], [5, 47.6], [59, 47.6], [32, 48.6]]) screws += `<circle cx="${x}" cy="${y}" r="0.9" fill="#8a8a94"/>`;
		const body = `<rect x="2" y="12.6" width="60" height="38" rx="2.6" fill="url(#sh)" stroke="#5c5c68" stroke-width="0.6"/>
			<rect x="6.4" y="15.4" width="51.2" height="24.6" rx="1.4" fill="#f3eee2"/>
			<rect x="6.4" y="15.4" width="51.2" height="4.6" rx="1.4" fill="url(#bd)"/><rect x="6.4" y="18.2" width="51.2" height="1.8" fill="url(#bd)"/>
			<rect x="8" y="16.2" width="3" height="3" fill="#ffffff" fill-opacity="0.85"/>
			<line x1="13" y1="23.4" x2="55" y2="23.4" stroke="#a49e90" stroke-width="0.4"/>
			<rect x="24.2" y="26.2" width="15.6" height="10" rx="1.6" fill="#141418" fill-opacity="0.9"/>
			<g clip-path="url(#w)"><circle cx="${HUBS[0][0]}" cy="${HUBS[0][1]}" r="10.6" fill="#6b4532"/><circle cx="${HUBS[0][0]}" cy="${HUBS[0][1]}" r="10.6" fill="none" stroke="#9a6a4c" stroke-width="0.5"/><circle cx="${HUBS[1][0]}" cy="${HUBS[1][1]}" r="7.6" fill="#6b4532"/><circle cx="${HUBS[1][0]}" cy="${HUBS[1][1]}" r="7.6" fill="none" stroke="#9a6a4c" stroke-width="0.5"/></g>
			<rect x="24.2" y="26.2" width="15.6" height="10" rx="1.6" fill="none" stroke="#ffffff" stroke-opacity="0.25" stroke-width="0.4"/>
			<circle cx="${HUBS[0][0]}" cy="${HUBS[0][1]}" r="4.6" fill="#1a1a1f"/><circle cx="${HUBS[1][0]}" cy="${HUBS[1][1]}" r="4.6" fill="#1a1a1f"/>
			<path d="M13.6 50.6L16.6 43.4H47.4L50.4 50.6Z" fill="#26262d" stroke="#5c5c68" stroke-width="0.5"/>
			<circle cx="19.4" cy="47.4" r="1.15" fill="#0b0b0d"/><circle cx="44.6" cy="47.4" r="1.15" fill="#0b0b0d"/>
			<rect x="23.4" y="45.8" width="3.4" height="3" fill="#0b0b0d"/><rect x="37.2" y="45.8" width="3.4" height="3" fill="#0b0b0d"/><rect x="29.6" y="45.2" width="4.8" height="3.6" fill="#0b0b0d"/>${screws}`;
		// a hub: white ring with six teeth pointing in (drawn 16 x 16, centred)
		let teeth = '';
		for (let k = 0; k < 6; k++) teeth += `<path d="${sector(2.45, 3.1, k * 60 - 10, k * 60 + 10, 8, 8)}" fill="#f4f4f6"/>`;
		const hub = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill-rule="evenodd" fill="#f4f4f6" d="${circ(8, 8, 4.2)}${circ(8, 8, 3.05)}"/>${teeth}</svg>`;
		return { layers: [{ svg: svg(body, defs) }, ...HUBS.map(([x, y]) => ({ svg: hub, spin: -160, at: [x, y, 8.4] }))] };
	}

	// ---------------------------------------------------------------- digital file
	// Level bars in a gradient; they move with the music.
	const BARS = [0.34, 0.62, 0.9, 0.56, 0.78, 0.44, 0.7, 0.3];
	function file() {
		const defs = `<linearGradient id="g" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#22d3a6"/><stop offset="1" stop-color="#5b8cff"/></linearGradient>`;
		let bars = '';
		BARS.forEach((h, i) => { const H = 44 * h; bars += `<rect x="${f(6 + i * 6.8)}" y="${f(32 - H / 2)}" width="4.4" height="${f(H)}" rx="2.2" fill="url(#g)"/>`; });
		return { layers: [{ svg: svg(bars, defs) }], bars: true, defs };
	}

	const KINDS = {
		vinyl: () => vinyl('#ff7a45', '#e8336d'),
		shellac: () => vinyl('#d9a441', '#8a5a2b'),
		cd: () => cd('cd'), sacd: () => cd('sacd'), video: () => cd('video'),
		reel: reel, cassette: cassette, file: file,
	};
	const NAMES = { vinyl: 'Vinyl', shellac: 'Shellac (78)', cd: 'CD', sacd: 'SACD', video: 'DVD or Blu-ray', reel: 'Reel-to-reel tape', cassette: 'Cassette', file: 'Digital file' };

	// Discogs' format text ("Vinyl, LP, Album", "CD, Album", "File, FLAC", "Reel-To-Reel, 7\"")
	function kindOf(format) {
		const s = String(format || '').toLowerCase().split(/\s*\+\s*|\u0003/)[0];
		if (!s) return '';
		if (/reel/.test(s)) return 'reel';
		if (/cass|8-track|cartridge|microcassette/.test(s)) return 'cassette';
		if (/shellac/.test(s)) return 'shellac';
		if (/vinyl|lathe|flexi|acetate|lp\b/.test(s)) return 'vinyl';
		if (/sacd/.test(s)) return 'sacd';
		if (/blu-?ray|dvd/.test(s)) return 'video';
		if (/\bcd|hdcd|minidisc|disc/.test(s)) return 'cd';
		if (/file|digital|web|stream/.test(s)) return 'file';
		return '';
	}

	// bitmaps, made once per kind and size
	const cache = new Map();
	function bitmap(key, xml, size) {
		const k = key + '@' + size;
		if (!cache.has(k)) {
			let img = null;
			try { img = gdi.LoadSVG(xml, size); } catch (e) { log('media icon failed:', key, e.message); }
			cache.set(k, img);
		}
		return cache.get(k);
	}
	const defsOf = new Map();
	function def(kind) { if (!defsOf.has(kind)) defsOf.set(kind, KINDS[kind] ? KINDS[kind]() : null); return defsOf.get(kind); }

	// a level bar of the file icon, at one of 12 heights
	function bar(level, w, size) {
		const H = Math.max(4.4, 44 * level / 12);
		const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4.4 44"><defs><linearGradient id="g" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#22d3a6"/><stop offset="1" stop-color="#5b8cff"/></linearGradient></defs><rect x="0" y="${f(22 - H / 2)}" width="4.4" height="${f(H)}" rx="2.2" fill="url(#g)"/></svg>`;
		return bitmap('bar' + level, xml, w);
	}

	const angle = (l, t) => (l.spin && t ? ((t * l.spin) % 360 + 360) % 360 : 0);

	return {
		NAMES, kindOf,
		still(kind) { return def(kind).still; }, // a CD without the print that turns
		name(kind) { return NAMES[kind] || ''; },
		moves(kind) { const d = def(kind); return !!(d && (d.bars || d.layers.some(l => l.spin))); },
		// draw at x, y in a size x size square; t = seconds of play (0 = still)
		draw(gr, kind, x, y, size, t = 0) {
			const d = def(kind);
			if (!d || size < 4) return;
			if (d.bars && t) {
				const s = size / 64, bw = Math.max(1, Math.round(4.4 * s)), full = Math.round(44 * s);
				BARS.forEach((h, i) => {
					const v = Math.max(0.12, Math.min(1, h * (0.55 + 0.45 * Math.abs(Math.sin(t * (2.1 + i * 0.37) + i * 1.7)))));
					const img = bar(Math.max(1, Math.round(v * 12)), bw, size);
					if (img) gr.DrawImage(img, Math.round(x + (6 + i * 6.8) * s), Math.round(y + 10 * s), bw, full, 0, 0, img.Width, img.Height);
				});
				return;
			}
			d.layers.forEach((l, i) => {
				if (l.at) {
					const [cx, cy, r] = l.at, w = Math.round(2 * r * size / 64), img = bitmap(kind + i, l.svg, w);
					if (img) gr.DrawImage(img, Math.round(x + cx * size / 64 - w / 2), Math.round(y + cy * size / 64 - w / 2), w, w, 0, 0, img.Width, img.Height, angle(l, t));
					return;
				}
				const img = bitmap(kind + i, l.svg, size);
				if (img) gr.DrawImage(img, x, y, size, size, 0, 0, img.Width, img.Height, angle(l, t));
			});
		},
	};
})();

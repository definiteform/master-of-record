'use strict';
// Turns a large disc without the work of turning it. Rotating a picture of 600 x 600 points
// takes 13 ms, too long 30 times a second; showing one that is ready takes 0.3 ms. So what is
// on the disc repeats itself two to four times on the way round, each position of that part of
// a turn is drawn once, when it first comes up, and from then on it is only shown again. What does
// not repeat (the label, the print in the middle) is small and gets a position for the whole turn.
// Windows' own clock ticks every 15.6 ms, and there is a position for every tick, so the turning is even.

const Turntable = (() => {
	const TICK = 15.625, MOST = 64 * 1048576; // a tick in ms; memory for the positions (a very large disc gets fewer)
	const sets = new Map(); // name -> { key, w, h, pics }
	let tick = 0, last = 0;
	return {
		// the clock moved on; a step that came late is made up for, a long pause is not
		step() { const now = Date.now(), t = (now - last) / TICK; last = now; tick += t > 0 && t < 16 ? t : 2; },
		// where a disc stands: rpm, how often its surface repeats in a turn, the size drawn.
		// d: size of the part that does not repeat. n: positions there are, i: the one now, all and at: the same for a whole turn, deg: the angle
		at(rpm, fold, w, h, d) {
			let every = 1, n = 1;
			for (; every < 8; every++) { n = Math.max(2, Math.round(360 / fold / (rpm * 6 * TICK / 1000 * every))); if (n * (w * h + fold * d * d) * 4 <= MOST) break; }
			const all = n * fold, at = Math.floor(tick / every) % all;
			return { n, i: at % n, all, at, deg: at * 360 / all, step: 360 / all };
		},
		// the picture of one position; draw(g) makes it when it is not there yet. clear: the colour under it, none for a see-through one
		pic(name, key, i, w, h, clear, draw) {
			let s = sets.get(name);
			if (!s || s.w !== w || s.h !== h) sets.set(name, s = { key, w, h, pics: [], spare: [] });
			else if (s.key !== key) { s.key = key; if (clear !== undefined) s.spare.push(...s.pics.filter(Boolean)); s.pics = []; } // the same size: drawn over
			if (!s.pics[i]) {
				const im = s.spare.pop() || gdi.CreateImage(w, h), g = im.GetGraphics();
				if (clear !== undefined) g.FillSolidRect(0, 0, w, h, clear);
				g.SetInterpolationMode(7); draw(g); im.ReleaseGraphics(g); s.pics[i] = im;
			}
			return s.pics[i];
		},
		clear() { sets.clear(); },
		get bytes() { let b = 0; for (const s of sets.values()) b += (s.pics.filter(Boolean).length + s.spare.length) * s.w * s.h * 4; return b; },
	};
})();

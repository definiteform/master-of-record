'use strict';
// F1: every keyboard shortcut, in groups. Two columns where the window has the room.

PANELS.keys = class KeysPanel extends Panel {
	get groups() {
		return [
			['Go to', [...NAV_ITEMS.map(n => (n.id === 'now' ? [n.key, 'Ctrl+J', n.label] : [n.key, n.label])), ['Ctrl+K', '/', 'Search'], ['Ctrl+M', 'Mini player'], ['F5', 'Refresh covers'], ['F1', 'This list']]],
			['Playing', [['Space', 'Play or pause'], ['Ctrl+\u2190', 'Ctrl+\u2192', 'Previous, next song'], ['Ctrl+\u2191', 'Ctrl+\u2193', 'Volume']]],
			['Now playing, mini player', [['\u2190', '\u2192', 'Back, forward 5 seconds']]],
			['Playlist', [['\u2191', '\u2193', 'Move (Shift: select)'], ['Enter', 'Play what is selected'], ['\u2190', '\u2192', 'Collapse, expand'], ['J', 'Go to the song that is playing'], ['G', 'Group by'], ['Ctrl+A', 'Select everything'], ['Esc', 'Clear the selection'], ['Delete', 'Remove from the playlist'], ['Ctrl+Z', 'Ctrl+Y', 'Undo, redo']]],
			['Library', [['\u2191', '\u2193', '\u2190', '\u2192', 'Move between releases'], ['Enter', 'Play'], ['Shift+Enter', 'Add to the playlist'], ['F', 'Filter (Details too)'], ['Ctrl +', 'Ctrl \u2212', 'Bigger, smaller covers']]],
			['Scrolling', [['PgUp', 'PgDn', 'One page'], ['Home', 'End', 'Top, bottom']]],
		];
	}
	key(vkey) {
		if (vkey === 0x70) { this.hide(); return true; }
		if (vkey === 0x26 || vkey === 0x28) { this.wheel(vkey === 0x26 ? 1 : -1); return true; }
		if (vkey === 0x24 || vkey === 0x23) { this.wheel(vkey === 0x24 ? 1e5 : -1e5); return true; }
		return super.key(vkey);
	}
	paint(gr) {
		const c = Theme.c, f = Theme.f, rh = gu(3.5), head = gu(4), gap = gu(2), G = this.groups, tall = g => head + g[1].length * rh + gap;
		const wide = this.app.w >= gu(96), half = wide ? [[G[0], G[1]], [G[3], G[2]], [G[4], G[5]]] : [G];
		const inner = Math.max(...half.map(col => col.reduce((s, g) => s + tall(g), 0))) - gap;
		const I = this.frame(gr, gu(wide ? 150 : 60), inner + gu(12), 'Keyboard shortcuts', 'On Home, letters start a search instead');
		const R = this.listR = { x: I.x, y: I.y, w: I.w, h: Math.max(0, I.end - gu(1) - I.y) }, between = gu(4), w = Math.floor((R.w - gu(1.5) - between * (half.length - 1)) / half.length);
		this.contentH = inner; this.scroll = this.clamp(this.scroll);
		gr.PushClip(R.x, R.y, R.w, R.h);
		half.forEach((col, n) => {
			const x = R.x + n * (w + between), kw = Math.min(gu(16), Math.floor(w * 0.42));
			let y = Math.round(R.y - this.scroll);
			for (const [name, list] of col) {
				txt(gr, name, f.bodyBold, c.accent, x, y, w, head);
				y += head;
				for (const row of list) {
					let kx = x;
					for (const k of row.slice(0, -1)) {
						const cw = Math.max(gu(2.75), textW(gr, k, f.small) + gu(1.25));
						roundRect(gr, kx, y + px(3), cw, rh - px(6), px(5), c.raised);
						txt(gr, k, f.small, c.text, kx, y + px(3), cw, rh - px(6), DT.center | DT_LINE);
						kx += cw + px(4);
					}
					const tx = Math.max(x + kw, kx + gu(1));
					txt(gr, row[row.length - 1], f.small, c.dim, tx, y, x + w - tx, rh);
					y += rh;
				}
				y += gap;
			}
		});
		gr.PopClip();
		this.sb.paint(gr, R, this.scroll, this.contentH);
	}
};

'use strict';
// Windowless frame: the skin draws its own top strip (drag to move, double-click
// to maximise) with minimise / maximise / close, and hides foobar2000's own title
// bar, menu, toolbars and status bar. The window keeps its native frame without
// a caption, so Windows 11 still gives it rounded corners, a shadow and resizing.
// "Settings › Window › Show foobar2000 title bar and toolbars" undoes it.

// Frame styles (same values as JSplitter's Flags.FrameStyle).
const FRAME = { Default: 0, NoCaption: 1, NoBorder: 2 };
const WIN_ICON = { min: '\uE921', max: '\uE922', restore: '\uE923', close: '\uE8BB', menu: '\uE700' };

const Frame = {
	apply() {
		const on = Settings.get('window.frameless');
		try { if (fb.Window) fb.Window.FrameStyle = on ? FRAME.NoCaption : FRAME.Default; } catch (e) { log('frame style failed:', e.message); }
		// Find Columns UI's View menu toggles by name, whatever its exact menu path is.
		let cmds = [];
		try { cmds = JSON.parse(fb.EnumerateMainMenuCommands()); } catch (e) { log('menu list failed:', e.message); }
		const wanted = cmds.filter(c => /^View\//i.test(c.FullPath) && /(toolbars|status bar|status pane)$/i.test(c.FullPath));
		if (!wanted.length) log('no toolbar/status commands found; View items:', cmds.filter(c => /^View\//i.test(c.FullPath)).map(c => c.FullPath).join(' | '));
		for (const c of wanted) {
			try { if (fb.IsMainMenuCommandChecked(c.FullPath) === on) fb.RunMainMenuCommand(c.FullPath); } catch (e) { log('could not toggle', c.FullPath + ':', e.message); }
		}
	},
};


class TitleBar {
	constructor(app) { this.app = app; this.rect = null; this.btn = {}; this.hover = ''; }

	layout(x, y, w, h) {
		this.rect = { x, y, w, h };
		const bw = gu(6);
		this.btn = {
			close: { x: x + w - bw, y, w: bw, h, tip: 'Close' },
			max: { x: x + w - bw * 2, y, w: bw, h, tip: 'Maximise' },
			min: { x: x + w - bw * 3, y, w: bw, h, tip: 'Minimise' },
			menu: { x, y, w: gu(10), h, tip: 'foobar2000 menu' },
		};
		try { if (fb.Window && Settings.get('window.frameless')) fb.Window.SetMaximizeButtonArea(this.btn.max.x, y, bw, h); } catch (e) { /* older JSplitter */ }
	}

	visible() { return Settings.get('window.frameless'); }

	paint(gr) {
		const c = Theme.c, f = Theme.f, r = this.rect;
		gr.FillSolidRect(r.x, r.y, r.w, r.h, c.side);
		txt(gr, WIN_ICON.menu, f.icon, this.hover === 'menu' ? c.text : c.dim, r.x, r.y, gu(10), r.h, DT.center | DT_LINE);
		txt(gr, MOR.name, f.small, c.faint, r.x + gu(11), r.y, px(300), r.h);
		const maxed = fb.Window && fb.Window.IsMaximized;
		for (const k of ['min', 'max', 'close']) {
			const b = this.btn[k];
			if (this.hover === k) gr.FillSolidRect(b.x, b.y, b.w, b.h, k === 'close' ? rgb(196, 43, 28) : c.hover);
			const icon = k === 'max' ? (maxed ? WIN_ICON.restore : WIN_ICON.max) : WIN_ICON[k];
			txt(gr, icon, gdi.Font(f.icon.Name, px(10)), this.hover === k && k === 'close' ? rgb(255, 255, 255) : c.dim, b.x, b.y, b.w, b.h, DT.center | DT_LINE);
		}
	}

	hit(x, y) { for (const k in this.btn) if (inRect(x, y, this.btn[k])) return k; return ''; }

	move(x, y) {
		const h = this.hit(x, y);
		if (h !== this.hover) { this.hover = h; this.app.repaintRect(this.rect); }
		this.app.tooltip(h ? this.btn[h].tip : '');
	}
	leave() { if (this.hover) { this.hover = ''; this.app.repaintRect(this.rect); } }

	down(x, y) {
		if (!this.hit(x, y) && fb.Window && !fb.Window.IsMaximized) fb.Window.MoveStart();
		return false;
	}

	up(x, y) {
		const W = fb.Window;
		switch (this.hit(x, y)) {
			case 'close': W ? W.Close() : fb.Exit(); break;
			case 'min': if (W) W.Minimize(); break;
			case 'max': if (W) W.IsMaximized ? W.Restore() : W.Maximize(); break;
			case 'menu': this.app.mainMenu(x, y); break;
		}
	}

	dblclk(x, y) { if (!this.hit(x, y) && fb.Window) fb.Window.IsMaximized ? fb.Window.Restore() : fb.Window.Maximize(); }
}

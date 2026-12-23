'use strict';
// Windowless frame: the skin draws its own top strip (drag to move, double-click
// to maximise) with minimise / maximise / close, and hides foobar2000's own title
// bar, menu, toolbars and status bar. The window keeps its native frame without
// a caption, so Windows 11 still gives it rounded corners, a shadow and resizing.
// "Settings › Window › Show foobar2000 title bar and toolbars" undoes it.

// Frame styles (same values as JSplitter's Flags.FrameStyle).
const FRAME = { Default: 0, NoCaption: 1, NoBorder: 2 };
const WIN_ICON = { min: '\uE921', max: '\uE922', restore: '\uE923', refresh: '\uE72C', tick: '\uE73E', close: '\uE8BB', menu: '\uE700' };

const Frame = {
	apply(force = false) { // force: without foobar2000's bars whatever the setting (the mini player)
		const on = force || Settings.get('window.frameless');
		try { if (fb.Window) fb.Window.FrameStyle = on ? FRAME.NoCaption : FRAME.Default; } catch (e) { log('frame style failed:', e.message); }
		// Find Columns UI's View menu toggles by name, whatever its exact menu path is.
		let cmds = [];
		try { cmds = JSON.parse(fb.EnumerateMainMenuCommands()); } catch (e) { log('menu list failed:', e.message); }
		const wanted = cmds.filter(c => /^View\//i.test(c.FullPath) && /(toolbars|status bar|status pane)$/i.test(c.FullPath));
		if (!wanted.length) log('no toolbar/status commands found; View items:', cmds.filter(c => /^View\//i.test(c.FullPath)).map(c => c.FullPath).join(' | '));
		for (const c of wanted) {
			try { if (fb.IsMainMenuCommandChecked(c.FullPath) === on) fb.RunMainMenuCommand(c.FullPath); } catch (e) { log('could not toggle', c.FullPath + ':', e.message); }
		}
		this.uiWizard();
	},
	// The UI Wizard component (used by Georgia-ReBORN) can make a strip along the top
	// of the window a drag handle, which swallows clicks on the skin's title bar
	// buttons. The skin moves the window itself, so that strip is turned off here.
	// Georgia-ReBORN sets it again on its own if you switch back.
	// UI Wizard isn't ready while foobar2000 is starting, so this tries again each second for a while.
	uiWizard(attempt = 1) {
		let has = false;
		try { has = utils.CheckComponent('foo_ui_wizard'); } catch (e) { return; }
		if (!has) return;
		try {
			const uiw = new ActiveXObject('UIWizard');
			uiw.SetCaptionAreaSize(0, 0, 0, 0);
			log(`UI Wizard found: its drag strip is off, so the title bar's buttons get their clicks (try ${attempt})`);
		} catch (e) {
			if (attempt < 10) setTimeout(() => this.uiWizard(attempt + 1), 1000);
			else log('UI Wizard found, but its drag strip could not be turned off:', String(e.message).split('\n')[0]);
		}
	},
};


class TitleBar {
	constructor(app) { this.app = app; this.rect = null; this.btn = {}; this.hover = ''; }

	layout(x, y, w, h) {
		this.rect = { x, y, w, h };
		const bw = gu(4); // square, as the bar is high
		this.btn = {
			close: { x: x + w - bw, y, w: bw, h, tip: 'Close' },
			max: { x: x + w - bw * 2, y, w: bw, h, tip: 'Maximise' },
			min: { x: x + w - bw * 3, y, w: bw, h, tip: 'Minimise' },
			mini: { x: x + w - bw * 4, y, w: bw, h, tip: 'Mini player   (Ctrl+M)' },
			refresh: { x: x + w - bw * 5, y, w: bw, h, tip: 'Refresh covers from your files   (F5)' },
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
		for (const k of ['refresh', 'mini', 'min', 'max', 'close']) {
			const b = this.btn[k];
			if (this.hover === k) gr.FillSolidRect(b.x, b.y, b.w, b.h, k === 'close' ? rgb(196, 43, 28) : c.hover);
			if (k === 'mini') { // a small window in the corner of a large one
				const u = px(1), ix = b.x + Math.floor(b.w / 2) - 6 * u, iy = b.y + Math.floor(b.h / 2) - 5 * u;
				gr.DrawRect(ix, iy, 11 * u, 9 * u, u, c.dim);
				gr.FillSolidRect(ix + 5 * u, iy + 5 * u, 5 * u, 3 * u, c.dim);
				continue;
			}
			const icon = k === 'max' ? (maxed ? WIN_ICON.restore : WIN_ICON.max) : k === 'refresh' && Refresh.ticked ? WIN_ICON.tick : WIN_ICON[k];
			// a thin curve comes out fainter than the straight lines beside it: drawn over itself it is as strong
			for (let n = k === 'refresh' ? 3 : 1; n; n--) txt(gr, icon, gdi.Font(f.icon.Name, px(k === 'refresh' ? 12 : 10)), this.hover === k && k === 'close' ? rgb(255, 255, 255) : c.dim, b.x, b.y, b.w, b.h, DT.center | DT_LINE);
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
			case 'mini': this.app.toggleMini(); break;
			case 'refresh': Refresh.now(); break;
			case 'menu':
				log('title bar: menu button clicked');
				try { this.app.mainMenu(x, y); } catch (e) { log('main menu failed:', e.message); this.app.nativeMainMenu(x, y); }
				break;
		}
	}

	dblclk(x, y) { if (!this.hit(x, y) && fb.Window) fb.Window.IsMaximized ? fb.Window.Restore() : fb.Window.Maximize(); }
}

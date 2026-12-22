'use strict';
// Small shared helpers: colours, scaling, rectangles, timers.

const MOR = {
	name: 'Master of Record',
	version: '1.2.1',
	dataDir: fb.ProfilePath + 'master-of-record\\',
};
if (!utils.IsDirectory(MOR.dataDir)) utils.CreateFolder(MOR.dataDir);

// --- colours (foobar2000 uses ARGB integers) ---
function rgb(r, g, b, a = 255) {
	return ((a & 255) << 24 | (r & 255) << 16 | (g & 255) << 8 | (b & 255)) | 0;
}
function toRGB(c) { return [(c >>> 16) & 255, (c >>> 8) & 255, c & 255, (c >>> 24) & 255]; }
function withAlpha(c, a) { const [r, g, b] = toRGB(c); return rgb(r, g, b, a); }
function mix(c1, c2, t) {
	const a = toRGB(c1), b = toRGB(c2);
	return rgb(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t);
}
function luminance(c) {
	const ch = toRGB(c).slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
	return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
function contrast(c1, c2) {
	const l1 = luminance(c1), l2 = luminance(c2);
	return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
function toHSL(c) {
	let [r, g, b] = toRGB(c); r /= 255; g /= 255; b /= 255;
	const max = Math.max(r, g, b), min = Math.min(r, g, b);
	let h = 0, s = 0; const l = (max + min) / 2;
	if (max !== min) {
		const d = max - min;
		s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
		h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
		h /= 6;
	}
	return [h, s, l];
}
function fromHSL(h, s, l) {
	const f = (p, q, t) => {
		if (t < 0) t += 1; if (t > 1) t -= 1;
		if (t < 1 / 6) return p + (q - p) * 6 * t;
		if (t < 1 / 2) return q;
		if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
		return p;
	};
	if (s === 0) return rgb(l * 255, l * 255, l * 255);
	const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
	return rgb(f(p, q, h + 1 / 3) * 255, f(p, q, h) * 255, f(p, q, h - 1 / 3) * 255);
}

// --- scaling: everything is designed at 96 dpi on an 8 px grid ---
const S = (window.DPI || 96) / 96;
const px = v => Math.round(v * S);
const GRID = 8;
const gu = n => px(n * GRID); // grid units

// --- geometry ---
const inRect = (x, y, r) => r && x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;

// --- text ---
const DT = { left: 0x0, center: 0x1, right: 0x2, vcenter: 0x4, single: 0x20, noprefix: 0x800, ellipsis: 0x8000 | 0x40000 };
const DT_LINE = DT.vcenter | DT.single | DT.noprefix | DT.ellipsis;

// "5168 kbps" as "5,168 kbps"
const kbps = s => String(s || '').replace(/\d{4,}(?= kbps)/, n => Number(n).toLocaleString());

function debounce(fn, ms) {
	let id = 0;
	return (...a) => { if (id) clearTimeout(id); id = setTimeout(() => { id = 0; fn(...a); }, ms); };
}

function fmtTime(sec) {
	if (!isFinite(sec) || sec < 0) sec = 0;
	sec = Math.floor(sec);
	const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
	return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
}

// Messages go to the foobar2000 console and to a small log file in the data folder.
const LOG_FILE = MOR.dataDir + 'log.txt';
let logLines = [];
function log(...a) {
	const line = new Date().toISOString().slice(11, 19) + ' ' + a.join(' ');
	console.log('[MoR] ' + line);
	logLines.push(line);
	if (logLines.length > 200) logLines = logLines.slice(-200);
	// written once things go quiet (not on every line), and when the skin closes
	if (!logTimer) logTimer = window.SetTimeout(logFlush, 300);
}
let logTimer = 0;
function logFlush() {
	if (logTimer) { window.ClearTimeout(logTimer); logTimer = 0; }
	try { utils.WriteTextFile(LOG_FILE, logLines.join('\r\n')); } catch (e) { /* ignore */ }
}

'use strict';
// Animated covers. Some releases now come with moving artwork. The skin plays
// it when a release's folder has an animated picture next to the music:
//   cover / folder / front / album / animated / motion  .gif .webp .png
// (animated GIF, animated WebP and animated PNG). A still picture with one of
// those names is ignored here; the ordinary cover is used.
//
// How: the file is split into its frames, each frame is written out as a
// small still picture that Windows can decode, and the frames are laid on top
// of each other in memory the way the format says (offsets, transparency,
// "clear" and "restore" between frames). The finished frames are kept at the
// size they are drawn, so memory stays small. Frames are made a few at a time
// and the still cover shows until the first one is ready.
//
// Video covers (MP4, as some streaming services use) are not read: JSplitter
// cannot decode video.
//
// Settings: covers.animate (play, or show the first frame only).

const MOTION_NAMES = ['cover', 'folder', 'front', 'album', 'animated', 'motion', 'cover-animated', 'animated-cover'];
const MOTION_EXTS = ['gif', 'webp', 'png'];
const MOTION_TMP = MOR.dataDir + 'motion-tmp\\';
const MOTION_MAX_FRAMES = 600;
const MOTION_MAX_SIDE = 4096; // larger animated covers are left still
const MOTION_MAX_BYTES = 160 * 1024 * 1024; // all frames of one cover together

const Motion = {
	folders: new Map(),  // folder -> animated file path, or ''
	anims: new Map(),    // path|size -> anim
	timers: new Map(),   // repaint key -> timer id
	seq: 0,              // temporary frame files get their own names: Windows keeps a decoded GIF or PNG file open

	// temporary frames from the last run; this runs once when the skin starts
	tidy() { try { if (utils.IsDirectory(MOTION_TMP)) utils.RemovePath(MOTION_TMP); } catch (e) { /* still open */ } },

	enabled() { return Settings.get('covers.animate') !== false && !Settings.get('motion.reduce'); },

	// the animated cover for a track, or '' (looked up once per folder)
	find(h) {
		if (!h || !h.Path || /^[a-z]+:\/\//i.test(h.Path) && !/^file:\/\//i.test(h.Path)) return '';
		const folder = h.Path.replace(/^file:\/\//i, '').replace(/[^\\/]+$/, '');
		if (this.folders.has(folder)) return this.folders.get(folder);
		let found = '';
		try {
			for (const n of MOTION_NAMES) {
				for (const e of MOTION_EXTS) {
					const p = folder + n + '.' + e;
					if (utils.IsFile(p) && this.isAnimated(p)) { found = p; break; }
				}
				if (found) break;
			}
		} catch (e) { log('animated cover: could not look in', folder, e.message); }
		this.folders.set(folder, found);
		return found;
	},

	// a quick look at the start of the file: does it hold more than one frame?
	isAnimated(p) {
		const b = utils.ReadBinaryFile(p);
		if (!b || b.length < 32) return false;
		const s = (o, n) => String.fromCharCode.apply(null, b.subarray(o, o + n));
		if (s(0, 3) === 'GIF') { try { return this.gifFrames(b).frames.length > 1; } catch (e) { return false; } }
		if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return s(12, 4) === 'VP8X' && (b[20] & 0x02) !== 0;
		if (b[0] === 0x89 && s(1, 3) === 'PNG') {
			for (let o = 8; o + 8 <= b.length;) {
				const len = rd32(b, o), type = s(o + 4, 4);
				if (type === 'acTL') return rd32(b, o + 8) > 1;
				if (type === 'IDAT') return false;
				o += 12 + len;
			}
		}
		return false;
	},

	// an animated cover drawn at about `size` pixels; returns at once, fills in frames as they are made
	get(path, size, still) {
		size = Math.max(64, Math.round(size));
		const key = path + '|' + size;
		let a = this.anims.get(key);
		if (a) { a.still = a.still || still; return a; }
		if (this.anims.size > 6) { const old = this.anims.keys().next().value; this.anims.delete(old); }
		a = { isMotion: true, Width: size, Height: size, path, size, still: still || null, frames: [], delays: [], total: 0, done: false, failed: false, start: Date.now() };
		this.anims.set(key, a);
		this.build(a).catch(e => { a.failed = true; a.done = true; log('animated cover failed:', e && e.message); });
		return a;
	},

	// the picture to draw now; asks for a repaint when the next frame is due
	frame(a, rect) {
		if (!a.frames.length) return a.still;
		if (!this.enabled() || a.frames.length === 1) return a.frames[0];
		const known = a.done ? a.total : a.delays.reduce((x, y) => x + y, 0);
		let t = (Date.now() - a.start) % Math.max(1, known), i = 0;
		while (i < a.frames.length - 1 && t >= a.delays[i]) { t -= a.delays[i]; i++; }
		if (rect) this.later(rect, Math.max(16, a.delays[i] - t));
		return a.frames[i];
	},

	later(r, ms) {
		const k = r.x + ',' + r.y + ',' + r.w + ',' + r.h;
		if (this.timers.has(k) || Paint.overlay()) return;
		this.timers.set(k, window.SetTimeout(() => { this.timers.delete(k); Paint.motionRect(r); }, ms));
	},

	// ------------------------------------------------------------ decoding
	async build(a) {
		const t0 = Date.now(), b = utils.ReadBinaryFile(a.path);
		if (!b) throw new Error('could not read the file');
		const s = (o, n) => String.fromCharCode.apply(null, b.subarray(o, o + n));
		const info = s(0, 3) === 'GIF' ? this.gifFrames(b) : s(0, 4) === 'RIFF' ? this.webpFrames(b) : this.apngFrames(b);
		const W = info.w, H = info.h, n = Math.min(info.frames.length, MOTION_MAX_FRAMES);
		// a picture claiming to be huge (broken or made to be) is not unpacked
		if (!(W > 0 && H > 0 && W <= MOTION_MAX_SIDE && H <= MOTION_MAX_SIDE)) throw new Error(`picture size ${W}x${H} is not usable`);
		// the size the frames are kept at: as drawn, smaller if there are many frames
		let side = Math.min(a.size, Math.max(W, H));
		while (side > 96 && side * side * 4 * n > MOTION_MAX_BYTES) side = Math.floor(side * 0.85);
		const scale = side / Math.max(W, H), ow = Math.max(1, Math.round(W * scale)), oh = Math.max(1, Math.round(H * scale));
		try { utils.CreateFolder(MOTION_TMP); } catch (e) { /* exists */ }
		const canvas = new Uint8Array(W * H * 4);
		if (info.bg) for (let p = 0; p < canvas.length; p += 4) { canvas[p] = info.bg[2]; canvas[p + 1] = info.bg[1]; canvas[p + 2] = info.bg[0]; canvas[p + 3] = info.bg[3]; }
		let saved = null, prev = null;
		const made = [];
		for (let i = 0; i < n; i++) {
			const f = info.frames[i];
			// what the previous frame asked to happen after it was shown
			if (prev && prev.dispose === 'background') clearRect(canvas, W, H, prev);
			else if (prev && prev.dispose === 'previous' && saved) canvas.set(saved);
			saved = f.dispose === 'previous' ? canvas.slice() : null;
			const tmp = MOTION_TMP + 'f' + (++this.seq) + '.' + info.ext;
			made.push(tmp);
			if (!utils.WriteBinaryFile(tmp, f.data)) throw new Error('could not write frame ' + i);
			const img = await gdi.LoadImageAsyncV2(0, tmp);
			const px = img && img.GetPixelData('bgra32');
			if (px) paint(canvas, W, H, px, img.Width, img.Height, f.x, f.y, f.blend === 'source');
			const shot = gdi.CreateImageFromPixelData(canvas, W, H, 'bgra32');
			if (ow === W && oh === H) a.frames.push(shot);
			else { a.frames.push(shot.Resize(ow, oh, 7)); try { shot.Dispose(); } catch (e) { /* freed with the script */ } }
			try { img && img.Dispose(); } catch (e) { /* ignore */ }
			a.delays.push(f.delay);
			prev = f;
			if (i === 0) { a.start = Date.now(); window.Repaint(); }
			if (i % 8 === 7) await new Promise(r => window.SetTimeout(r, 1)); // let the skin breathe
		}
		a.total = a.delays.reduce((x, y) => x + y, 0);
		a.done = true;
		for (const p of made) try { utils.RemovePath(p); } catch (e) { /* still open; removed next start */ }
		log(`animated cover: ${n} frames, ${W}x${H} kept at ${ow}x${oh}, ${(a.total / 1000).toFixed(1)} s loop, made in ${Date.now() - t0} ms`);
	},

	// GIF: each frame becomes a one-frame GIF placed at 0,0; offsets are applied when painting
	gifFrames(b) {
		const w = rd16(b, 6), h = rd16(b, 8), packed = b[10];
		let o = 13, gct = null;
		if (packed & 0x80) { const n = 3 * (1 << ((packed & 7) + 1)); gct = b.subarray(13, 13 + n); o += n; }
		const frames = [];
		let gce = null;
		// sub-blocks end with a 0; a cut-off file must not keep this going past its end
		const skipBlocks = p => { while (p < b.length && b[p] !== 0) p += b[p] + 1; if (p >= b.length) throw new Error('the GIF is cut off'); return p + 1; };
		while (o < b.length) {
			const c = b[o];
			if (c === 0x3B) break;
			if (c === 0x21) {
				if (b[o + 1] === 0xF9) {
					const p = b[o + 3];
					gce = { dispose: (p >> 2) & 7, transparent: (p & 1) ? b[o + 6] : -1, delay: rd16(b, o + 4) * 10 };
				}
				o = skipBlocks(o + 2);
			} else if (c === 0x2C) {
				const x = rd16(b, o + 1), y = rd16(b, o + 3), fw = rd16(b, o + 5), fh = rd16(b, o + 7), ip = b[o + 9];
				let p = o + 10, lct = null;
				if (ip & 0x80) { const n = 3 * (1 << ((ip & 7) + 1)); lct = b.subarray(p, p + n); p += n; }
				const dataStart = p;
				p = skipBlocks(p + 1);
				const parts = [];
				parts.push(ascii('GIF89a'), le16(fw), le16(fh), [gct ? (packed & 0xF7) | 0x80 : 0, 0, 0]);
				if (gct) parts.push(gct);
				if (gce && gce.transparent >= 0) parts.push([0x21, 0xF9, 4, 1, 0, 0, gce.transparent, 0]);
				parts.push([0x2C, 0, 0, 0, 0], le16(fw), le16(fh), [ip]);
				if (lct) parts.push(lct);
				parts.push(b.subarray(dataStart, p), [0x3B]);
				const d = gce ? gce.dispose : 0;
				frames.push({ data: concat(parts), x, y, w: fw, h: fh, delay: gce && gce.delay > 10 ? gce.delay : 100,
					dispose: d === 2 ? 'background' : d === 3 ? 'previous' : 'none', blend: 'over' });
				gce = null;
				o = p;
			} else break;
		}
		return { ext: 'gif', w, h, frames };
	},

	// animated WebP: each ANMF frame becomes a one-frame WebP
	webpFrames(b) {
		const s = (o, n) => String.fromCharCode.apply(null, b.subarray(o, o + n));
		let w = 0, h = 0, bg = null;
		const frames = [];
		for (let o = 12; o + 8 <= b.length;) {
			const type = s(o, 4), len = rd32le(b, o + 4), d = o + 8;
			if (type === 'VP8X') { w = rd24(b, d + 4) + 1; h = rd24(b, d + 7) + 1; }
			else if (type === 'ANIM') bg = null; // the background colour is only a hint; frames start on a clear canvas
			else if (type === 'ANMF') {
				const x = rd24(b, d) * 2, y = rd24(b, d + 3) * 2, fw = rd24(b, d + 6) + 1, fh = rd24(b, d + 9) + 1;
				const dur = rd24(b, d + 12), flags = b[d + 15];
				let alph = null, img = null;
				for (let p = d + 16; p + 8 <= d + len;) {
					const t = s(p, 4), l = rd32le(b, p + 4), chunk = b.subarray(p, p + 8 + l + (l & 1));
					if (t === 'ALPH') alph = chunk; else if (t === 'VP8 ' || t === 'VP8L') img = chunk;
					p += 8 + l + (l & 1);
				}
				if (img) {
					let body;
					if (alph) {
						const vp8x = concat([ascii('VP8X'), le32(10), [0x10, 0, 0, 0], le24(fw - 1), le24(fh - 1)]);
						body = concat([vp8x, alph, img]);
					} else body = img;
					const data = concat([ascii('RIFF'), le32(4 + body.length), ascii('WEBP'), body]);
					frames.push({ data, x, y, w: fw, h: fh, delay: dur > 10 ? dur : 100,
						dispose: (flags & 1) ? 'background' : 'none', blend: (flags & 2) ? 'source' : 'over' });
				}
			}
			o = d + len + (len & 1);
		}
		return { ext: 'webp', w, h, bg, frames };
	},

	// animated PNG: each frame becomes an ordinary PNG
	apngFrames(b) {
		const s = (o, n) => String.fromCharCode.apply(null, b.subarray(o, o + n));
		const head = [], frames = [];
		let ihdr = null, cur = null, seenIdat = false;
		const finish = () => { if (cur && cur.parts.length) frames.push(cur); };
		for (let o = 8; o + 8 <= b.length;) {
			const len = rd32(b, o), type = s(o + 4, 4), d = o + 8;
			if (type === 'IHDR') ihdr = b.subarray(d, d + len);
			else if (type === 'fcTL') {
				finish();
				const num = rd16be(b, d + 20), den = rd16be(b, d + 22) || 100, dp = b[d + 24], bl = b[d + 25];
				cur = { x: rd32(b, d + 12), y: rd32(b, d + 16), w: rd32(b, d + 4), h: rd32(b, d + 8),
					delay: Math.max(20, Math.round(num * 1000 / den)) || 100,
					dispose: dp === 1 ? 'background' : dp === 2 ? 'previous' : 'none', blend: bl === 1 ? 'over' : 'source', parts: [] };
			} else if (type === 'IDAT') { seenIdat = true; if (cur) cur.parts.push(b.subarray(d, d + len)); }
			else if (type === 'fdAT') { if (cur) cur.parts.push(b.subarray(d + 4, d + len)); }
			else if (type === 'IEND') break;
			else if (!seenIdat && type !== 'acTL') head.push(b.subarray(o, o + 12 + len));
			o += 12 + len;
		}
		finish();
		const w = rd32(ihdr, 0), h = rd32(ihdr, 4);
		for (const f of frames) {
			const ih = ihdr.slice(); wr32(ih, 0, f.w); wr32(ih, 4, f.h);
			f.data = concat([[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], pngChunk('IHDR', ih)].concat(head, f.parts.map(p => pngChunk('IDAT', p)), [pngChunk('IEND', new Uint8Array(0))]));
			delete f.parts;
		}
		return { ext: 'png', w, h, frames };
	},
};

// ------------------------------------------------------------------ bytes
function rd16(b, o) { return b[o] | (b[o + 1] << 8); }
function rd16be(b, o) { return (b[o] << 8) | b[o + 1]; }
function rd24(b, o) { return b[o] | (b[o + 1] << 8) | (b[o + 2] << 16); }
function rd32(b, o) { return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; }
function rd32le(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
function wr32(b, o, v) { b[o] = v >>> 24; b[o + 1] = (v >>> 16) & 255; b[o + 2] = (v >>> 8) & 255; b[o + 3] = v & 255; }
function le16(v) { return [v & 255, (v >> 8) & 255]; }
function le24(v) { return [v & 255, (v >> 8) & 255, (v >> 16) & 255]; }
function le32(v) { return [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255]; }
function ascii(s) { return Array.from(s, ch => ch.charCodeAt(0)); }
function concat(parts) {
	let n = 0;
	for (const p of parts) n += p.length;
	const out = new Uint8Array(n);
	let o = 0;
	for (const p of parts) { out.set(p, o); o += p.length; }
	return out;
}
let CRC_TABLE = null;
function crc32(bytes) {
	if (!CRC_TABLE) {
		CRC_TABLE = new Uint32Array(256);
		for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC_TABLE[n] = c >>> 0; }
	}
	let c = 0xFFFFFFFF;
	for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
	return (c ^ 0xFFFFFFFF) >>> 0;
}
function pngChunk(type, data) {
	const t = ascii(type), body = concat([t, data]), out = new Uint8Array(12 + data.length);
	wr32(out, 0, data.length); out.set(body, 4); wr32(out, 8 + data.length, crc32(body));
	return out;
}

// ------------------------------------------------------------------ pixels (BGRA, straight alpha)
function clearRect(c, W, H, f) {
	for (let y = Math.max(0, f.y); y < Math.min(H, f.y + f.h); y++) c.fill(0, (y * W + Math.max(0, f.x)) * 4, (y * W + Math.min(W, f.x + f.w)) * 4);
}
function paint(c, W, H, px, w, h, x0, y0, replace) {
	for (let y = 0; y < h; y++) {
		const cy = y + y0;
		if (cy < 0 || cy >= H) continue;
		for (let x = 0; x < w; x++) {
			const cx = x + x0;
			if (cx < 0 || cx >= W) continue;
			const s = (y * w + x) * 4, d = (cy * W + cx) * 4, a = px[s + 3];
			if (replace || a === 255) { c[d] = px[s]; c[d + 1] = px[s + 1]; c[d + 2] = px[s + 2]; c[d + 3] = a; continue; }
			if (a === 0) continue;
			const da = c[d + 3], oa = a + da * (255 - a) / 255;
			for (let k = 0; k < 3; k++) c[d + k] = Math.round((px[s + k] * a + c[d + k] * da * (255 - a) / 255) / oa);
			c[d + 3] = Math.round(oa);
		}
	}
}

Motion.tidy();

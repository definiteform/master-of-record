'use strict';
// Back up and restore the skin's own settings: one file with every setting (themes,
// your own themes, Home layout, loved labels, grouping, accounts…) and the label logos.
// Backups go in master-of-record\backups\; to move to another PC, copy a backup file
// into that folder there and choose Restore. Nothing from your music or foobar2000's
// own settings is in it.

const BACKUP_DIR = MOR.dataDir + 'backups\\';
const BACKUP_KIND = 'master-of-record-backup';
const BACKUP_MAX_BYTES = 64 * 1024 * 1024;
const BACKUP_LOGO_DIRS = { logos: LOGO_DIR, 'your logos': OWN_LOGO_DIR };
const BACKUP_LOGO_NAME = /^[^\\/:*?"<>|\x00-\x1f]{1,120}\.(png|svg|jpe?g|gif|webp)$/i;

const Backup = {
	// ------------------------------------------------------------ base64 (for logo files)
	B64: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',
	encode(b) {
		let out = '';
		const A = this.B64;
		for (let i = 0; i < b.length; i += 3) {
			const n = (b[i] << 16) | ((b[i + 1] || 0) << 8) | (b[i + 2] || 0);
			out += A[(n >> 18) & 63] + A[(n >> 12) & 63] + (i + 1 < b.length ? A[(n >> 6) & 63] : '=') + (i + 2 < b.length ? A[n & 63] : '=');
		}
		return out;
	},
	decode(s) {
		s = String(s).replace(/[^A-Za-z0-9+/]/g, '');
		const map = this.map || (this.map = Object.fromEntries([...this.B64].map((c, i) => [c, i])));
		const out = new Uint8Array(Math.floor(s.length * 3 / 4));
		let o = 0;
		for (let i = 0; i < s.length; i += 4) {
			const n = (map[s[i]] << 18) | (map[s[i + 1]] << 12) | ((map[s[i + 2]] || 0) << 6) | (map[s[i + 3]] || 0);
			if (o < out.length) out[o++] = (n >> 16) & 255;
			if (o < out.length && i + 2 < s.length) out[o++] = (n >> 8) & 255;
			if (o < out.length && i + 3 < s.length) out[o++] = n & 255;
		}
		return out;
	},

	// ------------------------------------------------------------ making one
	settingsToKeep() {
		const out = {};
		for (const k in SETTING_DEFS) {
			if (k.startsWith('dev.') || k === 'mini.pos' || k === 'mini.back') continue; // window places belong to this PC
			const v = Settings.get(k);
			if (JSON.stringify(v) !== JSON.stringify(SETTING_DEFS[k].def)) out[k] = v; // only what you changed
		}
		return out;
	},
	logoFiles() {
		const files = [];
		for (const [dir, path] of Object.entries(BACKUP_LOGO_DIRS)) {
			if (!utils.IsDirectory(path)) continue;
			for (const f of utils.Glob(path + '*.*')) {
				const name = f.slice(f.lastIndexOf('\\') + 1);
				if (!BACKUP_LOGO_NAME.test(name)) continue;
				const b = utils.ReadBinaryFile(f);
				if (b && b.length) files.push({ dir, name, data: this.encode(b) });
			}
		}
		return files;
	},
	make() {
		const t0 = Date.now(), d = new Date(), pad = n => String(n).padStart(2, '0');
		const settings = this.settingsToKeep(), files = this.logoFiles();
		const out = { kind: BACKUP_KIND, version: 1, skin: MOR.version, made: d.toISOString(), settings, files };
		if (!utils.IsDirectory(BACKUP_DIR)) utils.CreateFolder(BACKUP_DIR);
		const stem = `Master of Record ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}`;
		let name = stem + '.json';
		for (let i = 2; utils.IsFile(BACKUP_DIR + name); i++) name = `${stem} (${i}).json`; // never over an older backup
		if (!utils.WriteTextFile(BACKUP_DIR + name, JSON.stringify(out), false, 65001)) throw new Error('could not write ' + BACKUP_DIR + name);
		log(`backup: ${Object.keys(settings).length} settings and ${files.length} logos saved in ${Date.now() - t0} ms`);
		return { name, settings: Object.keys(settings).length, logos: files.length };
	},

	// ------------------------------------------------------------ restoring one
	list() {
		if (!utils.IsDirectory(BACKUP_DIR)) return [];
		return utils.Glob(BACKUP_DIR + '*.json').map(p => p.slice(p.lastIndexOf('\\') + 1)).sort().reverse();
	},
	// read and check a backup; returns what it would restore (nothing is changed yet)
	read(name) {
		const p = BACKUP_DIR + name;
		if (!utils.IsFile(p)) throw new Error('the file is gone');
		if (utils.GetFileSize && utils.GetFileSize(p) > BACKUP_MAX_BYTES) throw new Error('the file is too large to be a backup');
		let j;
		try { j = JSON.parse(utils.ReadTextFile(p, 65001)); } catch (e) { throw new Error('the file is not a backup (it does not read as one)'); }
		if (!j || j.kind !== BACKUP_KIND || typeof j.settings !== 'object' || !j.settings) throw new Error('the file is not a Master of Record backup');
		const settings = {}, files = [];
		for (const k of Object.keys(j.settings)) {
			if (k.startsWith('dev.') || k === 'mini.pos' || k === 'mini.back' || !Object.prototype.hasOwnProperty.call(SETTING_DEFS, k)) continue; // only settings this skin has
			settings[k] = j.settings[k];
		}
		for (const f of Array.isArray(j.files) ? j.files : []) {
			// only logo files, only into the two logo folders, only plain file names
			if (!f || !Object.prototype.hasOwnProperty.call(BACKUP_LOGO_DIRS, f.dir) || !BACKUP_LOGO_NAME.test(String(f.name || '')) || /\.\./.test(f.name)) continue;
			if (typeof f.data !== 'string') continue;
			files.push(f);
		}
		return { made: j.made || '', skin: j.skin || '', settings, files };
	},
	apply(b) {
		for (const [k, v] of Object.entries(b.settings)) Settings.set(k, v);
		let n = 0;
		for (const f of b.files) {
			const dir = BACKUP_LOGO_DIRS[f.dir];
			if (!utils.IsDirectory(LOGO_DIR)) utils.CreateFolder(LOGO_DIR);
			if (!utils.IsDirectory(dir)) utils.CreateFolder(dir);
			if (utils.WriteBinaryFile(dir + f.name, this.decode(f.data))) n++;
		}
		log(`backup: restored ${Object.keys(b.settings).length} settings and ${n} logos`);
		return n;
	},
};

// Cover pictures: the small copies kept on disk and in memory are thrown away and made
// again from your files (after you change artwork, or if a cover looks wrong).
function clearCoverCache() {
	ImageCache.all.forEach(c => c.clear());
	CoverFit.map = new WeakMap();
	for (const s of Object.values(App.screens)) for (const k of ['pending', 'askedCovers', 'noHandle']) if (s && s[k] && s[k].clear) s[k].clear(); // covers are asked for again
	let n = 0;
	try { if (utils.IsDirectory(CoverDisk.dir)) { n = utils.Glob(CoverDisk.dir + '*.*').length; utils.RemovePath(CoverDisk.dir); } } catch (e) { log('cover cache: could not remove all:', e.message); }
	try { utils.CreateFolder(CoverDisk.dir); } catch (e) { /* exists */ }
	log(`cover cache: cleared (${n} thumbnails); making them again`);
	if (App.np && App.np.refresh) App.np.refresh();
	if (App.screens.home && App.screens.home.loadCovers) App.screens.home.loadCovers();
	App.repaint();
	return n;
}

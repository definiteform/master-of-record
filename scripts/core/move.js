'use strict';
// Move library: your music moved to another drive or folder (a new disk, a restored
// backup). foobar2000 would treat every file as new and read them all again, losing what it
// knows about them. This points its library at the new place instead:
//   1. check that the files really are at the new place (a sample, by size)
//   2. make a corrected copy of the library database (a background job, seconds)
//   3. close foobar2000; tools\library-swap.ps1 backs up the old files, puts the corrected
//      ones in place, rewrites the playlists and starts foobar2000 again
//   4. Settings shows the result, with Undo
// Play counts, ratings and dates are kept by tags, not by path, so they follow the music.
// Only the library folders foobar2000 knows (library-v2.0\folders) can be moved.

const MOVE_DIR = MOR.dataDir + 'move\\';

// Background job: copy foobar2000's library database and change the folder in the copy.
// Self-contained: runs in a Worker.
function libraryMoveJob(src, dst, oldPrefix, newPrefix) {
	const t0 = Date.now();
	const from = utils.OpenDatabase(src);
	if (!from) throw new Error('the library database could not be opened');
	try { from.Exec('VACUUM INTO ?', [dst]); } finally { from.Close(); }
	const db = utils.OpenDatabase(dst);
	if (!db) throw new Error('the copy could not be opened');
	const out = { rows: 0, tables: 0, before: 0, conflicts: 0 };
	try {
		const tables = db.Query(`SELECT name FROM sqlite_master WHERE type = 'table' AND (name = 'metadb' OR (name LIKE 'metadb\\_index\\_%' ESCAPE '\\' AND name NOT LIKE '%\\_data' ESCAPE '\\'))`).map(r => r.name);
		const o = '+' + oldPrefix, n = '+' + newPrefix;
		db.Begin();
		for (const t of tables) {
			if (!/^metadb(_index_[0-9A-F_]+)?$/i.test(t)) continue;
			const col = t === 'metadb' ? 'name' : 'filename';
			const count = db.Query(`SELECT count(*) AS c FROM "${t}" WHERE instr(${col}, ?) > 0`, [o])[0].c;
			if (t === 'metadb') {
				out.before = count;
				// a file already read at the new place: keep what was known at the old one
				out.conflicts = db.Query(`SELECT count(*) AS c FROM metadb WHERE instr(name, ?) > 0`, [n])[0].c;
			}
			db.Exec(`UPDATE OR REPLACE "${t}" SET ${col} = replace(${col}, ?, ?) WHERE instr(${col}, ?) > 0`, [o, n, o]);
			out.rows += count; out.tables++;
		}
		const left = db.Query(`SELECT count(*) AS c FROM metadb WHERE instr(name, ?) > 0`, [o])[0].c;
		if (left) throw new Error(`${left} entries still name the old folder`);
		db.Commit();
	} catch (e) {
		try { db.Rollback(); } catch (e2) { /* ignore */ }
		throw e;
	} finally { db.Close(); }
	out.ms = Date.now() - t0;
	return out;
}

const LibraryMove = {
	profile() { return fb.ProfilePath; },
	exe() { return fb.FoobarPath + 'foobar2000.exe'; },

	// library-v2.0\folders: count, then for each folder its length, the folder (UTF-8) and 4 bytes
	readFolders() {
		const b = utils.ReadBinaryFile(this.profile() + 'library-v2.0\\folders');
		if (!b || b.length < 4) return [];
		const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out = [];
		let p = 4;
		const count = v.getUint32(0, true);
		for (let i = 0; i < count && p + 4 <= b.length; i++) {
			const len = v.getUint32(p, true); p += 4;
			if (len > 4096 || p + len + 4 > b.length) break;
			out.push({ raw: utf8Decode(b.subarray(p, p + len)), extra: b.slice(p + len, p + len + 4) });
			p += len + 4;
		}
		return out;
	},
	folderBytes(list) {
		const parts = list.map(f => utf8Encode(f.raw)), size = 4 + parts.reduce((s, x) => s + 8 + x.length, 0);
		const b = new Uint8Array(size), v = new DataView(b.buffer);
		v.setUint32(0, list.length, true);
		let p = 4;
		list.forEach((f, i) => { v.setUint32(p, parts[i].length, true); p += 4; b.set(parts[i], p); p += parts[i].length; b.set(f.extra, p); p += 4; });
		return b;
	},
	// "file://D:\Music\" or "file-relative://..\Music\" -> "D:\Music"
	display(raw) {
		let s = raw.replace(/\\+$/, '');
		if (/^file:\/\//i.test(s)) return s.slice(7);
		if (/^file-relative:\/\//i.test(s)) {
			const parts = (fb.FoobarPath.replace(/\\+$/, '') + '\\' + s.slice(16)).split('\\'), out = [];
			for (const x of parts) { if (x === '..') out.pop(); else if (x !== '.' && x !== '') out.push(x); }
			return out.join('\\');
		}
		return s;
	},
	folders() {
		return this.readFolders().map(f => ({ raw: f.raw, path: this.display(f.raw) }));
	},

	// what would move, and whether the music is there: a sample of up to 300 tracks by size
	check(folder, newDir) {
		newDir = String(newDir || '').trim().replace(/^"|"$/g, '').replace(/[\\/]+$/, '');
		if (!/^[A-Za-z]:\\|^\\\\[^\\]+\\[^\\]+/.test(newDir)) return { error: 'That is not a full folder path, like E:\\Music.' };
		if (!utils.IsDirectory(newDir)) return { error: `There is no folder ${newDir}.` };
		const old = folder.path.toLowerCase();
		if (newDir.toLowerCase() === old) return { error: 'That is the folder the library already uses.' };
		const oldPrefix = folder.raw.replace(/\\*$/, '\\');
		// the tracks foobar2000 shows in that folder: relative path and size
		let under = [];
		const items = fb.GetLibraryItems();
		for (let i = 0; i < items.Count; i++) { const h = items[i]; if (h.Path.toLowerCase().startsWith(old + '\\')) under.push([h.Path.slice(folder.path.length), h.FileSize]); }
		// none shown (foobar2000 may hide a folder it cannot reach): ask its database instead,
		// which also keeps files that are long gone, so fewer of them need to be found
		const fromDb = !under.length;
		if (fromDb) {
			try {
				const db = utils.OpenDatabase(this.profile() + 'metadb.sqlite');
				try { under = db.Query('SELECT name, size FROM metadb WHERE instr(name, ?) > 0', ['+' + oldPrefix]).map(r => ['\\' + r.name.slice(r.name.indexOf(oldPrefix) + oldPrefix.length), r.size]); } finally { db.Close(); }
			} catch (e) { log('Move library: database read failed:', e.message); }
		}
		if (!under.length) return { error: 'No tracks in the library are in that folder.' };
		const step = Math.max(1, Math.floor(under.length / 300));
		let checked = 0, found = 0;
		const missing = [];
		for (let i = 0; i < under.length; i += step) {
			const [rel, size] = under[i], p = newDir + rel;
			checked++;
			if (utils.IsFile(p) && utils.GetFileSize(p) === size) found++;
			else if (missing.length < 3) missing.push(p);
		}
		return { folder, newDir, tracks: under.length, checked, found, missing, fromDb, need: fromDb ? 0.25 : 0.9,
			oldPrefix, newPrefix: 'file://' + newDir + '\\' };
	},

	// a new job folder
	jobDir() {
		const d = new Date(), z = n => String(n).padStart(2, '0');
		if (!utils.IsDirectory(MOVE_DIR)) utils.CreateFolder(MOVE_DIR);
		let name = `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}.${z(d.getMinutes())}.${z(d.getSeconds())}`;
		while (utils.IsDirectory(MOVE_DIR + name)) name += '+';
		utils.CreateFolder(MOVE_DIR + name);
		return MOVE_DIR + name + '\\';
	},
	// copy the swap script into the job, write job.json, start the script, close foobar2000
	launch(dir, job) {
		const ps = utils.ReadTextFile(ROOT + 'tools\\library-swap.ps1', 65001);
		if (!ps || ps.indexOf('Save-Result') < 0) throw new Error('tools\\library-swap.ps1 is missing');
		utils.WriteTextFile(dir + 'library-swap.ps1', ps, true);
		utils.WriteTextFile(dir + 'job.json', JSON.stringify(Object.assign({ profile: this.profile(), exe: this.exe(), made: new Date().toISOString() }, job), null, 1), false);
		if (this.dryRun) { log('Move library: dry run, not starting'); return; }
		const r = utils.Run(this.powershell(), `-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "${dir}library-swap.ps1" -Job "${dir.replace(/\\$/, '')}"`, '', '', 0 /* hidden */, false);
		if (!r || !r.OK) throw new Error('PowerShell could not be started');
		fb.Stop();
		setTimeout(() => fb.Exit(), 300);
	},

	// PowerShell by its full path: a bare name could find a file of that name in foobar2000's folder first
	powershell() {
		let root = '';
		try { root = new ActiveXObject('WScript.Shell').ExpandEnvironmentStrings('%SystemRoot%'); } catch (e) { /* below */ }
		const p = (root && root.indexOf('%') < 0 ? root : 'C:\\Windows') + '\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
		if (!utils.IsFile(p)) throw new Error('Windows PowerShell was not found');
		return p;
	},

	// keep the newest three jobs (Undo needs the last one's backup); older ones hold a
	// whole copy of the library database each
	prune() {
		for (const e of this.history().slice(3)) { try { utils.RemovePath(e.dir); } catch (err) { log('Move library: an old job could not be removed'); } }
	},

	// prepare the corrected copy (background), then hand over
	async move(plan) {
		const dir = this.jobDir();
		const stats = await this.runJob(this.profile() + 'metadb.sqlite', dir + 'metadb.sqlite', plan.oldPrefix, plan.newPrefix);
		if (!stats.before) throw new Error('no entries in the library database name the old folder');
		const list = this.readFolders();
		list.forEach(f => { if (f.raw.toLowerCase() === plan.folder.raw.toLowerCase()) f.raw = plan.newPrefix; });
		utils.WriteBinaryFile(dir + 'folders', this.folderBytes(list));
		log(`Move library: ${stats.before} entries ready in ${stats.ms} ms (${stats.conflicts} already at the new place)`);
		this.launch(dir, { kind: 'move', oldPrefix: plan.oldPrefix, newPrefix: plan.newPrefix, from: plan.folder.path, to: plan.newDir,
			tracks: plan.tracks, entries: stats.before, conflicts: stats.conflicts });
		return stats;
	},
	runJob(...args) {
		if (typeof Worker !== 'undefined' && Worker.RunAsync) return Worker.RunAsync(libraryMoveJob, ...args);
		return Promise.resolve().then(() => libraryMoveJob(...args));
	},

	undo(entry) {
		const dir = this.jobDir();
		this.launch(dir, { kind: 'undo', restoreFrom: entry.dir + 'backup', from: entry.job.to, to: entry.job.from, undoes: entry.name });
	},

	// every job, newest first: { name, dir, job, result }
	history() {
		if (!utils.IsDirectory(MOVE_DIR)) return [];
		let names = [];
		try { names = utils.Glob(MOVE_DIR + '*', 0, 0x10).map(p => p.split('\\').pop()); } catch (e) { return []; }
		const read = p => { try { return utils.IsFile(p) ? JSON.parse(utils.ReadTextFile(p, 65001).replace(/^\uFEFF/, '')) : null; } catch (e) { return null; } };
		return names.sort().reverse().map(n => ({ name: n, dir: MOVE_DIR + n + '\\', job: read(MOVE_DIR + n + '\\job.json'), result: read(MOVE_DIR + n + '\\result.json') })).filter(e => e.job);
	},
	// once after a restart: say how the last job went
	announce() {
		const e = this.history()[0];
		if (!e || !e.result || utils.IsFile(e.dir + 'shown')) return;
		utils.WriteTextFile(e.dir + 'shown', 'yes');
		const r = e.result, j = e.job;
		const what = j.kind === 'undo' ? `Undo: the library is back at ${j.to}` : `The library now uses ${j.to} (was ${j.from}): ${(j.tracks || 0).toLocaleString()} tracks, ${r.playlists} playlists updated.`;
		log('Move library: ' + (r.ok ? `${j.kind} done, ${r.playlists} playlists` : 'did not finish'));
		this.prune();
		fb.ShowPopupMessage(r.ok ? what + '\n\nThe old files are kept in ' + e.dir + 'backup. Settings, Library has Undo.' : 'Move library did not finish: ' + r.error, MOR.name);
	},
};

function utf8Encode(s) {
	const out = [];
	for (const ch of s) {
		let c = ch.codePointAt(0);
		if (c < 0x80) out.push(c);
		else if (c < 0x800) out.push(0xC0 | c >> 6, 0x80 | c & 63);
		else if (c < 0x10000) out.push(0xE0 | c >> 12, 0x80 | c >> 6 & 63, 0x80 | c & 63);
		else out.push(0xF0 | c >> 18, 0x80 | c >> 12 & 63, 0x80 | c >> 6 & 63, 0x80 | c & 63);
	}
	return Uint8Array.from(out);
}
function utf8Decode(b) {
	let s = '';
	for (let i = 0; i < b.length;) {
		const c = b[i++];
		if (c < 0x80) s += String.fromCharCode(c);
		else if (c < 0xE0) s += String.fromCharCode((c & 31) << 6 | b[i++] & 63);
		else if (c < 0xF0) s += String.fromCharCode((c & 15) << 12 | (b[i++] & 63) << 6 | b[i++] & 63);
		else s += String.fromCodePoint((c & 7) << 18 | (b[i++] & 63) << 12 | (b[i++] & 63) << 6 | b[i++] & 63);
	}
	return s;
}

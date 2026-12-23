'use strict';
// The skin's own database: settings that differ from defaults, cached screen
// data, and the Discogs record (one row per release). Music files are never
// written to. All bulk writes happen in one transaction.

const DB_PATH = MOR.dataDir + 'master-of-record.db';
const DB_SCHEMA = `
PRAGMA busy_timeout = 2500;
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
CREATE TABLE IF NOT EXISTS setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, json TEXT NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS discogs_release (
	release_id INTEGER PRIMARY KEY,
	master_id INTEGER,
	artist TEXT, title TEXT, year TEXT, released TEXT,
	label TEXT, catno TEXT, country TEXT, format TEXT,
	genre TEXT, style TEXT, rating REAL, votes INTEGER,
	tracks INTEGER, source TEXT NOT NULL DEFAULT 'tags',
	updated INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS discogs_release_master ON discogs_release(master_id);
CREATE INDEX IF NOT EXISTS discogs_release_label ON discogs_release(label, catno);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
INSERT OR IGNORE INTO meta(key, value) VALUES ('schema', '1');
`;

const Db = {
	h: null,
	open() {
		if (this.h) return this.h;
		try {
			this.h = utils.OpenDatabase(DB_PATH);
			if (this.h) this.h.Exec(DB_SCHEMA);
		} catch (e) {
			log('database unavailable:', e.message);
			this.h = null;
		}
		return this.h;
	},
	query(sql, p) { const d = this.open(); return d ? d.Query(sql, p || []) : []; },
	exec(sql, p) { const d = this.open(); if (d) d.Exec(sql, p || []); },
	getCache(key) {
		const r = this.query('SELECT json FROM cache WHERE key = ?', [key]);
		try { return r.length ? JSON.parse(r[0].json) : null; } catch (e) { return null; }
	},
	setCache(key, obj) {
		this.exec('INSERT OR REPLACE INTO cache(key, json, updated) VALUES (?, ?, ?)', [key, JSON.stringify(obj), Date.now()]);
	},
	close() { if (this.h) { this.h.Close(); this.h = null; } },
};

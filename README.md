# Master of Record

**A Discogs-first skin for foobar2000, made for digital archivists.**

Discogs is the master of record: every screen is built around the Discogs data in your
files (release, label, catalogue number, pressing, country, format, credits, notes) and
around what you actually listen to. It is fast with large libraries, it never sends your
library anywhere, and it looks good doing it.

![Home](docs/screenshots/home.png)

> Every picture here shows a made-up sample library (`tools/make_synthetic_library.py`),
> with made-up plays.

---

## Contents

- [Install](#install)
- [The screens](#the-screens): Home · Playlist · Library · Details · Biography · Lyrics · Search
- [Themes](#themes)
- [Discogs: tags, collection and wantlist](#discogs-tags-collection-and-wantlist)
- [Plays and listening history](#plays-and-listening-history)
- [Labels you love](#labels-you-love)
- [Moving your music: Move library](#moving-your-music-move-library)
- [Settings](#settings)
- [Speed](#speed)
- [Privacy and security](#privacy-and-security)
- [Credits and licence](#credits-and-licence)

---

## Install

You need **foobar2000 2.x, 64-bit** for Windows ([foobar2000.org](https://www.foobar2000.org/windows)).
A normal install and a portable one both work. Everything else comes with the installer.

1. **Download** `master-of-record-<version>.zip` from [Releases](../../releases) and unzip it.
2. **Close foobar2000** with File › Exit. If it sits in the system tray, closing its window is not enough.
3. **Double-click `Install Master of Record.cmd`.** It finds foobar2000 and asks before it
   changes anything. For a portable foobar2000, type its folder when asked.
4. **Start foobar2000.** That's it.

### What the installer does

- Copies the skin into your foobar2000 profile folder (`master-of-record`).
- Installs the components the skin needs, skipping any you already have (a JSplitter older than 4.4.8 is upgraded, and the old one kept in `component-backups`):

  | Component | Why | Where it comes from |
  |---|---|---|
  | **Columns UI** 3.7.1 | the layout the skin lives in | included (LGPL-3.0) |
  | **JSplitter** 4.4.8 | runs the skin | downloaded from its author's GitHub releases |
  | **Playback Statistics** 3.1.11 | play counts, dates, ratings | downloaded from foobar2000.org |
  | **Enhanced Playback Statistics** 5.0.3 | the date of every play | downloaded from its author's GitHub releases |
  | **foo_discogger** 1.0.20 Beta | tags your files from Discogs (optional, asked) | downloaded from its author's GitHub repository |
  | **foo_scrobble** 1.6.0 | scrobbles to Last.fm (optional, asked) | included (MIT) |

  Every downloaded file is checked against a known fingerprint (SHA-256) and is not
  installed if it differs. Components whose authors haven't given permission to share
  them are downloaded from their official places, never from this project.
- Sets up the layout:
  - **New to Columns UI:** done for you. foobar2000 opens straight into the skin.
  - **Already use Columns UI:** your settings are left alone. Open *File › Preferences ›
    Display › Columns UI*, click **Import configuration…** and pick
    `master-of-record\setup\Master of Record.fcl`. It adds only the Master of Record layout.
  - If foobar2000 asks **which user interface to use**, choose **Columns UI**.
- Never touches your music, library, playlists, play counts or the skin's own data. Running
  it again updates the skin and keeps all of these.

### After installing

- *Settings › Discogs and Last.fm*: put your **Discogs username**, then **Update now** to
  bring in your collection and wantlist. If your collection is private on Discogs, also paste
  a **personal access token** (made on discogs.com, *Settings › Developers*).
- To tag files from Discogs with foo_discogger: in the same settings page, **Open Tag
  mappings…** and import `master-of-record\setup\Master of Record tags.tm`. It switches on
  every Discogs field the skin shows (foo_discogger ships with about half of them off) and
  fixes the swapped have/want counts.

### Install by hand

Prefer to do it yourself? Install foobar2000 2.x (64-bit), Columns UI and JSplitter 4.4+
(Playback Statistics and Enhanced Playback Statistics are recommended). Then:

1. Put the `master-of-record` folder in your foobar2000 profile folder: usually
   `%APPDATA%\foobar2000-v2`, or the `profile` folder of a portable install.
2. Either import `setup\Master of Record.fcl` as above, or in *Preferences › Display ›
   Columns UI › Layout* make a layout with one **JSplitter** panel, click **Configure panel…**,
   choose **In-memory**, click **Edit script…** and put in this one line:

   ```js
   include(fb.ProfilePath + 'master-of-record\\scripts\\main.js');
   ```

The skin keeps its own data next to its scripts, in `<profile>\master-of-record\`: its
database, cover thumbnails, log and backups. Nothing is installed in Windows itself (its
fonts load for foobar2000 only).

---

## The screens

A rail on the left switches screens (keys H, P, L, D, B, Y, or click). One now-playing
bar runs along the bottom of every screen: cover, title, controls, seekbar, volume, and
the hi-res or lossless mark.

### Home

Home is made of blocks you choose, order and size yourself (**Customise**: full, 2/3, 1/2
or 1/3 width, and how much detail each shows):

- **Jump back in**: recently played albums.
- **Most played**: Top 5, 10 or 20, with plays here and on Last.fm.
- **On this day**: albums you played on this date in earlier years.
- **Plays by year** or **the last 12 months**: here and on Last.fm, stacked.
- **Recently played**: your latest plays, track by track.
- **By medium**: how much of your library is vinyl, CD, cassette, reel-to-reel tape,
  shellac, SACD, DVD/Blu-ray or files, each with its own picture.
- **Your Discogs shelf**: formats and countries.
- **Your Discogs collection**: the newest 5, 10 or 20 in your collection and wantlist,
  marked when the files are in your library.
- **Start something**: random album, open library, add files, unplayed vinyl, never played.

A search bar sits at the top: on Home, just start typing.

### Playlist

![Playlist](docs/screenshots/playlist.png)

- **Group by** one of 14 presets in four families: *Discogs* (release, master, label,
  label + catalogue number, format, country), *Music* (album, album + disc, artist,
  genre + style), *Time* (year, decade) and *Files* (folder, quality), or your own title
  formatting. Remembered per playlist if you like.
- **Vinyl sides and discs** as section breaks (Side A, Side B…).
- Group headers with cover, the medium's picture, the hi-res or lossless mark, and the
  logo of a label you love. Click the arrow to collapse a group; right-click for all.
- **Album sidebar**: cover (animated covers play), label, catalogue number, released,
  country, format, genre, style, Discogs rating, audio quality, plays here and on
  Last.fm, links to the Discogs release and master, the release notes and credits.
- A quiet play-count bar on every track.

### Library

![Library](docs/screenshots/library.png)

- **Browse** by album artist, label, genre, style, decade, year, format or country, with
  counts. Ctrl+click to pick several.
- **Covers or list.** Covers show title, artist, year, catalogue number and the medium;
  hover for the full Discogs summary and a play button. **Ctrl + wheel** (or − and +)
  zooms the covers. The list has Released, Label, Cat. no., Format, Country, Genre and
  style, Tracks and Plays; click a heading to sort.
- **Sort** by release date (oldest or newest first, to the day), recently added, album
  artist, title, label and catalogue number, most played, or Discogs rating.
- **Filter** (F): matches artist, title, label, catalogue number, year, genre, style,
  country and format.
- **Right-click** a release: play, add, new playlist, show in Details, browse its artist,
  label or style, open it on Discogs, tag it with foo_discogger.

### Details

![Details](docs/screenshots/details.png)

The full record for the playing (or selected) track, as cards:

- **Release**: the label (its logo if it is one you love), the catalogue number as a
  stamp, the medium's picture, the facts, Discogs rating stars, a have/want bar, and
  links to the release, master, artist and label on Discogs.
- **Your listening**: plays here and on Last.fm (track and album), your rating, a
  timeline from the date you added it to today with a tick for every play, and plays by
  year for the track and the album.
- **Your Discogs**: in your collection (with folder and your rating), on your wantlist,
  or neither, and other pressings you own.
- **Track and file**: the lossless or hi-res mark, sample rate and bit depth, codec,
  bitrate, channels, size, and the credits on the track.
- Then the release's credits and notes, its tracklist from your library with play bars,
  **other pressings of the same Discogs master** in your library, and **every tag** on
  the file (Discogs tags first; press F to filter).

### Biography

![Biography](docs/screenshots/biography.png)

Everything known about an artist from the Discogs tags and your library (nothing is
fetched online): picture or a mosaic of their covers, profile, aliases, members, groups,
labels, links, releases in your library, appearances, credits with their roles, and
their most-played tracks.

### Lyrics

From the lyrics tags, or an `.lrc` or `.txt` file beside the track (nothing is fetched).
Synced lyrics follow the song with the sung line lit; click a line to jump there.

### Search (Ctrl+K)

One box for everything: settings, themes, groupings, every foobar2000 menu command,
playlists, and the library: albums, tracks, artists, labels and catalogue numbers.

---

## Themes

![Themes](docs/screenshots/themes-grid.png)

Open the gallery with a right-click, Ctrl+K "themes", or *Settings › Look*. Hover a
theme to try it on the whole skin, click to keep it.

![Theme gallery](docs/screenshots/themes-gallery.png)

| Group | Themes |
|---|---|
| Light | Paper, White, Cream |
| Dark | Black, Midnight, Blue, Oxblood |
| Neon | Neon blue, Neon green, Neon red, Neon gold |
| From the cover | **Cover** tints the surfaces from the album cover, **Album** takes its colour, **Shuffle** gives every album its own colour (the same each time) |
| Labels | **Sheffield Night** and **Sheffield Day**, after the Warp Records website: electric violet, heavy capitals, square corners, a dot-matrix progress bar, and a WARP callout on Warp releases. Full credit to Warp; not made or endorsed by them. The logo is not included: add it yourself if you want it in the rail |
| Sci-fi | **Event Horizon**: deep blue, a stone-grey rail, amber chevrons, and a progress bar of nine chevrons. **Ops Console**: black panels framed by rounded coloured blocks, and tall narrow capitals |
| Your themes | pick a background and an accent; rename, change or delete them later |

Also: **day and night** (follow Windows' light/dark mode, or switch by the clock, with
a theme for each), **accent from the cover**, **text size** (Small, Normal, Large),
Inter or Segoe UI type, and **Reduce motion**.

---

## Discogs: tags, collection and wantlist

- The skin reads 36 `DISCOGS_*` fields written by foo_discogger and keeps its own
  database of your releases, so every screen can use them at once.
- Discogs' numbers after names ("Warp (2)") are never shown. Two names are the same
  artist or label only when their Discogs IDs say so; different ones get a short hint
  ("Ines Calder · Japan").
- **Your collection and wantlist** (Home, Details, Library) come straight from Discogs
  with your username: once a day, or when you press **Update now**. A private collection also
  needs a personal access token, which stays on your computer, is sent only to Discogs, and is
  never logged or put in settings backups. Folders whose names say sold, gone or similar don't
  count as owned, and you can choose them yourself.
- **Tag with Discogs** is one click from the Playlist, Library and Details: foo_discogger
  opens, and you check the tags before anything is saved.

## Plays and listening history

- **Counts**: the larger of Playback Statistics' count and Enhanced Playback
  Statistics' list of plays.
- **Last.fm counts**: from Enhanced Playback Statistics, a Last.fm count tag, or an
  **imported export** (*Settings › Discogs and Last.fm › Last.fm play counts*): a CSV or
  JSON export of your scrobbles, or Georgia-ReBORN's `lastfm-import.json`. Since
  December 2026 Last.fm gives play history only to Last.fm Pro API keys; when there is
  none, the skin says so instead of showing 0.
- **History** (with Enhanced Playback Statistics): On this day, plays by year and
  month, recently played, and the Details timeline.

## Labels you love

Keep a list of labels and series you care about. Their releases get a tinted header and
the label's logo in the Playlist, and a logo plate in the sidebar. Logos are drawn as
see-through shapes in the theme's colours. The skin fetches a logo from Wikipedia only
when its file page marks it public domain or CC0; any other logo you add yourself, and it
stays on your computer. A series (such as a label's audiophile line) shows its owner's
logo with the series name under it.

## Moving your music: Move library

Moved your music to another drive, or restored it from a backup somewhere new?
*Settings › Library › Move library* points foobar2000's library at the new place
**without reading every file again**, keeping play counts, ratings, dates and playlists:

1. Pick the library folder that moved and paste where it is now.
2. The skin checks that a sample of tracks are really there, by size, and refuses if not.
3. foobar2000 closes for a moment. A small script backs up the library files, puts the
   corrected ones in place, updates your playlists and starts foobar2000 again. On any
   error it puts everything back.
4. The result is shown, with **Undo**.

## Settings

![Settings, Look](docs/screenshots/settings-look.png)

Everything is on one screen, each setting with a line of help; changes apply at once.

| Section | Settings |
|---|---|
| **Look** | theme, day and night, accent colour, font, reduce motion, animated covers, text size |
| **Playlist** | grouping, remember grouping per playlist, groups start collapsed, covers in group headers, vinyl sides and discs, sort by release date, custom grouping |
| **Library** | view (covers or list), cover size, Move library |
| **Labels you love** | your labels and series, where logos come from, hi-res and lossless marks |
| **Discogs and Last.fm** | Discogs username, foo_discogger and its tag setup, collection and wantlist (update now, once a day, folders that don't count as owned), Discogs fields in your files, Last.fm username and play-count import, Playback Statistics, Enhanced Playback Statistics, foo_scrobble |
| **Lyrics** | lyrics text size |
| **Window and start-up** | windowless, which screen to open on, foobar2000 preferences |
| **Play counts** | where the play count, last played and Last.fm count are read from |
| **About** | version, skin data folder, **back up and restore your settings** (themes, Home, loved labels and their logos, grouping, accounts: one file), clear and remake cover pictures, log, refresh Home |

![Settings, Playlist](docs/screenshots/settings-playlist.png)

---

## Speed

Built to stay quick with very large libraries:

- Tags are read in one batch, in a background worker; the skin's own database keeps
  the results, so Home and the Library show at once next time.
- Screens are built only when first opened; pictures are resized once and kept; cover
  thumbnails are cached on disk; only what is on screen is drawn.
- Typical timings on the sample library: start-up under 50 ms, every screen drawn in
  under 33 ms, a 10,000-track playlist read and grouped in about 120 ms, 10,000 Discogs
  releases read in about 30 ms.

## Privacy and security

- Your library and plays never leave your computer. The skin itself fetches only your
  Discogs collection and wantlist (from Discogs) and label logos from Wikipedia (free ones
  only); foo_discogger and foo_scrobble do their own fetching.
- The skin never asks for a password. The optional Discogs access token is kept in its own
  file, sent only to Discogs, and never logged or backed up.
- The skin's log holds counts and timings, not titles or file paths.

## Credits and licence

Master of Record is released under the [MIT licence](LICENSE).

- It grew out of a redesign of **Georgia-ReBORN** (MIT, © 2023 TT), whose ideas and
  some of whose code it builds on. See [CREDITS.md](CREDITS.md).
- Type: **Inter** and **Saira ExtraCondensed** (SIL Open Font License, in `fonts/`).
- The Hi-Res Audio logo and the FLAC logo's meter bars are public domain
  (see `images/CREDITS.txt`).
- Needs **foobar2000**, **Columns UI** and **JSplitter**; works with **foo_discogger**,
  **Playback Statistics**, **Enhanced Playback Statistics** and **foo_scrobble**.
  Thanks to their authors. Columns UI (LGPL-3.0) and foo_scrobble (MIT) are included
  unchanged, with their licences, in `setup/components/`.
- The Sheffield themes are after the Warp Records website, with full credit to Warp.
- Discogs is a trademark of Zink Media, LLC, and Last.fm of Last.fm Ltd. Master of
  Record is not affiliated with Discogs, Last.fm or Warp.

## Making a release

`tools\release.ps1` builds the zip, installs it into a fresh portable foobar2000 exactly as a
user would, checks the skin starts, installs it again to check an update keeps everything,
and only then (with `-Publish`) creates the GitHub release:

```powershell
tools\release.ps1 -FoobarTemplate <a portable foobar2000 folder> [-ComponentCache <folder>] [-Publish]
```

The version comes from `scripts\core\util.js`; the release notes from `docs\releases\v<version>.md`.

# Master of Record

**A foobar2000 skin for people whose music collection lives on Discogs.**

I own a huge collection of physical media, all of it ripped digitally and tagged from
Discogs, and I wanted a player that treats those files like the records they came from: the
label, the catalogue number, the pressing, the country, the credits, the notes. Most skins
show you a title, an artist and a cover. This one puts the Discogs record front and centre,
next to what you really listen to.

It's quick with big libraries, it doesn't send your library anywhere, and I think it looks
pretty good too.

[![Home](docs/screenshots/home.png)](https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/home.png)

---

## Contents

- [Installing it](#installing-it)
- [A tour of the screens](#a-tour-of-the-screens): Home · Now playing · Playlist · Library · Details · Biography · Lyrics · Video · Search
- [Mini player: three modes](#mini-player-three-modes)
- [Themes](#themes)
- [Discogs: tags, collection and wantlist](#discogs-tags-collection-and-wantlist)
- [Plays and listening history](#plays-and-listening-history)
- [Labels and artists you love](#labels-and-artists-you-love)
- [Moved your music? Move library](#moved-your-music-move-library)
- [Settings](#settings)
- [Speed](#speed)
- [Privacy](#privacy)
- [Credits and licence](#credits-and-licence)

---

## Installing it

You'll need **foobar2000 2.x, 64-bit**, for Windows ([foobar2000.org](https://www.foobar2000.org/windows)).
A normal install or a portable one both work. The installer takes care of everything else.

1. Download `master-of-record-<version>.zip` from [Releases](../../releases) and unzip it.
2. Close foobar2000 properly with **File › Exit**. If it hides in the system tray, closing
   the window isn't enough.
3. Double-click **`Install Master of Record.cmd`**. It finds foobar2000 by itself and asks
   before changing anything. If yours is portable, it'll ask you for the folder.
4. Start foobar2000. That's it.

### What the installer actually does

It copies the skin into your foobar2000 profile folder (as `master-of-record`), then
installs whatever components are missing:

| Component | What it's for | Where it comes from |
|---|---|---|
| **Columns UI** 3.7.1 | the layout the skin lives in | included (LGPL-3.0) |
| **JSplitter** 4.4.8 | runs the skin | downloaded from its author's GitHub releases |
| **Playback Statistics** 3.1.11 | play counts, dates, ratings | downloaded from foobar2000.org |
| **Enhanced Playback Statistics** 5.0.3 | the date of every play | downloaded from its author's GitHub releases |
| **foo_discogger** 1.0.22.3.1 | tags your files from Discogs (optional, it asks) | downloaded from [our build's GitHub releases](https://github.com/definiteform/foo_discogger/releases) (LGPL) |
| **WebView2** 0.3.32 | plays music videos on the Video screen (optional, it asks) | downloaded from foobar2000.org |
| **Foo Scrobbler** 2.5.0 | scrobbles to Last.fm and ListenBrainz (optional, it asks) | included (MIT) |

A few things worth knowing:

- Components you already have are left alone. The one exception is a JSplitter older than
  4.4.8, which the skin can't run on: that gets upgraded, and the old copy is kept in
  `component-backups` in case you want it back.
- If you have foo_scrobble, which earlier versions came with, the installer offers to swap it
  for Foo Scrobbler. The old one goes to `component-backups`, and you sign in once more.
- Every download is checked against a known SHA-256 fingerprint and skipped if it doesn't
  match.
- **If you've never used Columns UI**, the layout is set up for you and foobar2000 opens
  straight into the skin. If it asks which user interface to use, pick Columns UI.
- **If you already use Columns UI**, your setup isn't touched. Go to *File › Preferences ›
  Display › Columns UI*, click **Import configuration…** and choose
  `master-of-record\setup\Master of Record.fcl`, then click **OK**. This takes the
  place of your own Columns UI layouts, so save them first with **Export configuration…** on the
  same page if you want them back. Your other Columns UI settings stay.
- **Updating from 1.2 or earlier?** Import that same file once more. It adds the player for the
  Video screen; everything else works without it.
- It never touches your music, library, playlists or play counts. Run it again any time to
  update the skin.

### Once it's running

Open *Settings › Discogs and scrobbling* and type your **Discogs username**, then hit
**Update now** to pull in your collection and wantlist. If your collection is private on
Discogs, you'll also need to paste a **personal access token** (you can make one on
discogs.com under *Settings › Developers*).

To tag your files with foo_discogger, sign it in once: *Preferences › Tools › Tagging ›
Discogger*, OAuth tab, paste a personal access token into **Token**, leave **Secret** empty
and press **Test**. The build the installer adds is [our fork](https://github.com/definiteform/foo_discogger)
of Da yuyu's component, with the fields this skin shows already switched on.

Used foo_discogger before? The installer keeps the one you have. Import the skin's tag setup
to get every field: on the same settings page, click **Open Tag mappings…** and import
`master-of-record\setup\Master of Record tags.tm`.

### Rather do it by hand?

Install foobar2000 2.x (64-bit), Columns UI and JSplitter 4.4 or later. Playback Statistics
and Enhanced Playback Statistics are optional but recommended. Then:

1. Put the `master-of-record` folder in your foobar2000 profile folder. That's usually
   `%APPDATA%\foobar2000-v2`, or the `profile` folder if foobar2000 is portable.
2. Either import `setup\Master of Record.fcl` as described above, or build it yourself: in
   *Preferences › Display › Columns UI › Layout*, make a layout with a single **JSplitter**
   panel, click **Configure panel…**, choose **In-memory**, click **Edit script…** and put
   in this one line:

   ```js
   include(fb.ProfilePath + 'master-of-record\\scripts\\main.js');
   ```

The skin keeps everything it makes (its database, cover thumbnails, log and backups) in
`<profile>\master-of-record\`. Nothing gets installed into Windows itself, not even the
fonts, which load for foobar2000 only.

---

## A tour of the screens

There's a rail down the left to switch screens (or press H, N, P, D, L, B or Y), and a
player bar along the bottom with the cover, title, controls, volume and the **waveform** of what's
playing. When the playlist holds the whole side of a record, the bar can show the whole side.
Looping music from vgmstream (loopable FLAC, game music) goes back to its loop point on the bar too.
Right-click it to change that, or to go back to a plain line.

### Home

Home is a page of blocks that you pick, order and size yourself. Hit **Customise** to move
them up, down, left or right, make each one full, 2/3, 1/2 or 1/3 width and choose how much
detail it shows. The blocks are:

- **By medium**: how much of your library came from vinyl, CD, cassette, reel-to-reel,
  shellac, SACD, DVD/Blu-ray or plain files, each with its own picture.
- **Start something**: a random album, the library, add files, unplayed vinyl, never played,
  left to rip.
- **Price watch**: pick records from your wantlist and the most you'd pay for each. The skin checks
  the cheapest copy on Discogs a few times a day and shows the ones under your price.
- **Plays by year**, or **the last 12 months**: in foobar2000 and only on Last.fm, stacked.
- **On this day**: albums of yours that came out on today's date, big anniversaries first, each
  with a few lines about it, and what you were listening to on this date in earlier years.
- **Recently played**: your latest plays, track by track.
- **Your Discogs shelf**: your formats and countries. Click a format, or *No Discogs data*,
  to see just those albums in the Library.
- **Jump back in**: a row of albums to pick from. It starts with your most played, and the
  picker on its heading switches it to recently played, recently added, on this day, never
  played, rediscover (albums you played a lot but not in the last year) or random picks. Click
  a cover for choices (play, play next, add to the playlist, open in a new playlist, Details,
  the artist, Discogs, tag), or hit its round button to just play it.
- **Most played**: your top 5, 10 or 20, with plays in foobar2000 and on Last.fm.
- **Your Discogs collection**: the newest 5, 10 or 20 additions to your collection and
  wantlist, marked when you've got the files. Add it
  under *Customise*.

There's a search bar at the top, too. On Home you can just start typing.

### Now playing

[![Now playing](docs/screenshots/now-playing.png)](https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/now-playing.png)

A big view of what's on: the cover with its record, CD, cassette or reel beside it, turning while
it plays, the label and catalogue number, what comes next, and the waveform of the whole side. On
a cassette the tape winds from one hub to the other as the side goes on. The meters can be VU,
peak, spectrum or off, and the VU meters come in your theme's colours or as blue glass with a
watt scale. Press **N**, or **Ctrl+J**.

[![Now playing with the blue glass meters](docs/screenshots/now-playing-blue.png)](https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/now-playing-blue.png)

If you like to play a side at a time, set *Settings › Playlist › At the end of a side* to pause or
stop there, and the skin tells you when to turn the record over.

### Playlist

[![Playlist](docs/screenshots/playlist.png)](https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/playlist.png)

The playlist groups tracks however suits you, from the **Group by** menu: by release, album,
artist, label or year, with more under it (all pressings of a master together, label and
number, genre, country, decade, format, quality, folder). You can also write your own with title
formatting, and have each playlist remember its own grouping.

**Release order** puts everything by an artist, or on a label, from the earliest release to the
latest, with a heading for each year. Go by when a record first came out or by the date of your
pressing, and keep compilations at the end if you like. Reissues follow the original.

[![The Playlist in release order](docs/screenshots/release-order.png)](https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/release-order.png)

Vinyl sides and discs become section breaks (Side A, Side B…), and tracks show their vinyl
position (A1, A2, B1…) whichever tag it's stored in. Each group header shows the cover, a
picture of the medium, the hi-res or lossless mark and, if it's a label you love, the
label's logo. An artist you love gets a whole banner. **Double-click a header to collapse it, and
again to expand it**, or right-click it to collapse them all, play the album or remove it from
the playlist.

If you've got two copies of the same release in different folders (say, a needle drop and
a second copy), they stay apart: each gets its own header naming its folder, and if their
tracks were mixed together in the playlist, the skin puts each copy back in order. A box set
with a folder for each disc ("Disc 1 of 3", "Disc 2 of 3") is one release under one header, and
so is a box of singles where every disc has its own title. Put a `folder.jpg` in the box's own
folder and the header shows it; each disc keeps its own sleeve.

When the window is wide enough, each track also shows how many times you've played it and when you
last did, who remixed, produced or wrote it, and whether you have the same song on another release;
click that to see which. Each can be turned off in *Settings*.

**Drag folders or files in from Windows** and drop them where you want them: a line shows the
spot, and the list scrolls if you hold near its top or bottom.

Selecting works the way you'd expect: click a track, Ctrl+click to add more, Shift+click for
a range, or click a header to take the whole album. Click it again, click empty space or
press **Escape** to clear the selection, **Ctrl+A** selects everything, and **Delete**
removes what's selected (automatic playlists can't be edited, and the menu says so). **Ctrl+Z**
brings it back.

Right-clicking a track also gives you **foobar2000 commands**, foobar2000's own menu with
everything your other components add (converters, ReplayGain, tagging and so on). It opens
right where you clicked.

Next to the list is the **album sidebar**: the cover (animated covers play), label, catalogue
number, release date, country, format, genre, style, Discogs rating, audio quality, plays
in foobar2000 and on Last.fm, links to the release and master on Discogs, and the release's notes
and credits. Every track also gets a quiet little bar showing how often you've played it.

### Library

[![Library](docs/screenshots/library.png)](https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/library.png)

Browse by album artist, label, genre, style, decade, year, format or country, with counts
next to each (Ctrl+click picks several). Albums show as **covers or a list**:

- Covers show the title, artist, year, catalogue number and medium. Hover one for the full
  Discogs summary and a play button, and use **Ctrl + wheel** (or − and +) to make them
  bigger or smaller.
- The list has columns for release date, label, catalogue number, format, country, genre
  and style, tracks and plays. Click a heading to sort by it.

You can sort by release date (to the day, either way round), recently added, album artist,
title, label and catalogue number, most played, or Discogs rating. Press **F** to filter:
it matches artist, title, label, catalogue number, year, genre, style, country and format.
Right-click a release to play it, add it, start a new playlist, look at it in Details,
browse its artist, label or style, open it on Discogs or tag it with foo_discogger.

Two more tabs help you look after the collection:

- **Left to rip**: the records in your Discogs collection that aren't in your library yet, and
  the ones you only have as another pressing.
- **Rip check**: albums worth a second look, such as missing tracks, duplicates, lossy files,
  mixed quality, no cover, or files that aren't there any more. A duplicate is the same Discogs
  release in two folders with the same tracks and quality; its header in the playlist says so
  too, and a click opens either folder. A hi-res copy beside a CD one is left alone. It only
  points things out and changes nothing.

### Details

[![Details](docs/screenshots/details.png)](https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/details.png)

Everything about the track that's playing (or the one you've selected), laid out as cards:

- **Release**: the label (with its logo if you love it), the catalogue number stamped on,
  the medium, the facts, Discogs rating stars, a have/want bar, and links to the release,
  master, artist and label on Discogs. With a Discogs access token it also shows how the
  record was pressed: the runouts for each side (click one to copy it), who pressed it
  and cut the lacquer, and the barcode. **Show all** adds every runout variant, studio, code
  and rights holder. On a box set you see the disc that's playing first, and the rest a click away.
  Not sure which pressing you own? **Which pressing do I have?** compares what's etched or
  printed on your copy (record, CD or tape) with every version on Discogs.
- **Your listening**: plays in foobar2000 and on Last.fm for the track and the album, your rating, a
  timeline from the day you added it to today with a tick for every play, and plays by
  week, month or year, whichever suits how far back they go. Plays that were counted
  without a date (from an import, say) are named underneath.
- **Your Discogs**: whether it's in your collection (with the folder and your rating), on
  your wantlist, or neither; how many copies are for sale and the cheapest price; any other
  pressings you own; and the covers of your other records by the artist, or on the label.
- **Track and file**: lossless or hi-res, sample rate and bit depth, codec, bitrate,
  channels, size, and the track's credits.

Below those come the release's credits and notes, its tracklist with play bars, **other
pressings of the same Discogs master** that you have, and **every tag** on the file, with
the Discogs ones first. Press F to filter them.

### Biography

[![Biography](docs/screenshots/biography.png)](https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/biography.png)

An artist page built entirely from your Discogs tags and your library, so nothing is
fetched online: their picture (or a mosaic of their covers), profile, aliases, members,
groups, labels and links, the releases you have, their appearances and credits, and the
tracks of theirs you play most.

### Lyrics

Lyrics come from the lyrics tags, or from an `.lrc` or `.txt` file next to the track. When a
track has neither, the skin looks it up on [LRCLIB](https://lrclib.net), a free lyrics database
that needs no account. Synced lyrics follow along with the current line lit up; click a line to
jump to it.

What it finds is kept, so it shows at once the next time. If a match isn't right, **Wrong
lyrics** looks for another one. You can turn the online look-up off in *Settings › Lyrics*.

### Video

[![Video](docs/screenshots/video.png)](https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/video.png)

The music video of the song that's playing, or the closest thing to it. The skin looks through
the videos Discogs lists for the release, then its other pressings, then other records with that
track. When a DJ has mixed two songs into one track, it looks for each of them. If there's nothing,
it shows another video by the artist, or by the DJ when it's a mix. Videos
that can't be shown in your country, or only play on YouTube itself, never make the list.

When the video is of the same song and just as long, it keeps time with your music: it starts where
the song is, and pauses, resumes and jumps along with it. You can turn that off in Settings.

It starts silent, because your music is playing. Turn the sound on and the music pauses; turn it
off, or leave the screen, and the music carries on. If it picked the wrong one, click **Not the
right one** or choose another from the list, and it remembers. It needs your Discogs access token.

### Keyboard shortcuts (F1)

Press **F1** for the whole list. The ones you'll use most:

| Keys | What they do |
|---|---|
| H, N, P, D, L, B, Y, V | Home, Now playing, Playlist, Details, Library, Biography, Lyrics, Video |
| Space | Play or pause |
| Ctrl+← and Ctrl+→ | Previous or next song |
| Ctrl+↑ and Ctrl+↓ | Volume |
| ↑, ↓ and Enter | Move through the playlist and play (hold Shift to select several) |
| ← and → | Collapse or expand the release you're in |
| J | Go to the song that's playing |
| G | Change how the playlist is grouped |
| Page Up, Page Down, Home, End | Scroll any screen |

On Home, letters start a search instead.

### Refresh covers (F5)

Changed a cover? Press **F5**, or click the refresh button at the top right, and the skin reads the
covers in front of you from your files again.

### Search (Ctrl+K)

One box for everything: settings, themes, groupings, any foobar2000 menu command,
playlists, and your library (albums, tracks, artists, labels and catalogue numbers).
On Home you don't even need Ctrl+K: just start typing.

Enter plays an album or track. Shift+Enter adds it to the current playlist, and
right-clicking it gives you the rest: play next, add to the current playlist, open it in a
new playlist, show it in Details, or open the release on Discogs.

---

## Mini player: three modes

Press **Ctrl+M**, or click the button beside minimise, and the whole window shrinks to a small
player that stays on top of your other windows. It has three modes, and clicking the cover
goes from one to the next.

[![The three modes: bar, record card and sleeve](docs/screenshots/mini-player.png)](https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/mini-player.png)

| Mode | What it shows | Good for |
|---|---|---|
| **Bar** | the cover, title, artist, catalogue number, year and side; the controls appear under the mouse | a corner of the screen while you work |
| **Record card** | a big cover with the release underneath, the controls, and what's next | seeing the release and running the music |
| **Sleeve** | just the cover, until you point at it | enjoying the artwork |

Every mode follows your theme:

[![The mini player in four themes](docs/screenshots/mini-player-themes.png)](https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/mini-player-themes.png)

- **Move it** by dragging. It opens in the same place the next time.
- **Volume** is on the mouse wheel, and a click on the progress line jumps to that point.
- **Go back** with Esc or a double-click on the cover: the full window returns the way it was.
- **Mode, size and staying on top** are in *Settings › Window and start-up*.

---

## Themes

<table>
<tr>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-dark.png"><img src="docs/screenshots/theme-dark.png" alt="Dark"></a><br>Dark</td>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-light.png"><img src="docs/screenshots/theme-light.png" alt="Light"></a><br>Light</td>
</tr>
<tr>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-paper.png"><img src="docs/screenshots/theme-paper.png" alt="Paper"></a><br>Paper</td>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-white.png"><img src="docs/screenshots/theme-white.png" alt="White"></a><br>White</td>
</tr>
<tr>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-cream.png"><img src="docs/screenshots/theme-cream.png" alt="Cream"></a><br>Cream</td>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-sky.png"><img src="docs/screenshots/theme-sky.png" alt="Sky"></a><br>Sky</td>
</tr>
<tr>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-black.png"><img src="docs/screenshots/theme-black.png" alt="Black"></a><br>Black</td>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-midnight.png"><img src="docs/screenshots/theme-midnight.png" alt="Midnight"></a><br>Midnight</td>
</tr>
<tr>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-blue.png"><img src="docs/screenshots/theme-blue.png" alt="Blue"></a><br>Blue</td>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-oxblood.png"><img src="docs/screenshots/theme-oxblood.png" alt="Oxblood"></a><br>Oxblood</td>
</tr>
<tr>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-forest.png"><img src="docs/screenshots/theme-forest.png" alt="Forest"></a><br>Forest</td>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-graphite.png"><img src="docs/screenshots/theme-graphite.png" alt="Graphite"></a><br>Graphite</td>
</tr>
<tr>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-walnut.png"><img src="docs/screenshots/theme-walnut.png" alt="Walnut"></a><br>Walnut</td>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-neon-blue.png"><img src="docs/screenshots/theme-neon-blue.png" alt="Neon blue"></a><br>Neon blue</td>
</tr>
<tr>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-neon-green.png"><img src="docs/screenshots/theme-neon-green.png" alt="Neon green"></a><br>Neon green</td>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-neon-red.png"><img src="docs/screenshots/theme-neon-red.png" alt="Neon red"></a><br>Neon red</td>
</tr>
<tr>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-neon-gold.png"><img src="docs/screenshots/theme-neon-gold.png" alt="Neon gold"></a><br>Neon gold</td>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-cover.png"><img src="docs/screenshots/theme-cover.png" alt="Cover"></a><br>Cover</td>
</tr>
<tr>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-album.png"><img src="docs/screenshots/theme-album.png" alt="Album"></a><br>Album</td>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-shuffle.png"><img src="docs/screenshots/theme-shuffle.png" alt="Shuffle"></a><br>Shuffle</td>
</tr>
<tr>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-sheffield-night.png"><img src="docs/screenshots/theme-sheffield-night.png" alt="Sheffield Night"></a><br>Sheffield Night</td>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-sheffield-day.png"><img src="docs/screenshots/theme-sheffield-day.png" alt="Sheffield Day"></a><br>Sheffield Day</td>
</tr>
<tr>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-event-horizon.png"><img src="docs/screenshots/theme-event-horizon.png" alt="Event Horizon"></a><br>Event Horizon</td>
<td align="center" width="50%"><a href="https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/theme-ops-console.png"><img src="docs/screenshots/theme-ops-console.png" alt="Ops Console"></a><br>Ops Console</td>
</tr>
</table>

Right-click anywhere, type "themes" into Ctrl+K, or go to *Settings › Look* to open the
gallery. Hovering a theme tries it on the whole skin; click to keep it.

[![The theme gallery](docs/screenshots/themes-gallery.png)](https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/themes-gallery.png)

| Group | Themes |
|---|---|
| Your colour | **Dark** and **Light**, plain surfaces with the accent you choose: eleven colours to click, or any other. Each remembers its own, so they pair well as day and night |
| Light | Paper, White, Cream, Sky |
| Dark | Black, Midnight, Blue, Oxblood, Forest, Graphite, Walnut |
| Neon | Neon blue, Neon green, Neon red, Neon gold |
| From the cover | **Cover** tints everything from the album cover, **Album** borrows its colour, and **Shuffle** gives every album a colour of its own (the same one each time) |
| Labels | **Sheffield Night** and **Sheffield Day**, a tribute to Warp Records: electric violet, heavy capitals, square corners, a dot-matrix progress bar, and a WARP callout on Warp releases. Add the Warp logo yourself if you want it in the rail |
| Sci-fi | **Event Horizon**: deep blue, a stone-grey rail, amber chevrons and a nine-chevron progress bar. **Ops Console**: black panels framed in rounded coloured blocks, with tall narrow capitals |
| Your own | pick a background and an accent; rename, tweak or delete them later |

You can also switch between a **day and a night theme** (following Windows' light/dark
mode, or by the clock), take the **accent colour from the cover**, change the **text size**
(Small, Normal, Large), use Inter or Segoe UI, and turn on **Reduce motion**.

---

## Discogs: tags, collection and wantlist

The skin reads 36 `DISCOGS_*` fields that foo_discogger writes into your files, and keeps
its own database of your releases so every screen can use them straight away.

Those numbers Discogs puts after names, like "Warp (2)", are never shown. Two names only
count as the same artist or label when their Discogs IDs match, and when two different ones
share a name, a short hint in the lists tells them apart ("Ines Calder · Japan").

**Your collection and wantlist** (on Home, in Details and in the Library) come straight from
Discogs using your username, once a day or whenever you press **Update now**. A private
collection also needs a personal access token, and so do prices, Price watch and pressing details. It stays on your computer, is only ever sent
to Discogs, and never ends up in the log or in settings backups. Folders with names like
"sold" or "gone" don't count as owned, and you can pick which folders count yourself.

**Tag with Discogs** is one click away in the Playlist, Library and Details. foo_discogger
opens, and you check the tags before anything is saved.

## Plays and listening history

- **Play counts** use whichever is higher: Playback Statistics' count, or the number of
  plays Enhanced Playback Statistics has on record.
- **Several editions of one album** add up to one total, the same on Home, in Details and in
  the Playlist. A Last.fm total that every copy carries counts once.
- **Last.fm counts** come from Enhanced Playback Statistics, a Last.fm count tag, or an
  export of your scrobbles that you import (*Settings › Discogs and scrobbling › Last.fm play
  counts*): CSV, JSON, or Georgia-ReBORN's `lastfm-import.json`. Since December 2026
  Last.fm only hands out play history to Last.fm Pro API keys, so without one the skin
  tells you that rather than showing a misleading 0.
- **Scrobbling** is done by Foo Scrobbler, to **Last.fm**, **ListenBrainz** or both. Sign in
  once under *Preferences › Tools › Foo Scrobbler › Services*. You can pause and resume it
  from the skin's Settings.
- **History** needs Enhanced Playback Statistics and powers On this day, plays by year and
  month, recently played, and the timeline in Details.

## Labels and artists you love

Got a favourite band of all time? Love an artist and their releases get a **banner of their
own** in the Playlist: a lighter band (darker on light themes) with a full-height cover, the
name in large capitals and a heart, so you spot them as you scroll. In release
order the banner is the heading over all their releases, and in mixed lists their tracks carry a
heart. Click the heart beside the name in Biography, right-click a release in the Playlist or
Library, or add them by name. When two artists share a name, their Discogs IDs keep them
apart.

[![An artist you love in the Playlist](docs/screenshots/artists-you-love.png)](https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/artists-you-love.png)

Do the same with the labels and series you care about, and their releases get a tinted
header and the label's logo in the Playlist. The sidebar gets a **label card**: the logo, how
many of its albums you have, and a small chart of their decades. Click it to see them all in
the Library. Logos are drawn as see-through shapes in your theme's colours.

The skin will only fetch a logo from Wikipedia when its file page says it's public domain
or CC0. Any other logo you add yourself, and it stays on your computer. A series (say, a
label's audiophile line) shows its parent label's logo with the series name underneath.

## Moved your music? Move library

If you've moved your music to another drive, or restored it from a backup into a new
place, *Settings › Library › Move library* points foobar2000 at the new location **without
rescanning every file**, and keeps your play counts, ratings, dates and playlists:

1. Pick the library folder that moved and paste in where it lives now.
2. The skin checks that a sample of tracks really are there, matching by size, and won't go
   ahead if they aren't.
3. foobar2000 closes for a moment while a small script backs up the library files, swaps in
   the corrected ones, updates your playlists and starts foobar2000 again. If anything goes
   wrong, it puts everything back the way it was.
4. You see what changed, with an **Undo** button.

## Settings

[![Settings, Look](docs/screenshots/settings-look.png)](https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/settings-look.png)

All the settings are on one screen, each with a line explaining what it does, and changes
take effect immediately.

| Section | What's in it |
|---|---|
| **Look** | theme, day and night, accent colour, font, player bar, movement, reduce motion, animated covers, text size |
| **Playlist** | grouping, per-playlist grouping, start groups collapsed, covers in group headers, vinyl sides and discs, sort by release date, what happens at the end of a side, custom grouping |
| **Library** | covers or list, cover size, Move library |
| **Labels and artists** | your artists, labels and series, where logos come from, hi-res and lossless marks |
| **Discogs and scrobbling** | two groups that open with a click. *Discogs*: username and token, collection and wantlist (update now, once a day, which folders count as owned), prices and pressing details in Details, foo_discogger and its tag setup, the Discogs fields in your files. *Scrobbling*: Foo Scrobbler (pause and resume), Last.fm username and play-count import, Playback Statistics, Enhanced Playback Statistics |
| **Lyrics** | find lyrics online, forget the ones it found, lyrics text size |
| **Window and start-up** | windowless mode, which screen to open on, write-ups in On this day, the mini player (mode, size, stay on top), foobar2000 preferences |
| **Play counts** | where play counts, last played and Last.fm counts are read from |
| **About** | version, the skin's data folder, **back up and restore your settings** (themes, Home, loved artists and labels with their logos, grouping and accounts, all in one file), rebuild cover pictures, the log, refresh Home |

[![Settings, Playlist](docs/screenshots/settings-playlist.png)](https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/settings-playlist.png)

[![Settings, Library](docs/screenshots/settings-library.png)](https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/settings-library.png)

[![Settings, Discogs and scrobbling](docs/screenshots/settings-accounts.png)](https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/settings-accounts.png)

[![Settings, Scrobbling](docs/screenshots/settings-scrobbling.png)](https://raw.githubusercontent.com/definiteform/master-of-record/main/docs/screenshots/settings-scrobbling.png)

---

## Speed

I wanted this to stay snappy with a really large library, so:

- Tags are read in one batch in a background worker, and the results are kept in the
  skin's own database, so Home and the Library appear instantly the next time.
- Playing a song doesn't make it re-read your library. When tracks change, it checks
  whether their tags actually changed or just their play counts, and only does the big
  re-read for real tag changes, in the background.
- Covers are read and shrunk in a background worker, newest first, and kept on disk as
  small thumbnails until an album's tags change. Covers you've scrolled past aren't
  fetched.
- Screens are only built when you first open them, and only what's on screen gets drawn.
- Moving the mouse redraws only the item you leave and the item you enter, not the whole
  screen.
- Text is drawn once and then copied as a picture, which is about 14 times faster than
  drawing it again for every frame. Covers are copied the same way.
- Scrolling glides smoothly at about 60 frames a second instead of jumping a screenful per
  wheel notch, and redraws only the list that moves. *Reduce motion* in Settings turns the
  glide off.

On a library of 220,000 tracks and 16,000 albums, playing a song causes no pause at all,
scrolling runs at about 50 frames a second on every screen, and opening the Library for the
first time in a session takes under a second.

If you replace an album's cover without changing any tags, clear the cover cache in
Settings to see the new one.

## Privacy

- The skin never sends your library or your plays anywhere. It fetches your Discogs
  collection and wantlist, prices, pressing details and small covers from Discogs, and free
  label logos from Wikipedia. Two things look up what's on screen: Lyrics sends LRCLIB the
  title, artist, album and length of the track, and On this day sends Wikipedia the title and
  artist of the albums it shows. Both can be turned off in Settings. For the Video screen, Discogs
  is asked about the track, and YouTube whether a video can be shown here; *Find videos ahead* in
  Settings turns off doing that while the music plays. foo_discogger does its own fetching, and Foo Scrobbler
  sends what you play to the services you sign in to.
- The skin never asks for a password. The optional Discogs token lives in its own file, is
  only sent to Discogs, and is never logged or backed up.
- The log holds counts and timings, not titles or file paths.

## Credits and licence

Master of Record is released under the [MIT licence](LICENSE).

- It started life as a redesign of **Georgia-ReBORN** (MIT, © 2023 TT), and it still builds
  on its ideas and some of its code. See [CREDITS.md](CREDITS.md).
- The type is **Inter** and **Saira ExtraCondensed**, both under the SIL Open Font License
  (in `fonts/`).
- The Hi-Res Audio logo and the meter bars from the FLAC logo are public domain (see
  `images/CREDITS.txt`).
- It needs **foobar2000**, **Columns UI** and **JSplitter**, and works with
  **foo_discogger**, **Playback Statistics**, **Enhanced Playback Statistics**,
  **WebView2** and **Foo Scrobbler**. Many thanks to their authors. Columns UI (LGPL-3.0) and Foo Scrobbler
  (MIT) are included unchanged, with their licences, in `setup/components/`.
- The Sheffield themes are a tribute to Warp Records.
- Discogs is a trademark of Zink Media, LLC, and Last.fm of Last.fm Ltd. Master of Record
  isn't affiliated with Discogs, Last.fm, YouTube or Warp.

## Making a release

`tools\release.ps1` does the whole thing in one go. It builds the zip, installs it into a
fresh portable foobar2000 exactly as a user would, checks the skin starts, installs it again
on top to make sure an update keeps everything, and only then (with `-Publish`) creates the
GitHub release:

```powershell
tools\release.ps1 -FoobarTemplate <a portable foobar2000 folder> [-ComponentCache <folder>] [-Publish]
```

It takes the version from `scripts\core\util.js` and the release notes from
`docs\releases\v<version>.md`.

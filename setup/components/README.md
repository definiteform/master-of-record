# Components included with Master of Record

These two foobar2000 components are included unchanged, as their licences allow.
The installer copies them into foobar2000 only when they are not installed already.

| Component | Version | Author | Licence | Source code |
|---|---|---|---|---|
| Columns UI (`foo_ui_columns`) | 3.7.1 | reupen | LGPL-3.0 (`Columns UI - COPYING.LESSER (LGPL-3.0).txt`, with the GPL-3.0 it refers to) | https://github.com/reupen/columns_ui |
| foo_scrobble | 1.6.0 | Nico Rieck | MIT (`foo_scrobble - LICENSE.txt`) | https://github.com/gix/foo_scrobble |

The other components the skin uses are not included, because their authors have not
given permission to share them. The installer downloads them from their official pages
and checks each file against a known fingerprint (SHA-256) before installing it:

| Component | Version | Official page |
|---|---|---|
| JSplitter (`foo_uie_jsplitter`) | 4.4.8 | https://github.com/dima-lur/jsplitter |
| Playback Statistics (`foo_playcount`) | 3.1.11 | https://www.foobar2000.org/components/view/foo_playcount |
| Enhanced Playback Statistics (`foo_enhanced_playcount`) | 5.0.3 | https://www.foobar2000.org/components/view/foo_enhanced_playcount |
| foo_discogger (optional, for tagging) | | https://www.foobar2000.org/components/view/foo_discogger |

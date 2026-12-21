"""Make a small, made-up music library for testing the skin.

Nothing here comes from a real library. Every artist, album, label, catalogue
number and play count is invented. The audio is silence, stored as tiny FLAC
files, and each album folder gets a generated cover.png.

Usage:  python -I make_synthetic_library.py <output folder>
"""
import os
import random
import struct
import sys
import zlib
from datetime import datetime, timedelta

SAMPLE_RATE = 44100
BLOCK = 4096


# ---------------------------------------------------------------- FLAC writer
def crc8(data):
    crc = 0
    for b in data:
        crc ^= b
        for _ in range(8):
            crc = ((crc << 1) ^ 0x07) & 0xFF if crc & 0x80 else (crc << 1) & 0xFF
    return crc


def crc16(data):
    crc = 0
    for b in data:
        crc ^= b << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x8005) & 0xFFFF if crc & 0x8000 else (crc << 1) & 0xFFFF
    return crc


def utf8_num(n):
    if n < 0x80:
        return bytes([n])
    if n < 0x800:
        return bytes([0xC0 | (n >> 6), 0x80 | (n & 0x3F)])
    if n < 0x10000:
        return bytes([0xE0 | (n >> 12), 0x80 | ((n >> 6) & 0x3F), 0x80 | (n & 0x3F)])
    return bytes([0xF0 | (n >> 18), 0x80 | ((n >> 12) & 0x3F), 0x80 | ((n >> 6) & 0x3F), 0x80 | (n & 0x3F)])


RATE_CODE = {44100: 9, 48000: 10, 96000: 11, 192000: 3, 88200: 1}


def silent_flac(path, seconds, tags, rate=SAMPLE_RATE, bits=16):
    total = int(seconds * rate)
    si = bytearray()
    si += struct.pack('>HH', BLOCK, BLOCK)
    si += b'\x00\x00\x00' * 2  # min/max frame size unknown
    # 20 bits rate, 3 bits channels-1, 5 bits bps-1, 36 bits total samples
    v = (rate << 44) | (1 << 41) | ((bits - 1) << 36) | total
    si += v.to_bytes(8, 'big')
    si += b'\x00' * 16  # MD5 unknown

    vendor = b'synthetic test library'
    vc = struct.pack('<I', len(vendor)) + vendor + struct.pack('<I', len(tags))
    for k, val in tags:
        e = f'{k}={val}'.encode('utf-8')
        vc += struct.pack('<I', len(e)) + e

    out = bytearray(b'fLaC')
    out += bytes([0x00]) + len(si).to_bytes(3, 'big') + si
    out += bytes([0x84]) + len(vc).to_bytes(3, 'big') + vc  # last metadata block

    frame_no = 0
    done = 0
    while done < total:
        n = min(BLOCK, total - done)
        hdr = bytearray(b'\xFF\xF8')
        hdr.append(((12 if n == BLOCK else 7) << 4) | RATE_CODE[rate])  # block size code, sample rate
        hdr.append((1 << 4) | ((6 if bits == 24 else 4) << 1))  # stereo, 16 or 24 bit
        hdr += utf8_num(frame_no)
        if n != BLOCK:
            hdr += struct.pack('>H', n - 1)
        hdr.append(crc8(hdr))
        frame = hdr + (b'\x00' * (1 + bits // 8)) * 2  # two CONSTANT subframes of value 0
        frame += struct.pack('>H', crc16(frame))
        out += frame
        done += n
        frame_no += 1
    with open(path, 'wb') as f:
        f.write(out)


# ----------------------------------------------------------------- PNG writer
def cover_png(path, seed, size=400):
    rnd = random.Random(seed)
    hue = rnd.random()

    def hsv(h, s, v):
        i = int(h * 6) % 6
        f = h * 6 - int(h * 6)
        p, q, t = v * (1 - s), v * (1 - f * s), v * (1 - (1 - f) * s)
        r, g, b = [(v, t, p), (q, v, p), (p, v, t), (p, q, v), (t, p, v), (v, p, q)][i]
        return int(r * 255), int(g * 255), int(b * 255)

    bg = hsv(hue, 0.55 + rnd.random() * 0.3, 0.35 + rnd.random() * 0.4)
    fg = hsv((hue + 0.45 + rnd.random() * 0.2) % 1, 0.6, 0.9)
    cx, cy = rnd.randint(size // 4, 3 * size // 4), rnd.randint(size // 4, 3 * size // 4)
    rad = rnd.randint(size // 6, size // 3)
    stripes = rnd.choice([0, 4, 7, 11])
    rows = bytearray()
    for y in range(size):
        rows.append(0)
        for x in range(size):
            k = 1 - 0.35 * (y / size)
            c = [int(ch * k) for ch in bg]
            d = (x - cx) ** 2 + (y - cy) ** 2
            if d < rad * rad:
                c = list(fg)
                if stripes and ((y // stripes) % 2):
                    c = [int(ch * 0.8) for ch in fg]
            rows += bytes(c)

    def chunk(t, data):
        return struct.pack('>I', len(data)) + t + data + struct.pack('>I', zlib.crc32(t + data) & 0xFFFFFFFF)

    png = b'\x89PNG\r\n\x1a\n'
    png += chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0))
    png += chunk(b'IDAT', zlib.compress(bytes(rows), 9))
    png += chunk(b'IEND', b'')
    with open(path, 'wb') as f:
        f.write(png)


# ------------------------------------------------------------ made-up catalog
WORDS_A = ['Quiet', 'Paper', 'Velvet', 'Northern', 'Hollow', 'Amber', 'Glass', 'Static', 'Copper',
           'Midnight', 'Salt', 'Lantern', 'Orchard', 'Marble', 'Silver', 'Driftwood', 'Cinder', 'Juniper']
WORDS_B = ['Lanterns', 'Harbours', 'Engines', 'Tides', 'Satellites', 'Rooms', 'Pilots', 'Gardens',
           'Signals', 'Machines', 'Weather', 'Rivers', 'Choir', 'Archive', 'Kites', 'Assembly']
TITLE_W = ['Low Light', 'Field Notes', 'Second Summer', 'Night Ferry', 'The Long Room', 'Small Hours',
           'Open Water', 'Slow Signal', 'Common Ground', 'Weathervane', 'Afterimage', 'Blue Hour',
           'Houses', 'Tin Roof', 'Parallel', 'Undertow', 'Glow', 'Northbound', 'Postcards', 'Echo Park',
           'Daybreak', 'Ivory', 'Ribbon', 'Lighthouse', 'Paperweight', 'Moth', 'Lowlands', 'Static Bloom']
LABELS = [('Fernhouse Records', 'FHR'), ('Bluecoat Sound', 'BCS'), ('Okapi Disc', 'OKD'),
          ('Harrow & Pine', 'H&P'), ('Kestrel Audio', 'KES'), ('Lumen Pressings', 'LUM')]
COUNTRIES = ['UK', 'US', 'Germany', 'Japan', 'Netherlands', 'France', 'Canada', 'Europe']
FORMATS = [('Vinyl, LP, Album', 'Vinyl'), ('Vinyl, LP, Album, Reissue, 180g', 'Vinyl'),
           ('Vinyl, 12", 45 RPM, EP', 'Vinyl'), ('CD, Album', 'CD'), ('CD, Album, Remastered', 'CD'),
           ('File, FLAC, Album', 'Digital Media')]
GENRES = [('Electronic', ['Ambient', 'Downtempo', 'IDM']), ('Rock', ['Indie Rock', 'Post-Rock', 'Shoegaze']),
          ('Jazz', ['Modal', 'Soul-Jazz', 'Cool Jazz']), ('Folk, World, & Country', ['Folk', 'Folk Rock']),
          ('Funk / Soul', ['Soul', 'Neo Soul'])]


# A made-up label whose catalogue numbers do not sort by date, the way real
# labels mix series (TWR, TWRCD, and a "10TWR" 12-inch series that sorts first
# as text). Orla Venn's first release came out on a small label in March, then
# the same master on Tenwatt in June of the same year: only the full date from
# foo_discogger's DISCOGS_RELEASED_RAW puts them in the right order, because
# DISCOGS_RELEASED here holds only the year.
LABEL_STORY = [
    # artist,           album,              label,               catno,       released,     release, master, format
    ('Orla Venn',       'Harbour Lights',   'Fernhouse Records', 'FHR-301',   '2009-03-02', 9800101, 9790001, ('Vinyl, LP, Album', 'Vinyl')),
    ('Orla Venn',       'Harbour Lights',   'Tenwatt Records',   'TWR 182',   '2009-06-29', 9800455, 9790001, ('CD, Album', 'CD')),
    ('Teodor Vale',     'Kite Season',      'Tenwatt Records',   'TWR 045',   '1998-04-14', 9800020, 9790010, ('Vinyl, LP, Album', 'Vinyl')),
    ('Ines Calder',     'Night Index',      'Tenwatt Records',   'TWRCD 120', '2003-11-17', 9800210, 9790020, ('CD, Album', 'CD')),
    ('The Glass Signals', 'Copper Wire EP', 'Tenwatt Records, Harbourside Recordings International', '10TWR 314, HRI 0042', '2012-10-01', 9800902, 9790030, ('Vinyl, 12", 45 RPM, EP', 'Vinyl')),
    ('Orla Venn',       'Salt Marsh',       'Tenwatt Records',   'TWR 230',   '2014-05-19', 9801120, 9790040, ('File, FLAC, Album', 'Digital Media')),
]


MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
ROLES = ['Producer', 'Mixed By', 'Mastered By', 'Artwork', 'Written-By', 'Engineer']
PEOPLE = ['R. Ashdown', 'M. Okafor', 'L. Brandt', 'S. Ferreira', 'K. Nyberg', 'T. Hollis', 'J. Arendt']


GROUP_MEMBERS = {'The Glass Signals': ['Orla Venn', 'Teodor Vale', 'K. Nyberg']}
CITIES = ['Bristol', 'Gothenburg', 'Leeds', 'Lisbon', 'Utrecht', 'Hamburg', 'Cork']


def artist_extras(artist):
    """Invented artist tags in foo_discogger's layout (lists joined with '; ')."""
    r = random.Random(sum(map(ord, artist)) * 7919)
    slug = artist.lower().replace(' ', '-')
    group = artist.startswith('The ')
    city, year = r.choice(CITIES), r.randint(1985, 2008)
    profile = (f"[b]{artist}[/b] {'formed' if group else 'started recording'} in {city} in {year}. "
               f"Early singles came out on small labels before a long run on [l=Tenwatt Records].\n\n"
               f"Known for patient, tape-heavy records and live shows that rework the albums. "
               f"See also [a=The Glass Signals] and [url=https://example.invalid/{slug}]the official site[/url].\n\n"
               f"This profile is invented sample text, long enough to need a Show all button on narrow windows. "
               f"It mentions [r=9800012] and [m=9790001] to test Discogs markup.")
    tags = [('DISCOGS_ARTIST_PROFILE', profile),
            ('DISCOGS_ARTISTS_URLS', f'https://example.invalid/{slug}; https://music.example.invalid/{slug}'),
            ('DISCOGS_ARTISTS_ALL_NAME_VARIATIONS', '; '.join([artist.replace('The ', ''), artist.upper()]))]
    if group:
        members = GROUP_MEMBERS.get(artist) or r.sample(PEOPLE, 3)
        tags.append(('DISCOGS_ARTISTS_MEMBERS', '; '.join(members)))
    else:
        first, last = (artist.split(' ', 1) + [''])[:2]
        tags += [('DISCOGS_ARTIST_REALNAME', f'{first} {r.choice("ABCDEMRS")}. {last}'.strip()),
                 ('DISCOGS_ARTISTS_ALIASES', f'{first[0]}{last[:1]} Sound; {last} Ensemble')]
        groups = [g for g, m in GROUP_MEMBERS.items() if artist in m]
        if groups:
            tags.append(('DISCOGS_ARTISTS_INGROUPS', '; '.join(groups)))
    return tags


def discogger_extras(artist, label, rid, t):
    """The extra tags foo_discogger writes, filled with invented, deterministic text."""
    r = random.Random(rid)
    credits = ', '.join(f'{role} - {r.choice(PEOPLE)}' for role in r.sample(ROLES, 3))
    if rid % 3 == 0:  # a person with several roles, as Discogs writes it
        credits += f', Producer, Mixed By - {r.choice(PEOPLE)}, Guitar, Bass - {r.choice(PEOPLE)}'
    copies = r.randint(300, 3000)
    if rid % 4 == 1 and artist != 'Orla Venn':
        credits += ', Vocals - Orla Venn'
    notes = f'Invented sample release for testing. Pressed in {copies} copies.'
    if rid % 2 == 0:  # longer notes with Discogs markup
        notes = (f'Recorded at [l=Harbourside Studio] over {r.randint(2, 9)} days. '
                 f'Thanks to [a={artist}] and everyone at [url=https://example.invalid]{label}[/url].\n\n'
                 f'[b]Limited[/b] to {copies} copies on {r.choice(["black", "clear", "marbled"])} vinyl. '
                 f'Includes an insert with lyrics and photographs. See also [r={rid - 7}].\n\n'
                 'Side A recorded live to tape; side B overdubbed later. '
                 'All tracks published by Invented Music Ltd. Made in the EU. '
                 'This text is long on purpose, so the skin can show the first lines and a Show all button.')
    return [('DISCOGS_LABEL_ID', str(20000 + sum(map(ord, label)))),
            ('DISCOGS_RELEASE_CREDITS', credits),
            ('DISCOGS_RELEASE_NOTES', notes),
            ('DISCOGS_MEMBERS_HAVE', str(r.randint(20, 4000))), ('DISCOGS_MEMBERS_WANT', str(r.randint(5, 2500))),
            ('DISCOGS_SUBMITTED_BY', 'sample-data')] + artist_extras(artist) + \
        ([('DISCOGS_SERIES', 'Harbour Series'), ('DISCOGS_SERIES_NUMBER', str(rid % 40))] if rid % 5 == 0 else []) + ([('DISCOGS_TRACK_CREDITS', f'Featuring - {r.choice(PEOPLE)}')] if t == 2 else [])


# Invented lyrics for the sample tracks (written for this test library).
SAMPLE_LRC = """[ar:The Glass Signals]
[ti:Low Light]
[00:04.00]Copper on the window, the evening coming in
[00:09.50]Every lamp along the harbour learning how to dim
[00:15.00]I kept the radio low so the room could hear the sea
[00:21.00]
[00:23.00]Low light, low light
[00:27.50]Hold the wire steady, hold it to the line
[00:33.00]Low light, low light
[00:37.50]Every quiet signal finds its way to mine
[00:44.00]
[00:46.00]Tape hiss on the landing, a song we never named
[00:51.50]Ten watts and a promise, and the static stayed the same
[00:57.00]I wrote the numbers down on the inside of the sleeve
[01:03.00]So I would know the pressing if you ever had to leave
[01:09.00]
[01:11.00]Low light, low light
[01:15.50]Hold the wire steady, hold it to the line
[01:21.00]Low light, low light
[01:25.50]Every quiet signal finds its way to mine
[01:32.00]"""
SAMPLE_PLAIN = """Blue hour on the platform
Trains that never stop
Your coat still on the hook by the door

I counted all the windows
Lit along the bay
Forty-one, and one of them was yours

Blue hour, blue hour
Slow enough to stay
Blue hour, blue hour
Nothing more to say"""
SAMPLE_LRC_FILE = """[ti:Lighthouse]
[00:03.00]Turn the beam around, the coast is calling
[00:08.00]Every ship a sentence, every wave a word
[00:13.00]Turn the beam around, the night is falling
[00:18.00]Say it to the water so it can be heard
[00:24.00]
[00:26.00]Lighthouse, lighthouse
[00:31.00]Keep the slow light turning
[00:36.00]Lighthouse, lighthouse
[00:41.00]Till the morning comes"""


def write_label_story(out, now):
    rnd = random.Random(1225)
    for artist, album, label, catno, released, rid, master, (fmt, media) in LABEL_STORY:
        year = released[:4]
        folder = os.path.join(out, f'{artist} - {year} - {album} [{catno}]'.replace('/', '-').replace('"', ''))
        os.makedirs(folder, exist_ok=True)
        cover_png(os.path.join(folder, 'cover.png'), rid)
        ntracks = rnd.randint(4, 7)
        for t in range(1, ntracks + 1):
            title = rnd.choice(TITLE_W)
            side = 'A' if t <= (ntracks + 1) // 2 else 'B'
            pos = t if side == 'A' else t - (ntracks + 1) // 2
            vpos = f'{side}{pos}' if media == 'Vinyl' else f'{t:02d}'
            plays = rnd.randint(0, 20)
            tags = [('ARTIST', artist), ('ALBUM ARTIST', artist), ('ALBUM', album), ('TITLE', title),
                    ('TRACKNUMBER', vpos), ('VINYLTRACK', vpos), ('TOTALTRACKS', str(ntracks)), ('DATE', '2009' if master == 9790001 else year),
                    ('GENRE', 'Electronic'), ('STYLE', 'Ambient, IDM'), ('LABEL', label), ('CATALOGNUMBER', catno),
                    ('MEDIA', media),
                    ('DISCOGS_RELEASE_ID', str(rid)), ('DISCOGS_MASTER_RELEASE_ID', str(master)),
                    ('DISCOGS_LABEL', label), ('DISCOGS_CATALOG', catno), ('DISCOGS_COUNTRY', 'UK'),
                    ('DISCOGS_FORMAT', fmt), ('DISCOGS_RELEASED_RAW', released),
                    ('DISCOGS_RELEASED', f'{int(released[8:10])} {MONTHS[int(released[5:7]) - 1]} {released[:4]}'),
                    ('LASTFM_PLAYCOUNT', str(plays))] + discogger_extras(artist, label, rid, t)
            if plays:
                tags += [('PLAY_COUNT', str(plays)), ('LAST_PLAYED', (now - timedelta(days=rnd.randint(1, 300))).strftime('%Y-%m-%d %H:%M:%S'))]
            lrc_file = None
            if rid == 9800902:  # Copper Wire EP: every way lyrics can arrive (no rnd calls here)
                if t == 1:
                    tags += [('LYRICS', SAMPLE_LRC), ('DISCOGS_TRACK_CREDITS', 'Lyrics By - Orla Venn, Music By - Teodor Vale')]
                elif t == 2:
                    tags += [('UNSYNCEDLYRICS', SAMPLE_PLAIN)]
                elif t == 3:
                    lrc_file = SAMPLE_LRC_FILE
            path = os.path.join(folder, f'{t:02d} - {title}.flac')
            silent_flac(path, rnd.randint(95, 330), tags)
            if lrc_file:
                with open(path[:-5] + '.lrc', 'w', encoding='utf-8') as fh:
                    fh.write(lrc_file)


# Releases for testing "labels you love" and the hi-res / lossless badges.
# Artists, titles and catalogue numbers are invented; only the label and
# series names are real, so the skin's matching and logo lookup can be tried.
LOVED_STORY = [
    # artist,               album,             label,                  series,                 catno,       released,     rid,     format,                                    rate,  bits
    ('Mira Holt',           'Static Garden',   'Warp Records',         '',                     'WARP 9512', '2021-03-12', 9900101, ('CD, Album', 'CD'),                        44100, 16),
    ('Kiln Theory',         'Paper Engines',   'Ninja Tune',           '',                     'ZEN 9288',  '2019-09-06', 9900202, ('File, FLAC, Album', 'Digital Media'),      48000, 24),
    ('Della Monroe',        'Southside Rain',  'Chess',                '',                     'LP 91532',  '1962-05-00', 9900303, ('Vinyl, LP, Album, Mono', 'Vinyl'),       44100, 16),
    ('Earl Whitlock Trio',  'Late Set',        'Cadet',                '',                     'LPS 9801',  '1968-00-00', 9900404, ('Vinyl, LP, Album', 'Vinyl'),             44100, 16),
    ('Della Monroe',        'Southside Rain',  'Analogue Productions', '',                     'AAPB 9091', '2016-08-19', 9900505, ('Vinyl, LP, Album, Reissue, 180g', 'Vinyl'), 96000, 24),
    ('The Hollow Coasts',   'Pacific Static',  'Rhino Records (2)',    'Rhino High Fidelity',  'R1 99001',  '2023-04-21', 9900606, ('Vinyl, LP, Album, Reissue, 180g', 'Vinyl'), 192000, 24),
]


def write_loved_labels(out, now):
    rnd = random.Random(4242)
    for artist, album, label, series, catno, released, rid, (fmt, media), rate, bits in LOVED_STORY:
        year = released[:4]
        folder = os.path.join(out, f'{artist} - {year} - {album} [{catno}]')
        os.makedirs(folder, exist_ok=True)
        cover_png(os.path.join(folder, 'cover.png'), rid)
        ntracks = 3
        month = int(released[5:7])
        shown = f'{MONTHS[month - 1]} {year}' if month else year
        for t in range(1, ntracks + 1):
            title = rnd.choice(TITLE_W)
            vpos = (f'A{t}' if t < 3 else 'B1') if media == 'Vinyl' else f'{t:02d}'
            plays = rnd.randint(0, 12)
            tags = [('ARTIST', artist), ('ALBUM ARTIST', artist), ('ALBUM', album), ('TITLE', title),
                    ('TRACKNUMBER', vpos), ('TOTALTRACKS', str(ntracks)), ('DATE', year),
                    ('GENRE', 'Electronic' if label in ('Warp Records', 'Ninja Tune') else 'Blues' if label == 'Chess' else 'Jazz'),
                    ('LABEL', label), ('CATALOGNUMBER', catno), ('MEDIA', media),
                    ('DISCOGS_RELEASE_ID', str(rid)), ('DISCOGS_LABEL', label), ('DISCOGS_CATALOG', catno),
                    ('DISCOGS_COUNTRY', 'US' if label in ('Chess', 'Cadet', 'Analogue Productions', 'Rhino Records (2)') else 'UK'),
                    ('DISCOGS_FORMAT', fmt), ('DISCOGS_RELEASED_RAW', released), ('DISCOGS_RELEASED', shown),
                    ('DISCOGS_RELEASE_NOTES', 'Invented sample release for testing the labels you love.'),
                    ('LASTFM_PLAYCOUNT', str(plays))]
            if series:
                tags += [('DISCOGS_SERIES', series), ('DISCOGS_SERIES_NUMBER', '1')]
            if plays:
                tags += [('PLAY_COUNT', str(plays)), ('LAST_PLAYED', (now - timedelta(days=rnd.randint(1, 300))).strftime('%Y-%m-%d %H:%M:%S'))]
            silent_flac(os.path.join(folder, f'{t:02d} - {title}.flac'), rnd.randint(60, 140), tags, rate, bits)


# Discogs numbers names it already has: "Warp (2)". Two cases for the skin:
#  - the same label written two ways (same DISCOGS_LABEL_ID): shown as one;
#  - different artists / labels that share a name (different IDs): kept apart.
NAME_STORY = [
    # artist,             artist id, album,          label,                label id,                                  country,  released
    ('Ada Morrow',        None,      'Quiet Rooms',  'Kestrel Audio (2)',  str(20000 + sum(map(ord, 'Kestrel Audio'))), 'UK',     '2004-06-11'),
    ('Ines Calder (2)',   '777001',  'Night Ferry',  'Harrow & Pine (2)',  '778001',                                   'Japan',  '1975-02-01'),
    ('Ines Calder (2)',   '777001',  'Paper Lanterns', 'Harrow & Pine (2)', '778001',                                  'Japan',  '1977-10-01'),
]


def write_name_story(out, now):
    rnd = random.Random(777)
    for artist, aid, album, label, lid, country, released in NAME_STORY:
        year = released[:4]
        folder = os.path.join(out, f'{artist} - {year} - {album}')
        os.makedirs(folder, exist_ok=True)
        rid = 9800000 + sum(map(ord, artist + album))
        cover_png(os.path.join(folder, 'cover.png'), rid)
        for t in range(1, 3):
            title = rnd.choice(TITLE_W)
            tags = [('ARTIST', artist), ('ALBUM ARTIST', artist), ('ALBUM', album), ('TITLE', title),
                    ('TRACKNUMBER', f'{t:02d}'), ('TOTALTRACKS', '2'), ('DATE', year), ('GENRE', 'Jazz'),
                    ('LABEL', label), ('CATALOGNUMBER', f'NS-{t}{rid % 100:02d}'), ('MEDIA', 'CD'),
                    ('DISCOGS_RELEASE_ID', str(rid)), ('DISCOGS_LABEL', label), ('DISCOGS_LABEL_ID', lid),
                    ('DISCOGS_CATALOG', f'NS-{rid % 1000:03d}'), ('DISCOGS_COUNTRY', country),
                    ('DISCOGS_FORMAT', 'CD, Album'), ('DISCOGS_RELEASED_RAW', released),
                    ('DISCOGS_RELEASE_NOTES', 'Invented sample release for testing names Discogs numbers.')]
            if aid:
                tags.append(('DISCOGS_ARTIST_ID', aid))
            silent_flac(os.path.join(folder, f'{t:02d} - {title}.flac'), rnd.randint(60, 120), tags)


# ---------------------------------------------------------------- animated covers
# Three releases get a moving cover, one per format the skin plays: a square
# that drifts across a coloured background. Written by hand (no image library):
# GIF with LZW, APNG with zlib, WebP with a tiny lossless (VP8L) encoder.

def _frames(n=48, size=240, sq=80):
    """[(pixel rows of (r, g, b))] for n frames: background and a moving square."""
    out = []
    for f in range(n):
        # there and back again, so the loop has no jump
        t = f / (n // 2) if f < n // 2 else 2 - f / (n // 2)
        x0 = int((size - sq) * t)
        rows = []
        for y in range(size):
            inside_y = (size - sq) // 2 <= y < (size + sq) // 2
            rows.append([(250, 200, 60) if inside_y and x0 <= x < x0 + sq else (30, 60, 120) for x in range(size)])
        out.append(rows)
    return out


def _lzw(indices, min_size):
    clear, eoi = 1 << min_size, (1 << min_size) + 1
    size, table, nxt = min_size + 1, {}, eoi + 1
    out, bits, nbits = bytearray(), 0, 0
    def emit(code):
        nonlocal bits, nbits
        bits |= code << nbits; nbits += size
        while nbits >= 8:
            out.append(bits & 255); bits >>= 8; nbits -= 8
    emit(clear)
    w = (indices[0],)
    for k in indices[1:]:
        wk = w + (k,)
        if wk in table or len(wk) == 1:
            w = wk; continue
        emit(table[w] if len(w) > 1 else w[0])
        if nxt < 4096:
            table[wk] = nxt; nxt += 1
            if nxt > (1 << size) and size < 12: size += 1
        else:
            emit(clear); table, nxt, size = {}, eoi + 1, min_size + 1
        w = (k,)
    emit(table[w] if len(w) > 1 else w[0])
    emit(eoi)
    if nbits: out.append(bits & 255)
    return bytes(out)


def write_gif(path, frames, delay_cs=4):
    size = len(frames[0])
    pal = [(30, 60, 120), (250, 200, 60), (0, 0, 0), (0, 0, 0)]
    o = bytearray(b'GIF89a' + struct.pack('<HH', size, size) + bytes([0xF1, 0, 0]))
    for c in pal: o += bytes(c)
    o += b'\x21\xFF\x0BNETSCAPE2.0\x03\x01\x00\x00\x00'
    for rows in frames:
        idx = [pal.index(px) for row in rows for px in row]
        o += bytes([0x21, 0xF9, 4, 0x04]) + struct.pack('<H', delay_cs) + b'\x00\x00'
        o += b'\x2C' + struct.pack('<HHHH', 0, 0, size, size) + b'\x00\x02'
        data = _lzw(idx, 2)
        for i in range(0, len(data), 255):
            chunk = data[i:i + 255]; o += bytes([len(chunk)]) + chunk
        o += b'\x00'
    o += b'\x3B'
    open(path, 'wb').write(bytes(o))


def write_apng(path, frames, delay_ms=40):
    import zlib
    size = len(frames[0])
    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    o = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0))
    o += chunk(b'acTL', struct.pack('>II', len(frames), 0))
    seq = 0
    for i, rows in enumerate(frames):
        o += chunk(b'fcTL', struct.pack('>IIIIIHHBB', seq, size, size, 0, 0, delay_ms, 1000, 0, 0)); seq += 1
        raw = zlib.compress(b''.join(b'\x00' + bytes(v for px in row for v in px) for row in rows), 9)
        if i == 0: o += chunk(b'IDAT', raw)
        else: o += chunk(b'fdAT', struct.pack('>I', seq) + raw); seq += 1
    o += chunk(b'IEND', b'')
    open(path, 'wb').write(o)


def _vp8l(rows):
    """Lossless WebP bitstream for an image of at most two colours (simple prefix codes)."""
    h, w = len(rows), len(rows[0])
    cols = sorted({px for row in rows for px in row})
    bits, n = 0, 0
    out = bytearray()
    def put(v, k):
        nonlocal bits, n
        bits |= v << n; n += k
        while n >= 8: out.append(bits & 255); bits >>= 8; n -= 8
    out.append(0x2F)
    put(w - 1, 14); put(h - 1, 14); put(0, 1); put(0, 3)
    put(0, 1)  # no transforms
    put(0, 1)  # no colour cache
    put(0, 1)  # no meta prefix codes
    chans = []
    for ch in (1, 0, 2, None):  # green, red, blue, alpha
        vals = sorted({c[ch] for c in cols}) if ch is not None else [255]
        chans.append(vals)
        put(1, 1); put(len(vals) - 1, 1); put(1, 1); put(vals[0], 8)
        if len(vals) == 2: put(vals[1], 8)
    put(1, 1); put(0, 1); put(0, 1); put(0, 1)  # distance code: one symbol, never used
    for row in rows:
        for px in row:
            for ci, ch in enumerate((1, 0, 2)):
                if len(chans[ci]) == 2: put(chans[ci].index(px[ch]), 1)
    if n: out.append(bits & 255)
    return bytes(out)


def write_webp(path, frames, delay_ms=40):
    size = len(frames[0])
    def chunk(t, d):
        return t + struct.pack('<I', len(d)) + d + (b'\x00' if len(d) & 1 else b'')
    le24 = lambda v: struct.pack('<I', v)[:3]
    body = chunk(b'VP8X', bytes([0x02, 0, 0, 0]) + le24(size - 1) + le24(size - 1))
    body += chunk(b'ANIM', struct.pack('<IH', 0, 0))
    for rows in frames:
        body += chunk(b'ANMF', le24(0) + le24(0) + le24(size - 1) + le24(size - 1) + le24(delay_ms) + b'\x02' + chunk(b'VP8L', _vp8l(rows)))
    open(path, 'wb').write(b'RIFF' + struct.pack('<I', 4 + len(body)) + b'WEBP' + body)


def write_animated_covers(out):
    frames = _frames()
    targets = [('Ines Calder (2) - 1975 - Night Ferry', 'cover.gif', write_gif),
               ('Ines Calder (2) - 1977 - Paper Lanterns', 'cover.webp', write_webp),
               ('Ada Morrow - 2004 - Quiet Rooms', 'animated.png', write_apng)]
    for folder, name, fn in targets:
        fn(os.path.join(out, folder, name), frames)


def main(out):
    rnd = random.Random(20261221)
    now = datetime(2026, 12, 20, 21, 0, 0)
    os.makedirs(out, exist_ok=True)
    artists = sorted({f'The {rnd.choice(WORDS_A)} {rnd.choice(WORDS_B)}' for _ in range(30)})[:14]
    artists += ['Ada Morrow', 'Teodor Vale', 'Ines Calder', 'Juno Hart']
    release_id = 9100000
    count = 0
    for ai, artist in enumerate(artists):
        for alb in range(rnd.choice([1, 2, 3])):
            release_id += rnd.randint(1000, 90000)
            album = rnd.choice(TITLE_W)
            year = rnd.randint(1968, 2025)
            label, prefix = rnd.choice(LABELS)
            fmt, media = rnd.choice(FORMATS)
            genre, styles = rnd.choice(GENRES)
            style = ', '.join(rnd.sample(styles, k=min(2, len(styles))))
            country = rnd.choice(COUNTRIES)
            catno = f'{prefix}-{rnd.randint(1, 240):03d}'
            master = release_id - rnd.randint(100, 5000)
            rating = round(3 + rnd.random() * 2, 2)
            votes = rnd.randint(3, 900)
            # play history: some albums are favourites, some never played
            fav = rnd.random()
            folder = os.path.join(out, f'{artist} - {year} - {album} [{catno}]'.replace('/', '-').replace('"', ''))
            os.makedirs(folder, exist_ok=True)
            cover_png(os.path.join(folder, 'cover.png'), release_id)
            ntracks = rnd.randint(5, 9)
            month, day = rnd.randint(1, 12), rnd.randint(1, 28)  # one release date per release
            last_album_play = now - timedelta(days=rnd.randint(0, 400), minutes=rnd.randint(0, 1400))
            for t in range(1, ntracks + 1):
                title = rnd.choice(TITLE_W)
                secs = rnd.randint(95, 330)
                side = 'A' if t <= (ntracks + 1) // 2 else 'B'
                pos = t if side == 'A' else t - (ntracks + 1) // 2
                plays = 0 if fav < 0.2 else int(fav * fav * rnd.randint(4, 60))
                lfm = plays + (rnd.randint(0, 25) if plays else 0)
                vpos = f'{side}{pos}' if media == 'Vinyl' else f'{t:02d}'
                tags = [('ARTIST', artist), ('ALBUM ARTIST', artist), ('ALBUM', album), ('TITLE', title),
                        ('TRACKNUMBER', vpos), ('VINYLTRACK', vpos), ('TOTALTRACKS', str(ntracks)), ('DATE', str(year)),
                        ('GENRE', genre), ('STYLE', style), ('LABEL', label), ('CATALOGNUMBER', catno),
                        ('MEDIA', media),
                        ('DISCOGS_RELEASE_ID', str(release_id)), ('DISCOGS_MASTER_RELEASE_ID', str(master)),
                        ('DISCOGS_ARTIST_ID', str(500000 + ai)), ('DISCOGS_LABEL', label),
                        ('DISCOGS_CATALOG', catno), ('DISCOGS_COUNTRY', country), ('DISCOGS_FORMAT', fmt),
                        ('DISCOGS_RELEASED_RAW', f'{year}-{month:02d}-{day:02d}'),
                        ('DISCOGS_RELEASED', f'{day} {MONTHS[month - 1]} {year}'),
                        ('DISCOGS_RATING', str(rating)), ('DISCOGS_VOTES', str(votes)),
                        ('LASTFM_PLAYCOUNT', str(lfm))] + discogger_extras(artist, label, release_id, t)
                if plays:
                    lp = last_album_play - timedelta(minutes=t * 4)
                    fp = lp - timedelta(days=rnd.randint(30, 3000))
                    tags += [('PLAY_COUNT', str(plays)), ('LAST_PLAYED', lp.strftime('%Y-%m-%d %H:%M:%S')),
                             ('FIRST_PLAYED', fp.strftime('%Y-%m-%d %H:%M:%S'))]
                name = f'{t:02d} - {title}.flac'.replace('/', '-')
                silent_flac(os.path.join(folder, name), secs, tags)
                count += 1
    write_label_story(out, now)
    write_loved_labels(out, now)
    write_name_story(out, now)
    write_animated_covers(out)
    print(f'{count} synthetic tracks written to {out}, plus the Tenwatt label story and the loved-label releases')


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'synthetic-music')

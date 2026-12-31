# Master of Record installer
#
# Puts the skin and the components it needs into a foobar2000 (64-bit) profile.
# Run it with "Install Master of Record.cmd" next to the master-of-record folder.
#
#   -Target <folder>      the foobar2000 profile folder, or the folder of a portable foobar2000
#   -Yes                  no questions: install everything, including the optional components
#   -ComponentCache <dir> use component files from this folder when their fingerprints match
#                         (for testing; otherwise they are downloaded from their official pages)
#   -NoStart              do not start foobar2000 at the end
#
# It never deletes your data: play counts, playlists, the library and the skin's own data
# (database, covers, settings) are left as they are. Only the skin's code, fonts and pictures
# are replaced, and a component is added only when it is not installed already.

param(
	[string]$Target = '',
	[switch]$Yes,
	[string]$ComponentCache = '',
	[switch]$NoStart
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Here = Split-Path -Parent $MyInvocation.MyCommand.Path          # ...\master-of-record\setup
$Skin = Split-Path -Parent $Here                                   # ...\master-of-record

function Say([string]$text, [string]$colour = 'Gray') { Write-Host $text -ForegroundColor $colour }
function Ask([string]$question, [bool]$default = $true) {
	if ($Yes) { return $true }
	$hint = if ($default) { '[Y/n]' } else { '[y/N]' }
	$a = Read-Host "$question $hint"
	if ([string]::IsNullOrWhiteSpace($a)) { return $default }
	return $a.Trim().ToLower().StartsWith('y')
}

# The components. Bundled ones are in setup\components; the others come from their
# official pages and must match the fingerprint, or they are not installed.
$Components = @(
	@{ Name = 'foo_ui_columns'; Title = 'Columns UI 3.7.1'; Need = $true
	   File = 'foo_ui_columns-3.7.1.fb2k-component'; Bundled = $true
	   Sha = 'c02327c2f407a2fa0717e4c9d90eb1bfed849561f6103f6f58b618f61651e296'
	   Page = 'https://github.com/reupen/columns_ui/releases' },
	@{ Name = 'foo_uie_jsplitter'; Title = 'JSplitter 4.4.8'; Need = $true; MinVersion = '4.4.8'
	   File = 'foo_uie_jsplitter_4.4.8.fb2k-component'
	   Url = 'https://github.com/dima-lur/jsplitter/releases/download/v4.4.8/foo_uie_jsplitter_4.4.8.fb2k-component'
	   Sha = 'ab6d2eed089d2e57581010f2e69ade718cdcccac1eb849edf0d59c63258bb937'
	   Page = 'https://github.com/dima-lur/jsplitter/releases' },
	@{ Name = 'foo_playcount'; Title = 'Playback Statistics 3.1.11'; Need = $true
	   File = 'foo_playcount.fb2k-component'
	   Url = 'https://www.foobar2000.org/getcomponent/31048989d7d7873a52cb371510188ac4/foo_playcount.fb2k-component'
	   Sha = '4e47c44b8624544ef618fc02999c1fbbc212534507888a871625b83e949e4014'
	   Page = 'https://www.foobar2000.org/components/view/foo_playcount' },
	@{ Name = 'foo_enhanced_playcount'; Title = 'Enhanced Playback Statistics 5.0.3'; Need = $true
	   File = 'foo_enhanced_playcount-v5.0.3.fb2k-component'
	   Url = 'https://github.com/kbuffington/foo_enhanced_playcount/releases/download/5.0.3/foo_enhanced_playcount-v5.0.3.fb2k-component'
	   Sha = '0af1c51a5a3bfcab90db0368059031804c1e89bf868a33cfed0e8777985ad32b'
	   Page = 'https://www.foobar2000.org/components/view/foo_enhanced_playcount' },
	@{ Name = 'foo_discogger'; Title = 'foo_discogger 1.0.22.3.1 (tags your files from Discogs)'; Need = $false
	   File = 'foo_discogger-1.0.22.3.1-x64.fb2k-component'
	   Url = 'https://github.com/definiteform/foo_discogger/releases/download/v1.0.22.3.1/foo_discogger-1.0.22.3.1-x64.fb2k-component'
	   Sha = 'c70a58bd6647627996dfbcf04d3cf7c1615093b0919da334da10fd6bcf15dcb5'
	   Page = 'https://github.com/definiteform/foo_discogger/releases' },
	@{ Name = 'foo_scrobbler_win'; Title = 'Foo Scrobbler 2.5.0 (sends what you play to Last.fm and ListenBrainz)'; Need = $false
	   Replaces = 'foo_scrobble'   # earlier versions of the skin came with this one; with both, plays are sent twice
	   File = 'foo_scrobbler_win-2.5.0.fb2k-component'; Bundled = $true
	   Sha = 'c397a8d8650e7329cb5f75e98a2473a10934f76a6672142415a6048e1240e98e'
	   Page = 'https://github.com/zfoxer/foo_scrobbler_win/releases' },
	@{ Name = 'foo_webview2'; Title = 'WebView2 0.3.32 (plays music videos on the Video screen)'; Need = $false
	   File = 'foo_webview2-0.3.32.fb2k-component'
	   Url = 'https://www.foobar2000.org/getcomponent/1d9a2470e04523cc7f66a3f04896c22d/foo_webview2-0.3.32.fb2k-component'
	   Sha = '38d69919cd8813d779ba07cf26c7053495357c4ea68ef1d8d782b8631ad94bde'
	   Page = 'https://www.foobar2000.org/components/view/foo_webview2' }
)

Say ''
Say '  Master of Record installer' 'White'
Say '  -------------------------'
Say ''

# 1. Which foobar2000
function Resolve-Profile([string]$p) {
	if (-not $p) { return $null }
	$p = [Environment]::ExpandEnvironmentVariables($p.Trim().Trim('"'))
	if (-not (Test-Path -LiteralPath $p -PathType Container)) { return $null }
	if (Test-Path -LiteralPath (Join-Path $p 'portable_mode_enabled')) { return @{ Profile = (Join-Path $p 'profile'); Exe = (Join-Path $p 'foobar2000.exe'); Portable = $true } }
	if (Test-Path -LiteralPath (Join-Path $p 'foobar2000.exe')) { return $null }  # an installed foobar2000's program folder: its profile is in AppData
	return @{ Profile = $p; Exe = $null; Portable = $false }
}
function Find-InstalledExe {
	foreach ($k in 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\foobar2000', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\foobar2000', 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\foobar2000') {
		try { $loc = (Get-ItemProperty -LiteralPath $k -ErrorAction Stop).InstallLocation; if ($loc -and (Test-Path -LiteralPath (Join-Path $loc 'foobar2000.exe'))) { return (Join-Path $loc 'foobar2000.exe') } } catch { }
	}
	foreach ($d in "$env:ProgramFiles\foobar2000", "$env:ProgramFiles\foobar2000-x64") { if (Test-Path -LiteralPath "$d\foobar2000.exe") { return "$d\foobar2000.exe" } }
	return $null
}

$fbt = $null
if ($Target) {
	$fbt = Resolve-Profile $Target
	if (-not $fbt) { Say "  That folder is not a foobar2000 profile or portable foobar2000: $Target" 'Red'; exit 1 }
} else {
	$std = Join-Path $env:APPDATA 'foobar2000-v2'
	$installed = Find-InstalledExe
	if ((Test-Path -LiteralPath $std) -or $installed) {
		Say "  Found foobar2000's profile: $std"
		if (Ask '  Install the skin there?') { $fbt = @{ Profile = $std; Exe = $installed; Portable = $false } }
	}
	while (-not $fbt) {
		$p = Read-Host '  Folder of your portable foobar2000 (or its profile folder)'
		$fbt = Resolve-Profile $p
		if (-not $fbt) { Say '  That is not a portable foobar2000 or a profile folder. Try again.' 'Yellow' }
	}
}
$Prof = $fbt.Profile
New-Item -ItemType Directory -Force -Path $Prof | Out-Null
Say "  Profile: $Prof" 'White'

# 2. foobar2000 must be closed while files are copied
function Get-Running {
	@(Get-Process foobar2000 -ErrorAction SilentlyContinue | Where-Object {
		try { $exe = $_.Path } catch { return $false }
		if (-not $exe) { return $false }
		$dir = Split-Path -Parent $exe
		$portable = Test-Path -LiteralPath (Join-Path $dir 'portable_mode_enabled')
		if ($fbt.Portable) { return $exe -ieq $fbt.Exe }
		return -not $portable
	})
}
while ((Get-Running).Count) {
	if ($Yes) { Say '  foobar2000 is running. Close it and run the installer again.' 'Red'; exit 1 }
	Read-Host '  foobar2000 is running. Close it (File, Exit), then press Enter' | Out-Null
}

# 3. The skin itself
$dest = Join-Path $Prof 'master-of-record'
$same = (Resolve-Path -LiteralPath $Skin).Path.TrimEnd('\') -ieq ([IO.Path]::GetFullPath($dest)).TrimEnd('\')
if ($same) {
	Say '  The skin is already in the profile folder.'
} else {
	New-Item -ItemType Directory -Force -Path $dest | Out-Null
	foreach ($d in 'scripts', 'fonts', 'images', 'setup') {
		$to = Join-Path $dest $d
		if (Test-Path -LiteralPath $to) { Remove-Item -LiteralPath $to -Recurse -Force }   # code and pictures only; your data lives elsewhere
		Copy-Item -LiteralPath (Join-Path $Skin $d) -Destination $to -Recurse -Force
	}
	foreach ($f in 'README.md', 'LICENSE', 'CREDITS.md') { if (Test-Path -LiteralPath (Join-Path $Skin $f)) { Copy-Item -LiteralPath (Join-Path $Skin $f) -Destination $dest -Force } }
	Say "  Skin copied to $dest" 'Green'
}

# The page the Video screen plays in: the web panel looks for it in this folder
$web = Join-Path $Prof 'webview\master-of-record'
New-Item -ItemType Directory -Force -Path $web | Out-Null
Copy-Item -LiteralPath (Join-Path $dest 'scripts\web\video.html') -Destination (Join-Path $web 'index.html') -Force

# 4. Components
$compDir = Join-Path $Prof 'user-components-x64'
New-Item -ItemType Directory -Force -Path $compDir | Out-Null
$tmp = Join-Path ([IO.Path]::GetTempPath()) ('mor-install-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$problems = @()

function Install-Component($c) {
	$file = $null
	if ($c.Bundled) { $file = Join-Path $Here ('components\' + $c.File) }
	elseif ($ComponentCache -and (Test-Path -LiteralPath (Join-Path $ComponentCache $c.File))) { $file = Join-Path $ComponentCache $c.File }
	else {
		$file = Join-Path $tmp $c.File
		Say "    downloading from $($c.Url)"
		Invoke-WebRequest -Uri $c.Url -OutFile $file -UseBasicParsing -UserAgent 'MasterOfRecord-installer/1.0' -TimeoutSec 120
	}
	$sha = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLower()
	if ($sha -ne $c.Sha) { throw "the file does not match its known fingerprint (it may be a newer version). Install it yourself from $($c.Page)" }
	$unz = Join-Path $tmp ($c.Name + '-files')
	$zip = Join-Path $tmp ($c.Name + '.zip')
	Copy-Item -LiteralPath $file -Destination $zip -Force
	Expand-Archive -LiteralPath $zip -DestinationPath $unz -Force
	$to = Join-Path $compDir $c.Name
	New-Item -ItemType Directory -Force -Path $to | Out-Null
	$x64 = Join-Path $unz 'x64'
	Get-ChildItem -LiteralPath $unz | Where-Object { $_.Name -notin 'x64', 'arm64ec', 'arm64' -and -not ((Test-Path -LiteralPath $x64) -and $_.Extension -ieq '.dll') } |
		ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $to -Recurse -Force }
	if (Test-Path -LiteralPath $x64) { Get-ChildItem -LiteralPath $x64 | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $to -Recurse -Force } }
	if (-not (Test-Path -LiteralPath (Join-Path $to ($c.Name + '.dll')))) { throw 'the package has no 64-bit version' }
}

# Moves a component that another one replaces out of foobar2000, into component-backups.
function Move-Aside([string]$name) {
	$bak = Join-Path $Prof ('component-backups\' + $name)
	if (Test-Path -LiteralPath $bak) { $bak += '-' + (Get-Date -Format 'yyyyMMdd-HHmmss') }
	New-Item -ItemType Directory -Force -Path (Split-Path -Parent $bak) | Out-Null
	Move-Item -LiteralPath (Join-Path $compDir $name) -Destination $bak
	Say "    $($name): set aside in component-backups"
}

Say ''
Say '  Components' 'White'
$signIn = $false
foreach ($c in $Components) {
	$dll = Join-Path $compDir ($c.Name + '\' + $c.Name + '.dll')
	$have = Test-Path -LiteralPath $dll
	if ($have -and $c.MinVersion) {
		# An older copy is not enough (the skin needs newer features): keep it in component-backups, then upgrade.
		$v = $null; try { $v = [version](Get-Item -LiteralPath $dll).VersionInfo.FileVersion.Trim() } catch { }
		if ($v -and $v -lt [version]$c.MinVersion) {
			$bak = Join-Path $Prof ('component-backups\' + $c.Name + '-' + $v)
			if (-not (Test-Path -LiteralPath $bak)) { Copy-Item -LiteralPath (Split-Path $dll) -Destination $bak -Recurse -Force }
			Say "    $($c.Title): version $v is too old; the old one is kept in component-backups"
			$have = $false
		}
	}
	$old = $c.Replaces -and (Test-Path -LiteralPath (Join-Path $compDir ($c.Replaces + '\' + $c.Replaces + '.dll')))
	if ($have) {
		Say "    $($c.Title): already installed, kept as it is"
		if ($old -and (Ask "    $($c.Replaces) is installed too, so plays may be sent twice. Set $($c.Replaces) aside?")) {
			try { Move-Aside $c.Replaces } catch { $problems += "$($c.Replaces) could not be set aside: $($_.Exception.Message)" }
		}
		continue
	}
	if ($old) {
		if (-not (Ask "    Swap $($c.Replaces) for $($c.Title)? You sign in to Last.fm once more.")) { Say "    $($c.Replaces): kept"; continue }
	} elseif (-not $c.Need -and -not (Ask "    Install $($c.Title)?")) { Say "    $($c.Title): skipped"; continue }
	try {
		Install-Component $c; Say "    $($c.Title): installed" 'Green'
		if ($c.Replaces) { $signIn = $true }
		if ($old) { Move-Aside $c.Replaces }
	}
	catch { $problems += "$($c.Title): $($_.Exception.Message)"; Say "    $($c.Title): NOT installed: $($_.Exception.Message)" 'Yellow' }
}
Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue

# 5. The layout
$cfgDir = Join-Path $Prof 'configuration'
$cuiCfg = Join-Path $cfgDir 'foo_ui_columns.dll.cfg'
$fcl = Join-Path $dest 'setup\Master of Record.fcl'
$core = Join-Path $Prof 'config.sqlite'
$layoutDone = $false; $uiChosen = $false; $layoutOld = $false
Say ''
function Test-Bytes([string]$path, [byte[]]$needle) {
	if (-not (Test-Path -LiteralPath $path)) { return $false }
	$hay = [IO.File]::ReadAllBytes($path)
	$h = [BitConverter]::ToString($hay).Replace('-', ''); $n = [BitConverter]::ToString($needle).Replace('-', '')
	for ($i = $h.IndexOf($n); $i -ge 0; $i = $h.IndexOf($n, $i + 1)) { if ($i % 2 -eq 0) { return $true } }
	return $false
}
$cuiGuid = [byte[]](0x24,0x0a,0x2d,0xf1,0xa4,0xa8,0x18,0x46,0x96,0x59,0x6f,0x66,0xde,0x06,0x75,0x24)   # Columns UI
if (-not (Test-Path -LiteralPath $core)) {
	# a profile foobar2000 has never used: start it with Columns UI as the interface
	Copy-Item -LiteralPath (Join-Path $Here 'foobar2000-new-profile.sqlite') -Destination $core -Force
	$uiChosen = $true
} elseif (Test-Bytes $core $cuiGuid) { $uiChosen = $true }
if (-not (Test-Path -LiteralPath $cuiCfg)) {
	New-Item -ItemType Directory -Force -Path $cfgDir | Out-Null
	Copy-Item -LiteralPath (Join-Path $Here 'columns-ui-new-profile.cfg') -Destination $cuiCfg -Force
	$layoutDone = $true
	Say '  Layout: set up (Columns UI had no settings yet).' 'Green'
} elseif (Test-Bytes $cuiCfg ([Text.Encoding]::UTF8.GetBytes("master-of-record\\\\scripts\\\\main.js"))) {
	# one from before 1.3 has no place for the videos yet
	$videoPanel = [byte[]](0x49,0x57,0xdb,0xd4,0x88,0x03,0xdd,0x46,0xad,0xe0,0x4d,0x67,0x91,0x41,0xa6,0x0a)
	if (Test-Bytes $cuiCfg $videoPanel) { $layoutDone = $true; Say '  Layout: already set up for Master of Record.' 'Green' }
	else { $layoutOld = $true; Say '  Layout: set up by an earlier version. The Video screen needs the new one (see below).' 'White' }
} else {
	Say '  Layout: you already use Columns UI, so its settings were left alone.' 'White'
}

# 6. What is left
Say ''
Say '  Done.' 'Green'
if ($problems.Count) {
	Say ''
	Say '  These need your attention:' 'Yellow'
	foreach ($p in $problems) { Say "    - $p" 'Yellow' }
}
Say ''
Say '  Next steps in foobar2000:' 'White'
$n = 1
if (-not $uiChosen) { Say "    $n. If foobar2000 asks which user interface to use, choose Columns UI and click OK."; $n++ }
if (-not $layoutDone) {
	Say "    $n. Open File, Preferences, Display, Columns UI. Click Import configuration... and pick:"; $n++
	Say "         $fcl"
	if ($layoutOld) { Say '       (This adds the player for the Video screen. Everything else works without it.)' }
	Say '       It takes the place of your own Columns UI layouts: to keep those, click Export'
	Say '       configuration... on the same page first. Your other Columns UI settings stay.'
}
if ($signIn) {
	Say "    $n. To scrobble: open File, Preferences, Tools, Foo Scrobbler, Services, and sign in to"; $n++
	Say '       Last.fm, ListenBrainz or both.'
}
Say "    $n. Optional: in Settings, Discogs and scrobbling, put your Discogs username (and an access"; $n++
Say '       token if your collection is private), then Update now.'
Say ''

$exe = $fbt.Exe
if (-not $NoStart -and $exe -and (Test-Path -LiteralPath $exe)) {
	if (Ask '  Start foobar2000 now?') { Start-Process -FilePath $exe }
}
exit 0

# Master of Record: build, test and publish a release, the same way every time.
#
#   tools\release.ps1 -FoobarTemplate <folder> [-ComponentCache <folder>] [-Publish]
#
# 1. Builds dist\master-of-record-<version>.zip from this repository (the version is the one in
#    scripts\core\util.js).
# 2. Tests it: copies the portable foobar2000 in -FoobarTemplate (its program files only, never
#    its profile) to a temporary folder, unzips the release, runs the installer there exactly as a
#    user would (with -Yes), starts foobar2000, checks the skin starts, closes it, then runs the
#    installer a second time to check that an update keeps everything.
#    -ComponentCache: use component files from this folder instead of downloading them (the
#    installer still checks every fingerprint). Leave it out to test the real downloads.
# 3. With -Publish: checks the working tree is clean and pushed, then creates the GitHub release
#    v<version> with the zip and docs\releases\v<version>.md as its notes (needs gh, signed in).
#    Without -Publish nothing leaves this computer.

param(
	[Parameter(Mandatory = $true)][string]$FoobarTemplate,
	[string]$ComponentCache = '',
	[switch]$Publish,
	[switch]$KeepTest
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$Repo = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
function Step([string]$t) { Write-Host ''; Write-Host "== $t" -ForegroundColor Cyan }
function Fail([string]$t) { Write-Host "FAILED: $t" -ForegroundColor Red; exit 1 }
function Ok([string]$t) { Write-Host "  ok  $t" -ForegroundColor Green }

$util = Get-Content -LiteralPath (Join-Path $Repo 'scripts\core\util.js') -Raw
if ($util -notmatch "version:\s*'(\d+\.\d+\.\d+)'") { Fail 'no version in scripts\core\util.js' }
$Version = $Matches[1]
$main = Get-Content -LiteralPath (Join-Path $Repo 'scripts\main.js') -Raw
if ($main -notmatch "version:\s*'$([regex]::Escape($Version))'") { Fail "scripts\main.js DefineScript version is not $Version" }
if ($main -match 'TEMP-TEST') { Fail 'scripts\main.js still has a TEMP-TEST line' }
Write-Host "Master of Record $Version" -ForegroundColor White

# 1. Build
Step 'Build'
$stage = Join-Path ([IO.Path]::GetTempPath()) "mor-release-$Version"
if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
$skin = Join-Path $stage 'master-of-record'
New-Item -ItemType Directory -Force -Path $skin | Out-Null
foreach ($d in 'scripts', 'fonts', 'images', 'setup') { Copy-Item -LiteralPath (Join-Path $Repo $d) -Destination (Join-Path $skin $d) -Recurse }
foreach ($f in 'README.md', 'LICENSE', 'CREDITS.md') { Copy-Item -LiteralPath (Join-Path $Repo $f) -Destination $skin }
Get-ChildItem -LiteralPath $skin -Recurse -Force | Where-Object { $_.Name -in '__pycache__', '.DS_Store', 'Thumbs.db' } | Remove-Item -Recurse -Force
Move-Item -LiteralPath (Join-Path $skin 'setup\Install Master of Record.cmd') -Destination $stage
$dist = Join-Path $Repo 'dist'
New-Item -ItemType Directory -Force -Path $dist | Out-Null
$zip = Join-Path $dist "master-of-record-$Version.zip"
if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip
$sha = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLower()
Ok ("{0} ({1:N0} KB, SHA-256 {2})" -f $zip, ((Get-Item -LiteralPath $zip).Length / 1KB), $sha)

# 2. Test
Step 'Test: a fresh install'
$test = Join-Path ([IO.Path]::GetTempPath()) "mor-release-test-$Version"
if (Test-Path -LiteralPath $test) { Remove-Item -LiteralPath $test -Recurse -Force }
$fb = Join-Path $test 'foobar2000'
New-Item -ItemType Directory -Force -Path $fb | Out-Null
if (-not (Test-Path -LiteralPath (Join-Path $FoobarTemplate 'foobar2000.exe'))) { Fail "no foobar2000.exe in $FoobarTemplate" }
Get-ChildItem -LiteralPath $FoobarTemplate -Force | Where-Object { $_.Name -ne 'profile' } | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $fb -Recurse -Force }
New-Item -ItemType File -Force -Path (Join-Path $fb 'portable_mode_enabled') | Out-Null
$unz = Join-Path $test 'unzipped'
Expand-Archive -LiteralPath $zip -DestinationPath $unz
if (-not (Test-Path -LiteralPath (Join-Path $unz 'Install Master of Record.cmd'))) { Fail 'the zip has no Install Master of Record.cmd' }

$installer = Join-Path $unz 'master-of-record\setup\install.ps1'
$instArgs = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $installer, '-Target', $fb, '-Yes', '-NoStart')
if ($ComponentCache) { $instArgs += @('-ComponentCache', $ComponentCache) }
& powershell.exe @instArgs
if ($LASTEXITCODE -ne 0) { Fail "the installer stopped with code $LASTEXITCODE" }

$prof = Join-Path $fb 'profile'
foreach ($p in 'master-of-record\scripts\main.js', 'master-of-record\fonts', 'configuration\foo_ui_columns.dll.cfg', 'config.sqlite', 'webview\master-of-record\index.html') {
	if (-not (Test-Path -LiteralPath (Join-Path $prof $p))) { Fail "missing after install: $p" }
}
foreach ($c in 'foo_ui_columns', 'foo_uie_jsplitter', 'foo_playcount', 'foo_enhanced_playcount', 'foo_discogger', 'foo_scrobbler_win', 'foo_webview2') {
	if (-not (Test-Path -LiteralPath (Join-Path $prof "user-components-x64\$c\$c.dll"))) { Fail "component not installed: $c" }
}
Ok 'skin, layout and all seven components are in place'

function Test-Start([string]$what) {
	$log = Join-Path $prof 'master-of-record\log.txt'
	if (Test-Path -LiteralPath $log) { Remove-Item -LiteralPath $log -Force }
	$exe = Join-Path $fb 'foobar2000.exe'
	Start-Process -FilePath $exe
	$ready = $false
	for ($i = 0; $i -lt 60 -and -not $ready; $i++) {
		Start-Sleep -Milliseconds 500
		if ((Test-Path -LiteralPath $log) -and (Select-String -LiteralPath $log -Pattern 'ready in \d+ ms' -Quiet)) { $ready = $true }
	}
	Start-Process -FilePath $exe -ArgumentList '/exit'
	$closed = $false
	for ($i = 0; $i -lt 30 -and -not $closed; $i++) {
		Start-Sleep -Milliseconds 500
		$closed = -not @(Get-Process foobar2000 -ErrorAction SilentlyContinue | Where-Object { try { $_.Path -ieq $exe } catch { $false } }).Count
	}
	if (-not $closed) { Fail "$what`: foobar2000 did not close (a message may be open in it); close it and look" }
	if (-not $ready) { Fail "$what`: the skin did not start (no 'ready' line in its log)" }
	$errs = @(Select-String -LiteralPath $log -Pattern 'error|failed|exception' | Where-Object { $_.Line -notmatch 'Discogs collection update failed' })
	if ($errs.Count) { $errs | ForEach-Object { Write-Host "  $($_.Line)" -ForegroundColor Yellow }; Fail "$what`: errors in the skin's log" }
	Ok "$what`: foobar2000 started with the skin and closed cleanly"
}
Test-Start 'fresh install'

Step 'Test: installing again over it (an update)'
# as if it came from a version with foo_scrobble: the installer must swap it, never leave both
$comps = Join-Path $prof 'user-components-x64'
Remove-Item -LiteralPath (Join-Path $comps 'foo_scrobbler_win') -Recurse -Force
New-Item -ItemType Directory -Force -Path (Join-Path $comps 'foo_scrobble') | Out-Null
Set-Content -LiteralPath (Join-Path $comps 'foo_scrobble\foo_scrobble.dll') -Value 'stand-in'
$before = (Get-FileHash -LiteralPath (Join-Path $prof 'configuration\foo_ui_columns.dll.cfg')).Hash
& powershell.exe @instArgs
if ($LASTEXITCODE -ne 0) { Fail "the second install stopped with code $LASTEXITCODE" }
if ((Get-FileHash -LiteralPath (Join-Path $prof 'configuration\foo_ui_columns.dll.cfg')).Hash -ne $before) { Fail 'the second install changed the Columns UI settings' }
if (-not (Test-Path -LiteralPath (Join-Path $comps 'foo_scrobbler_win\foo_scrobbler_win.dll'))) { Fail 'the update did not install Foo Scrobbler' }
if (Test-Path -LiteralPath (Join-Path $comps 'foo_scrobble')) { Fail 'the update left foo_scrobble beside Foo Scrobbler' }
if (-not (Test-Path -LiteralPath (Join-Path $prof 'component-backups\foo_scrobble\foo_scrobble.dll'))) { Fail 'the update did not keep a copy of foo_scrobble' }
Ok 'foo_scrobble was swapped for Foo Scrobbler and kept in component-backups'
Test-Start 'update'

if (-not $KeepTest) { Remove-Item -LiteralPath $test -Recurse -Force -ErrorAction SilentlyContinue }
Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
Ok 'all tests passed'

# 3. Publish
if (-not $Publish) { Write-Host ''; Write-Host "Built and tested. Nothing was published. Run again with -Publish to release v$Version." -ForegroundColor White; exit 0 }
Step "Publish v$Version"
$gh = (Get-Command gh -ErrorAction SilentlyContinue).Source
if (-not $gh) { $gh = "$env:ProgramFiles\GitHub CLI\gh.exe" }
if (-not (Test-Path -LiteralPath $gh)) { Fail 'GitHub CLI (gh) is not installed' }
$notes = Join-Path $Repo "docs\releases\v$Version.md"
if (-not (Test-Path -LiteralPath $notes)) { Fail "write the release notes first: docs\releases\v$Version.md" }
Push-Location $Repo
$ErrorActionPreference = 'Continue'   # gh and git write notes to stderr; their exit codes are checked instead
try {
	if (git status --porcelain) { Fail 'the working tree has uncommitted changes: commit them first' }
	git fetch --quiet origin
	$branch = (git rev-parse --abbrev-ref HEAD).Trim()
	if ((git rev-parse HEAD).Trim() -ne (git rev-parse "origin/$branch").Trim()) { Fail "push $branch first (local and GitHub differ)" }
	& $gh release view "v$Version" *> $null
	if ($LASTEXITCODE -eq 0) {
		& $gh release upload "v$Version" $zip --clobber
		if ($LASTEXITCODE -ne 0) { Fail 'gh could not upload the zip' }
		& $gh release edit "v$Version" --notes-file $notes
		if ($LASTEXITCODE -ne 0) { Fail 'gh could not update the notes' }
		Ok "release v$Version updated with the new zip"
	} else {
		& $gh release create "v$Version" $zip --target $branch --title "Master of Record $Version" --notes-file $notes
		if ($LASTEXITCODE -ne 0) { Fail 'gh could not create the release' }
		Ok "release v$Version created"
	}
} finally { Pop-Location }

# Master of Record: Move library, the part that runs while foobar2000 is closed.
# The skin prepares a corrected copy of the library database in a job folder, starts this
# script and closes foobar2000. This script waits for that foobar2000 to close, backs up
# what it changes into <job>\backup, puts the corrected files in place, writes
# <job>\result.json and starts foobar2000 again. On any error it puts the backup back.
# kind "move": the staged metadb.sqlite and folders file go in, playlist lines are rewritten.
# kind "undo": the files in job.restoreFrom (an earlier move's backup) go back.
param([Parameter(Mandatory = $true)][string]$Job)
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)
$j = [IO.File]::ReadAllText((Join-Path $Job 'job.json'), $utf8) | ConvertFrom-Json
$prof = $j.profile.TrimEnd('\')
$exe = $j.exe
$res = [ordered]@{ kind = $j.kind; ok = $false; started = (Get-Date).ToString('s'); playlists = 0; error = '' }
function Save-Result { [IO.File]::WriteAllText((Join-Path $Job 'result.json'), ($res | ConvertTo-Json), $utf8) }
function Start-Player { try { Start-Process -FilePath $exe } catch { } }
# only ever foobar2000 itself, and only an Undo of a backup inside this skin's move folder
if ((Split-Path -Leaf $exe) -ne 'foobar2000.exe' -or -not (Test-Path -LiteralPath $exe -PathType Leaf)) { $res.error = 'The job names a program that is not foobar2000. Nothing was changed.'; Save-Result; exit 1 }
$moveRoot = (Split-Path -Parent ([IO.Path]::GetFullPath($Job.TrimEnd('\')))) + '\'
if ($j.kind -eq 'undo' -and -not ([IO.Path]::GetFullPath([string]$j.restoreFrom) + '\').StartsWith($moveRoot, [StringComparison]::OrdinalIgnoreCase)) { $res.error = 'The backup to go back to is not one of Move library''s. Nothing was changed.'; Save-Result; Start-Player; exit 1 }

# 1. wait for this copy of foobar2000 (and only this one) to close
$deadline = (Get-Date).AddMinutes(3)
while ((Get-Date) -lt $deadline) {
	$running = @(Get-Process -Name foobar2000 -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe })
	if ($running.Count -eq 0) { break }
	Start-Sleep -Milliseconds 500
}
if ($running.Count -gt 0) { $res.error = 'foobar2000 did not close within 3 minutes. Nothing was changed.'; Save-Result; exit 1 }
# ...and for its library database to be free
$db = Join-Path $prof 'metadb.sqlite'
$free = $false
for ($i = 0; $i -lt 60 -and -not $free; $i++) {
	try { $f = [IO.File]::Open($db, 'Open', 'ReadWrite', 'None'); $f.Close(); $free = $true } catch { Start-Sleep -Milliseconds 500 }
}
if (-not $free) { $res.error = 'The library database stayed in use. Nothing was changed.'; Save-Result; Start-Player; exit 1 }

# 2. back up everything this changes (copies; nothing is touched until the backup is complete)
$bak = Join-Path $Job 'backup'
$plDir = Join-Path $prof 'playlists-v2.0'
$names = @('metadb.sqlite', 'metadb.sqlite-wal', 'metadb.sqlite-shm', 'metadb.sqlite-journal')
try {
	New-Item -ItemType Directory -Force -Path (Join-Path $bak 'playlists-v2.0') | Out-Null
	foreach ($n in $names) { $p = Join-Path $prof $n; if (Test-Path -LiteralPath $p) { Copy-Item -LiteralPath $p -Destination (Join-Path $bak $n) } }
	Copy-Item -LiteralPath (Join-Path $prof 'library-v2.0\folders') -Destination (Join-Path $bak 'folders')
	Get-ChildItem -LiteralPath $plDir -Filter '*.fplite' | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $bak 'playlists-v2.0') }
	if ((Get-Item -LiteralPath (Join-Path $bak 'metadb.sqlite')).Length -ne (Get-Item -LiteralPath $db).Length) { throw 'the backup copy of the library database is incomplete' }
} catch { $res.error = 'The backup could not be made, so nothing was changed: ' + $_.Exception.Message; Save-Result; Start-Player; exit 1 }

# 3. put the new files in place
function Restore-Backup {
	foreach ($n in $names) {
		$b = Join-Path $bak $n; $p = Join-Path $prof $n
		if (Test-Path -LiteralPath $b) { Copy-Item -LiteralPath $b -Destination $p -Force } elseif (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Force }
	}
	Copy-Item -LiteralPath (Join-Path $bak 'folders') -Destination (Join-Path $prof 'library-v2.0\folders') -Force
	Get-ChildItem -LiteralPath (Join-Path $bak 'playlists-v2.0') -Filter '*.fplite' | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $plDir -Force }
}
try {
	if ($j.kind -eq 'move') {
		foreach ($n in $names) { $p = Join-Path $prof $n; if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Force } }
		Copy-Item -LiteralPath (Join-Path $Job 'metadb.sqlite') -Destination $db
		Copy-Item -LiteralPath (Join-Path $Job 'folders') -Destination (Join-Path $prof 'library-v2.0\folders') -Force
		# playlists: each line is one path; only lines that start with the old folder change
		$old = [string]$j.oldPrefix; $new = [string]$j.newPrefix
		Get-ChildItem -LiteralPath $plDir -Filter '*.fplite' | ForEach-Object {
			$bytes = [IO.File]::ReadAllBytes($_.FullName)
			$bom = $bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF
			$text = $utf8.GetString($bytes, $(if ($bom) { 3 } else { 0 }), $bytes.Length - $(if ($bom) { 3 } else { 0 }))
			$lines = $text -split "`n"
			$changed = $false
			for ($k = 0; $k -lt $lines.Length; $k++) {
				if ($lines[$k].StartsWith($old, [StringComparison]::OrdinalIgnoreCase)) { $lines[$k] = $new + $lines[$k].Substring($old.Length); $changed = $true }
			}
			if ($changed) {
				$out = $utf8.GetBytes(($lines -join "`n"))
				if ($bom) { $out = [byte[]](0xEF, 0xBB, 0xBF) + $out }
				[IO.File]::WriteAllBytes($_.FullName, $out)
				$res.playlists++
			}
		}
	} elseif ($j.kind -eq 'undo') {
		$from = [string]$j.restoreFrom
		if (-not (Test-Path -LiteralPath (Join-Path $from 'metadb.sqlite'))) { throw 'the backup to go back to is missing' }
		foreach ($n in $names) {
			$b = Join-Path $from $n; $p = Join-Path $prof $n
			if (Test-Path -LiteralPath $b) { Copy-Item -LiteralPath $b -Destination $p -Force } elseif (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Force }
		}
		Copy-Item -LiteralPath (Join-Path $from 'folders') -Destination (Join-Path $prof 'library-v2.0\folders') -Force
		Get-ChildItem -LiteralPath (Join-Path $from 'playlists-v2.0') -Filter '*.fplite' | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $plDir -Force; $res.playlists++ }
	} else { throw 'unknown job' }
	$res.ok = $true
} catch {
	$res.error = $_.Exception.Message
	try { Restore-Backup; $res.error += ' Everything was put back as it was.' } catch { $res.error += ' Putting things back also failed: the backup is in ' + $bak }
}
$res.finished = (Get-Date).ToString('s')
# the corrected copy is in place (or not needed): do not keep a second copy of the library database
try { $staged = Join-Path $Job 'metadb.sqlite'; if (Test-Path -LiteralPath $staged) { Remove-Item -LiteralPath $staged -Force } } catch { }
Save-Result
Start-Player

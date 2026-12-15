# Sonjog Call TEST: a second Metro on port 8082 for a second phone, using the SIP account in
# .env.phone2.local (gitignored) instead of .env.local. Use it to point the second phone at any PBX,
# for example Sonjog's CloudPBX, while the first phone keeps using .env.local on port 8081.
#
# .env.phone2.local holds three lines (no quotes, no < >):
#   EXPO_PUBLIC_SIP_SERVER=wss://cloudpbx.sonjog.net/ws
#   EXPO_PUBLIC_SIP_EXTENSION=<the second account's SIP username>
#   EXPO_PUBLIC_SIP_PASSWORD=<the second account's SIP password>
#
# Run from any normal (non-admin) PowerShell. Stop with Ctrl+C.
# On the second phone's dev launcher, enter http://<PC IP>:8082.

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path "$PSScriptRoot\..\..").Path
$file = Join-Path $repo '.env.phone2.local'
if (-not (Test-Path $file)) { throw ".env.phone2.local not found in $repo. Create it first (see the top of this script)." }

# Variables already set in the process win over .env.local, so these replace only what they name.
$env:EXPO_PUBLIC_CALL_SERVICE = 'sip'
foreach ($line in Get-Content $file) {
    $line = $line.Trim()
    if ($line -eq '' -or $line.StartsWith('#')) { continue }
    $eq = $line.IndexOf('=')
    if ($eq -lt 1) { continue }
    $key = $line.Substring(0, $eq).Trim()
    $value = $line.Substring($eq + 1).Trim()
    if ($key -notlike 'EXPO_PUBLIC_SIP_*') { continue }
    if ($value -match '[<>]') { throw "$key still contains < or >. Remove them: they are not part of the value." }
    Set-Item -Path "env:$key" -Value $value
}
foreach ($required in 'EXPO_PUBLIC_SIP_SERVER', 'EXPO_PUBLIC_SIP_EXTENSION', 'EXPO_PUBLIC_SIP_PASSWORD') {
    if (-not (Get-Item "env:$required" -ErrorAction SilentlyContinue).Value) { throw "$required is missing from .env.phone2.local." }
}

# A separate temp folder gives this Metro its own cache, so the two bundles never share
# cached code with the other phone's account in it.
$cache = Join-Path $env:LOCALAPPDATA 'sonjog-metro-8082'
New-Item -ItemType Directory -Force $cache | Out-Null
$env:TEMP = $cache
$env:TMP = $cache

Set-Location $repo
Write-Host "Metro for $env:EXPO_PUBLIC_SIP_EXTENSION on port 8082. Keep this window open." -ForegroundColor Green
npx expo start --port 8082 --clear

# Sonjog Call LOCAL TEST: a second Metro on port 8082 whose bundle registers as extension 1001,
# so a second phone can call the first (which uses .env.local, normally 1002, on port 8081).
# Run from any normal (non-admin) PowerShell while start.cmd is running. Stop with Ctrl+C.
# On the second phone's dev launcher, enter http://<PC IP>:8082.

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path "$PSScriptRoot\..\..").Path

# The 1001 test password comes from the local test PBX, never from a file in git.
# The line reads "1001 password: <secret>". It is split here, in PowerShell, because wsl.exe
# hands its arguments to a Linux shell, which would expand an awk "$3" to nothing.
$line = wsl.exe -d Ubuntu-24.04 -u root -- cat /root/sonjog-test-credentials.txt |
    Where-Object { $_ -match '^1001\s' } | Select-Object -First 1
$password = if ($line) { ($line.Trim() -split '\s+')[-1] } else { '' }
if (-not $password) { throw 'Could not read the 1001 password. Is start.cmd running?' }

# Variables already set in the process win over .env.local, so only the extension changes.
$env:EXPO_PUBLIC_SIP_EXTENSION = '1001'
$env:EXPO_PUBLIC_SIP_PASSWORD = $password

# A separate temp folder gives this Metro its own cache, so the two bundles
# (1001 here, 1002 on 8081) never share cached code with the wrong extension in it.
$cache = Join-Path $env:LOCALAPPDATA 'sonjog-metro-8082'
New-Item -ItemType Directory -Force $cache | Out-Null
$env:TEMP = $cache
$env:TMP = $cache

Set-Location $repo
Write-Host 'Metro for extension 1001 on port 8082. Keep this window open.' -ForegroundColor Green
npx expo start --port 8082 --clear

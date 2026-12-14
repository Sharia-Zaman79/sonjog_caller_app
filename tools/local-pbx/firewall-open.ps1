# Sonjog Call LOCAL TEST: allow phones on the same network to reach Asterisk in WSL.
# Only the local subnet, only these ports (8088 SIP, 10000-10100 audio, 8090 test page, 8081-8082 Metro). Remove with firewall-close.ps1.
$wsl = '{40E0AC32-46A5-438A-A0B2-2B479E8F2E90}'   # WSL's Hyper-V VM creator id
Get-NetFirewallRule -DisplayName 'Sonjog Local Test*' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
Get-NetFirewallHyperVRule -Name 'SonjogLocalTest*' -ErrorAction SilentlyContinue | Remove-NetFirewallHyperVRule
New-NetFirewallRule -DisplayName 'Sonjog Local Test - SIP WebSocket (TCP 8088)' -Direction Inbound -Protocol TCP -LocalPort 8088 -RemoteAddress LocalSubnet -Action Allow -Profile Any | Out-Null
New-NetFirewallRule -DisplayName 'Sonjog Local Test - RTP audio (UDP 10000-10100)' -Direction Inbound -Protocol UDP -LocalPort 10000-10100 -RemoteAddress LocalSubnet -Action Allow -Profile Any | Out-Null
# The browser test page (Python) and Metro (Node) run on Windows itself, not in WSL, so they need no Hyper-V rule.
New-NetFirewallRule -DisplayName 'Sonjog Local Test - Metro for phones on Wi-Fi (TCP 8081-8082)' -Direction Inbound -Protocol TCP -LocalPort 8081-8082 -RemoteAddress LocalSubnet -Action Allow -Profile Any | Out-Null
New-NetFirewallRule -DisplayName 'Sonjog Local Test - browser test page (TCP 8090)' -Direction Inbound -Protocol TCP -LocalPort 8090 -RemoteAddress LocalSubnet -Action Allow -Profile Any | Out-Null
New-NetFirewallHyperVRule -Name 'SonjogLocalTest-WS' -DisplayName 'Sonjog Local Test - SIP WebSocket' -Direction Inbound -VMCreatorId $wsl -Protocol TCP -LocalPorts 8088 -Action Allow | Out-Null
New-NetFirewallHyperVRule -Name 'SonjogLocalTest-RTP' -DisplayName 'Sonjog Local Test - RTP audio' -Direction Inbound -VMCreatorId $wsl -Protocol UDP -LocalPorts 10000-10100 -Action Allow | Out-Null
Write-Host 'Rules created:' -ForegroundColor Green
Get-NetFirewallRule -DisplayName 'Sonjog Local Test*' | Select DisplayName, Enabled | ft -AutoSize
Get-NetFirewallHyperVRule -Name 'SonjogLocalTest*' | Select Name, Enabled | ft -AutoSize

# Removes the Sonjog local test firewall rules.
Get-NetFirewallRule -DisplayName 'Sonjog Local Test*' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
Get-NetFirewallHyperVRule -Name 'SonjogLocalTest*' -ErrorAction SilentlyContinue | Remove-NetFirewallHyperVRule
Write-Host 'Sonjog local test firewall rules removed.' -ForegroundColor Green

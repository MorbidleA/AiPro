param([string]$Name = "AiProScada")
Stop-Service $Name -ErrorAction SilentlyContinue
sc.exe delete $Name
Get-NetFirewallRule -DisplayName "AiPro Web SCADA*" -ErrorAction SilentlyContinue | Remove-NetFirewallRule
Write-Host "Kaldırıldı."

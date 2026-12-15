# AiPro Web SCADA hizmetini kurar. Yönetici olarak çalıştırın:
#   powershell -ExecutionPolicy Bypass -File .\install-service.ps1
param(
  [string]$Name = "AiProScada",
  [string]$Display = "AiPro Web SCADA"
)
$ErrorActionPreference = "Stop"
$exe = Join-Path $PSScriptRoot "AiPro.Scada.exe"
if (-not (Test-Path $exe)) { throw "AiPro.Scada.exe bulunamadı: $exe" }
$cfg = Get-Content (Join-Path $PSScriptRoot "scada-config.json") -Raw | ConvertFrom-Json
$port = if ($cfg.httpPort) { $cfg.httpPort } else { 8080 }

if (Get-Service $Name -ErrorAction SilentlyContinue) {
  Stop-Service $Name -ErrorAction SilentlyContinue
  sc.exe delete $Name | Out-Null
  Start-Sleep 2
}
New-Service -Name $Name -BinaryPathName "`"$exe`"" -DisplayName $Display -StartupType Automatic -Description "PLC Modbus TCP verilerini web sayfası olarak yayınlar" | Out-Null
sc.exe failure $Name reset= 86400 actions= restart/5000/restart/5000/restart/30000 | Out-Null
New-NetFirewallRule -DisplayName "$Display (TCP $port)" -Direction Inbound -Protocol TCP -LocalPort $port -Action Allow -ErrorAction SilentlyContinue | Out-Null
Start-Service $Name
Write-Host "Kuruldu ve başlatıldı: http://localhost:$port" -ForegroundColor Green

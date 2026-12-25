param(
  [string]$InterfaceAlias = 'Wi-Fi',
  [switch]$ChangeNetwork,
  [switch]$OpenFirewall,
  [switch]$TrustCertificate,
  [switch]$ApplySessionPolicy,
  [switch]$SkipBuild
)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $projectRoot
$lanRoot = Join-Path $projectRoot '.local\copy-dev\lan'
function Run-Checked([scriptblock]$Operation) { & $Operation; if ($LASTEXITCODE -ne 0) { throw 'Command failed; private logs may contain details. Do not publish raw logs.' } }
function Wait-Iam {
  for ($attempt=0; $attempt -lt 60; $attempt++) {
    try { $null=Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:18080/realms/master/.well-known/openid-configuration' -TimeoutSec 3; return } catch { Start-Sleep -Seconds 2 }
  }
  throw 'Keycloak did not become ready. Backend has not been started.'
}
if ($OpenFirewall) {
  $principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
  if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'OpenFirewall requires PowerShell Run as administrator.' }
}
$addresses=@(Get-NetIPAddress -InterfaceAlias $InterfaceAlias -AddressFamily IPv4 | Where-Object { $_.AddressState -eq 'Preferred' -and $_.IPAddress -notlike '169.254.*' -and $_.IPAddress -ne '127.0.0.1' })
if ($addresses.Count -ne 1) { throw 'Choose an interface with one private IPv4 using -InterfaceAlias.' }
$lanAddress=$addresses[0].IPAddress
$prefix=$addresses[0].PrefixLength
$lanCidr=(& python -c 'import ipaddress,sys; n=ipaddress.IPv4Network(sys.argv[1],strict=False); print(n)' "$lanAddress/$prefix").Trim()
if ($LASTEXITCODE -ne 0) { throw 'Invalid network.' }
$publicOrigin="https://${lanAddress}:15443"
$configPath=Join-Path $lanRoot 'gateway.json'
$existing=if(Test-Path -LiteralPath $configPath){Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json}else{$null}
$moving=$existing -and ($existing.origin -ne $publicOrigin -or $existing.clientCidr -ne $lanCidr)
if ($moving -and -not $ChangeNetwork) { throw 'Network changed. Run again with -ChangeNetwork to update certificate, issuer and callback. Users will need to sign in again.' }
$names=@('zt-copy-dev-postgres-1','zt-copy-dev-audit-db-1','zt-copy-dev-ldap-1','zt-copy-dev-keycloak-1','zt-copy-dev-audit-service-1')
Run-Checked { docker --context desktop-linux start @names }
Wait-Iam
if(Test-Path -LiteralPath (Join-Path $lanRoot 'processes.json')) { & (Join-Path $PSScriptRoot 'stop_shared.ps1') }
if(-not (Test-Path '.runtime/remembered-browser/provider/nhip-browser.jar')) {
  & (Join-Path $PSScriptRoot 'build_remembered_browser.ps1')
}
if(-not (Test-Path -LiteralPath (Join-Path $lanRoot 'applied.json'))) {
  Run-Checked { python scripts/copy_dev_lan.py --ip $lanAddress --cidr $lanCidr --apply }
} elseif ($moving) {
  Run-Checked { python scripts/copy_dev_lan_move.py --ip $lanAddress --cidr $lanCidr --apply }
} else {
  Run-Checked { python scripts/copy_dev_lan.py --ip $lanAddress --cidr $lanCidr }
}
# The database and Docker volumes are reused. No down/reset/setup command.
Run-Checked { docker --context desktop-linux compose --project-name zt-copy-dev --env-file .local/copy-dev/compose.env -f .local/copy-dev/compose.json -f .local/copy-dev/lan/compose.override.json up -d --no-deps keycloak }
Wait-Iam
$previousOrigin=$env:COPY_DEV_LAN_ORIGIN
if($ApplySessionPolicy) { Run-Checked { python scripts/copy_dev_session_policy.py --apply } }
try {
  $env:COPY_DEV_LAN_ORIGIN=$publicOrigin
  if(-not $SkipBuild) { Run-Checked { npm --prefix web-unified run build -- --outDir ../.runtime/copy-dev-lan-build } }
  elseif ($moving) { throw 'Changing networks requires a new build; omit SkipBuild.' }
} finally { $env:COPY_DEV_LAN_ORIGIN=$previousOrigin }
if($TrustCertificate) { Run-Checked { certutil -user -addstore Root deploy/copy-dev-lan/ca.crt } }
$nodePath=(Get-Command node).Source
$oldCidr=$env:NHIP_QR_LAN_CIDR
$oldEnv=$env:IAM_BACKEND_ENV
try {
  $env:NHIP_QR_LAN_CIDR=$lanCidr
  $env:IAM_BACKEND_ENV=Join-Path $lanRoot 'backend.env'
  $backend=Start-Process -FilePath $nodePath -ArgumentList ('"'+(Join-Path $projectRoot 'backend\server.js')+'"') -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $lanRoot 'backend.stdout.log') -RedirectStandardError (Join-Path $lanRoot 'backend.stderr.log')
  $gateway=Start-Process -FilePath $nodePath -ArgumentList ('"'+(Join-Path $projectRoot 'scripts\copy_dev_gateway.mjs')+'" --lan') -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $lanRoot 'gateway.stdout.log') -RedirectStandardError (Join-Path $lanRoot 'gateway.stderr.log')
  @{backend=@{id=$backend.Id;start=$backend.StartTime.ToUniversalTime().Ticks};gateway=@{id=$gateway.Id;start=$gateway.StartTime.ToUniversalTime().Ticks}} | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $lanRoot 'processes.json')
} finally { $env:IAM_BACKEND_ENV=$oldEnv; $env:NHIP_QR_LAN_CIDR=$oldCidr }
if($OpenFirewall) {
  Get-NetFirewallRule -Name 'Nhip-CopyDev-HTTPS-LAN' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  New-NetFirewallRule -Name 'Nhip-CopyDev-HTTPS-LAN' -DisplayName 'Nhip HTTPS LAN - selected interface only' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 15443 -LocalAddress $lanAddress -RemoteAddress $lanCidr -InterfaceAlias $InterfaceAlias -Profile Any -Program $nodePath | Out-Null
}
Write-Host "Started: $publicOrigin"
Write-Host 'Other devices: same local network, trust deploy/copy-dev-lan/ca.crt, then open the address above.'
Write-Host 'Startup is not an end-to-end attendance test. If the page shows 502, inspect sanitized startup error codes.'

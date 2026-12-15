param([string]$InterfaceAlias='Wi-Fi',[switch]$Close)
$ErrorActionPreference='Stop'
$principal=New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if(-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Run this script in PowerShell as Administrator.'}
if($Close){Get-NetFirewallRule -Name 'Nhip-CopyDev-HTTPS-LAN' -ErrorAction SilentlyContinue | Disable-NetFirewallRule;return}
$projectRoot=Split-Path $PSScriptRoot -Parent
$config=Get-Content -LiteralPath (Join-Path $projectRoot '.local\copy-dev\lan\gateway.json') -Raw | ConvertFrom-Json
$origin=[uri]$config.origin
if($origin.Scheme -ne 'https' -or $origin.Port -ne 15443){throw 'Invalid deployment origin.'}
$addresses=@(Get-NetIPAddress -InterfaceAlias $InterfaceAlias -AddressFamily IPv4 | Where-Object {$_.IPAddress -eq $origin.Host})
if($addresses.Count -ne 1){throw 'Deployment IP does not match selected interface. Run start_shared.ps1 -ChangeNetwork first.'}
$actualCidr=(& python -c 'import ipaddress,sys; print(ipaddress.IPv4Network(sys.argv[1],strict=False))' ($addresses[0].IPAddress+'/'+$addresses[0].PrefixLength)).Trim()
if($LASTEXITCODE -ne 0 -or $actualCidr -ne $config.clientCidr){throw 'Subnet changed. Update the deployment first.'}
Get-NetFirewallRule -Name 'Nhip-CopyDev-HTTPS-LAN' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -Name 'Nhip-CopyDev-HTTPS-LAN' -DisplayName 'Nhip HTTPS LAN - selected interface only' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 15443 -LocalAddress $origin.Host -RemoteAddress $actualCidr -InterfaceAlias $InterfaceAlias -Profile Any -Program (Get-Command node).Source | Out-Null
Write-Host "LAN ingress enabled: $($config.origin), interface $InterfaceAlias, clients $actualCidr"

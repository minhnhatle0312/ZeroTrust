$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Split-Path $PSScriptRoot -Parent)
New-Item -ItemType Directory -Path .runtime/keycloak-sdk,.runtime/remembered-browser/classes,.runtime/remembered-browser/provider -Force | Out-Null
if(-not (Test-Path '.runtime/keycloak-sdk/org.keycloak.keycloak-services-26.8.0.jar')) {
  docker --context desktop-linux cp zt-copy-dev-keycloak-1:/opt/keycloak/lib/lib/main/. .runtime/keycloak-sdk
  if($LASTEXITCODE -ne 0){throw 'Cannot read Keycloak SDK'}
}
javac --release 21 -cp '.runtime/keycloak-sdk/*' -d .runtime/remembered-browser/classes keycloak/remembered-browser/src/vn/nhip/*.java
if($LASTEXITCODE -ne 0){throw 'Provider compilation failed'}
jar --create --file .runtime/remembered-browser/provider/nhip-browser.jar -C .runtime/remembered-browser/classes . -C keycloak/remembered-browser/resources .
if($LASTEXITCODE -ne 0){throw 'Provider packaging failed'}
Write-Output 'REMEMBERED_BROWSER_PROVIDER_BUILT'

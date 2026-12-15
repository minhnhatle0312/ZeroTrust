$ErrorActionPreference='Stop'
$projectRoot=Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $projectRoot
$sdk=Join-Path $env:LOCALAPPDATA 'Android/Sdk'
$buildTools=Join-Path $sdk 'build-tools/36.1.0'
$androidJar=Join-Path $sdk 'platforms/android-36/android.jar'
$output=Join-Path $projectRoot '.runtime/mobile-android'
foreach($name in @('res/xml','res/raw','res/values','compiled','generated','classes','dex')){New-Item -ItemType Directory -Force -Path (Join-Path $output $name) | Out-Null}
Copy-Item -LiteralPath 'mobile/android/res/xml/network_security_config.xml' -Destination (Join-Path $output 'res/xml') -Force
Copy-Item -LiteralPath 'deploy/copy-dev-lan/ca.crt' -Destination (Join-Path $output 'res/raw/nhip_ca.crt') -Force
$origin=(Get-Content '.local/copy-dev/lan/gateway.json' -Raw | ConvertFrom-Json).origin
if($origin -notmatch '^https://[0-9.]+:15443$'){throw 'Unexpected LAN origin'}
[IO.File]::WriteAllText((Join-Path $output 'res/values/strings.xml'),('<resources><string name="default_origin">'+$origin+'</string></resources>'),[Text.UTF8Encoding]::new($false))
function Checked([scriptblock]$command){& $command;if($LASTEXITCODE -ne 0){throw 'Android build command failed'}}
Checked { & (Join-Path $buildTools 'aapt2.exe') compile --dir (Join-Path $output 'res') -o (Join-Path $output 'compiled/resources.zip') }
Checked { & (Join-Path $buildTools 'aapt2.exe') link -o (Join-Path $output 'unsigned.apk') -I $androidJar --manifest 'mobile/android/AndroidManifest.xml' --java (Join-Path $output 'generated') --auto-add-overlay (Join-Path $output 'compiled/resources.zip') }
$sources=@(Get-ChildItem 'mobile/android/src' -Recurse -Filter '*.java' | ForEach-Object { $_.FullName })
$sources+=@(Get-ChildItem (Join-Path $output 'generated') -Recurse -Filter '*.java' | ForEach-Object { $_.FullName })
Checked { javac -encoding UTF-8 -source 17 -target 17 -classpath $androidJar -d (Join-Path $output 'classes') @sources }
Checked { jar --create --file (Join-Path $output 'classes.jar') -C (Join-Path $output 'classes') . }
Checked { & (Join-Path $buildTools 'd8.bat') --lib $androidJar --min-api 26 --output (Join-Path $output 'dex') (Join-Path $output 'classes.jar') }
Checked { jar --update --file (Join-Path $output 'unsigned.apk') -C (Join-Path $output 'dex') classes.dex }
Checked { & (Join-Path $buildTools 'zipalign.exe') -f 4 (Join-Path $output 'unsigned.apk') (Join-Path $output 'aligned.apk') }
$keyFile=Join-Path $projectRoot '.local/copy-dev/mobile-signing.p12'
$passwordFile=Join-Path $projectRoot '.local/copy-dev/mobile-signing.password'
try{
 if(-not(Test-Path $keyFile)){
  $bytes=New-Object byte[] 32
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $env:NHIP_MOBILE_KEY_PASS=[Convert]::ToBase64String($bytes)
  [IO.File]::WriteAllText($passwordFile,$env:NHIP_MOBILE_KEY_PASS)
  Checked { keytool -genkeypair -alias nhip-local -keyalg RSA -keysize 3072 -validity 3650 -storetype PKCS12 -storepass:env NHIP_MOBILE_KEY_PASS -keystore $keyFile -dname 'CN=Nhip Local Development' -noprompt }
 }else{$env:NHIP_MOBILE_KEY_PASS=[IO.File]::ReadAllText($passwordFile)}
 Checked { & (Join-Path $buildTools 'apksigner.bat') sign --ks $keyFile --ks-pass env:NHIP_MOBILE_KEY_PASS --out (Join-Path $output 'nhip-android.apk') (Join-Path $output 'aligned.apk') }
}finally{Remove-Item Env:NHIP_MOBILE_KEY_PASS -ErrorAction SilentlyContinue}
Write-Output ('ANDROID_APK_BUILT '+(Join-Path $output 'nhip-android.apk'))

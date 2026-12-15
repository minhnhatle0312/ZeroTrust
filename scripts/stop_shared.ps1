$ErrorActionPreference='Stop'
$projectRoot=Split-Path $PSScriptRoot -Parent
$record=Join-Path $projectRoot '.local\copy-dev\lan\processes.json'
if(Test-Path -LiteralPath $record){
  $saved=Get-Content -LiteralPath $record -Raw | ConvertFrom-Json
  foreach($name in @('backend','gateway')){
    $entry=$saved.$name
    if(-not $entry){continue}
    if($entry -is [long] -or $entry -is [int]){
      if(Get-Process -Id $entry -ErrorAction SilentlyContinue){throw 'Legacy process record: identify the previous Node processes before stopping them. No process was killed.'}
      continue
    }
    $process=Get-Process -Id $entry.id -ErrorAction SilentlyContinue
    if($process){
      if($process.ProcessName -ne 'node' -or $process.StartTime.ToUniversalTime().Ticks -ne [long]$entry.start){throw 'PID has been reused. No unrelated process will be stopped.'}
      Stop-Process -Id $entry.id
    }
  }
  Remove-Item -LiteralPath $record
}
Write-Host 'Web/backend stopped. Docker, database and attendance data are retained.'
Write-Host 'To close ingress in elevated PowerShell: Disable-NetFirewallRule -Name Nhip-CopyDev-HTTPS-LAN'

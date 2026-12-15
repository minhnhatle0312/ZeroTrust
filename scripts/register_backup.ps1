param(
 [Parameter(Mandatory=$true)][ValidatePattern('^age1[a-z0-9]+$')][string]$Recipient,
 [ValidatePattern('^([01][0-9]|2[0-3]):[0-5][0-9]$')][string]$At='23:00'
)
$ErrorActionPreference='Stop'
$projectRoot=Split-Path $PSScriptRoot -Parent
$python=(Get-Command python -ErrorAction Stop).Source
$null=Get-Command age -ErrorAction Stop
$scriptPath=Join-Path $PSScriptRoot 'backup_copy_dev.py'
$argsText='"'+$scriptPath+'" --recipient '+$Recipient
$action=New-ScheduledTaskAction -Execute $python -Argument $argsText -WorkingDirectory $projectRoot
$trigger=New-ScheduledTaskTrigger -Daily -At $At
$settings=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 45) -StartWhenAvailable
$principal=New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
# Explicit invocation installs the task. No password, automatic elevation or hidden credential storage.
Register-ScheduledTask -TaskName 'Nhip-CopyDev-EncryptedBackup' -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'Encrypted Copy-Dev backup; requires logged-in operator and Docker Desktop.' -ErrorAction Stop | Out-Null
Write-Output 'Backup schedule registered. The operator must be logged in and Docker Desktop running.'

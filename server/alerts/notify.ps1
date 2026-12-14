# Mostra uma notificacao do Windows (toast). Chamado por server/alerts/notifier.js, que monta o XML e o passa em base64
# na variavel ALERT_TOAST_XML (nada do alerta entra na linha de comando). Sem acentos: o PowerShell 5.1 le em ANSI.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$appId = $env:ALERT_TOAST_APP_ID
$xmlText = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:ALERT_TOAST_XML))

# nome que aparece na notificacao (sem isto, o Windows nao aceita um app que nao foi instalado)
$key = "HKCU:\Software\Classes\AppUserModelId\$appId"
if (-not (Test-Path $key)) { New-Item -Path $key -Force | Out-Null }
if ((Get-ItemProperty -Path $key).DisplayName -ne $env:ALERT_TOAST_APP_NAME) {
	New-ItemProperty -Path $key -Name DisplayName -Value $env:ALERT_TOAST_APP_NAME -PropertyType String -Force | Out-Null
}

[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom, ContentType = WindowsRuntime] | Out-Null
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml($xmlText)
$notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId)
$notifier.Show([Windows.UI.Notifications.ToastNotification]::new($xml))
# notificacoes desligadas nas Configuracoes do Windows: Show() nao da erro, entao confere aqui. Na primeira vez o
# Windows ainda nao conhece o app e a leitura falha: nao e problema
$setting = 'Enabled'
try { $setting = [string]$notifier.Setting } catch {}
Start-Sleep -Milliseconds 300
Write-Output "setting=$setting"

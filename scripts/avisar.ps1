# Notificacion de Windows para la web de Presentaciones.
# Lee AVISO_TITULO, AVISO_TEXTO y AVISO_URL del entorno (nunca de argumentos) y los escapa como XML.
# Al hacer clic abre AVISO_URL (solo http://localhost o http://127.0.0.1).
$ErrorActionPreference = 'Stop'
$titulo = [Security.SecurityElement]::Escape([string]$env:AVISO_TITULO)
$texto = [Security.SecurityElement]::Escape([string]$env:AVISO_TEXTO)
$url = [string]$env:AVISO_URL
if ($url -notmatch '^http://(localhost|127\.0\.0\.1):\d+/') { $url = 'http://localhost:3001/' }
$url = [Security.SecurityElement]::Escape($url)

[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] > $null

$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml("<toast activationType=`"protocol`" launch=`"$url`"><visual><binding template=`"ToastGeneric`"><text>$titulo</text><text>$texto</text></binding></visual><actions><action content=`"Abrir`" activationType=`"protocol`" arguments=`"$url`"/></actions></toast>")
$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
$app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show($toast)

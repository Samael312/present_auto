# Instala las fuentes de assets/fonts para el usuario actual (sin permisos de administrador).
# Copia los .ttf a %LOCALAPPDATA%\Microsoft\Windows\Fonts y los registra en HKCU. Lo llama Iniciar-web.bat.
$ErrorActionPreference = 'Stop'
$src = Join-Path $PSScriptRoot '..\assets\fonts'
$dst = Join-Path $env:LOCALAPPDATA 'Microsoft\Windows\Fonts'
$reg = 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Fonts'
New-Item -ItemType Directory -Force $dst | Out-Null
if (-not (Test-Path $reg)) { New-Item -Path $reg -Force | Out-Null }
Add-Type -AssemblyName System.Drawing
foreach ($f in Get-ChildItem (Join-Path $src '*.ttf')) {
  $destino = Join-Path $dst $f.Name
  if (-not (Test-Path $destino)) { Copy-Item $f.FullName $destino -Force }
  $pfc = New-Object System.Drawing.Text.PrivateFontCollection
  $pfc.AddFontFile($f.FullName)
  $familia = $pfc.Families[0].Name
  $estilo = ($f.BaseName -split '-')[1]
  $nombre = if ($familia -like "*$estilo") { "$familia (TrueType)" } else { "$familia $estilo (TrueType)" }
  New-ItemProperty -Path $reg -Name $nombre -Value $destino -PropertyType String -Force | Out-Null
  Write-Host "  $($f.Name) -> $nombre"
}

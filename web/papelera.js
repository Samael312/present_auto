// Manda archivos/carpetas a la Papelera de reciclaje de Windows (vía PowerShell + Microsoft.VisualBasic).
// crearPapelera({correr?}) -> {mover(rutas)}. `correr(cmd, args, entrada)` -> {code, stdout}.
const fs = require('fs');
const path = require('path');
const {spawn} = require('child_process');

// Literal PowerShell; PowerShell lee stdin con la página de códigos OEM, así que lo no-ASCII va como [char]N.
const lit = (s) => `'${s.replace(/'/g, "''")}'`;
const q = (s) => {
  const t = String(s);
  if (!/[^ -~]/.test(t)) return lit(t);
  const partes = t.match(/[ -~]+|[^ -~]/g).map((x) => (/^[ -~]/.test(x) ? lit(x) : `[char]${x.charCodeAt(0)}`));
  return `(''+${partes.join('+')})`;
};

// Medidas por ruta ($p) en PowerShell; los tests ponen valores falsos.
const UNIDAD = '[System.IO.DriveInfo]::new([System.IO.Path]::GetPathRoot($p))';
const MEDIDAS = {
  tipo: `${UNIDAD}.DriveType`,
  total: `${UNIDAD}.TotalSize`,
  tamano: '$(if (Test-Path -LiteralPath $p -PathType Container) { [double](Get-ChildItem -LiteralPath $p -Recurse -Force -File | Measure-Object -Property Length -Sum).Sum } else { [double](Get-Item -LiteralPath $p -Force).Length })',
};

function scriptPowerShell(rutas, medidas = {}) {
  const lista = rutas.map(q).join(',');
  const {tipo, total, tamano} = {...MEDIDAS, ...medidas};
  // Antes de borrar nada: solo disco fijo y como mucho el 5 % del disco (si no, Windows podría borrarlo del todo).
  const comprobar = `$l = @(${lista}); foreach ($p in $l) { try { $g = ((${tipo}) -ne 'Fixed') -or ((${tamano}) -gt (${total}) * 0.05) } `
    + "catch { $m = ($_.Exception.Message -replace '\\s+', ' '); Write-Output (\"FALLO`t\" + $p + \"`t\" + $m); exit 1 }; "
    + "if ($g) { Write-Output (\"FALLO`t\" + $p + \"`tGRANDE\"); exit 1 } }; ";
  // OJO: powershell leyendo de stdin no ejecuta bloques multilínea; todo va en una sola línea.
  const bucle = `${comprobar}foreach ($p in $l) { try { `
    + "if (Test-Path -LiteralPath $p -PathType Container) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p, 'OnlyErrorDialogs', 'SendToRecycleBin') } "
    + "elseif (Test-Path -LiteralPath $p) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin') } "
    + "Write-Output (\"OK`t\" + $p) "
    + "} catch { $m = ($_.Exception.Message -replace '\\s+', ' '); Write-Output (\"FALLO`t\" + $p + \"`t\" + $m); exit 1 } }";
  return [
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName Microsoft.VisualBasic',
    bucle,
    '',
  ].join('\n');
}

// Por defecto: powershell.exe con el script por stdin (rutas con acentos y espacios).
function correrPowerShell(cmd, args, entrada, tiempoMs = 600000) {
  return new Promise((resolve) => {
    const h = spawn(cmd, args, {windowsHide: true});
    let out = '';
    // Si algo se cuelga (p. ej. un diálogo de Windows), se corta y se da por fallo.
    const reloj = setTimeout(() => { h.kill(); resolve({code: 1, stdout: `${out}FALLO\t\tTiempo agotado\n`}); }, tiempoMs);
    h.stdout.setEncoding('utf8');
    h.stdout.on('data', (d) => { out += d; });
    h.on('error', (e) => clearTimeout(reloj) || resolve({code: 1, stdout: `FALLO\t\t${e.message}`}));
    h.on('close', (code) => clearTimeout(reloj) || resolve({code: code == null ? 1 : code, stdout: out}));
    h.stdin.on('error', () => {});
    h.stdin.end(entrada, 'utf8');
  });
}

const GRANDE = (nombre) => `«${nombre}» es demasiado grande para la papelera (o está en una unidad sin papelera). No lo he borrado.`;
const esUnc = (r) => r.startsWith('\\\\') || r.startsWith('//');

function mensaje(ruta, detalle) {
  const nombre = path.win32.basename(ruta);
  if (detalle === 'GRANDE') return GRANDE(nombre);
  if (/being used|cannot access|usad|acceso|proceso|llamada del sistema|abiert/i.test(detalle || '')) return `Cierra «${nombre}» (está abierto, quizá en PowerPoint) y repite.`;
  return `No pude mandar «${nombre}» a la papelera.`;
}

function crearPapelera({correr = correrPowerShell, existe = fs.existsSync} = {}) {
  async function mover(rutas) {
    const todas = rutas.map((r) => path.resolve(r));
    // Red (UNC): sin papelera; no se borra.
    const unc = todas.find(esUnc);
    if (unc) return {ok: false, ruta: unc, error: GRANDE(path.win32.basename(unc))};
    const reales = todas.filter((r) => existe(r));
    if (!reales.length) return {ok: true};
    const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', '-'];
    const {code, stdout} = await correr('powershell.exe', args, scriptPowerShell(reales));
    if (code === 0) return {ok: true};
    const lineas = String(stdout).split(/\r?\n/);
    const hechas = new Set(lineas.filter((l) => l.startsWith('OK\t')).map((l) => l.split('\t')[1]));
    const linea = lineas.find((l) => l.startsWith('FALLO\t')) || '';
    const [, rutaFallo = '', detalle = ''] = linea.split('\t');
    // Sin línea FALLO (p. ej. tiempo agotado): la ruta es la primera que no se confirmó con OK.
    const ruta = rutaFallo || reales.find((r) => !hechas.has(r)) || reales[0];
    return {ok: false, ruta, error: mensaje(ruta, detalle)};
  }
  return {mover};
}

module.exports = {crearPapelera, scriptPowerShell, correrPowerShell, MEDIDAS};

"""Manda archivos/carpetas a la Papelera de Windows (PowerShell + Microsoft.VisualBasic). Gemelo de web/papelera.js."""
import ctypes
import os
import re
import shutil
import subprocess
from pathlib import Path

from engine.errors import EngineError

TIEMPO_S = 600
DISCO_FIJO = 3  # GetDriveTypeW: DRIVE_FIXED
MAX_PARTE = 0.05  # más del 5 % del disco puede no caber en la papelera


def _lit(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


def _q(s) -> str:
    """Literal PowerShell; lo no-ASCII va como [char]N (PowerShell lee stdin con la página OEM)."""
    t = str(s)
    if not re.search(r"[^ -~]", t):
        return _lit(t)
    partes = [_lit(x) if re.match(r"[ -~]", x) else f"[char]{ord(x)}" for x in re.findall(r"[ -~]+|[^ -~]", t)]
    return "(''+" + "+".join(partes) + ")"


def script_powershell(rutas: list[str]) -> str:
    lista = ",".join(_q(r) for r in rutas)
    # OJO: powershell leyendo de stdin no ejecuta bloques multilínea; el bucle va en una sola línea.
    bucle = (
        f"foreach ($p in @({lista})) {{ try {{ "
        "if (Test-Path -LiteralPath $p -PathType Container) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p, 'OnlyErrorDialogs', 'SendToRecycleBin') } "
        "elseif (Test-Path -LiteralPath $p) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin') } "
        'Write-Output ("OK`t" + $p) '
        "} catch { $m = ($_.Exception.Message -replace '\\s+', ' '); "
        'Write-Output ("FALLO`t" + $p + "`t" + $m); exit 1 } }'
    )
    return "\n".join([
        "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
        "$ErrorActionPreference = 'Stop'",
        "Add-Type -AssemblyName Microsoft.VisualBasic",
        bucle,
        "",
    ])


def _correr_powershell(args: list[str], entrada: str) -> tuple[int, str]:
    try:
        r = subprocess.run(["powershell.exe", *args], input=entrada.encode("utf-8"),
                           capture_output=True, timeout=TIEMPO_S)
    except subprocess.TimeoutExpired:
        return 1, "FALLO\t\tTiempo agotado\n"
    except OSError as e:
        return 1, f"FALLO\t\t{e}"
    return r.returncode, r.stdout.decode("utf-8", errors="replace")


def _mensaje(ruta: str, detalle: str) -> str:
    nombre = Path(ruta).name
    if re.search(r"being used|cannot access|usad|acceso|proceso|llamada del sistema|abiert", detalle or "", re.I):
        return f"Cierra «{nombre}» (está abierto, quizá en PowerPoint) y repite."
    return f"No pude mandar «{nombre}» a la papelera."


def _tipo_unidad(raiz: str) -> int:
    windll = getattr(ctypes, "windll", None)
    return windll.kernel32.GetDriveTypeW(ctypes.c_wchar_p(raiz)) if windll else 0


def _lanzar(e: OSError) -> None:
    raise e


def _tamano(ruta: str) -> int:
    if os.path.isfile(ruta):
        return os.path.getsize(ruta)
    total = 0
    for carpeta, _, archivos in os.walk(ruta, onerror=_lanzar):
        for a in archivos:
            total += os.path.getsize(os.path.join(carpeta, a))
    return total


def _total_unidad(raiz: str) -> int:
    return shutil.disk_usage(raiz).total


def cabe_en_papelera(ruta: str, *, tipo=_tipo_unidad, tamano=_tamano, total=_total_unidad) -> bool:
    """Solo disco local fijo y como mucho el 5 % del disco: si no, Windows podría borrarlo del todo."""
    ruta = str(ruta)
    if ruta.startswith("\\\\") or ruta.startswith("//"):
        return False
    raiz = os.path.splitdrive(ruta)[0] + "\\"
    try:
        return tipo(raiz) == DISCO_FIJO and tamano(ruta) <= total(raiz) * MAX_PARTE
    except OSError:
        return False


def mover(rutas: list[Path], *, correr=None, cabe=None) -> None:
    """Manda las rutas que existan a la Papelera. Lanza EngineError al primer fallo."""
    correr = correr or _correr_powershell
    cabe = cabe or cabe_en_papelera
    reales = [str(Path(r).resolve()) for r in rutas if Path(r).exists()]
    if not reales:
        return
    # Antes de tocar nada: lo que no cabe en la papelera no se borra (nunca borrado definitivo).
    for r in reales:
        if not cabe(r):
            raise EngineError(f"«{Path(r).name}» es demasiado grande para la papelera "
                              "(o está en una unidad sin papelera). No lo he borrado.")
    args = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", "-"]
    code, stdout = correr(args, script_powershell(reales))
    if code == 0:
        return
    lineas = str(stdout).splitlines()
    hechas = {l.split("\t")[1] for l in lineas if l.startswith("OK\t") and len(l.split("\t")) > 1}
    linea = next((l for l in lineas if l.startswith("FALLO\t")), "")
    partes = linea.split("\t")
    ruta = partes[1] if len(partes) > 1 else ""
    detalle = partes[2] if len(partes) > 2 else ""
    ruta = ruta or next((r for r in reales if r not in hechas), reales[0])
    raise EngineError(_mensaje(ruta, detalle))

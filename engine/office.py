"""Automatización de PowerPoint por COM: PDF y PNG por diapositiva."""
import gc
import os
import time
from contextlib import contextmanager
from pathlib import Path

from engine.errors import OfficeError, OfficeUnavailable

PDF_FORMAT = 32  # ppSaveAsPDF
UNAVAILABLE_MSG = ("PowerPoint no está disponible: se generó el .pptx "
                   "pero no el PDF ni el preview")
_PROG_ID = "PowerPoint.Application"
_LOCKED_HINT = "cierra {name} en PowerPoint y repite"


def powerpoint_available() -> bool:
    """True si PowerPoint está registrado como servidor COM."""
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, _PROG_ID + r"\CLSID"):
            return True
    except Exception:  # noqa: BLE001
        return False


def _locked(name: str) -> OfficeError:
    return OfficeError(_LOCKED_HINT.format(name=name))


@contextmanager
def _presentation(pptx: Path):
    """Abre `pptx` en solo lectura sin ventana; cierra siempre."""
    if not powerpoint_available():
        raise OfficeUnavailable(UNAVAILABLE_MSG)
    pptx = Path(pptx).resolve()
    if not pptx.is_file():
        raise OfficeError(f"no existe el archivo: {pptx}")
    try:
        import pythoncom
        import win32com.client
    except ImportError:
        raise OfficeUnavailable(UNAVAILABLE_MSG) from None
    pythoncom.CoInitialize()
    app = pres = None
    quit_ok = False
    try:
        for attempt in range(3):  # tras un Quit previo la instancia puede estar cerrándose
            try:
                app = win32com.client.Dispatch(_PROG_ID)
                # solo cerramos la app si estaba vacía e invisible (no es del usuario)
                quit_ok = app.Presentations.Count == 0 and not app.Visible
                for i in range(1, app.Presentations.Count + 1):
                    if Path(app.Presentations(i).FullName).resolve() == pptx:
                        raise _locked(pptx.name)
                pres = app.Presentations.Open(str(pptx), ReadOnly=True, Untitled=False,
                                              WithWindow=False)
                break
            except OfficeError:
                raise
            except Exception as e:  # noqa: BLE001
                if attempt == 2:
                    raise OfficeError(f"PowerPoint no pudo abrir {pptx.name}: {e}") from e
                time.sleep(1.5)
        yield pres
    finally:
        try:
            if pres is not None:
                pres.Close()
        except Exception:  # noqa: BLE001
            pass
        try:
            if app is not None and quit_ok and app.Presentations.Count == 0:
                app.Quit()
        except Exception:  # noqa: BLE001
            pass
        pres = app = None
        gc.collect()  # suelta los proxies COM antes de CoUninitialize
        pythoncom.CoUninitialize()


def export_pdf(pptx: Path, pdf: Path, check=None) -> int:
    """Exporta `pptx` a `pdf` (vía .tmp.pdf + renombrar). Devuelve nº de páginas.

    `check(tmp_pdf)` valida el PDF temporal antes de reemplazar el anterior."""
    pdf = Path(pdf).resolve()
    tmp = pdf.with_name(pdf.stem + ".tmp.pdf")
    try:
        with _presentation(pptx) as pres:
            count = pres.Slides.Count
            try:
                pres.SaveAs(str(tmp), PDF_FORMAT)
            except Exception as e:  # noqa: BLE001
                raise OfficeError(f"PowerPoint no pudo exportar el PDF: {e}") from e
        if not tmp.is_file():
            raise OfficeError("PowerPoint no generó el PDF")
        if check is not None:
            check(tmp)
        try:
            os.replace(tmp, pdf)
        except PermissionError:
            raise _locked(pdf.name) from None
        return count
    finally:
        if tmp.exists():
            try:
                tmp.unlink()
            except OSError:
                pass


def export_pngs(pptx: Path, out_dir: Path, width: int = 1280, prefix: str = "slide") -> list[Path]:
    """Exporta cada diapositiva a PNG (alto según el aspecto de la presentación) en `out_dir`."""
    out_dir = Path(out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    out: list[Path] = []
    with _presentation(pptx) as pres:
        ps = pres.PageSetup
        height = round(width * ps.SlideHeight / ps.SlideWidth)
        for i in range(1, pres.Slides.Count + 1):
            p = out_dir / f"{prefix}_{i:02d}.png"
            try:
                pres.Slides(i).Export(str(p), "PNG", width, height)
            except Exception as e:  # noqa: BLE001
                raise OfficeError(f"PowerPoint no pudo exportar la diapositiva {i}: {e}") from e
            out.append(p)
    return out


def click_counts(pptx: Path) -> list[int]:
    """Nº de efectos de la secuencia principal de cada diapositiva (según PowerPoint)."""
    with _presentation(pptx) as pres:
        return [pres.Slides(i).TimeLine.MainSequence.Count
                for i in range(1, pres.Slides.Count + 1)]


WORD_PROG_ID = "Word.Application"
WORD_UNAVAILABLE_MSG = "Necesito Word para el PDF; el Word (.docx) sí está listo."
WD_EXPORT_PDF = 17  # wdExportFormatPDF


def word_available() -> bool:
    """True si Word está registrado como servidor COM."""
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, WORD_PROG_ID + r"\CLSID"):
            return True
    except Exception:  # noqa: BLE001
        return False


def export_docx_pdf(docx: Path, pdf: Path) -> None:
    """Exporta `docx` a `pdf` con Word (vía .tmp.pdf + renombrar)."""
    if not word_available():
        raise OfficeUnavailable(WORD_UNAVAILABLE_MSG)
    docx = Path(docx).resolve()
    if not docx.is_file():
        raise OfficeError(f"no existe el archivo: {docx}")
    pdf = Path(pdf).resolve()
    tmp = pdf.with_name(pdf.stem + ".tmp.pdf")
    try:
        import pythoncom
        import win32com.client
    except ImportError:
        raise OfficeUnavailable(WORD_UNAVAILABLE_MSG) from None
    try:
        if tmp.exists():
            tmp.unlink()  # restos de una exportación anterior
    except OSError:
        pass
    try:
        pythoncom.CoInitialize()
        app = doc = None
        quit_ok = False
        try:
            for attempt in range(3):
                try:
                    app = win32com.client.Dispatch(WORD_PROG_ID)
                    # solo cerramos Word si estaba vacío e invisible (no es del usuario)
                    quit_ok = app.Documents.Count == 0 and not app.Visible
                    for i in range(1, app.Documents.Count + 1):
                        if Path(app.Documents(i).FullName).resolve() == docx:
                            raise _locked(docx.name)
                    doc = app.Documents.Open(str(docx), ReadOnly=True, Visible=False,
                                             AddToRecentFiles=False)
                    break
                except OfficeError:
                    raise
                except Exception as e:  # noqa: BLE001
                    if attempt == 2:
                        raise OfficeError(f"Word no pudo abrir {docx.name}: {e}") from e
                    time.sleep(1.5)
            try:
                doc.ExportAsFixedFormat(str(tmp), WD_EXPORT_PDF)
            except Exception as e:  # noqa: BLE001
                raise OfficeError(f"Word no pudo exportar el PDF: {e}") from e
        finally:
            try:
                if doc is not None:
                    doc.Close(False)
            except Exception:  # noqa: BLE001
                pass
            try:
                if app is not None and quit_ok and app.Documents.Count == 0:
                    app.Quit()
            except Exception:  # noqa: BLE001
                pass
            doc = app = None
            gc.collect()
            pythoncom.CoUninitialize()
        if not tmp.is_file():
            raise OfficeError("Word no generó el PDF")
        try:
            os.replace(tmp, pdf)
        except PermissionError:
            raise _locked(pdf.name) from None
    finally:
        if tmp.exists():
            try:
                tmp.unlink()
            except OSError:
                pass

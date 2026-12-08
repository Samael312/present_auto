"""Imágenes de las diapositivas: OpenAI, Openverse de reserva y caché en disco."""
import base64
import hashlib
import io
import json
import os
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from engine import paths
from engine.config import Config

USER_AGENT = "presentaciones-engine/1.0"
OPENVERSE_URL = "https://api.openverse.org/v1/images/"
TIMEOUT = 30


@dataclass
class ImageResult:
    path: Path | None
    credit: str | None
    source: str | None  # "openai" | "openverse" | "file" | "cache" | None
    warning: str | None


class Provider(Protocol):
    """OpenAI: `generate(prompt, style, model) -> bytes`.
    Openverse: `search(query) -> (bytes, credit)`."""


def _load_env() -> None:
    from dotenv import load_dotenv
    load_dotenv(paths.ROOT / ".env", override=False)


def _scrub(text: str) -> str:
    key = os.environ.get("OPENAI_API_KEY")
    if key:
        text = text.replace(key, "***")
    return re.sub(r"sk-[A-Za-z0-9_\-*]{4,}", "***", text)


def _normalize(content: bytes) -> bytes:
    """Valida que sean los bytes de una imagen raster y los devuelve como PNG."""
    from PIL import Image
    try:
        with Image.open(io.BytesIO(content)) as im:
            im.verify()
        with Image.open(io.BytesIO(content)) as im:
            if im.format == "PNG":
                return content
            im.load()
            out = io.BytesIO()
            im.convert("RGBA" if "A" in im.getbands() or im.mode == "P" else "RGB").save(
                out, format="PNG")
            return out.getvalue()
    except Exception:  # noqa: BLE001
        raise ValueError("los datos descargados no son una imagen válida") from None


class OpenAIProvider:
    def __init__(self, api_key: str):
        self._key = api_key

    def generate(self, prompt: str, style: str, model: str) -> bytes:
        from openai import OpenAI
        client = OpenAI(api_key=self._key, timeout=120)
        resp = client.images.generate(model=model, prompt=f"{prompt}. Style: {style}",
                                      size="1024x1024")
        item = resp.data[0]
        if getattr(item, "b64_json", None):
            return base64.b64decode(item.b64_json)
        if getattr(item, "url", None):
            import requests
            r = requests.get(item.url, timeout=TIMEOUT, headers={"User-Agent": USER_AGENT})
            r.raise_for_status()
            return r.content
        raise RuntimeError("la respuesta de OpenAI no incluye imagen")


class OpenverseProvider:
    def search(self, query: str) -> tuple[bytes, str]:
        import requests
        headers = {"User-Agent": USER_AGENT}
        r = requests.get(OPENVERSE_URL, headers=headers, timeout=TIMEOUT, params={
            "q": query, "category": "illustration",
            "license": "cc0,pdm,by,by-sa", "page_size": 5})
        r.raise_for_status()
        last: Exception | None = None
        for hit in r.json().get("results", []):
            try:
                img = requests.get(hit["url"], headers=headers, timeout=TIMEOUT)
                img.raise_for_status()
                content = _normalize(img.content)
            except Exception as e:  # noqa: BLE001 - se prueba la siguiente
                last = e
                continue
            lic = str(hit.get("license", "")).upper()
            if hit.get("license_version"):
                lic = f"{lic} {hit['license_version']}"
            credit = (f"«{hit.get('title') or 'Sin título'}» — "
                      f"{hit.get('creator') or 'autor desconocido'}, {lic} "
                      f"({hit.get('foreign_landing_url') or hit['url']})")
            return content, credit
        raise RuntimeError(f"Openverse sin resultados descargables para '{query}'"
                           + (f": {last}" if last else ""))


def needs_attribution(credit: str | None) -> bool:
    """True si la licencia del crédito es by / by-sa (cc0 y pdm no la exigen)."""
    if not credit:
        return False
    m = re.findall(r",\s*([^,()]*?)\s*\(", credit)
    lic = m[-1].lower() if m else ""
    if not lic:
        return True  # licencia ilegible: por seguridad se acredita
    return bool(re.search(r"\bby\b", lic.replace("-", " ")))


def _key(provider: str, model: str, style: str, prompt: str) -> str:
    return hashlib.sha1(f"{provider}|{model}|{style}|{prompt}".encode("utf-8")).hexdigest()


def _cached(cache_dir: Path, key: str) -> ImageResult | None:
    png, meta = cache_dir / f"{key}.png", cache_dir / f"{key}.json"
    if not (png.is_file() and meta.is_file()):
        return None
    try:
        data = json.loads(meta.read_text(encoding="utf-8"))
        _normalize(png.read_bytes())
    except (OSError, ValueError):
        for f in (png, meta):
            f.unlink(missing_ok=True)
        return None
    return ImageResult(png, data.get("credit"), "cache", None)


def _store(cache_dir: Path, key: str, content: bytes, credit: str | None,
           source: str) -> Path:
    cache_dir.mkdir(parents=True, exist_ok=True)
    png = cache_dir / f"{key}.png"
    png.write_bytes(content)
    (cache_dir / f"{key}.json").write_text(
        json.dumps({"credit": credit, "source": source}, ensure_ascii=False), encoding="utf-8")
    return png


def resolve_image(spec: dict, config: Config, *, cache_dir: Path, openai=None,
                  openverse=None) -> ImageResult:
    """Resuelve una imagen del plan. Nunca lanza: ante un fallo devuelve un aviso."""
    cfg = config.images
    cache_dir = Path(cache_dir)
    if "file" in spec:
        p = paths.ROOT / spec["file"]
        if p.is_file():
            return ImageResult(p, None, "file", None)
        return ImageResult(None, None, None,
                           f"sin imagen para '{spec['file']}': no existe el archivo")

    prompt = spec.get("prompt")
    query = spec.get("search") or prompt
    label = prompt or query or ""
    errors: list[str] = []

    if prompt is not None and cfg.provider == "openai":
        key = _key("openai", cfg.model, cfg.style, prompt)
        hit = _cached(cache_dir, key)
        if hit:
            return hit
        try:
            if openai is None:
                _load_env()
                api_key = os.environ.get("OPENAI_API_KEY")
                if not api_key:
                    raise RuntimeError("falta OPENAI_API_KEY")
                openai = OpenAIProvider(api_key)
            content = _normalize(openai.generate(prompt, cfg.style, cfg.model))
        except Exception as e:  # noqa: BLE001
            errors.append(f"OpenAI: {_scrub(str(e)) or type(e).__name__}")
        else:
            try:
                return ImageResult(_store(cache_dir, key, content, None, "openai"),
                                   None, "openai", None)
            except OSError as e:
                errors.append(f"caché: {_scrub(str(e))}")

    if not query:
        return ImageResult(None, None, None,
                           "sin imagen: falta 'prompt', 'search' o 'file' en la imagen")
    if cfg.fallback == "openverse" or prompt is None:
        key = _key("openverse", "", "", query)
        hit = _cached(cache_dir, key)
        if hit:
            return hit
        try:
            content, credit = (openverse or OpenverseProvider()).search(query)
            content = _normalize(content)
            return ImageResult(_store(cache_dir, key, content, credit, "openverse"),
                               credit, "openverse", None)
        except Exception as e:  # noqa: BLE001
            errors.append(f"Openverse: {_scrub(str(e)) or type(e).__name__}")

    return ImageResult(None, None, None,
                       f"sin imagen para '{label}': " + "; ".join(errors or ["sin proveedor"]))


IMAGE_WORKERS = 4  # generaciones a la vez (OpenAI tarda 15–30 s por imagen)


def _image_slots(deck: dict):
    """Recorre el plan: ((slide_idx, item_idx), spec); item_idx -1 = la imagen de la slide."""
    for i, s in enumerate(deck["slides"]):
        found = [((i, -1), s.get("image"))]
        found += [((i, j), it.get("image")) for j, it in enumerate(s.get("items") or []) if isinstance(it, dict)]
        for key, spec in found:
            if isinstance(spec, dict):
                yield key, spec


def image_specs(deck: dict) -> list[dict]:
    """Las especificaciones `image` del plan (de cada slide y de cada item dict)."""
    return [spec for _, spec in _image_slots(deck)]


def cache_keys(spec: dict, config: Config) -> set[str]:
    """Claves de caché que resolve_image consultaría para esta especificación."""
    if "file" in spec:
        return set()
    cfg = config.images
    prompt = spec.get("prompt")
    query = spec.get("search") or prompt
    keys: set[str] = set()
    if prompt is not None and cfg.provider == "openai":
        keys.add(_key("openai", cfg.model, cfg.style, prompt))
    if query and (cfg.fallback == "openverse" or prompt is None):
        keys.add(_key("openverse", "", "", query))
    return keys


def resolve_deck_images(deck: dict, config: Config, *, workers: int = IMAGE_WORKERS,
                        on_progress=None, **kw) -> dict[tuple[int, int], ImageResult]:
    """Resuelve todas las imágenes del plan en paralelo. Claves: (slide_idx, item_idx), -1 = la de la slide.

    Las imágenes con la misma especificación se resuelven una sola vez.
    on_progress(hechas, total) se llama tras cada imagen distinta (en el hilo principal).
    """
    from concurrent.futures import ThreadPoolExecutor, as_completed

    kw.setdefault("cache_dir", paths.IMAGE_CACHE)
    where: dict[str, list[tuple[int, int]]] = {}
    specs: dict[str, dict] = {}
    for key, spec in _image_slots(deck):
        k = json.dumps(spec, sort_keys=True, ensure_ascii=False)
        specs.setdefault(k, spec)
        where.setdefault(k, []).append(key)
    out: dict[tuple[int, int], ImageResult] = {}
    total = len(specs)
    if not total:
        return out
    with ThreadPoolExecutor(max_workers=max(1, min(workers, total))) as pool:
        futs = {pool.submit(resolve_image, spec, config, **kw): k for k, spec in specs.items()}
        for n, fut in enumerate(as_completed(futs), 1):
            res = fut.result()  # resolve_image nunca lanza
            for key in where[futs[fut]]:
                out[key] = res
            if on_progress:
                on_progress(n, total)
    return out

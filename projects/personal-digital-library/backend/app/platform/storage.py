"""Private immutable files. Never use a client filename as a disk path."""
import hashlib
import os
import tempfile
from pathlib import Path
from uuid import uuid4
from flask import abort, current_app
from PIL import Image, ImageOps
from pypdf import PdfReader

PDF_LIMIT = 200 * 1024 * 1024
COVER_LIMIT = 5 * 1024 * 1024


def root() -> Path:
    path = Path(os.environ.get("PDL_BOOK_STORAGE_DIR", Path(current_app.instance_path) / "books")).resolve()
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    return path


def path_for(key: str) -> Path:
    if not key or Path(key).name != key:
        raise ValueError("Invalid storage key")
    return root() / key


def store_pdf(upload):
    if not upload:
        abort(400, "A PDF file is required.")
    key = f"{uuid4().hex}.pdf"
    destination = path_for(key)
    digest = hashlib.sha256()
    size = 0
    try:
        with tempfile.NamedTemporaryFile(dir=root(), delete=False) as temp:
            name = temp.name
            while chunk := upload.stream.read(1024 * 1024):
                size += len(chunk)
                if size > PDF_LIMIT:
                    abort(413, "PDF exceeds 200 MB.")
                temp.write(chunk)
                digest.update(chunk)
        with open(name, "rb") as f:
            if not f.read(5) == b"%PDF-":
                abort(400, "Invalid PDF signature.")
            f.seek(0)
            try:
                reader = PdfReader(f, strict=True)
                if reader.is_encrypted:
                    abort(400, "Password-protected PDFs are not supported.")
                pages = len(reader.pages)
            except Exception as exc:
                from werkzeug.exceptions import HTTPException
                if isinstance(exc, HTTPException):
                    raise
                abort(400, "The PDF could not be parsed.")
            if pages < 1:
                abort(400, "The PDF has no pages.")
        os.replace(name, destination)
        destination.chmod(0o640 if os.environ.get("PDL_X_ACCEL_BOOKS")=="1" else 0o600)
        return key, digest.hexdigest(), size, pages
    finally:
        if "name" in locals():
            Path(name).unlink(missing_ok=True)


def store_cover(upload):
    if not upload:
        abort(400, "A cover image is required.")
    from io import BytesIO
    raw = upload.stream.read(COVER_LIMIT + 1)
    if len(raw) > COVER_LIMIT:
        abort(413, "Cover exceeds 5 MB.")
    key = f"{uuid4().hex}.jpg"
    try:
        with Image.open(BytesIO(raw), formats=["JPEG", "PNG", "WEBP"]) as im:
            if im.format not in ("JPEG", "PNG", "WEBP") or im.width * im.height > 25_000_000:
                abort(400, "Use a JPEG, PNG or WebP cover below 25 megapixels.")
            cover = ImageOps.exif_transpose(im).convert("RGB")
            cover.thumbnail((1200, 1800))
            # Re-encode to remove metadata and disallow active content.
            with path_for(key).open("xb") as out:
                cover.save(out, format="JPEG", quality=88)
        path_for(key).chmod(0o640 if os.environ.get("PDL_X_ACCEL_BOOKS")=="1" else 0o600)
        return key
    except Exception as exc:
        from werkzeug.exceptions import HTTPException
        path_for(key).unlink(missing_ok=True)
        if isinstance(exc, HTTPException):
            raise
        abort(400, "Invalid cover image.")

"""Bounded local text extraction. Executed in a disposable, offline subprocess."""

import base64
import io
import json
import subprocess
import sys
import zipfile
from pathlib import PurePosixPath
from xml.etree import ElementTree

MAX_TEXT = 120_000
MAX_FILE = 20 * 1024 * 1024


class ExtractionError(ValueError):
    pass


class ExtractionLimit(ExtractionError):
    pass


def bounded(text: str) -> str:
    if len(text) > MAX_TEXT:
        raise ExtractionLimit("Extracted text budget exceeded")
    if not text.strip():
        raise ExtractionError("No readable text")
    return text


def extract(name: str, data: bytes) -> str:
    if not 0 < len(data) <= MAX_FILE:
        raise ExtractionLimit("File budget exceeded")
    suffix = PurePosixPath(name).suffix.lower()
    if suffix in {".txt", ".csv", ".md", ".json"}:
        return bounded(data.decode("utf-8-sig", errors="strict"))
    if suffix == ".docx":
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            entries = archive.infolist()
            if len(entries) > 512 or sum(item.file_size for item in entries) > 16 * 1024 * 1024:
                raise ExtractionLimit("Expanded archive budget exceeded")
            if len({item.filename for item in entries}) != len(entries):
                raise ExtractionError("Duplicate archive members")
            if "word/document.xml" not in archive.namelist():
                raise ExtractionError("Invalid DOCX")
            texts = []
            for item in entries:
                # Main body, table text, headers/footers, notes and comments.
                if item.filename.startswith("word/") and item.filename.endswith(".xml"):
                    xml = archive.read(item)
                    if b"<!DOCTYPE" in xml.upper() or b"<!ENTITY" in xml.upper():
                        raise ExtractionError("Unsupported XML declarations")
                    root = ElementTree.fromstring(xml)
                    # Preserve words/emails split across Word formatting runs.
                    for paragraph in root.iter():
                        if paragraph.tag.endswith("}p"):
                            texts.append(
                                "".join(
                                    (node.text or "")
                                    if node.tag.endswith("}t")
                                    else "\t"
                                    if node.tag.endswith("}tab")
                                    else "\n"
                                    if node.tag.endswith(("}br", "}cr"))
                                    else ""
                                    for node in paragraph.iter()
                                )
                            )
                    if sum(map(len, texts)) > MAX_TEXT:
                        raise ExtractionLimit("Extracted text budget exceeded")
            return bounded("\n".join(texts))
    if suffix == ".pdf":
        from pypdf import PdfReader

        if not data.startswith(b"%PDF-"):
            raise ExtractionError("Invalid PDF")
        reader = PdfReader(io.BytesIO(data), strict=True)
        if reader.is_encrypted:
            raise ExtractionError("Encrypted PDF is unsupported")
        if len(reader.pages) > 200:
            raise ExtractionLimit("Page budget exceeded")
        texts = []
        for page in reader.pages:
            text = page.extract_text() or ""
            # Do not silently skip a scanned/non-text page in a mixed document.
            if not text.strip():
                raise ExtractionError("Page requires OCR")
            texts.append(text)
            if sum(map(len, texts)) > MAX_TEXT:
                raise ExtractionLimit("Extracted text budget exceeded")
        return bounded("\n".join(texts))
    raise ExtractionError("Unsupported file format")


def extract_local(name: str, encoded: str) -> str:
    """No paths or documents in argv/logs; raw data stays in local pipes only."""
    try:
        result = subprocess.run(
            [sys.executable, "-m", "local_guardrails.extract"],
            input=json.dumps({"name": name, "content": encoded}).encode(),
            capture_output=True,
            timeout=30,
            check=False,
        )
        value = json.loads(result.stdout) if result.returncode == 0 else {}
        if value.get("error") == "limit":
            raise ExtractionLimit("Extraction budget exceeded")
        if not isinstance(value.get("text"), str):
            raise ExtractionError("File cannot be read locally")
        return bounded(value["text"])
    except (OSError, subprocess.TimeoutExpired, json.JSONDecodeError) as error:
        raise ExtractionError("Local extraction failed") from error


def main():
    import resource

    from local_guardrails.engine import disable_outbound, quiet_libraries

    disable_outbound()
    quiet_libraries()
    resource.setrlimit(resource.RLIMIT_AS, (768 * 1024 * 1024,) * 2)
    resource.setrlimit(resource.RLIMIT_CPU, (25, 25))
    try:
        request = json.loads(sys.stdin.buffer.read(28_000_000))
        data = base64.b64decode(request["content"], validate=True)
        result = {"text": extract(request["name"], data)}
    except ExtractionLimit:
        result = {"error": "limit"}
    except Exception:
        result = {"error": "unsupported"}
    print(json.dumps(result), flush=True)


if __name__ == "__main__":
    main()

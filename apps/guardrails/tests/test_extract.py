import base64
import io
import unittest
import zipfile

from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from local_guardrails.extract import ExtractionError, ExtractionLimit, extract, extract_local


def pdf_fixture(text="Synthetic office report. Contact jan.kowalski@example.invalid"):
    writer = PdfWriter()
    page = writer.add_blank_page(width=400, height=400)
    font = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
        }
    )
    page[NameObject("/Resources")] = DictionaryObject(
        {NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})}
    )
    stream = DecodedStreamObject()
    stream.set_data(f"BT /F1 12 Tf 20 300 Td ({text}) Tj ET".encode("ascii"))
    page[NameObject("/Contents")] = writer._add_object(stream)
    output = io.BytesIO()
    writer.write(output)
    return output.getvalue()


def docx_fixture(text="Synthetic office report. Contact jan.kowalski@example.invalid"):
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(
            "word/document.xml",
            '<w:document xmlns:w="urn:test"><w:body><w:p><w:r><w:t>'
            + text
            + "</w:t></w:r></w:p></w:body></w:document>",
        )
    return output.getvalue()


class ExtractionTests(unittest.TestCase):
    def test_larger_pdf_and_text_budgets_are_read_without_truncation(self):
        text = "Synthetic ordinary inventory report. " * 400
        self.assertEqual(extract("large.txt", text.encode()), text)
        source = pdf_fixture()
        padded = source + b"\n%" + b" " * (3 * 1024 * 1024)
        self.assertIn("jan.kowalski@example.invalid", extract("large.pdf", padded))
        reader = __import__("pypdf").PdfReader(io.BytesIO(source))
        writer = PdfWriter()
        for _ in range(31):
            writer.add_page(reader.pages[0])
        output = io.BytesIO()
        writer.write(output)
        self.assertEqual(
            extract("pages.pdf", output.getvalue()).count("jan.kowalski@example.invalid"), 31
        )

    def test_formatting_runs_do_not_split_identifiers_before_masking(self):
        split = "</w:t></w:r><w:r><w:t>"
        data = docx_fixture(f"Contact jan.kowalski{split}@example.invalid for the report.")
        self.assertIn("jan.kowalski@example.invalid", extract("runs.docx", data))

    def test_text_pdf_and_docx_are_read_in_local_disposable_process(self):
        for name, data in (
            ("report.pdf", pdf_fixture()),
            ("report.docx", docx_fixture()),
            ("report.txt", b"Synthetic office report. Contact jan.kowalski@example.invalid"),
        ):
            with self.subTest(name=name):
                result = extract_local(name, base64.b64encode(data).decode())
                self.assertIn("jan.kowalski@example.invalid", result)

    def test_unreadable_encrypted_scanned_and_wrong_format_fail_closed(self):
        writer = PdfWriter()
        writer.add_blank_page(width=400, height=400)
        scanned = io.BytesIO()
        writer.write(scanned)
        writer.encrypt("synthetic-password")
        encrypted = io.BytesIO()
        writer.write(encrypted)
        for name, data in (
            ("scan.pdf", scanned.getvalue()),
            ("encrypted.pdf", encrypted.getvalue()),
            ("bad.pdf", b"Not a PDF"),
            ("bad.docx", b"Not a ZIP"),
            ("image.png", b"png"),
        ):
            with self.subTest(name=name), self.assertRaises(ExtractionError):
                extract_local(name, base64.b64encode(data).decode())

    def test_expanded_archive_and_text_limits_do_not_silently_truncate(self):
        with self.assertRaises(ExtractionLimit):
            extract("large.txt", b"x" * 120001)
        archive = io.BytesIO()
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as output:
            output.writestr("word/document.xml", b"x" * (16 * 1024 * 1024 + 1))
        with self.assertRaises(ExtractionLimit):
            extract("expanded.docx", archive.getvalue())

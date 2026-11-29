"""Criterion: Red Pen upload validation.

POST /api/redpen/docx:
- a .txt file -> 415 (wrong extension)
- a non-docx file renamed .docx -> 422 (can't be read as a Word document)
- a real .docx with known non-compliant formatting -> 200 with findings that cite
  SECNAV M-5216.5 paragraph + page (e.g. "SECNAV M-5216.5, para 7-2.1 (p. 7-1)")
"""
import io
import re


def test_redpen_docx_rejects_non_docx_extension(client):
    files = {"file": ("notes.txt", io.BytesIO(b"hello world"), "text/plain")}
    r = client.post("/redpen/docx", files=files)
    assert r.status_code == 415, r.text


def test_redpen_docx_rejects_fake_docx_content(client):
    # A .txt file's bytes renamed with a .docx filename/mimetype can't be parsed as a real zip/docx
    files = {
        "file": (
            "fake.docx",
            io.BytesIO(b"this is not a real docx file"),
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
    }
    r = client.post("/redpen/docx", files=files)
    assert r.status_code == 422, r.text


def test_redpen_docx_real_bad_file_cites_secnav_paragraphs(client):
    with open("/tmp/bad.docx", "rb") as f:
        data = f.read()
    files = {
        "file": (
            "bad.docx",
            io.BytesIO(data),
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
    }
    r = client.post("/redpen/docx", files=files)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["summary"]["errors"] > 0, body["summary"]
    cites = [f["cite"] for f in body["findings"]]
    assert any(re.match(r"SECNAV M-5216\.5.*\(p\. \d+-\d+\)", c) for c in cites), cites
    # known issues in the sample bad file
    titles = " ".join(f["title"] for f in body["findings"])
    assert "margin" in titles.lower()
    assert "Calibri" in titles

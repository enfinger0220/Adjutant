"""Criterion: Member download of a Word file with Red Pen comments.

Signed-in admin: POST /api/redpen/docx/markup?mode=comments returns a valid .docx
that contains word/comments.xml authored "The Adjutant Red Pen", and the document's
own paragraph text is otherwise unchanged from the original upload.
"""
import io
import json
import os
import zipfile

from docx import Document

TOKENS = json.load(open("/tmp/tokens.json")) if os.path.exists("/tmp/tokens.json") else {}


def _admin_headers():
    assert "admin" in TOKENS, "admin token missing from /tmp/tokens.json - run make_test_users.py"
    return {"Authorization": f"Bearer {TOKENS['admin']['token']}"}


def test_markup_comments_mode_returns_valid_docx_with_adjutant_author(client):
    with open("/tmp/bad.docx", "rb") as f:
        original_bytes = f.read()
    original_texts = [p.text for p in Document(io.BytesIO(original_bytes)).paragraphs]

    files = {
        "file": (
            "bad.docx",
            io.BytesIO(original_bytes),
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
    }
    r = client.post("/redpen/docx/markup", params={"mode": "comments"}, files=files, headers=_admin_headers())
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith(
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    )
    assert "bad_red-pen.docx" in r.headers.get("content-disposition", "")

    out_bytes = r.content
    zf = zipfile.ZipFile(io.BytesIO(out_bytes))
    assert "word/comments.xml" in zf.namelist()
    comments_xml = zf.read("word/comments.xml").decode("utf-8")
    assert "The Adjutant Red Pen" in comments_xml

    # Document text itself is unchanged by comments-only mode
    out_texts = [p.text for p in Document(io.BytesIO(out_bytes)).paragraphs]
    assert out_texts == original_texts

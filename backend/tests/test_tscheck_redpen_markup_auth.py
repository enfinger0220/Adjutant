"""Criterion: Guests cannot download marked-up Red Pen files.

POST /api/redpen/docx/markup without auth -> 401 (member-only feature, require_paid dependency).
"""
import io


def test_redpen_markup_requires_auth(client):
    with open("/tmp/bad.docx", "rb") as f:
        data = f.read()
    files = {
        "file": (
            "bad.docx",
            io.BytesIO(data),
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
    }
    r = client.post("/redpen/docx/markup", files=files)
    assert r.status_code == 401, r.text

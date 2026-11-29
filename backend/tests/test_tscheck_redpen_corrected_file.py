"""Criterion: member download of a corrected Word file.

POST /api/redpen/docx/markup?mode=fix returns <name>_corrected.docx. Re-inspecting that
file shows far fewer findings than the original (margins/font/alignment/date fixed);
content-only issues (uncited reference, complimentary close, rank in signature) remain.
"""
import io
import json
import os

TOKENS = json.load(open("/tmp/tokens.json")) if os.path.exists("/tmp/tokens.json") else {}


def _admin_headers():
    assert "admin" in TOKENS, "admin token missing from /tmp/tokens.json - run make_test_users.py"
    return {"Authorization": f"Bearer {TOKENS['admin']['token']}"}


def test_corrected_file_has_far_fewer_findings_on_reupload(client):
    with open("/tmp/bad.docx", "rb") as f:
        original_bytes = f.read()

    files = {
        "file": (
            "bad.docx",
            io.BytesIO(original_bytes),
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
    }
    original_report = client.post("/redpen/docx", files=files).json()
    original_count = (
        original_report["summary"]["errors"]
        + original_report["summary"]["warnings"]
        + original_report["summary"]["info"]
    )

    files = {
        "file": (
            "bad.docx",
            io.BytesIO(original_bytes),
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
    }
    r = client.post("/redpen/docx/markup", params={"mode": "fix"}, files=files, headers=_admin_headers())
    assert r.status_code == 200, r.text
    assert "bad_corrected.docx" in r.headers.get("content-disposition", "")
    corrected_bytes = r.content

    files2 = {
        "file": (
            "bad_corrected.docx",
            io.BytesIO(corrected_bytes),
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
    }
    corrected_report = client.post("/redpen/docx", files=files2).json()
    corrected_count = (
        corrected_report["summary"]["errors"]
        + corrected_report["summary"]["warnings"]
        + corrected_report["summary"]["info"]
    )

    assert corrected_count < original_count, (original_report["summary"], corrected_report["summary"])

    titles = " ".join(f["title"] for f in corrected_report["findings"])
    # layout fixes applied
    assert "margin" not in titles.lower()
    assert "Calibri" not in titles
    # content-only issues remain - the Red Pen never invents citations, signatures or wording
    assert any("never mentioned in the text" in f["title"] for f in corrected_report["findings"])
    assert any("Complimentary close" in f["title"] for f in corrected_report["findings"])
    assert any("rank" in f["title"].lower() for f in corrected_report["findings"])

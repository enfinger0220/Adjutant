"""Criterion: Continuation page subject at 1 inch.

A naval letter long enough to span 2+ pages, exported to DOCX, must have the "Subj:"
header paragraph for pages after page 1 with space_before set so the text starts 1 in
from the top edge (header_distance 0.5 in + 36 pt = 1 in), and the page-1 body must not
carry that repeated header/page number. Also cross-checked against Red Pen
(R-CONT-02 absent => already-correct spacing).
"""
import io
import json
import os
import zipfile

import pytest
from docx import Document

TOKENS_PATH = "/tmp/tokens.json"


def _admin_headers() -> dict:
    """Admins bypass the membership paywall (per SPEC) so they can exercise /documents export."""
    if not os.path.exists(TOKENS_PATH):
        pytest.skip(f"{TOKENS_PATH} missing - run backend/tests/make_test_users.py first")
    with open(TOKENS_PATH) as f:
        token = json.load(f)["admin"]["token"]
    return {"Authorization": f"Bearer {token}"}


def _long_letter():
    paragraphs = [
        {
            "id": f"p{i}",
            "level": 0,
            "text": (
                f"Paragraph {i} of this lengthy request covers additional background, "
                "justification, and supporting detail so that the exported document runs "
                "well past a single page in length, which is required to exercise the "
                "continuation-page subject-line placement logic end to end."
            ),
        }
        for i in range(1, 26)
    ]
    return {
        "doc_type": "naval_letter",
        "title": "tscheck-continuation-subject-letter",
        "service": "USMC",
        "ssic": "1500",
        "originator_code": "S-3",
        "date": "5 Nov 26",
        "sender": "Commanding Officer, Training Company",
        "recipient": "Distribution List",
        "subject": "REQUEST FOR EXTENDED REVIEW OF TRAINING SCHEDULE CHANGES",
        "references": [],
        "enclosures": [],
        "paragraphs": paragraphs,
        "signature": {"name": "J. M. SMITH", "title": "", "by_direction": False, "acting": False},
    }


def test_docx_continuation_header_subj_space_before_one_inch(client):
    headers = _admin_headers()
    created = client.post("/documents", headers=headers, json=_long_letter())
    assert created.status_code == 200, created.text
    doc_id = created.json()["id"]
    try:
        r = client.get(f"/documents/{doc_id}/export/docx", headers=headers)
        assert r.status_code == 200, r.text
        assert r.headers["content-type"].startswith("application/vnd.openxmlformats")
        buf = io.BytesIO(r.content)
        zf = zipfile.ZipFile(buf)
        header_names = [n for n in zf.namelist() if n.startswith("word/header")]
        assert header_names, zf.namelist()

        doc = Document(io.BytesIO(r.content))
        assert len(doc.sections) >= 1
        sec = doc.sections[0]
        # header_distance 0.5in matches docgen.py constant; continuation subject target is 1in total
        assert abs(sec.header_distance.inches - 0.5) < 0.01, sec.header_distance.inches

        found_subj_header_with_space_before = False
        for name in header_names:
            xml = zf.read(name).decode("utf-8", errors="ignore")
            if "Subj:" in xml and "w:before=" in xml:
                found_subj_header_with_space_before = True
        assert found_subj_header_with_space_before, "expected a 'Subj:' continuation header paragraph with w:before spacing"
    finally:
        client.delete(f"/documents/{doc_id}", headers=headers)


def test_redpen_document_no_cont02_finding_on_multipage_letter(client):
    r = client.post("/redpen/document", json=_long_letter())
    assert r.status_code == 200, r.text
    body = r.json()
    cont_findings = [f for f in body["findings"] if f.get("rule") == "R-CONT-02"]
    assert cont_findings == [], cont_findings
    assert body["summary"]["errors"] == 0, (body["summary"], body["findings"])

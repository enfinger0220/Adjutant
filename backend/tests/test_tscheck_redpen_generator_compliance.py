"""Criterion: Generator compliance regression.

Exported Word letters from the app have a blank paragraph between the Ref: and Encl:
lines and one blank paragraph between body paragraphs (SECNAV M-5216.5 para 7-2.13 /
7-2.10c / 7-2.11b), consistent with Red Pen audit fixes baked into the generator.
"""
import io
import json
import os

from docx import Document

TOKENS = json.load(open("/tmp/tokens.json")) if os.path.exists("/tmp/tokens.json") else {}


def _admin_headers():
    assert "admin" in TOKENS, "admin token missing from /tmp/tokens.json - run make_test_users.py"
    return {"Authorization": f"Bearer {TOKENS['admin']['token']}"}


def test_export_has_blank_line_between_ref_encl_and_body_paragraphs(client):
    headers = _admin_headers()
    doc = {
        "doc_type": "naval_letter",
        "title": "tscheck-redpen-generator-compliance",
        "service": "USMC",
        "ssic": "1500",
        "originator_code": "S-3",
        "date": "5 Nov 26",
        "sender": "Commanding Officer, Training Company",
        "recipient": "Distribution List",
        "subject": "REQUEST FOR CHANGE OF SCHOOL DATE",
        "references": ["MCO 1500.52D"],
        "enclosures": ["Schedule of Classes"],
        "paragraphs": [
            {"id": "p1", "level": 0, "text": "Per reference (a), this request is submitted."},
            {"id": "p2", "level": 0, "text": "Enclosure (1) provides further detail."},
        ],
        "signature": {"name": "J. M. SMITH", "title": "", "by_direction": False, "acting": False},
    }
    created = client.post("/documents", json=doc, headers=headers)
    assert created.status_code == 200, created.text
    doc_id = created.json()["id"]
    try:
        exported = client.get(f"/documents/{doc_id}/export/docx", headers=headers)
        assert exported.status_code == 200, exported.text
        texts = [p.text for p in Document(io.BytesIO(exported.content)).paragraphs]

        ref_idx = next(i for i, t in enumerate(texts) if t.startswith("Ref:"))
        encl_idx = next(i for i, t in enumerate(texts) if t.startswith("Encl:"))
        assert encl_idx == ref_idx + 2, texts
        assert texts[ref_idx + 1] == "", texts

        p1_idx = next(i for i, t in enumerate(texts) if "Per reference (a)" in t)
        p2_idx = next(i for i, t in enumerate(texts) if "Enclosure (1) provides" in t)
        assert p2_idx == p1_idx + 2, texts
        assert texts[p1_idx + 1] == "", texts
    finally:
        client.delete(f"/documents/{doc_id}", headers=headers)

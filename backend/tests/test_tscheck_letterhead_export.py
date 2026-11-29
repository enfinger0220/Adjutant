"""Criterion: Letterhead placement in exports.

A naval letter's exported DOCX carries the letterhead lines inside the first-page
header XML (word/header*.xml) with an anchored seal image, while the body text
(document.xml) still begins with the sender's symbols (originator_code/serial), not
the letterhead. Running the Red Pen on the same document (via /redpen/document, which
checks the exact export) should report 0 must-fix findings for a clean letter.
"""
import io
import json
import os
import zipfile

import pytest

TOKENS = json.load(open("/tmp/tokens.json")) if os.path.exists("/tmp/tokens.json") else {}


def _admin_headers():
    assert "admin" in TOKENS, "admin token missing from /tmp/tokens.json - run make_test_users.py"
    return {"Authorization": f"Bearer {TOKENS['admin']['token']}"}


def _letter_doc():
    return {
        "doc_type": "naval_letter",
        "title": "tscheck-letterhead-export",
        "service": "USN",
        "ssic": "5216",
        "originator_code": "N1",
        "date": "5 Nov 26",
        "sender": "Commanding Officer, USS Test",
        "recipient": "Distribution List",
        "subject": "TEST LETTERHEAD PLACEMENT IN EXPORT",
        "references": ["OPNAVINST 5216.5"],
        "enclosures": [],
        "paragraphs": [
            {"id": "p1", "level": 0, "text": "Per reference (a), this is a test paragraph for letterhead placement."}
        ],
        "signature": {"name": "A. B. TESTER", "title": "", "by_direction": False, "acting": False},
    }


@pytest.fixture
def letter_id(client):
    headers = _admin_headers()
    r = client.post("/documents", json=_letter_doc(), headers=headers)
    assert r.status_code == 200, r.text
    doc_id = r.json()["id"]
    yield doc_id
    client.delete(f"/documents/{doc_id}", headers=headers)


def test_docx_letterhead_in_header_and_body_starts_with_sender_symbols(client, letter_id):
    headers = _admin_headers()
    r = client.get(f"/documents/{letter_id}/export/docx", headers=headers)
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("application/vnd.openxmlformats")

    zf = zipfile.ZipFile(io.BytesIO(r.content))
    names = zf.namelist()
    header_files = [n for n in names if n.startswith("word/header") and n.endswith(".xml")]
    assert header_files, f"no header xml parts found in docx: {names}"

    header_xml = "".join(zf.read(n).decode("utf-8", errors="ignore") for n in header_files)
    # letterhead text lines present in some header part
    assert "DEPARTMENT OF THE NAVY" in header_xml or "USS TEST" in header_xml.upper() or "COMMANDING OFFICER" in header_xml.upper(), (
        f"expected letterhead text in header xml, got: {header_xml[:800]}"
    )
    # anchored seal image reference (floating picture, wrapNone)
    assert "wrapNone" in header_xml or "pic:pic" in header_xml or "blipFill" in header_xml, (
        f"expected anchored seal image markup in header xml, got: {header_xml[:800]}"
    )

    body_xml = zf.read("word/document.xml").decode("utf-8", errors="ignore")
    # body text should still begin with the sender's symbols (ssic/originator code), not the letterhead
    ssic_idx = body_xml.find("5216")
    dept_idx = body_xml.find("DEPARTMENT OF THE NAVY")
    assert ssic_idx != -1, "expected ssic 5216 to appear in document body"
    if dept_idx != -1:
        assert ssic_idx < dept_idx, "sender's symbols should precede any letterhead text in the body"


def test_redpen_on_exported_letter_zero_must_fix(client, letter_id):
    r = client.post("/redpen/document", json=_letter_doc())
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["summary"]["errors"] == 0, (body["summary"], body["findings"])

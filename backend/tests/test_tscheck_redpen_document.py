"""Criterion: My documents tab - checking a saved letter built in the app.

POST /api/redpen/document inspects the exact Word export of a DocumentIn body.
A naval letter with valid SSIC, abbreviated date, caps subject with no punctuation,
a reference cited in body text, and a signer name should produce 0 "must fix" (error)
findings.
"""


def _clean_letter():
    return {
        "doc_type": "naval_letter",
        "title": "tscheck-redpen-document-clean",
        "service": "USMC",
        "ssic": "1500",
        "originator_code": "S-3",
        "date": "5 Nov 26",
        "sender": "Commanding Officer, Training Company",
        "recipient": "Distribution List",
        "subject": "REQUEST FOR CHANGE OF SCHOOL DATE",
        "references": ["MCO 1500.52D"],
        "enclosures": [],
        "paragraphs": [
            {"id": "p1", "level": 0, "text": "Per reference (a), this request is submitted for a change of school date."}
        ],
        "signature": {"name": "J. M. SMITH", "title": "", "by_direction": False, "acting": False},
    }


def test_clean_naval_letter_zero_must_fix_findings(client):
    r = client.post("/redpen/document", json=_clean_letter())
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["summary"]["errors"] == 0, (body["summary"], body["findings"])


def test_staff_paper_doc_type_rejected_422(client):
    doc = {
        "doc_type": "info_paper",
        "title": "tscheck-redpen-document-staff-paper",
        "info": {"purpose": "p", "key_points": [], "discussion": "d", "way_ahead": "w"},
    }
    r = client.post("/redpen/document", json=doc)
    assert r.status_code == 422, r.text

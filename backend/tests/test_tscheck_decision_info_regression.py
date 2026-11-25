"""Regression: decision paper and info paper still save/export for a signed-in admin."""
import json
import os

TOKENS = json.load(open("/tmp/tokens.json")) if os.path.exists("/tmp/tokens.json") else {}


def _admin_headers():
    assert "admin" in TOKENS, "admin token missing from /tmp/tokens.json - run make_test_users.py"
    return {"Authorization": f"Bearer {TOKENS['admin']['token']}"}


def test_decision_paper_save_and_export(client):
    headers = _admin_headers()
    doc = {
        "doc_type": "decision_paper",
        "title": "tscheck-decision-regression",
        "subject": "Tscheck decision paper",
        "decision": {
            "decision_required": "Approve the test",
            "purpose": "Testing",
            "background": "Background text",
            "facts": ["fact one"],
            "recommendation": "Approve",
        },
    }
    r = client.post("/documents", json=doc, headers=headers)
    assert r.status_code == 200, r.text
    doc_id = r.json()["id"]
    try:
        rexp = client.get(f"/documents/{doc_id}/export/docx", headers=headers)
        assert rexp.status_code == 200, rexp.text
        assert rexp.headers["content-type"].startswith("application/vnd.openxmlformats")
    finally:
        client.delete(f"/documents/{doc_id}", headers=headers)


def test_info_paper_save_and_export(client):
    headers = _admin_headers()
    doc = {
        "doc_type": "info_paper",
        "title": "tscheck-info-regression",
        "subject": "Tscheck info paper",
        "info": {
            "purpose": "Testing",
            "key_points": ["point one"],
            "discussion": "Discussion text",
            "way_ahead": "Way ahead text",
        },
    }
    r = client.post("/documents", json=doc, headers=headers)
    assert r.status_code == 200, r.text
    doc_id = r.json()["id"]
    try:
        rexp = client.get(f"/documents/{doc_id}/export/docx", headers=headers)
        assert rexp.status_code == 200, rexp.text
        assert rexp.headers["content-type"].startswith("application/vnd.openxmlformats")
    finally:
        client.delete(f"/documents/{doc_id}", headers=headers)

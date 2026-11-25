"""Criterion: backend export gate for awards.

POST /api/awards/check returns ok/problems.
GET /api/documents/{id}/export/docx for an award whose citation exceeds the
char limit returns 422 with a "Cut N characters" message; within limit returns 200 docx.
"""
import json
import os

import httpx
import pytest

TOKENS = json.load(open("/tmp/tokens.json")) if os.path.exists("/tmp/tokens.json") else {}


def _admin_headers():
    assert "admin" in TOKENS, "admin token missing from /tmp/tokens.json - run make_test_users.py"
    return {"Authorization": f"Bearer {TOKENS['admin']['token']}"}


def _award_doc(citation: str) -> dict:
    return {
        "doc_type": "award",
        "title": f"tscheck-award-export-{len(citation)}",
        "award": {
            "kind": "nam",
            "rank": "SGT",
            "name": "TEST_Tscheck",
            "unit": "tscheck unit",
            "citation": citation,
        },
    }


def test_award_check_reports_ok_and_problems(client):
    # Over the 1250-char NAM limit -> not ok, with problems
    over = _award_doc("A" * 1400)
    r = client.post("/awards/check", json=over)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["ok"] is False
    assert body["problems"], f"expected problems for over-limit citation: {body}"
    assert body["chars"] == 1400

    # Under the limit -> ok
    under = _award_doc("B" * 500)
    r2 = client.post("/awards/check", json=under)
    assert r2.status_code == 200, r2.text
    body2 = r2.json()
    assert body2["ok"] is True
    assert body2["chars"] == 500


def test_export_blocked_over_limit_allowed_under_limit(client):
    headers = _admin_headers()

    # Create an over-limit award draft, save it, then export should 422
    over_doc = _award_doc("C" * 1400)
    r = client.post("/documents", json=over_doc, headers=headers)
    assert r.status_code == 200, r.text
    over_id = r.json()["id"]
    try:
        rexp = client.get(f"/documents/{over_id}/export/docx", headers=headers)
        assert rexp.status_code == 422, rexp.text
        assert "cut" in rexp.text.lower() and any(ch.isdigit() for ch in rexp.text), rexp.text
    finally:
        client.delete(f"/documents/{over_id}", headers=headers)

    # Create an under-limit award draft, export should succeed
    under_doc = _award_doc("D" * 500)
    r2 = client.post("/documents", json=under_doc, headers=headers)
    assert r2.status_code == 200, r2.text
    under_id = r2.json()["id"]
    try:
        rexp2 = client.get(f"/documents/{under_id}/export/docx", headers=headers)
        assert rexp2.status_code == 200, rexp2.text
        assert rexp2.headers["content-type"].startswith("application/vnd.openxmlformats")
    finally:
        client.delete(f"/documents/{under_id}", headers=headers)

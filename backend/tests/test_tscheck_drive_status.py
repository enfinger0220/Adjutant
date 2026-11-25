"""Criterion: Google Drive save, not-configured state.

GOOGLE_CLIENT_ID/SECRET intentionally absent:
- GET /api/drive/status (authenticated) returns configured=false
- GET /api/drive/status (unauthenticated) returns 401
- POST /api/drive/upload/{doc_id}/{fmt} returns 503 when not configured
"""
import json
import os

TOKENS = json.load(open("/tmp/tokens.json")) if os.path.exists("/tmp/tokens.json") else {}


def _admin_headers():
    assert "admin" in TOKENS, "admin token missing from /tmp/tokens.json - run make_test_users.py"
    return {"Authorization": f"Bearer {TOKENS['admin']['token']}"}


def test_drive_status_unauthenticated_401(client):
    r = client.get("/drive/status")
    assert r.status_code == 401, r.text


def test_drive_status_authenticated_not_configured(client):
    r = client.get("/drive/status", headers=_admin_headers())
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["configured"] is False, body


def test_drive_upload_503_when_not_configured(client):
    headers = _admin_headers()
    # Create a minimal info-paper doc to attempt an upload against
    doc = {
        "doc_type": "info_paper",
        "title": "tscheck-drive-upload-doc",
        "info": {"purpose": "p", "key_points": [], "discussion": "d", "way_ahead": "w"},
    }
    r = client.post("/documents", json=doc, headers=headers)
    assert r.status_code == 200, r.text
    doc_id = r.json()["id"]
    try:
        up = client.post(f"/drive/upload/{doc_id}/docx", headers=headers)
        assert up.status_code == 503, up.text
    finally:
        client.delete(f"/documents/{doc_id}", headers=headers)

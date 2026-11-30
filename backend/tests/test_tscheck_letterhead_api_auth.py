"""Criterion: Letterhead API auth/validation.

GET /api/me/letterheads without auth -> 401.
POST /api/me/letterheads with empty lines -> 422.
PUT /api/me/letterheads/unknown/default -> 404.
"""
import json
import os

import pytest

TOKENS_PATH = "/tmp/tokens.json"


def _member_token() -> str:
    if not os.path.exists(TOKENS_PATH):
        pytest.skip(f"{TOKENS_PATH} missing - run backend/tests/make_test_users.py first")
    with open(TOKENS_PATH) as f:
        data = json.load(f)
    return data["member"]["token"]


def test_list_letterheads_requires_auth(client):
    r = client.get("/me/letterheads")
    assert r.status_code == 401, r.text


def test_add_letterhead_empty_lines_rejected_422(client):
    token = _member_token()
    headers = {"Authorization": f"Bearer {token}"}
    r = client.post(
        "/me/letterheads",
        headers=headers,
        json={"name": "tscheck-letterhead-empty", "lines": []},
    )
    assert r.status_code == 422, r.text


def test_default_unknown_letterhead_404(client):
    token = _member_token()
    headers = {"Authorization": f"Bearer {token}"}
    r = client.put("/me/letterheads/tscheck-unknown-id-xyz/default", headers=headers)
    assert r.status_code == 404, r.text


def test_ssn_like_line_rejected_at_api_422(client):
    """Criterion: 'An SSN-like value in lines is rejected.' The UI screens client-side
    (lib/engine.ts sensitiveScan before the mutation fires), but the API itself has no
    server-side screen in routers/core.py (_clean only checks length/non-empty) - so a
    direct API call with an SSN-shaped line is currently accepted. Cleans up its own
    fixture row either way."""
    token = _member_token()
    headers = {"Authorization": f"Bearer {token}"}
    r = client.post(
        "/me/letterheads",
        headers=headers,
        json={"name": "tscheck-letterhead-ssn", "lines": ["123-45-6789"]},
    )
    created_id = None
    try:
        if r.status_code < 400:
            created_id = r.json()["items"][-1]["id"]
        assert r.status_code == 422, f"expected SSN-like line to be rejected (422), got {r.status_code}: {r.text}"
    finally:
        if created_id:
            client.delete(f"/me/letterheads/{created_id}", headers=headers)
            # the first saved letterhead auto-becomes the profile default; restore a clean profile
            client.put("/me/profile", headers=headers, json={"letterhead": []})


def test_ssn_like_line_rejected_on_put_422(client):
    """Same criterion, PUT path: editing an existing letterhead to an SSN-shaped line
    must also be rejected with 422, not just the initial POST."""
    token = _member_token()
    headers = {"Authorization": f"Bearer {token}"}
    create = client.post(
        "/me/letterheads",
        headers=headers,
        json={"name": "tscheck-letterhead-put-ssn", "lines": ["TSCHECK UNIT", "TSCHECK ADDRESS"]},
    )
    assert create.status_code == 200, create.text
    lh_id = create.json()["items"][-1]["id"]
    try:
        r = client.put(
            f"/me/letterheads/{lh_id}",
            headers=headers,
            json={"name": "tscheck-letterhead-put-ssn", "lines": ["123-45-6789"]},
        )
        assert r.status_code == 422, f"expected SSN-like line to be rejected (422) on PUT, got {r.status_code}: {r.text}"
    finally:
        client.delete(f"/me/letterheads/{lh_id}", headers=headers)
        client.put("/me/profile", headers=headers, json={"letterhead": []})
